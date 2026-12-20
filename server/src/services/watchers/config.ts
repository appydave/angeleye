import { readFile, writeFile, rename } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import type { WatcherSettings, WatchersFile } from '@appystack/shared';
import { getDataDir } from '../registry.service.js';
import { logger } from '../../config/logger.js';
import { DEFAULT_WATCHERS_FILE } from './defaults.js';

const watcherSchema = z.object({
  id: z.enum([
    'frustration-go',
    'promise-made',
    'video-idea-outcome',
    'done-no-proof',
    'asked-not-looked',
    'spinning',
  ]),
  title: z.string(),
  enabled: z.boolean(),
  mode: z.enum(['off', 'dry_run', 'live']),
  reads: z.object({
    event: z.enum(['user_prompt', 'stop', 'tool_failure', 'session_batch']),
    fields: z.array(z.string()),
    context: z.object({ previous_agent_message_chars: z.number().optional() }).optional(),
    max_chars: z.number().int().positive(),
  }),
  gate: z.union([
    z.object({ kind: z.literal('none') }),
    z.object({ kind: z.literal('word_check'), id: z.string() }),
  ]),
  when: z.object({ kind: z.enum(['live', 'nightly']), nightly_at: z.string().optional() }),
  model: z.string(),
  prompt_file: z.string().optional(),
  prompt_version: z.number().int(),
  rule_version: z.number().int(),
  threshold: z.object({
    field: z.string(),
    op: z.enum(['>=', '==', '>']),
    value: z.union([z.number(), z.boolean(), z.string()]),
  }),
  limits: z.object({
    max_per_day: z.number().int().nonnegative(),
    daily_cost_cap_usd: z.number().nonnegative(),
    timeout_ms: z.number().int().positive(),
  }),
  exclude_project_dirs: z.array(z.string()),
  push: z.object({ enabled: z.boolean(), target: z.string() }),
});

const fileSchema = z.object({
  version: z.literal(1),
  machine_enabled: z.record(z.string(), z.boolean()),
  ignore_pii_flags: z.array(z.string()).default([]),
  watchers: z.array(z.unknown()),
});

export interface LoadedConfig {
  file: WatchersFile;
  errors: string[];
}

const OFF: WatchersFile = { version: 1, machine_enabled: {}, ignore_pii_flags: [], watchers: [] };

/** Validate a parsed watchers.json. A bad record disables only that watcher. */
export function parseWatchersFile(raw: unknown): LoadedConfig {
  const outer = fileSchema.safeParse(raw);
  if (!outer.success) {
    return { file: OFF, errors: [`watchers.json rejected: ${outer.error.issues[0]?.message}`] };
  }
  const errors: string[] = [];
  const watchers: WatcherSettings[] = [];
  for (const record of outer.data.watchers) {
    const parsed = watcherSchema.safeParse(record);
    if (parsed.success) {
      watchers.push(parsed.data);
    } else {
      const id = (record as { id?: string } | null)?.id ?? '?';
      const issue = parsed.error.issues[0];
      errors.push(`watcher ${id} disabled: ${issue?.path.join('.')} ${issue?.message}`);
    }
  }
  return { file: { ...outer.data, watchers }, errors };
}

export function watchersDir(): string {
  return join(getDataDir(), 'watchers');
}

export function settingsPath(): string {
  return join(getDataDir(), 'watchers.json');
}

let cache: (LoadedConfig & { path: string }) | null = null;

export async function loadConfig(force = false): Promise<LoadedConfig> {
  const path = settingsPath();
  if (cache && cache.path === path && !force) return cache;
  if (!existsSync(path)) return { file: OFF, errors: [] };
  try {
    cache = { path, ...parseWatchersFile(JSON.parse(await readFile(path, 'utf-8'))) };
  } catch (err) {
    cache = { path, file: OFF, errors: [`watchers.json unreadable: ${(err as Error).message}`] };
  }
  for (const e of cache.errors) logger.warn(e);
  return cache;
}

export function resetConfigCache(): void {
  cache = null;
}

/** Write the default settings once; never overwrites David's file. */
export async function seedSettings(): Promise<void> {
  const path = settingsPath();
  if (existsSync(path)) return;
  await writeFile(`${path}.tmp`, JSON.stringify(DEFAULT_WATCHERS_FILE, null, 2), 'utf-8');
  await rename(`${path}.tmp`, path);
}

/** This machine's key in ~/.config/appydave/machines.json, or null. */
export function machineId(
  host: string = hostname(),
  machinesPath: string = join(homedir(), '.config', 'appydave', 'machines.json')
): string | null {
  if (process.env.ANGELEYE_MACHINE_ID) return process.env.ANGELEYE_MACHINE_ID;
  try {
    const { machines } = JSON.parse(readFileSync(machinesPath, 'utf-8')) as {
      machines: Record<string, { tailscale_name?: string }>;
    };
    const short = host.toLowerCase().replace(/\.local$/, '');
    for (const [key, m] of Object.entries(machines)) {
      if (m.tailscale_name?.toLowerCase() === short || key === short) return key;
    }
  } catch {
    /* no registry: machine is unknown, so off */
  }
  return null;
}

export function machineOn(file: WatchersFile, id: string | null = machineId()): boolean {
  return id !== null && file.machine_enabled[id] === true;
}
