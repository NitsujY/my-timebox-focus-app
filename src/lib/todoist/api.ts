import { refreshToken } from "../auth.ts";
import { load, save } from "../storage.ts";
import type { Mutation, Session, Task } from "./types.ts";

const API = "https://api.todoist.com/api/v1";

export const sessionComment = (s: Session) => {
  const ai = s.agent_minutes ? ` · ai ${s.agent_minutes}m` : "";
  const oc =
    s.opencode_sessions && s.opencode_sessions.length > 0
      ? ` · 🔗 ${s.opencode_sessions.join(", ")}`
      : "";
  const rp = s.repo ? ` (${s.repo})` : "";
  return `⏱ ${new Date(s.timestamp).toLocaleDateString(undefined, { month: "numeric", day: "numeric" })} · planned ${s.planned_minutes}m · actual ${s.actual_minutes}m${ai} · ${s.completed ? "✓ completed" : "logged"}${oc}${rp}`;
};

export const arr = <T,>(d: unknown): T[] =>
  Array.isArray(d) ? d : ((d as { results?: T[] }).results ?? []);

export const todayStr = () => new Date().toDateString();

export async function api(
  token: string,
  path: string,
  method = "GET",
  body?: object,
  opts?: { noRefresh?: boolean },
) {
  const cleanPassed = token.trim();
  const call = (t: string) =>
    fetch(API + path, {
      method,
      headers: {
        Authorization: `Bearer ${t}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  const stored = load("tb_token", "").trim();
  const effectiveToken = cleanPassed || stored;
  let res = await call(effectiveToken);
  if (res.status === 401 && !opts?.noRefresh && load("tb_refresh", "")) {
    const latestStored = load("tb_token", "").trim();
    if (latestStored && latestStored !== effectiveToken) {
      res = await call(latestStored);
    }
    if (res.status === 401 && load("tb_refresh", "")) {
      res = await call(await refreshToken(effectiveToken));
    }
  }
  if (!res.ok) throw new Error(`${res.status} ${path}`);
  return res.status === 204 ? null : res.json();
}

let pendingWrites = 0;
let lastWriteAt = 0;

export function hasRecentWrite(fetchStartedAt: number): boolean {
  return pendingWrites > 0 || lastWriteAt >= fetchStartedAt - 2000;
}

export async function mutate(token: string, m: Mutation, offlineBody?: object) {
  pendingWrites++;
  try {
    return await api(token, m.path, m.method, m.body);
  } catch (e) {
    if (e instanceof TypeError) {
      const q = load<Mutation[]>("tb_queue", []);
      q.push(offlineBody ? { ...m, body: offlineBody } : m);
      save("tb_queue", q);
      return null;
    }
    throw e;
  } finally {
    pendingWrites--;
    lastWriteAt = Date.now();
  }
}

let flushingQueue = false;
export async function flushQueue(token: string, onCreated: (id: string, task: Task) => void) {
  if (flushingQueue) return;
  const batch = load<Mutation[]>("tb_queue", []);
  if (!batch.length) return;
  flushingQueue = true;
  const failed: Mutation[] = [];
  try {
    for (const m of batch) {
      try {
        const result = await api(token, m.path, m.method, m.body);
        if (m.localId && result?.id) onCreated(m.localId, result);
      } catch {
        failed.push(m);
      }
    }
    const appended = load<Mutation[]>("tb_queue", []).slice(batch.length);
    save("tb_queue", [...failed, ...appended]);
  } finally {
    flushingQueue = false;
  }
}
