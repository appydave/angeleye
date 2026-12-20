import type { WatcherId, WatcherSettings, WatchersFile } from '@appystack/shared';

const HAIKU = 'haiku';

function watcher(
  id: WatcherId,
  title: string,
  over: Partial<WatcherSettings> & Pick<WatcherSettings, 'reads' | 'threshold'>
): WatcherSettings {
  return {
    id,
    title,
    enabled: true,
    mode: 'live',
    gate: { kind: 'none' },
    when: { kind: 'live' },
    model: HAIKU,
    prompt_file: `${id}.prompt.md`,
    prompt_version: 1,
    rule_version: 1,
    limits: { max_per_day: 200, daily_cost_cap_usd: 0.15, timeout_ms: 20_000 },
    exclude_project_dirs: [],
    push: { enabled: false, target: 'none' },
    ...over,
  };
}

export const DEFAULT_WATCHERS_FILE: WatchersFile = {
  version: 1,
  machine_enabled: { 'm4-mini': true },
  // David, 20 Dec: sanitise rather than skip. These four match file paths, commit hashes,
  // Tailscale IPs and addresses (all redacted before sending) and excluded the 22 longest
  // sessions, two thirds of the day. Real key types still exclude the session.
  ignore_pii_flags: ['generic_base64_secret', 'generic_secret', 'email', 'ipv4'],
  watchers: [
    watcher('frustration-go', 'Frustration + is this a go', {
      reads: {
        event: 'user_prompt',
        fields: ['prompt', 'previous_agent_message'],
        context: { previous_agent_message_chars: 600 },
        max_chars: 1500,
      },
      prompt_version: 2,
      threshold: { field: 'frustration', op: '>=', value: 4 },
      limits: { max_per_day: 400, daily_cost_cap_usd: 0.15, timeout_ms: 20_000 },
      push: { enabled: false, target: 'sage' },
    }),
    watcher('promise-made', 'Promise made', {
      reads: { event: 'stop', fields: ['last_message', 'project'], max_chars: 2000 },
      gate: { kind: 'word_check', id: 'promise' },
      prompt_version: 2,
      threshold: { field: 'confidence', op: '>=', value: 0.8 },
      limits: { max_per_day: 500, daily_cost_cap_usd: 0.2, timeout_ms: 20_000 },
      push: { enabled: false, target: 'todo' },
    }),
    watcher('video-idea-outcome', 'Video idea + session outcome', {
      reads: { event: 'session_batch', fields: ['digest'], max_chars: 800 },
      when: { kind: 'nightly', nightly_at: '02:00' },
      threshold: { field: 'video_idea_score', op: '>=', value: 4 },
      push: { enabled: false, target: 'content-calendar' },
    }),
    watcher('done-no-proof', '"Done" with no proof', {
      reads: { event: 'stop', fields: ['last_message', 'turn.tool_summary'], max_chars: 2000 },
      gate: { kind: 'word_check', id: 'done-claim' },
      prompt_version: 2,
      threshold: { field: 'confidence', op: '>=', value: 0.8 },
      limits: { max_per_day: 200, daily_cost_cap_usd: 0.1, timeout_ms: 20_000 },
    }),
    watcher('asked-not-looked', 'Asked instead of looking', {
      reads: {
        event: 'stop',
        fields: ['last_message', 'turn.tool_summary', 'project'],
        max_chars: 1500,
      },
      gate: { kind: 'word_check', id: 'question' },
      threshold: { field: 'confidence', op: '>=', value: 0.8 },
      limits: { max_per_day: 150, daily_cost_cap_usd: 0.1, timeout_ms: 20_000 },
    }),
    watcher('spinning', 'Spinning', {
      reads: { event: 'tool_failure', fields: ['error', 'tool'], max_chars: 500 },
      model: 'none',
      prompt_file: undefined,
      threshold: { field: 'count', op: '>=', value: 3 },
    }),
  ],
};
