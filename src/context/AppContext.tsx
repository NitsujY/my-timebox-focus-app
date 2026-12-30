import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useDeviceCockpit } from "../hooks/useDeviceCockpit";
import { useJiraSync } from "../hooks/useJiraSync";
import { useOpenCodeController, type AppView } from "../hooks/useOpenCodeController";
import { useTaskTimers } from "../hooks/useTaskTimers";
import { useTodoistStore } from "../hooks/useTodoistStore";
import {
  clearTaskDraft,
  extractJiraKey,
  formatTaskDescription,
  interruptOpenCodeSession,
  parseTaskDescription,
  type OpenCodeLiveSession,
} from "../lib/opencode";
import { createTodoistTask } from "../lib/todoist/addTask";
import { mutate, todayStr } from "../lib/todoist/api";
import { sortTasks } from "../lib/todoist/helpers";
import type { AddExtra, Task } from "../lib/todoist/types";

function useAppValue() {
  const [view, setView] = useState<AppView>("focus");
  const [activeTimer, setActiveTimer] = useState<{ task: Task; minutes: number } | null>(null);
  const [toast, setToast] = useState<{ msg: string; undo?: () => void } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const showToast = useCallback((msg: string, undo?: () => void) => {
    setToast({ msg, undo });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3000);
  }, []);

  const jiraTransitionRef = useRef<
    (key: string, stage: "in_progress" | "in_review" | "done", srv?: string) => void
  >(() => {});

  const todoist = useTodoistStore(showToast);
  const oc = useOpenCodeController({
    todoist,
    view,
    setView,
    showToast,
    onJiraTransition: (key, stage, srv) => jiraTransitionRef.current(key, stage, srv),
  });
  const timers = useTaskTimers({
    expandedId: todoist.expandedId,
    tasksRef: todoist.tasksRef,
    ocSessionsRef: oc.ocSessionsRef,
    hasActiveTimer: Boolean(activeTimer),
    showToast,
  });

  const addTask = useCallback(
    (raw: string, fallbackSection?: string, extra?: AddExtra) =>
      createTodoistTask({ raw, fallbackSection, extra, todoist, oc, setView, showToast }),
    [todoist, oc, showToast],
  );

  const linkedSessionIds = useMemo(() => {
    const s = new Set<string>(oc.ignoredOcIds);
    for (const t of todoist.tasks) {
      for (const sid of parseTaskDescription(t.description).sessions) s.add(sid);
    }
    for (const sess of todoist.sessions) {
      for (const sid of sess.opencode_sessions ?? []) s.add(sid);
    }
    return s;
  }, [todoist.tasks, todoist.sessions, oc.ignoredOcIds]);

  const jira = useJiraSync({
    tasks: todoist.tasks,
    tasksRef: todoist.tasksRef,
    roles: todoist.roles,
    ocConnected: oc.ocConnected,
    ocConfig: oc.ocConfig,
    ocSessions: oc.ocSessions,
    ocModelsByServer: oc.ocModelsByServer,
    ocProjectsByServer: oc.ocProjectsByServer,
    linkedSessionIds,
    addTask,
    setExpandedId: todoist.setExpandedId,
    showToast,
  });
  jiraTransitionRef.current = jira.triggerJiraTransition;

  const unlinkedOcSessions = useMemo(
    () =>
      oc.ocSessions.filter(
        (s) =>
          !linkedSessionIds.has(s.id) &&
          !jira.jiraMatchedSessionIds.has(s.id) &&
          Date.now() - s.updatedAt < 24 * 3600_000,
      ),
    [oc.ocSessions, linkedSessionIds, jira.jiraMatchedSessionIds],
  );

  const completeTask = useCallback(
    async (t: Task) => {
      clearTaskDraft(t.id);
      const meta = parseTaskDescription(t.description);
      const jiraKey = (meta.jira || extractJiraKey(t.content) || "").toUpperCase();
      if (jiraKey) {
        void jira.triggerJiraTransition(jiraKey, "done", meta.server || oc.ocConfig.defaultServerId);
      }
      if (todoist.prefs.completeAction === "done" && todoist.roles.done) {
        await todoist.moveTo(t, todoist.roles.done);
      } else {
        try {
          const isOc = Boolean(
            meta.server || meta.repo || meta.prompt || meta.queued || meta.sessions.length > 0 || meta.status,
          );
          if (isOc && meta.status !== "done") {
            await oc
              .updateTask(t.id, {
                description: formatTaskDescription({ ...meta, queued: false, status: "done" }),
              })
              .catch(() => {});
          }
          await mutate(todoist.token, { path: `/tasks/${t.id}/close`, method: "POST" });
          todoist.setTasks((ts) => ts.filter((x) => x.id !== t.id));
        } catch {
          showToast("Complete failed");
        }
      }
    },
    [todoist, oc, jira, showToast],
  );

  const completeWithLog = useCallback(
    (t: Task) => {
      const meta = parseTaskDescription(t.description);
      for (const sid of meta.sessions) {
        const live = oc.ocSessions.find((s) => s.id === sid);
        if (live?.status === "running" || live?.status === "question") {
          void interruptOpenCodeSession(sid, live.serverId).catch(() =>
            showToast(`Could not stop the agent on ${live.serverId}`),
          );
        }
      }
      const hSec = timers.humanSecBy[t.id] ?? 0;
      const aSec = timers.agentSecBy[t.id] ?? 0;
      const hMin = hSec > 0 ? Math.max(1, Math.round(hSec / 60)) : 0;
      const aMin = aSec > 0 ? Math.max(1, Math.round(aSec / 60)) : 0;
      const planned = t.duration?.amount ?? todoist.prefs.defaultMinutes;
      const loggedToday = todoist.sessions.some(
        (s) => s.task_id === t.id && new Date(s.timestamp).toDateString() === todayStr(),
      );
      if (hMin > 0 || aMin > 0 || !loggedToday) {
        todoist.logSession({
          task_id: t.id,
          task_name: t.content,
          planned_minutes: planned,
          actual_minutes: hMin > 0 ? hMin : loggedToday ? 0 : planned,
          agent_minutes: aMin || undefined,
          opencode_sessions: meta.sessions.length ? meta.sessions : undefined,
          repo: meta.repo || undefined,
          completed: true,
          timestamp: Date.now(),
        });
      }
      timers.clearTaskTime(t.id);
      void completeTask(t);
    },
    [oc.ocSessions, timers, todoist, completeTask, showToast],
  );

  const trackOcSession = useCallback(
    async (s: OpenCodeLiveSession) => {
      const title = s.title.trim() || `Session ${s.id.slice(0, 8)}`;
      const id = await addTask(title, todoist.roles.focus, {
        repo: s.repoShort,
        server: s.serverId,
        model: s.modelKey,
        sessions: [s.id],
        targetRole: "focus",
        captureFields: { duration: undefined, priority: undefined, sectionName: undefined },
      });
      if (id) {
        todoist.setExpandedId(id);
        showToast(`Tracked "${title}" (${s.serverId}) in Focus`);
      }
    },
    [addTask, todoist, showToast],
  );

  const parkTask = useCallback(
    async (t: Task, reason?: string) => {
      const cleanReason = reason?.trim() || undefined;
      const meta = parseTaskDescription(t.description);
      const nextDesc = formatTaskDescription({
        ...meta,
        queued: false,
        status: meta.status === "queued" ? undefined : meta.status,
        parked: true,
        wait: cleanReason,
      });
      if (nextDesc !== (t.description ?? "").trim()) {
        await todoist.updateTask(t.id, { description: nextDesc });
      }
      let targetSectionId = todoist.roles.waiting;
      if (!targetSectionId && todoist.token && todoist.projectId) {
        try {
          const created = await todoist.createSection("Waiting", todoist.projectId);
          targetSectionId = created.id;
          todoist.updateRoles({ ...todoist.roles, waiting: created.id });
        } catch {
          /* offline or API failure: fall back to backlog with park=1 metadata */
        }
      }
      if (!targetSectionId) targetSectionId = todoist.roles.backlog;
      if (targetSectionId && t.section_id !== targetSectionId) {
        await todoist.moveTo(t, targetSectionId);
      }
      showToast(cleanReason ? `Parked in Waiting: ${cleanReason}` : "Parked in Waiting");
    },
    [todoist, showToast],
  );

  const unparkTask = useCallback(
    async (t: Task) => {
      const meta = parseTaskDescription(t.description);
      if (meta.parked || meta.wait) {
        const nextDesc = formatTaskDescription({
          ...meta,
          parked: undefined,
          wait: undefined,
        });
        if (nextDesc !== (t.description ?? "").trim()) {
          await todoist.updateTask(t.id, { description: nextDesc });
        }
      }
      if (todoist.roles.focus && t.section_id !== todoist.roles.focus) {
        await todoist.moveTo(t, todoist.roles.focus);
      }
      showToast(`Moved "${t.content}" to Focus`);
    },
    [todoist, showToast],
  );

  const focusTasks = useMemo(
    () => sortTasks(todoist.tasks.filter((t) => t.section_id === todoist.roles.focus)),
    [todoist.tasks, todoist.roles.focus],
  );
  const bufferTasks = useMemo(
    () =>
      todoist.prefs.bufferOn
        ? todoist.tasks.filter((t) => t.section_id === todoist.roles.buffer)
        : [],
    [todoist.tasks, todoist.prefs.bufferOn, todoist.roles.buffer],
  );
  const waitingTasks = useMemo(
    () =>
      sortTasks(
        todoist.tasks.filter((t) => {
          if (todoist.roles.waiting && t.section_id === todoist.roles.waiting) return true;
          const isBacklogOrUnsectioned =
            t.section_id == null || t.section_id === todoist.roles.backlog;
          return isBacklogOrUnsectioned && Boolean(parseTaskDescription(t.description).parked);
        }),
      ),
    [todoist.tasks, todoist.roles.waiting, todoist.roles.backlog],
  );
  const backlogTasks = useMemo(() => {
    const waitingIds = new Set(waitingTasks.map((t) => t.id));
    return sortTasks(
      todoist.tasks.filter(
        (t) =>
          !waitingIds.has(t.id) &&
          (t.section_id == null || t.section_id === todoist.roles.backlog),
      ),
    );
  }, [todoist.tasks, todoist.roles.backlog, waitingTasks]);
  const doneTasks = useMemo(
    () => todoist.tasks.filter((t) => t.section_id === todoist.roles.done),
    [todoist.tasks, todoist.roles.done],
  );
  const otherProjects = useMemo(
    () => todoist.projects.filter((p) => p.id !== todoist.projectId),
    [todoist.projects, todoist.projectId],
  );

  const device = useDeviceCockpit({
    enabled: todoist.prefs.deviceOn,
    screenOffMin: todoist.prefs.screenOffMin,
    hasActiveTimer: Boolean(activeTimer),
    focusTasks,
    bufferTasks,
    focusCap: todoist.prefs.focusCap,
    expandedId: todoist.expandedId,
    setExpandedId: todoist.setExpandedId,
    setView,
    oc,
    showToast,
  });

  return {
    view,
    setView,
    activeTimer,
    setActiveTimer,
    toast,
    setToast,
    showToast,
    todoist,
    oc,
    timers,
    jira,
    device,
    addTask,
    completeTask,
    completeWithLog,
    trackOcSession,
    unlinkedOcSessions,
    parkTask,
    unparkTask,
    focusTasks,
    bufferTasks,
    waitingTasks,
    backlogTasks,
    doneTasks,
    otherProjects,
  };
}

type AppContextValue = ReturnType<typeof useAppValue>;
const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const value = useAppValue();
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
