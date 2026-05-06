---
id: req-2026-05-07-schema-has-scheduling-setup-predicate
title: Add has_scheduling_setup predicate (≥3 CronCreate tool calls)
category: schema
status: open
created_at: 2026-05-07T00:45:00.000Z
evidence_sessions:
  - 5e000df6-0000-4000-8000-000000000df6
---

## Proposed Change

Add `has_scheduling_setup: boolean` to `RegistryEntry` in `shared/src/types.ts`. Set `true` during ingestion when a session has ≥ 3 `CronCreate` tool calls.

This is purely a predicate addition — no taxonomy change. Sessions that build automation infrastructure get a queryable flag.

## Why

Session `5e000df6` (a campaign session) made 19 `CronCreate` calls, setting up scheduled automation as part of the work. That's a recognisable pattern: the session's _purpose_ is varied (it's a campaign, a build, sometimes orientation), but the _characteristic_ of "I built scheduled jobs in this session" is consistent and queryable.

A predicate lets you ask "show me sessions where I configured automation" without polluting the subtype taxonomy.

## Evidence

| Session                                | Observation                                                                                                                              |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `5e000df6-0000-4000-8000-000000000df6` | 598 events, classified as `build.campaign` . 19 CronCreate calls within the session. Currently no way to surface this from the registry. |

## Acceptance Criteria

- [ ] `has_scheduling_setup: boolean` added to `RegistryEntry` type, defaults `false`
- [ ] Ingestion sets it `true` when ≥ 3 `CronCreate` tool calls observed in session events
- [ ] Field surfaced in `/api/sessions` response
- [ ] No taxonomy change — subtype classification unaffected
- [ ] Existing v1 enrichments not retroactively reclassified
