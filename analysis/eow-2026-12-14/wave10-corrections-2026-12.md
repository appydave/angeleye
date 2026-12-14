---
type: analysis
title: 'EOW wave 10 (1-14 Dec 2026): where David had to correct, repeat himself or got frustrated, and what it cost'
description: "The quality cost of 1-14 Dec on the M4: 253 labelled moments from David's own typed turns (plus 12 Bruce/Sage-relayed ones), sorted into 9 classes with counts, dollars (Sage's price table), real quotes, the rules that keep recurring, and whether the 8 Dec burn fixes changed the rate. Proposals only."
tags: [analysis-campaign, eow-burn, quality-cost, corrections, david-frustration]
created: 2026-12-14
function: content
---

# Wave 10: the quality cost, 1-14 Dec 2026

Written 14 Dec 2026, about 21:30 Thai, by an ops-orch worker (Claude Opus 5.5) on the M4 (`mac-mini-m4`). Reader: David, then Sage and Duet. **Proposals only: no rule, memory, skill, CLAUDE.md or setting was changed.** Waves 1-9 and `SYNTHESIS.md` measure dollars; this wave measures the **moments David had to push back**. Anything I inferred rather than measured is marked **INFERRED**. Section 8 lists what I did not check.

Words used, once:

- **Turn cost**: the model calls a seat made to answer one David message, until the next inbound message (Sage's job rule in `cost_per_job.py`, same prices, list-price equivalents, not invoices).
- **Fix window**: the correction turn plus the next two turns in the same session. A proxy for "until it was fixed" (there is no marker in the transcript for "fixed"). It is an **upper bound**: some of those turns would have been spent on real work anyway. I show both numbers.
- **Relayed**: David's words that reached a seat through Bruce (bruce-boss) or Sage as "David says...", not typed into that seat.

---

## 1. Verdict first

**The quality cost is real but small in dollars and large in rate: about one in eight of David's typed messages in the first half of December was a correction or a complaint.** The same fix classes come back every day.

| Measure                                                              | Number                                                         |
| -------------------------------------------------------------------- | -------------------------------------------------------------- |
| David's real typed turns read in 1-14 Dec (M4)                       | about 1,780 (2,000 candidates; some prompts removed)           |
| Moments I labelled as a correction or frustration                    | **253** (213 about agent behaviour + 40 about product screens) |
| Plus relayed by Bruce or Sage (de-duplicated)                        | **12**                                                         |
| Cost of the correcting turns themselves                              | **$81** (all 253)                                              |
| Cost of the fix window (upper bound)                                 | **$241** (all 253); **$193** for the 213 agent-behaviour ones  |
| Share of M4 main-thread spend 1-14 Dec ($3,408, SYNTHESIS section 1) | about 2.4% (turns) to 5.7% (windows) **INFERRED** denominator  |
| Rate per 100 typed turns                                             | 1-7 Dec: **12.3**. 8-13 Dec: **10.2**. 14 Dec: **17.5**        |

So the money is not the main cost. The main cost is David's time and temper: swearing appears in 3.6% of his turns 1-7 Dec, 4.4% 8-13 Dec and **8.2% on 14 Dec**. David said it himself on 14 Dec 11:23: "Getting really tired of being landed with restore commands and, actually, no understanding of what the fuck I'm supposed to do. This is frustration and friction that needs to be reported to someone at some stage" (`b94bd9a5`, bruce-boss).

**The one-line answer to "do the fixes help": no, not in this measure.** The 8 Dec burn fixes and the 12 Dec Sonnet default cut dollars (SYNTHESIS), but the correction rate fell only from 12.3 to 10.2 per 100 turns (inside the noise of a single labeller), swearing went up, and 14 Dec was the worst day of the fortnight. Section 6.

---

## 2. The nine classes: count, dollars, seat, quotes

All times are Thai (+07). `sid` is the first 8 characters of the session id. Dollars: **turn $** = the correcting turns alone; **window $** = fix window (upper bound). Seat = the seat David was typing into when he corrected it. "Skill" is where I can name one; otherwise it is blank because the transcript does not say.

| #   | Class                                        | Count  | Turn $ | Window $ | Most involved seats                                                 |
| --- | -------------------------------------------- | ------ | ------ | -------- | ------------------------------------------------------------------- |
| 1   | Wrong assumption                             | **47** | 14.6   | 34.0     | bruce-boss 15, exec-coord 11, fli-advisor 7, e01-lead 4, voz-lead 4 |
| 2   | Ignored a standing rule                      | **43** | 19.0   | **44.2** | bruce-boss 20, exec-coord 11, e01-lead 3                            |
| 3   | Too verbose / jargon / unclear               | **33** | 7.7    | 25.2     | exec-coord 9, bruce-boss 9, e01-lead 5                              |
| 4   | Reported done, but it was not                | **30** | 14.0   | 39.1     | exec-coord 6, bruce-boss 5, captains-log-orch 3, e01-lead 3         |
| 5   | Asked again for something already answered   | **24** | 8.9    | 18.9     | exec-coord 9, bruce-boss 6, fli-advisor 2, captains-log-orch 2      |
| 6   | Stopped too early / missed part of the ask   | **22** | 8.7    | 21.8     | bruce-boss 9, exec-coord 4, linda-lead 3                            |
| 7   | Lost context after compaction or restart     | **6**  | 5.4    | 16.4     | e01-lead 3, finance-orch 1, fli-advisor 1, bruce-boss 1             |
| 8   | Acted without a go                           | **8**  | 2.3    | 5.2      | bruce-boss 4, e01-lead 2                                            |
| 9   | Other: product screens (not agent behaviour) | **40** | 19.9   | 52.9     | e01-lead 15, flivideo-orch 6, exec-coord 5, fli-advisor 5           |

Class 9 is real frustration (FliStudio, FliChat, Teletubby, Pocket Rocket screens) but nothing an agent did wrong in the moment, so I leave it out of the rankings. Two relayed items sit here as well (a worker that stalled on an unanswered question: section 5).

Counts are **per message**, so one grumpy run of three messages counts three. Seat counts are for the 213 agent-behaviour moments: bruce-boss 69, exec-coord 50, e01-lead 21, fli-advisor 19.

### 2.1 Wrong assumption (47; $14.6 / $34.0)

Seats: spread everywhere; highest in bruce-boss and exec-coord (the two seats David uses as general front doors).

- `28c94e25`, 2 Dec 09:49, elevenlabs-research: "Why are you saying 6, 250,000 credits a month? Check the website. I was sure it was 600,000 and that's also really concerning to me that you think it's 250,000, because what other information is out of date? ... This is just plain wrong". (Standing rule behind it: verify before asserting.)
- `8b04746e`, 8 Dec 20:00, ndi-studio: "All you were meant to do was remove. In fact I do want you to totally reverse the Incident IQ. Can we go back to the old version?"
- `ede3e8ce`, 7 Dec 18:53, e01-lead@videos: "Have you totally misunderstood what I'm doing here? Maybe I'm asking more than your AI brain is capable of doing".

### 2.2 Ignored a standing rule (43; $19.0 / $44.2)

The most expensive class by window dollars. Rule-by-rule table in section 3. Skill most often involved: `canvas:visual-brief` (decks), `brand-dave:brand`.

- `8b04746e`, 8 Dec 23:09, ndi-studio: "I've seen it. You haven't opened it up for me, have you?" (rule: hand over a link **and open it**).
- `10c7e3b1`, 8 Dec 11:00, bruce-boss: "I don't know why you keep taking me away from my presentation format. My presentation format is really useful to me because I get to listen to everything. I can't read You, the walls..."
- `b94bd9a5`, 14 Dec 18:25, bruce-boss@exec: "Why would this have been a question for me then? Just do your recommendation by the way. That was silly to even ask me a question that I had no context on before you listed it."

### 2.3 Too verbose, jargon or unclear (33; $7.7 / $25.2)

Cheap per event; frequent; the plainest "walls of text" signal. Seats: exec-coord, bruce-boss.

- `dff27757`, 4 Dec 22:34, exec-coord: "I don't understand that so I don't know how to answer yes or no".
- `28c94e25`, 2 Dec 10:28, elevenlabs-research: "I don't know why you told me to use tasks. I don't know what they are".
- `87233701`, 13 Dec 10:46, fli-advisor@exec: "...the walls of text don't allow me to ever comprehend anything coming through. I will say things that will seem contradictory to what you're saying but they have nothing to do with me being contradictory."

Also `10c7e3b1`, 8 Dec 18:30, bruce-boss, on a pasted cost table: "I just don't understand these two problems".

### 2.4 Reported done, but it was not (30; $14.0 / $39.1)

Second by window dollars: these are the turns where David went to check and found nothing.

- `dff27757`, 3 Dec 18:11, exec-coord: "Okay I can't see him yet. Why not? ... Don't lie to me and say it's working on another machine Make sure you investigate like you should have started by now".
- `1cafcd6d`, 14 Dec 11:00, fli-advisor@exec: "That's not a demo. That's a list of what's in the demo. Where's the demo?"
- `0b58ef2c` (no seat name), 14 Dec 16:11: "...I shut down the computer, then I turned it on. None of this makes sense. Why did it not restart? ... none of my terminals have come back?" (cost of that one turn: $1.43.)

### 2.5 Asked again for something already answered (24; $8.9 / $18.9)

- `10c7e3b1`, 8 Dec 14:22, bruce-boss: "I'm already 10 in and I've given the same answer every time in the same answer happens to be fly studio".
- `10c7e3b1`, 9 Dec 22:02, bruce-boss: "do the 38 gigabytes to the T7. I'd already told you to do that earlier, so I'm surprised you didn't have it."
- `36be0a67`, 13 Dec 17:05, bruce-boss: "We've been able to upload before without my direct yes... When we uploaded a package this morning, it didn't need my thing. So I don't understand why you need me." (Re-asking for approval David had already given: three messages 13 Dec, and a Bruce/Sage relay on 12 Dec that David "has pre-approved dossiers".)
- Plus a standing 3-message run in the FliChat chat `1f10150c`, 3 Dec 09:00: "You're not listening to me. Not only are you not listening to me, but you're not remembering stuff I told you."

### 2.6 Stopped too early / missed part of the ask (22; $8.7 / $21.8)

- `b94bd9a5`, 14 Dec 09:10, bruce-boss@exec: "I don't understand why you can't test the key. You know how to use APIs and you know where the API key is... Did you just not try?"
- `534b8fe2`, 8 Dec 07:02, voz-lead: "You're not to put blocks in place... Don't wait for me. Like I said, you've got to do this in 15 minutes, so blocks will cause us grief. You have to work around them."
- `d1981d72`, 7 Dec 12:43, linda-lead: "I need you to do all the work I actually asked you to do. There were meant to be 15 images and they were meant to be in an artefact. Now Jan's delivered the work on the wrong image because you didn't give me the right images."

### 2.7 Lost context after compaction or restart (6 by my labels; $5.4 / $16.4)

Only 6, but **the dearest per event** ($2.7 a window; two of the turns cost more than $1.00 on their own). Seats: e01-lead (3), finance-orch, fli-advisor, bruce-boss. The wave-4 loss events (SYNTHESIS fix 11) are the same family; I found no new "told David something false" case beyond those.

- `dacbdfdc`, 3 Dec 17:07, e01-lead (turn $1.92): "We cleared away a lot of the session. I don't know why. I've done a reboot, and it looks compacted. What do you know about what we've been talking about, and who are you advising?"
- `dacbdfdc`, 4 Dec 14:38, e01-lead (turn $1.08): "Don't remember where we got to".
- `1b359c55`, 8 Dec 20:11, e01-lead@videos (turn $1.07): "Oh why did we restore? Or do a compact? Was the session too big? Do we have a plan? Do we understand our plan?"

Related but not counted here (it is about policy, not a lost fact): 14 Dec 04:07, bruce-boss: "...it seems that you're compacting way too quickly now. I don't know whether we've gone in the wrong direction with compaction."

### 2.8 Acted without a go (8; $2.3 / $5.2)

- `10c7e3b1`, 9 Dec 14:50, bruce-boss: "When did that ChatGPT via Captains Log start happening? I thought you only did it on demand... Since when did it become an automated system?" (He then ordered the watcher removed, 9 Dec 14:52.)
- `10c7e3b1`, 9 Dec 11:05, bruce-boss: "When we do the payroll video, that's for me to do to work myself. That's why it was a bit problematic that agents had gone off and done it." (This is now memory `feedback-video-launch-is-davids-to-drive`, born the same day.)
- `1cafcd6d`, 14 Dec 10:58, fli-advisor@exec: "You seem to be running a whole lot of shit without talking to me".

### 2.9 Other: product screens (40; $19.9 / $52.9)

Not agent faults, but they eat sessions. E01 sessions dominate (15 of 40). Example: `dacbdfdc`, 6 Dec 10:12, e01-lead: "I'm having a horrible day. Fucking fix my day... Teletubby doesn't work and the prompter doesn't allow me to edit." And `87233701`, 13 Dec 10:43: "Absolutely horrible screen... this is about the fucking fiftieth time I've tried to improve my life."

---

## 3. Which standing rules recur, and why

A "recur" means David corrected the **same written rule** on several days. Rule dates come from `git log -S` on `CLAUDE-PREFERENCES.md` and the memory files' file creation dates.

| Rule (where it lives)                                                                                     | Violations           | Days                          | Written                 | Still violated after it was written?                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------- | -------------------- | ----------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Anything David reads is a presentation** (CLAUDE-PREFERENCES, committed 1 Dec 11:27)                    | **8** ($5.3 / $10.2) | 1, 2, 3, 8 (twice), 9, 11 Dec | 1 Dec                   | **Yes: 6 of 8 are after it** (2 Dec, 3 Dec, 8 Dec x2, 9 Dec, 11 Dec); the first two (1 Dec 09:45 and 11:24) are what caused the rule. 9 Dec: "This third or fourth time you've made this mistake, please stop doing it"                                                |
| **Never hand him a step you could run** (CLAUDE-PREFERENCES, 2 Nov)                                       | 4                    | 14 Dec                        | 2 Nov                   | Yes, all four on 14 Dec ("I think I asked you five times to run that for me")                                                                                                                                                                                          |
| **Decisions go in an artefact he can answer**                                                             | 3 ($2.5 / $6.9)      | 3, 6 Dec                      | before 1 Dec (INFERRED) | Yes                                                                                                                                                                                                                                                                    |
| **Close finished sessions / clean up** (memory, 27 Nov)                                                   | 3                    | 3, 5 Dec                      | 27 Nov                  | Yes                                                                                                                                                                                                                                                                    |
| **Say where to look: breadcrumb; questions to phone/deck** (CLAUDE-PREFERENCES 3 Dec 07:12; memory 7 Dec) | 3                    | 7, 13 Dec                     | 3 Dec                   | Yes: 13 Dec 10:20 "Why the fuck do you guys keep forcing me to go and find Windows, which is like looking for needles in a haystack"                                                                                                                                   |
| **Open it, give the URL** (CLAUDE-PREFERENCES "Handing over")                                             | 2                    | 8, 14 Dec                     | before                  | Yes                                                                                                                                                                                                                                                                    |
| **Open pages / do the work on the Mac David is at, not the M2** (committed 3 Dec 17:39)                   | 2                    | 3 Dec                         | 3 Dec                   | David's complaint at 17:39 **is** the trigger; the same seat repeated it 30 minutes later (18:09, 18:11) **INFERRED: a running seat does not reload a file edited mid-session**                                                                                        |
| **One item / one question at a time** (CLAUDE-PREFERENCES "one question at a time")                       | 2                    | 4, 8 Dec                      | Aug                     | Yes: 8 Dec "40 questions with 20 answers per bloody thing"                                                                                                                                                                                                             |
| **Lead with a take, never bounce a question** (Swagger, since June)                                       | 2                    | 11, 14 Dec                    | 16 Jun                  | Yes, 14 Dec 18:25                                                                                                                                                                                                                                                      |
| **Delegate to the owning lead; REA means REA** (memory 21 Nov, 8 Dec)                                     | 2                    | 8, 9 Dec                      | 21 Nov                  | Yes                                                                                                                                                                                                                                                                    |
| **Story is a layer on an explainer** (visual-brief)                                                       | 2                    | 4, 8 Dec                      | 4 Dec relayed           | Yes, 8 Dec                                                                                                                                                                                                                                                             |
| Single hits                                                                                               | 1 each               |                               |                         | Stream Decks are not light devices (memory 11 Dec, hit 11 Dec); story angles give 3-4 (memory 12 Dec, hit 12 Dec); Fable gates (memory 17 Nov, hit 7 Dec); `--permission-mode auto` (9 Dec: seats came up "accept edits"); hand-filled forms (4 Dec); use rigs (1 Dec) |

### Why they recur: where the rule lives versus where the decision happens (INFERRED, not tested)

1. **The rule is in a 16 KB always-loaded file, the decision is in the middle of a long turn.** `CLAUDE-PREFERENCES.md` is about 16,000 characters with dozens of rules; the presentation rule is one bullet among them. The 8 Dec worker note and the 14 Dec diet are cutting exactly this file. A rule that is "in context" is not the same as a rule that is "in front of the model when it picks a format".
2. **Rules that need a choice at the moment of output have no check at that moment.** "Make it a presentation" and "one question at a time" are decisions made while writing the reply. Nothing stops a plain page or a five-question list leaving the seat. (The brains `CLAUDE.md` says a brain file has no firing mechanism, `fires_via: none`; the preferences file is in the same position **INFERRED**.)
3. **The same rule is broken by different seats, so a fix in one seat's STATE does not reach the next.** The presentation rule was broken by e01-lead, exec-coord, bruce-boss, ndi-studio and an unnamed session. David: "Don't know why I keep getting these from different agents" (1 Dec).
4. **Rules written mid-session do not reach seats already running.** The open-pages rule was committed at 17:39 and the exec-coord seat broke it at 18:09 and 18:11. (INFERRED from timing; I did not read the seat's loaded context.)
5. **Helpers and workers start without the file.** `sesh:lean-worker` loads no CLAUDE.md by design (SYNTHESIS fix 10), so any rule that matters to a worker must be in its prompt. I did not measure how many of the 253 moments came from workers; David types into seats, so almost none.

Cross-check: on 12 Dec 22:09 David typed to Bruce that the new analysis skill should look for "friction or frustration from the user, David, because that's often something to look out for as well... one of the most important things". That is the same gap this wave measures.

---

## 4. Rankings

Agent-behaviour classes only (class 9 left out).

| Rank | By repeat count           |     | By window dollars (upper bound) |       |
| ---- | ------------------------- | --- | ------------------------------- | ----- |
| 1    | Wrong assumption          | 47  | Ignored a standing rule         | $44.2 |
| 2    | Ignored a standing rule   | 43  | Reported done but was not       | $39.1 |
| 3    | Too verbose / jargon      | 33  | Wrong assumption                | $34.0 |
| 4    | Reported done but was not | 30  | Too verbose / jargon            | $25.2 |
| 5    | Asked again               | 24  | Stopped too early               | $21.8 |

Not in the top 5 but worth noting: lost context is only 6 events but $16.4, the highest per event. Ranked by **single rule**: presentation default (8 hits, $10.2), "never hand him a step you could run" (4), then breadcrumb, session cleanup and decisions-in-an-artefact (3 each).

Per seat (213 behaviour moments): **bruce-boss 69**, exec-coord 50, e01-lead 21, fli-advisor 19, captains-log-orch 7, finance-orch 7, voz-lead 7. Bruce and exec-coord are David's two front doors, so a high count there is partly volume (INFERRED: they received most of his typing: 534 and 433 of the human turns before filtering).

---

## 5. Relayed corrections (David's words through Bruce or Sage)

12 distinct, de-duplicated (Bruce sent the same note to up to ten seats, so I counted each once; turn cost of the receiving turn, one copy):

| Date (Thai)  | Relayed by to                | Class            | What                                                                                                                                      | Turn $ |
| ------------ | ---------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1 Dec 09:56  | e01-lead to Bruce (relay)    | Rule             | "David's correction for your brief template: not 'a presentation every time'..." (a **softening** of the presentation rule, not a breach) | 0.21   |
| 3 Dec 17:21  | Bruce to flivideo-orch       | Other (stall)    | "your builder sat idle since 17:15 on a question (which browser). David is angry about the wait"                                          | 0.09   |
| 4 Dec 10:15  | Bruce to captains-log-orch   | Reported done    | "David is angry that captures aren't being processed... 'it's not the first time this has been failing'"                                  | 0.35   |
| 4 Dec 18:14  | Bruce to captains-log-orch   | Rule             | "B861 REDO, David is unhappy: the Guy deck is a step list in costume, no angle, no real story" (story-on-explainer rule)                  | 0.13   |
| 5 Dec 18:20  | Bruce to captains-log-orch   | Asked again      | "6 Dec must NOT pull 'still-open items'... David ruled out ('a new day is a new day')"                                                    | 0.14   |
| 6 Dec 14:30  | e01-lead to flivideo-orch    | Other (stall)    | "David is angry the agent cut sat 16 min on an unanswered question and nobody told him"                                                   | 1.13   |
| 7 Dec 18:44  | Bruce to flivideo-orch       | Reported done    | "elgato-studio (Send-to-Prompter part first; David was angry at 18:45)"                                                                   | 0.07   |
| 11 Dec 10:17 | Bruce to superrig-orch       | Rule             | "David is angry about the layout fix... panes titled 't141'... RULE: every pane shows the SEAT NAME"                                      | 1.59   |
| 13 Dec 20:18 | Kadie via Bruce              | Wrong assumption | "David's correction: the fork is OPTIONAL, so prompts that don't need one aren't a point against it"                                      | 0.85   |
| 13 Dec 21:05 | Sage to Bruce                | Rule             | "relaunching seats through OpenRead, that's what I'm trying to do every bloody time"                                                      | 0.6    |
| 14 Dec 18:47 | fli-advisor to fli-developer | Wrong assumption | "David corrected my demo-mode idea. He wants a PLAYABLE TIMELINE... not a spin"                                                           | 0.12   |
| 14 Dec 19:17 | fli-advisor to fli-developer | Wrong assumption | FliChat made a NEW variant instead of updating (v1 to v2)                                                                                 | 0.87   |

Another 7 relayed items are screen complaints logged in the E02 friction log (13-14 Dec, "keyword research not visible", "promote it with use", "no sound on the River map"); they are class 9. The relayed set is small because most of David's input reaches seats through his typing into bruce-boss, which I counted as direct.

---

## 6. Did the 8 Dec burn fixes or the 14 Dec diet change the rate?

Measure: corrections per 100 of David's typed turns, and the share of turns containing swearing or "I don't understand / I'm confused / what do you mean". Same filter on every day (the filter does not know the date).

| Period                                | Typed turns | Labelled behaviour corrections / 100 | Swearing % | "Don't understand" % |
| ------------------------------------- | ----------- | ------------------------------------ | ---------- | -------------------- |
| 1-7 Dec (before)                      | 863         | **12.3**                             | 3.6        | 5.4                  |
| 8-13 Dec (after the 8 Dec burn fixes) | 735         | **10.2**                             | 4.4        | 4.8                  |
| of which 8-11 Dec                     | 551         | 9.1 (all labels)                     | 4.4        | 4.7                  |
| of which 12-13 Dec (Sonnet default)   | 184         | 14.1 (all labels)                    | 4.3        | 4.9                  |
| 14 Dec (partial, to 21:20)            | 183         | **17.5**                             | **8.2**    | 6.0                  |

By class, per period (1-7 / 8-13 / 14 Dec): rule 19 / 18 / 6; wrong assumption 22 / 17 / 8; verbose 21 / 9 / 3; reported-done 18 / 8 / 4; asked-again 14 / 8 / 2; stopped-early 8 / 6 / 8; lost-context 2 / 4 / 0; no-go 2 / 5 / 1.

What I can and cannot say:

- **8 Dec burn fixes: no measurable change in David's frustration (INFERRED).** The drop from 12.3 to 10.2 is smaller than the day-to-day swing (4 to 32 labelled moments a day), and swearing went up. David's own 8 Dec 20:29 message shows the burn fixes were, for him, the cause of fury rather than the cure: "Why are the leads so much bigger?... I'm absolutely fucking fuming".
- **Fewer asked-again and verbose complaints after 8 Dec** (21 to 9 and 14 to 8, on 735 versus 863 turns). That is the only class with a clear fall. I cannot tie it to a fix.
- **Stopped-early went up** (8 / 6 / 8 per period, far higher per turn on 14 Dec). Cost-saving instructions ("no more automated work", stop-all-work hold on 14 Dec) plausibly cause seats to stop and wait. **INFERRED.** On 9 Dec 04:14 David himself drew the line: "There are some things that are allowed to happen ahead of token burn issues, such as work that must be done today."
- **The 14 Dec worst day is the restore/compaction day.** The label count that day is 32 and swearing 15 times in 183 turns. Many of the 14 Dec complaints are about restore commands, USB ports, FliChat screens and demos; **not all are the diet's fault**.
- **The 14 Dec 20:30 diet cannot be judged.** The note says it landed at 20:30 Thai; I have one typed turn after that time (it is 21:2x as I write). Re-run on 15 Dec.

---

## 7. Proposals (none applied)

Cheapest first. Each says where the decision happens, not only where the rule lives.

1. **Put a one-line "output check" at the place of output, not in the big file.** For the five rules that account for most hits (presentation, hands-on steps, one question, breadcrumb, open-it), add a 5-line "Before you send" block to the seats' end-of-turn Stop hook text (Stop hooks already force a STATE write; SYNTHESIS fix 11 used the same place). Owner: hooks-orch. This adds tokens, so size it first (about 300 characters).
2. **Make the presentation rule a check, not a hope.** The artifact publish path can refuse (or warn on) a page whose first 200 bytes lack the deck player. Owner: skills-orch for `canvas:visual-brief`. This matches the `fires_via: check` mechanism the brains already describe as stronger than `context`.
3. **Count David's corrections as a tracked number.** This wave is a one-off; the "David's frustration first" step in the `sesh:session-analysis` brief skills-orch received on 12 Dec (an AngelEye-based nightly) could run this same filter. Owner: skills-orch.
4. **Add the correction rate to Sage's daily digest**, so the 14 Dec number (17.5 per 100) is seen the same day. Owner: Sage.
5. **For rules written mid-day, push to running seats.** A rule committed at 17:39 and broken by the same seat at 18:09 means long-lived seats need a "new rule" nudge (one short rig send) or a fresh start (the 230k rule does that for big seats only). Owner: ops-orch or superrig-orch.
6. **Stop the "which one do you mean" bounce.** On 14 Dec 18:25 Bruce asked David a five-option question David had no context for. The Swagger rule says pick a course. Owner: bruce-boss own STATE.

David's yes is needed only for 1 and 2 (they change what every seat prints or what the publish tool accepts).

---

## 8. Gaps, and what these checks do not establish

- **I read 673 of about 2,000 candidate typed turns** (those matching a correction/frustration word list), then labelled 253 of them by hand. Polite corrections ("Actually let's do it the other way") that use none of the words were **not read**. The true count is higher. The rate comparison in section 6 holds only if the miss rate is steady across days, which I cannot show.
- **One labeller (me).** Class boundaries are judgement calls: "wrong assumption" versus "asked again", "reported done" versus "stopped early". Counts could move by 15-20% with another reader; the order of the top classes might shift.
- **Dollars are an upper bound and a lower bound at once.** Turn cost counts only the main-thread calls on the seat David typed into (helper calls are in separate files and were **not** costed); the fix window includes unrelated follow-on turns. Neither is "the cost of the mistake". No transcript marks "fixed".
- **M4 only.** M2 transcripts (David's M2 sessions, including the 6-7 Dec audit burst) were not read. Roamy not read.
- **Voice dictation.** Many messages look dictated (odd words: "OpenRead", "Juett", "Dana", "Tev"). I did not correct for transcription errors, which can look like David being unclear when he was not.
- **Messages over 1,500 characters were skipped**, as were pasted prompts and relays that start with "You are..." or "Read...". A long frustrated message with a paste would be missed.
- **Times are Thai.** The session dates and quotes were converted from UTC; the rule-commit times from `git log` are already +0700.
- **Rule-written dates** come from git (CLAUDE-PREFERENCES) and file creation dates (memory). A memory file's creation date can be later than when David first said the rule; the "still violated after it was written" column can therefore over-state.
- **I did not read the loaded context of any seat**, so the "why they recur" section is a reading of timing and counts, not a test. INFERRED throughout.
- **Another worker wrote files into the shared scratchpad folder I first used** (`.../scratchpad/w10/`); I noticed my cache file had been overwritten, rebuilt everything in a separate folder, and re-checked five message indices against my earlier reading before using any number. No file outside this wave file was touched.
- 14 Dec is partial to about 21:20 Thai.

## 9. Method (so someone else can re-run it)

1. Walk `~/.claude/projects/*/*.jsonl` (8,803 files, those changed since 1 Dec); main thread only (`isSidechain` skipped).
2. Classify each user turn with `classify_user` from `/Users/davidcruwys/dev/appyrigs/rigs/cost-per-job/bin/cost_per_job.py`; keep kind `human`; drop watchdog, advisor-status, "Since your last turn", slash-command and prompt-template turns (7,780 turns in window, 2,649 `human`, 2,000 after filtering).
3. Candidates: correction/frustration word list, under 1,500 characters (673). Read all of them. Labelled by hand into the nine classes.
4. Cost: Sage's `cost_of` and price table on each turn's assistant calls (de-duplicated by message id). Fix window = that turn plus the next two in the same session.
5. Relays: rig messages mentioning David with an anger/correction/friction word (50 distinct, 12 kept).
6. Rule dates: `git log -S` on `/Users/davidcruwys/dev/ad/brains/CLAUDE-PREFERENCES.md`; memory file creation times.

Scripts were run from a scratch folder and are not kept; the method above reproduces them.

---

**Your move (David):** nothing is urgent. Decide whether proposals 1 and 2 (an end-of-turn check; a publish check for decks) are worth their small token cost; 3-6 need no yes. Sage and Duet audit this in the morning.
