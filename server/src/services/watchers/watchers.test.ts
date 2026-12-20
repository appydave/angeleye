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
  errorSignature,
  promiseGate,
  spinning,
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
import { loadPrompt } from './evaluate.js';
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
        '<pasted_content id="1">the garden hose keeps leaking by the shed</pasted_content id="1">'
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
    expect((await request(app).get('/api/watchers/findings/count')).body.data.new).toBeGreaterThan(
      0
    );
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
