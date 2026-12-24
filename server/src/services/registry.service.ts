import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Registry, RegistryEntry } from '@appystack/shared';
import { logger } from '../config/logger.js';
import { maskOrBlank } from './mask.service.js';

// Module-level base dir — overridable via _setDataDir (test-only)
let _baseDir: string = join(homedir(), '.claude', 'angeleye');

export function _sessionsDir(): string {
  return join(_baseDir, 'sessions');
}
export function _archiveDir(): string {
  return join(_baseDir, 'archive');
}
export function _auditDir(): string {
  return join(_baseDir, 'audit');
}
export function _enrichmentsDir(): string {
  return join(_baseDir, 'enrichments');
}
export function _enrichmentsLogPath(): string {
  return join(_baseDir, 'enrichments.jsonl');
}
export function _registryPath(): string {
  return join(_baseDir, 'registry.json');
}
export function _workspacesPath(): string {
  return join(_baseDir, 'workspaces.json');
}
export function _rawTranscriptsDir(): string {
  return join(_baseDir, 'raw-transcripts');
}
export function _schemaObservationsPath(): string {
  return join(_baseDir, 'schema-observations.jsonl');
}
export function _unknownHooksPath(): string {
  return join(_baseDir, 'unknown-hooks.jsonl');
}

/**
 * Override the base data directory. Intended for tests only — prefix signals test-only usage.
 * Also resets the write queue so tests start clean.
 */
export function _setDataDir(dir: string): void {
  _baseDir = dir;
  writeQueue = Promise.resolve();
}

/** Returns the current base data directory (e.g. ~/.claude/angeleye). */
export function getDataDir(): string {
  return _baseDir;
}

export async function initAngelEyeDirs(): Promise<void> {
  const sessionsDir = _sessionsDir();
  const archiveDir = _archiveDir();
  const auditDir = _auditDir();
  const registryPath = _registryPath();
  const workspacesPath = _workspacesPath();

  await mkdir(sessionsDir, { recursive: true });
  await mkdir(archiveDir, { recursive: true });
  await mkdir(auditDir, { recursive: true });
  await mkdir(_enrichmentsDir(), { recursive: true });
  await mkdir(_rawTranscriptsDir(), { recursive: true });

  if (!existsSync(registryPath)) {
    await writeFile(registryPath, JSON.stringify({}), 'utf-8');
    logger.info({ path: registryPath }, 'Created registry.json');
  }

  if (!existsSync(workspacesPath)) {
    await writeFile(workspacesPath, JSON.stringify({ workspaces: [] }), 'utf-8');
    logger.info({ path: workspacesPath }, 'Created workspaces.json');
  }
}

export async function readRegistry(): Promise<Registry> {
  try {
    const raw = await readFile(_registryPath(), 'utf-8');
    return JSON.parse(raw) as Registry;
  } catch (err) {
    logger.warn({ err }, 'Could not read registry.json, returning empty registry');
    return {};
  }
}

// Serial write queue — prevents lost-update race when concurrent sessions post hooks simultaneously
let writeQueue: Promise<void> = Promise.resolve();

/** Updates that depend on the row are given as a function, which reads it in the same queued step. */
type RegistryUpdates =
  | Partial<RegistryEntry>
  | ((row: RegistryEntry | undefined) => Partial<RegistryEntry>);

export function updateRegistry(sessionId: string, updates: RegistryUpdates): Promise<void> {
  writeQueue = writeQueue
    .then(() => _doUpdateRegistry(sessionId, updates))
    .catch((err) => {
      logger.error({ err, sessionId }, 'Registry write failed — queue continues');
    });
  return writeQueue;
}

async function _doUpdateRegistry(sessionId: string, change: RegistryUpdates): Promise<void> {
  try {
    const registry = await readRegistry();
    // Names, first prompts and the like are copies of session text
    const updates = maskOrBlank(
      typeof change === 'function' ? change(registry[sessionId]) : change
    );
    const existing = registry[sessionId] ?? {};

    // Self-heal sparse entries: fill in missing fields from incoming data
    const ts = updates.last_active ?? new Date().toISOString();
    const projectDir =
      updates.project_dir ?? (existing as Partial<RegistryEntry>).project_dir ?? '';
    const derivedProject =
      projectDir.length > 0 ? (projectDir.split('/').filter(Boolean).pop() ?? projectDir) : '';

    const healed: Partial<RegistryEntry> = {
      status: 'active',
      started_at: ts,
      project: derivedProject || undefined,
      project_dir: projectDir || undefined,
      name: null,
      tags: [],
      workspace_id: null,
      source: 'hook',
    };

    registry[sessionId] = {
      ...healed,
      ...(existing as Partial<RegistryEntry>),
      session_id: sessionId,
      ...updates,
    } as RegistryEntry;

    const tmp = _registryPath() + '.tmp';
    await writeFile(tmp, JSON.stringify(registry, null, 2), 'utf-8');
    await rename(tmp, _registryPath());
  } catch (err) {
    logger.error({ err, sessionId }, 'Failed to update registry');
    throw err;
  }
}

/**
 * Change many existing rows in one write. `change` returns null to leave a row alone; ids with no row
 * are ignored. Resolves to the number changed, and rejects if the write fails.
 */
export function updateRegistryRows(
  ids: string[],
  change: (row: RegistryEntry) => Partial<RegistryEntry> | null
): Promise<number> {
  const result = writeQueue.then(async () => {
    const registry = await readRegistry();
    let changed = 0;
    for (const id of ids) {
      const row = registry[id];
      const updates = row && change(row);
      if (!updates) continue;
      registry[id] = { ...row, ...maskOrBlank(updates) };
      changed++;
    }
    if (changed > 0) {
      const tmp = _registryPath() + '.tmp';
      await writeFile(tmp, JSON.stringify(registry, null, 2), 'utf-8');
      await rename(tmp, _registryPath());
    }
    return changed;
  });
  writeQueue = result.then(
    () => undefined,
    (err) => logger.error({ err }, 'Registry write failed — queue continues')
  );
  return result;
}
