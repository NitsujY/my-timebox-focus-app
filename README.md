# Timebox Focus

A **Timebox & Task-Execution Cockpit** built on top of a section-driven Todoist project.
Frontend-only SPA (React + TypeScript + Vite + Tailwind) — no backend, deploys as static files.

## What This App Is (and Isn't)

- **It IS:**
  - A **daily timeboxing UI** (`Focus ≤ 3`, `Buffer`, `Backlog`, `Done`) synced with Todoist.
  - A **countdown timer** with an optional **ESP32 Web Serial hardware companion** (`firmware/`).
  - A **task-scoped OpenCode execution cockpit** — dispatch, steer, and monitor coding/work sessions per Todoist task across multiple OpenCode servers (`local`, `devbox`, `homelab`).
- **It is NOT:**
  - A persistent "forever chat" companion, general-purpose AI gateway, or long-term memory/persona engine (e.g., OpenClaw / Muse.ai).
  - External assistants or planning brains should **write actionable tasks into Todoist**, and this app handles **focusing, timeboxing, and executing** them.

## Architecture at a Glance

- `src/App.tsx` — Main SPA UI: Todoist sync/optimistic queue, section workflow, countdown timer, task-linked OpenCode session drawer.
- `src/openCodeClient.ts` — Browser transport for the official `@opencode/client`, including endpoint prefixes, authorization and error handling.
- `src/opencode.ts` — Task metadata, OpenCode operations, summaries and Jira sync.
- `src/useOpenCodeSync.ts` — Per-server event subscription, reconciliation and polling fallback.
- `src/OpenCodeDecisions.tsx` — Forms and permission replies.
- `src/auth.ts` — Todoist OAuth PKCE & API token management (`localStorage`).
- `src/deviceSerial.ts` — Web Serial bridge for the ESP32 desk timer.
- `vite.config.ts` — Dev proxy bridging `/opencode-api/*` (local `opencode service`) and `/opencode-homelab-api/*`.
- `firmware/` — ESP32-S3 / ST7796 / FT6336 companion display firmware.

## Setup

```sh
npm install
npm run dev
```

## Connect Todoist

Two ways to connect — both end at a bearer token in your browser's `localStorage` (it never leaves your machine except to call `api.todoist.com`):

- **Connect with Todoist (OAuth, recommended)** — click the button on first launch and approve. Tokens auto-refresh hourly via PKCE; no secret is stored. Requires the app to be served over HTTPS (any static host works).
- **API token (power users / local dev)** — go to https://todoist.com/app/settings/integrations/developer, copy your **API token**, paste it, and pick the project you want to timebox. OAuth can't run on localhost (Todoist must fetch the client metadata doc over HTTPS), so use this for `npm run dev`.

**Before deploying:** edit `public/oauth-client-metadata.json` and replace `YOUR-DEPLOYED-DOMAIN` with your real domain — `client_id` must be the exact URL where that file is served (Todoist's zero-registration client-metadata flow).

## Project convention: sections are the workflow

The app maps Todoist sections (matched by name, case-insensitive) to a daily workflow:

| Section | Role |
|---|---|
| **Focus** | Today's top tasks (keep ≤ 3). Rendered as cards with a ▶ Start button. |
| **Buffer** | Ad hoc work. Use **Add to Buffer** or `B` to open the task editor. |
| **Backlog** | Everything else. Its own tab for daily review (count in the tab), with an **Add to Backlog** entry — saved items land beneath it; also behind a "Pull from Backlog" drawer in Focus. Click a task to move it into Focus. |
| **Done** | Finished today. Listed in the Review tab; **Archive All** closes them all (end-of-day ritual). |

Tasks in no section are treated as Backlog. Section IDs are cached in localStorage and re-resolved on every sync, so renames are picked up automatically. To switch project/token, click **Reset** in the header (clears localStorage).

## Use

- **Task rows**: every task is a compact single-line row (▶ Start always visible). Tap a row to expand it in place — edit title (Enter/blur saves), notes (auto-saves after 500ms and on collapse), duration chips, two-step delete with 3s **Undo** toast. Only one row expands at a time; tap outside or `Esc` collapses (auto-saving).
- **New tasks**: `N` opens the wide editor from Focus or Backlog; `B` opens it for Buffer when configured. Enter makes a new line. **Save** keeps your place; **Run** (`⌘/Ctrl+Enter`) saves the task and opens it in Focus. An offline agent target shows **Queue**. Esc keeps the draft. Short entries still accept hints such as `15m` and `p1`.
- **Focus tab**: The sidebar groups tasks by **Needs your answer**, **Agent running**, **Ready for review**, and **Focus queue**. Selecting a task opens its details independently of the agent’s status.
- **Timer**: fullscreen countdown with progress ring. `Space` (or tap anywhere) pause/resume, `Enter` complete, `Esc` exit. Time's up → alarm, notification, and a complete/extend/stop prompt.
- **Review tab**: today's stats (focused minutes, completions, planned-vs-actual %) and a table of Done tasks — planned (Todoist duration) vs actual (local session log) vs delta. **Archive All** closes every Done task and shows "Day complete ✓".

Tasks re-sync from Todoist every 30s. Mutations are optimistic with rollback; if you're offline they queue locally and flush on reconnect. Uses the Todoist API v1 (`/api/v1`).

## Build / deploy

```sh
npm run build   # outputs static files to dist/
```

Serve `dist/` from any static host (GitHub Pages, Netlify, Vercel, nginx, ...). No server-side anything required.


### OpenCode from GitHub Pages

The static build bundles the browser client. The browser must be able to reach the configured OpenCode V2 server. GitHub Pages only serves the SPA; it does not proxy API calls or store server credentials.

1. In Settings, set the OpenCode server URL (e.g. `https://your-server.example` or `https://your-server.example/api`). An empty local endpoint on Pages uses `http://127.0.0.1:49374/api` on **the viewing device**. Check the actual URL with `opencode service status`. For another device, use a reachable HTTPS endpoint.
2. Allow the exact site origin in the server's CORS settings: `https://tasktorun.online` for this deployment, or `https://OWNER.github.io` for a project site (no repository path). Allow the browser's local network prompt if using loopback. Remote proxies must forward authorization, allow preflight and stream SSE without buffering.
3. Enter the server password in Settings on a trusted device and verify the connection. Settings persist in browser storage. Do not put credentials into the URL, repository or build variables. The Vite bridges are for local development only.

Run `node --test tests/opencode-workflow.test.mjs` and `npm run build` when updating `@opencode/client`. The Pages workflow runs both before deployment.
