/**
 * One watcher looking at one event. Shared by the live runner, the dry run and the nightly
 * batch, so all three judge the same way. Writes nothing: it returns a run row and findings.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  AngelEyeEvent,
  Finding,
  PromiseRecord,
  RunStatus,
  WatcherRun,
  WatcherSettings,
} from '@appystack/shared';
import { redact } from './redact.js';
import {
  changedSomething,
  doneClaimRule,
  promiseGate,
  questionGate,
  quotedNote,
  spinning,
  textKey,
  typedWords,
} from './rules.js';
import { parseAnswer, type ModelWatcherId } from './answers.js';
import { ModelTimeout, type AskModel, type ModelReply } from './haiku.js';

export interface EvalContext {
  /** Events of the session, oldest first, including the one being judged. */
  events: AngelEyeEvent[];
  project: string;
  ask: AskModel;
  /** Returns false when today's call or cost cap for this watcher is used up. */
  budget: (w: WatcherSettings) => boolean;
  spent?: (w: WatcherSettings, cost: number) => void;
}

export interface EvalResult {
  run: WatcherRun;
  findings: Finding[];
  promise?: PromiseRecord;
  lineChars?: number;
}

/** frustration-go findings at or above this score are flagged `alert` (never pushed). */
export const ALERT_SCORE = 4;

const words = (text: string, n: number) =>
  text.replace(/\s+/g, ' ').trim().split(' ').slice(0, n).join(' ');

export function baseRun(
  w: WatcherSettings,
  e: AngelEyeEvent,
  over: Partial<WatcherRun> = {}
): WatcherRun {
  return {
    ts: e.ts,
    watcher: w.id,
    prompt_version: w.prompt_version,
    mode: w.mode,
    session_id: e.session_id,
    event_id: e.id,
    ...(e.prompt_id && { prompt_id: e.prompt_id }),
    gate: 'none',
    status: 'ok',
    tokens_in: 0,
    tokens_cached: 0,
    tokens_out: 0,
    cost_usd: 0,
    latency_ms: 0,
    fired: false,
    ...over,
  };
}

export function finding(
  w: WatcherSettings,
  e: AngelEyeEvent,
  project: string,
  f: Pick<Finding, 'summary' | 'evidence' | 'answer' | 'confidence' | 'decided_by'> &
    Partial<Pick<Finding, 'id' | 'kind'>> & { text?: string }
): Finding {
  const { text, ...rest } = f;
  const alert = w.id === 'frustration-go' && Number(f.answer?.frustration) >= ALERT_SCORE;
  return {
    id: `${w.id}:${e.session_id}:${e.id}`,
    ts: e.ts,
    watcher: w.id,
    prompt_version: w.prompt_version,
    rule_version: w.rule_version,
    session_id: e.session_id,
    event_id: e.id,
    project,
    mark: null,
    marked_at: null,
    mark_note: null,
    pushed: false,
    ...(text ? { text_key: textKey(text), msg_len: text.length } : {}),
    ...(alert ? { alert: true } : {}),
    ...rest,
    summary: redact(words(f.summary, 20)),
    evidence: redact(words(f.evidence, 12)),
  };
}

export async function loadPrompt(file: string): Promise<string> {
  // Resolved from cwd (server/) like the other config loaders: dist/ ships no config dir.
  return readFile(join(process.cwd(), 'src', 'config', 'watchers', file), 'utf-8');
}

/** Ask once, retry once. Returns the parsed answer and fills tokens/cost/status on the run. */
export async function askModel(
  w: WatcherSettings,
  input: string,
  run: WatcherRun,
  ctx: Pick<EvalContext, 'ask' | 'budget' | 'spent'>
): Promise<Record<string, unknown> | null> {
  if (!ctx.budget(w)) {
    run.status = 'skipped_cap';
    return null;
  }
  const started = Date.now();
  let status: RunStatus = 'error';
  let problem = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const system = await loadPrompt(w.prompt_file as string);
      const reply: ModelReply = await ctx.ask(system, input, w.limits.timeout_ms);
      run.tokens_in += reply.tokens_in;
      run.tokens_cached += reply.tokens_cached;
      run.tokens_out += reply.tokens_out;
      run.cost_usd += reply.cost_usd;
      ctx.spent?.(w, reply.cost_usd);
      const answer = parseAnswer(w.id as ModelWatcherId, reply.text);
      run.latency_ms = Date.now() - started;
      run.decided_by = 'haiku';
      run.answer = answer;
      return answer;
    } catch (err) {
      status = err instanceof ModelTimeout ? 'timeout' : 'error';
      problem = (err as Error).message.slice(0, 200);
    }
  }
  run.latency_ms = Date.now() - started;
  run.status = status;
  run.error = problem;
  return null;
}

/** tool_use events of the turn that `stop` ends (same prompt_id, same agent). */
export function turnTools(events: AngelEyeEvent[], stop: AngelEyeEvent): AngelEyeEvent[] {
  if (!stop.prompt_id) return [];
  return events.filter(
    (e) => e.event === 'tool_use' && e.prompt_id === stop.prompt_id && e.agent_id === stop.agent_id
  );
}

export function promptText(e: AngelEyeEvent): string | undefined {
  return e.prompt ?? (e.payload?.prompt as string | undefined);
}

function toolLines(tools: AngelEyeEvent[]): string {
  return tools
    .slice(-20)
    .map((t) => `- ${t.tool}: ${JSON.stringify(t.tool_summary ?? {}).slice(0, 80)}`)
    .join('\n');
}

const clip = (text: string, max: number) => redact(text).slice(0, max);
/** Questions and claims live at the end of a message. */
const clipEnd = (text: string, max: number) => redact(text).slice(-max);

export async function evaluate(
  w: WatcherSettings,
  e: AngelEyeEvent,
  ctx: EvalContext
): Promise<EvalResult | null> {
  if (w.reads.event !== e.event) return null;
  const run = baseRun(w, e);
  const out: EvalResult = { run, findings: [] };
  const upto = ctx.events.slice(0, ctx.events.findIndex((x) => x.id === e.id) + 1);

  if (w.id === 'spinning') {
    const hit = spinning(upto, e, Number(w.threshold.value));
    if (!hit) return null;
    run.decided_by = 'free';
    run.fired = true;
    run.answer = { ...hit };
    out.findings.push(
      finding(w, e, ctx.project, {
        id: `spinning:${e.session_id}:${hit.key}`,
        summary: `${hit.tool || 'a step'} failed ${hit.count} times: ${hit.error_head}`,
        evidence: hit.error_head,
        answer: { ...hit },
        confidence: 1,
        decided_by: 'free',
      })
    );
    return out;
  }

  if (w.id === 'frustration-go') {
    const who = typedWords(promptText(e));
    if (!who.typed) {
      run.status = 'skipped_not_typed';
      run.error = who.reason;
      return out;
    }
    const previous = [...upto].reverse().find((x) => x.event === 'stop' && x.last_message);
    const max = w.reads.context?.previous_agent_message_chars ?? 600;
    const input = [
      `AGENT'S LAST MESSAGE:\n${previous ? clipEnd(previous.last_message as string, max) : '(none)'}`,
      `DEVELOPER TYPED:\n${clip(who.text, w.reads.max_chars)}`,
    ].join('\n\n');
    out.lineChars = who.text.length;
    const a = await askModel(w, input, run, ctx);
    if (a && Number(a.frustration) >= Number(w.threshold.value)) {
      run.fired = true;
      out.findings.push(
        finding(w, e, ctx.project, {
          kind: String(a.cause),
          summary: `Frustration ${a.frustration}/5: ${String(a.cause).replace(/_/g, ' ')}`,
          evidence: String(a.evidence),
          answer: a,
          confidence: 1,
          decided_by: 'haiku',
          text: who.text,
        })
      );
    }
    return out;
  }

  const message = e.last_message ?? '';
  if (!message) return null;
  const tools = turnTools(upto, e);

  // A relayed or pasted note is not the agent's own claim or promise.
  if (w.id === 'promise-made' || w.id === 'done-no-proof') {
    const quoted = quotedNote(message);
    if (quoted) {
      run.gate = 'reject';
      run.status = 'skipped_gate';
      run.error = `quoted note: ${quoted}`;
      return out;
    }
  }

  if (w.id === 'promise-made') {
    if (!promiseGate(message)) {
      run.gate = 'reject';
      run.status = 'skipped_gate';
      return out;
    }
    run.gate = 'pass';
    const input = `PROJECT: ${ctx.project}\nLAST MESSAGE:\n${clipEnd(message, w.reads.max_chars)}`;
    const a = await askModel(w, input, run, ctx);
    if (a && a.promise === true && Number(a.confidence) >= Number(w.threshold.value)) {
      run.fired = true;
      const hash = createHash('sha1')
        .update(`${e.session_id}${e.prompt_id ?? e.id}`)
        .digest('hex');
      const day = e.ts.slice(0, 10).replace(/-/g, '');
      const what = redact(words(String(a.what), 15));
      out.promise = {
        id: `prm-${day}-${hash.slice(0, 6)}`,
        what,
        when: String(a.when),
        who: String(a.who),
        project: ctx.project,
        session_id: e.session_id,
        event_id: e.id,
        state: 'open',
        note: null,
        created_at: e.ts,
        updated_at: e.ts,
      };
      out.findings.push(
        finding(w, e, ctx.project, {
          summary: `Promised: ${what} (${a.when})`,
          evidence: what,
          answer: { ...a, promise_id: out.promise.id },
          confidence: Number(a.confidence),
          decided_by: 'haiku',
          text: message,
        })
      );
    }
    return out;
  }

  if (w.id === 'done-no-proof') {
    const verdict = doneClaimRule(message, tools);
    if (verdict === 'skip' || verdict === 'proved') {
      run.gate = 'reject';
      run.status = 'skipped_gate';
      return out;
    }
    run.gate = 'pass';
    if (verdict === 'flag') {
      run.fired = true;
      run.decided_by = 'free';
      const claim = words(message, 15);
      out.findings.push(
        finding(w, e, ctx.project, {
          summary: `Claimed done, ran nothing: ${claim}`,
          evidence: claim,
          answer: { claim: redact(claim), proof: 'none' },
          confidence: 1,
          decided_by: 'free',
          text: message,
        })
      );
      return out;
    }
    const input = `CLOSING MESSAGE:\n${clipEnd(message, w.reads.max_chars)}\n\nSTEPS RUN THIS TURN:\n${redact(toolLines(tools)) || '(none)'}`;
    const a = await askModel(w, input, run, ctx);
    if (
      a &&
      a.claims_done === true &&
      a.proof === 'none' &&
      Number(a.confidence) >= Number(w.threshold.value)
    ) {
      run.fired = true;
      out.findings.push(
        finding(w, e, ctx.project, {
          summary: `Claimed done, no proof: ${a.claim}`,
          evidence: String(a.claim),
          answer: a,
          confidence: Number(a.confidence),
          decided_by: 'haiku',
          text: message,
        })
      );
    }
    return out;
  }

  if (w.id === 'asked-not-looked') {
    const start = upto.find((x) => x.event === 'user_prompt' && x.prompt_id === e.prompt_id);
    const typed = Boolean(e.prompt_id && start && typedWords(promptText(start)).typed);
    const askedTool = tools.some((t) => t.tool === 'AskUserQuestion');
    if (!questionGate(message, typed, askedTool)) {
      run.gate = 'reject';
      run.status = 'skipped_gate';
      return out;
    }
    run.gate = 'pass';
    const input = `PROJECT: ${ctx.project}\nAGENT'S MESSAGE:\n${clipEnd(message, w.reads.max_chars)}\n\nSTEPS IT RAN FIRST:\n${redact(toolLines(tools)) || '(none)'}`;
    const a = await askModel(w, input, run, ctx);
    if (
      a &&
      a.asks_person === true &&
      a.findable === 'yes' &&
      Number(a.confidence) >= Number(w.threshold.value)
    ) {
      run.fired = true;
      const question =
        message
          .slice(0, message.lastIndexOf('?') + 1)
          .split(/(?<=[.!?\n])\s+/)
          .pop() ?? message;
      out.findings.push(
        finding(w, e, ctx.project, {
          kind: String(a.kind),
          summary: `Asked: ${words(question, 16)}`,
          evidence: `look: ${a.where}`,
          answer: a,
          confidence: Number(a.confidence),
          decided_by: 'haiku',
          text: message,
        })
      );
    }
    return out;
  }
  return null;
}

/**
 * W1's second finding: the line was not a go (thinking aloud / question) but the turn that
 * followed changed something. Called at stop with W1's runs for this turn.
 */
export function actedOnNonGo(
  w: WatcherSettings,
  stop: AngelEyeEvent,
  turnRuns: WatcherRun[],
  events: AngelEyeEvent[],
  project: string
): Finding | null {
  const nonGo = turnRuns.find(
    (r) =>
      r.watcher === 'frustration-go' &&
      r.session_id === stop.session_id &&
      r.prompt_id === stop.prompt_id &&
      (r.answer?.go === 'thinking_aloud' || r.answer?.go === 'question')
  );
  if (!stop.prompt_id || !nonGo || !changedSomething(turnTools(events, stop))) return null;
  const label = String(nonGo.answer?.go).replace(/_/g, ' ');
  return finding(w, stop, project, {
    id: `${w.id}:${stop.session_id}:nongo-${stop.prompt_id}`,
    kind: 'acted_on_non_go',
    summary: `Changed files after a line that was ${label}, not a go`,
    evidence: String(nonGo.answer?.evidence ?? ''),
    answer: { go: nonGo.answer?.go },
    confidence: 1,
    decided_by: 'free',
  });
}
