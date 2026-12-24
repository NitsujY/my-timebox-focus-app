import type { Dispatch, RefObject, SetStateAction } from "react";
import {
  createAndPromptOpenCodeSession,
  dirToShortRepo,
  extractJiraKey,
  formatTaskDescription,
  interruptOpenCodeSession,
  invalidateSessionSummary,
  OpenCodeConnectionError,
  OpenCodeHttpError,
  parseTaskDescription,
  resolveRepoDir,
  resolveServer,
  sendOpenCodePrompt,
  switchOpenCodeSessionModel,
  syncSessionToJiraIssue,
  type OpenCodeConfig,
  type OpenCodeFileAttachment,
  type OpenCodeLiveSession,
  type OpenCodeModelOption,
  type OpenCodeRepo,
} from "../lib/opencode";
import { deriveTitleFromPrompt } from "../lib/todoist/helpers";
import type { RoleMap, Task } from "../lib/todoist/types";
import { saveLastWorkableTarget } from "../lib/todoist/workableTarget";
import type { AppView } from "./useOpenCodeController";

export async function dispatchTaskToAgent(opts: {
  t: Task;
  customPrompt?: string;
  serverOverride?: string;
  modelOverride?: string;
  repoOverride?: string;
  noteOverride?: string;
  keepSection?: boolean;
  files?: OpenCodeFileAttachment[];
  tmpIdMapRef: RefObject<Map<string, string>>;
  tasksRef: RefObject<Task[]>;
  setTasks: Dispatch<SetStateAction<Task[]>>;
  roles: RoleMap;
  moveTo: (t: Task, sectionId: string) => Promise<void>;
  setView: (v: AppView | ((cur: AppView) => AppView)) => void;
  setExpandedId: (id: string | null) => void;
  ocSessionsRef: RefObject<OpenCodeLiveSession[]>;
  setOcSessions: Dispatch<SetStateAction<OpenCodeLiveSession[]>>;
  ocConfig: OpenCodeConfig;
  ocModelsByServer: Record<string, OpenCodeModelOption[]>;
  ocProjectsByServer: Record<string, OpenCodeRepo[]>;
  inFlightDispatchSessionIdsRef: RefObject<Set<string>>;
  inFlightSessionByTaskRef: RefObject<Map<string, { sid: string; serverId: string }>>;
  abortedDispatchRef: RefObject<Set<string>>;
  setFailedRuns: Dispatch<SetStateAction<Map<string, string>>>;
  onJiraTransition: (key: string, stage: "in_progress" | "in_review" | "done", srv?: string) => void;
  updateTask: (id: string, fields: { content?: string; description?: string }) => Promise<void>;
  invalidatePoll: (id: string) => void;
  syncOpenCode: (onlyServer?: string) => void;
  showToast: (msg: string) => void;
}) {
  const {
    t,
    customPrompt,
    serverOverride,
    modelOverride,
    repoOverride,
    noteOverride,
    keepSection = false,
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
  } = opts;

  const resolvedId = tmpIdMapRef.current.get(t.id) ?? t.id;
  if (resolvedId.startsWith("tmp-")) {
    showToast("Waiting for Todoist sync");
    return;
  }
  const currentTask = tasksRef.current.find((x) => x.id === resolvedId || x.id === t.id) ?? t;
  abortedDispatchRef.current.delete(currentTask.id);
  abortedDispatchRef.current.delete(t.id);

  if (!keepSection && roles.focus && currentTask.section_id !== roles.focus) {
    void moveTo(currentTask, roles.focus);
    setView((cur) => (cur === "backlog" ? "focus" : cur));
  }
  if (!keepSection) setExpandedId(currentTask.id);

  const meta = parseTaskDescription(currentTask.description);
  const jiraKey = (meta.jira || extractJiraKey(currentTask.content) || "").toUpperCase();
  const effectiveNote = noteOverride ?? meta.note;
  const repoLabel = repoOverride ?? meta.repo;
  const rawPromptText = customPrompt?.trim() || meta.prompt || currentTask.content;
  const latestSid = meta.sessions[meta.sessions.length - 1];
  const existingLive = latestSid ? ocSessionsRef.current.find((s) => s.id === latestSid) : undefined;
  const targetSrv = resolveServer(
    serverOverride || existingLive?.serverId || meta.server || ocConfig.defaultServerId,
    ocConfig,
  );
  const serverId = targetSrv.id;
  const discoveredDefault = (ocModelsByServer[serverId] ?? []).find((m) => m.isDefault)?.key;
  const modelKey = latestSid
    ? modelOverride || existingLive?.modelKey || meta.model || ""
    : modelOverride ||
      meta.model ||
      targetSrv.defaultModel ||
      ocConfig.defaultModel ||
      discoveredDefault ||
      "";

  setFailedRuns((prev) => {
    if (!prev.has(currentTask.id)) return prev;
    const next = new Map(prev);
    next.delete(currentTask.id);
    return next;
  });

  let createdOptimistically = false;
  let sid = latestSid;
  const sessionTitle =
    jiraKey && !currentTask.content.toUpperCase().includes(jiraKey)
      ? `[${jiraKey}] ${currentTask.content}`
      : currentTask.content;
  const initialPromptText =
    jiraKey && !rawPromptText.toUpperCase().includes(jiraKey)
      ? `[Jira: ${jiraKey}] ${rawPromptText}`
      : rawPromptText;
  const targetDir = resolveRepoDir(repoLabel, serverId, ocProjectsByServer[serverId] ?? []);

  try {
    if (!sid) {
      sid = await createAndPromptOpenCodeSession({
        title: currentTask.content === deriveTitleFromPrompt(rawPromptText) ? undefined : sessionTitle,
        directory: targetDir,
        promptText: initialPromptText,
        files,
        serverId,
        modelKey: modelKey || undefined,
        onSessionCreated: (createdSid) => {
          createdOptimistically = true;
          inFlightDispatchSessionIdsRef.current.add(createdSid);
          inFlightSessionByTaskRef.current.set(currentTask.id, { sid: createdSid, serverId });
          if (abortedDispatchRef.current.has(currentTask.id) || abortedDispatchRef.current.has(t.id)) {
            void interruptOpenCodeSession(createdSid, serverId).catch(() => {});
          }
          const optimisticDesc = formatTaskDescription({
            note: effectiveNote,
            prompt: customPrompt?.trim() ? customPrompt.trim() : meta.prompt,
            repo: repoLabel,
            server: serverId,
            model: modelKey || undefined,
            sessions: Array.from(new Set([...meta.sessions, createdSid])),
            queued: false,
            jira: jiraKey || undefined,
          });
          setTasks((ts) =>
            ts.map((x) =>
              x.id === currentTask.id || x.id === t.id ? { ...x, description: optimisticDesc } : x,
            ),
          );
          setOcSessions((prev) => [
            {
              id: createdSid,
              title: sessionTitle || currentTask.content,
              directory: targetDir,
              repoShort: repoLabel || dirToShortRepo(targetDir, ocProjectsByServer[serverId] ?? []),
              serverId,
              serverName: targetSrv.name,
              modelKey: modelKey || undefined,
              status: "running",
              updatedAt: Date.now(),
              busyAt: Date.now(),
            },
            ...prev.filter((s) => s.id !== createdSid),
          ]);
          if (jiraKey) {
            void syncSessionToJiraIssue({
              jiraKey,
              sessionID: createdSid,
              sessionTitle,
              serverId,
              repo: repoLabel,
            });
            onJiraTransition(jiraKey, "in_progress", serverId);
          }
          invalidateSessionSummary(createdSid);
        },
      });
    } else {
      if (modelOverride && modelOverride !== existingLive?.modelKey) {
        await switchOpenCodeSessionModel(sid, modelOverride, serverId).catch(() => {});
      }
      invalidateSessionSummary(sid);
      inFlightDispatchSessionIdsRef.current.add(sid);
      inFlightSessionByTaskRef.current.set(currentTask.id, { sid, serverId });
      setOcSessions((prev) =>
        prev.map((s) =>
          s.id === sid
            ? {
                ...s,
                status: "running",
                form: undefined,
                permission: undefined,
                busyAt: Date.now(),
                updatedAt: Date.now(),
              }
            : s,
        ),
      );
      if (jiraKey) onJiraTransition(jiraKey, "in_progress", serverId);
      try {
        await sendOpenCodePrompt(sid, rawPromptText, serverId, {
          pendingFormId: existingLive?.form?.id,
          pendingPermissionId: existingLive?.permission?.id,
          files,
          directory: existingLive?.directory || targetDir,
        });
      } catch (promptErr) {
        if (promptErr instanceof OpenCodeHttpError && promptErr.status === 404) {
          sid = await createAndPromptOpenCodeSession({
            title: sessionTitle,
            directory: targetDir,
            promptText: initialPromptText,
            files,
            serverId,
            modelKey: modelKey || undefined,
          });
        } else {
          throw promptErr;
        }
      }
    }
    saveLastWorkableTarget({
      server: serverId,
      repo: repoLabel || undefined,
      model: modelKey || undefined,
    });
  } catch (error) {
    const queued = error instanceof OpenCodeConnectionError;
    const nextDesc = formatTaskDescription({
      note: effectiveNote,
      prompt: customPrompt?.trim() ? customPrompt.trim() : meta.prompt,
      repo: repoLabel,
      server: serverId,
      model: modelKey || undefined,
      sessions: meta.sessions,
      queued,
      jira: jiraKey || undefined,
    });
    if (createdOptimistically || nextDesc !== (currentTask.description ?? "")) {
      await updateTask(currentTask.id, { description: nextDesc }).catch(() => {});
    }
    if (queued) {
      if (!meta.queued) showToast(`Connection to ${serverId} failed — queued for retry`);
    } else {
      const message = error instanceof Error ? error.message : String(error);
      setFailedRuns((prev) => new Map(prev).set(currentTask.id, message));
      showToast(`Run failed: ${message}`);
    }
    throw error;
  } finally {
    invalidatePoll(serverId);
    if (sid) inFlightDispatchSessionIdsRef.current.delete(sid);
    const inflight = inFlightSessionByTaskRef.current.get(currentTask.id);
    if (inflight) {
      inFlightDispatchSessionIdsRef.current.delete(inflight.sid);
      inFlightSessionByTaskRef.current.delete(currentTask.id);
    }
  }

  const freshId = tmpIdMapRef.current.get(t.id) ?? resolvedId;
  const freshTask = tasksRef.current.find((x) => x.id === freshId || x.id === t.id) ?? currentTask;
  const freshMeta = parseTaskDescription(freshTask.description);
  const nextSessions = Array.from(new Set([...meta.sessions, ...freshMeta.sessions, sid]));
  invalidateSessionSummary(sid);
  const nextDesc = formatTaskDescription({
    note: noteOverride ?? freshMeta.note ?? effectiveNote,
    prompt: !latestSid && customPrompt?.trim() ? customPrompt.trim() : freshMeta.prompt || meta.prompt,
    repo: repoOverride ?? (freshMeta.repo || repoLabel),
    server: serverId,
    model: modelKey || undefined,
    sessions: nextSessions,
    queued: false,
    jira: freshMeta.jira || jiraKey || undefined,
  });
  syncOpenCode(serverId);
  showToast(`Sent to ${serverId} (${sid.slice(0, 10)})`);
  if (!latestSid || nextDesc !== (freshTask.description ?? "")) {
    await updateTask(freshTask.id, { description: nextDesc }).catch(() => {});
  }
}
