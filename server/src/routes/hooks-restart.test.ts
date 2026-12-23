import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import type { RegistryEntry } from '@appystack/shared';
import {
  _setDataDir,
  initAngelEyeDirs,
  readRegistry,
  updateRegistry,
} from '../services/registry.service.js';
import { createHooksRouter, drainHookQueue } from './hooks.js';

// SessionStart arrives again, with the same id, on a resume and after a compaction.

let testDir: string;
let app: express.Express;

beforeEach(async () => {
  testDir = await mkdtemp(join(tmpdir(), 'angeleye-restart-test-'));
  _setDataDir(testDir);
  await initAngelEyeDirs();
  app = express();
  app.use(express.json());
  app.use(createHooksRouter({ emit: () => {} } as never));
});

afterEach(async () => {
  await drainHookQueue();
  await rm(testDir, { recursive: true, force: true });
});

const ID = 'ses-restart';

async function hook(name: string, extra: object = {}): Promise<RegistryEntry> {
  await request(app)
    .post(`/hooks/${name}`)
    .send({ session_id: ID, cwd: '/w/alpha', ...extra });
  await drainHookQueue();
  return (await readRegistry())[ID]!;
}

/** A row that is already there when the start arrives. */
const seed = (row: Partial<RegistryEntry>) =>
  updateRegistry(ID, { last_active: '2026-01-01T00:00:00.000Z', ...row });

describe('a second SessionStart', () => {
  it('keeps name, tags, workspace, start time and the rest of the row', async () => {
    const first = await hook('SessionStart', { source: 'startup' });
    await updateRegistry(ID, {
      name: 'kept name',
      tags: ['kept-tag'],
      workspace_id: 'ws-1',
      continued_from: [{ id: 'ses-parent', via: 'clear' }],
      first_real_prompt: 'kept prompt',
    });
    await hook('SessionEnd');
    await new Promise((done) => setTimeout(done, 5));

    const row = await hook('SessionStart', { source: 'resume' });

    expect(row).toMatchObject({
      name: 'kept name',
      tags: ['kept-tag'],
      workspace_id: 'ws-1',
      continued_from: [{ id: 'ses-parent', via: 'clear' }],
      first_real_prompt: 'kept prompt',
      started_at: first.started_at,
      project: 'alpha',
      source: 'hook',
      status: 'active',
    });
    expect(row.last_active > first.last_active).toBe(true);
  });

  it('keeps the project when a compaction reports a folder inside it', async () => {
    await hook('SessionStart', { source: 'startup' });

    const row = await hook('SessionStart', { source: 'compact', cwd: '/w/alpha/server' });

    expect(row.project).toBe('alpha');
    expect(row.project_dir).toBe('/w/alpha/server');
  });

  it('does not blank the folder when the start carries none', async () => {
    await hook('SessionStart');

    const row = await hook('SessionStart', { cwd: undefined });

    expect(row).toMatchObject({ project: 'alpha', project_dir: '/w/alpha' });
  });

  it('keeps an agent_run class', async () => {
    await seed({ session_kind: 'main', session_class: 'agent_run' });

    const row = await hook('SessionStart', { source: 'compact' });

    expect(row.session_class).toBe('agent_run');
  });

  it('shows an imported scripted run that is resumed, and keeps it marked as imported', async () => {
    await seed({ source: 'transcript', session_class: 'machine_signal', name: 'imported' });

    const row = await hook('SessionStart', { source: 'resume' });

    expect(row).toMatchObject({
      session_class: 'dialog',
      source: 'transcript',
      name: 'imported',
      status: 'active',
    });
  });

  it('leaves a subagent row a subagent', async () => {
    await seed({
      session_kind: 'subagent',
      teammate_id: 'team-lead',
      session_class: 'subagent_leg',
    });

    const row = await hook('SessionStart', { source: 'resume' });

    expect(row).toMatchObject({
      session_kind: 'subagent',
      teammate_id: 'team-lead',
      session_class: 'subagent_leg',
    });
  });

  it('leaves a subprocess row a subprocess', async () => {
    await seed({ session_kind: 'subprocess' });

    const row = await hook('SessionStart', { source: 'resume' });

    expect(row.session_kind).toBe('subprocess');
  });

  it('gives a row made by an earlier event its kind, class and harness project', async () => {
    const cwd = '/h/.paperclip/instances/i/workspaces/0a0a0a0a-0a0a-0a0a-0a0a-0a0a0a0a0a0a';
    await hook('InstructionsLoaded', { cwd });

    const row = await hook('SessionStart', { cwd });

    expect(row).toMatchObject({
      project: 'paperclip',
      session_kind: 'main',
      session_class: 'machine_signal',
    });
  });
});
