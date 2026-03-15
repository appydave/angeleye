# CLAUDE.md

AI agent context for an AppyStack project.

**System context**: See [CONTEXT.md](CONTEXT.md) for purpose, core abstractions, key workflows, design decisions, non-obvious constraints, expert mental model, scope limits, and failure modes.

## 🔄 Start Here — Read STEERING.md First

Before doing any work in this project, read `STEERING.md` in this directory (if present).

It contains David's current observations/blockers/questions and Claude's last direction. Process David's items, write direction back, move resolved items. Stable direction gets absorbed into this CLAUDE.md over time.

**Brain**: `~/dev/ad/brains/angeleye/` — full domain knowledge for AngelEye (concepts, data model, ingestion architecture, ambient intelligence).

## ⚠️ Known Open Issues — Check Before Touching Ingestion or Enrichment

AngelEye has open data-quality issues that are easy to trip over. Before changing anything in:

- **ingestion** (`server/src/routes/hooks.ts`, `server/src/services/sync.service.ts`),
- **classifier** (`server/src/services/classifier.service.ts`),
- **enrichment** (`.claude/skills/enrich-subtypes/`),

read `docs/architecture/known-issues.md` first. Highlights as of 2026-08-21:

- ~~Subagent detection not at ingest~~ / ~~`session_kind` schema fields missing~~ — **both RESOLVED** (verified 2026-08-21). `hooks.ts` calls `detectTeammate` at SessionStart and again at Stop; `shared/src/angeleye.ts` carries `session_kind` + `teammate_id`; the registry holds 609 main / 102 subagent / 13 subprocess. The teammate-wrapper share of raw JSONLs is now **7.5% (34/455)**, down from 33% — that is corpus turnover under Claude Code's ~30-day purge, **not** a detection regression. Do not "fix" the detector against that number.
- **Enrichment scripts read raw JSONL only** — should fall back to AngelEye archive (761 archive-only rows would otherwise be invisible).
- **Upstream JSONLs disappear over time** — likely Claude Code auto-purges old sessions. AngelEye's own archive is the long-term source of truth, not `~/.claude/projects/`.

- **Hook registration excludes WorktreeCreate (hard — breaks worktrees) + MessageDisplay (opt-in only)** — rationale, root-cause reproduction, and "what not to do" in `docs/architecture/hook-transport.md` §"Events we deliberately don't register" and `docs/architecture/worktree-hook-passthrough-fix.md`. Exclusions enforced at `/api/hooks/supported` (register list) and `HOOK_REGISTRATION_EXCLUSIONS` in `server/src/routes/hooks.ts` — **31 events known, 29 wired** (`EVENT_MAP` has 31 and matches Claude Code exactly; `~/.claude/settings.json` holds 29). The old "28 of 30" was wrong on both numbers.

Diagnostics view at `/diagnostics` in the running app surfaces live counts. Run `npm run audit:registry` to refresh `~/.claude/angeleye/diagnostics-snapshot.json`.

## Watchers

Six watchers judge sessions after each event is stored; settings in `~/.claude/angeleye/watchers.json` (on for the M4 only, push off). See `docs/architecture/watchers.md`. A server started under vitest must never listen or kill a port (`index.ts` checks `VITEST`, because `.env` overrides `NODE_ENV`).

## 📚 Claude Code Internals — Canonical Documentation

AngelEye reads and writes Claude Code's own data files. Before implementing anything that touches JSONL transcripts, session naming, hooks, or storage layout, check the canonical brain docs first:

| Topic                                                            | Canonical location                                                                                                               |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| JSONL entry types, streaming dedup, tool pairing, session naming | `~/dev/ad/brains/anthropic-claude/claude-code/observability.md`                                                                  |
| Hook events (all 31, v2.1.219), hook input format, env vars      | `~/dev/ad/brains/anthropic-claude/claude-code/hooks/events-reference.md` (⚠️ `hooks-reference.md` is DEPRECATED — never cite it) |
| Session resume, /rename, /fork, /rewind behaviour                | `~/dev/ad/brains/anthropic-claude/claude-code/session-management.md`                                                             |

**Key facts for AngelEye agents** (don't re-discover these):

- Session files live at `~/.claude/projects/<encoded-path>/<session_id>.jsonl`
- `/rename` appends `custom-title` + `agent-name` entries (no `parentUuid` — tree-detached). Write-back by appending a new pair — never mutate existing entries
- `progress` entries **no longer exist** — 0 occurrences across 136k+ entries in all 455 live JSONLs (census 2026-08-21). The current type census, most to least: `assistant` 41,817 · `attachment` 24,468 · `user` 23,424 · `last-prompt` 7,154 · `permission-mode` 6,481 · `mode` 6,468 · `bridge-session` 6,219 · `system` 4,755 · `ai-title` 4,115 · `custom-title` 2,783 · `agent-name` 2,754 · `file-history-snapshot` 2,209 · `queue-operation` 2,012 · `file-history-delta` 1,376 · `atis-latch` 318 · `pr-link` 55 · `frame-link` 32 · `artifact-comment-monitor` 5
- Subagent detection in this environment: `<teammate-message teammate_id="...">` in the first `type: user` message body — NOT `isSidechain: true` and NOT `agent-*.jsonl` (those don't exist in our corpus, audited 2026-05-04, re-confirmed 2026-08-21). 34/455 files (7.5%) are Agent Teams subagents — the 33% figure is stale corpus, not a broken detector. Full detail in `~/dev/ad/brains/anthropic-claude/claude-code/observability.md` §"Sub-Agent Sessions — Two Different Mechanisms"
- Session names come from **two** entry types, and `custom-title` beats `ai-title` — a user's `/rename` must never be overwritten by a regenerated machine title. `{"type":"custom-title","customTitle":…}` (2,783 entries, user-chosen) and `{"type":"ai-title","aiTitle":…}` (4,115, model-chosen). Precedence is implemented in `extractSessionTitle()` in `server/src/services/backfill.service.ts`
- Auto-slug (`witty-painting-plum` style) is **not a reliable source** — it appears on only 19 of 1,757 `system/turn_duration` entries, across 2 sessions, none above Claude Code 2.1.226. It is also NOT the user-assigned name. Read `ai-title` instead

## ⚠️ Already Inside an AppyStack Project

This CLAUDE.md means you are **inside an existing AppyStack app**. Two skills exist for AppyStack — do not confuse them:

| Skill              | Purpose                             | Use when                        |
| ------------------ | ----------------------------------- | ------------------------------- |
| `recipe`           | Scaffold features _within_ this app | You're here, building something |
| `create-appystack` | Create a _new_ AppyStack project    | Navigate to a parent dir first  |

**If asked to "create a new AppyStack app" while inside this project**: stop, remind the user to navigate up first, then use `create-appystack`.

## What Is This?

A RVETS stack boilerplate (React, Vite, Express, TypeScript, Socket.io) structured as an npm workspaces monorepo with three packages: client, server, and shared.

## Architecture

```
client (React 19 + Vite 7 + TailwindCSS v4)  →  port 5500
  ↕ proxy (/api, /health, /socket.io)
server (Express 5 + Socket.io + Pino + Zod)   →  port 5501
  ↕ imports
shared (TypeScript interfaces only)
```

## Data Directory

Runtime-written files live at the **monorepo root** in `data/`, never inside any package's `src/`:

```
<app-root>/
├── data/
│   └── {entity-plural}/   ← JSON records, SQLite files, upload staging
├── client/
├── server/
└── shared/
```

**Why**: nodemon watches `server/src/**/*.ts` for code changes. Any file written inside `src/` triggers a server restart. If the restart races before the old process releases the port, you get `EADDRINUSE` crashes.

**Path construction in server code** (data is one level up from `server/`):

```ts
import path from 'path';
const DATA_ROOT = process.env.DATA_DIR ?? path.resolve(process.cwd(), '..', 'data');
```

`process.cwd()` is `server/` when nodemon runs, so `..` goes to the monorepo root. Override via `DATA_DIR` env var if needed.

**`.gitignore`**: Add `data/` for production data. Remove the ignore for seeded sample data that should be committed.

## Dev Server Management

Before starting any dev server, check if it's already running:

```bash
lsof -i :CLIENT_PORT | grep LISTEN
lsof -i :SERVER_PORT | grep LISTEN
```

If a process is listed, the service is UP — **do not restart it, do not change ports**.
Never kill a running dev server unless explicitly asked.
Never change port numbers from what is defined in `.env`.

**NEVER run dev servers from the Bash tool.** Do not run `npm run dev`, `nodemon`, `npx tsx server/...`, or any server start command to "diagnose" issues. These commands leak environment variables (especially PORT) into the Overmind/tmux session, causing the server to bind to wrong ports. The pollution persists for the entire terminal session and is invisible. To diagnose: check `lsof`, read log files, or tell the user to try a new terminal.

Replace `CLIENT_PORT` and `SERVER_PORT` with this project's actual ports (see `.env`).

**To start persistently** (survives terminal close):

```bash
./scripts/start.sh   # builds shared, port-checks, then launches via Overmind
overmind start       # direct launch (assumes shared already built)
```

**Overmind commands:**

```bash
overmind connect client  # attach to client logs (Ctrl+B D to detach)
overmind connect server  # attach to server logs
overmind restart client  # restart just the client
overmind stop            # stop all processes
```

## Commands

```bash
npm run dev           # Start both client + server (concurrently)
npm run build         # Build shared → server → client
npm test              # Run server + client tests
npm run lint          # ESLint 9 flat config
npm run format:check  # Prettier check
npm run typecheck     # TypeScript across all workspaces
```

## Key Files

- `server/src/config/env.ts` — Zod-validated environment config
- `server/src/index.ts` — Express app + Socket.io + graceful shutdown
- `client/src/pages/LandingPage.tsx` — Clean starting page with ASCII banner (replace TODO content with your app)
- `client/src/demo/DemoPage.tsx` — Template feature showcase (delete when building your app)
- `client/src/demo/StatusGrid.tsx` — Demo: server health status cards (in demo/, delete when done)
- `client/src/demo/TechStackDisplay.tsx` — Demo: tech stack listing (in demo/, delete when done)
- `client/src/demo/SocketDemo.tsx` — Demo: Socket.io ping/pong (in demo/, delete when done)
- `client/src/hooks/useServerStatus.ts` — Fetches /health and /api/info
- `client/src/hooks/useSocket.ts` — Socket.io connection hook
- `shared/src/types.ts` — All shared TypeScript interfaces
- `client/vite.config.ts` — Dev proxy config (routes /api, /health, /socket.io to server)

## Patterns

- **Shared types**: Define in `shared/src/types.ts`, import via `@appystack-template/shared`
- **API routes**: Add to `server/src/routes/`, mount in `server/src/index.ts`
- **Socket events**: Add to `ServerToClientEvents` / `ClientToServerEvents` in shared, handle in `server/src/index.ts`
- **Components**: Place in `client/src/components/`, pages in `client/src/pages/`
- **Demo components**: Live in `client/src/demo/` — delete the entire folder when starting your app
  - The `demo/` folder (StatusGrid, TechStackDisplay, SocketDemo, ContactForm) is intentionally untested
  - It is scaffolding designed to be deleted when building a real app
  - Tests for demo/ components would be maintenance debt on throwaway code
  - When you delete `demo/`, delete any test files associated with it
- **Styling**: TailwindCSS v4 with CSS variables in `client/src/styles/index.css`
- **Environment**: Extend Zod schema in `server/src/config/env.ts`

## Customization TODO Markers

Search for `TODO` to find all customization points:

- Project name and package scopes
- Port numbers (5500/5501)
- ASCII banner branding
- Shared type interfaces
- ESLint config (now imports from `@appydave/appystack-config/eslint/react` — already done)

## Testing

- **Server**: Vitest + Supertest (`server/src/test/`)
- **Client**: Vitest + Testing Library + jsdom (`client/src/test/`)
- Mocks: Client tests mock `useServerStatus` and `useSocket` hooks

### ⚠️ `npm test` is the ONLY sanctioned command — never `npx vitest` from the repo root

There is deliberately no root `vitest.config.ts`. `npm test` runs each workspace with its own
config; Playwright is separate (`npm run test:e2e`). A bare `npx vitest run` at the root has **no
config**, globs everything it can reach, and reports failures that are not real. It has already
produced one confident, wrong report of "46 pre-existing failures" when the real suite was green.

Three ways it lies, all of which look exactly like genuine breakage:

| What it wrongly collects   | Why it fails                                                                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `e2e/*.test.ts`            | Playwright tests Vitest cannot run. They also `spawn('npm run dev')` — the one thing the Dev Server Management section above forbids from a tool shell |
| `server/dist/**/*.test.js` | Stale **compiled** copies of tests (gitignored build output), run against current fixtures                                                             |
| `client/**`                | Loaded without the jsdom setup its own config supplies, so `vi.mocked(fetch)` is undefined and every client test fails                                 |

A root config cannot fix this, and that is the interesting part: server services resolve their
config from `process.cwd()` on purpose (`workflow-type.service.ts`, `project-config.service.ts` and
4 more), because `dist/` ships no config dir and nodemon runs with `cwd` = `server/`. Tests like
_"loads 2 types from actual config dir"_ are therefore **correct to fail** from the root — they are
reporting the wrong cwd, not broken code. Run `npm test`.

## Config Inheritance

ESLint config imports from `@appydave/appystack-config/eslint/react` (3-line config — migration complete as of Wave 2).

TypeScript configs extend from `@appydave/appystack-config/typescript/{base,node,react}`.

## For Consumer Apps (After Customizing This Template)

This CLAUDE.md describes the template as-shipped. Once you've built on top of it, update this section so AI coding agents understand your specific setup.

### Database (update if applicable)

- ORM/driver: \***\*\_\_\_\*\***
- Schema location: \***\*\_\_\_\*\***
- Migration command: \***\*\_\_\_\*\***
- Test strategy: \***\*\_\_\_\*\***

### Authentication (update if applicable)

- Approach: \***\*\_\_\_\*\***
- Token storage: \***\*\_\_\_\*\***
- Protected route middleware: \***\*\_\_\_\*\***
- Socket.io auth: \***\*\_\_\_\*\***

### State Management (update if applicable)

- Library: \***\*\_\_\_\*\***
- Store location: \***\*\_\_\_\*\***
- Key patterns: \***\*\_\_\_\*\***

### Custom Middleware (update if applicable)

List any middleware added beyond the defaults (helmet, compression, cors, requestLogger, rateLimiter, errorHandler):

- ***

### Additional Environment Variables

Document any env vars added beyond NODE_ENV, PORT, CLIENT_URL, VITE_API_URL, VITE_APP_NAME:

- ***
