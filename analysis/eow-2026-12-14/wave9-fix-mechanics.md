---
type: analysis
title: 'EOW wave 9: the exact mechanism behind each proposed cost fix (proposals only)'
description: 'For each of the 11 fixes in SYNTHESIS.md: does the mechanism exist, the exact diff, how to verify, risk, owner. Primary sources only: Claude Code docs, the installed CLI (2.1.346), local config read-only, OpenRig 0.7.32. Includes scratch-run measurements with claude -p. Nothing was changed.'
tags: [analysis-campaign, eow-burn, mechanics, cost-fixes]
created: 2026-12-14
function: content
---

# Wave 9: do the fixes actually work, and exactly how

Written 14 Dec 2026 (about 21:30 Thai) by an ops-orch worker on the M4 (`mac-mini-m4`). Reader: David, then Sage and Duet. **Proposals only: no settings, config, CLAUDE.md, skill, agent or plugin file was changed.** Parent: [SYNTHESIS.md](./SYNTHESIS.md) section 3; floor detail in [wave5-startup-floor.md](./wave5-startup-floor.md).

## 1. Verdict first

| Fix (SYNTHESIS #)                                                                    | Mechanism exists?                                               | Short answer                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 6a Remove built-in tools (ReportFindings, Workflow, ScheduleWakeup, AskUserQuestion) | **YES, documented and measured**                                | `permissions.deny` bare name drops the tool. Scratch run: 3 tools gone from the tool list, about 3.7-4.7k fewer tokens on the first call.                                                                                                                                                                                                              |
| 6b Hide built-in skills                                                              | **YES, documented and measured**                                | `skillOverrides: {"<name>":"off"}` works on bundled skills (312 to 309 skills when 3 were set off). Wave 5's "untested" is now tested. One catch below on token savings.                                                                                                                                                                               |
| 5 / 4 Defer or turn off MCP servers                                                  | **YES, but by three different keys, and the obvious one fails** | Project `.mcp.json` server (context7): `disabledMcpjsonServers` works (-3.5k). claude.ai connectors: `ENABLE_CLAUDEAI_MCP_SERVERS=false` works (all or nothing, -4.1k); per-project `disabledMcpServers` lives in `~/.claude.json` and works (David's brains entry already shows vidIQ `disabled`); the same key in a `settings.json` did **nothing**. |
| claude-artifacts "always loaded"                                                     | **UNCLEAR, cannot be set from config I can see**                | It never appears in `claude -p` sessions at all (host-provided in the interactive app). `alwaysLoad: false` is documented only for servers in an MCP config. Needs the owner of the launch to look.                                                                                                                                                    |
| Deny drops a server's instruction block?                                             | **NO (measured, single runs)**                                  | Deny removed context7's tools but the 0.6k instruction block stayed; disabling the server removed both.                                                                                                                                                                                                                                                |
| 4 Subagent `model:` frontmatter                                                      | **YES, documented and measured**                                | Inline agent with `model: haiku` ran on haiku. `sesh:lean-worker` has no `model:` line today (inherits).                                                                                                                                                                                                                                               |
| 1, 2, 3 Compaction and fresh-start                                                   | **Partly exists**                                               | The 62% managed trigger is already live. The 230k rule is a Stop hook reading a JSON file. An idle-time trigger does **not** exist; it must be built.                                                                                                                                                                                                  |
| 7, 8, 9, 10, 11                                                                      | Plain file edits                                                | No unknown mechanics except that `quiet-acks` is already global and marker-gated.                                                                                                                                                                                                                                                                      |

**Impossible or not provable here:** (a) setting claude-artifacts deferred from config (no config entry exists, see 5.4); (b) measuring the connector instruction blocks cleanly (see 6, noise); (c) interactive-session numbers: all measurements are `claude -p` on Sonnet, which has a different built-in tool set (no `AskUserQuestion` in the list).

## 2. Sources and method

- **Official docs** via the `claude-code-guide` agent, fetched 14 Dec 2026: `https://code.claude.com/docs/en/` pages `permissions.md`, `skills.md`, `mcp.md`, `sub-agents.md`, `settings-reference.md`, `env-vars.md`, `model-config.md`, `prompt-caching.md`. Quotes below are from that fetch. Where the agent reported a page truncated, I say so.
- **Installed CLI**: Claude Code 2.1.346, `claude --help` (flags `--settings`, `--disallowedTools`, `--agents`, `--mcp-config`, `--strict-mcp-config`).
- **Local config, read only**: `~/.claude/settings.json` (keys only, plus `permissions`, `skillOverrides`, `env`), `/Users/davidcruwys/dev/ad/brains/.claude/settings*.json`, `/Users/davidcruwys/dev/ad/brains/.mcp.json` (server names and types only), `~/.claude.json` (`projects.*.disabledMcpServers`, `mcpServers` only; no oauth or token fields read), `~/.openrig/config.json`, `rig config`, `rig --help` (0.7.32).
- **Scratch measurements**: `claude -p "Reply with the single word ok." --model sonnet --no-session-persistence --output-format json|stream-json`, settings supplied inline with `--settings '<json>'` so **no file was edited**. "Total" = `input_tokens + cache_read + cache_creation` on the call. Noise: the same command repeated gave 34,677 / 34,717 (scratch dir) and 47,734 / 47,734 / 46,789 / 46,605 (brains dir, MCP servers connect asynchronously). **Treat differences under about 1.2k as noise.** Raw files: `/private/tmp/claude-501/s/940608327270/scratchpad/t/` (scratch, will go away).

## 3. Fix 6a: remove built-in tool schemas (ReportFindings, AskUserQuestion, Workflow, ScheduleWakeup)

- **Exists?** **Yes.** Docs, `permissions.md`: "A bare tool name like `Bash` removes the tool from Claude's context entirely, so Claude never sees it." Glob form also works. Only `EndConversation` is exempt.
- **Doc caveat, `prompt-caching.md`:** "When tool search is active, which is the default on supported models, the request's tool definitions don't change and the cached prefix survives. When tool search is unavailable or disabled, Claude Code removes the definition from the next request." Read plainly: with tool search on, the doc says definitions stay in the request. My measurement says otherwise for these tools (below), so trust the measurement for these four, and re-check on a real seat.
- **Measured (scratch dir, Sonnet, `-p`):**

| Run                                                                        | Tools in init list                                  | Total first-call tokens  |
| -------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------ |
| baseline (x3)                                                              | 44 (incl. ReportFindings, ScheduleWakeup, Workflow) | 34,717 / 34,677 / 34,677 |
| `--disallowedTools AskUserQuestion ReportFindings Workflow ScheduleWakeup` | 3 fewer                                             | 31,026 (-3.7k)           |
| `--settings '{"permissions":{"deny":[same four]}}'`                        | 41                                                  | 30,041 (-4.6k)           |

`AskUserQuestion` is not in the `-p` tool list, so the saving here is about three tools. Wave 5 sized all four at about 6k tokens; the measured 3.7-4.6k is the same order. Interactive seats will also have `AskUserQuestion`.

- **Exact change** (per leader, never global; applies to every leader except fli-developer for Workflow and ScheduleWakeup). Two places that work; prefer the launch-args one so David's own sessions are untouched:

```diff
# Option A: leader launch args (owner superrig-orch). Add to the seat's claude command:
+ --disallowedTools AskUserQuestion ReportFindings Workflow ScheduleWakeup
# fli-developer@exec: use only
+ --disallowedTools AskUserQuestion ReportFindings

# Option B: per-seat-folder settings, e.g. /Users/davidcruwys/dev/ad/brains/openrig/rigs/exec/ops/.claude/settings.json
+ { "permissions": { "deny": ["AskUserQuestion", "ReportFindings", "Workflow", "ScheduleWakeup"] } }
```

Hazard in Option B: the brains project `.claude/settings.local.json` and the user file already have `permissions` blocks; arrays from different scopes **merge** (INFERRED from the settings-precedence doc, not tested here), so a folder file only adds. Also seats whose cwd is `/Users/davidcruwys/dev/ad/brains` all share one `.claude/`, so a file there hits every brains seat and David's own sessions in that folder. Leader folders under `brains/openrig/rigs/exec/<seat>/` are separate.

- **Verify:** start the seat, then `claude`'s first-call total (transcript `usage`: input + cache_read + cache_create on the first assistant message after a Fresh start) against the same seat's previous fresh start, using wave 5's method (the `instructions` attachment boundary). Expect about 3.7k lower on the first call. Quick no-seat check: `claude -p "ok" --settings '{...}' --output-format json` in the seat's folder, compare totals to baseline run twice.
- **Risk:** low-medium: the seat cannot start a Workflow, schedule a wake, or show the picker. A seat that tries gets "tool not found". `ScheduleWakeup`: keep for any seat that self-paces (fli-developer used it 24 times).
- **Owner:** superrig-orch (leader launch args). **David's yes:** yes.

## 4. Fix 6b: hide built-in skills

- **Exists?** **Yes.** Docs, `skills.md`: "Bundled skill: ... set one skill to `"off"` in `skillOverrides` to hide it." Values: `"on"`, `"name-only"`, `"user-invocable-only"`, `"off"`. "Plugin skills are not affected by `skillOverrides`." Separate switch `disableBundledSkills: true` turns off all bundled ones (too blunt: it would also kill `/code-review`, `/loop`, `/schedule`, `/update-config`, which David uses). Scope in the settings index: any settings file.
- **Local evidence:** `~/.claude/settings.json` already has 11 entries set `"off"` (cloudflare, wrangler and others). These are not bundled skills, so by themselves they do not prove bundled ones work.
- **Measured:** init skills list 312 with nothing set; 309 with `dataviz`, `simplify`, `claude-api` set `"off"` (and `dataviz` absent from the list). **Bundled skills do respect it.**
- **Measured token effect: not demonstrated.** Setting 14 names off gave 35,645 against a 34,677 baseline (+1.0k, inside noise). The skill listing is already capped by `skillListingBudgetFraction: 0.005` in the user file, so the listing may be truncated to a budget and removing entries frees room for other entries rather than shrinking the total. **So wave 5's "2.2k tokens saved" is not confirmed; the real saving may be near zero.** Do this one last, and only if a before/after on a real seat shows a drop.
- **Exact change** (David's file, `/Users/davidcruwys/.claude/settings.json`; applies to every session on the Mac including his own):

```diff
   "skillOverrides": {
     "agents-sdk": "off", ... "web-perf": "off",
+    "dataviz": "off", "code-review": "off", "claude-approvals": "off", "schedule": "off",
+    "steward": "off", "ship-local": "off", "run": "off", "computer-use": "off",
+    "plugin-authoring": "off", "keybindings-help": "off", "eval-builder": "off",
+    "fewer-permission-prompts": "off", "simplify": "off", "claude-api": "off"
   }
```

Better: put the same block in the per-leader folder settings so David keeps them.
Note `"off"` also removes them from the `/` menu. `"name-only"` keeps a one-word entry and typing still works for some; `"user-invocable-only"` hides from the model but keeps the `/` menu, which is the safest value for David's typed use.

- **Verify:** as in 3, plus `claude -p ... --output-format stream-json --verbose` and count `skills` in the init message (done here: 312 to 309).
- **Risk:** low-medium: `code-review` and `schedule` are things David does type. Use `user-invocable-only`.
- **Owner:** David's settings file (SYNTHESIS: skill hiding is David's). **David's yes:** yes.

## 5. Fixes 5 and 4 (wave 5 cuts 3, 4, 5): MCP servers

Three different kinds of server, three different switches. Measured in `/Users/davidcruwys/dev/ad/brains` (a leader's folder):

| What                                                                                   | Where it comes from                                     | Switch that works                                                                                                                                 | Measured effect                                                                                                                                                                                         |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| context7, exa, streamdeck                                                              | `/Users/davidcruwys/dev/ad/brains/.mcp.json` (project)  | `disabledMcpjsonServers` (settings)                                                                                                               | context7 gone from the server list; total 44,264 against 47,734 baseline: **-3.5k** (tools plus instructions)                                                                                           |
| claude.ai connectors (Drive, Docs, Wispr, Canva, Krisp, Slack, vidIQ, Gmail, Calendar) | claude.ai account                                       | per-project `disabledMcpServers` in `~/.claude.json`; or env `ENABLE_CLAUDEAI_MCP_SERVERS=false` (all or none); or `deniedMcpServers` in settings | env: server list drops to 4, **-4.1k** (all connectors, including Gmail and Calendar which Bruce and others use). `deniedMcpServers` removed Drive and its 15 tools but the total did not move (see 6). |
| claude-artifacts                                                                       | not in any config I can read; absent from `-p` sessions | unknown                                                                                                                                           | not testable                                                                                                                                                                                            |

### 5.1 context7 (cut 4)

- **Exists? Yes** (measured). Docs, `mcp.md`: `enabledMcpjsonServers` and `disabledMcpjsonServers` "control approval of servers defined in a project's `.mcp.json` file".
- **Trap:** `disabledMcpServers` in a **settings** file did nothing to context7 (still `connected`, total 47,734). That key is for user, plugin and connector servers (and per project in `~/.claude.json`), not `.mcp.json` ones.
- **Exact change** (per-leader folder settings or launch `--settings`; or add the per-project list). Cleanest without touching the shared `.mcp.json`:

```diff
# /Users/davidcruwys/dev/ad/brains/openrig/rigs/exec/<seat>/.claude/settings.json  (one per leader folder)
+ { "disabledMcpjsonServers": ["context7"] }
```

Alternative, if the seat folder is the brains root: `~/.claude.json` project key `"/Users/davidcruwys/dev/ad/brains"` has `"disabledMcpjsonServers": []` today; put `["context7"]` there (David's file, applies to every brains session including his).

- **Alternative `permissions.deny: ["mcp__context7__*"]`:** works for the tools (total 44,823, -2.9k) but keeps the server connected and its instruction block. Use disable, not deny.
- **Verify:** `claude -p "ok" --output-format stream-json --verbose` in the seat folder: `mcp_servers` should lack `context7`; total about 3.5k lower.
- **Risk:** low: leaders lose docs lookups (exa and WebFetch remain). **Owner:** superrig-orch (leader launch settings). **David's yes:** yes (connector set).

### 5.2 claude.ai connectors (cut 5)

- **Exists? Yes**, by per-project list. Docs, `mcp.md`: `disabledMcpServers` "an opt-out list for user-configured servers, plugin servers, ... the claude.ai connectors Claude Code fetches itself" and "When you disable a claude.ai connector with the per-project `/mcp` toggle, Claude Code writes it ... under its display name, for example `claude.ai Slack`." Local proof: `~/.claude.json` `projects["/Users/davidcruwys/dev/ad/brains"].disabledMcpServers = ["codex", "claude.ai vidIQ for Claude"]` and the live init shows vidIQ `'disabled'`.
- **Does not work as a settings.json key** (measured: `--settings '{"disabledMcpServers":[six connectors]}'`: all still connected, total unchanged). The docs index does not list it as a settings key either. So the change is in `~/.claude.json`, **David's file**, or through `/mcp` per project.
- **Names are display names with a prefix**, exactly: `claude.ai Google Drive`, `claude.ai Claude Docs`, `claude.ai Wispr Flow`, `claude.ai Canva`, `claude.ai Krisp`, `claude.ai Slack` (and the typo'd `claude.ai Suport Signal Sentinal` is already used elsewhere).
- **Exact change:** `~/.claude.json`, per project key. A seat folder is its own project key, so the seat's own folder is the scope (list each):

```diff
# ~/.claude.json  projects["/Users/davidcruwys/dev/ad/brains"]  (example)
-  "disabledMcpServers": ["codex", "claude.ai vidIQ for Claude"]
+  "disabledMcpServers": ["codex", "claude.ai vidIQ for Claude",
+     "claude.ai Google Drive", "claude.ai Claude Docs", "claude.ai Wispr Flow",
+     "claude.ai Canva", "claude.ai Krisp", "claude.ai Slack"]
```

Keep Gmail and Calendar on (Bruce, fli-developer, fli-advisor use them). Do not use `ENABLE_CLAUDEAI_MCP_SERVERS=false`: it also removes Gmail and Calendar.
Note this file also holds oauth and account state: edit only that one array, with a tool that rewrites JSON, never by hand-pasting the file, and not while Claude Code runs a seat in that folder (it rewrites the file).

- **Alternative that works from a settings file:** `deniedMcpServers: [{"serverName":"claude.ai Google Drive"}]` removed Drive and its 15 tools from the run (server list and tools). Doc, `mcp.md`: "To block individual connectors that Claude Code fetches, add them to the `deniedMcpServers`". Shape I used: `{"serverName": "..."}`, accepted without error (INFERRED shape from the one run; the docs fetch gave no example). Caveat: if it appears in managed settings it cannot be overridden.
- **Verify:** `mcp_servers` in the init message shows `disabled` (or absent) for each; first-call total about 2.5k lower per wave 5 (**not demonstrated here**, see 6).
- **Risk:** low for the six; a seat asked to read Drive or Slack needs David to re-enable. **Owner:** David owns `~/.claude.json`; superrig-orch for the launch settings. **David's yes:** yes.

### 5.3 Does a deny rule drop a server's instruction block?

- **Docs: not documented.** `mcp.md` says only "Only tool names and server instructions load at session start."
- **Measured, context7 (brains dir), two runs each:**

| Run                                    | Total          |
| -------------------------------------- | -------------- |
| baseline                               | 47,734 (x2)    |
| `deny: ["mcp__context7__*"]`           | 44,823, 45,808 |
| `disabledMcpjsonServers: ["context7"]` | 44,264         |

Disable beats deny by about 0.6-1.5k. The context7 instruction block is 1.8k characters, about 0.6k tokens, so the gap matches "deny leaves the instructions, disable removes them". **INFERRED from single runs inside the noise band**; it is the best evidence available without reading the system prompt itself. To prove it: run a seat, then look for `mcp_instructions_delta` in the new transcript (wave 5 read it from there) with and without the setting.

- **Consequence for the plan:** to also shed the instruction text (context7's tells the model to call it before writing any library code), use **disable**, not deny.

### 5.4 claude-artifacts is "always loaded"

- **Mechanism exists?** `alwaysLoad` is documented, `mcp.md`: "`"alwaysLoad": true` in a server's config entry, available on all server types" and "To keep all of a server's tools behind tool search, set `"alwaysLoad": false` in that server's entry in your MCP configuration." Per tool, `"anthropic/alwaysLoad"` in the tool's `_meta` (the server author's side).
- **Does it apply to claude-artifacts? Unclear, probably not from config.** claude-artifacts is not in `~/.claude.json` `mcpServers` (empty), not in either `.mcp.json` I can see, not in the plugin list, and did not appear at all in 8 `claude -p` runs (even from brains). So it is supplied by the host app (the interactive client), and its 7 eager tools are most likely set by its own `_meta` flag. `alwaysLoad: false` needs an entry to put it in; there is none.
- **One thing that did not change it:** `--mcp-config '{"mcpServers":{"zz":{"type":"stdio","command":"true","alwaysLoad":false}}}'` was accepted without error; that proves only that the key parses.
- **Honest status: cannot be done from config. Two routes:** (a) deny its schemas for light seats with `permissions.deny` on the seven eager tool names (they are `mcp__claude-artifacts__<tool>`; the `ToolSearch` path then still finds none of them, so a seat could not publish, which defeats the point); (b) ask the owner of the artifacts connector host (Anthropic's client) whether a user-side `alwaysLoad` override exists. **Mark as not achievable now.** The $26/week for 7 light seats (SYNTHESIS fix 5) should be dropped from the plan until this is resolved; context7 plus the connectors are about $36 of the $62.
- **Test I could not run:** in the interactive app, run a fresh seat, `/context`, and check whether the artifacts tools sit in "deferred". Needs David's Mac session, not `-p`.

## 6. What the connector tests do not establish

- Deny and disable of context7 gave clear drops. For the claude.ai connectors the single-run totals moved by under 100 tokens even when 15 Drive tools vanished from the list, so the **token saving from disabling Drive and friends was not measured** (those servers connect asynchronously in `-p`; the first call may go out before their names are in). `ENABLE_CLAUDEAI_MCP_SERVERS=false` did drop 4.1k, but that removes all nine connectors, so Drive plus five others is some fraction of it. Use wave 5's 2.5k as a guess, not a measurement.
- If absence and success look the same: a `disabled` status in `mcp_servers` proves the switch took; it does not prove the instruction text left the prompt.

## 7. Fix 4: helper model (`model:` frontmatter)

- **Exists? Yes.** Docs, `sub-agents.md` ("Choose a model"): frontmatter `model` accepts `sonnet`, `opus`, `haiku`, `fable`, a full ID, or `inherit`. Order of precedence, quoted: "(1) The per-invocation `model` parameter ... (2) The `model` field in the subagent's definition ... (3) The `CLAUDE_CODE_SUBAGENT_MODEL` environment variable (4) The main conversation's model". "By default, a subagent you define runs on the same model as the conversation that starts it." `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1` (v2.1.257+) makes the env var override frontmatter and the call parameter. Built-in Explore and Plan are not moved by the env var alone.
- **Measured:** `claude -p ... --agents '{"probe-h":{...,"model":"haiku"}}'` with the main session on Sonnet: `modelUsage` shows `claude-haiku-5-5` $0.0012 as well as `claude-sonnet-5-5` $0.0966. The frontmatter field sets the model.
- **Local state:** `/Users/davidcruwys/dev/ad/appydave-plugins/sesh/agents/lean-worker.md` frontmatter has `name`, `description`, `tools`, `omitClaudeMd` and **no `model:`**, so it inherits (Fable or Opus if the parent is). `CLAUDE_CODE_SUBAGENT_MODEL` is not set in `~/.claude/settings.json` `env`. `/Users/davidcruwys/dev/ad/appydave-plugins/dev-team/skills/code-quality/references/engine.md` fans out one background agent per lens-by-layer without naming a model (the model comes from the Agent call; there is no `agents/` file for lenses).
- **Exact change:**

```diff
# /Users/davidcruwys/dev/ad/appydave-plugins/sesh/agents/lean-worker.md
 tools: Read, Grep, Glob, Bash
 omitClaudeMd: true
+model: sonnet

# /Users/davidcruwys/dev/ad/appydave-plugins/dev-team/skills/code-quality/references/engine.md  (step "Launch all (lens x layer) agents")
+  Pass `model: "sonnet"` (an alias, not a full ID) on every Agent call; never inherit. Deep depth may name "opus" explicitly in the preset.
```

Optional blanket net, if David wants a belt as well as braces (his call; it overrides every helper and every frontmatter, so it also overrides a deliberate Opus helper):

```diff
# ~/.claude/settings.json  env
+  "CLAUDE_CODE_SUBAGENT_MODEL": "sonnet"        # default only: frontmatter and call parameter still win
```

Without `_FORCE` this only fills the "nothing chose" case, which is exactly the inherited-Fable leak ($209 of $319). That is the better single line than FORCE. This is the answer to "is there a settings key for the default subagent model": there is no dedicated key; the documented route is this env var in the `env` block (the docs say the settings key is not documented).

- **Verify:** after the change, spawn one helper and read the spawn's `model` in the sub-agent transcript meta; or the `modelUsage` block in `claude -p --output-format json`. Weekly: wave 3's Opus and Fable share of sub-agent dollars.
- **Risk:** low-medium: Sonnet lens workers may audit less sharply. The env route also moves `general-purpose` helpers David wants on Opus. **Owner:** skills-orch (plugin files); next burn brief is bruce-boss. **David's yes:** yes for audits; no for lean-worker.

## 8. Fixes 1, 2, 3: compaction and fresh-start

What is configured today, read from the files:

| Item                                          | Value                                                                                                                                                                                                                                   | Where                                                                                                                                                |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenRig managed compaction                    | `enabled: true`, **`threshold_percent: 62`** (source: file). Not 38 any more.                                                                                                                                                           | `~/.openrig/config.json` `policies.claudeCompaction.thresholdPercent`; `rig config get policies.claude_compaction.threshold_percent --show-source`   |
| Texts it injects                              | `preCompactInstruction`, `messageInline`, `postRestoreAuditInstruction` (the "FLEET BUDGET, David 8 Dec" paragraphs)                                                                                                                    | same file                                                                                                                                            |
| 230k fresh start                              | `leader_fresh_start_trigger: 230000` plus a `fresh_start_seats` map (10 seats: bruce-boss, fli-developer, fli-advisor, ops, superrig, openrig, appyrig, skills, captains-log, finance)                                                  | `/Users/davidcruwys/dev/ad/brains/openrig/rigs/exec/seat-context-limits.json`                                                                        |
| Who fires it                                  | a **Stop hook**, end of every turn                                                                                                                                                                                                      | `/Users/davidcruwys/.claude/settings.json` line 365: `python3 /Users/davidcruwys/dev/ad/brains/openrig/rigs/exec/superrig/bin/context-limit-warn.py` |
| What it does                                  | over trigger: block the stop once, ask the seat to save STATE and reply "saved"; then start `fresh-start-runner.sh` detached; it waits for idle and an empty input box, then runs appyrig `fresh_start.sh --apply` (/clear + re-read)   | `context-limit-warn.py` `fresh_start()`                                                                                                              |
| Seats not in `fresh_start_seats`              | the old per-seat `seats` limit (only bruce-boss 250000 today) starts `rig compact <seat>` in the background                                                                                                                             | same file                                                                                                                                            |
| Idle reaper                                   | `policies.seat_scale.enabled` false (default), `idle_threshold_minutes` 240                                                                                                                                                             | `rig config get`                                                                                                                                     |
| Context pressure warnings                     | `health.context_pressure` 95 / 99                                                                                                                                                                                                       | `rig config get`                                                                                                                                     |
| Claude Code's own knobs (docs, `env-vars.md`) | `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`, `CLAUDE_CODE_AUTO_COMPACT_WINDOW` (100000 or more), settings `autoCompactWindow`, `autoCompactEnabled`, `idleCompaction`, env `CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS` (default 200000, minimum 100000) | docs index only; the precedence section of `model-config.md` was truncated in the fetch                                                              |

Inconsistencies to fix when touching these: the `_about` text in `seat-context-limits.json` still says "OpenRig's global managed-compaction trigger is 38% (~152k)" while the live value is 62% (the file's own `_about_fresh` says 62% ~248k). So the **38% to 62% part of SYNTHESIS fix 2 is already done**; the storm-cause diagnosis in section 2 row 1 is therefore history, and the remaining check is that leaders cross 230k before 62%.

### 8.1 Fix 2: keep 230k on and prove it fires for every leader

- **Exists? Yes**, already live. **Change: none.** The proof is an audit, not a diff.
- **Verify** (read-only, daily): the hook log `~/.openrig/state/context-limit-warn.log` has one line per run per seat: tab-separated `seat, status, tokens, trigger`. Count lines ending `fresh` or `fresh-running`/`started` per seat over the day, and for each `fresh_start_seats` key check one `ok` line exists (proves the hook found the seat). A seat with no lines at all has a seat-name mismatch (the hook matches `fs_map.get(seat)`, then `base_name`, then `base_name + "@exec"`). Also compare first-call tokens after each `Fresh start:` prompt with the 55-83k wave 4 measured.
- **Watch item:** fli-developer went 72k to 236k in 53 minutes; the trigger fires only at end of a turn **and then waits for an idle seat with an empty input box**, so a busy seat can sit over 230k for a while. This is a gap between "over the line" and "cleared", not a bug.
- **Risk:** low. **Owner:** superrig-orch (hook, JSON), openrig-orch (62%). **David's yes:** no.

### 8.2 Fix 3: library seats (Kadie, Lexi, thumbs) on fresh start; 38% trigger

- **Exists? Yes for adding seats**: add entries to `fresh_start_seats`. **Not available per seat for the OpenRig 62% trigger**: `policies.claude_compaction.*` is global (`enabled`, `threshold_percent`, three instruction texts); I found no per-seat override in `rig config --help` for 0.7.32. A seat in `fresh_start_seats` simply never reaches 62% because it is cleared at 230k, so the global trigger needs no change.
- **Exact change** (superrig-orch owns the file; each seat needs its tmux session name and `dir`; I do not know Kadie, Lexi or thumbs' folders or tmux names, so these are placeholders to fill from `rig ps`, **I did not look them up**):

```diff
# /Users/davidcruwys/dev/ad/brains/openrig/rigs/exec/seat-context-limits.json  (fresh_start_seats)
+    "kadie@<rig>":  { "tmux": "<from rig ps>", "dir": "<seat folder>" },
+    "lexi@<rig>":   { "tmux": "<from rig ps>", "dir": "<seat folder>" },
+    "thumbs-<n>@<rig>": { "tmux": "<from rig ps>", "dir": "<seat folder>" }
```

Condition: the hook is only installed in `~/.claude/settings.json` (global Stop hook), so it runs for those seats already. `context-limit-warn.py` reads the seat name from the hook event; seats outside the exec rig need the exact key the hook derives (`seat`, then `base_name`, then `base_name@exec`). Read `context-limit-warn.py` lines 87-104 before adding non-exec names.

- **If the seat compacts at the OpenRig line instead:** the only lever is the global `rig config set policies.claude_compaction.threshold_percent <n>` (live: 62). Do not raise it for exec leaders; it also moves everyone else. For seats that must compact, `compact_instruction` is where to shorten the ceremony (cost about $1 per compaction): `rig config set policies.claude_compaction.compact_instruction "<text>"`.
- **Verify:** log lines per seat as in 8.1; count of `compact_boundary` records per seat per day in transcripts should fall to 0 for converted seats.
- **Risk:** low-medium: a seat mid-job at 230k is not interrupted until idle. **Owner:** openrig-orch (trigger), superrig-orch (seat list). **David's yes:** yes (library seat restarts).

### 8.3 Fix 1: idle-time fresh start before a long quiet gap

- **Exists? No.** Nothing in `rig config`, `seat-context-limits.json` or `context-limit-warn.py` triggers on idle time. `policies.seat_scale` is an idle **reaper** (it removes idle seats, off by default, 240-minute default threshold); that is the wrong action (a reaped seat is gone, not freshly restarted) and would need the `opt_in_rigs` list.
- **Claude Code's own idle option:** the docs index lists `idleCompaction` (settings key) and `CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS` (default 200000, min 100000). I did not read their definitions (the fetched index gave only names). **Unclear** whether it compacts at idle or only reports; and it would be a compaction, not the fresh start that fix 1 wants. Needs its own doc read before anyone relies on it.
- **What to build** (not a config line): a timer that lists leader seats whose last turn is over 45 minutes ago and context over 120k, then calls the existing `fresh-start-runner.sh` through the same `fresh_start()` path. Smallest version: extend `context-limit-warn.py` with a second mode run from `cron`/`launchd` every 10 minutes, reading `~/.openrig/state/context-limit-warn/<seat>.json` (it already stores `tokens` and `at`). Config shape to add:

```diff
# /Users/davidcruwys/dev/ad/brains/openrig/rigs/exec/seat-context-limits.json
+  "idle_fresh_start": { "idle_minutes": 45, "min_tokens": 120000 }
```

- **Verify:** wave 1's measure: count cold rebuilds after 60+ idle minutes and their cost (427 and $362 in the week); the number should fall for leaders. Also the log shows `idle-fresh` lines.
- **Risk:** medium: restarts a seat while David may be about to type; STATE.md must be complete (the same save-and-reply step is reused, and fix 11's DONE ledger covers the gap). **Owner:** openrig-orch (trigger) with superrig-orch (wording, JSON). **David's yes:** yes.

## 9. Fixes 7-11 (file edits; mechanism notes only)

| #   | Mechanism facts found                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Exact change                                                                                                                                                                                                                                                                                                                                                       | Verify                                                                                                | Risk       | Owner                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | ---------- | --------------------------------------------------------------------- |
| 7   | `quiet-acks.py` is a **global** `UserPromptSubmit` hook (`~/.claude/settings.json` line 486, 5 s timeout), so it already runs for every leader. It holds a relay only if the **sender marked it** `[no-reply]`, `[ack]`, `[fyi]` or "no reply needed" (`quiet_classify.is_marked`). The wider heuristic exists behind env `QUIET_HEURISTIC=1`. Kill switch: `touch ~/.openrig/quiet-acks/DISABLED`. So "widen to all leaders" means widening the **marking** (senders add the tag) or turning on the heuristic, not installing the hook. The router `orchestrator-router.sh` is a **global SessionStart** hook (settings line 300) that wraps `/Users/davidcruwys/dev/ad/appydave-plugins/overwatch/scripts/orchestrator-router.py`; the py has a comment that on a Fresh start the title sidecar cannot exist yet. | (a) leader standard closing-line wording; (b) senders tag FYI relays `[fyi]`; (c) in `orchestrator-router.py` add an early exit when the session name ends `@exec` or the first prompt starts `Fresh start:` (I did not find where the first prompt is read; the hook receives it only for UserPromptSubmit, so the cleaner test is the OpenRig session-name env). | `~/.openrig/quiet-acks/<seat>.jsonl` growth; model turns on no-reply relays (wave 1's 607 small jobs) | Low        | superrig-orch; bruce-boss (own habit); openrig-orch (watchdog nudges) |
| 8   | Restore reading comes from the injected `messageInline` / `preCompactInstruction` text in `~/.openrig/config.json` (already carries "read only the one section you need") plus the skills `claude-compaction-restore` and `refocusing`. The seat still reads the whole skill (wave 5: 8-10k chars) despite the "never re-read a whole skill" sentence, so the text is not enough: the reading is triggered by the "Read the claude-compaction-restore skill's ... section" instruction itself.                                                                                                                                                                                                                                                                                                                      | Replace "Read the claude-compaction-restore skill's ... section only" with the inlined steps in `policies.claudeCompaction.messageInline` (so no skill read is needed); add a 3-5k "resume head" to the top of `coord`, `superrig`, `skills`, `captains-log`, `ops` STATE.md. Set with `rig config set policies.claude_compaction.message_inline "<text>"`.        | Count Read calls on `*/SKILL.md` in the first 14 results after a restore (wave 5 method), target 0    | Low-medium | superrig-orch; each orch edits its own STATE.md                       |
| 9   | Plain edits to always-loaded files. Note brains `CLAUDE.md` and `MEMORY.md` already mid-diet (14 Dec 20:30). OpenRig's managed block in a library `CLAUDE.local.md` is regenerated: do not trim it by hand (INFERRED from wave 5, not tested).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | As SYNTHESIS fix 9                                                                                                                                                                                                                                                                                                                                                 | First-call total on the next fresh start (post-diet floors are unmeasured; re-run wave 5 on 15 Dec)   | Low-medium | David's yes; superrig-orch                                            |
| 10  | No tool mechanism: the `sesh:lean-worker` agent exists (`omitClaudeMd: true`, tools Read, Grep, Glob, Bash). Pair it with `model: sonnet` (section 7) so the saving compounds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Leader standard delegation rule wording                                                                                                                                                                                                                                                                                                                            | Helper counts by type (wave 3 method)                                                                 | Low        | superrig-orch / skills-orch                                           |
| 11  | The Stop hook already forces the STATE write (`fresh_start()` blocks the stop once, asks for "saved"). The wording lives in `context-limit-warn.py` (the `ask` message in the "asked" phase, lines 164-219).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Edit that message to add "and everything finished or filed in the last 6 hours (DONE/FILED ledger)"; add a leader-standard line "before saying no / I wasn't told, grep your own transcript"                                                                                                                                                                       | Next fresh start: STATE.md has a DONE block; wave 4's loss check on the next 10 events                | Low        | superrig-orch; David's yes (standing rule)                            |

## 10. Master table

| Fix                         | Mechanism exists?                                                                          | Exact change (short)                                                                                             | Verified how                                                               | Owner                                   |
| --------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------- |
| 1 idle fresh start          | No (build)                                                                                 | new `idle_fresh_start` mode of `context-limit-warn.py`                                                           | cold rebuilds after 60+ idle min fall                                      | openrig-orch + superrig-orch            |
| 2 keep 230k, prove it       | Yes (live); 62% already set                                                                | no change; daily log audit of `~/.openrig/state/context-limit-warn.log`                                          | `fresh` line per seat; first call 55-83k                                   | superrig-orch                           |
| 3 library seats fresh start | Yes (list) / no per-seat 62%                                                               | add Kadie, Lexi, thumbs to `fresh_start_seats`                                                                   | log lines; fewer `compact_boundary`                                        | openrig-orch + superrig-orch            |
| 4 helper model              | Yes (measured haiku)                                                                       | `model: sonnet` in `lean-worker.md`; name model in `engine.md`; optional env `CLAUDE_CODE_SUBAGENT_MODEL=sonnet` | `modelUsage` / spawn meta                                                  | skills-orch                             |
| 5 MCP defer/off             | context7 yes; connectors yes (`~/.claude.json` or env or `deniedMcpServers`); artifacts no | `disabledMcpjsonServers:["context7"]`; add six `claude.ai ...` names to the project's `disabledMcpServers`       | `mcp_servers` shows `disabled`; first-call total (-3.5k context7 measured) | superrig-orch; David's `~/.claude.json` |
| 6a built-in tools           | Yes (measured)                                                                             | `--disallowedTools AskUserQuestion ReportFindings Workflow ScheduleWakeup` per leader                            | first-call -3.7 to -4.6k                                                   | superrig-orch                           |
| 6b built-in skills          | Yes (measured on name list); saving not measured                                           | `skillOverrides` 14 entries, `user-invocable-only`                                                               | skills count; first-call total                                             | David                                   |
| deny drops instructions?    | No (measured, noisy)                                                                       | use disable, not deny                                                                                            | `mcp_instructions_delta` in transcript                                     | n/a                                     |
| 7                           | Hooks exist; marker-gated                                                                  | wording + tagging + router early exit                                                                            | quiet-acks log; relay turns                                                | superrig-orch                           |
| 8                           | config text yes                                                                            | `messageInline` inline the steps; STATE head                                                                     | Read calls on SKILL.md after restore                                       | superrig-orch                           |
| 9                           | file edits                                                                                 | as SYNTHESIS                                                                                                     | first-call total                                                           | David / superrig-orch                   |
| 10                          | skill exists                                                                               | delegation rule                                                                                                  | helper mix                                                                 | superrig-orch                           |
| 11                          | Stop hook message                                                                          | edit `ask` text in `context-limit-warn.py`                                                                       | STATE.md has DONE ledger                                                   | superrig-orch                           |

## 11. Corrections to SYNTHESIS and wave 5 that follow

1. SYNTHESIS fix 5 text "Per-project `disabledMcpServers` in `~/.claude.json`, or a `permissions.deny` on `mcp__claude_ai_*__*`": the first works, the second removes tools but **keeps instruction blocks** (context7 test). Prefer disable; for connectors the deny equivalent is `deniedMcpServers`.
2. SYNTHESIS fix 5 included claude-artifacts ($26): **not achievable from config** (5.4). Subtract it; fix 5 is about $36, not $62.
3. SYNTHESIS fix 6 `skillOverrides` "untested": tested, works on bundled skills; the $16 saving is **not demonstrated** (listing is already budget-capped).
4. SYNTHESIS fix 2 "38% to 62% trigger": already 62% in `~/.openrig/config.json`; the `_about` string in `seat-context-limits.json` is stale.
5. Wave 5's "permissions.deny removes tool schemas" is true; but the prompt-caching doc says that under tool search "the request's tool definitions don't change". The scratch run shows a drop, so the doc sentence about cache likely concerns the cache prefix, not the count. Confirm on an interactive seat.

## 12. What this wave did not establish

- Interactive-session numbers (all totals are `claude -p` on Sonnet); Opus leader seats have `AskUserQuestion` and a different tool set.
- Noise: single runs, each difference under about 1.2k is not proven.
- Whether `permissions.deny` arrays from a folder `.claude/settings.json` merge with the user file (docs not fetched on this point).
- The exact shape and placement of `deniedMcpServers` for connectors beyond the one accepted run, and the precedence of `autoCompactWindow`, `CLAUDE_CODE_AUTO_COMPACT_WINDOW` and the percent override (docs fetch truncated).
- `idleCompaction` semantics; per-seat OpenRig compaction overrides (none found in 0.7.32 `--help`; absence of an option in `--help` is not proof it is absent from the daemon).
- That the guide agent's quotes are the current docs on 15 Dec; they were fetched 14 Dec 2026.

**Your move (David):** nothing is urgent. The one-line cheap wins that need your yes are fix 6a per leader and the context7 disable; fix 5's artifacts part should be dropped from the plan. Sage and Duet: re-run wave 5 on 15 Dec to price the changes that do land.
