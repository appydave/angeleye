---
type: analysis
title: 'EOW wave 11c: corrections and rework on the M2 build Mac, Oct to 14 Dec 2026'
description: 'The quality cost on the headless M2: 150 correction or rework moments (25 typed by David, 125 sent to workers by orchestrators, leads and QA), sorted into the wave-10 classes plus failed gate / rework, priced with Sage cost_per_job rules, with quotes, the brief and worker patterns that produce rework, and a comparison with the M4 wave 10. Proposals only.'
tags: [analysis-campaign, eow-burn, wave11, m2, corrections, rework, quality-cost]
created: 2026-12-14
function: content
---

# Wave 11c: corrections and rework on the M2, 5 Oct to 14 Dec 2026

Written 14 Dec 2026 (about 22:15 Thai) by an ops-orch worker (Claude Opus 5.5) on the M4 (`mac-mini-m4`), reading the M2 (`mac-mini-m2`) over plain ssh. **Proposals only: no rule, memory, skill, CLAUDE.md, brief or setting was changed.** Read-only on the M2 except one temp folder (`/tmp/eow-wave11c`, deleted at the end). Nothing was started on the M2 except Python (three nice'd passes, one at a time). Anything I inferred rather than measured is marked **INFERRED**. Section 9 lists what I did not check. All times Thai (+07). Session ids are the first 8 characters.

Words used, once:

- **Turn cost**: the model calls the receiving session made to answer that one message, until the next inbound message (Sage's job rule in `/Users/davidcruwys/dev/appyrigs/rigs/cost-per-job/bin/cost_per_job.py`; I imported its `classify_user`, `cost_of`, `family` and price table). List-price equivalents, not invoices.
- **Window**: that turn plus the next two in the same session (wave 10's "fix window"). An **upper bound**; windows of back-to-back messages overlap, so the window total double-counts a little.
- **Orchestrator / lead / QA message**: a message into a worker session from `flivideo-orch`, `appyrig-orch`, `exec-coord`, Bruce, `ops-orch`, a team lead seat, or a reviewer. On the M2 these arrive as ordinary "user" turns (pasted into the pane or sent with `rig send`), so Sage's classifier calls most of them "human". I told them apart by their text.
- **Gate / QA**: a review pass on a worker's branch (a gate session, a QA session, "Opus review"). **Hard rework** = the gate said FAIL / FIX FIRST / CHANGES NEEDED or CI went red. **Soft rework** = "PASS WITH NOTES", should-fix, nit or a fix round.

---

## 1. Verdict first

**The M2 quality cost is about the same size as the M4's in dollars (2.3% to 4.7% of spend) but it is a different animal: it is almost all review-loop rework between machines and agents, not David telling a worker it is wrong.** David typed only about 108 turns on the M2 in 10 weeks and 25 of them were a complaint; 10 of those 25 were David landing in a worker window he did not recognise.

| Measure                                                                                  | Number                                                            |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| M2 main-thread spend Oct to 14 Dec (my scan; wave 6 says $7,858 with subagents)          | **$7,280** (Oct $914, Nov $3,560, 1-14 Dec $2,798)                |
| Correction or rework moments found (not counting plain "main moved, rebase" notes)       | **150**                                                           |
| of which David's own typed words                                                         | **25** (about 108 typed turns identified)                         |
| of which orchestrator, lead or QA to a worker                                            | **125**                                                           |
| Plus: upstream-drift rebase requests (not a worker error)                                | 32                                                                |
| Cost of the correcting turns                                                             | **$166** (2.3% of M2 spend)                                       |
| Cost of the windows (upper bound)                                                        | **about $344** (4.7%)                                             |
| Same two ratios on the M4, December (wave 10)                                            | 2.4% (turns) to 5.7% (windows)                                    |
| Rate of correction or rework per 1,000 dollars spent                                     | Oct 19.7, Nov 27.2, 1-14 Dec 12.2 (Nov was the FliStudio QA wave) |
| Hard gate failures that I found in messages (31) and by reading gate verdicts (about 25) | 31 messages; 36 gate sessions flagged, about 25 real (section 5)  |

Three things to take from it:

1. **Rework is a normal, cheap loop on the M2, concentrated in one place.** 75 of the 125 worker-directed moments are gate failures or fix rounds (31 hard, 44 soft). 38 of the 44 soft ones and 18 of the 31 hard ones fall in November, mostly 14-18 Nov, when the FliStudio branches were going through Opus QA. FliStudio worktree briefs got rework messages in **6.1% of sessions against 1.8% for every other brief** (24 of 391 against 21 of 1,169; section 6).
2. **The M2 cannot see the M4's reality, and the M4 gate finds it.** Ten of the 75 rework messages name a defect the M2 worker could not see: a test that reads a path that exists only on the M2, an e2e that skips on the M2 for want of D13 data, a golden file full of one worktree's absolute paths, a row whose real shape was only visible with `rig ps` on the M4 (section 3.1).
3. **David's own experience of the M2 is "which window is this?"**: of his 25 friction moments, 10 are "what is this conversation, is it finished, who owns it" and 5 are "I do not understand what you wrote". Only 3 are the classic "you assumed wrong" and 3 are "you ignored a rule I gave you".

---

## 2. How I measured (so someone can redo it)

1. **Reach.** `ssh -o BatchMode=yes davidcruwys@100.126.70.25` (Tailscale IP from `~/.config/appydave/machines.json`, name `mac-mini-m2`); `nice -n 19`; scripts copied to `/tmp/eow-wave11c`, outputs copied back, folder deleted last. No prompt ever appeared. The M2 load was 3.5 at the start.
2. **Scan.** One pass over the 9,616 main transcripts under `~/.claude/projects/*/*.jsonl` changed since 1 Oct (sidechains skipped). I rebuilt Sage's job rule: one job = one inbound message (`human`, `rig`, `peer`, `upkeep`) plus every model call until the next one; calls de-duplicated across files by message id; prices from `cost_per_job.py`. 12,814 jobs, **$7,280** (wave 6's main-thread figure for the same period: about $7,272, so the method agrees).
3. **Who is a "human" on the M2.** Of 9,608 first turns, all but about 130 are not people: 5,450 "Decide what an AI agent that picks up this capture..." labelling prompts, 632 capture-enrichment prompts, 400 signal tags, 267 "WIDE NET" prompts, and so on (automatic pipelines), plus **1,629 worker briefs** that start "You must be running in <repo> - verify your cwd ... Read <repo>/.appynet/briefs/<name>.md in full and execute it". I dropped all of those, the OpenRig watchdog and "Since your last turn" turns, and the 8 Dec 11:13-14:24 block of 30+ separate one-shot sessions that replay the same "Make the next Bangkok Bites episode" / "Go to AppyDave 01" asks with `STUB-CALL` text (a FliChat test harness: **INFERRED**, same text across many session ids, not David typing).
4. **David's typed turns** (a). I picked the sessions where the text is conversational and no orchestrator wrote it (`cl-orch`, `cl-labels-dev`, `m2-own-work`, `m2-disk-sweep`, `c4-batch`, `msync-followups`, `cl-harden`, `review-ux-picker`, `review-brands-scan`, `agent-on-word`, `agent-rig-film`, and four unnamed sessions): 108 typed turns. I read all of them and kept the 25 that are a correction or a complaint.
5. **Orchestrator / lead / QA corrections** (b). Population: every mid-session inbound message that is not automatic: 604 typed or pasted relays (`flivideo-orch`, `appyrig-orch`, `exec-coord`, Bruce, `ops-orch`, `skills-orch`, `captains-log-orch`, `finance-orch`, `superrig`, "Smith") and 1,697 `rig send` messages between seats (queue-pointer lines such as "Queue handoff: qitem-... check your queue" and "Blocker ... resolved" removed). I read 307 keyword hits by hand and 270 rig messages with a verdict or rework word, then labelled by wording. A regex proposed the class and I accepted or rejected each by reading it; 31 hard, 44 soft, 20 stopped-early, 9 launch/brief, 7 wrong-assumption, 8 rule, 6 incident-rule were kept. Counts are per message.
6. **Gate side.** For the 396 gate / review / QA worker sessions I read the final report of each and flagged a FAIL / FIX FIRST / CHANGES verdict (36 flagged; I read 23 of them: 7 were not fails, so about 70% precision, about 25 real).
7. **Brief patterns.** For 1,264 of the 1,628 briefs the `.appynet/briefs/*.md` file still existed on the M2; I read size, numbered-item count and a few keywords (stat and `read` only), and compared sessions that later got a rework message with those that did not.
8. **Month and price**: Bangkok days; prices from Sage's table (Opus 4/20, Sonnet 2/10, Fable 8/40 per million tokens, etc.).

---

## 3. The classes: count, dollars, who, quotes

Wave 10's nine classes, plus **failed gate / rework** (the class the M2 mostly has). "Turn $" = the correcting turns; "Window $" = the upper bound. Source: **D** = David typed it; **O** = orchestrator, lead or QA message to a worker. The same message is counted once.

| #   | Class                                                          | Count (D + O)      | Turn $        | Window $      | Worker type involved                                                              |
| --- | -------------------------------------------------------------- | ------------------ | ------------- | ------------- | --------------------------------------------------------------------------------- |
| A   | **Failed gate / hard rework** (new class)                      | 0 + 31             | 30.7          | 49.5          | FliStudio feature builders (`flistudio-worktrees/<name>`), OpenRig team builders  |
| B   | **Fix round after "PASS WITH NOTES" / should-fix** (new class) | 0 + 44             | 50.1          | 136.3         | same; plus rig lanes `dev-build`, `dev-ui`, `dev-data`                            |
| 3   | Too verbose, jargon or unclear                                 | 5 + 0              | 1.5           | about 7       | David talking to Captain's Log leads (`cl-orch`, `cl-labels-dev`, `cl-harden`)    |
| 2   | Ignored a standing rule                                        | 3 + 8              | 5.5           | about 17      | rule list in 3.3: builders on shared Macs; David: no recommendation, no command   |
| 1   | Wrong assumption                                               | 3 + 7              | 10.9          | about 22      | research and picture workers (`script-styles-*`, `flyover-river`, `wots-story`)   |
| 6   | Stopped too early / waited when told to carry on               | 1 + 20             | 37.2          | about 72      | long builders (`schema4-a`, `tooltrail-lead`, `ux-fix-2`, `artifacts-tui-build`)  |
| 7   | Lost context / orphan window / launch and delivery fault       | 10 + 9             | 19.1          | about 27      | David landing in finished workers; briefs missing, messages cut off, link dropped |
| 4   | Reported done but it was not                                   | (inside A)         |               |               | see A; no David-typed "you said done" on the M2                                   |
| 5   | Asked again for something already answered                     | (in 7 and 6)       |               |               | "my last message was cut off", "No need to ask again"                             |
| 8   | Acted without a go                                             | 0                  |               |               | none found (2 workers were stopped for an unsafe `rm -rf`; counted in rules)      |
| 9   | Other (product, environment)                                   | 3 + 0              | 0.4           | about 1       | Herdr sidebar lost; Captain's Log screens                                         |
|     | Incident rules broadcast (7 Dec M2 overload)                   | 0 + 6              | 10.5          | 11.8          | 6 workers mid-build                                                               |
|     | **Total, without drift**                                       | **25 + 125 = 150** | **about 166** | **about 344** |                                                                                   |
|     | Drift: "main moved, merge origin/main" (not an error)          | 0 + 32             | 22.8          | 26.7          | FliStudio builders waiting to merge                                               |

Rows 4, 5 and 8 are small or folded; I kept the wave-10 numbering so the two waves can be compared.

### 3.1 A. Failed gate / hard rework: 31 messages, $30.7 turn, $49.5 window

What it is: the gate, CI or the orchestrator's own M4 re-gate said the branch was not good enough, and the worker got it back. Workers: FliStudio branch builders (18 of 31 in Nov), then OpenRig team rigs (`appyrig-v14` 6, `appyrig-v15-loadout` 2, `appyrig-build` 1). By month: Oct 9, Nov 18, Dec 4.

- `3c69d86c` overlay-r3, 16 Nov 14:33: "QA FAIL, 2 HIGH, both 'reaches authored files': (1) holdFor('end-card') {1..15} applies to authored closing beats ... before, authored closings were capped at the brand's full-screen hold." Then at 14:38 the same seat: "Orch ran your gates ... your new test fails". Two failures in five minutes.
- `763133ff` renders-strip, 16 Nov 13:11: "QA FAIL, one HIGH: engineerSeatPresent ... looks for canonicalSessionName 'flivideo-orch@exec', but the real M4 row is {rigName:'exec', logicalId:'flivideo.orch', ...} (I checked rig ps --nodes -A --json on the M4), so the strip goes silent on David's main Mac."
- `04c7954d` live-integrate, 6 Nov 12:00: "M4 gate found a real defect: e2e/storypilot-recipes.spec.ts reads ~/dev/labs/b698-guides/styles, which exists only on the M2 (ENOENT on the M4 ...)". The same seat at 13:44: "3 e2e fail on the M4 because live D13 is migrated". Window $3.57.
- `580e5369` templates-dev, 3 Nov 20:53: "REWORK. My M4 re-gate FAILED on 3 SERVER tests. All three are expected fallout of opening templates.set to agents, so update them deliberately; don't weaken them."
- `726648b0` after-fix2, 9 Nov 21:59: "#156 failed CI on Lint, typecheck, test: collector src/pusher/size/sizeGuard.test.ts:83 ... Please look, fix the real cause and push. Also watch your PR checks from now on, not only the merged state." ($4.69 for that one turn.)
- `3af93a1b` p2-core, 1 Dec 10:44: "Opus review: FIX FIRST ... decidePrincipal fails open on a malformed proof (src/principal.ts:52)".
- `45ceb978` b1-carry, 13 Dec 18:29: "PR #25 CI is RED ... A real failure, not flaky ... It still expects the old five-lines shape over the HTTP door."
- In the OpenRig team rigs the failure comes from the QA seat: `349e4b6d` appyrig-v14 lane, 11 Oct 18:34, "S1 5b44681 QA FAIL -> back to dev-ui ... covers only 3/22" and 18:58 "S3-ui 695c3a5 FAIL ... the running teams end at 1891 px ... The builder's 982 px was measured with 3 running"; `8ed66a38` appyrig-build, 9 Oct 23:10, QA on its own earlier miss: "I missed it in P5 QA because I never clicked inside the terminal."

**Environment gap (INFERRED from the wording, counted by keyword then read): 10 of the 75 rework messages** (6 of the hard ones, 4 among the soft ones) name something the M2 worker could not see: M2-only paths, `d13/d18` data that "SKIP on the M2" (`170c30`, 3 Nov 23:02: "These look specs SKIP on the M2 (no d13/d18 data), so you couldn't see it"), absolute paths of one worktree in a golden file (`548930`, 11 Nov), a git-ignored `.appynet` file read by a test (`963400`, 16 Nov), the live M4 data shape.

### 3.2 B. Fix round after "PASS WITH NOTES": 44 messages, $50.1 turn, $136.3 window

The review passed with a list; the worker is told to do the list. 38 of the 44 are in November. Most expensive chains:

- `bd5dad8e` reading-skill, 15 Nov: round 1 (00:48, $3.26), round 2 after "re-QA said FAIL (a carry hole)" (01:09, $3.64), round 3 after "re-QA of round 2 = PASS WITH NOTES" (01:25). Three rounds in 37 minutes, about $7.9 of worker turns, plus the QA seat re-checking each time.
- `2b6552e5` schema4-a, 16 Nov: "Opus review = PASS WITH NOTES ... Do one small fix round, wording only", then fix rounds 2 and 3 the same evening ($4.36, $7.94, $3.60 turns); its re-checker `64da20` ran rounds 2, 3 and 4 ("Re-check round 4: fix round 3 is 7ad7556..21c9dff").
- Opus/Fable reviews that return a short list on 28 Nov (flichat `switch-macs`, `talk-back`, `mic-groq`, `chat-parity`: "Opus review: CHANGES NEEDED, 1 must-fix") are cheap ($0.18 to $2.15 a turn).

Re-check turns (6) are not counted: they are the QA seat verifying a fix, not a correction.

### 3.3 Ignored a standing rule: 8 orchestrator messages + 3 David

Only rules a human or lead had already stated. Workers broke them in ways a hook or the wrapper did not catch:

- `676c77b7` flitools-worker-strip, 11 Nov 10:46: "I declined that one only because of the unguarded rm -rf. Re-run it with guarded paths ("${W:?}/${d:?}") inside your own worktree only". ($3.32 turn.)
- `cf54a8de` m2-disk-growth, 1 Dec 06:24: "I declined that prompt. The disk-sweep hook matched the sage/brains-ro pack path in your ls line, and a hook prompt is David's to answer, not mine."
- `c4f2452f` b838-podcast, 2 Dec 18:45: "Don't npm install in /Users/davidcruwys/dev/ad/flivideo/flihub (FliHub runs from it on this Mac)." (live checkout rule.)
- `db9c92` park-resume-home and `03a7db`, 7 Dec 18:20: "the main checkout ~/dev/ad/appydave-plugins is back on main (workers stay off live checkouts)."
- `1a872e56` wots-story, 9 Dec 22:01: "Don't clear or send that draft: it belongs to someone else." (the worker was about to clear another user's ChatGPT draft.)
- `e5a695a8` and `e34bbf` appyrig-build, 9 Oct 22:31, the lead to all seats: "never kill by pattern (pkill -f / killall). Seven seats run the same 'tsx src/index.ts' on this machine ... I did the same pkill once at 13:55Z during P0b ... that was wrong too."
- David: `e4d8accc` m2-own-work, 2 Nov 19:50: "What's your recommendation? I'd like to push forward on things, but I'm not sure what your recommendation is." (Swagger rule: lead with a take.) `c642b678`, 15 Nov 19:22: "what do you want me to do what is recommndation". `92051610` cl-harden, 19 Nov 17:03: "You give me that as a command that I can run from this computer, which we're currently on. I need a full path and everything that you want me to do." (never hand him a step you could run.)

**Incident rules (6, $10.5, 7 Dec)**: when the M2 reached load 360 `flivideo-orch` sent the same "New rule, now: only ONE FliStudio full suite on the M2 at a time ... ps -axo command | grep ..." to every running worker (`937d3605` c03-package 11:01, and 5 more), then "new M2 rule (Bruce, replaces my ps check): run every full test suite ... as: heavy <cmd>" at 12:41. These are an overloaded machine, not a worker mistake; I list them so they are not counted as wrong assumptions.

### 3.4 Wrong assumption: 7 orchestrator messages + 3 David

- `1433e621` script-styles-build, 5 Nov 08:39: "Orch, David's ruling: AITLDR and AppyDave are OUR channels; their transcripts and scripts come from FliVideo's own stores, NOT from YouTube. Stop the running fetch now." Then `8722b9f7` script-styles-visual, 5 Nov 09:21: "STOP downloading own-channel video from YouTube; old copies exist on the M4's T7 drive." The worker window was $2.57 and $1.22. (The memory rule "own channels come from FliVideo" existed; the brief did not carry it. INFERRED.)
- `fbe86a41` flyover-river, 3 Dec 17:23: "b42dabfa is NOT David's M4 (no RIVER-CHECK tab among the M4's 40 Chrome tabs)." A picture worker had drawn in the wrong Mac's Chrome. Window $6.39.
- `b5368ff2` audit-audio, 6 Nov 12:46, David relayed: "Correction from David: K must match the other players: back to 1x".
- David typed: `a2ef9863` m2-disk-sweep, 1 Nov 12:02: "I can't run commands on a computer I can't see. I'm not on the M2, so that's a bit of a problem, unless you want to give me a command I can run here." `a70eeef1` c4-batch, 19 Nov 15:56 and 15:57: "That didn't work" then "None of them work and I don't fucking get it. Can you do a better search?"

### 3.5 Stopped too early / waited when told to carry on: 20 orchestrator messages, $36.5 turn, $71.7 window

The most expensive worker-directed class per message, because the answer to "keep going" is another long run of real work: the $14.92 turn is `2b6552e5` schema4-a, 16 Nov 20:38: "good stopping note, but don't stop yet. The weekly meter reads 92% and exec-coord wants this budget spent before the ~03:00 reset. Carry on through your STOPPED list in order". Not all of the $ is waste; some is the work that would have happened anyway (INFERRED, same caveat as wave 10).

- `001a1277` tooltrail-lead, 27 Nov 00:20: "You stopped after phase 1 and sat idle overnight. The brief says carry on without waiting".
- `649ec43b` ux-fix-2, 23 Nov 22:45: "partials aren't a stopping point, finish them before review".
- `8cb73e` artifacts-tui-build, 3 Dec 18:16: "you've been waiting on the debug-build scan since 17:50 (26 min). Check it now"; 21:23: "Finish the rest now, no deferrals".
- `f00e26` noise-apps-b, 29 Nov 15:03: "you've been waiting on the background mirror comparison for 10+ minutes."
- `0dab6f15` sanalysis-dev, 13 Dec 00:38: "Good work. Not done yet: the scope says it passes on one real day, so finish it."
- `11a466` auto-share, 22 Nov 19:16: "No need to ask again: just carry on and end with the done line." (the worker was waiting for load under 8 on a busy M2.)
- David typed one: `3ec52bde` agent-rig-film, 15 Nov 19:23: "what are you waiting on for me?"

### 3.6 Lost context / orphan window / launch and delivery fault: 10 David + 9 orchestrator

**David, 10 moments, $3.3**: David opens a worker window and cannot tell what it is.

- `a70eeef1` c4-batch, 19 Nov 15:58: "Also what is this conversation I've been typing it into? Is it even being used anymore? Called C4 batch, I don't know what it's about"; 16:10: "I've been asking questions in the wrong conversation."
- `0e87fb2f` msync-followups, 19 Nov 16:05: "It doesn't make any sense. We've been installing for the last hour on this computer. ... How could this conversation have disappeared?"
- `92051610` cl-harden, 19 Nov 17:05: "Is this conversation needed anymore or is it finished? What's going on? Who's in control of this conversation?"
- `985f0566` review-brands-scan, 21 Nov 17:38: "Did the owner of this conversation get a review back? Have they cleaned up after themselves? What is this conversation about? Can you go and talk to them about this?" ($1.04 for the first answer.)
- `530b8d95` agent-on-word, 22 Nov 18:09: "Is there any work going on in this conversation at the moment? Someone tried to exit, maybe me."

**Orchestrator, 9, $15.8** (launch and delivery faults, the lead's own mistakes):

- `3ec52bde` agent-rig-film, 13 Nov 09:56: "your 'no browser route on the M2' was my launch error. I started you without --chrome."
- `28adb647` gate-batch4, 7 Dec 18:58: "your brief wasn't on the M2 when you started; it is now".
- `c947d3` voice-hosted-research, 5 Nov 16:03: "My last message was cut off. Read SECOND-PASS.md in this folder and do all of it." `dac335` set-aside-role, 15 Nov 07:15: "my last message was cut off. The full text is in ... update-1-qa.md." (pasted messages truncated; 2 of 9.)
- `455183` ovl7, 18 Nov 09:30: "The connection dropped. Read .appynet/ovl7-fix.md and do it now (check git status first; keep any edits you already made)."
- `33975a` join-sheet-skill, 10 Nov 21:08: "ignore the text in your input box (not from David; don't publish anything)." `ddad0a` flicut-joins, 11 Nov 11:46: "The rule came from the listening-probe mission I wrote ... not from David verbatim; its intent is no cloud."
- `b5c82f` cl-labels-rsch, 18 Oct 19:25: "Continue from where you were interrupted ... The interruption was a billing check on my side" (a single turn of $8.83: the worker rebuilt context).
- `488211` storypilot-w1-dev, 3 Nov 21:06: "Your full report scrolled out of the tmux pane. Write it VERBATIM to ...".

Not counted here (infrastructure, not a correction): 18 Nov 10:08 "EMERGENCY POWER LOSS: stop now, git add -A && git commit" to 6 workers, and "CHECKPOINT NOW (second M2 restart, macOS 27)" 5 Dec. They cost ($0.03 to $0.13 each) but no worker was wrong.

### 3.7 Classes with little or nothing

- **Too verbose / unclear (5, all David, $1.5):** `0feaae39` cl-orch, 21 Oct 10:17: "Maybe tired or wall-of-text fatigued is probably the bigger issue, but I don't really understand what you've done for me. I'll click Create if you want, but what have you done? A little bit simpler, please." `ced74c5c` cl-labels-dev, 18 Oct 21:18: "I've never seen an NTFY on my phone, did not know we had a feature either"; 21:34 "I don't know the topic. You've not told me". `92051610` cl-harden, 19 Nov 17:03: "What decision are you looking for from me here?" `fa4c437e` (unnamed), 5 Dec 11:12: "can tsee what you mean".
- **Asked again / reported done but not (David side):** none on the M2. Wave 6 found repeat asks to David on the M2 were zero; this agrees. **INFERRED**: workers on the M2 rarely hold David's words long enough to repeat them.
- **Acted without a go:** none; the closest are the two unsafe `rm -rf` / hook-prompt cases under rules.
- **Other (3):** `0feaae39` 10:26 "I find the whole user interface at the moment confusing ... confused by another command ... called sniff"; `a70eeef1` 15:55 "I've lost my sidebar in Herdr"; 16:16 "Why did we lose that little panel on the left?"

---

## 4. Which brief and worker patterns produce rework

Base: 1,560 worker sessions started by the standard "You must be running in ..." brief, $5,468 of the $7,280. **45 of them (2.9%) received at least one hard or soft rework message mid-session.** Small numbers; read every percentage as a pointer, not a law. (**INFERRED** where marked.)

| Pattern                                                                    | Sessions with rework             | Without              | Reading                                                                   |
| -------------------------------------------------------------------------- | -------------------------------- | -------------------- | ------------------------------------------------------------------------- |
| Brief is for a **FliStudio** repo or worktree                              | 24 of 391 (6.1%)                 | 21 of 1,169 (1.8%)   | the one clear signal: 3.4 times                                           |
| Brief file mentions **mirror / OpenRPC** (generated files the gate checks) | 11 of 358 (3.1%)                 | 8 of 906 (0.9%)      | the same repo's gate; INFERRED that the generated-file step is the trap   |
| Brief has **8 or more numbered items**                                     | 5 of 95 (5.3%)                   | 14 of 1,169 (1.2%)   | many items, more misses; n is small                                       |
| Brief has a **done-condition / acceptance / stop rule** words              | 9 of 223 (4.0%)                  | 10 of 1,041 (1.0%)   | the reverse of what I expected; INFERRED these briefs are for harder jobs |
| Brief mentions **e2e / Playwright**                                        | 8 of 274 (2.9%)                  | 11 of 990 (1.1%)     | the M4-only-data gap (3.1)                                                |
| Brief is **6 KB or more**                                                  | 2 of 38 (5.3%)                   | 17 of 1,226 (1.4%)   | tiny n                                                                    |
| Brief names a **skill** (a "skill" word or a `plugin:skill` name)          | 5 of 289 (1.7%)                  | 14 of 975 (1.4%)     | no effect; no skill stands out as a source of rework                      |
| Brief says **STOP**                                                        | 1 of 116 (0.9%)                  | 18 of 1,148 (1.6%)   | mild protection; n of 1                                                   |
| Worker's main model: Opus / Sonnet / Fable                                 | 19 of 658 / 25 of 754 / 1 of 146 | (2.9% / 3.3% / 0.7%) | no Opus vs Sonnet difference; Fable gates are few and cheap               |

By worker type (all 1,560): builders and `-dev` seats 5 rework sessions of 236, gate / review / QA seats 3 of 396 (they are the ones giving the verdict), team leads 2 of 6, other named task workers 35 of 922. So the rework lands on **named feature builders**, not on the research, spike or labelling workers.

**Patterns I can name from reading the messages (INFERRED, not tested):**

1. **A standing rule that lives with David or the lead, not in the standard wrapper.** The wrapper (the same ~1,000 characters on every brief) carries cwd guard, APPYNET line, "never open a page for David here", secrets. It does not carry: never kill by pattern; no `npm install` in a live checkout; own-channel data comes from FliVideo's stores; never touch someone else's draft; keep off live checkouts; the `heavy` wrapper. Every one of those arrived as a mid-run correction (3.3, 3.4). About 17 events.
2. **The gate runs on the M4, the builder runs on the M2.** 10 events (3.1). The brief does not tell the builder which tests are M4-only or that the live D13 data has migrated.
3. **Generated-file steps** (OpenRPC, schema mirror, counted verb lists) show up in 32 drift messages and several fix rounds ("regenerate OpenRPC + mirror, never hand-merge"). Each time main moves, every open branch needs this, so the more branches in flight, the more of this.
4. **"Report done" is a stop sign.** 20 messages tell a worker to carry on. Briefs that end "report done, then stop" and say "one item" do not mean "wait for QA", but workers read it that way.
5. **Message delivery is fragile.** Pasted messages cut off, "connection dropped", "scrolled out of the tmux pane", text left in an input box: 6 events. The fix-round briefs already point to a file ("read .appynet/update-X.md"), which is the sturdier form.
6. **A reviewer's findings arrive as a list, and a big list means three rounds** (reading-skill, schema4). **INFERRED:** the second and third round fix what the previous fix broke ("a carry hole"); nothing in the transcripts says which.

### Re-dispatch as a new session (partial check)

79 brief files were used by more than one session (189 sessions); 2nd and later runs cost $90, but most are experiments (6 `fabletest-q*` arms, `gatetmp-f*`). Real repeats: `layout-flow` x3 ($34), `layout-flow-qa` x3 ($15), `pass2-build` x3 ($15), `sp-s2-s4` x3. 197 sessions have a rework-style brief name (`-fix`, `-r2`, `-update`, `-gate-fix`) costing **$487** together, **but** a fix brief is also normal planned work, so I do not count them as corrections (INFERRED). Seat names with a round suffix (`qa-msync-r2`..`-r8`, `overlay-r3`..`-r6`, `hook-finder-r1/r2`, `qa-sb-r2`..`-r4`, `qa-b7-r2`..`-r4`) form 5 chains, $43.6 in all.

---

## 5. The gate side: how often a gate says no

Two views of the same thing.

- **From the messages a worker received** (section 3.1): 31 hard-fail messages. In the OpenRig team rigs, I counted the verdict lines that reached a seat in a transcript: **97 PASS / ACCEPTED and 19 FAIL / CHANGES / NOT YET (16% fail)**; `tooltrail` is the high one (8 FAIL-type, most of them "PASS-WITH-FIXES", and 2 plain PASS) and `listening-probe` the clean one (24 PASS, 0 FAIL), `appyrig-v15-loadout` 31 PASS and 3 FAIL, `appyrig-v14` 11 PASS and 6 FAIL. Rig verdicts that travel only through the queue are not in the transcripts, so this is a floor on both sides (**INFERRED**: the missing ones skew PASS because FAIL messages are also sent to the lead).
- **From the gate sessions' own final reports** (396 gate / review / QA brief-sessions, 232 of them without a clear verdict word in the text I kept): 36 flagged FAIL / FIX FIRST / CHANGES (15 in Nov, 21 in Dec), $100.8 of gate spend, about 25 real by the read-23 precision. Examples: `e98196` layout-flow-qa 15 Nov 04:13 "**Verdict: FAIL.** The failure is narrow this time: one function, plus one human-only gap."; `3a66da` review-p2-core 1 Dec 10:33 "**Verdict: FIX FIRST.** There's one fix, a single line."; `67513c` review-row8 6 Dec 23:33 "**Verdict: not merged — fix first.** ... a probe found a defect that loses David's typed answer."; `1c10fc` review-sharing 2 Dec 13:33 "My verdict is **FIX FIRST**: two small fixes before merge."

Gate-side dollars are small: a gate or review session costs about $2 (396 sessions, $1,185 together); the dollars the failure triggers are the rework in sections 3.1 and 3.2.

**False-green pattern (INFERRED):** on 7-8 Dec the canvas gate itself needed fixing (`gate-fix-false-greens`, `gate-fix-launch-line-checker`, `fix-checker-story-picture`), and on 8 Dec `fp-phone-fix` was told "David watches on his phone and read the swipe as clipped, so swiping figures are wrong for these decks ... the gate counts swipe frames as overflow". A checker that is green while David sees a defect is the M4 wave-10 class "reported done, but it was not", moved into the tooling.

---

## 6. M2 compared with the M4 (wave 10)

| Question                         | M4 (wave 10)                                                                                                                                                                                                            | M2 (this wave)                                                                                                                                                                 |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Who corrects                     | David, in long leader seats (bruce-boss, exec-coord)                                                                                                                                                                    | Mostly orchestrators and QA to workers; David rarely and from lost windows                                                                                                     |
| Moments                          | Oct 107, Nov 301, 1-14 Dec 253 (+12 relayed)                                                                                                                                                                            | 150 over Oct-14 Dec (25 David, 125 orchestrator / QA); +32 drift                                                                                                               |
| Rate                             | 2.2% of typed turns in Oct, 7.2% in Nov, 10 to 17% in Dec                                                                                                                                                               | David: 25 of about 108 typed (23%, tiny n); worker-directed: 125 of about 2,300 inbound (5.4%)                                                                                 |
| Cost of the turns / windows      | Dec $81 / $241 (2.4% / 5.7%); Oct $90 / $262 (1.8% / 5.2%; wave 10 Oct priced the fix job and a 'chain'); Nov windows $275 (3.7%; wave 10 Nov priced the bad turn before the correction, $265, not the correcting turn) | $166 / $344 (2.3% / 4.7%) across the whole period                                                                                                                              |
| Top class by count               | Dec: wrong assumption 47, ignored rule 43, verbose 33, "reported done but not" 30                                                                                                                                       | Failed gate / rework 75 (hard 31 + soft 44), stopped early 20, launch and delivery 19, rules 11, wrong assumption 10                                                           |
| Top class by dollars (window)    | ignored a rule ($44), reported done but not ($39), wrong assumption ($34)                                                                                                                                               | soft fix rounds ($136), stopped early ($72), hard fail ($50)                                                                                                                   |
| "Too verbose / jargon"           | 27 (Oct), 68 (Nov), 33 (Dec)                                                                                                                                                                                            | 5 (all David, all in Captain's Log leads)                                                                                                                                      |
| "Asked again"                    | 13 / 29 / 24                                                                                                                                                                                                            | 0 from David; 3 orchestrator re-sends ("cut off", "no need to ask again")                                                                                                      |
| Lost context                     | 2 / 7 / 6                                                                                                                                                                                                               | 10 David "which window is this" + 9 launch and delivery                                                                                                                        |
| Trend over the period            | falls then rises: 14 Dec worst day                                                                                                                                                                                      | Nov peak (27.2 per $1,000), Dec lower (12.2 per $1,000). The 12 Dec Sonnet default and fewer parallel builders are in the same fortnight, so I cannot separate them (INFERRED) |
| Same rule broken again and again | presentation rule, "never hand him a step", plain words, breadcrumbs                                                                                                                                                    | "workers stay off live checkouts / don't kill by pattern / own channels come from FliVideo", "never stop to ask", "don't hand him a command he must run elsewhere"             |

Two M4 findings carry across:

- **Rules in the lead's head do not reach a fresh worker.** M4 wave 10 section 3 (INFERRED): "Helpers and workers start without the file." The M2 shows it cleanly: the three rules that came as mid-run corrections were all things already said to a lead elsewhere (own channels; live checkouts; Chrome is David's).
- **"Done" is not a measurement.** The M4 class "reported done but it was not" (30 in Dec, $39 window) is the M2's hard gate failure (31). The difference is who finds out: on the M4 it is David, at his own cost; on the M2 it is a QA seat or the M4 re-gate, cheaply. **The M2's gating works as a net**; its dollar cost is the 75 rounds, not a hidden bad merge. I found no moment where David had to correct a merged M2 build (INFERRED: David's typed turns on the M2 are too few to prove absence).

One M2 finding that the M4 waves do not have: **the fix is not the cost, the idle is.** "Stopped early" is 20 messages and $72 of window (about 21% of M2 rework dollars) from 6% of the messages.

---

## 7. Proposals (none applied)

1. **Put the five recurring worker rules into the standard brief wrapper**: never kill by pattern; no install or checkout change in a live repo (use your worktree); own-channel data comes from FliVideo stores not YouTube; never clear or send another person's draft or open input; draw ChatGPT pictures in the named Mac's Chrome and verify with `list_connected_browsers`. About 17 events, $20 of turns. Cheap to add; one place (the wrapper that `appynet:remote-claude` writes).
2. **Add "M4-only checks" to every FliStudio brief**: which e2e specs skip on the M2, that live D13 is migrated, and "run the M4 gate command before you report done if it is reachable". Targets the 10 environment-gap events and the 6.1% FliStudio rework rate.
3. **"Do not stop at partials, do not wait on a background job for more than N minutes, then print APPYNET once"** as a wrapper line for builds with a STOPPED list. Targets the 20 stopped-early events ($72 window).
4. **Never paste a long instruction; always send a file pointer plus one line** ("read .appynet/update-X.md and do all of it") and say how to confirm it arrived. Targets the 6 delivery faults.
5. **A finished worker prints a one-line "what this window is, who owns it, what it was for, safe to close" header, then exits** (the `session-wind-down` idea). 10 of David's 25 M2 moments are "what is this conversation". (Same family as the breadcrumb rule that M4 wave 10 found broken 3 times.)
6. **Do not weaken the gate to cut rework.** Gate sessions cost about $2 each and the rework loop is the cheap place to find defects. If anything, fix the checker false-greens (section 5) first.

None of these has been tried. Each is a proposal to size against about $166 of correcting turns and $344 of windows over ten weeks.

---

## 8. What changed in my reading of waves 1-9 and 10

- Wave 6 said repeat asks to David on the M2 are zero and "an orchestrator problem"; this wave agrees and shows the M2's version of a repeat ask is the orchestrator re-sending a cut-off message (3 events).
- Wave 10 counted "corrections" as David's typed turns. On the M2 that definition finds only 25 moments and misses the 125 messages where the system corrected itself. A fleet number for "quality cost" needs both.
- Wave 10 section 6 asked whether the 8 Dec burn fixes and the 12 Dec Sonnet default changed the rate. M2 rate per $1,000: 27.2 (Nov) to 12.2 (1-14 Dec). The M2 rate did fall, the M4 rate did not; but 1-14 Dec M2 spend was also lower and had fewer builders, so no causal claim (INFERRED).

---

## 9. Gaps, and what these checks do not establish

- **Absence is ambiguous.** Many rig rework requests travel through the OpenRig queue (1,363 "Queue handoff ... check your queue" pointers and 203 kernel recovery notices contain no text). A rig worker that was told "FAIL" by queue row and fixed it left no visible correction in the transcript I read. The rig numbers are a floor. **If a rig looks clean here it may only mean its traffic went by queue.**
- **The reason text of "read .appynet/update-X.md and do it" messages was not read.** 20+ fix rounds are labelled from the one pasted line ("fix round 2", "QA failed item 3"); I did not open the update files, so hard versus soft for those is by wording only.
- **Labelling is by one reader (me) plus regex.** Hard versus soft, "stopped early" versus a normal "carry on", and "launch fault" versus "rule" are judgement calls; I would expect 15-20% movement with another reader. The top three classes (hard, soft, stopped early) would not change order.
- **David's M2 turns are an estimate.** I took 18 sessions where the text is conversational; typed turns in unnamed sessions, and any David text routed through FliChat or the phone, are partly missed. The 8 Dec 11:13-14:24 block (repeat prompts across many sessions) I treated as a test harness (INFERRED); if some were David the David count is slightly low.
- **Dollars are not "cost of the mistake".** Turn cost = the receiving session's response; window includes follow-on turns; windows of consecutive messages overlap. The QA session's own cost and the original build are not charged to rework. The real rework cost of a failed gate is mostly in the _builder's_ later turns, which may sit beyond my two-turn window. The $344 is an upper bound on what I measured and not a bound on the whole rework bill.
- **Gate-verdict sessions**: 36 flagged by a word match on the final report, 23 read, 7 of those not fails; the 232 without a verdict word are unknown (the verdict may sit in a file or a part of the text I truncated to 800 characters). The "16% fail" for rigs rests on verdict messages that reached a transcript.
- **Brief-pattern percentages rest on 45 sessions (19 with the brief file still present).** The FliStudio 3.4x is the only effect large and wide enough to trust; the rest are pointers. I read file sizes and keywords from 1,264 brief files, not their text. "Done-condition words" being higher for rework sessions is the opposite of what a brief writer would hope and I did not test why.
- **Skills**: the wrapper brief never names a skill, so a skill's contribution to rework cannot be seen from the transcripts (5 of 289 skill-mentioning briefs had rework, no difference).
- **Not read**: subagent transcripts (parallelism on the M2 is sessions, $2.89 of Task agents in wave 6), worker `LEARNED.md` self-reports ("9 misses and why" in the appyrig-v14 data lane is one example), hooks output, Roamy. Worker self-reports of their own misses would be a second source for the "reported done but not" class.
- **Deduplication**: calls are de-duplicated across files by message id, first file wins, so a resumed session's early calls sit in the older file. Session totals shift slightly; the period total does not.
- **Oct is thin**: M2 transcripts exist from about 5 Oct; the appynet brief wrapper and the `.appynet` QA loop start in November, so the Oct-to-Nov jump partly reflects when the process began.
- 14 Dec is partial (to about 22:00 Thai).
- No ssh prompt appeared; nothing needed a credential; no seat was messaged.

---

## 10. Method files

Scripts were run from the scratch folder and are not kept; the steps in section 2 reproduce them. The M2 temp folder `/tmp/eow-wave11c` held `scan1.py` (job scan), `cost_per_job.py` (copy), `briefstat.py` (brief file stats), `brief_paths.txt` and the outputs; it was deleted at the end. Wave 6's `m2scan.py` was the model for the dedupe and price handling.

---

**Your move (David):** nothing is urgent. Proposals 1-4 need no money, only the wrapper text; say go if you want them filed as a backlog item for the appynet wrapper owner. Sage and Duet can audit the 150 against their own readings in the morning.
