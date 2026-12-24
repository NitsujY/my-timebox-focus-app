# TaskToRun

A **Timebox & Task-Execution Cockpit** (`tasktorun.online`) built on top of a section-driven Todoist project.
Frontend-only SPA (React + TypeScript + Vite + Tailwind) — no backend, deploys as static files.

## What This App Is (and Isn't)

- **It IS:**
  - A **daily timeboxing UI** (`Focus ≤ 3`, `Buffer`, `Backlog`, `Done`) synced with Todoist.
  - A **countdown timer** with an optional **ESP32 Web Serial hardware companion** (`firmware/`).
  - A **task-scoped OpenCode execution cockpit** — dispatch, steer, and monitor coding/work sessions per Todoist task across multiple OpenCode servers (`local`, `devbox`, `homelab`).
- **It is NOT:**
  - A persistent "forever chat" companion, general-purpose AI gateway, or long-term memory/persona engine.
  - External assistants or planning brains should **write actionable tasks into Todoist**, and TaskToRun handles **focusing, timeboxing, and executing** them.

## Architecture at a Glance

- `src/App.tsx` — Thin SPA shell: `AppProvider`, header, banners, view router, timer overlay, auth modal.
- `src/context/AppContext.tsx` — Composes Todoist, OpenCode, Timer, and Jira hooks into `useApp()`.
- `src/lib/opencode/` — Modular OpenCode V2 client, server config, repo/model resolution, `[opencode:...]` metadata, slash catalog, session lifecycle, summaries, AI triage, and Jira MCP helpers.
- `src/lib/todoist/` — Todoist API v1 client, optimistic offline mutation queue, paginated sync, and quick-add parser.
- `src/lib/auth.ts` — Todoist OAuth PKCE & API token management (`localStorage`).
- `src/lib/hardware/deviceSerial.ts` — Web Serial bridge for the ESP32 desk timer.
- `src/features/` — Feature-sliced UI (`focus`, `backlog`, `task-workspace`, `tasks`, `session`, `timer`, `review`, `analysis`, `settings`, `connect`, `jira`).
- `vite.config.ts` — Dev proxy bridging `/opencode-api/*` and `/opencode-homelab-api/*`.
- `firmware/` — ESP32-S3 / ST7796 / FT6336 companion display firmware.

## Setup

```sh
npm install
npm run dev
```

## Connect Todoist

Two ways to connect — both end at a bearer token in your browser's `localStorage` (it never leaves your machine except to call `api.todoist.com`):

- **Connect with Todoist (OAuth, recommended)** — click the button on first launch and approve. Tokens auto-refresh hourly via PKCE; no secret is stored. Requires HTTPS.
- **API token (power users / local dev)** — copy your personal API token from Todoist Settings → Integrations → Developer, paste it, and pick the project you want to timebox.

## Project Convention: Sections Are the Workflow

| Section | Role |
|---|---|
| **Focus** | Today's top tasks (keep ≤ 3). Grouped by Needs your answer, Agent running, Ready for review, and Focus queue. |
| **Buffer** | Ad hoc work (`B` shortcut to capture). |
| **Backlog** | Parking lot for upcoming work (`N` shortcut to capture; AI Triage recommends top picks). |
| **Done** | Finished today. Listed in the Review tab with Quick View and **Complete all ✓**. |

## Build & Verify

```sh
npm test        # runs node --test tests/*.test.mjs
npm run build   # tsc -b && vite build -> dist/
```

### OpenCode from GitHub Pages

The static build bundles `@opencode/client` in the browser. Configure each OpenCode V2 server URL and password in Settings (stored in `localStorage`) and allow your site origin (`https://tasktorun.online`) in OpenCode CORS settings.
