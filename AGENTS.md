# AGENTS.md — my-timebox-focus-app

## Purpose & Boundaries
This repository is a **frontend-only Timebox + OpenCode Execution Cockpit** backed by Todoist and `opencode serve`.

- **Core invariant:** Every AI session here is **task-scoped** (linked to a Todoist task via `[opencode:...]` metadata in the task description).
- **Do not** turn this app into a monolithic personal-assistant gateway, long-term memory store, or "forever chat" runtime. Long-term memory, persona (`SOUL.md`), and proactive scheduling belong in external tools (e.g., OpenClaw) that push tasks into Todoist.
- **No backend:** Keep the app a static SPA (`dist/`). Local dev proxies live in `vite.config.ts` only for development convenience.

## Stack & Commands
- **Frontend:** React 19, TypeScript 5.8, Vite 6, Tailwind CSS v4, `vite-plugin-pwa`
- **Dev server:** `npm run dev`
- **Typecheck & build:** `npm run build` (`tsc -b && vite build`)
- **Tests:** `node --test tests/opencode-workflow.test.mjs`

## Key Files
- `src/App.tsx` — UI state, Todoist API v1 sync, optimistic offline queue, timer, task rows, OpenCode session UI.
- `src/opencode.ts` — OpenCode server config (`local`, `devbox`, `homelab`), session lifecycle, form/permission replies, `[opencode:...]` description serialization, Jira helpers.
- `src/auth.ts` — Todoist OAuth PKCE + token storage.
- `src/deviceSerial.ts` — Web Serial protocol to `firmware/`.
- `src/markdown.tsx` — Lightweight markdown renderer for session turns.
- `firmware/` — ESP32 companion firmware (`PlatformIO` / `ESP-IDF`). Keep changes isolated from `src/` unless updating the shared USB Serial JSON protocol (`docs/firmware-v2.md`).

## Conventions
1. **Todoist is the source of truth for tasks:** Section matching is case-insensitive (`Focus`, `Buffer`, `Backlog`, `Done`; unsectioned = `Backlog`). Never store task state only in React state if it belongs in Todoist.
2. **Task metadata format:** Preserve `[opencode:...]` tags in Todoist descriptions via `parseTaskDescription` / `formatTaskDescription` in `src/opencode.ts`.
3. **Optimistic mutations + offline safety:** Todoist edits should update UI optimistically with rollback/offline queue support.
4. **Multi-server OpenCode routing:** Never hardcode a single OpenCode endpoint; route through `resolveServer()` and `resolveOpenCodeBase()` in `src/opencode.ts`.
5. **Verify before finishing:** Run `npm run build` and `node --test tests/opencode-workflow.test.mjs` after TypeScript/logic changes.
