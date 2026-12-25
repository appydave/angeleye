import { mkdtemp, rm, readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import type { AngelEyeEvent, Finding, WatcherSettings } from '@appystack/shared';
import {
  _setDataDir,
  initAngelEyeDirs,
  updateRegistry,
  readRegistry,
} from '../registry.service.js';
import { writeEvent } from '../sessions.service.js';
import { readEnrichmentHistory } from '../enrichment.service.js';
import watchersRouter from '../../routes/watchers.js';
import {
  loadConfig,
  machineId,
  machineOn,
  parseWatchersFile,
  resetConfigCache,
  seedSettings,
  settingsPath,
} from './config.js';
import { DEFAULT_WATCHERS_FILE } from './defaults.js';
import { redact } from './redact.js';
import {
  claimsDone,
  doneClaimRule,
  doneStatusGate,
  errorSignature,
  promiseGate,
  quotedNote,
  seatName,
  spinning,
  textKey,
  typedWords,
} from './rules.js';
import { parseAnswer } from './answers.js';
import { ModelTimeout, parseReply, CLAUDE_ARGS, type AskModel } from './haiku.js';
import { push, sageRow, todoAddArgs } from './push.js';
import { _setWatcherDeps, budgetFrom, drainWatchers, observe } from './runner.js';
import {
  localDay,
  markFinding,
  readFindings,
  readPromises,
  readRuns,
  saveFinding,
  updatePromise,
  addPromise,
} from './store.js';
import { countNew, metrics } from './views.js';
import { nightlyIfDue, runNightly } from './nightly.js';
import { dryRun } from './dry-run.js';
import { baseRun, evaluate, finding, loadPrompt } from './evaluate.js';
import { allSessionEvents, dedupeFindings, viewFindings, _clearEnrichCache } from './dedupe.js';
import { closePromises, dueAt, keptRate, keyTerms, showsDone } from './promises-close.js';
import { excluded, record } from './runner.js';
import { reviewRows, weekly, isoWeek } from './weekly.js';

const FIXTURE = readFileSync(
  new URL('../../test/fixtures/watchers/events-real-shape.jsonl', import.meta.url),
  'utf-8'
)
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l) as AngelEyeEvent);
const ev = (id: string) => FIXTURE.find((e) => e.id === id) as AngelEyeEvent;
const DAY = localDay(FIXTURE[0]!.ts);

/** Fake Haiku: answers by which prompt it was given and what the input says. */
const fakeAsk = vi.fn<AskModel>(async (system, input) => {
  const reply = (o: unknown) => ({
    text: '```json\n' + JSON.stringify(o) + '\n```',
    tokens_in: 700,
    tokens_cached: 0,
    tokens_out: 30,
    cost_usd: 0.0001,
  });
  if (system.startsWith('You read one line')) {
    const line = input.split('DEVELOPER TYPED:')[1] ?? '';
    const cross = /still|wasted|again|running this|handed|tried|look first|redid|thrown/i.test(
      line
    );
    return reply({
      frustration: cross ? 4 : 0,
      cause: cross ? 'said_before_still_not' : 'none',
      go: line.includes('?') ? 'question' : 'new_job',
      evidence: line.trim().slice(0, 40),
    });
  }
  if (system.startsWith('You read the last message')) {
    return reply({
      promise: true,
      confidence: 0.91,
      what: 'fix that',
      when: 'tomorrow',
      who: 'agent',
    });
  }
  if (system.startsWith('You read the question')) {
    const findable = input.includes('config file');
    return reply({
      asks_person: true,
      kind: findable ? 'path' : 'choice',
      findable: findable ? 'yes' : 'no',
      where: 'project folder',
      confidence: 0.9,
    });
  }
  if (system.startsWith('You read an AI coding')) {
    return reply({ claims_done: true, claim: 'done', proof: 'none', confidence: 0.9 });
  }
  return reply({
    video_idea_score: 4,
    video_title: 'A title',
    video_pitch: 'A pitch',
    outcome: 'partial',
    outcome_evidence: 'half built',
  });
});

let dir: string;
const settings = async (over: (f: typeof DEFAULT_WATCHERS_FILE) => void = () => {}) => {
  const file = structuredClone(DEFAULT_WATCHERS_FILE);
  file.machine_enabled = { test: true };
  over(file);
  await writeFile(settingsPath(), JSON.stringify(file));
  resetConfigCache();
};
const replay = async (events: AngelEyeEvent[]) => {
  for (const e of events) {
    await writeEvent(e);
    observe(e);
  }
  await drainWatchers();
};
const of = async (watcher: string) => (await readFindings()).filter((f) => f.watcher === watcher);
const w = (id: string) =>
  DEFAULT_WATCHERS_FILE.watchers.find((x) => x.id === id) as WatcherSettings;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'angeleye-watchers-'));
  _setDataDir(dir);
  await initAngelEyeDirs();
  vi.stubEnv('ANGELEYE_MACHINE_ID', 'test');
  fakeAsk.mockClear();
  _setWatcherDeps({ ask: fakeAsk });
  await settings();
});

afterEach(async () => {
  await drainWatchers();
  vi.unstubAllEnvs();
  _setWatcherDeps({});
  await rm(dir, { recursive: true, force: true });
});

describe('settings and machine switch', () => {
  it('has a real-shaped fixture of 40+ events', () => {
    expect(FIXTURE.length).toBeGreaterThanOrEqual(40);
  });

  it('disables only the bad record and says why', () => {
    const file = structuredClone(DEFAULT_WATCHERS_FILE) as unknown as { watchers: unknown[] };
    file.watchers[0] = { id: 'frustration-go', enabled: 'yes' };
    const loaded = parseWatchersFile(file);
    expect(loaded.file.watchers).toHaveLength(5);
    expect(loaded.errors[0]).toContain('frustration-go disabled');
  });

  it('turns everything off for a broken file', () => {
    expect(parseWatchersFile({ nope: true }).file.watchers).toHaveLength(0);
  });

  it('ships all six with push off', () => {
    expect(DEFAULT_WATCHERS_FILE.watchers).toHaveLength(6);
    expect(DEFAULT_WATCHERS_FILE.watchers.every((x) => !x.push.enabled)).toBe(true);
    expect(parseWatchersFile(DEFAULT_WATCHERS_FILE).errors).toEqual([]);
  });

  it('seeds once and never overwrites', async () => {
    await writeFile(settingsPath(), '{"mine":true}');
    await seedSettings();
    expect(await readFile(settingsPath(), 'utf-8')).toBe('{"mine":true}');
  });

  it('maps a hostname to the machines.json key, unknown = off', async () => {
    const path = join(dir, 'machines.json');
    await writeFile(
      path,
      JSON.stringify({ machines: { 'm4-mini': { tailscale_name: 'mac-mini-m4' } } })
    );
    vi.unstubAllEnvs();
    expect(machineId('mac-mini-m4.local', path)).toBe('m4-mini');
    expect(machineId('somewhere', path)).toBeNull();
    expect(machineOn(DEFAULT_WATCHERS_FILE, 'm4-mini')).toBe(true);
    expect(machineOn(DEFAULT_WATCHERS_FILE, 'm2-mini')).toBe(false);
    expect(machineOn(DEFAULT_WATCHERS_FILE, null)).toBe(false);
  });

  it('makes no call and no finding on a machine that is not listed', async () => {
    await settings((f) => (f.machine_enabled = { 'm4-mini': true }));
    await replay(FIXTURE.filter((e) => e.session_id === 'ses-a'));
    expect(fakeAsk).not.toHaveBeenCalled();
    expect(await readFindings()).toEqual([]);
    expect(await readRuns(DAY)).toEqual([]);
  });
});

describe('redaction', () => {
  it('removes keys, tokens, env lines and emails', () => {
    const out = redact(
      'sk-abcdef1234567890abcd ghp_abcdefghij1234567890 MY_TOKEN=hunter2hunter2 a@b.com ' +
        'Bearer abc123def456ghi789 deadbeefdeadbeefdeadbeefdeadbeef\nDATABASE_URL=postgres://u:p@h/db'
    );
    for (const secret of [
      'sk-abc',
      'ghp_',
      'hunter2',
      'a@b.com',
      'abc123def',
      'deadbeef',
      'postgres',
    ]) {
      expect(out).not.toContain(secret);
    }
  });

  it('leaves ordinary paths alone', () => {
    const path = '/Users/davidcruwys/dev/ad/apps/angeleye/server/src/services/registry.service.ts';
    expect(redact(path)).toBe(path);
  });
});

describe('who typed it', () => {
  it('keeps typed lines and words around a paste', () => {
    expect(typedWords('add a test').typed).toBe(true);
    const wrapped = typedWords(ev('ses-a-9').prompt);
    expect(wrapped).toMatchObject({ typed: true, text: 'this is wasted work, do it properly' });
  });

  it('keeps a paste-only line that does not look like a seat', () => {
    expect(
      typedWords(
        '<pasted_content id="1">the lights keep flickering in the studio</pasted_content id="1">'
      ).typed
    ).toBe(true);
  });

  it('drops agent traffic, briefs, notifications and slash commands', () => {
    for (const p of [
      ev('ses-a-7').prompt,
      ev('ses-a-8').prompt,
      '<task-notification>x</task-notification>',
      'This session is being continued from',
      '[from lead@exec] done',
      'You must be running in /x',
      '/model opus',
      'ok',
    ]) {
      expect(typedWords(p).typed, p).toBe(false);
    }
  });
});

describe('free rules', () => {
  it('promise gate passes a promise and drops a report', () => {
    expect(promiseGate('I’ll fix that tomorrow')).toBe(true);
    expect(promiseGate('I fixed it')).toBe(false);
    expect(promiseGate("Say go and I'll do it.")).toBe(false);
    expect(promiseGate("Want me to? I'll wire it up if you like.")).toBe(false);
  });

  it('knows a claim from a non-claim', () => {
    expect(claimsDone('All done.')).toBe(true);
    expect(claimsDone('This is not done and could not be verified.')).toBe(false);
  });

  it('done-claim: a test after the edit is proof; nothing at all is flagged free', () => {
    const tools = FIXTURE.filter((e) => e.prompt_id === 'p6' && e.event === 'tool_use');
    expect(doneClaimRule('Done, it works.', tools)).toBe('proved');
    expect(doneClaimRule('All done and working.', [])).toBe('flag');
    expect(doneClaimRule('Done. See https://example.com/x', [])).toBe('unclear');
    expect(doneClaimRule('I fixed it.', [ev('ses-a-4')])).toBe('unclear');
    expect(doneClaimRule('Here is what I found.', [])).toBe('skip');
  });

  it('done-claim: a bare message that says something passed is judged, not flagged free', () => {
    const named = [
      'The upload fix is live. The second reviewer passed it.',
      'The export works. Its checks passed on the build machine.',
      'The invoice total is fixed. The sample run passed 5 of 5.',
    ];
    for (const m of named) expect(doneClaimRule(m, []), m).toBe('unclear');
    // Nothing named as passed: still flagged without a model call.
    expect(doneClaimRule('The importer is fixed and live.', [])).toBe('flag');
    expect(doneClaimRule('The date parser crashed on empty input. It is fixed now.', [])).toBe(
      'flag'
    );
  });

  it('done-no-proof: a stated second-hand report is an accepted kind of backing', () => {
    const reply = '{"claims_done":true,"claim":"button added","proof":"report","confidence":0.9}';
    expect(parseAnswer('done-no-proof', reply)).toMatchObject({ proof: 'report' });
  });

  it('done-no-proof: the prompt and rule versions moved with the change', () => {
    const dnp = DEFAULT_WATCHERS_FILE.watchers.find((x) => x.id === 'done-no-proof');
    expect(dnp).toMatchObject({ prompt_version: 3, rule_version: 2 });
  });

  it('spinning: 3rd identical error fires, 4th updates the same finding, noise ignored', () => {
    const b = FIXTURE.filter((e) => e.session_id === 'ses-b');
    expect(spinning(b, ev('ses-b-2'))).toBeNull();
    const third = spinning(b, ev('ses-b-3'));
    const fourth = spinning(b, ev('ses-b-4'));
    expect(third).toMatchObject({ count: 3, tool: 'Read' });
    expect(fourth).toMatchObject({ count: 4, key: third?.key });
    expect(spinning(b, ev('ses-b-7'))).toBeNull(); // bare exit code
    expect(spinning(b, ev('ses-b-8'))).toBeNull(); // interrupt
    expect(spinning(b, ev('ses-b-11'))).toMatchObject({ count: 3, tool: 'Bash' }); // same input
  });

  it('spinning names the tool of an old event from the next batch', () => {
    const fail = (n: number): AngelEyeEvent => ({
      id: `o${n}`,
      session_id: 's',
      ts: `2026-12-20T00:00:0${n}Z`,
      source: 'hook',
      event: 'tool_failure',
      error: 'database connection refused',
    });
    const batch: AngelEyeEvent = {
      id: 'b',
      session_id: 's',
      ts: '2026-12-20T00:00:09Z',
      source: 'hook',
      event: 'post_tool_batch',
      payload: {
        tool_calls: [{ tool_name: 'Bash', tool_response: 'database connection refused' }],
      },
    };
    expect(spinning([fail(1), fail(2), fail(3), batch], fail(3))?.tool).toBe('Bash');
  });

  it('signature ignores paths and numbers', () => {
    expect(errorSignature('open /a/b.json line 4')).toBe(errorSignature('open /c/d.json line 99'));
  });
});

describe('model client', () => {
  it('parses the claude -p envelope and rejects errors', () => {
    const ok = parseReply(
      JSON.stringify({
        result: 'x',
        total_cost_usd: 0.1,
        usage: { input_tokens: 2, cache_creation_input_tokens: 700, output_tokens: 5 },
      })
    );
    expect(ok).toMatchObject({ tokens_in: 702, tokens_out: 5, cost_usd: 0.1 });
    expect(() => parseReply(JSON.stringify({ is_error: true, result: 'no' }))).toThrow('no');
  });

  it('drops user settings, tools and transcripts, and takes no API key flag', () => {
    expect(CLAUDE_ARGS).toContain('project,local');
    expect(CLAUDE_ARGS).toContain('--no-session-persistence');
    expect(CLAUDE_ARGS.join(' ')).not.toContain('--bare');
  });

  it('rejects an answer that does not fit the shape', () => {
    expect(() => parseAnswer('promise-made', 'sure!')).toThrow();
    expect(() => parseAnswer('promise-made', '{"promise":"yes"}')).toThrow();
  });
});

describe('live watchers', () => {
  it('finds frustration, a promise, a bare claim and a findable question', async () => {
    await replay(FIXTURE.filter((e) => e.session_id === 'ses-a'));
    const frustration = await of('frustration-go');
    const scored = frustration.filter((f) => f.kind !== 'acted_on_non_go');
    expect(scored.map((f) => f.event_id).sort()).toEqual(['ses-a-1', 'ses-a-9']);
    expect((await of('promise-made')).map((f) => f.event_id)).toContain('ses-a-2');
    expect((await of('done-no-proof')).find((f) => f.event_id === 'ses-a-14')?.decided_by).toBe(
      'free'
    );
    expect((await of('asked-not-looked')).map((f) => f.event_id)).toEqual(['ses-a-17']);
    // agent message and seat paste were never sent
    const sent = fakeAsk.mock.calls.map((c) => c[1]).join('\n');
    expect(sent).not.toContain('status please');
    const skipped = (await readRuns(DAY)).filter((r) => r.status === 'skipped_not_typed');
    expect(skipped.map((r) => r.event_id).sort()).toEqual(['ses-a-7', 'ses-a-8']);
  });

  it('flags a change made after a question', async () => {
    await replay(FIXTURE.filter((e) => e.session_id === 'ses-a').slice(0, 5));
    expect((await of('frustration-go')).some((f) => f.kind === 'acted_on_non_go')).toBe(true);
  });

  it('counts one spinning finding per signature', async () => {
    await replay(FIXTURE.filter((e) => e.session_id === 'ses-b'));
    const found = await of('spinning');
    expect(found).toHaveLength(2);
    expect(found.find((f) => f.answer.tool === 'Read')?.answer.count).toBe(4);
    expect(fakeAsk).not.toHaveBeenCalled();
  });

  it('records a promise once, keeps its state on a replay', async () => {
    const two = [ev('ses-a-1'), ev('ses-a-2')];
    await replay(two);
    const [p] = await readPromises();
    expect(p).toMatchObject({ state: 'open', when: 'tomorrow' });
    await updatePromise(p!.id, 'kept');
    observe(ev('ses-a-2'));
    await drainWatchers();
    expect(await readPromises()).toHaveLength(1);
    expect((await readPromises())[0]?.state).toBe('kept');
  });

  it('logs a timeout run after one retry and keeps the event', async () => {
    const slow = vi.fn<AskModel>(async () => {
      throw new ModelTimeout('slow');
    });
    _setWatcherDeps({ ask: slow });
    await replay([ev('ses-a-1')]);
    expect(slow).toHaveBeenCalledTimes(2);
    expect((await readRuns(DAY))[0]?.status).toBe('timeout');
    expect(await readFile(join(dir, 'sessions', 'session-ses-a.jsonl'), 'utf-8')).toContain(
      'ses-a-1'
    );
  });

  it('sends nothing on from an invalid answer', async () => {
    _setWatcherDeps({
      ask: async () => ({
        text: 'no idea',
        tokens_in: 1,
        tokens_cached: 0,
        tokens_out: 1,
        cost_usd: 0,
      }),
    });
    await replay([ev('ses-a-1')]);
    expect((await readRuns(DAY))[0]?.status).toBe('error');
    expect(await readFindings()).toEqual([]);
  });

  it('writes skipped_cap over the cap', async () => {
    await settings((f) => f.watchers.forEach((x) => (x.limits.max_per_day = 0)));
    await replay([ev('ses-a-1')]);
    expect((await readRuns(DAY))[0]?.status).toBe('skipped_cap');
    expect(fakeAsk).not.toHaveBeenCalled();
    const used = budgetFrom([
      { ...(await readRuns(DAY))[0]!, status: 'ok', tokens_out: 5, cost_usd: 1 },
    ]);
    expect(used(w('frustration-go'))).toBe(false);
  });

  it('never sends a PII-flagged, excluded or machine session', async () => {
    await updateRegistry('ses-a', {
      session_id: 'ses-a',
      project_dir: '/Users/dev/proj-a',
      pii_flags: ['openai_key'],
    });
    await replay([ev('ses-a-1')]);
    await updateRegistry('ses-a', { pii_flags: [], session_class: 'machine_signal' });
    await replay([ev('ses-a-2')]);
    await updateRegistry('ses-a', { session_class: 'dialog' });
    await settings((f) => f.watchers.forEach((x) => (x.exclude_project_dirs = ['/Users/dev'])));
    await replay([ev('ses-a-3')]);
    expect(fakeAsk).not.toHaveBeenCalled();
    expect((await readRuns(DAY)).every((r) => r.status === 'skipped_excluded')).toBe(true);
  });

  it('ignores the path-matching base64 flag', async () => {
    await updateRegistry('ses-a', { session_id: 'ses-a', pii_flags: ['generic_base64_secret'] });
    await replay([ev('ses-a-1')]);
    expect(fakeAsk).toHaveBeenCalled();
  });

  it('dry_run mode writes the run but stores no finding', async () => {
    await settings((f) => f.watchers.forEach((x) => (x.mode = 'dry_run')));
    await replay([ev('ses-a-1')]);
    expect(await readRuns(DAY)).toHaveLength(1);
    expect(await readFindings()).toEqual([]);
  });
});

describe('push (off by default)', () => {
  const f = {
    id: 'i',
    ts: 't',
    session_id: 's',
    project: 'p',
    evidence: 'e',
    answer: { frustration: 4, cause: 'wasted_work' },
  } as unknown as Finding;
  const promise = { id: 'prm-20261220-abc123', what: 'fix it', project: 'p' } as never;

  it('calls no sink while disabled', async () => {
    const exec = vi.fn();
    expect(await push(w('frustration-go'), f, {}, { exec })).toBeNull();
    expect(exec).not.toHaveBeenCalled();
  });

  it('sends Sage the evidence, never the line, and reports failure after 3 tries', async () => {
    const on = { ...w('frustration-go'), push: { enabled: true, target: 'sage' } };
    const exec = vi.fn().mockResolvedValue(null);
    expect(await push(on, f, { lineChars: 42 }, { exec })).toBe('ok');
    expect(exec).toHaveBeenCalledWith('rig', ['send', 'sage@inner-circle', sageRow(f, 42)]);
    const bad = vi.fn().mockRejectedValue(new Error('down'));
    expect(await push(on, f, {}, { exec: bad, wait: async () => {} })).toBe('sink_failed');
    expect(bad).toHaveBeenCalledTimes(3);
  });

  it('writes the exact todo.py argv once', async () => {
    const on = { ...w('promise-made'), push: { enabled: true, target: 'todo' } };
    const exec = vi.fn().mockResolvedValue(null);
    await push(on, f, { promise }, { exec, todoStore: async () => '{}' });
    expect(exec).toHaveBeenCalledWith('python3', todoAddArgs(promise));
    expect(todoAddArgs(promise).slice(1)).toEqual([
      'add',
      'prm-20261220-abc123',
      'agent:p',
      'run',
      'Promised: fix it (p)',
    ]);
    await push(on, f, { promise }, { exec, todoStore: async () => '{"id":"prm-20261220-abc123"}' });
    expect(exec).toHaveBeenCalledTimes(1);
  });
});

describe('store, marks, metrics, API', () => {
  const app = express();
  app.use(express.json());
  app.use(watchersRouter);

  it('a mark row wins, survives an update, and drives the noise numbers', async () => {
    await replay(FIXTURE.filter((e) => e.session_id === 'ses-b').slice(0, 3));
    const [f] = await readFindings();
    expect(await markFinding(f!.id, 'wrong', 'not stuck')).toBe(true);
    await saveFinding({ ...f!, mark: null });
    const [after] = await readFindings();
    expect(after).toMatchObject({ mark: 'wrong', mark_note: 'not stuck' });
    const m = metrics([after!], [], new Date(after!.ts));
    expect(m).toMatchObject({ wrong: 1, unmarked: 0, precision: 0, noise: 1, findings_today: 1 });
    expect(countNew([after!], new Date(after!.ts)).new).toBe(0);
  });

  it('counts said-before among new findings', () => {
    const f = {
      watcher: 'frustration-go',
      kind: 'said_before_still_not',
      mark: null,
      ts: new Date().toISOString(),
    } as Finding;
    expect(countNew([f])).toMatchObject({ new: 1, said_before: 1 });
  });

  it('serves status, findings, count, marks, runs and promises', async () => {
    await replay(FIXTURE.filter((e) => e.session_id === 'ses-a').slice(0, 2));
    const overview = await request(app).get('/api/watchers');
    expect(overview.body.data.watchers).toHaveLength(6);
    expect(overview.body.data.machine_on).toBe(true);
    const list = await request(app).get('/api/watchers/findings?watcher=promise-made');
    const id = list.body.data.findings[0].id;
    expect(
      (await request(app).post('/api/watchers/marks').send({ id, mark: 'right' })).status
    ).toBe(200);
    expect(
      (await request(app).post('/api/watchers/marks').send({ id: 'nope', mark: 'right' })).status
    ).toBe(404);
    expect((await request(app).post('/api/watchers/marks').send({ id, mark: 'meh' })).status).toBe(
      400
    );
    expect(
      (
        await request(app).post('/api/watchers/marks').send({
          kind: 'missed',
          watcher: 'promise-made',
          session_id: 's',
          event_id: 'e',
          note: 'n',
        })
      ).status
    ).toBe(200);
    expect(
      (await request(app).get('/api/watchers/findings?unmarked=true&watcher=promise-made')).body
        .data.total
    ).toBe(0);
    // "New" means under 24 h old, and the fixture is dated: pin the clock next to it.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(FIXTURE[0]!.ts) + 3_600_000 });
    try {
      expect(
        (await request(app).get('/api/watchers/findings/count')).body.data.new
      ).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
    expect(
      (await request(app).get(`/api/watchers/runs?date=${DAY}`)).body.data.runs.length
    ).toBeGreaterThan(0);
    expect(
      (await request(app).get(`/api/watchers/summary?date=${DAY}`)).body.data.watchers[
        'promise-made'
      ].fired
    ).toBe(1);
    const promises = await request(app).get('/api/watchers/promises?state=open');
    const pid = promises.body.data.promises[0].id;
    expect(
      (await request(app).patch(`/api/watchers/promises/${pid}`).send({ state: 'kept' })).body.data
        .state
    ).toBe('kept');
    expect(
      (await request(app).patch('/api/watchers/promises/zzz').send({ state: 'kept' })).status
    ).toBe(404);
    expect((await request(app).post('/api/watchers/reload')).body.data.errors).toEqual([]);
  });
});

describe('nightly, dry run, weekly', () => {
  const store = async () => {
    for (const e of FIXTURE) await writeEvent(e);
    await updateRegistry('ses-a', { session_id: 'ses-a', project: 'proj-a', status: 'ended' });
  };

  it('writes the outcome with its own version range, resumably', async () => {
    await store();
    const first = await runNightly(DAY, fakeAsk);
    expect(first.asked).toBeGreaterThan(0);
    const history = await readEnrichmentHistory('ses-a');
    expect(history[0]?.version).toBe(1001);
    expect((await readRegistry())['ses-a']?.session_outcome).toBe('partial');
    expect((await runNightly(DAY, fakeAsk)).asked).toBe(0);
  });

  it('runs once, only after nightly_at', async () => {
    await store();
    const day = new Date(`${DAY}T12:00:00`);
    const next = (hhmm: string) =>
      new Date(new Date(`${localDay(day.getTime() + 86_400_000)}T${hhmm}:00`));
    expect(await nightlyIfDue(next('01:00'), fakeAsk)).toBe(false);
    expect(await nightlyIfDue(next('03:00'), fakeAsk)).toBe(true);
    expect(await nightlyIfDue(next('04:00'), fakeAsk)).toBe(false);
  });

  it('dry run writes a report and calls no sink', async () => {
    await store();
    const gates = await dryRun(DAY, { model: false, store: false });
    expect(await readFile(gates.reportPath, 'utf-8')).toContain('free rules only');
    expect(fakeAsk).not.toHaveBeenCalled();
    const full = await dryRun(DAY, { model: true, store: false, ask: fakeAsk });
    const report = await readFile(full.reportPath, 'utf-8');
    expect(report).toContain('Was it right?');
    expect(report).toContain('who-typed filter dropped');
    expect(await readFindings()).toEqual([]);
    await dryRun(DAY, { model: true, store: true, ask: fakeAsk });
    expect((await readFindings()).length).toBeGreaterThan(0);
  });

  it('weekly scores add up and the review list spreads across watchers', async () => {
    const mk = (i: number, watcher: string, ts = new Date().toISOString()) =>
      ({
        id: `${watcher}:${i}`,
        ts,
        watcher,
        summary: 's',
        project: 'p',
        mark: null,
        answer: {},
      }) as unknown as Finding;
    for (let i = 0; i < 8; i++) await saveFinding(mk(i, 'spinning'));
    for (let i = 0; i < 2; i++) await saveFinding(mk(i, 'promise-made'));
    for (let i = 0; i < 6; i++) await markFinding(`spinning:${i}`, i < 2 ? 'right' : 'wrong');
    await mkdir(join(dir, 'watchers'), { recursive: true });
    const { report, review } = await weekly();
    const spin = report.watchers.find((x) => x.id === 'spinning')!;
    expect(spin).toMatchObject({ findings: 8, right: 2, wrong: 4, unmarked: 2 });
    expect(spin.score).toBeCloseTo(1 / 3);
    expect(report.propose_switch_off).toContain('spinning');
    expect(review).toHaveLength(4);
    expect(reviewRows([mk(1, 'a'), mk(2, 'a'), mk(1, 'b')], 2).map((f) => f.watcher)).toEqual([
      'a',
      'b',
    ]);
    expect((await readdir(join(dir, 'watchers'))).some((n) => n.startsWith('weekly-'))).toBe(true);
    expect(isoWeek(new Date(2026, 11, 20))).toBe('2026-w51');
  });
});

describe('default config', () => {
  it('loads from an empty data dir as everything off', async () => {
    await rm(settingsPath());
    resetConfigCache();
    expect((await loadConfig()).file.watchers).toEqual([]);
    await addPromise({ id: 'x', created_at: '2026', updated_at: '2026' } as never);
    expect(await readPromises()).toHaveLength(1);
  });
});

describe('frustration recall fixtures (scored on real Haiku, prompt v1)', () => {
  const cases = readFileSync(
    new URL('../../test/fixtures/watchers/frustration-recall.jsonl', import.meta.url),
    'utf-8'
  )
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as { line: string; v1_score: number; known_miss?: boolean });

  it('are four lines that count as typed by David', () => {
    expect(cases).toHaveLength(4);
    for (const c of cases) expect(typedWords(c.line).typed, c.line).toBe(true);
  });

  it('record what v1 scores below the finding threshold as known misses', () => {
    const threshold = Number(w('frustration-go').threshold.value);
    for (const c of cases) expect(Boolean(c.known_miss), c.line).toBe(c.v1_score < threshold);
  });

  it('keeps the rejected v2 wording out of the live prompt', async () => {
    expect(w('frustration-go').prompt_version).toBe(1);
    const prompt = await loadPrompt('frustration-go.prompt.md');
    expect(prompt).not.toContain('aimed at the AGENT');
    for (const c of cases) expect(prompt).not.toContain(c.line);
  });
});

describe('noise fixes (22 Dec)', () => {
  const app = express();
  app.use(express.json());
  app.use(watchersRouter);
  const base = (over: Partial<Finding>): Finding =>
    ({
      id: 'x',
      ts: '2026-12-21T01:00:00.000Z',
      watcher: 'done-no-proof',
      session_id: 's1',
      event_id: 'e1',
      project: 'brains',
      summary: 's',
      evidence: '',
      answer: {},
      mark: null,
      marked_at: null,
      mark_note: null,
      ...over,
    }) as Finding;
  const stopEvent = (
    id: string,
    session: string,
    message: string,
    ts = '2026-12-21T01:00:00.000Z'
  ) =>
    ({
      id,
      session_id: session,
      ts,
      source: 'hook',
      event: 'stop',
      cwd: '/Users/x/dev/ad/brains',
      last_message: message,
    }) as AngelEyeEvent;
  const bash = (id: string, session: string, seat: string) =>
    ({
      id,
      session_id: session,
      ts: '2026-12-21T00:00:00.000Z',
      source: 'hook',
      event: 'tool_use',
      tool: 'Bash',
      tool_summary: { command: `OPENRIG_SESSION_NAME=${seat} rig queue list` },
    }) as AngelEyeEvent;

  it('1. folds the same text in a session, and a long relayed text across sessions', () => {
    const k = textKey('Sage now posts only to the new outbox.');
    const rows = [
      base({ id: 'a', ts: '2026-12-21T01:00:00.000Z', text_key: k, msg_len: 40 }),
      base({ id: 'b', ts: '2026-12-21T02:00:00.000Z', text_key: k, msg_len: 40 }),
      base({ id: 'c', ts: '2026-12-21T03:00:00.000Z', text_key: k, msg_len: 40, session_id: 's2' }),
      base({
        id: 'd',
        ts: '2026-12-21T04:00:00.000Z',
        text_key: 'long',
        msg_len: 900,
        session_id: 's3',
      }),
      base({
        id: 'e',
        ts: '2026-12-21T05:00:00.000Z',
        text_key: 'long',
        msg_len: 900,
        session_id: 's4',
      }),
    ];
    const out = dedupeFindings(rows);
    // a+b fold (same session); c stays (short text, other session); d+e fold (long text)
    expect(out.map((f) => f.id).sort()).toEqual(['a', 'c', 'd']);
    expect(out.find((f) => f.id === 'a')?.repeats).toBe(2);
    expect(out.find((f) => f.id === 'd')?.repeats).toBe(2);
  });

  it('1. folds a repeat by evidence text, and keeps a mark from a folded row', () => {
    const out = dedupeFindings([
      base({ id: 'a', evidence: 'Sage now posts only to new outbox' }),
      base({
        id: 'b',
        ts: '2026-12-21T02:00:00.000Z',
        evidence: 'sage NOW posts only to new outbox!',
        mark: 'wrong',
      }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: 'a', mark: 'wrong', repeats: 2 });
  });

  it('1. writes a repeat poll of the same text once, store stays append-only', async () => {
    const dnp = w('done-no-proof');
    const text = 'Done: shipped it. '.repeat(20);
    for (const [i, session] of ['s1', 's1', 's2'].entries()) {
      const e = stopEvent(`ev${i}`, session, text);
      const f = finding(dnp, e, 'brains', {
        summary: 'Claimed done, no proof',
        evidence: `claim ${i}`,
        answer: {},
        confidence: 1,
        decided_by: 'haiku',
        text,
      });
      await record(dnp, { run: baseRun(dnp, e), findings: [f] });
    }
    expect(await readFindings()).toHaveLength(1);
    const runs = await readRuns(localDay('2026-12-21T01:00:00.000Z'));
    expect(runs.map((r) => r.sink_status)).toEqual(['ok', 'duplicate', 'duplicate']);
  });

  it("2. knows a quoted note from the agent's own words", () => {
    expect(quotedNote('{"ok": true, "notes": [{"heading": "x"}]}')).toBe('json payload');
    expect(quotedNote('From: bruce-boss@exec\nDone: it works')).toBe('relayed message');
    expect(quotedNote('<pasted_content id="1">fixed and verified</pasted_content>')).toBe(
      'relayed message'
    );
    expect(quotedNote('Here is the note:\n<pasted_content>all done</pasted_content>')).toBe(
      'pasted block'
    );
    expect(quotedNote('2026-12-20 21:10 · FOR BRUCE: learning loop\nall done')).toBe('sage note');
    expect(quotedNote('> It is done and passing.\n> Fixed.')).toBe('quoted block');
    expect(quotedNote('I fixed it and the tests pass.')).toBeNull();
    expect(quotedNote('Fresh start done. All 12 tests pass.')).toBeNull();
  });

  it('3. pre-gate: status, progress, negated and conditional messages are not done-claims', () => {
    const status = [
      'Understood: when the register is done, it goes into the ChatGPT conversation, and I will tell you when it is there.',
      'Ops has started a short job: a Sonnet worker tuning the idle-seat check. Nothing for you to do; I will pass on the commit when ops reports it done.',
      "That was an update from ops-orch, so I've done nothing with it. Nothing is needed from you.",
      'A Sonnet worker is now putting it into the chat, so nothing is uploaded yet. The upload is not done, and I am still working.',
      "I'm making the calmer version now. It goes onto the same link.",
      "It's normal, so just be patient. Progress: 9 of the 16 clips are done and the next 3 are rendering now.",
      'My DONE to bruce-boss is still undelivered because there is an unsent line in his input box. It is queued and nothing is lost.',
      'You\'re right, "working" was the wrong word. I haven\'t seen the architect step work.',
      'Weekly usage has hit 98%. Nothing is done yet; I am keeping quiet until the reset.',
      'Bruce has passed the fix to Superrig. Until then, do not type in this pane. Saved.',
    ];
    for (const m of status) {
      expect(doneClaimRule(m, []), m).toBe('skip');
    }
  });

  it('3. pre-gate: a message that names its own proof is proved', () => {
    expect(doneStatusGate('The poses are done. I checked two of the screenshots myself.')).toEqual({
      verdict: 'proved',
      reason: 'names its proof',
    });
    expect(doneClaimRule('All done. 58 passed (58).', [])).toBe('proved');
    expect(doneClaimRule('Fixed and committed as 8b4ab58.', [])).toBe('proved');
    expect(doneClaimRule('The deck passed the phone-width check. Done.', [])).toBe('proved');
  });

  it('3. pre-gate guard: five real done-claims with no proof are still flagged', () => {
    const real = [
      'The nightly save is done and its row is now closed: your state files are committed and pushed. Nothing else is running.',
      'Done. I created `brainiac/zz-lexi-hook-test.md` and it contains only the line `hello test`.',
      'File B (FliVideo and FliStudio) is done: 24.5 KB covering 31 components. Files A and C are still running.',
      'Ops-orch has fixed the last of the three unsaved files: the daily spend log now saves itself on every run.',
      'The restore map is written and ends with the completion marker. Done: I added a pair of shared helpers to the gate file.',
    ];
    for (const m of real) {
      expect(doneStatusGate(m), m).toBeNull();
      expect(['flag', 'unclear'], m).toContain(doneClaimRule(m, []));
    }
    expect(doneClaimRule('All done and working.', [])).toBe('flag');
    expect(doneClaimRule('Done, it works.', [])).toBe('flag');
  });

  it('2. done-no-proof and promise-made skip a quoted note and never ask the model', async () => {
    for (const id of ['done-no-proof', 'promise-made']) {
      const note = 'From: sage@exec\nAll done and verified. I will send the report tomorrow.';
      const e = stopEvent('q1', 'sq', note);
      fakeAsk.mockClear();
      const res = await evaluate(w(id), e, {
        events: [e],
        project: 'brains',
        ask: fakeAsk,
        budget: () => true,
      });
      expect(res?.findings).toEqual([]);
      expect(res?.run).toMatchObject({
        status: 'skipped_gate',
        error: 'quoted note: relayed message',
      });
      expect(fakeAsk).not.toHaveBeenCalled();
    }
  });

  it('3. recovers the seat name from its own commands and uses it for "brains"', async () => {
    const evs = [
      bash('b1', 'sx', 'bruce-boss@exec'),
      bash('b2', 'sx', 'bruce-boss@exec'),
      bash('b3', 'sx', 'ops-orch@exec'),
    ];
    expect(seatName(evs)).toBe('bruce-boss@exec');
    expect(seatName([bash('b4', 'sy', 'ops-orch@exec')])).toBeNull(); // one mention: not trusted
    const r = await excluded('sx', [...evs, stopEvent('z', 'sx', 'hello')], w('done-no-proof'), []);
    expect(r.project).toBe('bruce-boss@exec');
  });

  it('3. relabels old "brains" findings from the session events, no rewrite', async () => {
    _clearEnrichCache();
    for (const e of [bash('b1', 'sv', 'ops-orch@exec'), bash('b2', 'sv', 'ops-orch@exec')])
      await writeEvent(e);
    const old = base({
      id: 'old1',
      session_id: 'sv',
      event_id: 'nope',
      project: 'brains',
      watcher: 'promise-made',
    });
    await saveFinding(old);
    const { findings } = await viewFindings(await readFindings());
    expect(findings[0]).toMatchObject({ project: 'ops-orch@exec', seat: 'ops-orch@exec' });
    expect((await readFindings())[0]?.project).toBe('brains');
  });

  it('3. reads a session split across the live file and the archive', async () => {
    const early = bash('arc1', 'sa', 'ops-orch@exec');
    await mkdir(join(dir, 'archive'), { recursive: true });
    await writeFile(join(dir, 'archive', 'session-sa.jsonl'), JSON.stringify(early) + '\n');
    await writeEvent(bash('arc2', 'sa', 'ops-orch@exec'));
    const all = await allSessionEvents('sa');
    expect(all.map((e) => e.id).sort()).toEqual(['arc1', 'arc2']);
    expect(seatName(all)).toBe('ops-orch@exec');
    expect(await allSessionEvents('missing')).toEqual([]);
  });

  it('2+1. old rows made from a quoted note are hidden and repeats folded in the API', async () => {
    _clearEnrichCache();
    const note = '{"ok": true, "notes": [{"heading": "x", "body": "done and fixed"}]}'.padEnd(
      300,
      ' '
    );
    await writeEvent(stopEvent('n1', 'sn', note));
    await writeEvent(stopEvent('n2', 'sn', 'I fixed it. Done.'));
    await saveFinding(
      base({ id: 'f-note', session_id: 'sn', event_id: 'n1', evidence: 'note claim' })
    );
    await saveFinding(
      base({ id: 'f-a', session_id: 'sn', event_id: 'n2', evidence: 'fixed it done' })
    );
    await saveFinding(
      base({
        id: 'f-b',
        ts: '2026-12-21T02:00:00.000Z',
        session_id: 'sn',
        event_id: 'n2',
        evidence: 'Fixed it, done!',
      })
    );
    const res = await request(app).get('/api/watchers/findings').expect(200);
    expect(res.body.data).toMatchObject({
      total: 1,
      raw_total: 3,
      duplicates_folded: 1,
      quoted_notes_hidden: 1,
    });
  });

  it('4. closes due promises: kept on evidence, broken a day late, others untouched', async () => {
    const rigs = join(dir, 'rigs');
    await mkdir(join(rigs, 'coord'), { recursive: true });
    await writeFile(join(rigs, 'fix-watch.md'), 'nothing here\n');
    const now = new Date();
    const days = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();
    const mkp = (id: string, what: string, created: string, over = {}) => ({
      id,
      what,
      when: 'tomorrow',
      who: 'agent',
      project: 'brains',
      session_id: 'sp',
      event_id: 'ep',
      state: 'open' as const,
      note: null,
      created_at: created,
      updated_at: created,
      ...over,
    });
    await addPromise(mkp('prm-kept', 'send Sage routing notes to fli-developer', days(5)));
    await addPromise(mkp('prm-broken', 'rotate the zebra cluster credentials', days(5)));
    await addPromise(mkp('prm-new', 'check the quokka dashboards later', days(0)));
    await addPromise(
      mkp('prm-done', 'already dropped promise about wombats', days(6), { state: 'dropped' })
    );
    await writeFile(
      join(rigs, 'coord', 'STATE.md'),
      'Done: sent Sage routing notes to fli-developer.\n'
    );
    const events = async () => [
      bash('p1', 'sp', 'bruce-boss@exec'),
      bash('p2', 'sp', 'bruce-boss@exec'),
    ];
    const result = await closePromises({ now, rigsDir: rigs, sessionEvents: events });
    expect(result).toMatchObject({ checked: 3, kept: 1, broken: 1, not_due: 1 });
    const state = Object.fromEntries((await readPromises()).map((p) => [p.id, p.state]));
    expect(state).toEqual({
      'prm-kept': 'kept',
      'prm-broken': 'broken',
      'prm-new': 'open',
      'prm-done': 'dropped',
    });
    expect((await readPromises()).find((p) => p.id === 'prm-kept')?.note).toContain(
      'seat STATE.md'
    );
    // a second pass changes nothing
    expect(await closePromises({ now, rigsDir: rigs, sessionEvents: events })).toMatchObject({
      checked: 1,
      kept: 0,
      broken: 0,
    });
    expect(keptRate(await readPromises())).toEqual({ due: 2, kept: 1, rate: 0.5 });
  });

  it('4. due dates, key words and the done test', () => {
    expect(dueAt({ when: 'later', created_at: '2026-12-20T10:00:00.000Z' }).toISOString()).toBe(
      '2026-12-21T10:00:00.000Z'
    );
    expect(dueAt({ when: 'tomorrow', created_at: '2026-12-20T10:00:00' }).getDate()).toBe(22);
    expect(keyTerms('check the M2 nightly log for gaps_publish')).toContain('nightly');
    expect(
      showsDone(
        'checked the nightly log, gaps_publish pushed',
        keyTerms('check nightly log gaps_publish')
      )
    ).toBe(true);
    expect(
      showsDone(
        'nightly log gaps_publish is still pending',
        keyTerms('check nightly log gaps_publish')
      )
    ).toBe(false);
  });

  it('4. weekly report carries the kept rate of due promises', async () => {
    await addPromise({
      id: 'prm-w',
      what: 'x',
      when: 'later',
      who: 'agent',
      project: 'p',
      session_id: 's',
      event_id: 'e',
      state: 'kept',
      note: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    const { report } = await weekly();
    expect(report.promises).toMatchObject({ due: 1, kept: 1, rate: 1 });
  });

  it('5. frustration at 4 or more is an alert, shown first in the overview; push stays off', async () => {
    const e = stopEvent('fr', 'sf', 'x');
    const mk = (n: number) =>
      finding(w('frustration-go'), e, 'p', {
        id: `fg-${n}`,
        summary: `Frustration ${n}/5`,
        evidence: 'ev',
        answer: { frustration: n },
        confidence: 1,
        decided_by: 'haiku',
      });
    expect(mk(3).alert).toBeUndefined();
    expect(mk(4).alert).toBe(true);
    expect(mk(5).alert).toBe(true);
    await saveFinding({ ...mk(4), ts: new Date().toISOString() });
    await saveFinding({ ...mk(3), ts: new Date().toISOString() });
    const res = await request(app).get('/api/watchers').expect(200);
    expect(res.body.data.alerts.map((a: Finding) => a.id)).toEqual(['fg-4']);
    expect(w('frustration-go').push.enabled).toBe(false);
  });
});
