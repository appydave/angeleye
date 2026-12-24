/** A session is loaded, and masked whole, only for an event that some watcher reads. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { AngelEyeEvent } from '@appystack/shared';
import { _setDataDir, initAngelEyeDirs } from '../registry.service.js';
import { getSessionEvents, writeEvent } from '../sessions.service.js';
import { resetConfigCache, settingsPath } from './config.js';
import { DEFAULT_WATCHERS_FILE } from './defaults.js';
import { _setWatcherDeps, drainWatchers, observe } from './runner.js';
import { readRuns, localDay } from './store.js';

vi.mock('../sessions.service.js', async (actual) => {
  const real = await actual<typeof import('../sessions.service.js')>();
  return { ...real, getSessionEvents: vi.fn(real.getSessionEvents) };
});

let dir: string;

/** The default watchers, with only the named ones switched on. */
const settings = async (...on: string[]) => {
  const file = structuredClone(DEFAULT_WATCHERS_FILE);
  file.machine_enabled = { test: true };
  for (const w of file.watchers) w.enabled = on.includes(w.id);
  await writeFile(settingsPath(), JSON.stringify(file));
  resetConfigCache();
};
const see = async (event: AngelEyeEvent['event']) => {
  const e: AngelEyeEvent = {
    id: event,
    session_id: 's',
    ts: new Date().toISOString(),
    source: 'hook',
    event,
  };
  await writeEvent(e);
  observe(e);
  await drainWatchers();
};

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'angeleye-runner-load-'));
  _setDataDir(dir);
  await initAngelEyeDirs();
  vi.stubEnv('ANGELEYE_MACHINE_ID', 'test');
  vi.mocked(getSessionEvents).mockClear();
  _setWatcherDeps({
    ask: async () => {
      throw new Error('no model in this test');
    },
  });
});

afterEach(async () => {
  vi.unstubAllEnvs();
  _setWatcherDeps({});
  await rm(dir, { recursive: true, force: true });
});

describe('loading the session', () => {
  it.each([
    ['tool_failure', ['frustration-go', 'promise-made']],
    ['stop', ['spinning']],
    ['user_prompt', ['promise-made', 'spinning']],
  ] as const)('does not happen for a %s that no watcher reads', async (event, on) => {
    await settings(...on);
    await see(event);
    expect(getSessionEvents).not.toHaveBeenCalled();
    expect(await readRuns(localDay())).toEqual([]);
  });

  it.each([
    ['user_prompt', ['frustration-go']],
    // frustration-go reads prompts, and also checks each stop
    ['stop', ['frustration-go']],
    ['tool_failure', ['spinning']],
  ] as const)('happens once for a %s that one reads', async (event, on) => {
    await settings(...on);
    await see(event);
    expect(getSessionEvents).toHaveBeenCalledTimes(1);
  });
});
