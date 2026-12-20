# Watchers

Spec: `docs/requirements/watchers-first-three.md` (v2). Built 20 Dec 2026. Code: `server/src/services/watchers/`.

## Flow

hook -> `writeEvent` -> `observe()` (own queue, not awaited) -> who-typed / free gate -> `claude -p --model haiku`
(subscription, no API key) -> run log -> finding -> Watchers view, `/api/watchers/*`, MCP `list_findings`.

## Files (`~/.claude/angeleye/`)

| File | Holds |
| --- | --- |
| `watchers.json` | settings and machine switch; seeded once, then yours. `POST /api/watchers/reload` after editing |
| `watchers/findings.jsonl` | findings, marks, missed catches (append only, latest wins) |
| `watchers/runs-DATE.jsonl` | one row per ask or skip; the daily caps are counted from it |
| `watchers/promises.jsonl` | promises with a stable id and state `open/kept/broken/dropped` |
| `watchers/dry-run-DATE.md`, `weekly-*.json`, `review-*.md` | reports |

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
