# Orca CLI Bridge & Local Launcher

Design contract shared by the web app (`src/`), the local Orca CLI HTTP bridge
(`scripts/orca-bridge.mjs`), and the macOS URL-scheme launcher
(`scripts/install-orca-launcher.sh`). Keep all three aligned when changing
routes, ports, or launcher behavior.

## Concept

TaskToRun (`tasktorun.online`) is a static SPA with no backend. It talks to
execution servers over HTTP using `@opencode/client`.

Orca natively integrates Antigravity (`agy`) via `orca agent ... --json` without
needing an LLM or auth proxy server. Because browsers cannot spawn local CLI
processes directly, a thin localhost HTTP bridge translates the minimal subset
of OpenCode REST endpoints into `orca` CLI commands.

```
TaskToRun SPA (https://tasktorun.online or http://localhost:5173)
   │
   ├── HTTP (127.0.0.1:49375/api/*, or /orca-api/* in Vite dev)
   │       ▼
   │   scripts/orca-bridge.mjs  (Node stdlib only, zero deps)
   │       │  execFile("orca", [..., "--json"])
   │       ▼
   │   Orca desktop runtime ──▶ antigravity (agy)
   │
   └── Custom URL scheme (when offline): tasktorun-orca://start
           ▼
       ~/Applications/TaskToRunOrcaLauncher.app  (one-time install)
           └── starts orca-bridge.mjs in background (and wakes Orca)
```

### Why OpenCode-compatible HTTP routes?

Implementing the ~12 endpoints `@opencode/client` already calls lets `~orca`
behave as a first-class execution server node in TaskToRun with zero parallel
provider stack:

- Multi-server routing (`resolveServer`, `[opencode:srv=orca]`, `~orca` quick-add)
  works unchanged.
- Model discovery (`ModelSelect`), repo sync (`ServerNodeCard`), session list,
  triage, and turn history (`fetchOpenCodeSessionSummary`) all reuse existing
  code paths.

## Endpoint Contract (`127.0.0.1:49375`, prefix `/api`)

CORS headers (`Access-Control-Allow-Origin: *`) are returned on every response
so both `https://tasktorun.online` (loopback HTTP is exempt from Mixed Content)
and `http://localhost:5173` can reach the bridge directly.

| Method & Path | Orca CLI command | Notes |
|---|---|---|
| `GET /api/health` | `orca status --json` | Returns `{ ok, bridge: true, orcaReady, agent, error? }`. Distinguishes "bridge offline" from "Orca app not open". |
| `POST /api/wake` | `orca open` | Launches/wakes the Orca desktop runtime if closed. |
| `GET /api/session` | `orca agent list --json` | Maps `orcaSessionId`, `state`, `worktreeId` (path after `::`), `title`, `updatedAt` to `SessionsResponse`. |
| `GET /api/session/active` | `orca agent list --json` | Returns `{ [id]: { type: "running" } }` for agents with `state === "working"`. |
| `POST /api/session` | `orca agent launch --agent antigravity --surface chat --worktree path:<dir> [--model <id>] --json` | Creates a new Orca chat session in an existing registered workspace and returns `SessionInfo`. |
| `POST /api/session/:id/prompt` | `orca agent send orca_session_id:<id> <text> [--now] --json` | Sends prompt / follow-up (`delivery: "steer"` maps to `--now`). |
| `GET /api/session/:id/message` | `orca agent read orca_session_id:<id> --limit <n> --json` | Maps `entries` (`message` / `tool`) to `SessionMessagesResponse` (newest-first to match OpenCode). |
| `GET /api/model` | `orca agent models --agent antigravity --json` | Maps models to `ModelListOutput` (`providerID: "antigravity"`). |
| `GET /api/model/default` | `orca agent models --agent antigravity --json` | Returns the model with `isDefault: true` (or first model). |
| `GET /api/project` | `orca repo list --json` | Maps Orca repos/folders to `Project[]` (`canonical: repo.path`). |
| `GET /api/form`, `GET /api/session/:id/form`, `GET /api/permission/request`, `GET /api/command`, `GET /api/skill` | *(none)* | Return empty `{ data: [] }` / `[]` — Orca CLI has no form/permission/slash API. |
| `GET /api/event` | *(none)* | Returns `204` / closes cleanly so `useOpenCodeSync` falls back to its built-in 3 s polling loop. |

### Known Gaps vs OpenCode

- **No inline form / permission approval or interrupt via CLI:** Complex
  approvals and diff review are handled in the Orca desktop app.
- **No SSE push:** Polling runs every 3 s via `useOpenCodeSync`'s existing
  fallback path.
- **Workspace must exist in Orca:** `orca agent launch --worktree path:<dir>`
  requires `<dir>` to be a registered Orca repo or folder workspace.

## Small macOS Launcher (No `launchd`)

Instead of a permanent `launchd` background agent, `scripts/install-orca-launcher.sh`
builds a minimal, dependency-free macOS app bundle at
`~/Applications/TaskToRunOrcaLauncher.app` that registers the custom URL scheme
`tasktorun-orca://`:

- **Trigger:** When the `~orca` node is offline in TaskToRun (Settings → Fleet
  or `ServerNodeCard`), the UI shows a **Launch Bridge** button linking to
  `tasktorun-orca://start`, plus a **Copy command** fallback
  (`npm run orca:bridge`).
- **Behavior:** macOS invokes the launcher executable, which checks if
  `127.0.0.1:49375/api/health` is already responding; if not, it spawns
  `node <repo>/scripts/orca-bridge.mjs` detached (logging to
  `/tmp/tasktorun-orca-bridge.log`), ensures Orca is open if needed, and exits.
- **Why not `launchd`?** Keeps the bridge opt-in on demand with zero background
  footprint when you are not using TaskToRun, while still offering one-click
  start from the browser.

## Security Boundaries

- The bridge binds **strictly to `127.0.0.1`** (never `0.0.0.0`).
- All CLI invocations use `execFile("orca", args)` (no shell interpolation) to
  prevent command injection from prompt text or session IDs.
- Remote/mobile access, if desired later, should be layered externally via
  Tailscale Serve over HTTPS — never by exposing the bridge directly on LAN.
