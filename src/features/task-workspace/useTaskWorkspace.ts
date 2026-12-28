import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../../context/AppContext";
import { useFileAttachments } from "../../hooks/useFileAttachments";
import { useSlashAutocomplete } from "../../hooks/useSlashAutocomplete";
import {
  clearTaskDraft,
  DEFAULT_WORKSPACE_DIR,
  extractJiraKey,
  findMatchingSessionsForJira,
  formatTaskContextForCopy,
  KNOWN_REPOS,
  loadTaskDraft,
  mergeRepos,
  parseTaskDescription,
  partitionReposByFavorite,
  pathToRepoLabel,
  resolveRepoDir,
  saveTaskDraft,
  switchOpenCodeSessionModel,
  syncSessionToJiraIssue,
  type OpenCodeFileAttachment,
  type TaskMeta,
} from "../../lib/opencode";
import { resolveTaskTriage, shortRepo } from "../../lib/todoist/helpers";
import type { Task } from "../../lib/todoist/types";
import { useSessionSummary } from "./useSessionSummary";
import { useTaskDraftPersistence } from "./useTaskDraftPersistence";

export function useTaskWorkspace(opts: {
  task: Task;
  zen: boolean;
  onHandToAgent: (
    prompt?: string,
    serverId?: string,
    model?: string,
    repo?: string,
    note?: string,
    files?: OpenCodeFileAttachment[],
  ) => void;
  onStartCountdown?: () => void;
}) {
  const { task: t, zen, onHandToAgent, onStartCountdown } = opts;
  const { todoist, oc } = useApp();
  const ocServers = oc.ocConfig.servers;
  const defaultServerId = oc.ocConfig.defaultServerId;
  const defaultModel = oc.ocConfig.defaultModel ?? "";

  const initialMeta = useMemo(() => parseTaskDescription(t.description), [t.description]);
  const { triage, liveSession } = useMemo(
    () => resolveTaskTriage(t, oc.ocSessions),
    [t, oc.ocSessions],
  );

  const [draft] = useState(() => loadTaskDraft(t.id));
  const [title, setTitle] = useState(() => draft?.title ?? t.content);
  const [note, setNote] = useState(() => draft?.note ?? initialMeta.note);
  const [prompt, setPrompt] = useState(() => draft?.prompt ?? initialMeta.prompt);
  const [repo, setRepo] = useState(initialMeta.repo);
  const [server, setServer] = useState(
    liveSession?.serverId || initialMeta.server || defaultServerId || "local",
  );
  const [model, setModel] = useState(liveSession?.modelKey || initialMeta.model || "");
  const [sessions, setSessions] = useState<string[]>(initialMeta.sessions);
  const [queued, setQueued] = useState<boolean>(Boolean(initialMeta.queued));
  const [jira, setJira] = useState<string>(initialMeta.jira || extractJiraKey(t.content) || "");
  const [jiraSyncState, setJiraSyncState] = useState<"" | "syncing" | "synced" | "error">("");
  const [confirming, setConfirming] = useState(false);
  const [showMeta, setShowMeta] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [copiedContext, setCopiedContext] = useState(false);
  const [notesOpen, setNotesOpen] = useState(
    () => draft?.notesOpen ?? Boolean(draft?.note?.trim() || initialMeta.note?.trim()),
  );
  const [replyText, setReplyText] = useState(() => draft?.replyText ?? "");
  const [draftFormAnswers, setDraftFormAnswers] = useState<Record<string, string | string[]>>({});
  const [showCustomFolder, setShowCustomFolder] = useState(false);
  const [customFolderDir, setCustomFolderDir] = useState("");
  const [refreshingProjects, setRefreshingProjects] = useState(false);

  const unlinkedExplicitlyRef = useRef(false);
  const userChangedModelRef = useRef(false);
  const userChangedServerRef = useRef(false);
  const userChangedRepoRef = useRef(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);

  const activeSid =
    sessions[sessions.length - 1] ??
    (!unlinkedExplicitlyRef.current
      ? initialMeta.sessions[initialMeta.sessions.length - 1]
      : "") ??
    "";

  const assignedServerId = liveSession?.serverId || server || defaultServerId;
  const activeSrvObj = ocServers.find((s) => s.id === server) ?? ocServers[0];
  const discoveredProjects = oc.ocProjectsByServer[server] ?? [];
  const serverRepos = mergeRepos(
    activeSrvObj?.repos?.length ? activeSrvObj.repos : KNOWN_REPOS,
    discoveredProjects,
  );
  const serverModels = oc.ocModelsByServer[server] ?? [];
  const defaultModelObj = serverModels.find((m) => m.isDefault);
  const effectiveDefaultModel =
    activeSrvObj?.defaultModel || defaultModel || defaultModelObj?.key || "";
  const isTargetServerOnline = oc.ocServerOnlineById[server] ?? false;
  const targetLabel = repo ? `${server}/${shortRepo(repo)}` : server;
  const effectiveJira = (jira || extractJiraKey(title) || "").toUpperCase();

  const matchingJiraSessions = useMemo(
    () => findMatchingSessionsForJira(effectiveJira, oc.ocSessions),
    [effectiveJira, oc.ocSessions],
  );
  const unlinkedJiraSession = useMemo(
    () => matchingJiraSessions.find((s) => !sessions.includes(s.id)),
    [matchingJiraSessions, sessions],
  );

  const sessionView = useSessionSummary({
    taskId: t.id,
    activeSid,
    assignedServerId,
    liveSession,
    zen,
  });

  useEffect(() => setDraftFormAnswers({}), [liveSession?.form?.id]);

  const titleLive = useRef(title);
  titleLive.current = title;
  const metaLive = useRef<TaskMeta>({
    note,
    prompt,
    repo,
    server,
    model,
    sessions,
    queued,
    jira: effectiveJira || undefined,
  });
  metaLive.current = {
    note,
    prompt,
    repo,
    server,
    model,
    sessions,
    queued,
    jira: effectiveJira || undefined,
  };

  const persistence = useTaskDraftPersistence({
    task: t,
    titleLive,
    metaLive,
    unlinkedExplicitlyRef,
    updateTask: oc.updateTask,
  });

  useEffect(() => {
    if (liveSession?.modelKey && !userChangedModelRef.current) {
      setModel(liveSession.modelKey);
      if (metaLive.current.model !== liveSession.modelKey) {
        metaLive.current = { ...metaLive.current, model: liveSession.modelKey };
        persistence.scheduleFlush();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveSession?.modelKey]);

  useEffect(() => {
    if (initialMeta.sessions.length > 0 && !unlinkedExplicitlyRef.current) {
      setSessions((prev) => {
        const merged = Array.from(new Set([...prev, ...initialMeta.sessions]));
        return merged.length === prev.length && merged.every((x, i) => x === prev[i])
          ? prev
          : merged;
      });
    }
    setQueued(Boolean(initialMeta.queued));
    if (!userChangedServerRef.current && initialMeta.server && initialMeta.server !== server) {
      setServer(initialMeta.server);
    }
    if (!userChangedModelRef.current && initialMeta.model && !model && !liveSession?.modelKey) {
      setModel(initialMeta.model);
    }
    if (!userChangedRepoRef.current && initialMeta.repo && !repo) setRepo(initialMeta.repo);
    if (initialMeta.jira && !jira) setJira(initialMeta.jira);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMeta]);

  const hasSessionOutput = Boolean(
    sessions.length > 0 ||
      initialMeta.sessions.length > 0 ||
      liveSession ||
      sessionView.summary?.lastAssistantText ||
      sessionView.summary?.lastToolCall ||
      sessionView.turns.length > 0 ||
      sessionView.pendingSteer,
  );
  const inputVal = hasSessionOutput ? replyText : prompt;

  useEffect(() => {
    const el = promptRef.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${Math.max(zen && !hasSessionOutput ? 88 : 26, el.scrollHeight)}px`;
    }
  }, [inputVal, hasSessionOutput, zen]);

  useEffect(() => {
    const el = noteRef.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${Math.max(72, el.scrollHeight)}px`;
    }
  }, [note, notesOpen]);

  const updateComposerText = (next: string) => {
    if (hasSessionOutput && server) {
      setReplyText(next);
      saveTaskDraft(t.id, { replyText: next });
    } else {
      setPrompt(next);
      saveTaskDraft(t.id, { prompt: next });
      persistence.scheduleFlush();
    }
  };

  const repoDir = repo ? resolveRepoDir(repo, server, discoveredProjects) : undefined;
  const slash = useSlashAutocomplete({
    enabled: Boolean(server),
    serverId: server || defaultServerId || "local",
    directory: repoDir,
    text: inputVal,
    onTextChange: updateComposerText,
    textareaRef: promptRef,
  });
  const attachments = useFileAttachments(Boolean(server), promptRef);

  const handleModelChange = (nextModel: string) => {
    userChangedModelRef.current = true;
    setModel(nextModel);
    metaLive.current = { ...metaLive.current, model: nextModel };
    persistence.scheduleFlush();
    if (activeSid && isTargetServerOnline && nextModel) {
      void switchOpenCodeSessionModel(activeSid, nextModel, server).catch(() => {});
    }
  };

  const handleSelectNoneHuman = () => {
    userChangedServerRef.current = true;
    userChangedRepoRef.current = true;
    userChangedModelRef.current = true;
    unlinkedExplicitlyRef.current = true;
    setServer("");
    setRepo("");
    setModel("");
    setSessions([]);
    setQueued(false);
    metaLive.current = { ...metaLive.current, server: "", repo: "", model: "", sessions: [], queued: false };
    persistence.scheduleFlush();
  };

  const handleSelectServer = (sId: string) => {
    userChangedServerRef.current = true;
    userChangedRepoRef.current = true;
    const s = ocServers.find((x) => x.id === sId);
    const nextRepos = mergeRepos(
      s?.repos?.length ? s.repos : KNOWN_REPOS,
      oc.ocProjectsByServer[sId] ?? [],
    );
    const { favorites } = partitionReposByFavorite(nextRepos, oc.ocConfig.favoriteProjects ?? []);
    const nextRepo = nextRepos.some((r) => r.label === repo)
      ? repo
      : (favorites[0]?.label ?? nextRepos[0]?.label ?? "");
    setServer(sId);
    setRepo(nextRepo);
    metaLive.current = { ...metaLive.current, server: sId, repo: nextRepo };
    persistence.scheduleFlush();
  };

  const handleSelectRepo = (nextRepo: string) => {
    userChangedRepoRef.current = true;
    setShowCustomFolder(false);
    setRepo(nextRepo);
    metaLive.current = { ...metaLive.current, repo: nextRepo };
    persistence.scheduleFlush();
  };

  const handleAddCustomFolder = () => {
    const rawDir = customFolderDir.trim();
    if (!rawDir) return;
    const srvRoot = activeSrvObj?.defaultDir || DEFAULT_WORKSPACE_DIR;
    const resolvedDir = rawDir.startsWith("~/")
      ? `${srvRoot.replace(/\/+$/, "")}/${rawDir.slice(2)}`
      : rawDir;
    const label = pathToRepoLabel(resolvedDir, srvRoot);
    oc.addProjectToServer(server, label, resolvedDir);
    handleSelectRepo(label);
    setCustomFolderDir("");
  };

  const handleCopyContext = () => {
    const currentProjectName = todoist.projects.find((p) => p.id === t.project_id)?.name;
    const dir =
      liveSession?.directory ||
      serverRepos.find((r) => r.label === repo)?.dir ||
      activeSrvObj?.defaultDir;
    const text = formatTaskContextForCopy({
      taskId: t.id,
      title,
      projectName: currentProjectName,
      priority: t.priority,
      durationMinutes: t.duration?.amount,
      jiraKey: effectiveJira,
      notes: note,
      serverId: server || undefined,
      repo: repo || undefined,
      directory: server ? dir : undefined,
      sessionId: activeSid || undefined,
      lastAssistantText: sessionView.summary?.lastAssistantText,
    });
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedContext(true);
      window.setTimeout(() => setCopiedContext(false), 1600);
    });
  };

  const toPendingFiles = (files?: OpenCodeFileAttachment[]) =>
    files?.map((f) => {
      const commaIdx = f.uri.indexOf(",");
      return {
        name: f.name,
        mime: f.mime || "application/octet-stream",
        data: commaIdx >= 0 ? f.uri.slice(commaIdx + 1) : undefined,
      };
    });

  const submitToAgent = async () => {
    persistence.cancelDebounce();
    if (!server) return onStartCountdown?.();
    unlinkedExplicitlyRef.current = false;
    const v = titleLive.current.trim();
    if (v && v !== t.content) void persistence.persist({ content: v });
    const explicitModel = userChangedModelRef.current ? model || undefined : undefined;
    const filesToSend = attachments.attachedFiles.length > 0 ? attachments.attachedFiles : undefined;

    if (hasSessionOutput) {
      const cleanReply = replyText.trim();
      if (liveSession?.form && Object.keys(draftFormAnswers).length > 0) {
        const parts: string[] = [];
        for (const f of liveSession.form.fields) {
          const val = draftFormAnswers[f.key];
          if (val === undefined) continue;
          if (Array.isArray(val)) {
            if (val.length > 0) parts.push(val.join(", "));
          } else if (val) {
            const opt = "options" in f ? f.options?.find((o) => o.value === val) : undefined;
            parts.push(opt?.label || val);
          }
        }
        const ok = await oc.answerFormOption(
          t,
          liveSession.form,
          draftFormAnswers,
          parts.join(" · ") || "answer",
          cleanReply || undefined,
        );
        if (!ok) return;
        setDraftFormAnswers({});
        setReplyText("");
        clearTaskDraft(t.id, ["replyText"]);
        sessionView.markSteered();
        return;
      }
      const msg = cleanReply || (!activeSid ? prompt.trim() || titleLive.current.trim() : "");
      if (!msg && !filesToSend) return promptRef.current?.focus();
      sessionView.markSteered({ text: msg, sentAt: Date.now(), files: toPendingFiles(filesToSend) });
      onHandToAgent(msg, server, explicitModel, repo, note, filesToSend);
      setReplyText("");
      attachments.clearAll();
      clearTaskDraft(t.id, ["replyText"]);
    } else {
      const initialMsg = prompt.trim() || titleLive.current.trim();
      sessionView.markSteered(
        initialMsg || filesToSend
          ? { text: initialMsg, sentAt: Date.now(), files: toPendingFiles(filesToSend) }
          : undefined,
      );
      onHandToAgent(
        prompt,
        server,
        activeSid ? explicitModel : model || effectiveDefaultModel || undefined,
        repo,
        note,
        filesToSend,
      );
      attachments.clearAll();
      clearTaskDraft(t.id, ["prompt"]);
    }
  };

  const sessionCost = liveSession?.cost ?? sessionView.summary?.totalCost;
  const costLabel =
    typeof sessionCost === "number" && Number.isFinite(sessionCost) && sessionCost > 0
      ? sessionCost < 0.01
        ? `$${sessionCost.toFixed(3)}`
        : `$${sessionCost.toFixed(2)}`
      : null;

  return {
    triage,
    liveSession,
    ...sessionView,
    saveState: persistence.saveState,
    flush: persistence.flush,
    title,
    setTitle: (val: string) => {
      setTitle(val);
      saveTaskDraft(t.id, { title: val });
      persistence.scheduleFlush();
    },
    note,
    setNote: (val: string) => {
      setNote(val);
      saveTaskDraft(t.id, { note: val });
      persistence.scheduleFlush();
    },
    inputVal,
    updateComposerText,
    repo,
    server,
    model,
    sessions,
    activeSid,
    queued,
    jira,
    setJira: (val: string) => {
      const clean = val.toUpperCase().trim();
      setJira(clean);
      metaLive.current = {
        ...metaLive.current,
        jira: clean || extractJiraKey(titleLive.current) || undefined,
      };
      persistence.scheduleFlush();
    },
    effectiveJira,
    matchingJiraSessions,
    unlinkedJiraSession,
    jiraSyncState,
    confirming,
    setConfirming,
    showMeta,
    setShowMeta,
    configOpen,
    setConfigOpen,
    copiedContext,
    notesOpen,
    toggleNotesOpen: () =>
      setNotesOpen((o) => {
        const next = !o;
        saveTaskDraft(t.id, { notesOpen: next });
        return next;
      }),
    draftFormAnswers,
    setDraftFormAnswers,
    hasSessionOutput,
    activeSrvObj,
    serverRepos,
    serverModels,
    defaultModelObj,
    effectiveDefaultModel,
    isTargetServerOnline,
    targetLabel,
    showCustomFolder,
    setShowCustomFolder,
    customFolderDir,
    setCustomFolderDir,
    refreshingProjects,
    refreshProjects: async () => {
      setRefreshingProjects(true);
      try {
        await oc.refreshProjectsForServer(server);
      } finally {
        setRefreshingProjects(false);
      }
    },
    promptRef,
    noteRef,
    slash,
    attachments,
    handleModelChange,
    handleSelectNoneHuman,
    handleSelectServer,
    handleSelectRepo,
    handleAddCustomFolder,
    handleCopyContext,
    submitToAgent,
    steerFromForm: (steerText: string) => {
      sessionView.markSteered({ text: steerText, sentAt: Date.now() });
      onHandToAgent(
        steerText,
        server,
        userChangedModelRef.current ? model || undefined : undefined,
        repo,
        note,
      );
    },
    linkSession: (val: string) => {
      unlinkedExplicitlyRef.current = !val;
      const next = val ? Array.from(new Set([...sessions, val])) : [];
      setSessions(next);
      metaLive.current = { ...metaLive.current, sessions: next };
      const picked = oc.ocSessions.find((s) => s.id === val);
      if (picked?.repoShort && !repo) setRepo(picked.repoShort);
      if (picked?.serverId) setServer(picked.serverId);
      if (picked?.modelKey) setModel(picked.modelKey);
      persistence.scheduleFlush();
      if (val && effectiveJira) {
        void syncSessionToJiraIssue({
          jiraKey: effectiveJira,
          sessionID: val,
          sessionTitle: titleLive.current,
          serverId: picked?.serverId || server || defaultServerId,
          repo: repo || picked?.repoShort,
        });
      }
    },
    syncJiraNow: async () => {
      if (!activeSid || !effectiveJira) return;
      setJiraSyncState("syncing");
      const res = await syncSessionToJiraIssue({
        jiraKey: effectiveJira,
        sessionID: activeSid,
        sessionTitle: title,
        serverId: server || defaultServerId,
        repo,
      });
      setJiraSyncState(res.ok ? "synced" : "error");
      window.setTimeout(() => setJiraSyncState(""), 3000);
    },
    cancelQueue: (onInterrupt?: () => void) => {
      setQueued(false);
      metaLive.current = { ...metaLive.current, queued: false };
      persistence.flush();
      onInterrupt?.();
    },
    sessionCost,
    costLabel,
  };
}
