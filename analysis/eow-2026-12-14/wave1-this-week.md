---
type: analysis
title: 'EOW wave 1: this week on the M4 (8-14 Dec 2026)'
description: 'Compactions, the new 230k fresh starts, cost per finished job by seat, and repeat asks to David, measured from M4 transcripts. Ends with the top 5 fixes ranked by $ per week.'
tags: [analysis-campaign, eow-burn, compaction, cost-per-job]
created: 2026-12-14
function: content
---

# EOW wave 1: this week on the M4, 8-14 Dec 2026

Written 14 Dec ~20:45 Bangkok by an ops-orch worker (Claude Sonnet 5.5). Sage audits in the morning.
Anything I did not measure directly is marked **INFERRED**. All times are Bangkok (UTC+7) unless marked Z. Session ids are the first 8 characters of the transcript file name in `~/.claude/projects/*/`.

## Headline (verdict first)

- **Week spend on this Mac: $1,810.87** (list prices, Sage's price table; 14 Dec is partial, to ~20:15). Of that, **$330 (18%) is restart cost** (251 restarts by the scorer; 317 compactions by my count) and **$338 (19%) is "startup tax"** (re-reading the fixed context every turn). Redone work is only **$4**.
- **Compactions worked as recovery, but cost ~$1 each and shrank context by only about 30%.** The seat is back near 114k tokens 15 minutes after a restore, so the next one comes soon.
- **The 230k fresh start works.** 4 fired so far (all 14 Dec evening). Each restart cost about $0.5 and landed at 55-83k tokens. Two small losses were reported by the seats themselves.
- **Most of the money is in long jobs and cold-cache wakes, not in "forgetting".** 427 wake-ups after an idle hour rebuilt the cache for $362.
- **Repeat asks are mostly a habit of re-posting the standing question on every wake**, not the seat forgetting. 245 by the scorer, 359 by my wider count; bruce-boss owns about two thirds.

## Method (the old AngelEye wave method, adapted)

The old method (`discovery-dNN` to find what to look at, `fp-batch` first pass per session, `bp-batch` backward pass to test predicates, `findings-wNN` to write up, `session-index.jsonl` as the register) is a per-session read. I followed its spirit: a first pass over every transcript for events, then a backward pass that goes back to named sessions and reads the raw lines around each event. I did not append to `session-index.jsonl` (out of scope for this folder).

What I actually did:

1. Listed main-thread transcripts on this Mac with file mtime on or after 8 Dec (134 files; sidechain `agent-*` files skipped).
2. Ran Sage's `cost_per_job.py` and Layer-2 `full_story.py` (in `/Users/davidcruwys/dev/appyrigs/rigs/cost-per-job/bin/`) for each day 8-14 Dec into a scratch folder, so I did not touch the nightly outputs. Seat names come from `seats.json` (agent-name written in each transcript).
3. Wrote my own scanners (copied to `wave1-scripts/`, paths inside point at a scratch folder): events (`compact_boundary`, summary messages, `/clear`, `Fresh start:`), per-call pricing, rebuild detection, audit extraction, question matching.
4. Read raw transcript lines around about 20 events (every example below).

Counting rules, so Sage can reproduce: a compaction = one `compact_boundary` record, de-duplicated by timestamp and pre-token count across resumed files (318 raw, 317 unique). Prices are the table in `cost_per_job.py` (opus 4/20/0.2/5/8 per million tokens). Context size of a call = input + cache-read + cache-write tokens.

## Week at a glance

| Day (Bangkok)        | Fleet $      | Restarts (scorer) | Compactions (mine) | Auto ones | Ceremony $ (mine) |
| -------------------- | ------------ | ----------------- | ------------------ | --------- | ----------------- |
| Tue 8 Dec            | 404.36       | 48                | 44                 | 21        | 27.8              |
| Wed 9 Dec            | 240.91       | 36                | 44                 | 6         | 39.3              |
| Thu 10 Dec           | 185.95       | 27                | 38                 | 4         | 30.4              |
| Fri 11 Dec           | 304.56       | 43                | 53                 | 7         | 52.8              |
| Sat 12 Dec           | 128.34       | 19                | 20                 | 3         | 20.7              |
| Sun 13 Dec           | 320.30       | 44                | 81                 | 2         | 91.4              |
| Mon 14 Dec (partial) | 226.46       | 34                | 37                 | 0         | 24.9              |
| **Week**             | **1,810.87** | **251**           | **317**            | **43**    | **287.4**         |

Week buckets (scorer): work $1,138.93, startup tax net $337.61, restarts $330.21, forgetting (redone jobs) $4.13. Parts add to the total.

Cross-check, my own independent sum of every main-thread call: $1,770.09. The $41 gap is INFERRED to be window edges and a 14 Dec file that kept growing between runs; I did not chase it.

---

## 1. Compactions: how many, which seats, what each cost, did the restore work

### 1a. How many and which seats

**317 compactions this week: 274 manual (the OpenRig prepare, compact, restore, audit ceremony) and 43 automatic (Claude Code's own trigger, no ceremony).**

| Seat                                                                               | Compactions | Auto | Ceremony $ | Avg tokens at compaction |
| ---------------------------------------------------------------------------------- | ----------- | ---- | ---------- | ------------------------ |
| bruce-boss                                                                         | 62          | 11   | 40.2       | 206k                     |
| fli-developer                                                                      | 33          | 0    | 35.0       | 165k                     |
| flivideo-orch                                                                      | 26          | 3    | 32.1       | 195k                     |
| captains-log-orch                                                                  | 24          | 2    | 22.7       | 174k                     |
| ops-orch                                                                           | 23          | 2    | 19.9       | 170k                     |
| librarians-lexi                                                                    | 20          | 0    | 10.1       | 136k                     |
| skills-orch                                                                        | 15          | 2    | 20.1       | 193k                     |
| superrig-orch                                                                      | 15          | 1    | 21.8       | 189k                     |
| openrig-orch                                                                       | 15          | 0    | 15.0       | 170k                     |
| fli-advisor                                                                        | 15          | 2    | 13.8       | 188k                     |
| e01-lead                                                                           | 12          | 6    | 9.0        | 250k                     |
| librarians-kadie                                                                   | 11          | 0    | 18.2       | 143k                     |
| fleet-lead                                                                         | 8           | 0    | 9.1        | 165k                     |
| finance-orch                                                                       | 6           | 4    | 1.8        | 215k                     |
| others (ndi-studio, thumbs-\*, hooks, joy, community, linda, voz, appyrig, angela) | 32          | ~10  | ~14        | n/a                      |

(`bruce-boss` and `bruce-boss@exec` are merged; likewise `fli-developer`/`@exec`, `fli-advisor`/`@exec`.) Source: `compact_boundary` records, e.g. bruce-boss session 36be0a67 alone has 37 of them between 9 Dec 23:14 and 13 Dec 22:51.

### 1b. What each cost

- **Manual ceremony: median $0.98, mean $1.11 per compaction** (274 of them, about $287 in total). I summed every upkeep-kind job (Sage's classifier: prepare, `/compact`, boundary ack, restore, audit turns) for the same seat from 20 minutes before to 30 minutes after the boundary. Example: ops-orch 83ecd3b3 on 11 Dec 16:15 (09:07-09:24Z): four upkeep jobs ($0.25, $0.02, $0.34, $0.13), well under $1 in all.
- **Automatic compaction: ceremony about $0.07**, because nothing is prepared or audited. But it fires at about 315k tokens (median), so the seat has been paying for huge calls up to that point (see section 3).
- **Not priced and not in any transcript:** the summarising call that `/compact` itself makes. INFERRED at $0.1-0.3 warm cache, about $1.3 if the cache had gone cold at 315k. Sage may want to measure it from billing.
- **Where the dollars piled up:** Kadie's 11 compactions cost $18.19 in ceremony against $8.96 of actual work that week; ceremony was twice the work. Bruce's $40 is the largest in dollars.
- **The 13 Dec storm: 81 compactions, $91.** On 13 Dec bruce-boss session 36be0a67 compacted 17 times (10:22, 11:08, 12:10, 12:31, 13:56, 14:22, 14:46, 15:09, 15:31, 15:56, 16:19, 20:34, 20:56, 21:19, 21:48, 22:51 and more), gaps of 22-45 minutes, each from 156-198k down to a reported 31k. Likely cause, **INFERRED**: `seat-context-limits.json` says each seat's limit is its post-compaction floor plus 50k (bruce floor ~104k), earlier values were 110-155k, and the hook compacts any seat over its limit (commit a91f782a9, 13 Dec 21:46). A restored seat sits ~100k on arrival, so it hits the limit again within one busy stretch. Bruce's limit went to 250k at 18:07 on 14 Dec (commit c113e6079).

### 1c. Does the restore actually recover the work?

Short answer: **mostly yes for work, partly no for live state, and it does not shrink the seat much.**

**Context after a restore (measured, 272 manual compactions).** Median at compaction 162.6k. The summary is reported as ~16k, but the first real call afterwards is **80.5k** (system prompt, tools and CLAUDE.md come back), and **15 minutes later 114.4k** (restore reading). So a manual compaction buys about 48k tokens (30%) of headroom, against a trigger around 152-163k. Automatic ones: 315k down to 103k at the first call. Example, Kadie f79e8e28, 13 Dec 18:58 (11:58Z): 70k at the first call, 92k after the first reads, 110k by the time the audit note is written, ~110k when work resumes.

**What the seats say about themselves (self-reports, not independent).** I pulled the audit-turn answer after "Now audit your compaction restore" for **194** ceremonies. **22 (11%)** name something they could not reconnect, rebuild or check. Real quotes:

- fli-advisor 87233701, 11 Dec 12:52: "What I couldn't reconnect: any answers you've given in the walkthrough since 12:35; any new E02 FliChat turns."
- captains-log-orch 43f92162, 11 Dec 12:15: "I don't know whether Bruce has found a home for the NDI Studio job yet."
- captains-log-orch 43f92162, 13 Dec 06:49: "whether Bruce ever saw the held messages."
- e01-lead 1b359c55, 8 Dec 23:54, and community-orch 29959ee3, 10 Dec 03:12: topology and work traces "weren't delivered" and the restore-pending marker was missing.
- ops-orch 83ecd3b3, 13 Dec 16:28: "My full context is still here, so I didn't need to restore anything" (a compaction that did not remove the context).
  The gaps are overwhelmingly live information (what arrived or was answered during the compaction), not lost work.

**Independent checks (what the seat did next), all 317 compactions:**

- Re-read of a non-ceremony file (not a skill, STATE, charter, restore map, or recap) that it had already read in the previous 4 hours, within 45 minutes: **37 of 317 (12%)**, median 1 file, max 7. Examples: thumbs-check b7e1c28a 10 Dec 09:47 re-read 9 files (anchors, composites); fli-advisor 87233701 13 Dec 21:45 re-read `05-jobs.md`.
- Exact repeat of a long (80+ char) Bash command within 45 minutes: **8 of 317**. Seven were ceremony re-reads (awk on the restore skill) or re-armed watchers (fli-advisor 87233701 13 Dec 04:30 and 14:13 `chat-advisor.mjs watch`; fli-developer ea955116 13 Dec 03:59 `appynet.sh watch`). No real redo of finished work found.
- Redone jobs by the scorer, whole week: **8 jobs, $4.13**.
- Repeat asks that arrived in a restore or audit turn: **71 of 359 (20%)**. Example: ops-orch 83ecd3b3 on 13 Dec at 02:01 (restore turn) and 02:02 (audit turn) both ask "Should I retire the 18 older copies of the 'compact now' command held for openrig-orch…". The pending question comes back every time the seat speaks.

**What this does and does not establish.** It shows seats are not visibly redoing finished work after a restore. It does not show nothing was lost: the self-reports are the seat's own view, my redo checks only catch identical commands and identical file paths, and a silent loss (a fact the seat no longer knows exists) would look identical to success. Absence of evidence here is not proof.

---

## 2. The new 230k automatic fresh starts (rule 5a, from 14 Dec)

Rule 5a and the hook landed on 14 Dec: OpenRig's compaction trigger moved from 38% to 62% at 18:07, bruce-boss's limit to 250k at 18:07, the fresh-start runner at 18:15, "One leader standard" at 18:27, and the other 7 leaders switched on at 18:57 (commits c113e6079, 28ac626ef, 336bec3ef, fd2825333 in the brains repo).

**Before 14 Dec the only fresh starts were the nightly 03:00 clears (rule 5), 28 events 8-14 Dec, not the 230k kind.** Since the 230k rule, I found **four** fresh starts that say "(was 230k)" or equivalent, plus one clear that does not follow the pattern:

| When (14 Dec) | Seat, session          | Size before | First call after                         | Cost of the restart (first calls) | What the seat said                                                                                                                                                          |
| ------------- | ---------------------- | ----------- | ---------------------------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 18:56         | bruce-boss ab9a089a    | 232.5k      | 70.6k, then 83k once oriented            | $0.57 over 6 calls                | "Fresh start done (was 232k); nothing lost." Next 5 minutes it answered David's question about /clear using its own just-made fresh start.                                  |
| 19:00         | fli-developer f356efa7 | 230k        | 72.5k, 83.6k after reading STATE/LEARNED | $0.49 over 2 calls                | "Fresh start done (was 230k); nothing lost." **Also: "Couldn't find in my files: who restarted FliChat at 18:19 Thai. Also, nobody has confirmed the five checks."**        |
| 19:53         | fli-developer 7660a8eb | 236k        | 72.5k, 85.5k after STATE                 | $0.54 over 5 calls                | "Fresh start done (was 236k); nothing lost."                                                                                                                                |
| 20:33         | fli-advisor 41f53d30   | 230k        | 55.2k, 73.6k                             | $0.46 over 5 calls                | "Fresh start done (was 230k); nothing lost… One gap: my restore note is from 12 Dec and is out of date, so I'll refresh it."                                                |
| 19:11         | fli-advisor be1dddce   | n/a         | 59.5k                                    | n/a                               | A bare `/clear` straight into David's message about the Pocket Rocket log, no "Fresh start:" prime. INFERRED manual. It read STATE.md and RESTORE.md itself and carried on. |

What was kept: every seat resumed from STATE.md (and RESTORE.md for fli-advisor) and carried straight on. Concrete proof: fli-developer's 19:00 fresh start received a new AngelEye job at 19:08 and produced a worker brief the same minute; its 19:53 restart then finished the story-drops deck by about 20:03 with no re-asking.

What was lost, reported by the seats: who restarted FliChat at 18:19 (fli-developer, 19:00, INFERRED to have been only in the cleared conversation), and a stale restore note (fli-advisor, 20:33, a gap that predates the clear). Neither is work.

Comparison with compaction (measured): fresh start first call 55-73k, oriented 74-86k, vs a manual compaction's first call 80.5k and 114k at +15 minutes. The fresh start is $0.46-0.57 against about $1 for the ceremony.

**A warning sign.** fli-developer went from 72k at 19:00 to 236k by 19:53, about 3k tokens per minute. At that burn rate the 230k rule fires about hourly for this seat. A repeated ask also survived the clear: "Can I restart FliChat now to put the scroll fix in?" was posted 19:26-19:52 (session f356efa7, about 7 times) and "Shall I restart FliChat now?" again at 19:56 and 20:00 after the 19:53 fresh start (session 7660a8eb). The state carried the question perfectly, including the habit of re-asking it.

Not yet seen: no fresh start from superrig, skills, openrig, ops, appyrig, fleet-lead at 20:41 (only bruce, fli-developer and fli-advisor have crossed 230k since switching on).

---

## 3. Cost per finished job by seat, and what drives the expensive jobs

Source: Sage's per-job CSVs rerun for 8-14 Dec; I excluded upkeep (ceremony) jobs. **3,206 jobs, $1,470.91; median $0.24, 90th percentile $1.09, 99th percentile $2.68, max $10.18.** "Fully loaded" adds startup tax and restart cost from the scorer divided by its finished-job count.

| Seat                                 | Jobs  | Job $ | Mean $/job | Median | 90th pct | Calls/job | Avg context | Fully loaded $/finished job |
| ------------------------------------ | ----- | ----- | ---------- | ------ | -------- | --------- | ----------- | --------------------------- |
| bruce-boss                           | 1,079 | 292.5 | 0.27       | 0.15   | 0.65     | 3.8       | 197k        | 0.31                        |
| ops-orch                             | 268   | 109.1 | 0.41       | 0.24   | 0.98     | 5.4       | 138k        | 0.50                        |
| flivideo-orch                        | 128   | 103.5 | 0.81       | 0.63   | 1.83     | 12.4      | 190k        | 1.08                        |
| captains-log-orch                    | 186   | 97.1  | 0.52       | 0.28   | 1.27     | 6.3       | 137k        | 0.67                        |
| e01-lead                             | 174   | 89.6  | 0.51       | 0.31   | 1.16     | 7.1       | 196k        | 0.58                        |
| fli-developer                        | 125   | 86.9  | 0.70       | 0.52   | 1.54     | 11.3      | 145k        | 0.99                        |
| superrig-orch                        | 108   | 77.4  | 0.72       | 0.55   | 1.59     | 9.3       | 193k        | 0.96                        |
| skills-orch                          | 121   | 71.9  | 0.59       | 0.37   | 1.30     | 6.2       | 184k        | 0.78                        |
| fli-advisor                          | 185   | 70.8  | 0.38       | 0.26   | 0.86     | 5.9       | 169k        | 0.46                        |
| openrig-orch                         | 98    | 63.9  | 0.65       | 0.57   | 1.41     | 7.3       | 128k        | 0.83                        |
| finance-orch                         | 136   | 49.8  | 0.37       | 0.19   | 1.06     | 4.2       | 168k        | 0.42                        |
| ndi-studio                           | 26    | 31.0  | 1.19       | 0.67   | 3.62     | 12.3      | 207k        | 1.19                        |
| fleet-lead                           | 61    | 30.7  | 0.50       | 0.33   | 1.29     | 5.2       | 121k        | 0.70                        |
| hooks-orch                           | 17    | 17.9  | 1.05       | 0.78   | 1.67     | 11.1      | 104k        | 1.35                        |
| librarians-kadie (fully loaded only) | 14    | n/a   | n/a        | n/a    | n/a      | n/a       | n/a         | **2.07**                    |

Whole fleet: $0.46 per job mean (non-upkeep $1,471 / 3,200 finished). One-off named workers cost more per job: vb-steve-story $6.38 (2 jobs), launch-walkthrough $9.56 (1 job), fp-steve-story $2.33.

### What drives the expensive jobs (all measured unless marked)

1. **Number of calls, not context size.** Correlation of job cost with calls per job is 0.82; with the job's average context it is about 0 (-0.01). A long agentic job is expensive; a big window alone is not. The 25 dearest jobs ($111, 7.6% of spend) are all 36-143 calls: vb-steve-story 8 Dec 06:43 ($10.18, 143 calls), launch-walkthrough 11 Dec 01:43 ($9.56, 117 calls, 6 tool errors), ndi-studio 11 Dec 05:03 ($6.14, 64 calls at 260k context), hooks-orch 11 Dec 03:34 ($6.00, 76 calls, 9 tool errors), fli-developer 13 Dec 10:14 ($4.41, 47 calls). The top 10% of jobs are 39% of spend.
2. **Cold-cache rebuilds: $506 this week.** 703 calls wrote 50k+ tokens of cache. 427 of them came after more than an hour of idle (the 1-hour cache had expired) and cost **$362**, about $0.85 each. Biggest by seat: bruce-boss 94 rebuilds ($72.5), ops-orch 72 ($52.2), captains-log-orch 64 ($48.7), openrig-orch 48 ($34.8). Sage's per-job CSV flags 542 jobs (44% of job spend, $643) as containing a rebuild.
3. **Large context on every call.** Calls above 150k tokens cost **$718 (40% of the week)**; above 230k, **$280 (16%)**, led by bruce-boss ($92 above 230k), e01-lead ($25), flivideo-orch ($34), skills-orch ($18).
4. **Many small wake-ups.** 1,555 jobs of three calls or fewer cost $284 (19%). A rig message from another seat creates a job: **1,847 rig-originated jobs cost $880, 60% of job spend**, against 1,351 human-started jobs at $586; similar median ($0.25 against $0.23). 607 rig jobs of two calls or fewer cost $90.5 (bruce-boss alone: 319 for $31).
5. **Per-turn startup tax: $338.** A fresh start puts about 55-72k of fixed context (system prompt, tools, CLAUDE.md) in front of every call. It is re-read at the cache-read rate each turn and rewritten at the 1-hour write rate after every cold start.
6. **Unfinished or failed jobs are nothing.** 6 jobs, $6.8.

---

## 4. Repeat asks to David

**Numbers.** The scorer counts **245** repeat asks for the week (bruce-boss 176, 72%; by day 47, 65, 23, 22, 15, 52, 21). My wider count (same seat, same day, question wording at least 80% similar, across sessions) finds **359** among 1,296 questions asked at the end of a turn; bruce-boss 230, flivideo-orch 19, superrig-orch 18, ops-orch 16, captains-log-orch 13, fli-advisor and fli-developer and librarians-lexi 11 each. Median gap between the first ask and the repeat: 12.5 minutes; 154 of 359 repeated within 10 minutes. Eleven of my "?" seat hits are a knowledge-quiz session, not real asks (12-11 12:02Z); I left them in the totals above and ignored them below.

**Why they recur (what woke the seat when it repeated; 359 repeats):**

| What triggered the turn that repeated the question                                              | Count | Share |
| ----------------------------------------------------------------------------------------------- | ----- | ----- |
| An inbound rig message from another seat or system                                              | 153   | 43%   |
| A message from David about something else, or an injected line (shown as "David typed / other") | 93    | 26%   |
| A compaction restore or audit turn, or fresh-start prime                                        | 71    | 20%   |
| Watchdog or queue nudge                                                                         | 22    | 6%    |
| Background-task or monitor notice                                                               | 11    | 3%    |
| Subagent hand-back                                                                              | 9     | 3%    |

So the repeat is the seat's habit of ending **every** turn with its standing "Your move: …" question, and every incoming message wakes a turn. It is not usually forgetting.

**Real examples (I traced each to the transcript):**

1. **bruce-boss 10c7e3b1, 8 Dec 15:35 onward: "Yes to Grace's face for Vivian?"** David typed his Vivian idea at 15:33. Bruce asked at 15:35, then re-posted it on every inbound rig message: 15:39 (a spikes-lead message), 15:51, 15:52, 16:01, 16:04, 16:05, 16:14, 16:24, 16:27, 16:28, 16:43, 16:54, up to 17:22 (12 pairs flagged by my matcher). David typed nothing between 15:33 and 17:37. Then he asked something else ("Where did we get to on the base presentation…"). Why: INFERRED, David was away; Bruce never stopped re-asking.
2. **bruce-boss 10c7e3b1, 9 Dec: the Challenge DV invoice amount.** "Your move: should Challenge DV's November and December invoices be at the full A$2,700 or …" appears **21 times between 08:49 and 11:16**. David answered at 09:49:52 ("They are at full price for challenge dv"). **14 more re-posts followed after his answer**, through 11:16. Why: INFERRED, the item stayed on the open list until finance-orch confirmed, and the closing line kept quoting it. A compaction at 08:53 sat in the middle of the run.
3. **ops-orch 83ecd3b3, 13 Dec 02:01 and 02:02:** the same "retire the 18 older copies" question in the restore turn and again in the audit turn, one minute apart. Why: each ceremony turn re-lists open items.
4. **superrig-orch 35be1328, 13 Dec 21:06-22:57:** "Do you want me to post the comment on OpenRig issue #4887…" in three wordings (21:06, 21:11, 21:36, 22:57), across two compaction restores and a pause that David gave at 21:41. Why: wording differs each time (a scorer would miss some) and the question survived two compactions in its summary.
5. **fli-developer f356efa7 then 7660a8eb, 14 Dec 19:26-20:00:** "Can I restart FliChat now to put the scroll fix in?" about 7 times in 27 minutes, then "Shall I restart FliChat now?" at 19:56 and 20:00 after the 19:53 fresh start. Why: the question was in STATE.md, so the fresh start preserved it, and each rig update woke a turn that re-asked.
6. **The reverse case, David asking twice (bruce-boss 36be0a67, 11 Dec 05:48):** David: "I gave some feedback for something to be fixed yesterday and it looks like my request was ignored" (the note box that could not be clicked off). Bruce told skills-orch it was "a repeat complaint, so it's urgent". Cause, in Bruce's own words: yesterday's fix only went into Captain's Log's to-do page and never reached the shared code that builds every deck. Skills-orch shipped the shared fix at 12:58 (player 2026-12-11.3, appydave-plugins a07952e5). This one cost David real time; the others only cost him scrolling.
7. **bruce-boss 10c7e3b1, 8 Dec 14:22-14:29, "Have you registered for Saturday's hackathon?"** posted 5 times in 7 minutes (same pattern as 1).

**Cost.** Not priced by the scorer (the turn is paid for anyway). INFERRED effect on spend is small, under about $10 for the week. The real cost is David's attention and the noise in the window.

**What this check misses:** questions in other words, questions that were not the last message of a turn, questions sent by `rig send` or Telegram instead of final text, and repeats across seats or days. It over-counts where a question is deliberately re-asked after David did not see it, which is useful signal rather than forgetting.

---

## Top 5 fixes, ranked by estimated $ saved per week

All dollar estimates are **INFERRED** arithmetic on measured numbers; none has been tested.

| #   | Fix                                                                                                                                                                                                                                                                                                                                               | Evidence                                                | Est. $ per week                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------ |
| 1   | **Trim the always-loaded floor** (system prompt, tools, CLAUDE.md, memory index, always-on skills listing). Each 10k tokens off saves roughly 24.4k calls x 10k x $0.20/M = $49 of re-reads, plus about $50 on cold-start and restart rewrites at the 1-hour write rate. Floor measured at 55-73k on the 4 fresh starts. A 20k cut is the target. | Section 3 item 5; fresh starts 14 Dec                   | **~$200** (20k cut; scales linearly) |
| 2   | **Stop idle seats paying a full rebuild on wake.** Before a seat goes quiet for more than ~50 minutes with 120k+ context, fresh-start it so the next wake rebuilds ~72k not 150-300k, or batch low-value wakes. Half of the $362 idle-wake rebuild bill is the target.                                                                            | 427 rebuild calls after more than 60 minutes idle, $362 | **~$180**                            |
| 3   | **Keep the 230k rule on and verify it covers all leaders** (already shipped 14 Dec). Calls above 230k cost $280 this week. Replacing 290k-average calls with ~100k ones saves about two thirds, minus about $0.5 per restart. Check that the 7 other leaders actually fire, since only 3 seats have so far.                                       | Section 2; band costs in Section 3                      | **~$160**                            |
| 4   | **Retire the compaction ceremony wherever a fresh start can stand in** (workers and library seats like Kadie, Lexi, thumbs-\*, which are not in `fresh_start_seats`). The ceremony is $1 and leaves 114k; a fresh start is about $0.5 and leaves ~80k. Fix the storm cause too: limits at floor plus 50k made 81 compactions and $91 on 13 Dec.   | Sections 1b, 1c, 2                                      | **~$130**                            |
| 5   | **Stop waking Opus leaders for no-reply FYI messages** and make the standing question print once. 607 rig jobs of two calls or fewer cost $90.5; suppressing half is $45. Bruce and fli-developer already have a "quiet-ack held" hook that stops some of these (seen firing on 14 Dec); widen it to the other leaders. Also reduces repeat asks. | Section 3 item 4; Section 4                             | **~$45** (plus David's attention)    |

Not in the table: repeat asks to David (about $0 saved, large attention saved), redone jobs ($4), the 14 Dec "Sonnet on four leaders" idea (not tested here).

---

## What I did NOT check

- **M2 seats.** M4 transcripts only. The M2 may hold another third of the fleet.
- **Subagent (sidechain) files**, cloud claude.ai sessions, Telegram and phone channels, and any seat whose transcript is not in `~/.claude/projects/` on this Mac.
- **Real invoices.** Prices are Sage's list-price table; the cost of the `/compact` summarising call is not in transcripts and is not in my ceremony dollars.
- **14 Dec is partial** (to about 20:15 for the scorer and about 20:41 for my event scan). The week total will move.
- **Whether the audit self-reports are true.** I counted what seats said they could not reconnect; I did not verify a single claim of "nothing lost" against the old transcript. Silent loss and clean recovery look identical in these checks.
- **Redo detection is narrow:** identical Bash commands and identical file paths only; work redone in different words would not show.
- **Repeat-ask matching** is the scorer's word-overlap rule widened across sessions; paraphrases, non-final-turn questions and `rig send` questions are not caught. I read about 7 sets in full, not all 359.
- **Per-compaction cost** is a time-window sum of Sage's upkeep jobs; windows could include a little ordinary work, and 19 upkeep jobs ($12.20) matched no compaction (mostly finance-orch).
- **Cause of the 13 Dec storm** is inferred from `seat-context-limits.json` and commit times, not confirmed with superrig-orch.
- **No session-level classification** (BUILD, DEBUG and so on) and no update to `session-index.jsonl`; this wave is event and cost based.
- **I did not read the SupportSignal or any client content;** I read only the lines around the events above.

## Evidence index (sessions cited)

36be0a67 bruce-boss (compaction storm, 11 Dec complaint) · 10c7e3b1 bruce-boss (8-9 Dec repeats) · ab9a089a bruce-boss (fresh start 18:56) · f356efa7 and 7660a8eb fli-developer (fresh starts 19:00, 19:53) · ad3622cd fli-developer (nightly) · 41f53d30 and be1dddce fli-advisor (20:33 fresh start, 19:11 clear) · 87233701 fli-advisor (audits, watch re-arms) · 83ecd3b3 ops-orch (ceremony, 13 Dec repeat) · 35be1328 superrig-orch (#4887 repeats) · f79e8e28 librarians-kadie (thrash) · 43f92162 captains-log-orch (audits) · b7e1c28a thumbs-check (re-reads) · 1b359c55 e01-lead · 29959ee3 community-orch. Scripts: `wave1-scripts/` in this folder.
