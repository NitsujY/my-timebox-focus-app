import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  extractJiraKey,
  fetchAssignedJiraIssues,
  findMatchingSessionsForJira,
  loadCachedJiraIssues,
  parseTaskDescription,
  saveCachedJiraIssues,
  syncSessionToJiraIssue,
  transitionJiraIssueStatus,
  type JiraAssignedIssue,
  type JiraPullResult,
  type OpenCodeConfig,
  type OpenCodeLiveSession,
  type OpenCodeModelOption,
  type OpenCodeRepo,
} from "../lib/opencode";
import { load, save } from "../lib/storage";
import type { AddExtra, RoleMap, Task } from "../lib/todoist/types";

export type UnlinkedJiraItem = {
  issue: JiraAssignedIssue;
  matchedSessionIds: string[];
};

export function useJiraSync(opts: {
  tasks: Task[];
  tasksRef: RefObject<Task[]>;
  roles: RoleMap;
  ocConnected: boolean;
  ocConfig: OpenCodeConfig;
  ocSessions: OpenCodeLiveSession[];
  ocModelsByServer: Record<string, OpenCodeModelOption[]>;
  ocProjectsByServer: Record<string, OpenCodeRepo[]>;
  linkedSessionIds: Set<string>;
  addTask: (raw: string, fallbackSection?: string, extra?: AddExtra) => Promise<string | undefined>;
  setExpandedId: (id: string | null) => void;
  showToast: (msg: string) => void;
}) {
  const {
    tasks,
    tasksRef,
    roles,
    ocConnected,
    ocConfig,
    ocSessions,
    ocModelsByServer,
    ocProjectsByServer,
    linkedSessionIds,
    addTask,
    setExpandedId,
    showToast,
  } = opts;

  const [ignoredJiraKeys, setIgnoredJiraKeys] = useState<string[]>(() =>
    load("tb_ignored_jira_keys", []),
  );
  const [jiraLoading, setJiraLoading] = useState(false);
  const [jiraData, setJiraData] = useState<JiraPullResult | null>(() => loadCachedJiraIssues());
  const jiraAutoFetchedRef = useRef(false);
  const transitionStageRef = useRef<Map<string, "in_progress" | "in_review" | "done">>(new Map());
  const prevOcStatusByIdRef = useRef<Map<string, OpenCodeLiveSession["status"]>>(new Map());

  const updateLocalJiraIssueStatus = useCallback(
    (jiraKey: string, nextStatus: string, removeIfDone = false) => {
      const cleanKey = jiraKey.trim().toUpperCase();
      if (!cleanKey) return;
      setJiraData((prev) => {
        if (!prev) return prev;
        const nextIssues = removeIfDone
          ? prev.issues.filter((iss) => iss.key.toUpperCase() !== cleanKey)
          : prev.issues.map((iss) =>
              iss.key.toUpperCase() === cleanKey ? { ...iss, status: nextStatus } : iss,
            );
        const next: JiraPullResult = { ...prev, issues: nextIssues };
        saveCachedJiraIssues(next);
        return next;
      });
    },
    [],
  );

  const triggerJiraTransition = useCallback(
    async (jiraKey: string, stage: "in_progress" | "in_review" | "done", serverId?: string) => {
      const cleanKey = jiraKey.trim().toUpperCase();
      if (!cleanKey) return;
      const currentStage = transitionStageRef.current.get(cleanKey);
      if (stage === "in_progress" && currentStage) return;
      if (stage === "in_review" && (currentStage === "in_review" || currentStage === "done")) return;
      if (stage === "done" && currentStage === "done") return;

      transitionStageRef.current.set(cleanKey, stage);
      const targetStatuses =
        stage === "in_progress"
          ? ["In Progress", "In-Progress", "Working", "Doing"]
          : stage === "in_review"
            ? ["In Review", "In-Review", "Review", "Code Review", "Ready for Review"]
            : ["Done", "Completed", "Closed", "Resolved"];

      const res = await transitionJiraIssueStatus({
        jiraKey: cleanKey,
        targetStatuses,
        serverId: serverId || ocConfig.defaultServerId,
      });
      if (res.ok) {
        if (res.status) {
          updateLocalJiraIssueStatus(cleanKey, res.status, stage === "done");
          if (!res.skipped && stage !== "in_progress") {
            showToast(`Jira ${cleanKey} → ${res.status}`);
          }
        }
      } else if (transitionStageRef.current.get(cleanKey) === stage) {
        transitionStageRef.current.delete(cleanKey);
      }
    },
    [ocConfig.defaultServerId, showToast, updateLocalJiraIssueStatus],
  );

  useEffect(() => {
    const prevMap = prevOcStatusByIdRef.current;
    const nextMap = new Map<string, OpenCodeLiveSession["status"]>();
    for (const s of ocSessions) {
      nextMap.set(s.id, s.status);
      const prevStatus = prevMap.get(s.id);
      if (prevStatus === "running" && (s.status === "ready" || s.status === "idle")) {
        const linkedTask = tasksRef.current.find((t) =>
          parseTaskDescription(t.description).sessions.includes(s.id),
        );
        if (linkedTask) {
          const meta = parseTaskDescription(linkedTask.description);
          const jiraKey = (meta.jira || extractJiraKey(linkedTask.content) || "").toUpperCase();
          if (jiraKey) void triggerJiraTransition(jiraKey, "in_review", s.serverId);
        }
      }
    }
    prevOcStatusByIdRef.current = nextMap;
  }, [ocSessions, tasksRef, triggerJiraTransition]);

  const runJiraPull = useCallback(async () => {
    setJiraLoading(true);
    try {
      const res = await fetchAssignedJiraIssues({
        serverId: ocConfig.defaultServerId,
        liveSessions: ocSessions,
        availableRepos: ocProjectsByServer?.[ocConfig.defaultServerId],
      });
      setJiraData(res);
    } catch {
      /* ignore */
    } finally {
      setJiraLoading(false);
    }
  }, [ocConfig.defaultServerId, ocSessions, ocProjectsByServer]);

  const runJiraPullRef = useRef(runJiraPull);
  runJiraPullRef.current = runJiraPull;

  useEffect(() => {
    if (!ocConnected || jiraAutoFetchedRef.current || jiraLoading) return;
    const isStale = !jiraData || Date.now() - jiraData.fetchedAt > 30 * 60_000;
    if (!isStale) return;
    jiraAutoFetchedRef.current = true;
    void runJiraPullRef.current();
  }, [ocConnected, jiraLoading, jiraData]);

  const linkedJiraKeys = useMemo(() => {
    const set = new Set<string>(ignoredJiraKeys.map((k) => k.toUpperCase()));
    for (const t of tasks) {
      const m = parseTaskDescription(t.description);
      const key = (m.jira || extractJiraKey(t.content) || "").toUpperCase();
      if (key) set.add(key);
    }
    return set;
  }, [tasks, ignoredJiraKeys]);

  const unlinkedJiraIssues = useMemo<UnlinkedJiraItem[]>(() => {
    return (jiraData?.issues ?? [])
      .filter((issue) => !linkedJiraKeys.has(issue.key.toUpperCase()))
      .map((issue) => {
        const liveMatches = findMatchingSessionsForJira(issue.key, ocSessions);
        const allMatched = Array.from(
          new Set([...(issue.matchedSessionIds ?? []), ...liveMatches.map((s) => s.id)]),
        );
        return {
          issue,
          matchedSessionIds: allMatched.filter((sid) => !linkedSessionIds.has(sid)),
        };
      });
  }, [jiraData, linkedJiraKeys, ocSessions, linkedSessionIds]);

  const jiraMatchedSessionIds = useMemo(() => {
    const s = new Set<string>();
    for (const item of unlinkedJiraIssues) {
      for (const sid of item.matchedSessionIds) s.add(sid);
    }
    return s;
  }, [unlinkedJiraIssues]);

  const trackJiraIssue = useCallback(
    async (
      issue: JiraAssignedIssue,
      matchedSessionIds: string[],
      targetRole: "focus" | "backlog",
    ) => {
      const title = `[${issue.key}] ${issue.summary}`;
      const noteParts = [issue.url, issue.description].filter(Boolean);
      const serverId = ocConfig.defaultServerId;
      const discoveredDefault = (ocModelsByServer[serverId] ?? []).find((m) => m.isDefault)?.key;
      const targetSrv = ocConfig.servers.find((s) => s.id === serverId);
      const resolvedModel = targetSrv?.defaultModel || ocConfig.defaultModel || discoveredDefault;
      const id = await addTask(title, targetRole === "backlog" ? roles.backlog : roles.focus, {
        jira: issue.key,
        repo: issue.suggestedRepo || undefined,
        server: serverId,
        model: resolvedModel || undefined,
        note: noteParts.join("\n"),
        prompt: `Work on Jira issue ${issue.key}: ${issue.summary}`,
        sessions: matchedSessionIds,
        mode: "save",
        targetRole,
        captureFields: { duration: undefined, priority: undefined, sectionName: undefined },
      });
      if (!id) return;
      if (targetRole === "focus") setExpandedId(id);
      if (matchedSessionIds.length > 0) {
        void syncSessionToJiraIssue({
          jiraKey: issue.key,
          sessionID: matchedSessionIds[0],
          sessionTitle: title,
          serverId,
          repo: issue.suggestedRepo,
        });
      }
      showToast(`Tracked ${issue.key} in ${targetRole === "backlog" ? "Backlog" : "Focus"}`);
    },
    [
      ocConfig.defaultServerId,
      ocConfig.defaultModel,
      ocConfig.servers,
      ocModelsByServer,
      addTask,
      roles.backlog,
      roles.focus,
      setExpandedId,
      showToast,
    ],
  );

  const ignoreJiraIssue = useCallback((jiraKey: string) => {
    const clean = jiraKey.toUpperCase();
    setIgnoredJiraKeys((prev) => {
      if (prev.includes(clean)) return prev;
      const next = [...prev, clean];
      save("tb_ignored_jira_keys", next);
      return next;
    });
  }, []);

  return {
    jiraLoading,
    jiraError: jiraData?.error,
    unlinkedJiraIssues,
    jiraMatchedSessionIds,
    runJiraPull,
    trackJiraIssue,
    ignoreJiraIssue,
    triggerJiraTransition,
  };
}
