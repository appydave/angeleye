---
type: analysis
title: 'EOW wave 8: what each type of M4 session costs, and where relay and orchestration overhead sits (1 Jul to 14 Dec 2026)'
description: 'Runs the old AngelEye forward pass (schema_version 3 classifiers, predicates P01-P25) over the 8,788 M4 sessions the index never covered, joins each session to de-duplicated list-price cost, and reports cost by session type, change since October, and relay/orchestration overhead.'
tags: [analysis-campaign, eow-burn, wave8, session-index, cost-per-job, session-types]
created: 2026-12-14
function: content
---

# Wave 8: what each type of session costs

Written 14 Dec 2026 (evening, Bangkok) by an ops-orch worker (Claude Opus 5.5) on the M4 (`mac-mini-m4`). Reader: David. Auditors: Sage and Duet. All dollars are **list-price equivalents** (Sage's price table in `cost_per_job.py`), not invoices. **Proposals only: nothing outside the two output files and the scripts was changed.** Anything I did not measure directly is marked **INFERRED**. 14 Dec is a partial day.

Words used, once:

- **Forward pass**: the old AngelEye method of giving every session one record: a type (BUILD, DEBUG ...), 25 yes/no questions ("predicates", P01 to P25) and a dozen smaller labels ("classifiers", C01 to C13).
- **cost_role**: my extra label, kept inside each record's `derived` block, that splits the old types the way the cost question needs: `ORCHESTRATE` (a lead seat that hands out work), `RELAY` (a coordinator or boss seat that carries messages between David and the leads), `PIPELINE` (a one-shot automatic call, for example Captain's Log enriching a capture), then the work types.
- **Reread / write**: the model remembers the chat cheaply (reread). Anything new it has to remember, or any rebuild after a quiet hour, costs more (write).

## 1. Verdict first

**8,788 M4 sessions classified (1 Jul to 14 Dec 2026) and costed at $28,082 (waves 7's de-duplicated M4 total was $28,386, so this is 1.1% lower; I did not chase the gap). The money is not in the work types. 174 orchestrator and relay sessions (2% of all sessions, 9% of the 1,848 that are not automatic calls) cost $12,949, 46% of everything. Their share grew from 14% in September to 34% in October, 66% in November and 82% in December.** Per-type numbers are in section 3, and how far to trust the labels is in section 7: about two in three labels are right on a random read, about four in five by cost in the top 60 sessions.

## 2. What I did

- **The old index stops before this data starts.** `analysis/session-index.jsonl` has 924 records (schema_version 3), all analysed up to 23 Mar 2026. `~/.claude/projects/*/*.jsonl` on the M4 holds 8,803 session files, the oldest first written on 1 Jul 2026. I checked every id: **0 overlap**. So "where the index stops" is "before every file on this machine", and the whole local history was in scope.
- **The repo has no classifier script.** The old waves used agents reading each session (`docs/planning/angeleye-analysis-1/`). Only `compute-session-shape.py` (shape numbers) exists. I applied the schema by script: rules from `learnings/analysis-lenses.md` (C01 rules 1-14, predicates P01-P12, P17-P25, classifiers C02-C13, observations O06-O08). Scripts are in `wave8-scripts/`: `w8_extract.py`, `w8_dedupe.py`, `w8_classify.py`, `w8_analyse.py`, `w8_publish.py`, plus `w8_verified.json` (my reading verdicts).
- **Cost** comes from Sage's `cost_per_job.py` (imported: same price table, same `cost_of`, same user-message classifier). One API call is counted once across all files and folders (the wave 7 rule: keep the copy with the most output tokens), and a call belongs to the earliest session that contains it. Subagent files are added to their parent session. 12 files were folder aliases of the same session (`work`, `workspaces`, `side-jobs` symlinks); 8,788 unique sessions remain.
- **Reading**: after the first scripted pass I read 101 random sessions (three samples, start, prompts, tools, end) and the 60 most expensive sessions (49% of all spend), then fixed rules and 136 labels. Section 7 gives the hit rates.
- **Commits**: 18 batches of 500 (newest first) landed in `session-index-eow.jsonl`, then three relabel commits and this file. The existing `session-index.jsonl` was not touched.

## 3. What each type of session costs

### 3.1 By cost_role (use this one)

| cost_role                                |  Sessions |    Total $ | Share | Mean $ | Median $ | 90th pct $ | Biggest $ | Subagent share |
| ---------------------------------------- | --------: | ---------: | ----: | -----: | -------: | ---------: | --------: | -------------: |
| ORCHESTRATE                              |       154 |     10,361 | 36.9% |  67.28 |    18.64 |     149.10 |     1,196 |            24% |
| BUILD                                    |       242 |      5,317 | 18.9% |  21.97 |     7.48 |      56.65 |       312 |             5% |
| RESEARCH                                 |       627 |      3,657 | 13.0% |   5.83 |     1.22 |      12.49 |       504 |            19% |
| RELAY                                    |        20 |      2,588 |  9.2% | 129.39 |    40.77 |     488.74 |     1,217 |             8% |
| PLAN_SKILL (plans, decks, specs, skills) |       265 |      2,176 |  7.8% |   8.21 |     3.27 |      22.17 |       102 |            12% |
| KNOWLEDGE (brain writing)                |        74 |      1,204 |  4.3% |  16.27 |     6.23 |      38.45 |       109 |             9% |
| OPS (machine and admin work)             |       201 |      1,144 |  4.1% |   5.69 |     1.02 |      11.61 |       144 |             7% |
| TEST_REVIEW                              |       183 |        897 |  3.2% |   4.90 |     1.80 |      11.94 |       104 |            14% |
| PIPELINE (automatic one-shot calls)      |     6,940 |        510 |  1.8% |   0.07 |     0.01 |       0.17 |        53 |             0% |
| DEBUG                                    |        16 |        125 |  0.4% |   7.80 |     2.15 |      40.99 |        47 |             0% |
| OTHER                                    |        66 |        102 |  0.4% |   1.55 |     0.19 |       5.30 |        14 |             4% |
| **Total**                                | **8,788** | **28,082** |       |        |          |            |           |                |

How the types were told apart (all INFERRED from event data, not from reading every session): PIPELINE by the first-prompt signature (Captain's Log enrichment, entity extraction, claim audits and so on: 3,135 enrichment calls alone) or a one-turn, no-tool session started by a script; ORCHESTRATE by orch/lead/swagger seat names, or a long-running session that sent 60+ `SendMessage` calls with few code edits; RELAY by coordinator/boss/chaperone names with real message traffic; the rest by edits, tools and brief names (see `w8_classify.py`).

### 3.2 By the schema's own type (C01)

| C01 session_type                                | Sessions | Total $ | Share | Mean $ | Median $ |
| ----------------------------------------------- | -------: | ------: | ----: | -----: | -------: |
| BUILD                                           |      253 |   7,774 | 27.7% |  30.73 |     8.26 |
| RESEARCH                                        |      494 |   4,674 | 16.6% |   9.46 |     2.07 |
| OPERATIONS (includes the 6,940 automatic calls) |    7,058 |   3,977 | 14.2% |   0.56 |     0.01 |
| SYSOPS                                          |       83 |   3,302 | 11.8% |  39.78 |     3.35 |
| KNOWLEDGE                                       |       84 |   2,412 |  8.6% |  28.71 |     7.17 |
| PLANNING                                        |      260 |   2,282 |  8.1% |   8.78 |     3.19 |
| MIXED                                           |       23 |   1,248 |  4.4% |  54.26 |     3.74 |
| SKILL                                           |       43 |   1,146 |  4.1% |  26.64 |    12.28 |
| REVIEW                                          |      173 |     828 |  2.9% |   4.78 |     1.55 |
| DEBUG                                           |       21 |     223 |  0.8% |  10.61 |     1.43 |
| ORIENTATION                                     |      225 |     130 |  0.5% |   0.58 |     0.55 |
| TEST                                            |       12 |      74 |  0.3% |   6.17 |     4.87 |
| META                                            |       56 |      12 |  0.0% |   0.22 |     0.01 |
| SETUP                                           |        3 |       2 |  0.0% |   0.60 |     0.46 |

The big SYSOPS and OPERATIONS dollars are mostly lead seats whose single label is weak (a seat that restarts apps, commits and messages looks like operations). That is why section 3.1 is the table to quote. The old index had 77 BUILD, 8 DEBUG and no relay or orchestrate type at all: the fleet it described (one person, interactive Claude Code, March 2026) is not the fleet that runs now.

### 3.3 By size (C02, the schema's own thresholds)

| Scale                                    | Sessions | Total $ | Mean $ |
| ---------------------------------------- | -------: | ------: | -----: |
| micro (under 10 events)                  |    6,837 |     404 |   0.06 |
| light                                    |      595 |     298 |   0.50 |
| moderate                                 |      678 |   1,672 |   2.47 |
| heavy                                    |      369 |   3,499 |   9.48 |
| marathon (500+ events or 3+ compactions) |      309 |  22,208 |  71.87 |

309 marathon sessions (3.5% of sessions) are 79% of the money. The top 10 sessions are 24%, top 50 are 46%, top 150 are 67%, top 500 are 89%.

## 4. Which types got cheaper or dearer since October

Cost by Bangkok month of the call (so a long session is split across the months it ran in). Rows add to the month total.

| cost_role                 | Jul (from 1st) |   Aug |   Sep | **Oct** | **Nov** | **Dec (14 days)** |
| ------------------------- | -------------: | ----: | ----: | ------: | ------: | ----------------: |
| ORCHESTRATE               |            623 | 1,074 |   599 |   2,024 |   3,442 |             2,599 |
| RELAY                     |             55 |   375 |    32 |      39 |   1,421 |               665 |
| BUILD                     |            134 | 1,393 | 2,304 |   1,232 |     246 |                 8 |
| RESEARCH                  |            121 |   780 |   721 |     759 |   1,038 |               239 |
| PLAN_SKILL                |            245 |   411 |   259 |     604 |     547 |               109 |
| KNOWLEDGE                 |            107 |   313 |   222 |     342 |      83 |               137 |
| TEST_REVIEW               |             16 |    21 |    98 |     411 |     324 |                28 |
| OPS                       |              0 |   220 |   210 |     385 |     170 |               159 |
| DEBUG                     |              5 |    47 |    41 |       3 |      19 |                10 |
| PIPELINE                  |              8 |    81 |    89 |     254 |      78 |                 1 |
| OTHER                     |              3 |    36 |    32 |      18 |      11 |                 2 |
| **Month total**           |          1,316 | 4,753 | 4,607 |   6,071 |   7,378 |             3,957 |
| ORCHESTRATE + RELAY share |            51% |   30% |   14% | **34%** | **66%** |           **82%** |
| BUILD share               |            10% |   29% |   50% | **20%** |  **3%** |            **0%** |

Median and mean cost of a session of each type, counting only sessions of $1 or more, by the month the session started (sessions in the cell / median $ / mean $):

| cost_role   | Sep              | Oct              | Nov             | Dec (to 14th)    |
| ----------- | ---------------- | ---------------- | --------------- | ---------------- |
| BUILD       | 50 / 19.0 / 40.1 | 93 / 5.3 / 12.0  | 28 / 2.9 / 7.1  | 2 / 3.8 / 3.8    |
| RESEARCH    | 52 / 6.4 / 13.4  | 86 / 3.5 / 8.8   | 101 / 2.5 / 9.9 | 28 / 2.9 / 6.1   |
| PLAN_SKILL  | 25 / 5.0 / 10.2  | 36 / 7.3 / 16.6  | 99 / 2.8 / 5.5  | 23 / 3.5 / 3.8   |
| TEST_REVIEW | 10 / 6.3 / 9.8   | 34 / 7.4 / 11.9  | 70 / 2.1 / 4.3  | 4 / 3.6 / 6.4    |
| OPS         | 16 / 3.5 / 15.5  | 30 / 4.2 / 11.4  | 28 / 3.1 / 6.4  | 7 / 4.9 / 16.6   |
| ORCHESTRATE | 4 / 130 / 286    | 21 / 17.9 / 76.5 | 31 / 19.0 / 132 | 44 / 19.7 / 36.9 |

**Reading it:**

- **Cheaper per session since October:** BUILD (median $19 in Sep, $5 in Oct, $3 in Nov), RESEARCH ($3.5 to $2.5 to $2.9), PLAN_SKILL ($7.3 in Oct to $2.8 in Nov), TEST_REVIEW ($7.4 in Oct to $2.1 in Nov).
- **Dearer:** orchestration and relay as a whole. ORCHESTRATE + RELAY cost about $67 a day in October, $162 in November and $233 a day in December. ORCHESTRATE's median session is flat at $18 to $20 (Oct to Dec), so the rise is **more of these sessions running at the same time**, not each one costing more. RELAY is new in volume in November (3 sessions, $1,421; two `exec-coord` sessions are $1,706 on their own).
- **Mean ORCHESTRATE fell from $132 (Nov) to $37 (Dec)** while the count of sessions rose from 31 to 44. INFERRED: the nightly fresh start and the 230k rule cut the long single seats, as wave 5 and the synthesis proposed. I did not test that here.
- **Do not read "BUILD fell to nothing" as "building got cheap".** Two things I can show and one I cannot: the M4 data here is M4 only, and the 3 Nov ruling moved code builds to the M2 (not measured here, wave 6 has the M2); lead seats now spend on workers through subagents ($2,503 of ORCHESTRATE is subagent spend, INFERRED to be mostly the builders and researchers); and the label depends on seeing `Edit` or `Write` calls, which a Bash-only build never shows. I cannot tell from this data how much real build work happens per dollar.
- The per-session fall for work types is partly chopping: briefs are now smaller and more of them (INFERRED from the October to November rise in session counts: RESEARCH 86 to 101, TEST_REVIEW 34 to 70, PLAN_SKILL 36 to 99). There is no unit of output in this data, so "cheaper per job" is only shown as "cheaper per session".

## 5. Where relay and orchestration overhead sits

Share of each type's own dollars, de-duplicated calls:

| cost_role   |    Reread | Write | Output | Peak context (mean) | Compactions per session | Cache rebuilds (50k+ written in one call) as % of $ | First call of the session, % of $ |
| ----------- | --------: | ----: | -----: | ------------------: | ----------------------: | --------------------------------------------------: | --------------------------------: |
| RELAY       | **55.8%** | 31.2% |  12.9% |            **468k** |                 **7.2** |                                               18.3% |                              0.4% |
| ORCHESTRATE |     46.6% | 39.4% |  14.0% |                304k |                     3.1 |                                               26.0% |                              0.6% |
| BUILD       |     43.3% | 39.9% |  16.7% |                331k |                     0.3 |                                               24.6% |                              1.7% |
| KNOWLEDGE   |     36.3% | 49.1% |  14.5% |                274k |                     1.0 |                                               33.5% |                              3.1% |
| RESEARCH    |     39.1% | 43.9% |  16.9% |                160k |                     0.1 |                                               24.0% |                              5.4% |
| PLAN_SKILL  |     39.3% | 44.1% |  16.6% |                229k |                     0.2 |                                               23.6% |                              4.1% |
| OPS         |     42.3% | 42.8% |  14.8% |                155k |                     0.3 |                                               24.2% |                              5.7% |
| TEST_REVIEW |     33.9% | 41.4% |  24.6% |                180k |                     0.2 |                                                8.4% |                              5.7% |

- **Relay overhead is long memory, not new typing.** A relay session spends 56% of its dollars re-reading a chat that peaks at 468k tokens, and only 13% on output. It compacts 7.2 times per session (ORCHESTRATE 3.1, work types 0.1 to 0.3). Compaction ceremony ("upkeep") prompts: ORCHESTRATE 603 and RELAY 224 of 1,197 across all types (69%).
- **Orchestration overhead is the same plus volume.** 47% reread, 39% write, 14% output. The sessions are long (mean peak 304k) and many run at once.
- **Cache rebuilds are fleet-wide, not a relay trait.** About a quarter of the dollars of every long-running type (24% to 34%) is a single call writing 50k+ tokens; ORCHESTRATE has 2,811 such calls costing $2,694. That matches wave 5's startup floor. The relay share (18%) is lower only because its context stays warm.
- **What the data cannot split:** how much of an orchestrator's $10.4k is "carrying" and how much is "work done through it" (the subagent $2.5k and the briefs it writes). INFERRED: most of the dollars are the carrying, because 86% of ORCHESTRATE and RELAY dollars are reread or write, not output; but a lead that writes a good brief also saves worker time, which this method cannot credit.
- **Model mix:** ORCHESTRATE is $8,415 Opus, $1,255 Sonnet, $690 Fable. RELAY is 98% Opus. BUILD carries $1,208 of Fable (23% of BUILD), TEST_REVIEW $305 (34%).

Top relay and orchestrator seats by cost (all sessions of that seat name):

| Seat                         | Sessions | Total $ | of which subagents | Role                                           |
| ---------------------------- | -------: | ------: | -----------------: | ---------------------------------------------- |
| flivideo-orch (FliDeveloper) |        7 |   2,084 |                163 | ORCHESTRATE                                    |
| exec-coord                   |        2 |   1,706 |                129 | RELAY                                          |
| ops-orch                     |        6 |   1,027 |                363 | ORCHESTRATE                                    |
| d01-work                     |        1 |     849 |                152 | ORCHESTRATE (hub: 777 prompts, 31 compactions) |
| appyrig-orch                 |        5 |     719 |                441 | ORCHESTRATE                                    |
| kbde-swag                    |        9 |     622 |                310 | ORCHESTRATE                                    |
| captains-log-orch            |        6 |     577 |                238 | ORCHESTRATE                                    |
| openrig-orch                 |        3 |     568 |                 63 | ORCHESTRATE                                    |
| bruce-boss                   |        4 |     379 |                  6 | RELAY                                          |
| hooks-orch                   |        2 |     345 |                173 | ORCHESTRATE                                    |

The two biggest single sessions are both from 15 Nov: `exec-coord` ($1,217, 32,159 events) and `flivideo-orch` ($1,196, 30,614 events).

## 6. Five findings

1. **Orchestration and relay are 46% of M4 spend and rising: 14% (Sep), 34% (Oct), 66% (Nov), 82% (Dec so far).** Work types fell from $2,000 a month to $523 in 14 days. The count of seats driving it is small: ten seat names are $8,900 of the $12,949. (Proven for the totals; "seat names" is the label rule.)
2. **A session type's median cost has fallen for every work type since October, while its spend moved to leads.** BUILD median $19 to $5 to $3, TEST_REVIEW $7.4 to $2.1, PLAN_SKILL $7.3 to $2.8. INFERRED: briefs got smaller and more numerous, and code builds moved to the M2; neither is measured here.
3. **Relay is expensive because it never forgets, not because it does much.** 56% reread, 13% output, 468k peak context, 7.2 compactions per session, and two `exec-coord` sessions are $1,706. An orchestrator is the same shape with 3.1 compactions and 304k.
4. **The quiet 79% of sessions are almost free; 3.5% of sessions are 79% of the money.** 6,940 automatic one-shot calls cost $510 in total (Captain's Log enrichment is 3,135 of them and $168; October's $254 is the only month above $100). 309 marathon sessions are $22,208.
5. **The labels are good enough for cost by type, not for debugging cost.** Only 16 sessions ($125) are DEBUG, because the work is briefed as "fix ..." to a seat that builds, so a single-label index cannot answer "what does debugging cost". The honest answer is "not separable here". A frustration overlay (P02) fires on 213 sessions worth $15,579, but those are mostly long sessions, so it is not a cost of frustration.

## 7. How far to trust the labels

The forward pass here is a script, not an agent reading each session. It is a set of rules over events, tools, edit paths and first prompts.

| Check                                                               | Result                                                      |
| ------------------------------------------------------------------- | ----------------------------------------------------------- |
| Random reads, sample A (first rules), 29 sessions                   | 18 right (62%)                                              |
| Random reads, sample B (after fixes), 40 sessions                   | 27 right (68%)                                              |
| Random reads, sample C (after more fixes), 32 sessions              | 23 right (72%)                                              |
| Top 60 sessions by cost (49% of all dollars), before my corrections | 49 right (82%); the 11 wrong ones were 19% of their dollars |

"Right" means the cost_role I judged from the first prompt, tools, edits and last answer matched. Reading 136 sessions found: lead seats named `*-lead` or `*-swag` and hub sessions are best told by name; OPS, RESEARCH and PLANNING are the most confused three; a worker that builds through Bash or subagents (no `Edit` calls) is labelled BUILD only when it commits and runs tests, so build is **undercounted**; client and knowledge work with HTML or Markdown edits drifts between BUILD, PLANNING and KNOWLEDGE. The 96 sessions in the final index whose label I changed carry `derived.verified_by_reading`.

**What the checks do not establish.** Sampling 101 random sessions gives about +/-9 points on "two in three". I did not read the 6,940 automatic calls beyond their first-prompt signature (the top ten first-prompt signatures cover 5,976 of them). The monthly table uses the same labels, so a drift in how a seat was named would look like a trend. I tuned rules after reading, so the 72% is not a clean hold-out.

## 8. Gaps

- **M4 only.** The M2 (wave 6) is not in this table, and the 3 Nov ruling puts code builds there. Fleet type shares will differ.
- **The local history starts on 1 Jul.** Older sessions are gone from `~/.claude/projects` (retention), so July is partial and survivorship-affected, as wave 2 noted.
- **One price table for all months** (the 13 Dec table). If model prices or the Fable rate changed since July, older months are misstated. This is the same assumption as waves 1 to 7.
- **Not produced:** the prose observations O01 to O05, the friction predicates P13 to P16, P08 (unauthorised edits; needs prompt-versus-edit ordering), the backward pass, and the C06b/C07 detail fields. `P23` (paperclip agent) and `P24` (personal data) are left false/unassessed. C03, C04 and C13 are heuristic and marked low confidence.
- **Subagent files** (2,848 under their parent) are added to the parent session, so an orchestrator's cost includes the workers it spawned; a session's own thread is `derived.cost_usd_main`.
- **De-duplicated total is $28,082** against wave 7's $28,386. The $304 difference (1.1%) is concentrated in Jul to Sep; I did not trace it (INFERRED: older subagent file layouts).
- **Single label per session.** A marathon seat does build, research and relay in one go; `cost_role` picks one. Multi-phase is only flagged (P03 on 462 sessions).
- **Unit of output.** No per-job or per-feature count exists here, so "cheaper" means cheaper per session, not per delivered thing. Sage's `cost_per_job.py` is the right tool for per-job; this index could feed it a `cost_role` column.

## 9. Files

All under `/Users/davidcruwys/dev/ad/apps/angeleye/analysis/eow-2026-12-14/`:

- `session-index-eow.jsonl`: 8,788 records, newest first, schema_version 3. Automatic calls and ghosts use the old index's compact stub shape; the rest are full records. Extra fields live in `derived` (`cost_role`, `cost_usd_main`, `cost_usd_subagents`, `cost_usd_total`, `cost_by_month`, `cost_by_week`, `verified_by_reading`).
- `wave8-scripts/`: `w8_extract.py`, `w8_dedupe.py`, `w8_classify.py`, `w8_analyse.py`, `w8_publish.py`, `w8_verified.json`. Re-run order: extract, dedupe, classify, analyse (about 3 minutes in all).
- The existing `analysis/session-index.jsonl` is unchanged.
