import type { TaskContextCopyInput, TaskDraft, TaskMeta, TaskMetaStatus } from "./types.ts";

const TASK_META_STATUSES = new Set<TaskMetaStatus>([
  "backlog",
  "queued",
  "running",
  "needs_you",
  "done",
]);

const DRAFTS_KEY = "tb_task_drafts";
const META_RE = /\[opencode:([^\]]+)\]\s*$/;
const JIRA_KEY_RE = /\b([A-Z][A-Z0-9_]{1,15}-\d+)\b/;
const NON_JIRA_PREFIXES = new Set([
  "UTF",
  "SHA",
  "ISO",
  "AES",
  "RSA",
  "TLS",
  "HTTP",
  "RFC",
  "CVE",
  "ESP",
]);

function hasDraftContent(d: TaskDraft): boolean {
  return Boolean(
    d.title?.trim() || d.note?.trim() || d.prompt?.trim() || d.replyText?.trim() || d.notesOpen,
  );
}

export function loadTaskDraft(taskId: string): TaskDraft | undefined {
  if (!taskId || typeof window === "undefined") return undefined;
  try {
    const raw = localStorage.getItem(DRAFTS_KEY);
    if (!raw) return undefined;
    return (JSON.parse(raw) as Record<string, TaskDraft>)[taskId];
  } catch {
    return undefined;
  }
}

export function saveTaskDraft(taskId: string, patch: Partial<TaskDraft>) {
  if (!taskId || typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(DRAFTS_KEY);
    const drafts = raw ? (JSON.parse(raw) as Record<string, TaskDraft>) : {};
    const updated: TaskDraft = { ...(drafts[taskId] ?? {}), ...patch };
    if (hasDraftContent(updated)) drafts[taskId] = updated;
    else delete drafts[taskId];
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
  } catch {
    /* ignore storage errors */
  }
}

export function clearTaskDraft(taskId: string, fields?: Array<keyof TaskDraft>) {
  if (!taskId || typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(DRAFTS_KEY);
    if (!raw) return;
    const drafts = JSON.parse(raw) as Record<string, TaskDraft>;
    if (!drafts[taskId]) return;
    if (!fields || fields.length === 0) {
      delete drafts[taskId];
    } else {
      for (const f of fields) delete drafts[taskId][f];
      if (!hasDraftContent(drafts[taskId])) delete drafts[taskId];
    }
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
  } catch {
    /* ignore storage errors */
  }
}

export function extractJiraKey(text?: string | null): string {
  if (!text) return "";
  const m = text.match(JIRA_KEY_RE);
  if (!m) return "";
  const prefix = m[1].split("-")[0];
  return NON_JIRA_PREFIXES.has(prefix) ? "" : m[1];
}

export function parseTaskDescription(desc?: string | null): TaskMeta {
  const raw = (desc ?? "").trim();
  const base: TaskMeta = {
    note: "",
    prompt: "",
    repo: "",
    server: "",
    model: "",
    sessions: [],
    queued: false,
    status: undefined,
    jira: "",
  };
  if (!raw) return base;

  let body = raw;
  const match = body.match(META_RE);
  if (match) {
    body = body.slice(0, match.index).trim();
    for (const p of match[1].split(/\s+/)) {
      if (p.startsWith("ses=")) {
        base.sessions = p.slice(4).split(",").map((s) => s.trim()).filter(Boolean);
      } else if (p.startsWith("repo=")) {
        base.repo = p.slice(5).trim();
      } else if (p.startsWith("srv=")) {
        base.server = p.slice(4).trim();
      } else if (p.startsWith("model=")) {
        base.model = p.slice(6).trim();
      } else if (p.startsWith("jira=")) {
        base.jira = p.slice(5).trim().toUpperCase();
      } else if (p.startsWith("status=")) {
        const val = p.slice(7).trim() as TaskMetaStatus;
        if (TASK_META_STATUSES.has(val)) {
          base.status = val;
          if (val === "queued") base.queued = true;
        }
      } else if (p === "queue=1" || p === "queued=1") {
        base.queued = true;
      } else if (p === "park=1" || p === "parked=1") {
        base.parked = true;
      } else if (p.startsWith("wait=")) {
        const rawWait = p.slice(5).trim();
        try {
          base.wait = decodeURIComponent(rawWait);
        } catch {
          base.wait = rawWait;
        }
        if (base.wait) base.parked = true;
      }
    }
  }

  if (!base.jira) base.jira = extractJiraKey(body);

  if (body === "---") return base;
  if (body.startsWith("---\n")) {
    return { ...base, prompt: body.slice(4).replace(/^(---\n)+/, "").trim() };
  }
  if (body.includes("\n---\n")) {
    const [notePart, ...promptParts] = body.split("\n---\n");
    return {
      ...base,
      note: notePart.trim() === "---" ? "" : notePart.trim(),
      prompt: promptParts.filter((p) => p.trim() !== "---").join("\n---\n").trim(),
    };
  }
  return { ...base, note: body.trim() };
}

export function formatTaskDescription(meta: TaskMeta): string {
  const note = meta.note.trim();
  const prompt = meta.prompt.trim();
  const parts: string[] = [];

  if (note && prompt) parts.push(`${note}\n---\n${prompt}`);
  else if (note) parts.push(note);
  else if (prompt) parts.push(`\n---\n${prompt}`);

  const tags: string[] = [];
  if (meta.jira?.trim()) tags.push(`jira=${meta.jira.trim().toUpperCase()}`);
  if (meta.server?.trim()) tags.push(`srv=${meta.server.trim()}`);
  if (meta.model?.trim()) tags.push(`model=${meta.model.trim()}`);
  if (meta.sessions.length > 0) tags.push(`ses=${Array.from(new Set(meta.sessions)).join(",")}`);
  if (meta.repo.trim()) tags.push(`repo=${meta.repo.trim()}`);
  const status = meta.status ?? (meta.queued ? "queued" : undefined);
  if (status) tags.push(`status=${status}`);
  if (meta.queued) tags.push("queue=1");
  if (meta.wait?.trim()) tags.push(`wait=${encodeURIComponent(meta.wait.trim())}`);
  else if (meta.parked) tags.push("park=1");
  if (tags.length > 0) parts.push(`[opencode:${tags.join(" ")}]`);

  return parts.join("\n").trim();
}

export function deriveTaskMetaStatus(
  task: { section_id?: string | null; completed_at?: string | null },
  roles: { focus?: string; buffer?: string; waiting?: string; backlog?: string; done?: string },
  meta: TaskMeta,
  liveSession?: { status: string },
): TaskMetaStatus {
  if (task.completed_at || (roles.done && task.section_id === roles.done)) return "done";
  if (liveSession?.status === "running") return "running";
  if (liveSession) return "needs_you";
  if (meta.parked || (roles.waiting && task.section_id === roles.waiting)) return "backlog";
  if (meta.queued) return "queued";
  if (!task.section_id || (roles.backlog && task.section_id === roles.backlog)) return "backlog";
  return "queued";
}

export function formatTaskContextForCopy(input: TaskContextCopyInput): string {
  const lines: string[] = [
    "[TaskToRun Context]",
    `- Todoist Task ID: ${input.taskId}`,
    `- Title: ${input.title.trim() || "(untitled)"}`,
  ];

  const metaParts: string[] = [];
  if (input.projectName?.trim()) metaParts.push(`Project: ${input.projectName.trim()}`);
  if (input.priority && input.priority >= 1 && input.priority <= 4) {
    metaParts.push(`Priority: p${5 - input.priority}`);
  }
  if (input.durationMinutes && input.durationMinutes > 0) {
    metaParts.push(`Duration: ${input.durationMinutes}m`);
  }
  if (input.jiraKey?.trim()) metaParts.push(`Jira: ${input.jiraKey.trim()}`);
  if (metaParts.length > 0) lines.push(`- ${metaParts.join(" | ")}`);

  const notes = input.notes?.trim();
  if (notes) {
    lines.push("- Notes:");
    for (const line of notes.split(/\r?\n/)) lines.push(`  ${line}`);
  }

  const hasOpenCode = Boolean(
    input.serverId?.trim() ||
      input.repo?.trim() ||
      input.directory?.trim() ||
      input.sessionId?.trim() ||
      input.lastAssistantText?.trim(),
  );
  if (hasOpenCode) {
    lines.push("- OpenCode:");
    const targetParts: string[] = [];
    if (input.serverId?.trim()) targetParts.push(`Server: ${input.serverId.trim()}`);
    if (input.repo?.trim()) targetParts.push(`Repo: ${input.repo.trim()}`);
    if (input.directory?.trim()) targetParts.push(`Dir: ${input.directory.trim()}`);
    if (targetParts.length > 0) lines.push(`  - ${targetParts.join(" | ")}`);
    if (input.sessionId?.trim()) {
      const sid = input.sessionId.trim();
      lines.push(`  - Session: ${sid} (opencode -s ${sid})`);
    }
    const summary = input.lastAssistantText?.trim();
    if (summary) {
      const clipped = summary.length > 1200 ? `${summary.slice(0, 1200).trimEnd()}…` : summary;
      lines.push("  - Latest output:");
      for (const line of clipped.split(/\r?\n/)) lines.push(`    ${line}`);
    }
  }

  return lines.join("\n");
}
