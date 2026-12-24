import { formatTaskDescription, parseTaskDescription } from "../opencode/meta.ts";
import { api, arr } from "./api.ts";
import { ROLE_DEF, type Project, type RoleMap, type SectionInfo, type SectionMap, type Task } from "./types.ts";

export async function fetchAllProjectTasks(token: string, projectId: string): Promise<Task[]> {
  const all: Task[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 20; i++) {
    const qs = `project_id=${projectId}&limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const res = (await api(token, `/tasks?${qs}`)) as
      | Task[]
      | { results?: Task[]; next_cursor?: string | null };
    if (Array.isArray(res)) return res;
    all.push(...(res.results ?? []));
    if (!res.next_cursor) break;
    cursor = res.next_cursor;
  }
  return all;
}

export async function fetchProjectSections(token: string, projectId: string) {
  const sec = await api(token, `/sections?project_id=${projectId}`);
  const list = arr<SectionInfo>(sec);
  const map: SectionMap = {};
  for (const s of list) map[s.name.toLowerCase()] = s.id;
  return { list, map };
}

export function detectRoleMap(prev: RoleMap, list: SectionInfo[], map: SectionMap): RoleMap {
  const next: RoleMap = { ...prev };
  for (const d of ROLE_DEF) {
    if (next[d.role] && list.some((s) => s.id === next[d.role])) continue;
    const hit = d.names.map((n) => map[n]).find(Boolean);
    if (hit) next[d.role] = hit;
    else delete next[d.role];
  }
  return next;
}

export function mergeRemoteTasks(prev: Task[], fetched: Task[]): Task[] {
  const prevById = new Map(prev.map((x) => [x.id, x]));
  const tmpTasks = prev.filter((x) => x.id.startsWith("tmp-"));
  const merged = fetched.map((remoteTask) => {
    const localTask = prevById.get(remoteTask.id);
    if (!localTask) return remoteTask;
    const localMeta = parseTaskDescription(localTask.description);
    const remoteMeta = parseTaskDescription(remoteTask.description);
    if (localMeta.sessions.length > 0 && remoteMeta.sessions.length === 0) {
      return {
        ...remoteTask,
        description: formatTaskDescription({
          ...remoteMeta,
          jira: remoteMeta.jira || localMeta.jira,
          server: remoteMeta.server || localMeta.server,
          model: remoteMeta.model || localMeta.model,
          repo: remoteMeta.repo || localMeta.repo,
          sessions: localMeta.sessions,
        }),
      };
    }
    return remoteTask;
  });
  return [...merged, ...tmpTasks];
}

export function sortProjectsList(raw: unknown): Project[] {
  return arr<Project>(raw)
    .filter((p) => p.name !== "Inbox")
    .sort((a, b) => Number(b.is_favorite ?? false) - Number(a.is_favorite ?? false));
}
