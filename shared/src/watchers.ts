/** Watchers: one question each about David's sessions. See docs/requirements/watchers-first-three.md. */
export type WatcherId =
  | 'frustration-go'
  | 'promise-made'
  | 'video-idea-outcome'
  | 'done-no-proof'
  | 'asked-not-looked'
  | 'spinning';

export type WatcherMode = 'off' | 'dry_run' | 'live';

export interface WatcherSettings {
  id: WatcherId;
  title: string;
  enabled: boolean;
  mode: WatcherMode;
  reads: {
    event: 'user_prompt' | 'stop' | 'tool_failure' | 'session_batch';
    fields: string[];
    context?: { previous_agent_message_chars?: number };
    max_chars: number;
  };
  gate: { kind: 'none' } | { kind: 'word_check'; id: string };
  when: { kind: 'live' | 'nightly'; nightly_at?: string };
  model: string;
  prompt_file?: string;
  prompt_version: number;
  rule_version: number;
  threshold: { field: string; op: '>=' | '==' | '>'; value: number | boolean | string };
  limits: { max_per_day: number; daily_cost_cap_usd: number; timeout_ms: number };
  exclude_project_dirs: string[];
  push: { enabled: boolean; target: string };
}

export interface WatchersFile {
  version: 1;
  machine_enabled: Record<string, boolean>;
  /** PII flags that do NOT stop a session being sent (redaction still runs). */
  ignore_pii_flags: string[];
  watchers: WatcherSettings[];
}

export type WatcherMark = 'right' | 'wrong' | 'dont_care';

export interface Finding {
  id: string;
  ts: string;
  watcher: WatcherId;
  /** Sub-kind, e.g. "acted_on_non_go" or a frustration cause. */
  kind?: string;
  prompt_version: number;
  rule_version: number;
  decided_by: 'free' | 'haiku';
  session_id: string;
  event_id: string;
  project: string;
  summary: string;
  evidence: string;
  answer: Record<string, unknown>;
  confidence: number;
  mark: WatcherMark | null;
  marked_at: string | null;
  mark_note: string | null;
  pushed: boolean;
  /** Fingerprint of the normalised message text the finding was made from (dedupe key). */
  text_key?: string;
  /** Length of that message; identical long texts are one flag even across sessions. */
  msg_len?: number;
  /** OpenRig seat name when the project would only show the folder name (e.g. "brains"). */
  seat?: string;
  /** frustration-go at score 4 or more: shown at the top of the Watchers view. Never pushed. */
  alert?: boolean;
  /** How many identical findings this row stands for (read side only, never stored). */
  repeats?: number;
}

export type PromiseState = 'open' | 'kept' | 'broken' | 'dropped';

/** A promise an agent made, with a stable id, so a to-do or kanban system can consume it. */
export interface PromiseRecord {
  id: string;
  what: string;
  when: string;
  who: string;
  project: string;
  session_id: string;
  event_id: string;
  state: PromiseState;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export type RunStatus =
  | 'ok'
  | 'error'
  | 'timeout'
  | 'skipped_gate'
  | 'skipped_cap'
  | 'skipped_excluded'
  | 'skipped_not_typed';

export interface WatcherRun {
  ts: string;
  watcher: WatcherId;
  prompt_version: number;
  mode: WatcherMode;
  session_id: string;
  event_id: string;
  prompt_id?: string;
  gate: 'pass' | 'reject' | 'none';
  status: RunStatus;
  decided_by?: 'free' | 'haiku';
  tokens_in: number;
  tokens_cached: number;
  tokens_out: number;
  cost_usd: number;
  latency_ms: number;
  answer?: Record<string, unknown>;
  fired: boolean;
  sink?: string;
  sink_status?: 'ok' | 'sink_failed' | 'duplicate';
  sink_ref?: string;
  error?: string;
}

/** The noise numbers. "noise" = share of MARKED findings that were wrong or don't care. */
export interface WatcherMetrics {
  findings_today: number;
  findings_7d: number;
  per_day: number;
  right: number;
  wrong: number;
  dont_care: number;
  unmarked: number;
  precision: number | null;
  noise: number | null;
  calls_today: number;
  errors_today: number;
  cost_today_usd: number;
}

export interface WatcherStatus {
  id: WatcherId;
  title: string;
  enabled: boolean;
  mode: WatcherMode;
  model: string;
  push_enabled: boolean;
  push_target: string;
  metrics: WatcherMetrics;
}

export interface WatchersOverview {
  machine_id: string | null;
  machine_on: boolean;
  watchers: WatcherStatus[];
  config_errors: string[];
  /** Unmarked frustration findings scoring 4 or more, newest first. */
  alerts: Finding[];
  /** What the read side folded away, so the counts can be checked against the raw store. */
  noise_folded?: { raw: number; shown: number; duplicates: number; quoted_notes: number };
}

export interface FindingsCount {
  new: number;
  by_watcher: Record<string, number>;
  said_before: number;
}

export interface ArtifactLink {
  title: string;
  url: string;
  kind: 'spec' | 'help' | 'tutorial' | 'dashboard';
  summary?: string;
}
