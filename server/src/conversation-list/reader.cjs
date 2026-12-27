'use strict';
/**
 * The reader: lists and scans conversation files on ONE Mac, read only. It is sent to a Mac over ssh
 * (as an argument to `node -e`, so nothing is installed there) and works on its own: node's own
 * modules only. It reads JSON lines on stdin and writes JSON lines on stdout.
 *
 *   stdin : {"cmd":"scan","roots":[{"id","kind","path","layout"}],"concurrency":4,"full":false}
 *           {"k":"<root id>|<relative path>","s":<size>,"m":<mtimeMs>}   (files already known, any number)
 *           {"cmd":"go"}
 *   stdout: {"t":"root","id","ok","files","err"?} · {"t":"f","r","p","s","m","same"?,"f"?} ·
 *           {"t":"err","r","p","err"} · {"t":"done",...counts}
 *
 * It stops by itself when its input closes (a dropped ssh), when its output closes, or after the
 * time limit. It never writes, moves or removes anything.
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const SMALL_LINE = 64 * 1024; // longer lines are not parsed: type and time are read from their two ends
const HEAD = 3000;
const TAIL = 3000;
const CHUNK = 1 << 20;
const MAX_CANDIDATES = 4;
/** Raise when the reader learns something new: files read by an older reader are then read again by themselves. */
const FACTS_VERSION = 2;
/** Until the first message is found, a long user line is parsed whole up to this size; past it only its two ends are read. */
const LONG_LIMIT = 8 * 1024 * 1024;
const THAI_OFFSET_MS = 7 * 3600 * 1000;
const TIME_LIMIT_MS = 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SDK_ENTRYPOINTS = new Set(['sdk-cli', 'sdk-ts', 'sdk-py']);
const APP_CHAT_CWD = /(^|\/)(flistudio-chat-cwd|[^/]*\.fli)(\/|$)|chat\/cwd\/?$/;
const BUZZ_CONTEXT = /<context>\s+Scope:/;

/** The Thai calendar day (UTC+7) of a time in milliseconds. */
function thaiDay(ms) {
  return new Date(ms + THAI_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Which conversation a file belongs to, from where it sits. `main`: its own file. `member`: inside its
 * folder (subagents, saved tool results). `agent`: an old-style agent-*.jsonl, whose owner is written
 * inside it. null: not part of a conversation.
 */
function classify(layout, rel) {
  const parts = rel.split('/');
  if (layout === 'flat') {
    const m = /^(.+)\.jsonl$/.exec(parts[0] ?? '');
    return parts.length === 1 && m && UUID.test(m[1]) ? { how: 'main', sid: m[1] } : null;
  }
  if (parts.length < 2) return null;
  const file = parts[1];
  if (parts.length === 2) {
    const m = /^(.+)\.jsonl$/.exec(file);
    if (m && UUID.test(m[1])) return { how: 'main', sid: m[1] };
    if (/^agent-.*\.jsonl$/.test(file)) return { how: 'agent', sid: null };
    return null;
  }
  return UUID.test(file) ? { how: 'member', sid: file } : null;
}

function textsOf(content) {
  if (typeof content === 'string') return [content];
  if (!Array.isArray(content)) return [];
  return content.flatMap((b) => (b && typeof b.text === 'string' ? [b.text] : []));
}

function cutContent(content) {
  return Array.isArray(content)
    ? content.map((b) =>
        b && b.type === 'text'
          ? { type: 'text', text: String(b.text).slice(0, 600) }
          : { type: 'other' }
      )
    : String(content).slice(0, 600);
}

function newFacts() {
  return {
    v: FACTS_VERSION,
    days: [],
    first: null,
    last: null,
    lines: 0,
    bad: 0,
    big: 0,
    bigNoTime: 0,
    sid: null,
    cwd: null,
    custom: null,
    ai: null,
    sdkFirst: null,
    allSdk: false,
    appChat: false,
    buzz: false,
    cands: [],
    moreCands: false,
  };
}

/** Takes one line's worth of facts into the file's facts. */
function addTime(acc, ms) {
  if (!Number.isFinite(ms)) return false;
  acc.days.add(thaiDay(ms));
  if (acc.min === null || ms < acc.min) acc.min = ms;
  if (acc.max === null || ms > acc.max) acc.max = ms;
  return true;
}

function onSmallLine(facts, acc, text) {
  let e;
  try {
    e = JSON.parse(text);
  } catch {
    facts.bad++;
    return;
  }
  if (e === null || typeof e !== 'object') {
    facts.bad++;
    return;
  }
  facts.lines++;
  const t = e.type;
  if (t === 'custom-title' && typeof e.customTitle === 'string')
    facts.custom = e.customTitle.slice(0, 300);
  else if (t === 'ai-title' && typeof e.aiTitle === 'string') facts.ai = e.aiTitle.slice(0, 300);
  if (facts.sid === null && typeof e.sessionId === 'string') facts.sid = e.sessionId;
  if (facts.cwd === null && typeof e.cwd === 'string') facts.cwd = e.cwd;

  // The same tests as the app's isScriptedRun, kept as facts; the verdict is made on the server side
  if (facts.sdkFirst === null && typeof e.promptSource === 'string')
    facts.sdkFirst = e.promptSource === 'sdk';
  if (typeof e.entrypoint === 'string') {
    if (!SDK_ENTRYPOINTS.has(e.entrypoint)) acc.notSdk = true;
    else acc.sawSdk = true;
  }
  if (typeof e.cwd === 'string' && APP_CHAT_CWD.test(e.cwd)) facts.appChat = true;

  if (t === 'user' || t === 'assistant') {
    const ms = Date.parse(String(e.timestamp ?? ''));
    if (addTime(acc, ms)) acc.ua++;
  }
  if (t === 'attachment' && e.attachment && e.attachment.type === 'queued_command') {
    // A message typed while Claude was busy: kept as the app keeps it, to be matched against ordinary ones
    const a = e.attachment;
    if (
      textsOf(a.prompt).some(
        (x) => x.trimStart().startsWith('[Base]') || BUZZ_CONTEXT.test(x.slice(0, 3000))
      )
    )
      facts.buzz = true;
    if (facts.cands.length < MAX_CANDIDATES) {
      facts.cands.push({
        type: 'attachment',
        timestamp: e.timestamp,
        attachment: {
          type: 'queued_command',
          commandMode: a.commandMode,
          origin: { kind: a.origin && a.origin.kind },
          isMeta: !!a.isMeta,
          prompt: cutContent(a.prompt),
        },
      });
    } else facts.moreCands = true;
  }
  if (t === 'user') {
    const content = e.message && e.message.content;
    const texts = textsOf(content);
    if (
      texts.some((x) => x.trimStart().startsWith('[Base]') || BUZZ_CONTEXT.test(x.slice(0, 3000)))
    )
      facts.buzz = true;
    if (!e.isMeta && !e.isSidechain && texts.length > 0) {
      if (facts.cands.length < MAX_CANDIDATES) {
        // Only the first words of what was typed travel; they are masked and cut again on the server side
        const cut = cutContent(content);
        facts.cands.push({
          type: 'user',
          timestamp: e.timestamp,
          isCompactSummary: !!e.isCompactSummary,
          message: { content: cut },
        });
      } else facts.moreCands = true;
    }
  }
}

const STAMP_MARK = Buffer.from('","timestamp":"');
const UUID_KEY = '"uuid":"';
const STAMP_VALUE = /^\d{4}-\d\d-\d\dT[^"]{6,30}"/;
const CARRY = 100;

/**
 * A long line is not parsed. Its own time is the one that follows its own uuid (`"uuid":"<id>","timestamp":"..."`),
 * so a timestamp inside a tool result is never taken for it. Looks in one more piece of the line;
 * `scan.carry` keeps the end of the last piece so a match across two pieces is still seen.
 */
function stampIn(buf) {
  for (let at = buf.indexOf(STAMP_MARK); at >= 0; at = buf.indexOf(STAMP_MARK, at + 1)) {
    const from = at - 36 - UUID_KEY.length;
    if (from < 0 || buf.toString('latin1', from, at - 36) !== UUID_KEY) continue;
    const start = at + STAMP_MARK.length;
    const m = STAMP_VALUE.exec(buf.toString('latin1', start, start + 40));
    if (m) return m[0].slice(0, -1);
  }
  return null;
}

function findStamp(scan, piece) {
  if (scan.stamp !== null) return;
  // A match across two pieces is found in the join of the end of the last piece and the start of this one;
  // nothing is copied but those few bytes, so a very long line costs no memory
  if (scan.carry.length) {
    scan.stamp = stampIn(Buffer.concat([scan.carry, piece.subarray(0, CARRY)]));
    if (scan.stamp !== null) return;
  }
  scan.stamp = stampIn(piece);
  if (scan.stamp === null)
    scan.carry = Buffer.from(piece.subarray(Math.max(0, piece.length - CARRY)));
}

const MESSAGE_TEXT =
  /"message":\{"role":"user","content":(?:"((?:[^"\\]|\\.){0,600})|\[\{"type":"text","text":"((?:[^"\\]|\\.){0,600}))/;
const unescape = (frag) => {
  const whole = frag.replace(/\\(u[0-9a-fA-F]{0,3})?$/, '');
  try {
    return JSON.parse(`"${whole}"`);
  } catch {
    return whole;
  }
};

/** A user line too long to parse: what the scripted test and the name need are taken from its two ends. */
function bigUserLine(facts, acc, h, t) {
  const find = (re) => re.exec(t) || re.exec(h);
  const source = find(/"promptSource":"([^"]*)"/);
  if (facts.sdkFirst === null && source) facts.sdkFirst = source[1] === 'sdk';
  const entry = find(/"entrypoint":"([^"]*)"/);
  if (entry) {
    if (SDK_ENTRYPOINTS.has(entry[1])) acc.sawSdk = true;
    else acc.notSdk = true;
  }
  const cwd = find(/"cwd":"((?:[^"\\]|\\.)*)"/);
  if (cwd) {
    const dir = unescape(cwd[1]);
    if (facts.cwd === null) facts.cwd = dir;
    if (APP_CHAT_CWD.test(dir)) facts.appChat = true;
  }
  const text = MESSAGE_TEXT.exec(h);
  if (!text || /"isMeta":true/.test(h) || /"isSidechain":true/.test(h)) return;
  const words = unescape(text[1] ?? text[2] ?? '');
  if (BUZZ_CONTEXT.test(words) || words.trimStart().startsWith('[Base]')) facts.buzz = true;
  if (facts.cands.length < MAX_CANDIDATES)
    facts.cands.push({ type: 'user', message: { content: words } });
  else facts.moreCands = true;
}

function onBigLine(facts, acc, head, tail, scan) {
  facts.big++;
  const h = head.toString('latin1');
  const t = tail.toString('latin1');
  const type = /"type":"(user|assistant)"/.exec(h) || /"type":"(user|assistant)"/.exec(t);
  const stamp = scan.stamp;
  if (facts.sid === null) {
    const m = /"sessionId":"([0-9a-fA-F-]{36})"/.exec(h);
    if (m) facts.sid = m[1];
  }
  if (type && type[1] === 'user') bigUserLine(facts, acc, h, t);
  if (type && stamp !== null && addTime(acc, Date.parse(stamp))) acc.ua++;
  else if (type) facts.bigNoTime++; // a message line whose time could not be found: reported, not counted
}

/** Streams one file; lines are never held whole beyond SMALL_LINE. */
async function scanFile(file) {
  const facts = newFacts();
  const acc = { days: new Set(), min: null, max: null, ua: 0, notSdk: false, sawSdk: false };
  const fh = await fs.promises.open(file, 'r');
  try {
    const buf = Buffer.allocUnsafe(CHUNK);
    let parts = [];
    let len = 0;
    let head = null;
    let tail = null;
    let scan = { stamp: null, carry: Buffer.alloc(0) };
    let keeping = false; // a long user line kept whole, to be parsed, while the first message is still wanted
    const append = (piece) => {
      if (head === null) {
        if (len + piece.length <= SMALL_LINE) {
          parts.push(Buffer.from(piece));
          len += piece.length;
          return;
        }
        const all = Buffer.concat([...parts, piece]);
        head = Buffer.from(all.subarray(0, HEAD));
        tail = Buffer.from(all.subarray(Math.max(0, all.length - TAIL)));
        len = all.length;
        keeping =
          facts.cands.length === 0 &&
          len <= LONG_LIMIT &&
          /"type":"user"/.test(head.toString('latin1'));
        parts = keeping ? [all] : [];
        scan = { stamp: null, carry: Buffer.alloc(0) };
        findStamp(scan, all);
        return;
      }
      len += piece.length;
      findStamp(scan, piece);
      if (keeping) {
        if (len <= LONG_LIMIT) parts.push(Buffer.from(piece));
        else {
          keeping = false;
          parts = [];
        }
      }
      tail =
        piece.length >= TAIL
          ? Buffer.from(piece.subarray(piece.length - TAIL))
          : Buffer.from(Buffer.concat([tail, piece]).subarray(-TAIL));
    };
    const finish = () => {
      if (head !== null && keeping) {
        facts.big++;
        onSmallLine(facts, acc, Buffer.concat(parts).toString('utf8'));
      } else if (head !== null) onBigLine(facts, acc, head, tail, scan);
      else if (len > 0) onSmallLine(facts, acc, Buffer.concat(parts).toString('utf8'));
      parts = [];
      len = 0;
      head = null;
      tail = null;
      keeping = false;
    };
    for (;;) {
      const { bytesRead } = await fh.read(buf, 0, CHUNK, null);
      if (bytesRead === 0) break;
      const view = buf.subarray(0, bytesRead);
      let s = 0;
      while (s < bytesRead) {
        const i = view.indexOf(10, s);
        if (i < 0) {
          append(view.subarray(s));
          break;
        }
        append(view.subarray(s, i));
        finish();
        s = i + 1;
      }
    }
    finish();
  } finally {
    await fh.close();
  }
  facts.days = [...acc.days].sort();
  facts.first = acc.min === null ? null : new Date(acc.min).toISOString();
  facts.last = acc.max === null ? null : new Date(acc.max).toISOString();
  facts.ua = acc.ua;
  facts.allSdk = acc.sawSdk && !acc.notSdk;
  return facts;
}

async function* walk(dir, rel, onError) {
  let entries;
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch (err) {
    onError(rel || '.', err);
    return;
  }
  for (const entry of entries) {
    const r = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) yield* walk(path.join(dir, entry.name), r, onError);
    else if (entry.isFile()) yield r;
  }
}

const expand = (p) =>
  p === '~' ? os.homedir() : p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p;

/** At most four files are read at once, however many are asked for. */
function poolSize(asked) {
  return Math.max(1, Math.min(4, Number(asked) || 4));
}

async function main(input, write, alive) {
  const spec = input.spec;
  const known = input.known;
  const full = !!spec.full;
  const counts = { files: 0, parsed: 0, same: 0, unreadable: 0, ignored: 0 };
  const queue = [];
  for (const root of spec.roots) {
    const dir = expand(root.path);
    let n = 0;
    let failed = null;
    try {
      await fs.promises.access(dir, fs.constants.R_OK);
    } catch (err) {
      failed = err.code || String(err);
    }
    if (failed === null) {
      for await (const rel of walk(dir, '', (p, err) => {
        counts.unreadable++;
        write({ t: 'err', r: root.id, p, err: err.code || String(err) });
      })) {
        const what = classify(root.layout, rel);
        if (!what) {
          counts.ignored++;
          continue;
        }
        n++;
        queue.push({ root, dir, rel, jsonl: rel.endsWith('.jsonl') });
      }
    }
    write(
      failed === null
        ? { t: 'root', id: root.id, ok: true, files: n }
        : { t: 'root', id: root.id, ok: false, files: 0, err: failed }
    );
  }

  let next = 0;
  const worker = async () => {
    while (alive() && next < queue.length) {
      const job = queue[next++];
      const file = path.join(job.dir, job.rel);
      try {
        const st = await fs.promises.stat(file);
        const rec = { t: 'f', r: job.root.id, p: job.rel, s: st.size, m: st.mtimeMs };
        counts.files++;
        const was = known.get(`${job.root.id}|${job.rel}`);
        if (!full && was && was.s === st.size && was.m === st.mtimeMs) {
          rec.same = 1;
          counts.same++;
        } else if (job.jsonl) {
          rec.f = await scanFile(file);
          counts.parsed++;
        }
        write(rec);
      } catch (err) {
        counts.unreadable++;
        write({ t: 'err', r: job.root.id, p: job.rel, err: err.code || String(err) });
      }
    }
  };
  const n = poolSize(spec.concurrency);
  await Promise.all(Array.from({ length: n }, worker));
  write({ t: 'done', ...counts });
}

function run() {
  const input = { spec: null, known: new Map() };
  let stopped = false;
  const stop = () => {
    stopped = true;
    process.exit(0);
  };
  const timer = setTimeout(() => process.exit(3), TIME_LIMIT_MS);
  timer.unref();
  process.stdout.on('error', stop);
  const write = (obj) => {
    if (!stopped) process.stdout.write(`${JSON.stringify(obj)}\n`);
  };
  let started = false;
  let rest = '';
  const line = (text) => {
    if (!text.trim()) return;
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (msg.cmd === 'scan') input.spec = msg;
    else if (typeof msg.k === 'string') input.known.set(msg.k, { s: msg.s, m: msg.m });
    else if (msg.cmd === 'go' && input.spec && !started) {
      started = true;
      main(input, write, () => !stopped).then(
        () => undefined,
        (err) => {
          write({ t: 'fatal', err: String((err && err.message) || err) });
        }
      );
    }
  };
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => {
    rest += d;
    let i;
    while ((i = rest.indexOf('\n')) >= 0) {
      line(rest.slice(0, i));
      rest = rest.slice(i + 1);
    }
  });
  // The connection closing (a dropped or stopped ssh) ends the reader, wherever it has got to
  process.stdin.on('end', stop);
  process.stdin.on('close', stop);
}

if (require.main === module || process.env.CONVERSATION_LIST_READER === '1') run();

module.exports = { FACTS_VERSION, thaiDay, classify, scanFile, walk, poolSize, UUID };
