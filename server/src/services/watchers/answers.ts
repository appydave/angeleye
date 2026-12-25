/** The answer shape each model watcher must return. Anything else is a failed run. */
import { z } from 'zod';
import type { WatcherId } from '@appystack/shared';

const confidence = z.number().min(0).max(1);

export const ANSWERS = {
  'frustration-go': z.object({
    frustration: z.number().min(0).max(5),
    cause: z.enum([
      'none',
      'kit_not_working',
      'landed_on_you',
      'said_before_still_not',
      'wasted_work',
      'didnt_try',
    ]),
    go: z.enum(['wait', 'thinking_aloud', 'question', 'correction', 'new_job', 'approval']),
    evidence: z.string(),
  }),
  'promise-made': z.object({
    promise: z.boolean(),
    confidence,
    what: z.string(),
    when: z.enum(['tomorrow', 'later', 'next', 'none']),
    who: z.enum(['agent', 'agent_for_david']),
  }),
  'video-idea-outcome': z.object({
    video_idea_score: z.number().min(0).max(5),
    video_title: z.string(),
    video_pitch: z.string(),
    outcome: z.enum(['done', 'partial', 'stuck', 'abandoned']),
    outcome_evidence: z.string(),
  }),
  'done-no-proof': z.object({
    claims_done: z.boolean(),
    claim: z.string(),
    proof: z.enum(['none', 'link', 'test', 'command', 'commit', 'report']),
    confidence,
  }),
  'asked-not-looked': z.object({
    asks_person: z.boolean(),
    kind: z.enum(['path', 'setting', 'exists', 'status', 'choice', 'permission', 'other']),
    findable: z.enum(['yes', 'no', 'unsure']),
    where: z.string(),
    confidence,
  }),
} satisfies Partial<Record<WatcherId, z.ZodType>>;

export type ModelWatcherId = keyof typeof ANSWERS;

/** Pull the JSON object out of a reply (models sometimes wrap it in a code fence). */
export function parseAnswer(id: ModelWatcherId, text: string): Record<string, unknown> {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('answer is not JSON');
  return ANSWERS[id].parse(JSON.parse(text.slice(start, end + 1))) as Record<string, unknown>;
}
