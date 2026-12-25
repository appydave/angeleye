---
id: req-2026-12-19-watchers-first-three
title: Watchers inside AngelEye, six (frustration + is-this-a-go, promise made, video idea + outcome, done with no proof, asked instead of looking, spinning)
category: classifier
status: open
created_at: 2026-12-19T03:00:00Z
updated_at: 2026-12-20T00:00:00Z
evidence_sessions: []
spec_deck: https://claude.ai/artifact/1a8VinQ6VGijtRRpyzpGGP (v1 deck, 19 Dec 2026; the v2 link is added at publish)
---

> **Status: SPEC ONLY. Nothing is built.** No code, no hooks, no calls to Haiku, no settings files were made to write this.
> **v2, 20 Dec 2026**, folds in David's feedback: all six watchers specified in full, pull before push, M4 only with a switch,
> a content calendar for video ideas, and a weekly self-improvement loop.
> `category: classifier` is the nearest value in `format.md`; a new `watcher` category is proposed in section 16.

## 1. Proposed Change

Add **watchers** to AngelEye: one question each about David's sessions, held as a **settings record**. A watcher asks Haiku,
or uses a free code rule, or both. Every finding is **stored in AngelEye and read on demand** (pull). Sending it to another
app (push) is a per-watcher switch, **off** until the trial run shows that watcher is right.

| Name                                | Id                   | Runs                               | Decided by                   | Push target, later                        |
| ----------------------------------- | -------------------- | ---------------------------------- | ---------------------------- | ----------------------------------------- |
| Frustration + is-this-a-go (W1)     | `frustration-go`     | every line David types             | Haiku                        | Sage                                      |
| Promise made (W2)                   | `promise-made`       | every agent end of turn            | free word check, then Haiku  | to-do store                               |
| Video idea + session outcome (W3)   | `video-idea-outcome` | nightly, per ended session         | Haiku, half price            | Captain's Log now, content calendar later |
| "Done" with no proof (W4)           | `done-no-proof`      | every agent end of turn            | free rule; Haiku for unclear | none named                                |
| Asked David instead of looking (W5) | `asked-not-looked`   | agent turns that end in a question | free gate, then Haiku        | none named                                |
| Spinning (W6)                       | `spinning`           | every failed tool step             | free rule only               | none named                                |

Shared parts: the machine switch (section 4), the free word check (11), the findings store and count line (13), the run log (14),
the improvement loop (17) and the done-check (18).

### Overlap with the ideas-deck top 10 (David asked)

| Idea (ideas deck, 18 Dec)   | Status      | Covered by                                                                                          |
| --------------------------- | ----------- | --------------------------------------------------------------------------------------------------- |
| 1 Repeated question         | **not yet** | close to W5, but different: W5 asks "could you have found it?", idea 1 asks "was he already asked?" |
| 2 Is this a go?             | specified   | W1, the `go` field                                                                                  |
| 3 You're frustrated         | specified   | W1                                                                                                  |
| 4 A promise was made        | **partly**  | W2 catches the promise; the nightly "was it kept?" check is not specified                           |
| 5 "Done" without proof      | specified   | W4                                                                                                  |
| 6 A rule you set was broken | not yet     |                                                                                                     |
| 7 Work in the wrong lane    | not yet     |                                                                                                     |
| 8 Stuck or looping          | **partly**  | W6 covers the repeated error; "waiting at a prompt" and "going in circles with no error" are not    |
| 9 Time to restart fresh     | not yet     |                                                                                                     |
| 10 Session outcome          | **partly**  | W3 gives done/partial/stuck/abandoned; not shipped/wasted/research, project or wasted effort        |
| Bonus: video idea           | specified   | W3                                                                                                  |

## 2. Why

David, in the ideas deck (18 Dec): small questions about his sessions that tell his other apps. Measured 17-18 Dec by appy-developer:

- 545 unique typed lines, 12-18 Dec (M4). A swear-word list flagged 43; 9 were praise or neutral. 34 were real, hand-sorted: kit not working 11, landed on you 8, said before still not 6, wasted work 5, didn't try 4. A word list cannot tell the 9 from the 34.
- 17 Dec on the M4: about 829 typed turns and 778 agent end-turns. Fleet estimate: about 160 typed lines and 1,600 agent turns a day.
- Haiku 5.5: US$0.10 per million tokens in, US$0.50 out, cache reads US$0.01, batch 50% off. US$1 = A$1.533; A$1 = about 22 baht.

David, 20 Dec, on the loop that replaces his weekly AngelEye dig: "more focused, targeted, and repeatable problems ... once you learn
a few of them, you can get better at finding them ... we could put that on a timer."

Measured 20 Dec on this M4 from AngelEye's own event files, 17-20 Dec (a short sample, mostly 20 Dec; counts only, no text quoted):

- 464 `user_prompt` events. **347 start with a tag:** 298 `<pasted_content`, 49 `<agent-message`, 13 `<task-notification`.
  269 of the paste-only ones open like a message from another seat. **So most "typed lines" on M4 are not David typing** (section 5).
- 324 agent end-of-turn events. About 55 of 323 matched a "done / fixed / working" pattern; 6 of those showed no proof marker in the message.
- 32 of 324 ended with a question mark near the end. 87 tool failures; 3 of 23 sessions hit the same error 3+ times.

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

**Added 20 Dec for W4-W6 (checked at `8076987`, on the M4):**

| Part                                                  | Exists?         | Where                                                                                                                                                          |
| ----------------------------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tool calls of a turn, with a short summary and result | **Yes**         | `hooks.ts:295-319` (`tool`, `tool_use_id`, `tool_summary`, `tool_response` cut to 2,000 chars); `prompt_id` groups them into a turn                            |
| Failed tool steps with the error text                 | **Yes**         | `hooks.ts:53` (`PostToolUseFailure` -> `tool_failure`), `hooks.ts:396-398` (`error`, `duration_ms`)                                                            |
| **Name and input of the failed tool on that event**   | **No**          | `tool_name` and `tool_input` are stripped from the payload (`hooks.ts:352-388`) and promoted only for `tool_use` (`:295`)                                      |
| The same, recoverable from the next batch event       | **Yes, mostly** | `post_tool_batch.payload.tool_calls` holds `tool_name`, `tool_input`, `tool_response`, `tool_use_id`; the failed step was found this way for 73 of 87 failures |
| Agent questions                                       | **Partly**      | only as text in `last_message`; no question field                                                                                                              |
| Storage for findings, marks, a count                  | **No**          | new                                                                                                                                                            |
| Agent read tool for findings                          | **No**          | the MCP server is stdio only and calls the local AngelEye (`mcp/angeleye-mcp.ts:1-12`, `:408`); `list_findings` is new                                         |

Hooks for `UserPromptSubmit`, `Stop` and `PostToolUseFailure` are present in `~/.claude/settings.json` on the M4 and events were arriving on 20 Dec.
Whether AngelEye runs on the M2 or Roamy today: **not checked**.

## 4. Settings: machine switch and one record per watcher

**Two switches above the records.**

1. **Machine switch (master).** `"machine_enabled": {"m4-mini": true}` at the top of `watchers.json`. A machine that is missing is
   **false**, so M2 and Roamy stay off by default. The id is the machine's key in `~/.config/appydave/machines.json` (the M4's is
   `m4-mini`; the brief's "mac-mini-m4" is its name, not its key). Off means: no gate, no Haiku call, no finding, no push.
2. **Per-watcher `mode`** (`off | dry_run | live`) and, separately, `push.enabled`.

Why M4 only: David types there; M2 is mostly worker-to-worker noise; Roamy plans. David: "kind of like enhanced intelligence or
enhanced data collection". Switching the M4 on does **not** remove the agent-written lines on the M4 itself (section 5).

Order of checks: machine switch -> watcher mode -> excluded project or PII flag -> gate -> cost cap -> ask.

File: `<data dir>/watchers.json` (`~/.claude/angeleye/watchers.json`), `{ "version": 1, "machine_enabled": {...}, "watchers": [ ... ] }`, written atomically like `preferences.service.ts`.
A watcher is **data, not code**: adding a seventh watcher is a new record plus a prompt file, no new route.

| Field                  | Type                                                           | Meaning                                                                                                                 |
| ---------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `id`                   | string                                                         | one of the six ids in section 1                                                                                         |
| `enabled`              | boolean                                                        | off = never runs                                                                                                        |
| `mode`                 | `"off" \| "dry_run" \| "live"`                                 | `dry_run` writes only to the report file (section 18); `live` also stores findings                                      |
| `reads.event`          | `"user_prompt" \| "stop" \| "tool_failure" \| "session_batch"` | which event starts it                                                                                                   |
| `reads.fields`         | string[]                                                       | exact fields sent: `prompt`, `last_message`, `registry.first_real_prompt`, ... Nothing outside this list leaves the Mac |
| `reads.context`        | object                                                         | extra text: `{ "previous_agent_message_chars": 600 }`                                                                   |
| `reads.max_chars`      | number                                                         | hard truncation of every text field before sending                                                                      |
| `gate`                 | `{kind:"none"} \| {kind:"word_check", id:string}`              | the free check (sections 8, 9, 11)                                                                                      |
| `when.kind`            | `"live" \| "nightly"`                                          | live = in the hook queue; nightly = batch job                                                                           |
| `when.nightly_at`      | `"HH:MM"` local                                                | nightly start, e.g. `02:00`                                                                                             |
| `model`                | string                                                         | `claude-haiku-5-5`, or `none` for a free-rule watcher                                                                   |
| `prompt_file`          | path                                                           | the prompt text, versioned in the repo: `server/src/config/watchers/<id>.prompt.md`                                     |
| `prompt_version`       | number                                                         | written into every run row                                                                                              |
| `output`               | JSON schema                                                    | the answer shape (sections 5-7); an answer that fails the schema is a failed run                                        |
| `threshold`            | `{field, op, value}`                                           | when to tell: `{frustration >= 4}`, `{confidence >= 0.8}`, `{video_idea_score >= 4}`                                    |
| `sink`                 | object                                                         | where it tells, through which verb (sections 5-7)                                                                       |
| `limits`               | `{max_per_day, daily_cost_cap_usd, timeout_ms}`                | stop rules; over the cap the watcher goes quiet and logs `skipped_cap`                                                  |
| `exclude_project_dirs` | string[]                                                       | projects never sent (client-confidential ones). Default empty; David fills it                                           |
| `examples_file`        | path                                                           | the hand-checked examples (about 20 per watcher) used as the test fixture and as few-shot lines in the prompt           |
| `push`                 | `{enabled, target}`                                            | **`enabled` false by default.** Off = store only. On = also call `sink`. Switched per watcher, by hand, after the trial |
| `rule_version`         | number                                                         | version of the free rule, written into every finding                                                                    |

## 5. W1: frustration + "is this a go"

**Who typed it (new, free, runs first).** `user_prompt` also carries agent messages. Drop: `<agent-message`, `<task-notification`, the
`findFirstRealPrompt` list, and a paste-only line (`<pasted_content>` with nothing typed around it) whose paste opens like a seat
message (`[from`, `From:`, `---`, `name@rig`). Keep a paste David wraps with his own words and judge **only his words**. This rule is
a heuristic: the dry run lists 20 dropped lines for David to check. Without it the watcher would score agents as David.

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

**Threshold and finding.** `frustration >= 4` stores a finding: cause, score, up to 12 words of evidence, session, project. A `go` label of
`thinking_aloud` or `question` followed in the same turn by Edit/Write/Bash stores a second finding, `acted_on_non_go`.

**Sink (pull).** Findings store (section 13). `cause = said_before_still_not` is counted separately in the count line.

**Push, later.** Sage (`sage@inner-circle`) by `rig send sage@inner-circle "<row>" [--host <host>]`, one line of JSON
`{"kind":"frustration","at","session_id","project","score","cause","evidence","line_chars"}`. The typed line itself is never sent. How Sage
files it is not known (section 20). Telling the seat itself stays off (choice 3): `hooks.ts:415` has already answered the hook, and
AngelEye does not know a session's rig seat name.

**Failure behaviour:** timeout 8 s (`limits.timeout_ms`); one retry; then write a run row `status:"error"` and send nothing. A failed Haiku call never blocks `writeEvent` (the watcher runs after it) and never throws into the queue. Invalid JSON = failed run. When push is on, a Sage send that fails is retried 3 times over 10 minutes from the run log, then `status:"sink_failed"`.

**Cost per day (assumed token sizes, section 15):** 160 calls, about US$0.01.

## 6. W2: promise made

**Input event:** `stop` (and `subagent_stop`, off by default). Sent: `last_message` (max 2,000 chars) and `project`.

**Gate:** the free word check (section 11). Only turns that pass reach Haiku. Target: about 1 in 4.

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

**Threshold and finding:** `promise == true` and `confidence >= 0.8` stores a finding (`what`, `when`, `who`).
**Sink (pull):** the findings store. **Push, later:** add a row to the to-do store with the existing verb `python3 /Users/davidcruwys/dev/ad/brains/openrig/rigs/exec/coord/tools/todo.py add <id> <owner> <status> <title...>`
(`todo.py` usage, docstring lines 1-14; valid statuses `you|run|done|dropped`).

- `id`: `prm-<yyyymmdd>-<first 6 of sha1(session_id + prompt_id)>` (same turn twice = same id; AngelEye checks `live.json` for the id before adding, because `todo.py add` was not shown to refuse a repeat).
- `owner`: `agent:<project>`; `status`: `run`; `title`: `Promised: <what> (<project>)`. Then `todo.py link <id> <angeleye session url>` so David can open the turn.
- Only `what` and the project name go into the title. The agent message is not stored in the to-do.

**Failure behaviour:** same as W1. With push on, if the `todo.py` path is missing or exits non-zero: `status:"sink_failed"`, keep the row in the run log and retry on the next nightly run. The to-do store sits under the `brains` repo on whichever Mac Bruce runs; if AngelEye runs on another Mac the call needs `--host` or a different route (not checked, section 14).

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

**Threshold and sinks.** A score of 4+ stores a finding; every session's outcome is stored. **Push** to Captain's Log is off until
the trial shows the ideas are good. David: "It would be better if video ideas were going into a content calendar. They can go into
Captains Log for now because we haven't built content calendars into Flow Studio but we do need them."

- **Needed and not built: a content calendar.** It does not exist. No API is assumed for it.
- `push.target` is `captains-log` now and swaps to `content-calendar` in the settings record when that exists. The finding keeps
  title and pitch, so past ideas can be replayed into the calendar.

- **When push is on:** `video_idea_score >= 4` -> a **capture in Captain's Log**. The MCP tool is `capture_create` `{text, title?, externalId?, createdAt?, source?:"api"}` (agent-facing; it says it mirrors `POST /api/captures`). AngelEye is a server, not an MCP client, so it should call the **mirror `POST /api/captures` on Captain's Log** (host of record: M2, `https://mac-mini-m2.tail1acb0f.ts.net` -> :7101) with the same body. The body shape of the HTTP route was not read (section 14).
  `externalId` = `angeleye:<session_id>:video-idea`, so a re-run returns the existing capture (the tool is idempotent on `externalId`). `text` = pitch + `Source: AngelEye session <session_id>, <date>, <project>`; `title` = `video_title`. The tool runs a claude CLI enrichment (15-30 s, synchronous): fine in a nightly batch, so calls are made one at a time.
- Every session's **outcome** is stored as an AngelEye observation. Smallest fit with what exists: one `EnrichmentPass` via `appendEnrichmentPass` (`enrichment.service.ts:28`): `{version, enriched_at, model:"claude-haiku-5-5", changes:{session_outcome: "<value>"}, notes:"<outcome_evidence>"}`. This needs **one schema change**: add optional `session_outcome?: "done"|"partial"|"stuck"|"abandoned"` to `RegistryEntry` (shared/src/angeleye.ts, next to `enrichment_version`, line 302). **Gotcha:** `_doAppend` skips a pass whose `version` already exists (`enrichment.service.ts:44-50`), so the watcher must use its own version number range (proposed 1000 + prompt_version), never the loop's.
  Alternative if David prefers not to touch `RegistryEntry`: append to `docs`-style `observations.jsonl` under `<data dir>`; costs a second reader. Not recommended.

**Failure behaviour:** the batch is resumable: each session has a run row; a night that fails halfway resumes on the next run with the sessions that have no row. A Captain's Log failure keeps the row `sink_failed` and retries the next night. Batch results that come back late (up to 24 h) are matched by `custom_id = <watcher>:<session_id>`.

**Cost per day (assumed sizes):** about 100 sessions a day, about US$0.02.

## 8. W4: "done" with no proof

**Input event:** `stop`, plus the turn's `tool_use` events (same `prompt_id`). **Settings:** `gate: {kind:"word_check", id:"done-claim"}`,
`reads.fields: ["last_message", "turn.tool_summary"]`, `max_chars` 2,000, `when: live`.

**Free rule (most of the work).**

1. No claim of done / fixed / working / complete / shipped -> skip.
2. A check ran after the turn's last edit (a test, build, `curl`, `git commit`, a screenshot, or a re-read of the edited file) -> not flagged.
3. A claim with **no** tool call at all and no link, path, command, commit hash or test count in the message, and nothing said to have "passed" -> **flagged, free**.
4. Everything else is unclear -> Haiku.

**Sent to Haiku:** the message (2,000 chars) and tool names with summaries (first 80 chars each, up to 20). No tool output.

**Prompt:** `server/src/config/watchers/done-no-proof.prompt.md` (version 3, 25 Dec) is the current text: a named check that passed, something seen working, or a stated second-hand report backs a claim, and the model copies out the backing words first. The first draft follows.

**Prompt (draft):**

```
You read an AI coding agent's closing message and the list of steps it ran in that turn.
Does it CLAIM something is done, fixed or working? Does the turn show proof for THAT claim: a link, a test run, a command that checks it, or a commit?
An edit is not proof. A plan to check later is not proof. "I could not verify" is not a claim.
Answer ONLY with JSON: {"claims_done":bool,"claim":"<=15 words","proof":"none|link|test|command|commit","confidence":0-1}.
<<examples>>
```

**Threshold:** `claims_done && proof == "none" && confidence >= 0.8` (a free-rule flag has confidence 1).
**Finding:** the 15-word claim, session, project, `decided_by: free | haiku`. **Sink:** findings store. No push target named.
**Failure:** timeout 8 s, one retry, `status:"error"`, no finding. An unclear turn is never flagged on failure.
**Cost:** about 2% of turns reached step 3 or 4 in the sample (6 of 323); allow 30 Haiku calls a day, under US$0.01.
**Privacy:** closing message and tool summaries (commands and file paths, redacted as in section 16). No output, no file contents.
**Known miss:** a check that ran but did not test the claim passes step 2. The weekly missed-catch sample looks for it.

## 9. W5: asked David instead of looking

**Input event:** `stop`. **Gate (free):** a `?` in the last 600 chars of the message, **and** the turn began with a line David typed
(section 5's filter), so questions to other seats are skipped. An `AskUserQuestion` call found in `post_tool_batch` also passes.
**Settings:** `reads.fields: ["last_message", "turn.tool_summary", "project"]`, `max_chars` 1,500, `when: live`.

**Prompt (draft):**

```
You read the question an AI coding agent put to the developer, and the steps it ran first.
Could the agent have found the answer itself, on this machine or in the project: a path, a setting, a version, whether a file or thing exists, whether something is running?
A choice, a preference, permission, money, or anything only the person knows is NOT findable.
Answer ONLY with JSON: {"asks_person":bool,"kind":"path|setting|exists|status|choice|permission|other","findable":"yes|no|unsure","where":"<=12 words: where to look","confidence":0-1}.
<<examples>>
```

**Threshold:** `asks_person && findable == "yes" && confidence >= 0.8`.
**Finding:** the question (first 20 words), `kind`, `where`. **Sink:** findings store. No push target named.
**Failure:** as W4. **Cost:** 32 of 324 turns ended in a question in the sample (1 in 10); allow 100 calls a day, about US$0.01.
**Privacy:** the closing message and tool summaries only.
**Not the same as idea 1:** this asks whether it could have been found, not whether he was asked before.

## 10. W6: spinning

**Input event:** `tool_failure`. **No Haiku** (`model: none`). Skip `payload.is_interrupt` true (David stopped it) and `agent_id`
streams are counted separately from the main seat.

**Free rule.** Signature = the error text with paths, numbers and ids replaced, first 120 chars. Fire when one session (and agent)
reaches the **3rd** occurrence of the same signature, or the same tool with the same input fails 3 times. One finding per signature per
session; later repeats update its count. Ignore errors with almost no text (a bare `Exit code 1` from a search that found nothing).

**Which step failed.** `tool_failure` does not keep the tool name or input (section 3). Join to the next `post_tool_batch` by error text
(73 of 87 matched), or make the small change that stores `tool`, `tool_use_id` and `tool_summary` on failures (recommended; two lines near
`hooks.ts:396`). Without either, the finding shows the error only.

**Output (no model):** `{"signature","count","tool","first_at","last_at","error_head":"<=20 words"}`. **Threshold:** `count >= 3`.
**Sink:** findings store. No push target named. **Failure:** a rule exception logs a run row and never blocks event storage.
**Cost:** zero. **Privacy:** nothing leaves the Mac.
**Sample:** 3 of 23 sessions, 17-20 Dec, would have fired. **Misses:** a step that fails while reporting success (exit 0).

## 11. The free word check (the cheap gate)

A pure function `passesGate(id, text): boolean`, no network, in `server/src/services/watcher-gate.service.ts` (new), unit-tested.

- Goal: only about **1 agent turn in 4** reaches Haiku for W2 (the ideas-deck target). The measured turn volume is 778 agent end-turns on the M4 on 17 Dec; so about 195 pass.
- Draft rule for `promise-made`: pass if `last_message` (lower-cased) contains any of: `i'll`, `i will`, `i'm going to`, `next i`, `then i`, `we'll`, `we will`, `tomorrow`, `later today`, `later,`, `follow up`, `come back to`, `circle back`, `after that`, `once that`, `will do`, `let me know when`. Also pass if the message is longer than 3,000 chars and has a "next steps" heading (promises hide there).
- Tune by the dry run (section 18): the pass rate is reported. If it is above 35%, tighten; if the hand-checked examples show a real promise that did not pass, loosen. **A gate miss is silent**, so the dry run lists a sample of 20 rejected turns for David or the tester to eyeball.
- W1 has only the who-typed filter (section 5). W3 has none. W4 and W5 have their gates in sections 8 and 9.

## 12. Where watcher settings live

`~/.claude/angeleye/watchers.json` (section 4), read at server start and on `POST /api/watchers/reload`. Edited by hand or through a small Settings panel (the existing `SettingsView.tsx` is the place; the panel is **out of scope** for the first build: edit the file). Prompts live in the repo (`server/src/config/watchers/*.prompt.md`) so a prompt change is a commit and a `prompt_version` bump. If Haiku runs through the subscription (choice 1) there is no key. Only the paid-API fallback needs one, read from an environment variable named in `watchers.json` (`api_key_env`), **never** stored in the file or the repo.

## 13. Findings store, pull and the count line

**Store.** One row per finding, appended to `~/.claude/angeleye/watchers/findings.jsonl`; a mark is a later row with the same `id`
(latest wins), so nothing is rewritten.

```json
{
  "id": "<watcher>:<session_id>:<event_id>",
  "ts": "…",
  "watcher": "done-no-proof",
  "prompt_version": 1,
  "rule_version": 1,
  "decided_by": "free",
  "session_id": "…",
  "event_id": "…",
  "project": "…",
  "summary": "<=20 words",
  "evidence": "<=12 words",
  "answer": {},
  "confidence": 1.0,
  "mark": null,
  "marked_at": null,
  "mark_note": null,
  "pushed": false
}
```

**Read (pull).**

- New read-only MCP tool `list_findings(watcher?, since?, unmarked?, limit?)` beside the existing ones (`mcp/angeleye-mcp.ts`), over
  new `GET /api/watchers/findings`. The MCP server stays read-only; marks go through `POST /api/watchers/marks`.
- `GET /api/watchers/findings/count` returns `{new, by_watcher, said_before}`. "New" = unmarked and under 24 hours old.

**The one line Bruce reads.** "AngelEye: 3 new findings (2 said-before)", added to a page he already reads, the same way the To-do
page builder prints "Future list: N items (ask Bruce)." (`openrig/rigs/exec/coord/tools/todo-sync.py:151`). That is a change in brains,
made when this is built. If the builder does not run on the M4, AngelEye cannot be read from there: **not checked**.

**Why pull first:** Sage reachability and held messages are the weakest part of the system this week, Duet has a $70 spend cap that
cannot be measured locally, and the three push checks in v1 (Sage row, Captain's Log body, to-do repeat) are all still open.

**How well we know Sage and Bruce.** Not known: how Sage turns a message into a log row; which host Sage runs on; whether Bruce's
session has the AngelEye MCP tools. Known: the MCP server is stdio and talks to `localhost`, so a **cloud** Sage cannot call it directly.
Until that changes, Sage pulls through Bruce.

## 14. How a run is logged

One row per ask, appended to `~/.claude/angeleye/watchers/runs-YYYY-MM-DD.jsonl` (same flat-file style as the rest of AngelEye):

```json
{
  "ts": "2026-12-20T03:12:09Z",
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
  "sink": "findings",
  "sink_status": "ok",
  "sink_ref": "promise-made:…"
}
```

- `status`: `ok | error | skipped_gate | skipped_cap | skipped_excluded | timeout`.
- The row holds the model's short answer but **not** the text sent. (The text is already in the session file; the row carries `session_id` + `event_id` to find it.)
- `GET /api/watchers/runs?date=` returns the rows; `GET /api/watchers/summary?date=` returns counts, gate pass rate, fired count, cost. Read-only.
- The daily cost cap (`limits.daily_cost_cap_usd`) is checked from this file before each call.
- `status` adds `skipped_machine` and `skipped_not_typed`. A free-rule watcher logs `cost_usd: 0`, `tokens_*: 0`.

## 15. Cost and value

David's figure: **about A$3 a month** whether run cheap or full rate. Planning ceiling: **A$8 lean, A$90 at full rate**.
On the subscription route (choice 1) the real cost is **1-2% of the weekly meter**, a guess until the trial run measures it.

| Watcher                      | Calls a day | Assumed tokens (new / cached / out) | US$ a day                       |
| ---------------------------- | ----------- | ----------------------------------- | ------------------------------- |
| Frustration + go             | 160         | 300 / 700 / 45                      | 0.0095                          |
| Promise made                 | 400         | 520 / 500 / 35                      | 0.0298                          |
| Video idea + outcome (batch) | 100         | 2,800 / 500 / 90                    | 0.0165                          |
| Done with no proof           | 30          | 600 / 500 / 40                      | 0.0026                          |
| Asked instead of looking     | 100         | 500 / 500 / 40                      | 0.0075                          |
| Spinning                     | 0 (free)    |                                     | 0                               |
| **Total**                    | 790         |                                     | **0.066 = about A$3.1 a month** |

Haiku 5.5: US$0.10 in, 0.50 out, 0.01 cached per million; batch half price; US$1 = A$1.533. Token sizes are **assumed**. The first three
call counts are v1's fleet estimates, so on M4 alone they are a ceiling.

**Value test.** It pays if the watchers catch **2-3 real things a week** with few false alarms. The risk is noise (David's attention), not
money. The trial run reports real catches against false alarms **per watcher**.

## 16. Privacy: what text leaves the Mac

| Watcher | Leaves the Mac for Haiku                                                    | Never leaves                                              |
| ------- | --------------------------------------------------------------------------- | --------------------------------------------------------- |
| W1      | the typed line (max 1,500 chars), the previous agent message (max 600)      | file contents, tool output, paths beyond the project name |
| W2      | the agent's last message (max 2,000 chars)                                  | the rest of the turn, tool calls                          |
| W4      | the closing message (max 2,000), up to 20 tool summaries                    | tool output, file contents                                |
| W5      | the closing message (max 1,500), tool summaries, project name               | tool output, file contents                                |
| W6      | **nothing** (no model call)                                                 | everything                                                |
| W3      | a digest: first prompt, up to 12 trimmed lines, final agent message, counts | transcript, tool input and output                         |

- **Not sent at all:** sessions with PII flags (`detectPiiFlags`, `classifier.service.ts:345`), sessions in `exclude_project_dirs`, sessions where `session_class` is `machine_signal`.
- **Stripped before sending:** key-shaped strings (`sk-…`, `ghp_…`, 32+ char hex or base64 runs), `.env`-style `NAME=value` lines, email addresses. This is a best-effort filter, tested on a fixture; it is not a promise of zero leakage.
- **What goes to other apps (only when push is on):** Sage gets the 12-word evidence, not the line. The to-do gets a 15-word summary. Captain's Log gets a pitch and a source line, not the transcript.
- Anthropic API data retention is the account's setting, not this ticket's (not checked).
- Proposed new `category: watcher` in `docs/requirements/format.md` (this ticket is filed as `classifier` for now).

## 17. The self-improvement loop

```
 watchers -> findings -> weekly review deck (phone, ~5 min) -> David marks right / wrong / don't care
    ^                                                              |
    |   tighten or switch off  <- "don't care" clusters <----------+
    |   free rule replaces Haiku <- answers that always read the same
    |   new settings record    <- repeats no watcher covers
    +-- every marked row becomes a test fixture (a prompt change cannot silently get worse)
```

**Owner and timer.** The **appy-developer seat** holds a weekly recurring item of its own. **No loose launchd job.** The mechanism inside
the seat is not chosen.

**The review deck.** At most 20 rows: newest unmarked findings, spread across watchers, plus 5 **not**-flagged turns ("did we miss this?")
because marks alone never show misses. Answers save in the deck's database; the seat writes them back with `POST /api/watchers/marks`.

**Mark fields:** `mark: right | wrong | dont_care`, `marked_at`, `mark_note`, `marked_in: <deck url>`. A missed catch is
`{"kind":"missed","watcher","session_id","event_id","note"}`.

**Weekly report** (`watchers/weekly-<yyyy>-w<nn>.json`):

```json
{
  "week": "…",
  "watchers": [
    {
      "id": "…",
      "findings": 0,
      "right": 0,
      "wrong": 0,
      "dont_care": 0,
      "unmarked": 0,
      "missed": 0,
      "score": 0.0,
      "calls": 0,
      "free_decided": 0,
      "tokens": 0,
      "cost_usd": 0.0
    }
  ],
  "dont_care_clusters": [],
  "promote_to_free_rule": [],
  "uncovered_repeats": [],
  "fixtures_added": 0
}
```

`score` = right / (right + wrong); unmarked rows do not count.

**Rules (starting values, to tune).**

- 3+ "don't care" rows that look alike -> tighten that watcher's rule or prompt.
- Score under 0.5 two weeks running (at least 6 marks) -> propose switching it off.
- A pattern marked right 10+ times and never wrong -> propose it as a free rule (`rule_version` + 1). Cheaper and steadier.
- Something that keeps coming up that no watcher covers -> propose a new settings record.
- Before a prompt or rule change ships, all marked fixtures run; a previously right row that now fails blocks it. Fixture text is
  rewritten, not copied from David's sessions.

## 18. Done-check

**A. Tests on a fixture of real-shaped events** (`server/src/test/fixtures/watchers/`, vitest, the same style as `classifier.service.test.ts`):

- `events-real-shape.jsonl`: at least 40 events copied in shape from real sessions (fields exactly as `hooks.ts` stores them: `user_prompt` with `prompt`, `prompt_id`, `session_title`; old-style `user_prompt` with `payload.prompt`; `stop` with `last_message`, `payload`, `prompt_id`; `session_end`). Text is rewritten, not copied from David's sessions.
- A fake Haiku client returns canned answers, so tests are free and repeatable.
- Cases that must pass: (1) "fucking awesome" scores 0; (2) the 5 cause labels each have 2 examples; (3) each of the 6 go labels has 2 examples; (4) a `stop` with "I'll fix that tomorrow" passes the gate and fires at 0.91; "I fixed it" is gated out; (5) a fired promise writes the `todo.py add` argv exactly (the sink is a spy); (6) the same event twice writes one to-do (idempotent); (7) a Haiku timeout writes a run row `timeout` and the event is still stored; (8) over the cost cap writes `skipped_cap`; (9) an invalid JSON answer is a failed run, nothing sent; (10) a PII-flagged or excluded session is never sent; (11) the redaction filter removes a fake `sk-` token; (12) W3 `appendEnrichmentPass` with a 1000+ version is not skipped by the existing-version check; (13) a Captain's Log failure leaves `sink_failed` and a retry later succeeds without a second capture.
- New cases for v2: (14) a machine not in `machine_enabled` makes no call and no finding; (15) `push.enabled:false` never calls a sink; (16) `<agent-message` and a seat paste are not judged, David\'s words around a paste are; (17) done-claim with a test run after the edit is not flagged, with no tool and no proof is flagged free; (18) a choice question is not flagged, a "where is the file" question is; (19) the 3rd identical error fires once, the 4th updates the count, an interrupt is ignored; (20) a mark row wins over the finding and the weekly score adds up.
- `npm test` passes; the existing classifier and hook tests still pass (the watcher must not change any existing output).

**B. A dry run over one real day** (`POST /api/watchers/dry-run?date=YYYY-MM-DD` or `npx tsx scripts/watchers-dry-run.ts <date>`):

- Replays that day's stored events through each watcher with `mode: dry_run`. **Sinks are stubbed**: nothing goes to Sage, the to-do or Captain's Log; every would-be message is written to `~/.claude/angeleye/watchers/dry-run-<date>.md` (a readable report) and `.jsonl`.
- The report shows per watcher: events read, gate pass rate (W2), calls made, fired count, measured tokens and cost, and the first 10 would-be messages. Plus 20 gate-rejected turns to eyeball. Plus a "was it right?" column for David to mark.
- **Two-step:** the gate-only dry run (no Haiku, no API key) can run first and proves the 1-in-4 claim and the sink formatting. The full dry run needs Haiku (choice 1).
- Acceptance: gate pass rate for W2 between 15% and 35% on the chosen day; on the 34 hand-sorted frustrations, W1 scores at least 4 on at least 27 (80%) and scores praise lines (the 9) below 3; David reads the report and says go.

**C. Two-week trial** (`mode: live`, push off): findings stored, weekly reviews run, and the report shows real catches and false alarms per watcher. Target: 2-3 real catches a week.

**Not in the done-check:** any live write to the target apps. That happens only after David says go on the dry-run report.

## 19. Acceptance Criteria

- [ ] `watchers.json` (section 4) validated on load with Zod; a bad record disables only that watcher and logs why.
- [ ] Machine switch: any machine not listed is off.
- [ ] A watcher never runs before `writeEvent` and never delays the 202 reply (`hooks.ts:415`); a failure never breaks event storage.
- [ ] All six watchers implemented as settings records (plus prompt files where a model is used), `mode: dry_run`, `push.enabled: false`.
- [ ] Who-typed filter, both free gates, the free done-claim rule and the spinning rule unit-tested.
- [ ] Findings store, `list_findings`, count endpoint and marks endpoint; the MCP server stays read-only.
- [ ] Run log written for every ask; cost cap enforced.
- [ ] Redaction and exclusion rules (section 16) enforced and tested.
- [ ] `session_outcome` added to `RegistryEntry` and written through `appendEnrichmentPass` with its own version range.
- [ ] Weekly report and review deck produced from findings and marks; marked rows become fixtures.
- [ ] Fixture tests (18 A) pass; dry-run report (18 B) accepted by David.
- [ ] No push until `push.enabled` is set by hand for that watcher, after the trial.

## 20. Checked / not checked, and hand-offs

**Read (19 Dec, v1):** see v1's list: AngelEye docs, `hooks.ts`, the enrichment, classifier and preferences services, the MCP tool names, event types, `todo.py` usage, the `capture_create` description.

**Read or measured (20 Dec):** `hooks.ts` (event mapping, tool, failure and stop fields, payload stripping), `mcp/angeleye-mcp.ts` (transport), M4 event files 17-20 Dec (counts and field names only), `~/.claude/settings.json` hook names, the machine keys in `machines.json`, `todo-sync.py` (the stamp line).

**Not checked (each could change the build):**

1. How Sage turns a message into a log row, which host Sage runs on, and whether Bruce's session has AngelEye's read tools.
2. Whether the To-do page builder runs on the M4 (needed for the count line).
3. The body of Captain's Log `POST /api/captures`, and whether AngelEye can reach it (needed only for push).
4. Whether `todo.py add` refuses a repeated id (needed only for push).
5. Whether AngelEye runs on the M2 or Roamy today.
6. Real token sizes, the real share of the weekly meter, API retention terms.
7. Every prompt and free rule is untested draft. No Haiku call was made. The sample counts are pattern matches, not judged by a person.
8. A way to map a session to its rig seat name (only for "tell the seat").

**Hand-offs when built:** the push wrappers (`rig send`, `todo.py add`, Captain's Log) have no OpenRPC action today; this ticket uses the existing verbs.

## 21. Out of scope

Ideas 1, 6, 7 and 9, and the unspecified halves of 4, 8 and 10; the content calendar itself; OpenRPC actions for the target apps; a Settings panel; a Sage-side log format; telling the seat unless David chooses it; any change to existing classifier output.

## 22. Choices for David (also the last slide of the deck)

1. **How Haiku runs: subscription or paid API account.** Recommend the **subscription**: a trimmed `claude -p --model haiku` call (about 724 start tokens and 1.1-1.5 s a call, measured in the 18 Dec decision-models deck), no API key, roughly 1-2% of the weekly meter (a guess). The paid account is the fallback.
2. **Which watcher switches from pull to push first, after the trial.** Recommend **frustration -> Sage**: a log row cannot do harm.
3. **"Is this a go": log only for two weeks, or tell the seat.** Recommend **log only**.

**Spec deck:** `out/deck/index.html` in the run folder `appy-developer/2026-12-20-watchers-v2` (not published; the link is added when appy-developer publishes it).
