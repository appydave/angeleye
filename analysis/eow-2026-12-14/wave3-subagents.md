---
type: analysis
title: 'EOW wave 3: the subagent layer (Jul to 14 Dec 2026, M4)'
description: 'What subagent (sidechain) transcripts cost, by parent seat, day, model and agent type; whether the 12 Dec workers-on-Sonnet rule shows; how wave 1 and wave 2 totals change; top 3 fixes.'
tags: [analysis-campaign, wave3, subagents, cost-per-job, end-of-week]
created: 2026-12-14
function: content
---

# Wave 3: what the subagent layer costs

Written 14 Dec 2026 evening (Bangkok, UTC+7) by an ops-orch worker (Claude Sonnet 5.5), M4 only. Dollars are list-price equivalents using Sage's price table in `cost_per_job.py`, not invoices. Anything not read straight from a transcript is marked **INFERRED**. Session ids are the first 8 characters of the parent transcript name.

## Verdict first

- **The subagent layer is real money: $4,531 across Jul to 14 Dec, about 19% on top of the $23,957 that waves 1 and 2 counted.** Week 8-14 Dec: **$239 on top of wave 1's $1,811, so $2,049 (+13%).**
- **The 12 Dec "workers on Sonnet" rule is visible, and a day early.** Subagent Opus share was 80% on 8-10 Dec, 4% on 11 Dec, 0% on 13-14 Dec. Main-thread Sonnet is still 4% of cost, so this layer is the only place the rule shows.
- **Wave 2 said Fable was $0 after 17 Nov. In subagents it was not: about $113 (18 Nov to 7 Dec), $67 of it on 6 Dec in one seat.** The week 8-14 Dec has $0 Fable.
- **Forks are not the problem** (31 forks ever, $61, none this week). **General-purpose agents are**: 89% of the week's $, and 67% of all-time subagent $.
- **Biggest single cost pattern was in October, not now:** 4 general-purpose agents spawned by appyrig-orch (`05099979`) on 18 Oct cost $313 at 460-510k tokens of context each call.

## Where the files are and how I counted

Subagent transcripts sit at `~/.claude/projects/<project>/<parent-session-id>/subagents/agent-<id>.jsonl`, with `agent-<id>.meta.json` beside each (it carries `agentType`, `description`, and `modelNotNamed`). Some are nested under `subagents/workflows/wf_*/`. 3,110 files; 2,864 distinct agents; 77,863 distinct model calls after de-duplication. The main thread files contain **no** `isSidechain` lines (checked: 0 files), so there is no overlap with wave 1 or 2.

Rules, so Sage can repeat it (script copied to `wave3-scripts/scan-subagents.py`):

1. One call = one `message.id`; kept the copy with the most output tokens (a call is split over several lines). 95k duplicate lines dropped, including 3,695 ids that exist in two project folders.
2. Price = Sage's table, 5m and 1h cache-write rates as recorded (subagents write 5m cache; the main thread writes 1h).
3. Parent seat = `seats.json` rebuilt with Sage's `build_seats.py` into scratch (1,235 sessions); parent session id comes from the folder name. 294 dollars (6.5%) sit under "(unmapped)", mostly July-August sessions with no seat name.
4. Day = Bangkok.
5. Model = `message.model` on the call itself (so a Sonnet agent is Sonnet even if its parent is Opus).

## 1. What subagents cost

### By month, with model split

| Period        | Subagent $ | Opus | Sonnet | Fable | Subagent calls |
| ------------- | ---------- | ---- | ------ | ----- | -------------- |
| Jul (partial) | 400        | 152  | 248    | 0     | 8,785          |
| Aug           | 738        | 456  | 280    | 1     | 13,328         |
| Sep           | 325        | 182  | 43     | 100   | 4,932          |
| Oct           | 1,079      | 813  | 266    | 0     | 17,316         |
| Nov           | 1,453      | 950  | 391    | 112   | 23,355         |
| 1-7 Dec       | 297        | 122  | 80     | 95    | 4,772          |
| 8-14 Dec      | 239        | 106  | 132    | 0     | 5,375          |
| **Total**     | **4,531**  |      |        |       | 77,863         |

(Haiku is under $1 in every period.) July and early August are survivor-biased like wave 2: only parent sessions kept on disk have subagent files; do not read July as a month.

### Week 8-14 Dec, per day (the rule check)

| Day              | Subagent $ | Opus $    | Sonnet $  | Opus share | Calls Opus / Sonnet |
| ---------------- | ---------- | --------- | --------- | ---------- | ------------------- |
| Tue 8            | 60.0       | 48.2      | 11.8      | 80%        | 725 / 378           |
| Wed 9            | 40.5       | 32.7      | 7.8       | 81%        | 321 / 171           |
| Thu 10           | 16.1       | 12.6      | 3.6       | 78%        | 100 / 92            |
| Fri 11           | 23.4       | 0.9       | 22.5      | 4%         | 16 / 641            |
| Sat 12           | 26.8       | 11.6      | 15.2      | 43%        | 203 / 441           |
| Sun 13           | 54.8       | 0.0       | 54.8      | 0%         | 0 / 1,789           |
| Mon 14 (partial) | 16.9       | 0.0       | 16.9      | 0%         | 0 / 498             |
| **Week**         | **238.5**  | **106.0** | **132.4** | 44%        |                     |

**Is the rule visible? Yes.** Evidence, from each agent's `.meta.json`:

- 8-10 Dec: of the Opus subagent dollars, $82.6 (32 agents) were spawned with no model named (`modelNotNamed: true`, so they inherited the parent's Opus) and $10.8 (3 agents) named Opus.
- 11-14 Dec: 133 agents with a named model, all Sonnet, $109.3. Only 4 agents inherited Opus, $12.5 in total.
- The 12 Dec Opus $11.6 is almost all one agent: `a320294c`, "Run ChatGPT dossier set", parent captains-log-orch `43f92162`, 183 calls, $11.13, `modelNotNamed: true`, requested model claude-opus-5-5. The 4 inherited-Opus agents from 11 Dec on are the leak that is left.
- INFERRED: the change started 11 Dec, before the dated ruling, so either the rule was being practised from 11 Dec or a seat prompt changed. I did not trace which.
- What this does not show: whether main-thread seats (98% Opus per wave 2) changed. They did not; only the layer below them did.

### Per parent seat, week 8-14 Dec

| Parent seat       | Subagent $ | Opus | Sonnet | Biggest agent (parent id)                                            |
| ----------------- | ---------- | ---- | ------ | -------------------------------------------------------------------- |
| captains-log-orch | 52.8       | 32.7 | 20.1   | `a320294c` $11.1 12 Dec (`43f92162`); also `e8d79770` $21.1 total    |
| e01-lead@videos   | 52.4       | 52.4 | 0      | three design-deck agents 8-10 Dec, $12.6, $11.5, $10.7 (`1b359c55`)  |
| ops-orch          | 41.7       | 6.8  | 34.9   | `83ecd3b3` $24.9, `8f3ea35b`, `8cf2f510`                             |
| openrig-orch      | 24.4       | 4.3  | 20.0   | `405c742b` $23.6                                                     |
| fleet-lead@exec   | 14.4       | 0    | 14.4   | `3fd9a447`                                                           |
| fli-advisor@exec  | 14.0       | 0    | 14.0   | `87233701` (21 agents)                                               |
| hooks-orch        | 12.8       | 0    | 12.8   | `9282094f`                                                           |
| all others        | ~28        |      |        | skills-orch 5.0, bruce-boss@exec 4.2, research seat 3.3, and 10 more |

e01-lead@videos is the whole 8-10 Dec Opus story for one seat: $52 of the week's $106 Opus, three Opus design decks at about 200k context per call.

## 2. Which subagent types and jobs are expensive

All-time, by `agentType`:

| Type                                                    | Agents | $     | $ per agent | Median first-call context | Median calls |
| ------------------------------------------------------- | ------ | ----- | ----------- | ------------------------- | ------------ |
| general-purpose                                         | 1,446  | 3,057 | 2.11        | 57k                       | 23           |
| workflow-subagent                                       | 231    | 292   | 1.27        | 68k                       | 15           |
| sesh:lean-worker                                        | 534    | 249   | 0.47        | 5k                        | 8            |
| Explore                                                 | 190    | 80    | 0.42        | 23k                       | 7            |
| fork                                                    | 31     | 61    | 1.97        | 238k                      | 23           |
| abridge                                                 | 99     | 40    | 0.40        | 25k                       | 11           |
| named one-off builders (kyb274, kyb296, kyb298, kyb423) | 4      | 103   | 17-37       | 52-59k                    | 185-609      |

Week 8-14 Dec: general-purpose 165 agents $227.7 ($1.38 each), lean-worker 17 agents $8.0, web-fetch 17 agents $2.9. Nothing else ran.

Findings:

- **General-purpose carries a 55k-token fixed start** (median 53-57k, every period). Lean-worker starts at 5k. That matches the "36k vs 4k" in the delegation rule plus the prompt itself.
- **Lean-worker use collapsed.** November: 470 lean agents vs 590 general-purpose. This week: 17 vs 165. INFERRED: seats now brief workers that need skills or MCP (so they cannot use lean), but I did not read the 165 prompts to see how many needed it.
- **Forks re-read the parent, but cheaply.** Fork median first-call context is 238k, yet for 26 of 31 forks the first call wrote under 10k new cache, so they share the parent's warm cache and pay only read rates. $61 over five months; last fork on 11 Nov (exec-coord `ed3d11b6`, $4.4, 48 calls). Not a lever.
- **The expensive jobs are long marathons at huge context:**

| Date   | Parent seat (id)             | Job                              | $     | Calls | Avg context |
| ------ | ---------------------------- | -------------------------------- | ----- | ----- | ----------- |
| 18 Oct | appyrig-orch (`05099979`)    | W1: Graph (Rig Map v2), Opus     | 120.0 | 789   | 463k        |
| 14 Nov | storypilot-rsch (`c68d3e23`) | QA pass on brief 05, Opus        | 92.8  | 430   | 533k        |
| 18 Oct | appyrig-orch (`05099979`)    | v2 backend, Sonnet               | 78.8  | 744   | 488k        |
| 18 Oct | appyrig-orch (`05099979`)    | W3: Needs You + Missions, Sonnet | 64.9  | 795   | 492k        |
| 18 Oct | appyrig-orch (`05099979`)    | W2: Wall, Handoff Flow, Sonnet   | 49.7  | 554   | 513k        |
| 14 Nov | storypilot-rsch (`c68d3e23`) | Storyboards brief 05 build, Opus | 39.5  | 266   | 406k        |
| 2 Aug  | kbde-swag (`7826f8d4`)       | Build KYB-274, Sonnet            | 37.5  | 609   | 492k        |

This week's top three: $12.6, $11.5, $11.1 (above). The week's largest agent is $12.6, so the marathon pattern has shrunk like wave 2's one-prompt marathons did.

- **Context share of subagent cost:** calls at 300k+ tokens were 31% of subagent $ in Oct, 15% in Nov, 0% in 1-7 Dec, 4% in 8-14 Dec. Calls at 150k+ are still 40% of the week ($95 of $239): the agents run at 150-250k, not 500k.
- **Who spent most by month (subagent $):** Aug kbde-swag $203; Sep flivideo-orch $73; Oct appyrig-orch $417, flivideo-orch $207; Nov storypilot-rsch $355, ops-orch $309, hooks-orch $145; Dec to date captains-log-orch $202.

## 3. How totals change with this layer added

| Period                         | Wave 1/2 total | + subagents | New total | Subagent share of new total |
| ------------------------------ | -------------- | ----------- | --------- | --------------------------- |
| Jul (partial)                  | 964            | 400         | 1,364     | 29%                         |
| Aug                            | 4,313          | 738         | 5,051     | 15%                         |
| Sep                            | 4,281          | 325         | 4,606     | 7%                          |
| Oct                            | 5,014          | 1,079       | 6,093     | 18%                         |
| Nov                            | 5,943          | 1,453       | 7,396     | 20%                         |
| 1-7 Dec                        | 1,631          | 297         | 1,928     | 15%                         |
| **8-14 Dec** (wave 1's $1,811) | 1,811          | 239         | **2,049** | 12%                         |
| Total                          | 23,957         | 4,531       | 28,488    | 16%                         |

Week by day (wave 1 + this layer): 8 Dec 404 + 60 = 464; 9 Dec 241 + 41 = 281; 10 Dec 186 + 16 = 202; 11 Dec 305 + 23 = 328; 12 Dec 128 + 27 = 155; 13 Dec 320 + 55 = 375; 14 Dec 226 + 17 = 243 (partial).

Changes to wave 2's headlines:

- Per day, Nov goes from $198 to about $247, and 8-14 Dec to about $293.
- Sonnet share of the week: wave 2 said 4% of main-thread cost; adding this layer it is about 10% of $2,049 (INFERRED: $70 main by 4% of $1,767, plus $132 here).
- "Fable $0 from 18 Nov" holds for main threads only. Subagent Fable: 18 Nov to 7 Dec about $113 (25 Nov hooks-orch `76a54a14` $14; 3 Dec captains-log-orch `3edf35db` $7; 4 Dec finance-orch `d1afe6af` $8; **6 Dec captains-log-orch `3edf35db` $67 across about ten "Fable: ..." and audit agents**; 7 Dec $10). All carry "Fable" in the job description, so David or the seat asked for it. That is the gate working as "sparingly", but 6 Dec was not small.
- Cost per finished job in wave 2 should not be re-computed with this layer: subagent calls belong to a parent job, and I did not attach them to jobs.

## 4. Top 3 fixes by $ per week (all INFERRED sizing)

| #   | Fix                                                                                                                                                                                                         | Basis                                                                                                                                                                        | $/week                                                                             |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 1   | **Make "model named, Sonnet" the only spawn path** for workers. The leak: 4 agents inherited Opus after 11 Dec ($12.5), and 32 did on 8-10 Dec ($82.6). Opus to Sonnet is exactly half price on this table. | 8-12 Dec Opus subagent $106 would have cost $53 as Sonnet. Already holding 13-14 Dec; this is the saving at risk of relapse, not new money                                   | **about $53 (kept only if it holds)**; a relapse week of 1-7 Dec style costs $150+ |
| 2   | **Send self-contained jobs to `sesh:lean-worker`** instead of general-purpose. The 55k start is paid on the first call (write rate) and on every later call (read rate).                                    | General-purpose floor above a 5.5k lean start, 165 agents: $50 in the week, $50 in 1-7 Dec, $230 in Nov. Only jobs that need no skills or MCP can move; I assumed about half | **about $25 (ceiling $50)**                                                        |
| 3   | **Gate Fable in subagents the way the 17 Nov ruling gates it in main seats**: a named approver, a one-line cost estimate.                                                                                   | Subagent Fable 18 Nov to 7 Dec = $113 over three weeks; $0 this week                                                                                                         | **about $38 averaged (spiky: $0 to $95)**                                          |

Fourth, smaller: cap marathon agents (11 agents of 80+ calls were $74.5 of the week, 31%). Splitting at 100 calls or 200k context could save perhaps a third, about $25. Not ranked because I did not check whether a split loses work.

## What I did not check

- **M2 subagents** (all builder work there) and claude.ai cloud sessions. This is M4 files only.
- **Advisor calls.** Some subagent lines carry `advisorModel: claude-opus-5-5`; the usage records only list `message` iterations, so any advisor tokens billed are not in my totals. Absence here and "none exist" would look identical.
- **The 165 week prompts**: I did not classify which general-purpose jobs could have used lean-worker; fix 2 is sized by assumption.
- **Why 11 Dec flipped** (rule in practice vs seat prompt change vs one seat's habit).
- **Whether Opus 8-10 Dec was a chosen quality call.** e01-lead@videos design decks may have wanted Opus; I only counted it.
- **Job attachment.** Subagent $ is not assigned to parent jobs, finished-job counts, or repeat asks.
- **14 Dec is partial** (to about 20:45); wave 1 stopped at about 20:15, so the combined week mixes slightly different end times.
- **Price mapping:** old model ids before October use today's families (as in wave 2). Aug-Sep subagent dollars are lean-on-shares figures.
- **Unmapped parents** are $294; their seat names are unknown (mostly Jul-Aug).
- **Cache expiry (5m) rebuilds** inside subagent runs are not analysed separately; cache-write cost is inside the totals.
- I read raw lines for one agent (`a320294c`: prompt, model, requested model, meta) and checked duplicates; I did not hand-verify per-seat totals against raw lines. No cross-check against Sage's `cost_per_job.py`, which skips subagent files for the per-job view.
