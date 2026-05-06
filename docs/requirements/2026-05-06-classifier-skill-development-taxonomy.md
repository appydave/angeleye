---
id: req-2026-05-06-classifier-skill-development-taxonomy
title: Classifier — add skill.development to taxonomy or remap heuristic
category: classifier
status: open
created_at: 2026-05-06T15:47:00.000Z
evidence_sessions:
  - 5e001236-0000-4000-8000-000000001236
---

## Proposed Change

Either (A) add `skill.development` to the taxonomy in `references/taxonomy.md` with a clear signal definition, or (B) remap the heuristic in `classifier.service.ts` to an existing taxonomy entry when it fires on sessions that are more accurately classified as `knowledge.methodology_design` or `build.prompt_engineering`.

## Why

The enrichment loop encountered `skill.development` as a heuristic value for session `5e001236` but it has no entry in the taxonomy. The session was exploratory questions about managing an upstream dependency — a methodology design conversation, not a skill-building session. The LLM overrode it to `knowledge.methodology_design`.

If `skill.development` is intentional (sessions specifically about developing/improving a skill file), it overlaps heavily with `build.prompt_engineering`. Clarifying the distinction or consolidating them would reduce classification ambiguity.

## Evidence

| Session                                | Observation                                                                                                                                   |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `5e001236-0000-4000-8000-000000001236` | Heuristic = `skill.development`, trigger = `upstream-refresh`. Process questions only. LLM classified as `knowledge.methodology_design` 0.65. |

## Acceptance Criteria

- [ ] `skill.development` either appears in the taxonomy with a signal definition distinct from `build.prompt_engineering`, or the classifier is updated to map it to the closest existing subtype
- [ ] If kept as a distinct subtype, the signal pattern is documented so the enrichment loop can use it for classification
