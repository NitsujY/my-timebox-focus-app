# AGENTS.md — TaskToRun (`my-timebox-focus-app`)

## Purpose & Boundaries
**TaskToRun** (`tasktorun.online`) is a **frontend-only Timebox + OpenCode Execution Cockpit** backed by Todoist and `opencode serve`.

- **Core invariant:** Every AI session here is **task-scoped** (linked to a Todoist task via `[opencode:...]` metadata in the task description).
- **Do not** turn this app into a monolithic personal-assistant gateway, long-term memory store, or "forever chat" runtime. Long-term memory, persona (`SOUL.md`), and proactive scheduling belong in external tools that push tasks into Todoist.
- **No backend:** Keep the app a static SPA (`dist/`). Local dev proxies live in `vite.config.ts` only for development convenience.

## Stack & Commands
- **Frontend:** React 19, TypeScript 5.8, Vite 6, Tailwind CSS v4, `vite-plugin-pwa`
- **Dev server:** `npm run dev`
- **Typecheck & build:** `npm run build` (`tsc -b && vite build`)
- **Tests:** `npm test` (`node --test tests/*.test.mjs`)

## Architecture & Module Map
- `src/App.tsx` — Thin application shell (~160 lines): `AppProvider`, top bar, banners, view router, timer overlay, auth modal, toast.
- `src/context/AppContext.tsx` — Composes domain hooks (`useTodoistStore`, `useOpenCodeController`, `useTaskTimers`, `useJiraSync`) into `useApp()` so views avoid prop drilling.
- `src/lib/` — Pure domain logic & external transports (zero React UI):
  - `src/lib/opencode/` — Split by domain: `types.ts`, `defaults.ts`, `client.ts`, `config.ts`, `models.ts`, `forms.ts`, `repos.ts`, `meta.ts`, `catalog.ts`, `sessions.ts`, `summary.ts`, `triage.ts`, `jira.ts`. (`src/opencode.ts` is a 2-line compatibility barrel.)
  - `src/lib/todoist/` — `types.ts`, `api.ts` (Todoist API v1 + offline queue), `sync.ts`, `helpers.ts`, `addTask.ts`, `workableTarget.ts`.
  - `src/lib/auth.ts` — Todoist OAuth PKCE + token storage.
  - `src/lib/hardware/deviceSerial.ts` — Web Serial bridge to `firmware/`.
  - `src/lib/storage.ts`, `src/lib/audio.ts`, `src/lib/styles.ts`.
- `src/hooks/` — Reusable React hooks (`useTodoistStore`, `useTodoistAuth`, `useOpenCodeSync`, `useOpenCodeConfig`, `useOpenCodeQueue`, `useOpenCodeController`, `dispatchTaskToAgent`, `useJiraSync`, `useTaskTimers`, `useResizableSidebar`, `useBacklogTriage`, `useSlashAutocomplete`, `useFileAttachments`).
- `src/components/` — Shared small UI components (`AppHeader`, `AuthPasswordModal`, `Markdown`, `OpenCodeDecisions`, `ModelSelect`, `RepoSelectOptions`, `DurationChips`, `ProjectSelect`, `SlashCommandMenu`).
- `src/features/` — Feature-sliced UI modules:
  - `focus/`, `backlog/`, `task-workspace/`, `tasks/`, `session/`, `timer/`, `review/`, `analysis/`, `settings/`, `connect/`, `jira/`.
- `firmware/` — ESP32 companion firmware (`PlatformIO` / `ESP-IDF`). Keep changes isolated from `src/` unless updating the shared USB Serial JSON protocol (`docs/firmware-v2.md`).
- `scripts/` — Local companion tools (`orca-bridge.mjs`, `install-orca-launcher.sh`) bridging TaskToRun to the local `orca` CLI (`antigravity` / `agy`). Keep aligned with `docs/orca-bridge.md`.

## Conventions & File-Size Guardrails
1. **No monolithic files (hard guardrail):** Keep every `.ts`/`.tsx` file focused and **≤ 300–400 lines**. Never pile new components or business logic into `src/App.tsx` or a single god-file. Add new capabilities as isolated feature modules under `src/features/` or domain helpers under `src/lib/`.
2. **Todoist is the source of truth for tasks:** Section matching is case-insensitive (`Focus`, `Buffer`, `Backlog`, `Done`; unsectioned = `Backlog`). Keep all `tb_*` `localStorage` keys backwards-compatible.
3. **Task metadata format:** Preserve `[opencode:...]` tags in Todoist descriptions via `parseTaskDescription` / `formatTaskDescription` in `src/lib/opencode/meta.ts`.
4. **Optimistic mutations + offline safety:** Todoist edits should update UI optimistically with rollback/offline queue support.
5. **Multi-server OpenCode routing:** Never hardcode a single OpenCode endpoint; route through `resolveServer()` and `resolveOpenCodeBase()`.
6. **Node test imports:** Any file under `src/lib/` imported by `node --test` must use explicit `.ts` extensions on relative imports.
7. **Verify before finishing:** Run `npm test` and `npm run build` after TypeScript/logic changes.
