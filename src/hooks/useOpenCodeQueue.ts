import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  deriveTaskMetaStatus,
  formatTaskDescription,
  OpenCodeConnectionError,
  parseTaskDescription,
  resolveServer,
  type OpenCodeConfig,
  type OpenCodeLiveSession,
  type TaskMetaStatus,
} from "../lib/opencode";
import { mutate } from "../lib/todoist/api";
import { deriveTitleFromPrompt, sortTasks } from "../lib/todoist/helpers";
import type { RoleMap, Task } from "../lib/todoist/types";

export function useOpenCodeQueue(opts: {
  token: string;
  tasks: Task[];
  setTasks: React.Dispatch<React.SetStateAction<Task[]>>;
  roles: RoleMap;
  ocConfig: OpenCodeConfig;
  ocConnected: boolean;
  ocServerOnlineById: Record<string, boolean>;
  ocSessions: OpenCodeLiveSession[];
  launchingQueueRef: RefObject<Set<string>>;
  queueFailCooldownRef: RefObject<Map<string, number>>;
  autoPilotFailedRef: RefObject<Set<string>>;
  handToAgent: (
    t: Task,
    customPrompt?: string,
    serverOverride?: string,
    modelOverride?: string,
    repoOverride?: string,
    noteOverride?: string,
    keepSection?: boolean,
  ) => Promise<void>;
  updateTask: (id: string, fields: { content?: string; description?: string }) => Promise<void>;
  showToast: (msg: string) => void;
}) {
  const {
    token,
    tasks,
    setTasks,
    roles,
    ocConfig,
    ocConnected,
    ocServerOnlineById,
    ocSessions,
    launchingQueueRef,
    queueFailCooldownRef,
    autoPilotFailedRef,
    handToAgent,
    updateTask,
    showToast,
  } = opts;

  const [autoPilot, setAutoPilot] = useState(false);
  const queueRetryTimerRef = useRef<number | null>(null);
  const syncedMetaStatusRef = useRef<Map<string, TaskMetaStatus>>(new Map());
  const syncedAutoTitleIdsRef = useRef<Set<string>>(new Set());

  // Sync OpenCode auto-generated session titles back to Todoist tasks
  useEffect(() => {
    if (!token || ocSessions.length === 0 || tasks.length === 0) return;
    const sessionById = new Map(ocSessions.map((sess) => [sess.id, sess]));
    for (const t of tasks) {
      if (t.id.startsWith("tmp-") || syncedAutoTitleIdsRef.current.has(t.id)) continue;
      const meta = parseTaskDescription(t.description);
      if (!meta.prompt || meta.sessions.length === 0) continue;
      if (t.content !== deriveTitleFromPrompt(meta.prompt)) continue;
      const genTitle = sessionById.get(meta.sessions[0])?.title?.trim();
      if (
        !genTitle ||
        genTitle === "Untitled session" ||
        /^New session\b/i.test(genTitle) ||
        genTitle === t.content
      ) {
        continue;
      }
      syncedAutoTitleIdsRef.current.add(t.id);
      setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, content: genTitle } : x)));
      void mutate(token, {
        path: `/tasks/${t.id}`,
        method: "POST",
        body: { content: genTitle },
      }).catch(() => syncedAutoTitleIdsRef.current.delete(t.id));
    }
  }, [ocSessions, tasks, token, setTasks]);

  const queuedForAgentTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          !t.id.startsWith("tmp-") &&
          (t.section_id === roles.focus || (roles.buffer && t.section_id === roles.buffer)) &&
          Boolean(parseTaskDescription(t.description).queued),
      ),
    [tasks, roles.focus, roles.buffer],
  );

  const runQueuedTasks = useCallback(
    async (list: Task[] = queuedForAgentTasks) => {
      if (!ocConnected) return;
      if (queueRetryTimerRef.current !== null) {
        window.clearTimeout(queueRetryTimerRef.current);
        queueRetryTimerRef.current = null;
      }
      const now = Date.now();
      let earliestRetryMs = Infinity;
      for (const t of list) {
        if (launchingQueueRef.current.has(t.id)) {
          earliestRetryMs = Math.min(earliestRetryMs, 60_000);
          continue;
        }
        const meta = parseTaskDescription(t.description);
        const srv = resolveServer(meta.server || ocConfig.defaultServerId, ocConfig);
        if (!ocServerOnlineById[srv.id]) continue;
        const elapsed = now - (queueFailCooldownRef.current.get(t.id) ?? 0);
        if (elapsed < 60_000) {
          earliestRetryMs = Math.min(earliestRetryMs, 60_000 - elapsed);
          continue;
        }
        launchingQueueRef.current.add(t.id);
        try {
          await handToAgent(t, undefined, srv.id, undefined, undefined, undefined, true);
          queueFailCooldownRef.current.delete(t.id);
        } catch (error) {
          if (!(error instanceof OpenCodeConnectionError)) continue;
          queueFailCooldownRef.current.set(t.id, Date.now());
          earliestRetryMs = Math.min(earliestRetryMs, 60_000);
        } finally {
          launchingQueueRef.current.delete(t.id);
        }
      }
      if (Number.isFinite(earliestRetryMs)) {
        queueRetryTimerRef.current = window.setTimeout(() => {
          queueRetryTimerRef.current = null;
          void runQueuedTasksRef.current();
        }, Math.max(1000, earliestRetryMs + 250));
      }
    },
    [
      ocConnected,
      queuedForAgentTasks,
      launchingQueueRef,
      queueFailCooldownRef,
      ocConfig,
      ocServerOnlineById,
      handToAgent,
    ],
  );

  const runQueuedTasksRef = useRef(runQueuedTasks);
  runQueuedTasksRef.current = runQueuedTasks;

  const queuedKey = useMemo(
    () => queuedForAgentTasks.map((t) => `${t.id}:${t.description ?? ""}`).sort().join(","),
    [queuedForAgentTasks],
  );
  const onlineServersKey = useMemo(
    () =>
      Object.entries(ocServerOnlineById)
        .filter(([, ok]) => ok)
        .map(([id]) => id)
        .sort()
        .join(","),
    [ocServerOnlineById],
  );

  useEffect(() => {
    if (ocConnected && ocConfig.autoRunQueued && queuedForAgentTasks.length > 0) {
      void runQueuedTasksRef.current(queuedForAgentTasks);
    }
  }, [
    ocConnected,
    ocConfig.autoRunQueued,
    ocConfig.defaultServerId,
    onlineServersKey,
    queuedKey,
    queuedForAgentTasks,
  ]);

  useEffect(
    () => () => {
      if (queueRetryTimerRef.current !== null) window.clearTimeout(queueRetryTimerRef.current);
    },
    [],
  );

  // Mirror OpenCode/section state into [opencode:... status=...]
  useEffect(() => {
    if (!token) return;
    for (const t of tasks) {
      if (t.id.startsWith("tmp-")) continue;
      const meta = parseTaskDescription(t.description);
      const isOc = Boolean(
        meta.server || meta.repo || meta.prompt || meta.queued || meta.sessions.length > 0 || meta.status,
      );
      if (!isOc) continue;
      const linked = meta.sessions
        .map((sid) => ocSessions.find((s) => s.id === sid))
        .filter((s): s is OpenCodeLiveSession => Boolean(s));
      const nextStatus = deriveTaskMetaStatus(t, roles, meta, linked[linked.length - 1]);
      if (meta.status === nextStatus) {
        syncedMetaStatusRef.current.set(t.id, nextStatus);
        continue;
      }
      if (syncedMetaStatusRef.current.get(t.id) === nextStatus) continue;
      syncedMetaStatusRef.current.set(t.id, nextStatus);
      const nextDesc = formatTaskDescription({ ...meta, status: nextStatus });
      if (nextDesc !== (t.description ?? "")) {
        void updateTask(t.id, { description: nextDesc }).catch(() => {});
      }
    }
  }, [token, tasks, ocSessions, roles, updateTask]);

  // Sequential Auto-Loop over unstarted Focus & Backlog tasks
  useEffect(() => {
    if (!autoPilot || !ocConnected || ocSessions.some((s) => s.status === "running")) return;
    const isUnstarted = (t: Task) =>
      !launchingQueueRef.current.has(t.id) &&
      !autoPilotFailedRef.current.has(t.id) &&
      parseTaskDescription(t.description).sessions.length === 0;
    const nextFocus = sortTasks(
      tasks.filter((t) => !t.id.startsWith("tmp-") && t.section_id === roles.focus),
    ).find(isUnstarted);
    const nextBacklog = sortTasks(
      tasks.filter(
        (t) => !t.id.startsWith("tmp-") && (t.section_id == null || t.section_id === roles.backlog),
      ),
    ).find(isUnstarted);
    const target = nextFocus ?? nextBacklog;
    if (!target) {
      setAutoPilot(false);
      showToast("Auto-Loop finished all unstarted Focus & Backlog tasks");
      return;
    }
    const meta = parseTaskDescription(target.description);
    const srv = resolveServer(meta.server || ocConfig.defaultServerId, ocConfig);
    if (!ocServerOnlineById[srv.id]) return;
    const base = meta.prompt || meta.note || target.content;
    const prompt = !nextFocus
      ? `Rough backlog idea: "${target.content}"\n${base}\n\nDo NOT implement yet. Inspect the codebase, propose a concise 3-bullet plan, and call the \`question\` tool to ask for my confirmation and any missing requirements.`
      : `${base}\n\nComplete the majority of this task end-to-end (implement, verify/build, and summarize what was done). If blocked by an ambiguity or decision, call the \`question\` tool and wait for my answer. Do NOT close the Todoist task; leave it parked for my review.`;

    launchingQueueRef.current.add(target.id);
    void handToAgent(target, prompt, srv.id, undefined, undefined, undefined, true)
      .catch(() => autoPilotFailedRef.current.add(target.id))
      .finally(() => launchingQueueRef.current.delete(target.id));
  }, [
    autoPilot,
    ocConnected,
    ocSessions,
    tasks,
    roles.focus,
    roles.backlog,
    ocConfig,
    ocServerOnlineById,
    launchingQueueRef,
    autoPilotFailedRef,
    handToAgent,
    showToast,
  ]);

  return { autoPilot, setAutoPilot, queuedForAgentTasks, runQueuedTasks };
}
