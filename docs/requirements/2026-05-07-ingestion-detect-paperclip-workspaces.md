---
id: req-2026-05-07-ingestion-detect-paperclip-workspaces
title: Ingestion — detect Paperclip workspace sessions and tag them correctly
category: ingestion
status: open
created_at: 2026-05-07T07:50:00.000Z
evidence_sessions:
  - 5e0012aa-0000-4000-8000-0000000012aa
  - 5e001b1c-0000-4000-8000-000000001b1c
  - 5e001b8b-0000-4000-8000-000000001b8b
  - 5f000004
  - 5f000011
  - 5f000003
  - 5f000001
  - 5f000008
---

## Proposed Change

In `server/src/routes/hooks.ts` at the `session_start` handler (and in any classifier service that derives `project` from `cwd`), add explicit detection for Paperclip workspaces:

```ts
const PAPERCLIP_WORKSPACE_RE = /\/\.paperclip\/instances\/[^/]+\/workspaces\/[a-f0-9-]{36}\/?$/i;

if (cwd && PAPERCLIP_WORKSPACE_RE.test(cwd)) {
  // Paperclip-hosted Claude session — not direct user work
  registryUpdate.session_kind = 'subprocess'; // platform-hosted
  registryUpdate.project = 'paperclip'; // canonical name, not the UUID
  // Optionally: registryUpdate.is_junk = true if these are autonomous platform runs
}
```

Apply the same rule to the `project` derivation in `registry.service.ts` so the project name doesn't become a UUID.

## Why

8 sessions in the corpus have `session_kind === 'main'` and a `project` field that is a UUID like `5e001f62-0000-4000-8000-000000001f62`. All 8 are Paperclip-hosted sessions running in workspaces under `~/.paperclip/instances/default/workspaces/<uuid>/`. They're escaping the subagent/subprocess filter and entering the main enrichment queue.

These sessions:

- Pollute the AngelEye UI with UUID "projects" that don't represent real user work
- Skew project velocity analytics (3 distinct workspace UUIDs appearing as 3 different "projects")
- Waste enrichment LLM cycles when they should be filtered or grouped under a `paperclip` umbrella

This is the first concrete escape pattern surfaced by the new escapes ledger.

## Evidence

| session_id                             | project (UUID)                       | project_dir                                                                                       |
| -------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `5e0012aa-0000-4000-8000-0000000012aa` | 5e001f62-0000-4000-8000-000000001f62 | `/Users/davidcruwys/.paperclip/instances/default/workspaces/5e001f62-0000-4000-8000-000000001f62` |
| `5e001b1c-0000-4000-8000-000000001b1c` | 5e0015e0-0000-4000-8000-0000000015e0 | `/Users/davidcruwys/.paperclip/instances/default/workspaces/5e0015e0-0000-4000-8000-0000000015e0` |
| `5e001b8b-0000-4000-8000-000000001b8b` | 5e000d07-0000-4000-8000-000000000d07 | `/Users/davidcruwys/.paperclip/instances/default/workspaces/5e000d07-0000-4000-8000-000000000d07` |
| Plus 5 more                            | (3 distinct workspace UUIDs total)   | (same Paperclip path pattern)                                                                     |

Escape category E1: UUID project (Paperclip workspace leak).

Detection rule (deterministic, re-runnable): scan all sessions where `session_kind === 'main'` and `project` matches `^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$`.

## Acceptance Criteria

- [ ] `hooks.ts` (and `registry.service.ts` project-derivation) detects `/.paperclip/instances/*/workspaces/<uuid>` paths
- [ ] When detected, sets `session_kind: 'subprocess'` and `project: 'paperclip'`
- [ ] Backfill endpoint or one-off script applies the same rule retroactively to the existing 8 sessions
- [ ] After backfill, the E1 escape count in the escapes ledger drops to 0
- [ ] The enrichment loop's escape detection (per-batch) keeps watching for new instances appearing — quick alert if Paperclip starts using a new path pattern
