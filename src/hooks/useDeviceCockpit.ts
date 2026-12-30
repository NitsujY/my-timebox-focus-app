import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildDeviceHudPayload,
  hudSignature,
  makeTestPermissionPayload,
  TEST_PERMISSION_ID,
  type DeviceEvent,
  type DeviceHudPermission,
} from "../lib/hardware/cockpitProtocol";
import {
  deviceConfig,
  deviceIsConnected,
  deviceReconnect,
  deviceSendHud,
  onDeviceEvent,
  onDeviceStatus,
} from "../lib/hardware/deviceSerial";
import { replyOpenCodePermission } from "../lib/opencode";
import { resolveTaskTriage } from "../lib/todoist/helpers";
import type { Task } from "../lib/todoist/types";
import type { AppView, useOpenCodeController } from "./useOpenCodeController";

export function useDeviceCockpit(opts: {
  enabled: boolean;
  screenOffMin: number;
  hasActiveTimer: boolean;
  focusTasks: Task[];
  bufferTasks: Task[];
  focusCap: number;
  expandedId: string | null;
  setExpandedId: (id: string | null) => void;
  setView: (v: AppView) => void;
  oc: ReturnType<typeof useOpenCodeController>;
  showToast: (msg: string, undo?: () => void) => void;
}) {
  const {
    enabled,
    screenOffMin,
    hasActiveTimer,
    focusTasks,
    bufferTasks,
    focusCap,
    expandedId,
    setExpandedId,
    setView,
    oc,
    showToast,
  } = opts;

  const [deviceConnected, setDeviceConnected] = useState(() => deviceIsConnected());
  const [testPermission, setTestPermission] = useState<DeviceHudPermission | null>(null);
  const testPermTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const hudPayload = useMemo(
    () =>
      buildDeviceHudPayload({
        focusTasks,
        bufferTasks,
        focusCap,
        queuedCount: oc.queuedForAgentTasks.length,
        expandedId,
        ocSessions: oc.ocSessions,
        servers: oc.ocConfig.servers,
        serverOnlineById: oc.ocServerOnlineById,
        testPermission,
      }),
    [
      focusTasks,
      bufferTasks,
      focusCap,
      oc.queuedForAgentTasks.length,
      expandedId,
      oc.ocSessions,
      oc.ocConfig.servers,
      oc.ocServerOnlineById,
      testPermission,
    ],
  );
  const sig = useMemo(() => hudSignature(hudPayload), [hudPayload]);

  const latestRef = useRef({
    enabled,
    screenOffMin,
    hasActiveTimer,
    hudPayload,
    focusTasks,
    bufferTasks,
    expandedId,
    oc,
  });
  latestRef.current = {
    enabled,
    screenOffMin,
    hasActiveTimer,
    hudPayload,
    focusTasks,
    bufferTasks,
    expandedId,
    oc,
  };

  // Track USB serial connection status and push current HUD + config immediately upon connect.
  useEffect(() => {
    setDeviceConnected(deviceIsConnected());
    return onDeviceStatus((connected) => {
      setDeviceConnected(connected);
      const cur = latestRef.current;
      if (connected && cur.enabled) {
        deviceConfig(cur.screenOffMin);
        if (!cur.hasActiveTimer) deviceSendHud(cur.hudPayload);
      }
    });
  }, []);

  // Push HUD on state changes (immediately so permissions appear with zero lag).
  useEffect(() => {
    if (!enabled || hasActiveTimer) return;
    deviceSendHud(hudPayload);
  }, [enabled, hasActiveTimer, sig, hudPayload]);

  // 10s heartbeat keeps ESP32 out of HUD timeout and keeps backup clock synced.
  useEffect(() => {
    if (!enabled || hasActiveTimer) return;
    const hb = setInterval(() => {
      const cur = latestRef.current;
      if (cur.enabled && !cur.hasActiveTimer) deviceSendHud(cur.hudPayload);
    }, 10_000);
    return () => clearInterval(hb);
  }, [enabled, hasActiveTimer]);

  // Handle incoming ESP32 touch events (permission decisions, lane focus, quick actions).
  useEffect(() => {
    if (!enabled) return;
    return onDeviceEvent((evt: DeviceEvent) => {
      const cur = latestRef.current;
      const combined = [...cur.focusTasks, ...cur.bufferTasks];

      if (evt.type === "perm") {
        if (evt.permId === TEST_PERMISSION_ID) {
          clearTimeout(testPermTimerRef.current);
          setTestPermission(null);
          const label =
            evt.decision === "reject"
              ? "Rejected"
              : evt.decision === "always"
                ? "Allowed always"
                : "Approved once";
          showToast(`ESP32 test permission: ${label} ✓`);
          return;
        }
        const matchedTask = combined.find(
          (t) => resolveTaskTriage(t, cur.oc.ocSessionsRef.current).liveSession?.permission?.id === evt.permId,
        );
        if (matchedTask) {
          void cur.oc.approvePermission(matchedTask, evt.decision);
          return;
        }
        const unlinked = cur.oc.ocSessionsRef.current.find((s) => s.permission?.id === evt.permId);
        if (unlinked) {
          void replyOpenCodePermission(unlinked.id, evt.permId, evt.decision, unlinked.serverId)
            .then(() => {
              cur.oc.syncOpenCode(unlinked.serverId);
              showToast(
                evt.decision === "reject"
                  ? `ESP32 rejected on ${unlinked.serverId}`
                  : evt.decision === "always"
                    ? `ESP32 allowed always on ${unlinked.serverId}`
                    : `ESP32 approved on ${unlinked.serverId}`,
              );
            })
            .catch(() => showToast("ESP32 permission reply failed"));
        }
        return;
      }

      if (evt.type === "focus") {
        const target = combined.find((t) => {
          const r = resolveTaskTriage(t, cur.oc.ocSessionsRef.current);
          if (evt.lane === "needs") {
            return r.triage === "needs_you" && Boolean(r.liveSession?.form || r.liveSession?.permission);
          }
          if (evt.lane === "running") return r.triage === "working";
          return r.triage === "needs_you" && !r.liveSession?.form && !r.liveSession?.permission;
        });
        setView("focus");
        if (target) {
          setExpandedId(target.id);
          showToast(`Focused: ${target.content}`);
        } else {
          showToast(`No tasks in ${evt.lane}`);
        }
        try {
          window.focus();
        } catch {
          /* ignore */
        }
        return;
      }

      if (evt.type === "runqueue") {
        if (!cur.oc.ocConnected) {
          showToast("OpenCode offline — cannot run queue");
          return;
        }
        if (cur.oc.queuedForAgentTasks.length === 0) {
          showToast("Agent queue is empty");
          return;
        }
        void cur.oc.runQueuedTasks();
        return;
      }

      if (evt.type === "stop") {
        const runningTasks = combined.filter(
          (t) => resolveTaskTriage(t, cur.oc.ocSessionsRef.current).triage === "working",
        );
        const target =
          (cur.expandedId && runningTasks.find((t) => t.id === cur.expandedId)) || runningTasks[0];
        if (target) {
          void cur.oc.stopTaskSession(target);
        } else {
          showToast("No running agent to stop");
        }
      }
    });
  }, [enabled, setExpandedId, setView, showToast]);

  useEffect(() => () => clearTimeout(testPermTimerRef.current), []);

  const triggerTestPermission = useCallback(() => {
    clearTimeout(testPermTimerRef.current);
    setTestPermission(makeTestPermissionPayload());
    testPermTimerRef.current = setTimeout(() => setTestPermission(null), 30_000);
    showToast("Sent test permission to ESP32 (30s)");
  }, [showToast]);

  const reconnectDevice = useCallback(async () => {
    const ok = await deviceReconnect();
    if (ok) {
      const cur = latestRef.current;
      deviceConfig(cur.screenOffMin);
      if (!cur.hasActiveTimer) deviceSendHud(cur.hudPayload);
      showToast("ESP32 connected over USB ✓");
    }
    return ok;
  }, [showToast]);

  return {
    deviceConnected,
    testPermissionActive: Boolean(testPermission),
    triggerTestPermission,
    clearTestPermission: () => {
      clearTimeout(testPermTimerRef.current);
      setTestPermission(null);
    },
    reconnectDevice,
  };
}
