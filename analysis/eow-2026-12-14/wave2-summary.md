---
type: analysis
title: 'Wave 2 summary: trend across Jul-Dec 2026'
description: 'Cross-month trend and the top 5 recurring costs from the backward pass over M4 transcripts, 27 Jul to 7 Dec 2026 (plus an indicative 8-14 Dec row).'
tags: [analysis-campaign, wave2, cost-per-job, end-of-week]
timestamp: 2026-12-14
created: 2026-12-14
function: content
---

# Wave 2 summary: how the cost story changed, Jul to early Dec 2026

Month files in this folder: [July](./wave2-2026-07.md) (partial, earliest data), [August](./wave2-2026-08.md), [September](./wave2-2026-09.md), [October](./wave2-2026-10.md), [November](./wave2-2026-11.md), [1-7 Dec](./wave2-2026-12-early.md). The method and every limit are in the 1-7 Dec file under "How the numbers were made". Dollars are list-price equivalents, not invoices; old model ids are priced at today's families (INFERRED: absolute dollars before October may be off, so lean on shares and counts).

I went back to the earliest transcript on the M4: nothing exists before 1 Jul, and only about $300 survives for 1-26 Jul. So the pass covers **every month that exists**. The 8-14 Dec column below is from my own scan, for context only: the other worker owns it and its file overrides mine (14 Dec is a partial day).

## The trend in one table

All sessions unless marked "real" (automated one-job runs left out). Bangkok days.

|                                               | Jul (partial) | Aug          | Sep          | Oct         | Nov           | 1-7 Dec       | 8-14 Dec (indicative) |
| --------------------------------------------- | ------------- | ------------ | ------------ | ----------- | ------------- | ------------- | --------------------- |
| Total at list price                           | $964          | $4,313       | $4,281       | $5,014      | $5,943        | $1,631        | $1,767                |
| Per day                                       | n/a           | $139         | $143         | $162        | $198          | $233          | $252                  |
| Cost per finished job (real)                  | $0.90         | $1.22        | **$2.29**    | $0.98       | $0.75         | **$0.47**     | $0.46                 |
| Opus / Fable / Sonnet share                   | 55 / 40 / 4%  | 86 / 11 / 3% | 71 / 27 / 3% | 89 / 7 / 4% | 85 / 4 / 12%  | 94 / 1.5 / 5% | 98 / 0 / 4%           |
| Cost of calls at 300k+ context                | 51%           | 57%          | **63%**      | 41%         | 39%           | 26%           | **8%**                |
| Cost of calls at 600k+ context                | 2%            | 12%          | 19%          | 8%          | 8%            | 0%            | 0%                    |
| Compaction summaries                          | 0             | 4            | 39           | 185         | 165           | 27            | 202                   |
| Average context at compaction                 | n/a           | 755k         | 644k         | 346k        | 297k          | 303k          | 180k                  |
| Cache-rebuild share of cost                   | 41%           | 34%          | 28%          | 18%         | 17%           | 27%           | 28%                   |
| Repeat asks to David (no typed reply between) | 0             | 3 (0)        | 1 (0)        | 18 (2)      | **224 (130)** | 83 (50)       | 153 (77)              |
| Tool errors per $ (real)                      | 0.16          | 0.15         | 0.23         | 0.50        | **0.57**      | 0.35          | 0.41                  |
| Restart ceremony turns (upkeep)               | 0             | 0            | 0            | 0           | 0             | 0             | **867 turns, $301**   |

## Five headline trend findings

1. **Cost per finished job fell about five-fold from its September peak ($2.29) to $0.46-0.47 in December, but about half of that is the job mix, not savings.** Rig relays (868 in Oct, 3,686 in Nov, 2,356 in 1-7 Dec) are short jobs that dilute the average. Spend per day actually rose every month ($139 in Aug to $233 in 1-7 Dec). INFERRED split: I could not separate the two effects exactly. Evidence: Sept real $4,193 / 1,812 finished jobs vs Oct $4,842 / 4,850 (month files: Sept, Oct).
2. **Running at huge context was the single biggest historical cost and it has been brought down.** Cost of calls made at 300k+ tokens went 63% (Sep) to 39% (Nov) to 26% (1-7 Dec) to about 8% (8-14 Dec); calls at 600k+ went from $813 in Sep to 0. Average context at compaction fell 755k to 180k. The two worst offenders in November, bruce-boss `dff27757` and flivideo-orch `45f23096`, ran at a median 316k and 340k with 90th percentile 580k and 727k and never wrote a compaction summary, $1,775 between them. The compaction-trigger, per-seat limit and auto-fresh-start fixes show up in the 8-14 Dec column (see fix table).
3. **The model mix moved toward Opus and away from Fable; Sonnet barely moved.** Fable was 40% of July and 27% of September ($1,135), 3.5% of November, $0 after 17 Nov: the 17 Nov ruling (`feedback-gate-cost-fable-sparingly.md`) is visible, Fable $53 on 17 Nov and $0 on 18 Nov. Sonnet was 12% of November (the Sonnet-heavy fan-out) but 4-5% in December, so the 12 Dec "workers on Sonnet" rule (burn fix 4) is not visible in these numbers (Sonnet $12, $1, $7, $15 a day on 11-14 Dec). INFERRED reason: worker calls live in subagent transcript files that this pass does not read; it says nothing about whether the rule is being followed.
4. **Repeat asks to David went from about zero to hundreds when OpenRig seats arrived.** Aug 3, Sep 1, Oct 18, **Nov 224**, 1-7 Dec 83, 8-14 Dec 153. 130 of November's had no typed reply from David between the repeats. The cause is a templated "Still open for you / Your move / Next action" closer that each wake re-sends (skills-orch `8fcc4167` logged 48 repeats in November; on 12 Nov it re-sent the North Star question back to back with 0 typed replies between). Before OpenRig the problem was different and smaller: David correcting a seat that forgot a rule given in another window (2 Sep: "I told you in another window not to do lines that are too long").
5. **Restarts changed shape and are now a cost line of their own.** Compaction summaries went 0 (Jul), 4, 39, 185 (Oct, after the 7 Oct "compact, don't retire" ruling INFERRED), 165, 27, then 202 in 8-14 Dec; OpenRig's managed-compaction ceremony (prepare, `/compact`, restore, audit) starts being priced from about 8 Dec: 867 upkeep turns costing $301, about 17% of that week. The cost of a compaction's first call is tiny ($0.41-$0.59 each). **I found no case of a deliverable lost or redone after a compaction in any month**: only re-orientation turns (re-reading STATE.md, queue, health checks). That is an absence of evidence from proxies, not proof of safety (see limits).

## The top 5 recurring costs that still show up

| #   | Cost                                                                                       | Size and evidence                                                                                                                                                                                                                  | Still present?                                                                                                                                 |
| --- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Cache rebuilds** (one call re-writing 50k+ tokens, usually after idle gaps or a restart) | $446 in 1-7 Dec (27%) and about $498 in 8-14 Dec (28%), up from 17-18% in Oct-Nov. In 1-7 Dec ops-orch `8be937af` spent 58 rebuilds / $79 of its $145 (54%); November: ops-orch 39%, openrig-orch `38535fc7` 47% of their own cost | Yes, worse in December. INFERRED cause: 1-hour cache expiry on seats woken a few times a day, plus every fresh start rewrites the base context |
| 2   | **Big-context orchestrators**                                                              | bruce-boss `dff27757` $881 and flivideo-orch `45f23096` $894 in Nov ($1,775 = 30% of the month); 1-7 Dec $273 and $333. Median context 260k in 1-7 Dec                                                                             | Yes but shrinking: 600k+ calls gone by December, 300k+ share 8% by 8-14 Dec. The 14 Dec limits (230k fresh start) are untested                 |
| 3   | **Repeat asks / unanswered "Still open" blocks**                                           | 224 in Nov, 83 in 1-7 Dec, 153 in 8-14 Dec; 50-130 per period with no typed reply between. Not priced (METHOD.md does not price them); each repeat is a full wake-up turn at 260k+ context                                         | Yes, growing. Seats: bruce-boss 31-76, flivideo-orch 33-43, ops-orch 11-38, skills-orch 5-48                                                   |
| 4   | **Managed-compaction ceremony and fresh starts**                                           | 867 upkeep turns, $301 in 8-14 Dec (first priced from about 8 Dec), 198 unique compaction summaries that week. Startup context 70k per fresh start for bruce-boss (fix-watch row)                                                  | New in December and large (about 17% of 8-14 Dec). Whether the 14 Dec limits cut it is the thing to watch 15-17 Dec                            |
| 5   | **Failed shell/tool calls**                                                                | Tool errors per dollar 0.15 (Aug) to 0.57 (Nov): 3,326 errors in Nov on $5,790 real; 0.35-0.41 in December. 175 in flivideo-orch `7c6a3726` alone in Oct. Cost not isolated (an error costs its turn plus a retry)                 | Yes, though lower than Nov. INFERRED that most are shell commands from rig seats; I did not split by tool                                      |

Not on the list on purpose: **one-prompt marathon jobs** ($98 for 652 calls on 24 Sep, flicut `7c7efd2f`; $43 for 366 calls on 28 Oct, overlay-pilot-dev `62b99237`; $44 for 258 calls on 17 Nov, storypilot-rsch `c68d3e23`) were the biggest per-job cost in Aug-Nov but the largest job in 1-7 Dec is $8.71, so the pattern has faded. Watch it if worker seats return.

## Which earlier fixes show in the data

| Fix (date)                                                                           | Visible?     | Evidence                                                                                                       |
| ------------------------------------------------------------------------------------ | ------------ | -------------------------------------------------------------------------------------------------------------- |
| "Compact, don't retire sessions" (7 Oct, `feedback-compact-dont-retire-sessions.md`) | INFERRED yes | summaries 39 (Sep) to 185 (Oct); average context at compaction 644k to 346k                                    |
| Fable gating stopped (17 Nov)                                                        | Yes          | Fable $53 on 17 Nov, $0 from 18 Nov; month $211 vs $329 in Oct                                                 |
| Compaction trigger back to about 150k (38%) for leads                                | Partly       | average context at compaction 303k (1-7 Dec) to 180k (8-14 Dec); 300k+ cost share 26% to 8%                    |
| Prefix trim (burn fix 3, 8 Dec)                                                      | Cannot tell  | fresh-start size is not recorded here; the fix-watch row for 14 Dec context diet says bruce 70.6k first turn   |
| Quiet-ack hook (no-reply relays)                                                     | Cannot tell  | held messages appear (491 in 8-14 Dec, none before), but their cost avoided is not measurable from transcripts |
| Workers on Sonnet (burn fix 4, 12 Dec)                                               | Not visible  | Sonnet $12, $1, $7, $15 a day 11-14 Dec; worker calls are outside this pass                                    |
| Per-seat limits / auto fresh start at 230k (13-14 Dec)                               | Too early    | 14 Dec is a partial day; fix-watch checks 15-17 Dec                                                            |

## Limits and things I would not trust

- **Costs are list-price equivalents**; Aug-Sep model ids are mapped to current families.
- **Not covered**: M2 seats (all builder work there), subagent transcript files (worker costs), claude.ai cloud sessions.
- **The "redone jobs" flag is unreliable**: October's 143 redone jobs ($87) are mostly templated repeats (idle "PUMP" reminders, Slack-style channel wrappers, chaperone "tick" prompts), not real redo. I do not use it as a headline.
- **"Work lost after compaction" is only measured by proxies** (first-call cost, re-reads of the same file in the next 12 calls, David messages like "I told you" in the next five). No loss was seen; a quiet loss would not show up in these proxies.
- **The repeat-ask matcher** counts a question repeated in two jobs of one session on one day (80% word overlap). It does not know whether David answered through a rig message or phone deck. "No typed message between" over-counts for that reason.
- **Survivorship**: July and the first half of August hold only sessions still alive late; do not read July as a month.
- **Cost per finished job is flattered or punished by job definition**: relays shrink it, marathon single-prompt jobs inflate it.
- Verification: aggregates come from one scan script over 8,786 session ids; I spot-checked individual counts (compaction summaries, two sessions' context quantiles, duplicate session ids across folders) against raw transcript lines. One cross-check done: Sage's `cost_per_job.py` run for 23 Nov gives $303.3; my deduped scan gives $303 for the same day (the undeduped figure is $315). Sage can repeat this for one day per other month.
