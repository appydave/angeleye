---
id: req-2026-12-19-watchers-first-three
title: Watchers inside AngelEye, first three (frustration + is-this-a-go, promise made, video idea + session outcome)
category: classifier
status: open
created_at: 2026-12-19T03:00:00Z
evidence_sessions: []
spec_deck: https://claude.ai/artifact/1a8VinQ6VGijtRRpyzpGGP (spec deck, 19 Dec 2026)
---

> **Status: SPEC ONLY. Nothing is built.** No code, no hooks, no calls to Haiku were made to write this.
> Go from David, 19 Dec 2026 00:13-00:20Z: "appy-developer writes a spec page for the 3; nothing is built until you OK it."
> `category: classifier` is the nearest value in `format.md`; a new `watcher` category is proposed in section 12.

## 1. Proposed Change

Add a **watcher** to AngelEye: a small Haiku question asked about David's sessions, held as a **settings record**
(name, what it reads, when it runs, threshold, which app it tells). A watcher grows INSIDE AngelEye (David's pick), not as a new app.

Build three, one per row of slide 11 of the ideas deck (https://claude.ai/artifact/RWRAk1SiQ95gnmGqdoPm9i):

| #   | Watcher id           | Runs                                                                   | Tells                                                                           |
| --- | -------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| W1  | `frustration-go`     | on every line David types (`user_prompt`), in time                     | Sage (`sage@inner-circle`) as a frustration-log row; optionally the seat itself |
| W2  | `promise-made`       | on every agent end-of-turn (`stop`), in time, behind a free word check | the to-do store (`todo.py add`)                                                 |
| W3  | `video-idea-outcome` | once per session, nightly batch (half price)                           | Captain's Log capture + an AngelEye observation                                 |

Plus the shared parts: the free word check (section 8), the settings file (section 9), the run log (section 10), and the done-check (section 13).

## 2. Why

David, in the ideas deck (18 Dec): small questions about his sessions that tell his other apps. Measured 17-18 Dec by appy-developer:

- 545 unique typed lines, 12-18 Dec (M4). A swear-word list flagged 43; 9 were praise or neutral. 34 were real, hand-sorted: kit not working 11, landed on you 8, said before still not 6, wasted work 5, didn't try 4. A word list cannot tell the 9 from the 34.
- 17 Dec on the M4: about 829 typed turns and 778 agent end-turns. Fleet estimate: about 160 typed lines and 1,600 agent turns a day.
- Haiku 5.5: US$0.10 per million tokens in, US$0.50 out, cache reads US$0.01, batch 50% off. US$1 = A$1.533; A$1 = about 22 baht.

## 3. What already exists in AngelEye (checked 19 Dec, repo at `2c93b4c`, on the M2)

| Part                                                    | Exists?                | Where                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every typed line is recorded                            | **Yes**                | `hooks.ts:284-291` stores the text as `event.prompt` (top level), from `body.prompt` or `body.user_prompt`. **Correction to the brief:** current events keep it at `prompt`, not `payload.prompt`; `payload` holds only the residual fields. Real events seen on 17-19 Dec have `prompt`, `prompt_id`, `session_title`. The reader must try `e.prompt ?? e.payload?.prompt` to cover older events.                                                                                                                           |
| Every agent end-of-turn is recorded **with its text**   | **Yes**                | `hooks.ts:322-331`: on `stop` and `subagent_stop`, upstream `last_assistant_message` is stored as `event.last_message` (shared/src/angeleye.ts:95-102 explains the rename). Already read by `classifier.service.ts:631-634`.                                                                                                                                                                                                                                                                                                 |
| A place in the pipeline to run after an event is stored | **Yes**                | `hooks.ts:415` answers `202 {continue:true}` first; `hooks.ts:417` `enqueue(sessionId, ...)` then `await writeEvent(event)` (`:421`), then the registry work. A watcher runs in this queue after `writeEvent`. `drainHookQueue` (`:197`) already waits for the queue on shutdown.                                                                                                                                                                                                                                            |
| Skip rules for machine-written "prompts"                | **Yes**                | `classifier.service.ts:299-312` `findFirstRealPrompt` skips length <= 2, `This session is being continued`, `<task-notification`, `Session Context:`. Reuse the same list.                                                                                                                                                                                                                                                                                                                                                   |
| Free text checks on typed lines                         | **Partly**             | `detectHasVoiceDictationArtifacts` (`classifier.service.ts:542`), `detectPiiFlags` (`:345`). **No frustration or promise rule exists.**                                                                                                                                                                                                                                                                                                                                                                                      |
| LLM enrichment passes kept as sidecars                  | **Yes (storage only)** | `enrichment.service.ts:28` `appendEnrichmentPass`, one JSON per session in `~/.claude/angeleye/enrichments/` plus a log. `EnrichmentPass` = `{version, enriched_at, model, changes, notes}` (shared/src/angeleye.ts:379-385). **AngelEye makes no LLM call itself today**: a grep for `anthropic` in `server/src` finds only `teammate-detection.service.ts` and voice-dictionary text, no client. The sidecars are written by the separate enrichment-loop skill. `~/.claude/angeleye/enrichments/` was empty when checked. |
| A settings file                                         | **Pattern exists**     | `preferences.service.ts:11-13` reads/writes `<data dir>/preferences.json` with an atomic tmp+rename. Use the same pattern.                                                                                                                                                                                                                                                                                                                                                                                                   |
| Daily cost tracking                                     | **Different thing**    | `job-cost.service.ts` / `GET /api/jobs` cost the Claude Code sessions, not API calls. Not reused.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Observations                                            | **Two shapes**         | Repo file `docs/intelligence/observations.jsonl` (59 rows: `observed_at, session_id, category, description`) and `~/.claude/angeleye/schema-observations.jsonl` (schema anomalies). Neither is a session-outcome store.                                                                                                                                                                                                                                                                                                      |
| Outbound calls to other apps                            | **No**                 | AngelEye is observer-only by design (CONTEXT.md, "Observer-only architecture"). It has no client for `rig`, `todo.py` or Captain's Log. The watcher router is new.                                                                                                                                                                                                                                                                                                                                                           |
| Read access for agents                                  | **Yes**                | MCP server `angeleye` (`server/src/mcp/angeleye-mcp.ts:119`): `list_sessions`, `find_events`, `events_summary`, `get_session_events`, `get_day_conversations`, `angeleye_status`. Read-only.                                                                                                                                                                                                                                                                                                                                 |

**Plain summary per watcher**

- W1: the input exists (typed lines). The question, the Haiku call, the sink and the settings are new.
- W2: the input exists (`last_message`). Everything else is new.
- W3: session facts exist (registry entry, first prompt, `has_git_outcome`, `has_closing_ceremony`, final `last_message`), and a sidecar store exists. The question, the nightly batch and both sinks are new.
- Shared: no Haiku client, no watcher settings, no router, no run log, no cost cap.

## 4. The settings record (one per watcher)

File: `<data dir>/watchers.json` (`~/.claude/angeleye/watchers.json`), `{ "version": 1, "watchers": [ ... ] }`, written atomically like `preferences.service.ts`.
A watcher is **data, not code**: adding a fourth watcher is a new record plus a prompt file, no new route.

| Field                  | Type                                              | Meaning                                                                                                                 |
| ---------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `id`                   | string                                            | `frustration-go`, `promise-made`, `video-idea-outcome`                                                                  |
| `enabled`              | boolean                                           | off = never runs                                                                                                        |
| `mode`                 | `"off" \| "dry_run" \| "live"`                    | `dry_run` runs the gate and the model but writes only to the report file (section 13)                                   |
| `reads.event`          | `"user_prompt" \| "stop" \| "session_batch"`      | which event starts it                                                                                                   |
| `reads.fields`         | string[]                                          | exact fields sent: `prompt`, `last_message`, `registry.first_real_prompt`, ... Nothing outside this list leaves the Mac |
| `reads.context`        | object                                            | extra text: `{ "previous_agent_message_chars": 600 }`                                                                   |
| `reads.max_chars`      | number                                            | hard truncation of every text field before sending                                                                      |
| `gate`                 | `{kind:"none"} \| {kind:"word_check", id:string}` | the free check (section 8)                                                                                              |
| `when.kind`            | `"live" \| "nightly"`                             | live = in the hook queue; nightly = batch job                                                                           |
| `when.nightly_at`      | `"HH:MM"` local                                   | nightly start, e.g. `02:00`                                                                                             |
| `model`                | string                                            | `claude-haiku-5-5`                                                                                                      |
| `prompt_file`          | path                                              | the prompt text, versioned in the repo: `server/src/config/watchers/<id>.prompt.md`                                     |
| `prompt_version`       | number                                            | written into every run row                                                                                              |
| `output`               | JSON schema                                       | the answer shape (sections 5-7); an answer that fails the schema is a failed run                                        |
| `threshold`            | `{field, op, value}`                              | when to tell: `{frustration >= 4}`, `{confidence >= 0.8}`, `{video_idea_score >= 4}`                                    |
| `sink`                 | object                                            | where it tells, through which verb (sections 5-7)                                                                       |
| `limits`               | `{max_per_day, daily_cost_cap_usd, timeout_ms}`   | stop rules; over the cap the watcher goes quiet and logs `skipped_cap`                                                  |
| `exclude_project_dirs` | string[]                                          | projects never sent (client-confidential ones). Default empty; David fills it                                           |
| `examples_file`        | path                                              | the hand-checked examples (about 20 per watcher) used as the test fixture and as few-shot lines in the prompt           |

## 5. W1: frustration + "is this a go"

**Input event:** `user_prompt`. Skip the same machine-written prompts as `findFirstRealPrompt` (`classifier.service.ts:299-312`) and anything shorter than 3 characters. Sent: the line (max 1,500 chars) and the previous agent message from the same session (the last `stop.last_message`, max 600 chars), so "yes" and "no, the other one" can be judged.

**Gate:** none. Every real line goes to Haiku (about 160 a day, the cost is tiny; a word list was shown unreliable by the 43/9 result).

**One call, two answers** (cheaper than two calls):

```json
{
  "frustration": 0,
  "cause": "none | kit_not_working | landed_on_you | said_before_still_not | wasted_work | didnt_try",
  "go": "wait | thinking_aloud | question | correction | new_job | approval",
  "evidence": "up to 12 words quoted from the line"
}
```

**Prompt (draft, saved as `frustration-go.prompt.md`):**

```
You read one line a developer typed to an AI coding agent, plus the agent's last message.
Answer ONLY with JSON: {"frustration":0-5,"cause":...,"go":...,"evidence":...}.

frustration: 0 calm, 1-2 mild, 3 clearly annoyed, 4 angry at a tool or at the agent, 5 furious.
Swearing is NOT frustration by itself: "fucking awesome" is praise (0). Judge who or what the anger is at.
cause (only when frustration >= 3, else "none"):
  kit_not_working       a tool, camera, app or machine is failing
  landed_on_you         work the person expected the agent or a teammate to do came back to them
  said_before_still_not the person has said this before and it is still not happening
  wasted_work           effort was thrown away or redone
  didnt_try             the agent did not attempt something it could have
go: what is this line asking the agent to do right now?
  wait | thinking_aloud (not an instruction) | question | correction | new_job | approval (permission to act on what the agent proposed)
A line is NOT a go unless it is new_job or approval.
Examples:
<<the hand-checked examples, about 20, from examples_file>>
```

**Threshold and sink**

- `frustration >= 4` -> tell **Sage** (`sage@inner-circle`). Existing verb: `rig send sage@inner-circle "<row>" [--host <host>]` (brief: Sage has only `rig` commands today).
  Row, one line of JSON in the message so Sage can append it as a **frustration-log row**:
  `{"kind":"frustration","at":"<iso>","session_id":"...","project":"...","score":4,"cause":"kit_not_working","evidence":"...","line_chars":123}`
  The line itself is **not** sent to Sage, only the 12-word evidence. Sage's side (how it files a row from a message) was not checked and is a hand-off in section 14.
- **"Is this a go" tells the seat itself** only when David turns `tell_seat` on (open decision 2). The seat is told only when the line is `thinking_aloud` or `question` **and** the same turn then starts editing (`tool_use` of Edit/Write/Bash within the turn). Default **off**: log `acted_on_non_go: true` in the run row and stop there. Reason: `hooks.ts:415` has already answered the hook before any watcher runs, so AngelEye cannot hand text back through the hook reply; the only road is `rig send <seat>`, and AngelEye does not know a session's rig seat name (not checked: registry holds `project_dir`, `session_id`, `teammate_id`, not a seat address).

**Failure behaviour:** timeout 8 s (`limits.timeout_ms`); one retry; then write a run row `status:"error"` and send nothing. A failed Haiku call never blocks `writeEvent` (the watcher runs after it) and never throws into the queue. Invalid JSON = failed run. A Sage send that fails is retried 3 times over 10 minutes from the run log, then `status:"sink_failed"`.

**Cost per day (assumed token sizes, section 11):** 160 calls, about US$0.01.

## 6. W2: promise made

**Input event:** `stop` (and `subagent_stop`, off by default). Sent: `last_message` (max 2,000 chars) and `project`.

**Gate:** the free word check (section 8). Only turns that pass reach Haiku. Target: about 1 in 4.

**Answer:**

```json
{
  "promise": true,
  "confidence": 0.0,
  "what": "up to 15 words: what was promised",
  "when": "tomorrow | later | next | none",
  "who": "agent | agent_for_david"
}
```

**Prompt (draft):**

```
You read the last message an AI coding agent wrote at the end of a turn.
Did the agent PROMISE to do something later, that it is not doing in this message?
Count: "I'll", "next I will", "tomorrow", "I'll follow up", "I'll come back to X".
Do not count: describing what it just did, offering options ("I could..."), questions, plans for this same turn.
Answer ONLY with JSON: {"promise":bool,"confidence":0-1,"what":"<=15 words","when":"...","who":"..."}.
<<examples>>
```

**Threshold and sink:** `promise == true` and `confidence >= 0.8` -> add a row to the to-do store.
Existing verb: `python3 /Users/davidcruwys/dev/ad/brains/openrig/rigs/exec/coord/tools/todo.py add <id> <owner> <status> <title...>`
(`todo.py` usage, docstring lines 1-14; valid statuses `you|run|done|dropped`).

- `id`: `prm-<yyyymmdd>-<first 6 of sha1(session_id + prompt_id)>` (same turn twice = same id; AngelEye checks `live.json` for the id before adding, because `todo.py add` was not shown to refuse a repeat).
- `owner`: `agent:<project>`; `status`: `run`; `title`: `Promised: <what> (<project>)`. Then `todo.py link <id> <angeleye session url>` so David can open the turn.
- Only `what` and the project name go into the title. The agent message is not stored in the to-do.

**Failure behaviour:** same as W1. If the `todo.py` path is missing or exits non-zero: `status:"sink_failed"`, keep the row in the run log and retry on the next nightly run. The to-do store sits under the `brains` repo on whichever Mac Bruce runs; if AngelEye runs on another Mac the call needs `--host` or a different route (not checked, section 14).

**Cost per day:** about 400 calls after the gate, about US$0.03.

## 7. W3: video idea + session outcome

**Input event:** the nightly batch (`when.nightly_at`), one pass over yesterday's **ended** sessions that have at least one real prompt and are not `is_junk`, `meta.silent_session` or `session_class: machine_signal` (`hooks.ts:492-499`). Sent per session (a digest, never the transcript): `first_real_prompt` (300 chars), up to 12 typed lines (300 chars each, evenly picked), the last `stop.last_message` (800 chars), tool counts, `has_git_outcome`, `has_closing_ceremony`, project name. **Never** `tool_input`, tool output or file contents.

**Gate:** none (once per session). Uses the Batch API at 50% off.

**Answer:**

```json
{
  "video_idea_score": 0,
  "video_title": "up to 10 words, or empty",
  "video_pitch": "up to 40 words, or empty",
  "outcome": "done | partial | stuck | abandoned",
  "outcome_evidence": "up to 20 words"
}
```

**Prompt (draft):**

```
You read a digest of one working session between a developer and an AI agent.
1. video_idea_score 0-5: would this make a good short video for a developer audience (a real problem, a surprising result, a demo)? 4+ only for a clear story with a visible result.
2. outcome: done (the goal was reached), partial (some of it), stuck (blocked, ended unresolved), abandoned (dropped with no result).
Answer ONLY with JSON as specified. Do not invent details not in the digest.
<<examples>>
```

**Threshold and sinks**

- `video_idea_score >= 4` -> a **capture in Captain's Log**. The MCP tool is `capture_create` `{text, title?, externalId?, createdAt?, source?:"api"}` (agent-facing; it says it mirrors `POST /api/captures`). AngelEye is a server, not an MCP client, so it should call the **mirror `POST /api/captures` on Captain's Log** (host of record: M2, `https://mac-mini-m2.tail1acb0f.ts.net` -> :7101) with the same body. The body shape of the HTTP route was not read (section 14).
  `externalId` = `angeleye:<session_id>:video-idea`, so a re-run returns the existing capture (the tool is idempotent on `externalId`). `text` = pitch + `Source: AngelEye session <session_id>, <date>, <project>`; `title` = `video_title`. The tool runs a claude CLI enrichment (15-30 s, synchronous): fine in a nightly batch, so calls are made one at a time.
- Every session's **outcome** is stored as an AngelEye observation. Smallest fit with what exists: one `EnrichmentPass` via `appendEnrichmentPass` (`enrichment.service.ts:28`): `{version, enriched_at, model:"claude-haiku-5-5", changes:{session_outcome: "<value>"}, notes:"<outcome_evidence>"}`. This needs **one schema change**: add optional `session_outcome?: "done"|"partial"|"stuck"|"abandoned"` to `RegistryEntry` (shared/src/angeleye.ts, next to `enrichment_version`, line 302). **Gotcha:** `_doAppend` skips a pass whose `version` already exists (`enrichment.service.ts:44-50`), so the watcher must use its own version number range (proposed 1000 + prompt_version), never the loop's.
  Alternative if David prefers not to touch `RegistryEntry`: append to `docs`-style `observations.jsonl` under `<data dir>`; costs a second reader. Not recommended.

**Failure behaviour:** the batch is resumable: each session has a run row; a night that fails halfway resumes on the next run with the sessions that have no row. A Captain's Log failure keeps the row `sink_failed` and retries the next night. Batch results that come back late (up to 24 h) are matched by `custom_id = <watcher>:<session_id>`.

**Cost per day (assumed sizes):** about 100 sessions a day, about US$0.02.

## 8. The free word check (the cheap gate)

A pure function `passesGate(id, text): boolean`, no network, in `server/src/services/watcher-gate.service.ts` (new), unit-tested.

- Goal: only about **1 agent turn in 4** reaches Haiku for W2 (the ideas-deck target). The measured turn volume is 778 agent end-turns on the M4 on 17 Dec; so about 195 pass.
- Draft rule for `promise-made`: pass if `last_message` (lower-cased) contains any of: `i'll`, `i will`, `i'm going to`, `next i`, `then i`, `we'll`, `we will`, `tomorrow`, `later today`, `later,`, `follow up`, `come back to`, `circle back`, `after that`, `once that`, `will do`, `let me know when`. Also pass if the message is longer than 3,000 chars and has a "next steps" heading (promises hide there).
- Tune by the dry run (section 13): the pass rate is reported. If it is above 35%, tighten; if the hand-checked examples show a real promise that did not pass, loosen. **A gate miss is silent**, so the dry run lists a sample of 20 rejected turns for David or the tester to eyeball.
- W1 has no gate. W3 has none.

## 9. Where watcher settings live

`~/.claude/angeleye/watchers.json` (section 4), read at server start and on `POST /api/watchers/reload`. Edited by hand or through a small Settings panel (the existing `SettingsView.tsx` is the place; the panel is **out of scope** for the first build: edit the file). Prompts live in the repo (`server/src/config/watchers/*.prompt.md`) so a prompt change is a commit and a `prompt_version` bump. The API key is read from an environment variable named in `watchers.json` (`api_key_env`), **never** stored in the file or the repo.

## 10. How a run is logged

One row per ask, appended to `~/.claude/angeleye/watchers/runs-YYYY-MM-DD.jsonl` (same flat-file style as the rest of AngelEye):

```json
{
  "ts": "2026-12-19T03:12:09Z",
  "watcher": "promise-made",
  "prompt_version": 1,
  "mode": "live",
  "session_id": "…",
  "event_id": "…",
  "gate": "pass",
  "status": "ok",
  "tokens_in": 512,
  "tokens_cached": 500,
  "tokens_out": 34,
  "cost_usd": 0.00007,
  "latency_ms": 640,
  "answer": { "promise": true, "confidence": 0.91, "what": "…" },
  "fired": true,
  "sink": "todo.add",
  "sink_status": "ok",
  "sink_ref": "prm-20261219-a1b2c3"
}
```

- `status`: `ok | error | skipped_gate | skipped_cap | skipped_excluded | timeout`.
- The row holds the model's short answer but **not** the text sent. (The text is already in the session file; the row carries `session_id` + `event_id` to find it.)
- `GET /api/watchers/runs?date=` returns the rows; `GET /api/watchers/summary?date=` returns counts, gate pass rate, fired count, cost. Read-only.
- The daily cost cap (`limits.daily_cost_cap_usd`) is checked from this file before each call.

## 11. Cost per day and per month

Haiku 5.5, US$0.10 in / 0.50 out / 0.01 cached per million; batch half price. US$1 = A$1.533.

| Watcher                        | Calls a day            | Assumed tokens per call (new in / cached / out) | US$ a day                                                 |
| ------------------------------ | ---------------------- | ----------------------------------------------- | --------------------------------------------------------- |
| W1 frustration + go            | 160                    | 300 / 700 / 45                                  | 0.0095                                                    |
| W2 promise made (after gate)   | 400 (of 1,600 turns)   | 520 / 500 / 35                                  | 0.0298                                                    |
| W3 nightly (batch, half price) | 100 sessions (assumed) | 2,800 / 500 / 90                                | 0.0165                                                    |
| **Total**                      |                        |                                                 | **0.056 = A$0.086 a day = A$2.6 a month = about 56 baht** |

- The token sizes and the 100 sessions a day are **my assumptions, not measured**. The planning figures from 17-18 Dec stand as the ceiling: **about A$8 a month (175 baht) run lean, about A$90 (2,000 baht) at full rate**. My sums with no gate, no cache and no batch come to about A$11 a month, so the difference is how long the real inputs are. The dry run (section 13) prints measured tokens and replaces this table.
- Running at all needs a **paid API account** (the Claude Code subscription does not cover it). That is David's call (decision 1). Nothing calls Haiku until he makes it.

## 12. Privacy: what text leaves the Mac

| Watcher | Leaves the Mac for Haiku                                                    | Never leaves                                              |
| ------- | --------------------------------------------------------------------------- | --------------------------------------------------------- |
| W1      | the typed line (max 1,500 chars), the previous agent message (max 600)      | file contents, tool output, paths beyond the project name |
| W2      | the agent's last message (max 2,000 chars)                                  | the rest of the turn, tool calls                          |
| W3      | a digest: first prompt, up to 12 trimmed lines, final agent message, counts | transcript, tool input and output                         |

- **Not sent at all:** sessions with PII flags (`detectPiiFlags`, `classifier.service.ts:345`), sessions in `exclude_project_dirs`, sessions where `session_class` is `machine_signal`.
- **Stripped before sending:** key-shaped strings (`sk-…`, `ghp_…`, 32+ char hex or base64 runs), `.env`-style `NAME=value` lines, email addresses. This is a best-effort filter, tested on a fixture; it is not a promise of zero leakage.
- **What goes to other apps:** Sage gets the 12-word evidence, not the line. The to-do gets a 15-word summary. Captain's Log gets a pitch and a source line, not the transcript.
- Anthropic API data retention is the account's setting, not this ticket's (not checked).
- Proposed new `category: watcher` in `docs/requirements/format.md` (this ticket is filed as `classifier` for now).

## 13. Done-check

**A. Tests on a fixture of real-shaped events** (`server/src/test/fixtures/watchers/`, vitest, the same style as `classifier.service.test.ts`):

- `events-real-shape.jsonl`: at least 40 events copied in shape from real sessions (fields exactly as `hooks.ts` stores them: `user_prompt` with `prompt`, `prompt_id`, `session_title`; old-style `user_prompt` with `payload.prompt`; `stop` with `last_message`, `payload`, `prompt_id`; `session_end`). Text is rewritten, not copied from David's sessions.
- A fake Haiku client returns canned answers, so tests are free and repeatable.
- Cases that must pass: (1) "fucking awesome" scores 0; (2) the 5 cause labels each have 2 examples; (3) each of the 6 go labels has 2 examples; (4) a `stop` with "I'll fix that tomorrow" passes the gate and fires at 0.91; "I fixed it" is gated out; (5) a fired promise writes the `todo.py add` argv exactly (the sink is a spy); (6) the same event twice writes one to-do (idempotent); (7) a Haiku timeout writes a run row `timeout` and the event is still stored; (8) over the cost cap writes `skipped_cap`; (9) an invalid JSON answer is a failed run, nothing sent; (10) a PII-flagged or excluded session is never sent; (11) the redaction filter removes a fake `sk-` token; (12) W3 `appendEnrichmentPass` with a 1000+ version is not skipped by the existing-version check; (13) a Captain's Log failure leaves `sink_failed` and a retry later succeeds without a second capture.
- `npm test` passes; the existing classifier and hook tests still pass (the watcher must not change any existing output).

**B. A dry run over one real day** (`POST /api/watchers/dry-run?date=YYYY-MM-DD` or `npx tsx scripts/watchers-dry-run.ts <date>`):

- Replays that day's stored events through each watcher with `mode: dry_run`. **Sinks are stubbed**: nothing goes to Sage, the to-do or Captain's Log; every would-be message is written to `~/.claude/angeleye/watchers/dry-run-<date>.md` (a readable report) and `.jsonl`.
- The report shows per watcher: events read, gate pass rate (W2), calls made, fired count, measured tokens and cost, and the first 10 would-be messages. Plus 20 gate-rejected turns to eyeball. Plus a "was it right?" column for David to mark.
- **Two-step:** the gate-only dry run (no Haiku, no API key) can run first and proves the 1-in-4 claim and the sink formatting. The full dry run needs the paid API account.
- Acceptance: gate pass rate for W2 between 15% and 35% on the chosen day; on the 34 hand-sorted frustrations, W1 scores at least 4 on at least 27 (80%) and scores praise lines (the 9) below 3; David reads the report and says go.

**Not in the done-check:** any live write to the target apps. That happens only after David says go on the dry-run report.

## 14. Acceptance Criteria

- [ ] `watchers.json` schema (section 4) is validated on load with Zod; a bad record disables only that watcher and logs why.
- [ ] A watcher never runs before `writeEvent` and never delays the 202 reply (`hooks.ts:415`); a Haiku failure never breaks event storage.
- [ ] W1, W2, W3 implemented as settings records plus prompt files, `mode` defaulting to `dry_run`.
- [ ] Free word check implemented, unit-tested, pass rate reported.
- [ ] Run log (section 10) written for every ask; cost cap enforced.
- [ ] Redaction and exclusion rules (section 12) enforced and tested.
- [ ] `session_outcome` field added to `RegistryEntry` and written through `appendEnrichmentPass` with its own version range.
- [ ] Fixture tests (13 A) pass; dry-run report (13 B) produced for one real day and accepted by David.
- [ ] No live sink call until `mode: live` is set by hand for that watcher.

## 15. Checked / not checked, and hand-offs

**Read:** `CLAUDE.md`, `CONTEXT.md`, `docs/requirements/format.md` and `_template.md`, `routes/hooks.ts` (lines 240-555), `services/enrichment.service.ts`, `services/classifier.service.ts` (the functions cited), `services/preferences.service.ts`, `routes/jobs.ts`, `mcp/angeleye-mcp.ts` (tool names), `shared/src/angeleye.ts` (event and enrichment types), `docs/intelligence/observations.jsonl` (shape), `~/dev/ad/brains/angeleye/enrichment-pipeline.md` (first 60 lines), `todo.py` (usage), the `capture_create` tool description, and the shape of real session events on this Mac (17-19 Dec).

**Not checked (each could change the build):**

1. How Sage turns a `rig send` message into a frustration-log row, and on which host Sage runs.
2. The HTTP body of Captain's Log `POST /api/captures` (only the MCP tool's description was read), and whether AngelEye can reach it from where it runs.
3. Whether `todo.py add` refuses a repeated id, and where the to-do store lives relative to the Mac AngelEye runs on.
4. A way to map a session to its rig seat name (needed only for "tell the seat").
5. Real token sizes (the cost table is an assumption), and Anthropic API retention terms.
6. No Haiku call was made; every prompt above is untested draft text.

**Hand-offs when built:** the sink wrappers (`rig send`, `todo.py add`, Captain's Log) have no OpenRPC action today (ideas deck, slide 8); this ticket uses the existing verbs and leaves the four OpenRPC wrappers as a later step.

## 16. Out of scope

The other 8 watcher ideas; OpenRPC actions for the target apps; a Settings panel for watchers; "repeat question" watcher; a Sage-side log format; tell-the-seat unless David chooses it; any change to existing classifier output.

## 17. Choices for David (also on the last slide of the deck)

1. **How Haiku runs: on the subscription, or a paid API account.** My take (Bruce, 19 Dec): the subscription, as a trimmed `claude -p --model haiku` call (the 18 Dec decision-models deck https://claude.ai/artifact/5NLUZyc6r5XgqUV5TyeBEY measured about 724 start tokens and 1.1-1.5 s a call). No API key, which matches the standing rule against Anthropic API keys. Load: about 1.4M tokens a day (about 10M a week), roughly 1-2% of the weekly meter; a rough guess, because the meter is not calibrated for Haiku, and the dry run measures it. The paid API account (about A$8 a month, section 11) is the fallback.
2. **"Is this a go": tell the seat, or only log it.** My take: log only for the first two weeks; the numbers will say whether telling is safe, and AngelEye cannot answer inside the hook anyway.
3. **First live target: all three at once, or Sage first.** My take: Sage first (W1), because it is a log row that cannot do harm; then the to-do (W2), then Captain's Log (W3).

**Spec artifact:** deck at `/Users/davidcruwys/dev/appyrigs/runs/appy-developer/2026-12-19-watchers-spec/deck/index.html` (not published; the link is added when appy-developer publishes it).
