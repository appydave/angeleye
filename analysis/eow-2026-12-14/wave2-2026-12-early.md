---
type: analysis
title: 'Wave 2 backward pass: 1-7 Dec 2026'
description: 'Compactions, cost per finished job, repeat asks and trend for 1-7 Dec 2026, M4 transcripts only. Part of the 14 Dec end-of-week token burn.'
tags: [analysis-campaign, wave2, cost-per-job, end-of-week]
timestamp: 2026-12-14
created: 2026-12-14
function: content
---

# Wave 2, 1-7 Dec 2026 (the week before the 8-14 Dec worker's pass)

## How the numbers were made (read this once; the other month files point here)

- **Source**: every main-session transcript on the M4 (`~/.claude/projects/*/*.jsonl`, 8,786 distinct session ids seen across 27 Jul-14 Dec). Subagent files, the M2 and cloud sessions are NOT included.
- **Method**: Sage's `cost_per_job.py` rules (a _job_ = one inbound ask plus every model call until the next ask; _finished_ = the turn ended cleanly; cost = tokens at list prices), run once over the whole transcript history with my own driver script (kept in the session scratchpad, not in the repo). Months are Bangkok-time days. The method is in `/Users/davidcruwys/dev/appyrigs/rigs/cost-per-job/METHOD.md`; the old AngelEye wave method (per-session classifiers, bp-batch/bp-findings) is in this folder's parent. I did not reuse `session-index.jsonl` because it stops at the March-era sessions (924 rows, schema v3) and carries no cost or compaction fields, so it cannot answer these four questions.
- **Dollar figures are list-price equivalents, not invoices.** All models are priced at the table in `cost_per_job.py` (opus 4/20, sonnet 2/10, fable 8/40 per million in/out). Older model ids (`claude-opus-5`, `claude-haiku-4-5`, `claude-opus-4-8`) are priced at the nearest current family, so August-September dollars may be wrong in absolute size. INFERRED: trends within a month hold, cross-month dollar comparisons carry that error.
- **Compaction** = a user line starting "This session is being continued" (the summary Claude Code writes). Resumed sessions can replay old lines, so a few compactions may be double-seen. Same session id sitting in two project folders (the 27 Nov side-jobs/work rename) is deduped: I keep the larger copy. Calls that appear in different session files (resume/fork replay) are NOT removed: about $316 of November and $28 of 1-7 Dec.
- **"Work lost or redone after compaction"** is NOT directly observable. I measure proxies: (a) the cost of the first call after the compaction (it rebuilds the cache), (b) Read calls in the next 12 calls on a file the same session had already read, (c) David messages in the next 5 typed messages that say "I already told you / you forgot". Anything beyond that is INFERRED.
- **Repeat ask to David** = the same question (80% word overlap) in the final text of two different jobs in one session on one day. It does not prove David failed to answer in between. I add "no typed message from David between them" as a stronger signal; replies sent as rig messages (kind `rig`) are not counted as typed, so that signal over-counts. INFERRED.

## Headline numbers, 1-7 Dec

| Measure                                       | Value                                                                                                    |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Sessions active                               | 132                                                                                                      |
| Total at list price                           | about $1,631 (daily: 1 Dec $181, 2 Dec $162, 3 Dec $193, 4 Dec $186, 5 Dec $183, 6 Dec $341, 7 Dec $384) |
| Finished jobs / jobs                          | 3,573 / 3,575 (2 failed)                                                                                 |
| Cost per finished job, fleet                  | $0.46                                                                                                    |
| Model split                                   | Opus $1,526 (94%), Sonnet $81, Fable $24                                                                 |
| Cache rebuilds (one call writing 50k+ tokens) | 408 calls costing about $446 (27% of the total)                                                          |
| Compactions seen                              | 27 (avg context at compaction 303k tokens), 5 `/clear`                                                   |
| Cost of the first call after each compaction  | $5.7 in total                                                                                            |
| Redone jobs (same ask twice same day)         | 10, about $5                                                                                             |
| Repeat asks to David                          | 83 (50 with no typed David message between)                                                              |
| Tool errors                                   | 584                                                                                                      |

## 1. Compactions and restarts

- 27 compactions in 7 days across 12 sessions. Spread is thin: the four-compaction session is `c69b1b5b` (captains-log-orch, 6-7 Dec, $60 in the week), then `01c6d92e` fleet-lead (3), `aab96708` flivideo-orch (3, all 6-7 Dec). Evidence: compaction timestamps 6 Dec 18:34, 7 Dec 00:03, 04:06, 07:40 in `c69b1b5b`.
- **Compaction came late.** Context before each compaction averaged 303k tokens and the four captains-log-orch compactions were at 245k, 223k, 366k, 366k. On 6-7 Dec, flivideo-orch `aab96708` compacted at 312k, 364k, 367k. These are the "late auto-compactions" the 12 Dec token deck later counted. At about $0.20 per million read from cache, a 365k context costs roughly $0.07 per call just to re-read, before any new work.
- **Cost of the compaction itself is small in this week**: $5.7 for all 27 first-calls-after. The OpenRig "ceremony" turns (prepare, `/compact`, restore, audit) do not appear yet: upkeep turns = 0 for 1-7 Dec. They start showing from 8 Dec (see the 8-14 Dec file by the other worker). So the real cost in this week is not the compaction, it is running at 300k+ context for hours before it.
- **Work lost or redone after compaction: little visible.** Only 3 re-reads of already-read files within 12 calls of a compaction (one each in fleet-lead `01c6d92e` and appyrig-orch `ff28f9c4`, one elsewhere), and 1 David message in the next five that sounds like a re-statement. What I see instead is a re-orientation pattern: after each `c69b1b5b` compaction the first tools are `STATE.md` edits, `rig queue show`, `capture_get` x4 (6 Dec 18:34) and `ssh` status checks (7 Dec 00:03), i.e. the seat rebuilds its picture from its own files. INFERRED: that costs a few turns each, not lost work. The summaries were 13-20k characters.
- `/clear` (5): `c69b1b5b`, `e01-lead@videos` `ede3e8ce`, `ops-orch` `3afda00c`, `bruce-boss@exec` `10c7e3b1`, `aab96708`. Not individually priced; their first call is a full cache write (see startup tax in METHOD.md).

## 2. Cost per finished job, by seat (1-7 Dec)

| Seat (session)                         | $ in week | Finished jobs | $ per finished job | What drove it                                                                                                                                                              |
| -------------------------------------- | --------- | ------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| flivideo-orch (`45f23096`, `aab96708`) | 333       | 386           | 0.86               | Long jobs: `45f23096` carried a 413-call job at $42 on 21 Nov and a 241-call job on 16 Nov (both before this week but in the same live session); week context stayed 300k+ |
| bruce-boss (`dff27757`)                | 273       | 1,199         | 0.23               | Cheap per job (many short rig relays) but the biggest single session, 3,208 calls, 28 cache rebuilds costing $44                                                           |
| ops-orch (`8be937af`, `3afda00c`)      | 155       | 272           | 0.57               | 58 cache rebuilds costing $79 in one session = about half of its $145. INFERRED cause: long gaps between wakes let the cache expire so each wake re-writes a large context |
| captains-log-orch                      | 149       | 310           | 0.48               | Four compactions in 24 hours (6-7 Dec)                                                                                                                                     |
| e01-lead@videos (`dacbdfdc`)           | 102       | 231           | 0.44               | New seat 1-7 Dec, mostly steady work                                                                                                                                       |
| superrig-orch                          | 60        | 66            | 0.91               | Few jobs, big context                                                                                                                                                      |
| fleet-lead                             | 29        | 17            | 1.73               | Worst ratio: 3 compactions for 17 jobs                                                                                                                                     |
| hooks-orch (3 sessions)                | 43        | 45            | 0.95               | Few jobs per $                                                                                                                                                             |

The cheap-per-job seat is the one that relays (bruce-boss at $0.23); the expensive ones are seats whose single jobs run hundreds of calls.

**Spike**: 6 Dec ($341) and 7 Dec ($384) are about double the five-day baseline of about $181. Evidence: a rig relay to skills-orch on 6 Dec 11:47Z, "Bruce: END-OF-WEEK BURN, David's GO", and `captains-log-orch` receiving "meter jumped 65->72% in 30 min (the Fable audits)" on 7 Dec 07:51Z. So the spike was a deliberate burn, not waste.

## 3. Repeat asks to David

83 repeats, concentrated in four orchestrator seats: bruce-boss 31, flivideo-orch 33 (`aab96708` 19 + `45f23096` 14), ops-orch 11, skills-orch 5, captains-log-orch 3.

Examples (session, date, question):

- `aab96708`, 7 Dec: "Still open for you: Should an agent be allowed to record a whole screen, cropped to the demo window?" re-asked again twice the same day, reworded as "Agent recording a whole screen, cropped to the demo window: yes or no?".
- `8be937af` ops-orch, 4 Dec: "Next action - You: should we keep two stacks, Rust for terminal apps alongside the usual web stack?" three times, 0 typed David messages between.
- `8fcc4167` skills-orch, 6 Dec: "Question 2 of 4 is still waiting for you: should I draft an updated charter that makes decks, the shared player and brands my core job and marks the skills factory as banked?" three times.
- `3edf35db` captains-log-orch, 2 Dec: "Should I ask bruce-boss to have linda-lead build the narrated prep deck for tomorrow's call with Linda?" three times.
- `45f23096` flivideo-orch, 3 Dec: "should a builder fix FliChat's scroll bug (item 17), with the paragraph diff (item 18)?" three times.

Causes (INFERRED from the text, and the "no typed message between" count of 50/83):

1. **Templated closers**: every turn ends with a "Still open / Your move / Next action" block that restates all pending questions. Wake-ups (watchdog reminders, relays) create new turns, so the same block is re-sent each time.
2. **David is not at that window**: the seat asks in its own window while he works elsewhere; the question sits there. Memory notes (`feedback-bruce-questions-go-to-phone-or-deck.md`) already say he does not watch those windows.
3. **Real re-statements by David** are rare in this week: only 3 genuine ones. `1f10150c`, 3 Dec: "you're not remembering stuff I told you ... The harness is meant to be doing it." `38535fc7`, 6 Dec: "I've already given a brief around the operator agent." `534b8fe2`, 6 Dec: "we already did a great one" about the AppyDave trailer. These point at lost context between sessions rather than compactions.

## 4. Trend versus November, and which fixes show up

- Better: tool errors per $1,000 fell (572 on $1,631 = 0.35 per $; November 3,413 on $5,943 = 0.57 per $). Redone jobs stayed tiny.
- Worse: share of cost in cache rebuilds is 27% (408 calls, $446) vs 17% in November ($1,015 of $5,943). Compaction at a late 303k average.
- Daily run rate $181/day in the first five days vs November's $198/day (5,943/30): a small drop; the 6-7 Dec spike is the planned burn.
- Fixes visible in the data: none of the 8-14 Dec fixes exist yet (Sonnet workers rule 12 Dec = burn fix 4; quiet-ack hook; 150k compaction trigger; 230k auto fresh start 14 Dec). Sonnet is 4.9% of cost this week ($81 of $1,631), a baseline for the Sonnet-workers fix: November's Sonnet share was 11% ($698 of $5,943), so Sonnet use had in fact fallen going into December. Matches the 12 Dec deck line "the Opus share has climbed while Sonnet fell".
- The 17 Nov ruling to stop routine Fable gates (`feedback-gate-cost-fable-sparingly.md`) shows: Fable is $24 here vs $210 in November.

## Not covered / limits

- M2 seats (the build Mac) and every subagent file are absent, so builder cost is undercounted.
- I did not read the full text of every repeat ask; examples were chosen by count.
- "Finished" is a clean end of turn, not a verified outcome.
