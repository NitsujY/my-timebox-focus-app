import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTodoistAuth } from "./useTodoistAuth";
import { deviceConfig, deviceSetEnabled } from "../lib/hardware/deviceSerial";
import {
  clearTaskDraft,
  parseTaskDescription,
  renameOpenCodeSession,
  type OpenCodeLiveSession,
} from "../lib/opencode";
import { load, save } from "../lib/storage";
import { api, flushQueue, hasRecentWrite, mutate, sessionComment, todayStr } from "../lib/todoist/api";
import { sortTasks } from "../lib/todoist/helpers";
import {
  detectRoleMap,
  fetchAllProjectTasks,
  fetchProjectSections,
  mergeRemoteTasks,
  sortProjectsList,
} from "../lib/todoist/sync";
import {
  DEFAULT_PREFS,
  type Prefs,
  type Project,
  type RoleMap,
  type SectionInfo,
  type SectionMap,
  type Session,
  type Task,
} from "../lib/todoist/types";

export function useTodoistStore(showToast: (msg: string, undo?: () => void) => void) {
  const { token, setToken, oauthErr } = useTodoistAuth();
  const [projectId, setProjectId] = useState(() => load("tb_project", ""));
  const projectIdRef = useRef(projectId);
  projectIdRef.current = projectId;
  const syncedProjectRef = useRef(projectId);

  const [projects, setProjects] = useState<Project[]>(() => load("tb_projects", []));
  const [tasks, setTasks] = useState<Task[]>([]);
  const tasksRef = useRef<Task[]>([]);
  tasksRef.current = tasks;
  const tmpIdMapRef = useRef<Map<string, string>>(new Map());

  const [sections, setSections] = useState<SectionMap>(() => load("tb_sections", {}));
  const [sectionList, setSectionList] = useState<SectionInfo[]>(() => load("tb_section_list", []));
  const [roles, setRoles] = useState<RoleMap>(() => load("tb_roles", {}));
  const [prefs, setPrefs] = useState<Prefs>(() => ({ ...DEFAULT_PREFS, ...load("tb_prefs", {}) }));
  const [noDuration, setNoDuration] = useState(() => load("tb_no_duration", false));
  const [sessions, setSessions] = useState<Session[]>(() => load("tb_sessions", []));
  const [archivedDay, setArchivedDay] = useState(() => load("tb_archived", ""));
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [dismissedError, setDismissedError] = useState("");

  useEffect(() => deviceSetEnabled(prefs.deviceOn), [prefs.deviceOn]);
  useEffect(() => {
    if (prefs.deviceOn) deviceConfig(prefs.screenOffMin);
  }, [prefs.deviceOn, prefs.screenOffMin]);

  const spentBy = useMemo(() => {
    const m: Record<string, number> = {};
    for (const s of sessions) m[s.task_id] = (m[s.task_id] ?? 0) + s.actual_minutes;
    return m;
  }, [sessions]);

  const updatePrefs = useCallback((p: Partial<Prefs>) => {
    setPrefs((cur) => {
      const next = { ...cur, ...p };
      save("tb_prefs", next);
      return next;
    });
  }, []);

  const updateRoles = useCallback((r: RoleMap) => {
    setRoles(r);
    save("tb_roles", r);
  }, []);

  const switchProject = useCallback((id: string) => {
    syncedProjectRef.current = "";
    save("tb_project", id);
    save("tb_sections", {});
    save("tb_section_list", []);
    save("tb_roles", {});
    setSections({});
    setSectionList([]);
    setRoles({});
    setTasks([]);
    setExpandedId(null);
    setProjectId(id);
  }, []);

  const createSection = useCallback(
    async (name: string, targetProjectId = projectId): Promise<SectionInfo> => {
      const s = (await api(token, "/sections", "POST", {
        name,
        project_id: targetProjectId,
      })) as SectionInfo;
      if (projectIdRef.current === targetProjectId) {
        setSectionList((l) => {
          const next = [...l, s];
          save("tb_section_list", next);
          return next;
        });
        setSections((m) => {
          const next = { ...m, [name.toLowerCase()]: s.id };
          save("tb_sections", next);
          return next;
        });
      }
      return s;
    },
    [projectId, token],
  );

  const refresh = useCallback(async () => {
    const targetProjectId = projectId;
    if (!token || !targetProjectId) return;
    try {
      await flushQueue(token, (id, created) => {
        tmpIdMapRef.current.set(id, created.id);
        setTasks((prev) => prev.map((task) => (task.id === id ? created : task)));
        setExpandedId((current) => (current === id ? created.id : current));
      });
      if (projectIdRef.current !== targetProjectId) return;
      const fetchStartedAt = Date.now();
      const [pr, secData, fetched] = await Promise.all([
        api(token, "/projects").catch(() => null),
        fetchProjectSections(token, targetProjectId),
        fetchAllProjectTasks(token, targetProjectId),
      ]);
      if (projectIdRef.current !== targetProjectId) return;
      syncedProjectRef.current = targetProjectId;
      if (pr) {
        const plist = sortProjectsList(pr);
        save("tb_projects", plist);
        setProjects(plist);
      }
      save("tb_sections", secData.map);
      save("tb_section_list", secData.list);
      setSections(secData.map);
      setSectionList(secData.list);
      setRoles((prev) => {
        const next = detectRoleMap(prev, secData.list, secData.map);
        save("tb_roles", next);
        return next;
      });
      if (!hasRecentWrite(fetchStartedAt)) {
        setTasks((prev) => mergeRemoteTasks(prev, fetched));
      }
      setError("");
      setDismissedError("");
    } catch (e) {
      setError(e instanceof TypeError ? "Couldn't reach Todoist — retrying in 30s" : String(e));
    }
  }, [token, projectId]);

  useEffect(() => {
    void refresh();
    const iv = setInterval(() => void refresh(), 30_000);
    const onOnline = () => void refresh();
    window.addEventListener("online", onOnline);
    return () => {
      clearInterval(iv);
      window.removeEventListener("online", onOnline);
    };
  }, [refresh]);

  const postComment = useCallback(
    (s: Session) => {
      if (s.task_id === "demo" || s.task_id.startsWith("tmp-")) return false;
      void mutate(token, {
        path: "/comments",
        method: "POST",
        body: { task_id: s.task_id, content: sessionComment(s) },
      }).catch(() => {});
      return true;
    },
    [token],
  );

  const logSession = useCallback(
    (s: Session) => {
      setSessions((prev) => {
        const next = [...prev, { ...s, synced: postComment(s) }];
        save("tb_sessions", next);
        return next;
      });
    },
    [postComment],
  );

  const syncComments = useCallback(() => {
    const pending = sessions.filter(
      (s) => !s.synced && s.task_id !== "demo" && !s.task_id.startsWith("tmp-"),
    );
    for (const s of pending) postComment(s);
    const next = sessions.map((s) => ({ ...s, synced: true }));
    setSessions(next);
    save("tb_sessions", next);
    showToast(
      pending.length ? `Syncing ${pending.length} logs to Todoist comments` : "All logs already synced",
    );
  }, [sessions, postComment, showToast]);

  const proFail = useCallback(() => {
    if (noDuration) return;
    setNoDuration(true);
    save("tb_no_duration", true);
    showToast("Durations need Todoist Pro — timers still work locally");
  }, [noDuration, showToast]);

  const moveTo = useCallback(
    async (t: Task, sectionId: string) => {
      const prev = tasksRef.current;
      setTasks((ts) => ts.map((x) => (x.id === t.id ? { ...x, section_id: sectionId } : x)));
      try {
        await mutate(token, {
          path: `/tasks/${t.id}/move`,
          method: "POST",
          body: { section_id: sectionId },
        });
      } catch {
        setTasks(prev);
        showToast("Move failed — rolled back");
      }
    },
    [token, showToast],
  );

  const moveToProject = useCallback(
    async (t: Task, targetId: string) => {
      const targetName = projects.find((p) => p.id === targetId)?.name ?? "list";
      const fromProjectId = projectId;
      const prev = tasksRef.current;
      setExpandedId(null);
      setTasks((ts) => ts.filter((x) => x.id !== t.id));
      try {
        await mutate(token, {
          path: `/tasks/${t.id}/move`,
          method: "POST",
          body: { project_id: targetId },
        });
      } catch {
        setTasks(prev);
        showToast("Move failed — rolled back");
        return;
      }
      showToast(`Moved to ${targetName}.`, async () => {
        try {
          await mutate(token, {
            path: `/tasks/${t.id}/move`,
            method: "POST",
            body: t.section_id ? { section_id: t.section_id } : { project_id: fromProjectId },
          });
          setTasks((ts) => [...ts, t]);
        } catch {
          showToast("Undo failed");
        }
      });
    },
    [projectId, projects, token, showToast],
  );

  const changeDuration = useCallback(
    async (t: Task, minutes: number) => {
      setTasks((ts) =>
        sortTasks(
          ts.map((x) => (x.id === t.id ? { ...x, duration: { amount: minutes, unit: "minute" } } : x)),
        ),
      );
      if (noDuration) return;
      try {
        await mutate(token, {
          path: `/tasks/${t.id}`,
          method: "POST",
          body: { duration: minutes, duration_unit: "minute" },
        });
      } catch (e) {
        if (!(e instanceof TypeError)) proFail();
      }
    },
    [noDuration, proFail, token],
  );

  const updateTask = useCallback(
    async (
      id: string,
      fields: { content?: string; description?: string },
      renameOpts?: {
        ocSessions: OpenCodeLiveSession[];
        defaultServerId: string;
        syncOpenCode: () => void;
      },
    ) => {
      const resolvedId = tmpIdMapRef.current.get(id) ?? id;
      const prev = tasksRef.current;
      const existingTask = prev.find((x) => x.id === resolvedId || x.id === id);
      setTasks((ts) =>
        ts.map((x) => (x.id === resolvedId || x.id === id ? { ...x, ...fields } : x)),
      );
      if (resolvedId.startsWith("tmp-")) return;
      try {
        await mutate(token, { path: `/tasks/${resolvedId}`, method: "POST", body: fields });
        if (renameOpts && fields.content && existingTask && fields.content !== existingTask.content) {
          const meta = parseTaskDescription(fields.description ?? existingTask.description);
          for (const sid of meta.sessions) {
            const live = renameOpts.ocSessions.find((s) => s.id === sid);
            const srvId = live?.serverId || meta.server || renameOpts.defaultServerId;
            void renameOpenCodeSession(sid, fields.content, srvId)
              .then(() => renameOpts.syncOpenCode())
              .catch(() => {});
          }
        }
      } catch {
        setTasks(prev);
        showToast("Save failed — rolled back");
        throw new Error("save failed");
      }
    },
    [token, showToast],
  );

  const deleteTask = useCallback(
    async (t: Task) => {
      clearTaskDraft(t.id);
      const snapshot = t;
      const prev = tasksRef.current;
      setExpandedId(null);
      setTasks((ts) => ts.filter((x) => x.id !== t.id));
      try {
        await mutate(token, { path: `/tasks/${t.id}`, method: "DELETE" });
      } catch {
        setTasks(prev);
        showToast("Delete failed — rolled back");
        return;
      }
      showToast("Task deleted.", async () => {
        try {
          const created = (await api(token, "/tasks", "POST", {
            content: snapshot.content,
            description: snapshot.description ?? "",
            project_id: projectId,
            ...(snapshot.section_id ? { section_id: snapshot.section_id } : {}),
            priority: snapshot.priority,
            ...(snapshot.duration
              ? { duration: snapshot.duration.amount, duration_unit: "minute" }
              : {}),
          })) as Task;
          setTasks((ts) => [...ts, created]);
          setSessions((ss) => {
            const next = ss.map((s) =>
              s.task_id === snapshot.id ? { ...s, task_id: created.id } : s,
            );
            save("tb_sessions", next);
            return next;
          });
        } catch {
          showToast("Undo failed");
        }
      });
    },
    [projectId, token, showToast],
  );

  const archiveAll = useCallback(async () => {
    const prev = tasksRef.current;
    const done = tasksRef.current.filter((t) => t.section_id === roles.done);
    setTasks((ts) => ts.filter((t) => t.section_id !== roles.done));
    try {
      for (const t of done) await mutate(token, { path: `/tasks/${t.id}/close`, method: "POST" });
      save("tb_archived", todayStr());
      setArchivedDay(todayStr());
    } catch {
      setTasks(prev);
      setError("Complete failed — rolled back");
    }
  }, [roles.done, token]);

  const toggleRow = useCallback((id: string) => setExpandedId((cur) => (cur === id ? null : id)), []);

  return {
    token,
    setToken,
    oauthErr,
    projectId,
    setProjectId,
    projectIdRef,
    syncedProjectRef,
    projects,
    tasks,
    setTasks,
    tasksRef,
    tmpIdMapRef,
    sections,
    setSections,
    sectionList,
    setSectionList,
    roles,
    setRoles,
    prefs,
    updatePrefs,
    noDuration,
    proFail,
    sessions,
    archivedDay,
    spentBy,
    expandedId,
    setExpandedId,
    toggleRow,
    error,
    dismissedError,
    setDismissedError,
    updateRoles,
    switchProject,
    createSection,
    logSession,
    syncComments,
    moveTo,
    moveToProject,
    changeDuration,
    updateTask,
    deleteTask,
    archiveAll,
  };
}
