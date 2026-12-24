import type { AppView } from "../../hooks/useOpenCodeController";
import type { useOpenCodeController } from "../../hooks/useOpenCodeController";
import type { useTodoistStore } from "../../hooks/useTodoistStore";
import { extractJiraKey, formatTaskDescription, resolveServer } from "../opencode";
import { save } from "../storage";
import { mutate } from "./api";
import { deriveTitleFromPrompt, parseAdd } from "./helpers";
import { detectRoleMap, fetchProjectSections } from "./sync";
import { ROLE_DEF, type AddExtra, type Task } from "./types";

export async function createTodoistTask(opts: {
  raw: string;
  fallbackSection?: string;
  extra?: AddExtra;
  todoist: ReturnType<typeof useTodoistStore>;
  oc: ReturnType<typeof useOpenCodeController>;
  setView: (v: AppView) => void;
  showToast: (msg: string) => void;
}): Promise<string | undefined> {
  const { raw, fallbackSection, extra, todoist, oc, setView, showToast } = opts;
  const {
    token,
    projectId,
    projectIdRef,
    syncedProjectRef,
    sections,
    sectionList,
    roles,
    setSections,
    setSectionList,
    setRoles,
    updateRoles,
    createSection,
    setTasks,
    tasksRef,
    tmpIdMapRef,
    noDuration,
    proFail,
    setExpandedId,
  } = todoist;

  const targetProjectId = projectId;
  let activeSections = sections;
  let activeSectionList = sectionList;
  let activeRoles = roles;

  if (syncedProjectRef.current !== targetProjectId && token && targetProjectId) {
    try {
      const secData = await fetchProjectSections(token, targetProjectId);
      const nextRoles = detectRoleMap({}, secData.list, secData.map);
      activeSectionList = secData.list;
      activeSections = secData.map;
      activeRoles = nextRoles;
      if (projectIdRef.current === targetProjectId) {
        syncedProjectRef.current = targetProjectId;
        save("tb_section_list", secData.list);
        save("tb_sections", secData.map);
        save("tb_roles", nextRoles);
        setSectionList(secData.list);
        setSections(secData.map);
        setRoles(nextRoles);
      }
    } catch {
      /* fall through */
    }
  }

  const p = extra?.captureFields
    ? {
        content: raw.trim(),
        ...extra.captureFields,
        server: undefined,
        repo: undefined,
        prompt: undefined,
      }
    : parseAdd(raw, activeSections, oc.ocConfig.servers, oc.ocProjectsByServer);

  if (!p.content) {
    if (extra?.prompt) p.content = deriveTitleFromPrompt(extra.prompt);
    else return;
  }
  let overflowNote = "";
  if (p.content.length > 500) {
    if (!extra?.note && !extra?.prompt && !p.prompt) overflowNote = p.content;
    p.content = deriveTitleFromPrompt(p.content, 120);
  }

  const roleFallback = extra?.targetRole ? activeRoles[extra.targetRole] : undefined;
  let resolvedFallback =
    fallbackSection && activeSectionList.some((s) => s.id === fallbackSection)
      ? fallbackSection
      : roleFallback && activeSectionList.some((s) => s.id === roleFallback)
        ? roleFallback
        : undefined;

  if (!p.sectionName && !resolvedFallback && extra?.targetRole === "focus" && token && targetProjectId) {
    const existingHit = ROLE_DEF[0].names.map((n) => activeSections[n]).find(Boolean);
    if (existingHit) {
      resolvedFallback = existingHit;
      activeRoles = { ...activeRoles, focus: existingHit };
      if (projectIdRef.current === targetProjectId) updateRoles(activeRoles);
    } else {
      try {
        const created = await createSection("Focus", targetProjectId);
        resolvedFallback = created.id;
        activeRoles = { ...activeRoles, focus: created.id };
        if (projectIdRef.current === targetProjectId) {
          updateRoles(activeRoles);
          showToast('Created "Focus" section in this project');
        }
      } catch {
        showToast("Could not create Focus section");
        return;
      }
    }
  }

  const sectionId =
    (p.sectionName && activeSections[p.sectionName.toLowerCase()]) || resolvedFallback;
  const repo = extra?.repo || p.repo || "";
  const jiraKey = (extra?.jira || extractJiraKey(extra?.prompt || p.content) || "").toUpperCase();
  const explicitServer = extra?.server || p.server;
  const hasAgentContext = Boolean(
    explicitServer ||
      repo ||
      jiraKey ||
      extra?.prompt ||
      p.prompt ||
      extra?.mode === "agent" ||
      (extra?.sessions && extra.sessions.length > 0),
  );
  const targetSrv = hasAgentContext
    ? resolveServer(explicitServer || oc.ocConfig.defaultServerId, oc.ocConfig)
    : null;
  const serverId = targetSrv ? targetSrv.id : "";
  const discoveredDefault = serverId
    ? (oc.ocModelsByServer[serverId] ?? []).find((m) => m.isDefault)?.key
    : undefined;
  const model = hasAgentContext
    ? extra?.model || targetSrv?.defaultModel || oc.ocConfig.defaultModel || discoveredDefault || ""
    : "";
  const prompt = extra?.prompt || p.prompt || "";
  const note = extra?.note || overflowNote;
  const linkedSessions = extra?.sessions ? [...extra.sessions] : [];
  const run = extra?.mode === "agent";
  const online = oc.ocServerOnlineById[serverId] ?? false;

  const taskMeta = {
    note,
    prompt,
    repo,
    server: serverId,
    model: model || undefined,
    sessions: linkedSessions,
    queued: run && !online,
    jira: jiraKey || undefined,
  };
  const description = formatTaskDescription(taskMeta);
  const tmp: Task = {
    id: `tmp-${crypto.randomUUID?.() ?? Date.now()}`,
    content: p.content,
    description: description || null,
    priority: p.priority ?? 1,
    section_id: sectionId ?? null,
    duration: p.duration != null ? { amount: p.duration, unit: "minute" } : undefined,
    added_at: new Date().toISOString(),
  };
  setTasks((ts) => [...ts, tmp]);

  const buildBody = (withDur: boolean) => ({
    content: p.content,
    ...(description ? { description } : {}),
    project_id: targetProjectId,
    ...(sectionId ? { section_id: sectionId } : {}),
    ...(withDur && p.duration != null ? { duration: p.duration, duration_unit: "minute" } : {}),
    ...(p.priority ? { priority: p.priority } : {}),
  });

  const persist = (withDuration: boolean) => {
    const fields = buildBody(withDuration);
    const offlineBody =
      run && online
        ? { ...fields, description: formatTaskDescription({ ...taskMeta, queued: true }) }
        : undefined;
    return mutate(
      token,
      { path: "/tasks", method: "POST", body: fields, localId: tmp.id },
      offlineBody,
    );
  };

  let created: Task | null;
  try {
    try {
      created = await persist(!noDuration);
    } catch (error) {
      if (p.duration == null || noDuration) throw error;
      proFail();
      created = await persist(false);
    }
  } catch (error) {
    setTasks((ts) => ts.filter((t) => t.id !== tmp.id));
    showToast(
      `Could not save task: ${error instanceof Error ? error.message : "Todoist unavailable"}`,
    );
    return;
  }

  if (created && typeof created.id === "string") {
    const real = created;
    tmpIdMapRef.current.set(tmp.id, real.id);
    const latestLocal = tasksRef.current.find((x) => x.id === tmp.id);
    setTasks((ts) =>
      ts.map((x) =>
        x.id === tmp.id
          ? {
              ...real,
              content: latestLocal?.content ?? real.content,
              description: latestLocal?.description ?? real.description,
              duration: x.duration ?? real.duration,
              section_id: x.section_id ?? real.section_id,
            }
          : x,
      ),
    );
    setExpandedId((cur) => (cur === tmp.id ? real.id : cur));
    if (
      latestLocal &&
      (latestLocal.content !== tmp.content ||
        (latestLocal.description ?? "") !== (tmp.description ?? ""))
    ) {
      void mutate(token, {
        path: `/tasks/${real.id}`,
        method: "POST",
        body: { content: latestLocal.content, description: latestLocal.description ?? "" },
      }).catch(() => {});
    }
  }

  const id = created?.id ?? tmp.id;
  if (run) {
    setExpandedId(id);
    setView("focus");
    if (!created && online) {
      const queuedDesc = formatTaskDescription({ ...taskMeta, queued: true });
      setTasks((prev) =>
        prev.map((task) => (task.id === id ? { ...task, description: queuedDesc } : task)),
      );
    }
    if (created && online) {
      const inFocusOrBuffer =
        created.section_id === roles.focus || (roles.buffer && created.section_id === roles.buffer);
      void (inFocusOrBuffer ? oc.launchSavedTask(created) : oc.dispatchTask(created));
    } else {
      showToast(created ? `Queued for ${serverId}` : "Saved locally · Run pending sync");
    }
  } else if (!created) {
    showToast("Saved locally · Pending sync");
  }
  return id;
}
