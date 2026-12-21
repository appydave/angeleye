# Watchers

Spec: `docs/requirements/watchers-first-three.md` (v2). Built 20 Dec 2026. Code: `server/src/services/watchers/`.

## Flow

hook -> `writeEvent` -> `observe()` (own queue, not awaited) -> who-typed / free gate -> `claude -p --model haiku`
(subscription, no API key) -> run log -> finding -> Watchers view, `/api/watchers/*`, MCP `list_findings`.

## Files (`~/.claude/angeleye/`)

| File                                                       | Holds                                                                                           |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `watchers.json`                                            | settings and machine switch; seeded once, then yours. `POST /api/watchers/reload` after editing |
| `watchers/findings.jsonl`                                  | findings, marks, missed catches (append only, latest wins)                                      |
| `watchers/runs-DATE.jsonl`                                 | one row per ask or skip; the daily caps are counted from it                                     |
| `watchers/promises.jsonl`                                  | promises with a stable id and state `open/kept/broken/dropped`                                  |
| `watchers/dry-run-DATE.md`, `weekly-*.json`, `review-*.md` | reports                                                                                         |

Promises for a to-do or kanban system: `GET /api/watchers/promises?state=open`, `PATCH /api/watchers/promises/:id {state,note}`.

## Commands

- `npm run watchers:dry-run -- YYYY-MM-DD [--gates-only] [--store]` replays a day; never calls a sink.
- `npm run watchers:weekly` writes per-watcher scores and the review list (scheduling: appy-developer).

## Where the build differs from the spec

- Watchers ship in `live` with push off (the two-week trial), not `dry_run`: the view needs findings.
- No Captain's Log sink (David, 20 Dec). Video ideas stay as findings; `content-calendar` is a future target.
- PII flags `email`, `ipv4`, `generic_secret`, `generic_base64_secret` are redacted, not a reason to skip
  (`ignore_pii_flags`). Skipping them dropped the 22 longest sessions on 20 Dec.
- W3 uses one call per session (the subscription has no batch API).
- Model timeout is 20 s, not 8 s: a `claude -p` call includes process start.
- A paste with no typed words is judged unless it looks like a seat message.
- Promise gate is future tense with offers removed (32% pass on 20 Dec turns).
- "Acted on a non-go" counts edits and changing shell commands only.
- Examples sit inside each prompt file; there is no separate `examples_file`, and marked rows are exported to
  `marked-fixtures.jsonl` without session text (turning them into tests is manual).
- The review deck is a markdown list, not a published deck.

## Noise fixes (22 Dec 2026)

Measured on the live store: done-no-proof was about 69% false (45 of 65). 30 rows were one Sage note, printed as JSON by Sage's own `claude -p` sessions and re-read as an agent claim; the rest are mostly status or progress messages judged as claims.

- **Quoted notes skipped** (`quotedNote` in `rules.ts`): a message that is a JSON payload, a relayed `From:` message, a pasted block, a Sage note or a quoted block is not the agent's own claim, so done-no-proof and promise-made never judge it. The run row says `quoted note: <reason>`.
- **One flag, one finding** (`dedupe.ts`): findings carry `text_key` (fingerprint of the normalised message) and `msg_len`. Same watcher + same session + same text is one flag; the same text of 200+ characters is one flag across sessions. New repeats are not written (run row `sink_status: duplicate`). Old rows are folded on read (`GET /api/watchers/findings` returns `raw_total`, `duplicates_folded`, `quoted_notes_hidden`), the store is untouched.
- **Seat name** (`seatName`): when the project would show as `brains`, the seat is the most common `OPENRIG_SESSION_NAME=<seat>` in the session's own shell commands (at least 2 hits). A session can sit in two files (live + archive), so `allSessionEvents` reads both. Unrecoverable sessions keep `brains`.
- **Promises close** (`promises-close.ts`, `POST /api/watchers/promises/close`, `npm run watchers:close-promises`, and the weekly run): free rules, no model. Due = `tomorrow` end of the next local day, anything else 24 h. Due + a segment of the seat's STATE.md, `fix-watch.md` or a later turn holding 60% of the promise's key words and a done word = `kept`; no evidence a day after due = `broken`. The weekly report has `promises: {due, kept, rate}`.
- **Alert**: frustration-go findings scoring 4 or more get `alert: true`; the Watchers view lists unmarked ones at the top. Push stays off.

## done-no-proof pre-gate (22 Dec)

`doneStatusGate` (rules.ts) runs before Haiku and on the read side. It strips non-claims (conditional "when X is done", partial counts "9 of 16 done", negated/nothing-yet, started/queued/pending/in-progress, scare quotes, hand-off DONE nouns) and skips the message if no done word is left. A message that names its own proof ("I checked the screenshots", "58 passed", commit sha) is `proved`. Old rows it would have skipped are hidden on read; the store is untouched.
