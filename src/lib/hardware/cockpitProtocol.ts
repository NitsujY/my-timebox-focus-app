// Pure protocol helpers for the ESP32 Cockpit Companion (v3: Agent Fleet HUD + Permission Deck).
// Keep browser/React-free and use explicit .ts extensions so `node --test` can import directly.

import { parseTaskDescription } from "../opencode/meta.ts";
import type { OpenCodeLiveSession, OpenCodeServer } from "../opencode/types.ts";
import { resolveTaskTriage } from "../todoist/helpers.ts";
import type { Task } from "../todoist/types.ts";

export type DevicePermissionDecision = "once" | "always" | "reject";
export type DeviceFocusLane = "needs" | "running" | "review";

export type DeviceEvent =
  | { type: "extend" | "logstop" | "complete"; minutes?: number; session?: string }
  | { type: "perm"; permId: string; decision: DevicePermissionDecision }
  | { type: "focus"; lane: DeviceFocusLane }
  | { type: "runqueue" }
  | { type: "stop" };

export type DeviceHudServer = {
  id: string;
  ok: 0 | 1;
};

export type DeviceHudSelected = {
  id: string;
  title: string;
  srv?: string;
  st: "needs" | "running" | "review" | "queued";
};

export type DeviceHudPermission = {
  id: string;
  sid: string;
  srv: string;
  task: string;
  act: string;
  res: string;
};

export type DeviceHudPayload = {
  needs: number;
  running: number;
  review: number;
  queued: number;
  focus: number;
  cap: number;
  sel?: DeviceHudSelected;
  srvs: DeviceHudServer[];
  perm?: DeviceHudPermission;
};

export const TEST_PERMISSION_ID = "__test_perm__";

/**
 * Adafruit GFX's built-in bitmap font only renders printable ASCII (0x20..0x7E).
 * Normalize common typography, collapse whitespace, strip non-ASCII, and cap length.
 */
export function sanitizeDeviceText(raw: string | undefined | null, maxLen: number): string {
  if (!raw || maxLen <= 0) return "";
  const normalized = raw
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u2192/g, "->")
    .replace(/\u2190/g, "<-")
    .replace(/\s+/g, " ")
    .replace(/[^\x20-\x7E]/g, "")
    .trim();
  if (normalized.length <= maxLen) return normalized;
  if (maxLen <= 3) return normalized.slice(0, maxLen);
  return `${normalized.slice(0, maxLen - 3).trimEnd()}...`;
}

export function parseDeviceEventLine(line: string, activeTimerSession = ""): DeviceEvent | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("EVT ")) return null;
  const body = trimmed.slice(4).trim();
  if (!body) return null;

  if (body === "extend") return { type: "extend", minutes: 5, session: activeTimerSession };
  if (body === "logstop") return { type: "logstop", session: activeTimerSession };
  if (body === "complete") return { type: "complete", session: activeTimerSession };
  if (body === "runqueue") return { type: "runqueue" };
  if (body === "stop") return { type: "stop" };

  if (body.startsWith("focus:")) {
    const lane = body.slice("focus:".length);
    if (lane === "needs" || lane === "running" || lane === "review") {
      return { type: "focus", lane };
    }
    return null;
  }

  if (body.startsWith("perm:")) {
    const rest = body.slice("perm:".length);
    const lastColon = rest.lastIndexOf(":");
    if (lastColon <= 0) return null;
    const permId = rest.slice(0, lastColon).trim();
    const decision = rest.slice(lastColon + 1).trim();
    if (!permId) return null;
    if (decision === "once" || decision === "always" || decision === "reject") {
      return { type: "perm", permId, decision };
    }
    return null;
  }

  return null;
}

export interface BuildHudInput {
  focusTasks: Task[];
  bufferTasks: Task[];
  focusCap: number;
  queuedCount: number;
  expandedId: string | null;
  ocSessions: OpenCodeLiveSession[];
  servers: OpenCodeServer[];
  serverOnlineById: Record<string, boolean>;
  testPermission?: DeviceHudPermission | null;
}

function formatPermResources(resources: readonly string[] | undefined): string {
  const joined = (resources ?? []).filter(Boolean).join(" ").trim();
  return sanitizeDeviceText(joined || "(no details)", 105);
}

function mapTriageToSelectedStatus(
  triage: ReturnType<typeof resolveTaskTriage>,
): DeviceHudSelected["st"] {
  if (triage.triage === "working") return "running";
  if (triage.triage === "needs_you") {
    return triage.liveSession?.form || triage.liveSession?.permission ? "needs" : "review";
  }
  return "queued";
}

export function buildDeviceHudPayload(input: BuildHudInput): DeviceHudPayload {
  const seen = new Set<string>();
  const combinedTasks = [...input.focusTasks, ...input.bufferTasks].filter(
    (t) => !seen.has(t.id) && Boolean(seen.add(t.id)),
  );

  let needs = 0;
  let running = 0;
  let review = 0;
  let firstPerm: DeviceHudPermission | undefined;
  let firstNeedsTask: Task | undefined;
  let firstRunningTask: Task | undefined;

  for (const t of combinedTasks) {
    const r = resolveTaskTriage(t, input.ocSessions);
    if (r.triage === "working") {
      running++;
      if (!firstRunningTask) firstRunningTask = t;
    } else if (r.triage === "needs_you") {
      if (r.liveSession?.form || r.liveSession?.permission) {
        needs++;
        if (!firstNeedsTask) firstNeedsTask = t;
      } else {
        review++;
      }
    }
    if (!firstPerm && r.liveSession?.permission) {
      const p = r.liveSession.permission;
      firstPerm = {
        id: sanitizeDeviceText(p.id, 64),
        sid: sanitizeDeviceText(r.liveSession.id, 48),
        srv: sanitizeDeviceText(r.liveSession.serverId, 16),
        task: sanitizeDeviceText(t.content, 36),
        act: sanitizeDeviceText(p.action || "action", 24),
        res: formatPermResources(p.resources),
      };
    }
  }

  // Also catch pending permissions from any unlinked live session so the desk display never misses one.
  if (!firstPerm) {
    const unlinkedPermSession = input.ocSessions.find((s) => Boolean(s.permission));
    if (unlinkedPermSession?.permission) {
      const p = unlinkedPermSession.permission;
      firstPerm = {
        id: sanitizeDeviceText(p.id, 64),
        sid: sanitizeDeviceText(unlinkedPermSession.id, 48),
        srv: sanitizeDeviceText(unlinkedPermSession.serverId, 16),
        task: sanitizeDeviceText(unlinkedPermSession.title || "OpenCode session", 36),
        act: sanitizeDeviceText(p.action || "action", 24),
        res: formatPermResources(p.resources),
      };
    }
  }

  const activePerm = input.testPermission ?? firstPerm;

  const selectedTask =
    (input.expandedId && combinedTasks.find((t) => t.id === input.expandedId)) ||
    firstNeedsTask ||
    firstRunningTask ||
    combinedTasks[0];

  let sel: DeviceHudSelected | undefined;
  if (selectedTask) {
    const r = resolveTaskTriage(selectedTask, input.ocSessions);
    const meta = parseTaskDescription(selectedTask.description);
    const srv = r.liveSession?.serverId || meta.server;
    sel = {
      id: sanitizeDeviceText(selectedTask.id, 32),
      title: sanitizeDeviceText(selectedTask.content, 34),
      ...(srv ? { srv: sanitizeDeviceText(srv, 14) } : {}),
      st: mapTriageToSelectedStatus(r),
    };
  }

  const srvs: DeviceHudServer[] = input.servers
    .filter((s) => s.enabled !== false)
    .slice(0, 4)
    .map((s) => ({
      id: sanitizeDeviceText(s.id, 12),
      ok: input.serverOnlineById[s.id] ? 1 : 0,
    }));

  return {
    needs,
    running,
    review,
    queued: input.queuedCount,
    focus: input.focusTasks.length,
    cap: input.focusCap,
    ...(sel ? { sel } : {}),
    srvs,
    ...(activePerm ? { perm: activePerm } : {}),
  };
}

export function hudSignature(payload: DeviceHudPayload): string {
  return JSON.stringify(payload);
}

export function makeTestPermissionPayload(): DeviceHudPermission {
  return {
    id: TEST_PERMISSION_ID,
    sid: "test-session",
    srv: "local",
    task: "Test: Verify ESP32 approval deck",
    act: "bash",
    res: "npm test && echo 'ESP32 permission deck works!'",
  };
}
