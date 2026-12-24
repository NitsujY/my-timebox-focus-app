import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  fetchSingleServerSnapshot, openCodeClient, type OpenCodeServer, loadOpenCodeConfig, parseTaskDescription,
  type OpenCodeLiveSession, type OpenCodeModelOption, type OpenCodeRepo,
} from "../lib/opencode";

export function useOpenCodeSync(
  tasksRef: RefObject<{ description?: string | null }[]>, enabled: boolean, configuredServers: OpenCodeServer[],
) {
  const [ocServerOnlineById, setOcServerOnlineById] = useState<Record<string, boolean>>({});
  const [ocModelsByServer, setOcModelsByServer] = useState<Record<string, OpenCodeModelOption[]>>(
    {},
  );
  const [ocProjectsByServer, setOcProjectsByServer] = useState<Record<string, OpenCodeRepo[]>>({});
  const [ocSessions, setOcSessions] = useState<OpenCodeLiveSession[]>([]);
  const ocSessionsRef = useRef<OpenCodeLiveSession[]>([]);
  ocSessionsRef.current = ocSessions;
  const inFlightDispatchSessionIdsRef = useRef<Set<string>>(new Set());
  const pending = useRef(new Map<string, { stale: boolean; again: boolean }>());
  const invalidatePoll = useCallback((id: string) => {
    const poll = pending.current.get(id);
    if (poll) poll.stale = poll.again = true;
  }, []);

  // One request batch per server. Coalesce events during a poll into one trailing refresh.
  const syncOpenCode = useCallback((onlyServer?: string) => {
    const servers = loadOpenCodeConfig().servers.filter(s => s.enabled !== false);
    const linked = new Set(tasksRef.current.flatMap(t => parseTaskDescription(t.description).sessions));
    const enabledIds = new Set(servers.map(s => s.id));
    for (const id of pending.current.keys()) if (!enabledIds.has(id)) pending.current.delete(id);
    setOcServerOnlineById(prev => Object.keys(prev).every(id => enabledIds.has(id)) ? prev :
      Object.fromEntries(Object.entries(prev).filter(([id]) => enabledIds.has(id))));
    setOcSessions(prev => prev.every(s => enabledIds.has(s.serverId)) ? prev : prev.filter(s => enabledIds.has(s.serverId)));
    for (const server of servers) {
      const id = server.id;
      if (onlyServer && onlyServer !== id) continue;
      const active = pending.current.get(id);
      if (active) {
        active.again = true;
        continue;
      }
      const poll = { stale: false, again: false };
      pending.current.set(id, poll);
      void fetchSingleServerSnapshot(server, linked, ocSessionsRef.current).then(snapshot => {
        if (pending.current.get(id) !== poll || poll.stale) return;
        setOcServerOnlineById(prev => prev[id] === snapshot.ok ? prev : { ...prev, [id]: snapshot.ok });
        if (!snapshot.ok) return;
        setOcModelsByServer(prev => prev[id] === snapshot.models ? prev : { ...prev, [id]: snapshot.models });
        setOcProjectsByServer(prev => prev[id] === snapshot.projects ? prev : { ...prev, [id]: snapshot.projects });
        const dispatching = new Set(inFlightDispatchSessionIdsRef.current);
        setOcSessions(prev => {
          const sessions = snapshot.sessions.map(s => dispatching.has(s.id) && !s.form && !s.permission
            ? { ...s, status: "running" as const } : s);
          const seen = new Set(sessions.map(s => s.id));
          for (const s of prev) {
            if (s.serverId !== id || (!seen.has(s.id) && dispatching.has(s.id))) sessions.push(s);
          }
          sessions.sort((a, b) => b.updatedAt - a.updatedAt);
          return JSON.stringify(prev) === JSON.stringify(sessions) ? prev : sessions;
        });
      }).finally(() => {
        if (pending.current.get(id) !== poll) return;
        pending.current.delete(id);
        if (poll.again) syncOpenCode(id);
      });
    }
  }, [tasksRef]);

  useEffect(() => {
    if (!enabled) return;
    syncOpenCode();
    const refresh = () => { if (!document.hidden) syncOpenCode(); };
    document.addEventListener("visibilitychange", refresh);
    const polls = pending.current;
    const stop = configuredServers.filter(s => s.enabled !== false).map(server => {
      const controller = new AbortController();
      const { signal } = controller;
      let scheduled: ReturnType<typeof setTimeout> | undefined;
      let reconnect: ReturnType<typeof setTimeout> | undefined;
      let connected = false;
      let lastSync = Date.now();
      const refreshServer = () => {
        lastSync = Date.now();
        syncOpenCode(server.id);
      };
      const listen = async () => {
        try {
          const events = openCodeClient(server).event.subscribe({ signal, types: [
            "session.status", "session.idle", "session.created", "session.execution.started",
            "session.execution.succeeded", "session.execution.failed", "session.execution.interrupted",
            "form.created", "form.replied", "form.cancelled", "permission.asked", "permission.replied",
          ] });
          for await (const event of events) {
            if (signal.aborted) return;
            // Streams have no replay. Always reconcile on server.connected, including reconnects.
            if (event.type === "server.connected") connected = true;
            scheduled ??= setTimeout(() => { scheduled = undefined; refreshServer(); }, 200);
          }
        } catch {
          // Proxies can block or buffer SSE. Polling remains available independently.
        } finally {
          connected = false;
          if (!signal.aborted) reconnect = setTimeout(listen, 10000);
        }
      };
      void listen();
      const timer = setInterval(() => {
        if (!connected || Date.now() - lastSync >= 15000) refreshServer();
      }, 3000);
      return () => {
        controller.abort();
        clearTimeout(reconnect);
        clearTimeout(scheduled);
        clearInterval(timer);
      };
    });
    return () => {
      polls.clear();
      stop.forEach(cleanup => cleanup());
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled, configuredServers, syncOpenCode]);

  return {
    ocConnected: Object.values(ocServerOnlineById).some(Boolean), ocServerOnlineById, ocModelsByServer,
    ocProjectsByServer, setOcProjectsByServer, ocSessions, setOcSessions, ocSessionsRef,
    syncOpenCode, invalidatePoll, inFlightDispatchSessionIdsRef,
  };
}
