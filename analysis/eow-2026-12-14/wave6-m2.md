---
type: analysis
title: 'EOW wave 6: the M2 Mac (8-14 Dec, and Oct to Dec) and the fleet total'
description: 'What the headless M2 build machine cost this week and by month, by session and model; cost per finished job, compactions, startup tax, repeat asks; and the M4 + M2 fleet total with how it changes waves 1-3.'
tags: [analysis-campaign, wave6, m2, fleet, cost-per-job, end-of-week]
created: 2026-12-14
function: content
---

# Wave 6: the M2 Mac, and the fleet total

Written 14 Dec 2026 ~21:00 Bangkok by an ops-orch worker (Claude Opus 5.5 brief, run on the M4). All times Bangkok (UTC+7). Dollars are list-price equivalents (Sage's table in `cost_per_job.py`), not invoices. Session ids are the first 8 characters of the transcript name. Anything not read straight from a transcript is marked **INFERRED**.

## Verdict first

- **M2 spent $698.82 on 8-14 Dec** (main threads $695.93, subagents $2.89; 12,659 calls; 701 sessions). 14 Dec is partial (to about 20:50). Same week on the M4 was $2,049 (wave 1 $1,811 plus wave 3 subagents $239). **Fleet week: about $2,748; the M2 is 25% of it.**
- **Fleet since 5 Oct: about $36,350** (M4 $28,488 from waves 2-3, M2 $7,858). In November the M2 was 34% of the fleet and in 1-7 Dec it was **55%** ($2,372 of $4,300), so the earlier waves described less than half of the last two weeks' spend before this one.
- **The M2 is a different animal from the M4.** It is 700 short-lived named worker sessions (builders, gates, audits, spikes), not a handful of long orchestrators. 385 of the week's 701 sessions made three calls or fewer and cost $25 together; **37 sessions (5%) cost $5 or more and made 49% of the money.** Median session: $0.06.
- **Three of wave 1-3's conclusions change** (details in the last section): Fable is not "$0 after 17 Nov" fleet-wide (M2 spent $722 of it on 1-7 Dec); repeat asks to David are an orchestrator problem, not a fleet problem (M2: 0); and the "workers on Sonnet" rule is clearly visible on the M2 (Opus 90% of 8 Dec, Sonnet 100% on 12-14 Dec).

## Method and what I did on the M2

SSH over Tailscale (`mac-mini-m2`, 100.126.70.25, BatchMode, no prompts). The M2 was loaded (load average 28-43 at the start, 8 when I finished), so every script ran under `nice -n 19`, one at a time. Nothing was started on the M2 except Python; nothing outside `/tmp/eow-wave6/` was written; that folder was deleted at the end. Only aggregates came back (a 2 MB per-day/per-session/per-model table, per-day Sage reports, job CSVs).

1. `m2scan.py` (new, small; built on wave 1's `price.py`): one pass over 9,610 main transcripts and 430 subagent files. A call = one `message.id`, **deduplicated across every file and folder** (125,897 duplicate lines dropped; the M4 waves did not dedup across resumed files, so M4 figures may be slightly high, wave 2 measured about $316 of November). Counted by Bangkok day, session, main versus subagent, model family, context bucket, cache rebuilds (a call writing 50k+ tokens), and `compact_boundary` / summary / "Fresh start:" events.
2. Sage's `full_story.py` and `cost_per_job.py` for each day 8-14 Dec, over symlinks to the files changed since 7 Dec (856 files), for finished jobs, startup tax, restarts and forgetting. Its week total ($696.17) agrees with my scan ($695.93 main threads), so the two methods cross-check within $0.25.
3. Seat name = the `agent-name`/`custom-title` line in each transcript (1,747 sessions named). On the M2 these are **task names, not OpenRig seats** ("spikes-builder", "launch-step2"); 29 dollars (4%) of the week sit under "?" (no name).

## 1. M2 spend

### The week by day and by model

| Day              | $          | Opus    | Sonnet  | Fable  | Note                                        |
| ---------------- | ---------- | ------- | ------- | ------ | ------------------------------------------- |
| Tue 8            | 413        | 90%     | 9%      | 1%     | 613 finished jobs; the heavy day            |
| Wed 9            | 72         | 18%     | 82%     |        |                                             |
| Thu 10           | 69         | 31%     | 53%     | 16%    | Fable = `gate-launch-step2` 7692e499, $10.8 |
| Fri 11           | 76         | 31%     | 69%     |        |                                             |
| Sat 12           | 11         |         | 100%    |        |                                             |
| Sun 13           | 42         |         | 100%    |        |                                             |
| Mon 14 (partial) | 17         |         | 100%    |        |                                             |
| **Week**         | **698.82** | **428** | **256** | **15** | Haiku $0.2                                  |

### The week by session (top, main thread; Opus unless stated)

| Session  | Seat (task name)            | $                | Days      |
| -------- | --------------------------- | ---------------- | --------- |
| 09e1a46c | spikes-builder (appydirect) | 42.9 (499 calls) | 8, 10 Dec |
| e08e4d00 | spikes-lead                 | 20.0             | 8 Dec     |
| 1fc36a4c | lab-analyst (reverse-lab)   | 16.5             | 8, 10 Dec |
| e1f610ab | tell-hub-door               | 14.6             | 8 Dec     |
| 0532e0bd | v057                        | 11.0             | 8 Dec     |
| 7692e499 | gate-launch-step2 (Fable)   | 10.8             | 10 Dec    |
| 98b9f845 | ai-drivable (Sonnet)        | 10.7             | 9 Dec     |
| 6e87f7b8 | flicut-tell                 | 10.6             | 8 Dec     |
| e1f69154 | vb-friend-pack              | 10.0             | 8 Dec     |

The top 10 sessions are only 23% of the week: the money is spread wide. The biggest single job is $14.65 (tell-hub-door, 8 Dec 15:28, 166 calls); the biggest 8-14 Dec jobs are all builder or gate runs of 70-260 calls.
**Subagents are almost nothing on the M2 this week ($2.89)**: parallelism there is separate sessions, not Task agents. Only `general-purpose` (Sonnet, $2.1) and `web-fetch` agents appear.

### By month (all sessions, main plus subagent, Bangkok days)

| Period                              | M2 $  | Opus / Sonnet / Fable | Subagent $            | Cost at 300k+ context | Rebuild share |
| ----------------------------------- | ----- | --------------------- | --------------------- | --------------------- | ------------- |
| Oct (8-21 real; earlier days empty) | 935   | 69 / 10 / 21%         | 21                    | 49%                   | 11%           |
| Nov                                 | 3,853 | 63 / 34 / 3%          | 293                   | 23%                   | 7%            |
| 1-7 Dec                             | 2,372 | (Fable 30%: $722)     | ~270 incl. 6 Dec $124 | 10%                   | 9%            |
| 8-14 Dec                            | 699   | 61 / 37 / 2%          | 3                     | 10%                   | 10%           |

Biggest M2 days: **7 Dec $895** (273 sessions, 14 of them $10+, Fable $306), 6 Dec $407, 8 Dec $413, 9 Nov $409. M2 months by named task, for context: Oct `review-r1` $196 and `dev-build` $194; Nov `dev-build` $110, `dev-qa` $75; 1-7 Dec `pass2-build` $131, of which one session, d3ee2c33 on 5 Dec, is $115.
The 6-7 Dec Fable spend sat in audit and review sessions: `launch-b883` efc634ed $41 (Opus), `merge-review` 79fcb086 $38, `audit-flicut` ef8a68b5 $36, `audit-flistudio` ef3037d4 $28, `eow-audit-sp` f5b36e78 $22, `appyrig-audit` 1a143448 $20 (mostly via subagents, which is why wave 3's M4-only Fable figure missed it). INFERRED: those sessions were started on Fable on purpose as audit/gate seats; I did not read the launch lines.

## 2. Cost per finished job, restarts, startup tax, repeat asks (8-14 Dec)

| Measure                                              | M2                                                                                                                                      | M4 (wave 1)                   |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| Finished jobs (Sage's scorer)                        | 970                                                                                                                                     | wave 1 table in its section 3 |
| Cost per finished job (all)                          | **$0.72** ($696 / 970); median job **$0.05**                                                                                            | $0.46 (wave 2 table)          |
| Human-asked jobs                                     | 879 of 1,007 jobs, mean $0.64, median $0.04; rig-sent 94 jobs, $91.5                                                                    |                               |
| Failed jobs                                          | 9 ($19.6)                                                                                                                               |                               |
| Startup tax (re-reading the fixed context each turn) | **$219 = 31%** of the week                                                                                                              | $338 = 19%                    |
| Restarts and ceremony                                | 32 restarts counted, **$11.02 (1.6%)**, all on 10 Dec (ten sessions resumed after about two days idle, INFERRED: spikes-_, lab-_ seats) | $330 = 18%                    |
| Compaction summaries                                 | 29 auto + 5 manual compactions, average 324k tokens at the point of compaction                                                          | 317, avg about 180-200k       |
| Forgetting (redone jobs)                             | $0.10 (32 jobs, all 8 Dec, the unnamed sessions)                                                                                        | $4                            |
| Repeat asks to David                                 | **0** (and 0 on every day)                                                                                                              | 245-359                       |
| Cache rebuilds (50k+ token writes)                   | 123 calls, $66.5 (9.5%)                                                                                                                 | $362 (20%)                    |
| Cost at 300k+ context                                | $66.8 (10%); nothing at 600k+                                                                                                           | 8%                            |
| Tool errors                                          | 422 on $696 = 0.6 per $                                                                                                                 | 0.41 per $                    |

Reading it:

- **Per-job cost is not comparable to the M4's.** On 8 Dec 613 jobs finished for $401 ($0.65 each); the dollars-per-job then rose day by day to $1.25, $1.56, $2.33 (9-11 Dec) because fewer, larger builder/gate jobs were left, then fell to $0.18-$0.58 on 12-14 Dec. A "job" on the M2 is usually one human prompt to a worker, so wave 2's warning about job definition applies fully.
- **Startup tax is the M2's biggest structural cost.** With 701 sessions in a week, each pays its own start-up reload; the first main call of a new session was a median 20.6k tokens this week (49k in Nov, 54k in 1-7 Dec; p90 64k). That is cheaper per start than the orchestrators' 70k, but 31% of the money is still re-reading. INFERRED: part of the improvement is a different mix (more Sonnet, more lean sessions), not a fix.
- **No restart ceremony and no 230k fresh-starts exist on the M2** (the OpenRig prepare/restore turns are an orchestrator habit). Where an M2 session does hit the limit it auto-compacts at about 320k (29 times, led by spikes-builder 5, spikes-lead 2). I saw no "Fresh start:" markers on the M2 in the week. Absence of the marker is not proof the 230k rule does not apply there; it only means no such line reached a transcript.
- Compactions by month: Oct 25 (avg 403k), Nov 132 (277k), 1-7 Dec 72 (337k), 8-14 Dec 34 (324k). November's heaviest: `gates-desk` 23, `review-judge` 19, `orch-lead` 12; 1-7 Dec `pass2-build` 12.

## 3. Fleet total (M4 + M2) and what it changes

M4 = main threads (waves 1-2) plus subagents (wave 3). M2 = this wave (deduped). Months are Bangkok days.

| Period        | M4 main | M4 subagents | M4 total | M2    | **Fleet**  | M2 share |
| ------------- | ------- | ------------ | -------- | ----- | ---------- | -------- |
| Jul (partial) | 964     | 400          | 1,364    | 0     | 1,364      | 0%       |
| Aug           | 4,313   | 738          | 5,051    | 0     | 5,051      | 0%       |
| Sep           | 4,281   | 325          | 4,606    | 0     | 4,606      | 0%       |
| Oct           | 5,014   | 1,079        | 6,093    | 935   | **7,028**  | 13%      |
| Nov           | 5,943   | 1,453        | 7,396    | 3,853 | **11,249** | 34%      |
| 1-7 Dec       | 1,631   | 297          | 1,928    | 2,372 | **4,300**  | 55%      |
| 8-14 Dec      | 1,811   | 239          | 2,049    | 699   | **2,748**  | 25%      |
| **Total**     | 23,957  | 4,531        | 28,488   | 7,858 | **36,346** | 22%      |

The M2 has nothing before 5 Oct (its first transcripts; the machine was provisioned on 3 Oct per `machines.json`, so this is not data loss: `cleanupPeriodDays` is 365). October's 935 is real only for 8-21 Oct. Oct 22-31 is $1 a day (one small Sonnet job; INFERRED a scheduled task), and the M2 was moved on 8 Nov (no data on 7 Nov).

### How the earlier waves' conclusions change

1. **"Spend per day rose every month, $139 in Aug to $252 in 8-14 Dec" (wave 2): with the M2, it is $163 (Aug), $154 (Sep), $227 (Oct), $375 (Nov, 11,249/30) and $614/day in 1-7 Dec, falling to $393/day 8-14 Dec.** The peak was 1-7 Dec, not the week just ended, and the cause is the M2's 6-7 Dec audit burst ($1,302 in two days). The week 8-14 Dec is about 36% below the week before (fleet $2,748 vs $4,300).
2. **Fable "stopped on 17 Nov" is true for the M4 main threads only.** Fleet Fable in 1-7 Dec is about $95 (M4 subagents, wave 3) plus about $25 (M4 main) plus **$722 (M2)**, so roughly $840, i.e. about 20% of that week's $4,300, not 1.5%. 8-14 Dec Fable is $15 (M2, one gate session, 10 Dec). The "gate cost: Fable sparingly" rule worked this week and failed on 6-7 Dec on the M2.
3. **"Workers on Sonnet" (burn fix 4, 12 Dec) is visible where workers live.** M2 Sonnet share: Opus 90% on 8 Dec, 18% on 9 Dec, 0% on 12-14 Dec. Fleet Sonnet share for 8-14 Dec is about 17% ($256 M2 + about $200 M4 main and subagents, of $2,748; INFERRED because I rounded the M4 part), against wave 2's "4-5%". Wave 2's finding 3 ("not visible") was a blind spot, as it guessed.
4. **Repeat asks and restart ceremony are orchestrator problems.** On the M2 both are about zero ($11 restarts, no repeat asks). The fixes ranked in wave 1 (quiet-ack, per-seat limits, closer templates) matter only on the M4 seats; for the M2 the live levers are startup tax (31%) and a handful of $5+ sessions that make half of the money.
5. **Cost per finished job and 300k+ context are consistent across both machines** in direction: 300k+ share 10% on the M2 for the week (8% on the M4), 600k+ zero on both; the context-diet conclusion holds fleet-wide.

## Gaps and things I would not trust

- **14 Dec is partial on both machines** (M4 waves stop 20:15 or 20:45, M2 about 20:50); fleet week numbers mix slightly different end times.
- **M4 figures were not de-duplicated like the M2 ones** (wave 2: about $316 of Nov, $28 of 1-7 Dec); so the fleet totals may be a few hundred dollars high on the M4 side. M4 subagent figures come from wave 3.
- **M2 sessions that were deleted or never kept would not show.** The `cleanupPeriodDays` of 365 makes this unlikely; absence cannot be told apart from "never ran".
- **Seat names on the M2 are task names**; 4% of the week's dollars are unnamed. Rolling up by "seat" there is rolling up by job.
- **Repeat asks = 0 comes from Sage's matcher** on the 8-14 Dec files. It needs a repeated question in two jobs of one session on one day; it would not see repeated questions to David in a phone deck or chat I cannot read.
- **Restart/compaction "loss" was not examined on the M2**: I counted events, I did not read raw lines around the 34 compactions for lost work, so wave 1's "two small losses" question is open for the M2.
- **M2 July-September do not exist** (machine not in service); only 8-21 Oct and later are a real picture.
- **Fable figures on 6-7 Dec**: why those sessions chose Fable (a launch line, an instruction, or a default) was not read.
- Job-level CSVs list some jobs on two days (jobs crossing midnight), so I used the per-day `full_story` totals for the headline job count.
- `m2scan.py` is in `wave6-scripts/` beside this file, not committed (the brief said this file only); it needs `price.py` from `wave1-scripts/`.
