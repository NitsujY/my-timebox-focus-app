import { useCallback, useRef, useState } from "react";
import {
  formatTaskDescription,
  formAnswer,
  interruptOpenCodeSession,
  invalidateSessionSummary,
  loadOpenCodeConfig,
  parseTaskDescription,
  replyOpenCodeForm,
  replyOpenCodePermission,
  sendOpenCodePrompt,
  type OpenCodeConfig,
  type OpenCodeFileAttachment,
  type OpenCodeFormRequest,
  type OpenCodeLiveSession,
} from "../lib/opencode";
import { load, save } from "../lib/storage";
import { resolveTaskTriage } from "../lib/todoist/helpers";
import type { Task } from "../lib/todoist/types";
import { dispatchTaskToAgent } from "./dispatchTaskToAgent";
import { useOpenCodeConfig } from "./useOpenCodeConfig";
import { useOpenCodeQueue } from "./useOpenCodeQueue";
import { useOpenCodeSync } from "./useOpenCodeSync";
import type { useTodoistStore } from "./useTodoistStore";

export type AppView = "focus" | "backlog" | "review" | "analysis" | "settings";

export function useOpenCodeController(opts: {
  todoist: ReturnType<typeof useTodoistStore>;
  view: AppView;
  setView: (v: AppView | ((cur: AppView) => AppView)) => void;
  showToast: (msg: string, undo?: () => void) => void;
  onJiraTransition: (key: string, stage: "in_progress" | "in_review" | "done", srv?: string) => void;
}) {
  const { todoist, view, setView, showToast, onJiraTransition } = opts;
  const { token, projectId, tasks, setTasks, tasksRef, tmpIdMapRef, roles, setExpandedId, moveTo } =
    todoist;

  const [ocConfig, setOcConfig] = useState<OpenCodeConfig>(() => loadOpenCodeConfig());
  const sync = useOpenCodeSync(tasksRef, Boolean(token && projectId), ocConfig.servers);
  const {
    ocConnected,
    ocServerOnlineById,
    ocModelsByServer,
    ocProjectsByServer,
    setOcProjectsByServer,
    ocSessions,
    setOcSessions,
    ocSessionsRef,
    syncOpenCode,
    invalidatePoll,
    inFlightDispatchSessionIdsRef,
  } = sync;

  const configCtrl = useOpenCodeConfig({
    token,
    projectId,
    view,
    setView,
    ocConfig,
    setOcConfig,
    syncOpenCode,
    setOcProjectsByServer,
    showToast,
  });

  const [ignoredOcIds, setIgnoredOcIds] = useState<string[]>(() => load("tb_ignored_oc", []));
  const [failedRuns, setFailedRuns] = useState<Map<string, string>>(new Map());
  const abortedDispatchRef = useRef<Set<string>>(new Set());
  const inFlightSessionByTaskRef = useRef<Map<string, { sid: string; serverId: string }>>(new Map());
  const launchingQueueRef = useRef<Set<string>>(new Set());
  const queueFailCooldownRef = useRef<Map<string, number>>(new Map());
  const autoPilotFailedRef = useRef<Set<string>>(new Set());
  const submittingForms = useRef(new Set<string>());

  const updateTask = useCallback(
    (id: string, fields: { content?: string; description?: string }) =>
      todoist.updateTask(id, fields, {
        ocSessions: ocSessionsRef.current,
        defaultServerId: ocConfig.defaultServerId,
        syncOpenCode,
      }),
    [todoist, ocSessionsRef, ocConfig.defaultServerId, syncOpenCode],
  );

  const handToAgent = useCallback(
    (
      t: Task,
      customPrompt?: string,
      serverOverride?: string,
      modelOverride?: string,
      repoOverride?: string,
      noteOverride?: string,
      keepSection = false,
      files?: OpenCodeFileAttachment[],
    ) =>
      dispatchTaskToAgent({
        t,
        customPrompt,
        serverOverride,
        modelOverride,
        repoOverride,
        noteOverride,
        keepSection,
        files,
        tmpIdMapRef,
        tasksRef,
        setTasks,
        roles,
        moveTo,
        setView,
        setExpandedId,
        ocSessionsRef,
        setOcSessions,
        ocConfig,
        ocModelsByServer,
        ocProjectsByServer,
        inFlightDispatchSessionIdsRef,
        inFlightSessionByTaskRef,
        abortedDispatchRef,
        setFailedRuns,
        onJiraTransition,
        updateTask,
        invalidatePoll,
        syncOpenCode,
        showToast,
      }),
    [
      tmpIdMapRef,
      tasksRef,
      setTasks,
      roles,
      moveTo,
      setView,
      setExpandedId,
      ocSessionsRef,
      setOcSessions,
      ocConfig,
      ocModelsByServer,
      ocProjectsByServer,
      inFlightDispatchSessionIdsRef,
      onJiraTransition,
      updateTask,
      invalidatePoll,
      syncOpenCode,
      showToast,
    ],
  );

  const queueCtrl = useOpenCodeQueue({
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
  });

  const dispatchTask = useCallback(
    async (...args: Parameters<typeof handToAgent>) => {
      const [task] = args;
      if (launchingQueueRef.current.has(task.id)) return;
      launchingQueueRef.current.add(task.id);
      try {
        await handToAgent(...args);
      } catch {
        /* surfaced in handToAgent */
      } finally {
        launchingQueueRef.current.delete(task.id);
      }
    },
    [handToAgent],
  );

  const launchSavedTask = useCallback(
    (task: Task) => dispatchTask(task, undefined, undefined, undefined, undefined, undefined, true),
    [dispatchTask],
  );

  const resumeAfterDecision = useCallback(
    (live: OpenCodeLiveSession, kind: "form" | "permission") => {
      invalidatePoll(live.serverId);
      setOcSessions((prev) =>
        prev.map((session) => {
          if (session.id !== live.id || session[kind]?.id !== live[kind]?.id) return session;
          const next = { ...session, [kind]: undefined };
          next.status = next.form || next.permission ? "question" : "running";
          return next;
        }),
      );
    },
    [invalidatePoll, setOcSessions],
  );

  const approvePermission = useCallback(
    async (t: Task, decision: "once" | "always" | "reject" = "once") => {
      const { liveSession: live } = resolveTaskTriage(t, ocSessionsRef.current);
      if (!live?.permission) return;
      try {
        await replyOpenCodePermission(live.id, live.permission.id, decision, live.serverId);
        resumeAfterDecision(live, "permission");
        invalidateSessionSummary(live.id);
        syncOpenCode(live.serverId);
        showToast(
          decision === "reject"
            ? `Rejected on ${live.serverId}`
            : decision === "always"
              ? `Allowed always on ${live.serverId}`
              : `Approved on ${live.serverId}`,
        );
      } catch {
        showToast("Permission reply failed");
      }
    },
    [ocSessionsRef, resumeAfterDecision, syncOpenCode, showToast],
  );

  const answerFormOption = useCallback(
    async (
      t: Task,
      form: OpenCodeFormRequest,
      answers: Record<string, string | string[]>,
      label: string,
      steerPrompt?: string,
    ) => {
      const { liveSession: live } = resolveTaskTriage(t, ocSessionsRef.current);
      if (live?.form?.id !== form.id || submittingForms.current.has(form.id)) return false;
      submittingForms.current.add(form.id);
      try {
        await replyOpenCodeForm(live.id, form.id, formAnswer(form, answers), live.serverId);
        resumeAfterDecision(live, "form");
        invalidateSessionSummary(live.id);
        if (steerPrompt?.trim()) {
          try {
            await sendOpenCodePrompt(live.id, steerPrompt.trim(), live.serverId, {
              preserveForms: true,
              directory: live.directory,
            });
          } catch {
            showToast("Answer accepted; follow-up message failed");
            return true;
          }
        }
        showToast(`Answered “${label}” on ${live.serverId}`);
        return true;
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Couldn't submit answer");
        return false;
      } finally {
        submittingForms.current.delete(form.id);
        syncOpenCode(live.serverId);
      }
    },
    [ocSessionsRef, resumeAfterDecision, syncOpenCode, showToast],
  );

  const stopTaskSession = useCallback(
    async (t: Task) => {
      abortedDispatchRef.current.add(t.id);
      launchingQueueRef.current.delete(t.id);
      queueFailCooldownRef.current.delete(t.id);
      autoPilotFailedRef.current.add(t.id);
      const meta = parseTaskDescription(t.description);
      if (meta.queued) {
        await updateTask(t.id, { description: formatTaskDescription({ ...meta, queued: false }) }).catch(
          () => {},
        );
      }
      const inFlight = inFlightSessionByTaskRef.current.get(t.id);
      const running = ocSessionsRef.current.filter(
        (s) => meta.sessions.includes(s.id) && (s.status === "running" || s.status === "question"),
      );
      if (running.length > 0) {
        for (const s of running) {
          try {
            await interruptOpenCodeSession(s.id, s.serverId);
          } catch {
            showToast(`Could not stop the agent on ${s.serverId}`);
            return;
          }
          invalidateSessionSummary(s.id);
        }
        inFlightSessionByTaskRef.current.delete(t.id);
        void syncOpenCode();
        showToast(`Stopped agent on ${running[0].serverId}`);
      } else if (inFlight) {
        try {
          await interruptOpenCodeSession(inFlight.sid, inFlight.serverId);
          invalidateSessionSummary(inFlight.sid);
          inFlightSessionByTaskRef.current.delete(t.id);
          void syncOpenCode();
          showToast(`Stopped agent on ${inFlight.serverId}`);
        } catch {
          showToast(`Could not stop the agent on ${inFlight.serverId}`);
        }
      } else {
        showToast(meta.queued ? "Stopped queued task execution" : "Stopping agent…");
      }
    },
    [ocSessionsRef, syncOpenCode, updateTask, showToast],
  );

  const demoteToBacklog = useCallback(
    async (t: Task) => {
      await stopTaskSession(t).catch(() => {});
      if (roles.backlog) {
        await moveTo(t, roles.backlog);
        showToast("Moved to Backlog & stopped execution");
      }
    },
    [stopTaskSession, roles.backlog, moveTo, showToast],
  );

  const ignoreOcSession = useCallback((sid: string) => {
    setIgnoredOcIds((prev) => {
      const next = [...prev, sid];
      save("tb_ignored_oc", next);
      return next;
    });
  }, []);

  return {
    ocConfig,
    ...configCtrl,
    ...queueCtrl,
    ocConnected,
    ocServerOnlineById,
    ocModelsByServer,
    ocProjectsByServer,
    ocSessions,
    ocSessionsRef,
    syncOpenCode,
    failedRuns,
    dispatchTask,
    launchSavedTask,
    approvePermission,
    answerFormOption,
    stopTaskSession,
    demoteToBacklog,
    ignoredOcIds,
    ignoreOcSession,
    updateTask,
  };
}
