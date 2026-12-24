/** Stored events of one local day, per session (live and archived). */
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { AngelEyeEvent } from '@appystack/shared';
import { _archiveDir, _sessionsDir } from '../registry.service.js';
import { getSessionEvents } from '../sessions.service.js';
import { localDay } from './store.js';
import { maskOrBlank } from '../mask.service.js';

export interface DaySession {
  sessionId: string;
  /** Every event of the session (context). */
  events: AngelEyeEvent[];
  /** Only the events that happened on the day. */
  today: AngelEyeEvent[];
}

export async function sessionsOn(day: string): Promise<DaySession[]> {
  const ids = new Set<string>();
  const start = new Date(`${day}T00:00:00`).getTime();
  for (const dir of [_sessionsDir(), _archiveDir()]) {
    let names: string[] = [];
    try {
      names = await readdir(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      const id = name.match(/^session-(.+)\.jsonl$/)?.[1];
      if (!id || ids.has(id)) continue;
      if ((await stat(join(dir, name))).mtimeMs >= start) ids.add(id);
    }
  }
  const out: DaySession[] = [];
  for (const sessionId of ids) {
    // Old stored events are not masked, and reports and model calls quote them
    const events = maskOrBlank(await getSessionEvents(sessionId));
    const today = events.filter((e) => localDay(e.ts) === day);
    if (today.length) out.push({ sessionId, events, today });
  }
  return out;
}
