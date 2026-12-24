import { KNOWN_REPOS } from "../opencode/defaults.ts";
import { extractJiraKey, parseTaskDescription } from "../opencode/meta.ts";
import { mergeRepos } from "../opencode/repos.ts";
import type {
  OpenCodeLiveSession,
  OpenCodeRepo,
  OpenCodeServer,
  TaskMeta,
  TriageState,
} from "../opencode/types.ts";
import type { SectionMap, Task } from "./types.ts";

export function fmt(sec: number) {
  const s = Math.max(0, Math.round(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export const sortTasks = (ts: Task[]) =>
  [...ts].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const da = a.due?.datetime ?? a.due?.date ?? "9999";
    const db = b.due?.datetime ?? b.due?.date ?? "9999";
    if (da !== db) return da.localeCompare(db);
    return (b.added_at ?? "").localeCompare(a.added_at ?? "");
  });

export const shortRepo = (r?: string) => (r ? r.replace(/^vyond\//, "").replace(/^homelab\//, "") : "");

export function deriveTitleFromPrompt(prompt: string, maxLen = 60): string {
  const lines = prompt
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const prose = lines.find(
    (line) =>
      !/^(?:https?:\/\/|```|at\s|\d{4}-\d\d-\d\d|(?:error|warn|info|debug)[:\s]|[{}[\]])/i.test(
        line,
      ),
  );
  const cleaned = (prose ?? lines[0] ?? "")
    .replace(/^#{1,6}\s+/, "")
    .replace(/^[-*•]\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "Agent task";
  if (cleaned.length <= maxLen) return cleaned;
  const cut = cleaned.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(" ");
  const base = lastSpace >= Math.floor(maxLen * 0.5) ? cut.slice(0, lastSpace) : cut;
  return `${base.trimEnd()}…`;
}

// Mini NL parse: "Fix VPN 15m #Focus p1 ~devbox @eks-manifest // check ingress.yaml"
export function parseAdd(
  raw: string,
  sections: SectionMap,
  servers?: OpenCodeServer[],
  projectsByServer?: Record<string, OpenCodeRepo[]>,
) {
  let text = raw;
  let prompt: string | undefined;
  const slashMatch = text.match(/(?:^|\s)\/\//);
  if (slashMatch && slashMatch.index !== undefined) {
    const slashIdx = text.indexOf("//", slashMatch.index);
    prompt = text.slice(slashIdx + 2).trim() || undefined;
    text = text.slice(0, slashIdx);
  }
  let content = ` ${text} `;
  let duration: number | undefined;
  let priority: number | undefined;
  let sectionName: string | undefined;
  let repo: string | undefined;
  let server: string | undefined;

  content = content.replace(/\s(\d+)m(?=\s)/i, (_m, n) => {
    duration = +n;
    return " ";
  });
  content = content.replace(/\s#(\w+)(?=\s)/, (m, n) =>
    sections[(n as string).toLowerCase()] ? ((sectionName = n as string), " ") : (m as string),
  );
  content = content.replace(/\sp([1-4])(?=\s)/i, (_m, n) => {
    priority = 5 - +n;
    return " ";
  });
  content = content.replace(/\s~([\w.-]+)(?=\s)/, (m, s: string) => {
    const hit = servers?.find(
      (srv) =>
        srv.id.toLowerCase() === s.toLowerCase() || srv.name.toLowerCase() === s.toLowerCase(),
    );
    if (!hit) return m;
    server = hit.id;
    return " ";
  });

  const activeSrv = servers?.find((s) => s.id === server) ?? servers?.[0];
  const discovered =
    (server && projectsByServer?.[server]) || (activeSrv && projectsByServer?.[activeSrv.id]) || [];
  const candidateRepos = mergeRepos(
    activeSrv?.repos?.length ? activeSrv.repos : KNOWN_REPOS,
    discovered,
  );
  content = content.replace(/\s@([\w./-]+)(?=\s)/, (m, r: string) => {
    const match =
      candidateRepos.find(
        (k) =>
          k.label.toLowerCase() === r.toLowerCase() ||
          k.label.toLowerCase().endsWith(`/${r.toLowerCase()}`),
      ) ??
      KNOWN_REPOS.find(
        (k) =>
          k.label.toLowerCase() === r.toLowerCase() ||
          k.label.toLowerCase().endsWith(`/${r.toLowerCase()}`),
      );
    if (!match) return m;
    repo = match.label;
    return " ";
  });

  return {
    content: content.trim().replace(/\s{2,}/g, " "),
    duration,
    priority,
    sectionName,
    server,
    repo,
    prompt,
  };
}

export const TRIAGE_UI: Record<
  TriageState,
  { label: string; leftBar: string; dot: string; labelCls: string }
> = {
  needs_you: {
    label: "Needs You",
    leftBar: "border-l-orange-500 bg-zinc-900/60",
    dot: "bg-orange-500",
    labelCls: "text-orange-400 font-medium",
  },
  working: {
    label: "Agent Working",
    leftBar: "border-l-zinc-500",
    dot: "bg-zinc-300 animate-pulse",
    labelCls: "text-zinc-300",
  },
  queued: {
    label: "Queued",
    leftBar: "",
    dot: "bg-zinc-600",
    labelCls: "text-zinc-500",
  },
};

export function resolveTaskTriage(
  t: Task,
  ocSessions: OpenCodeLiveSession[],
): { triage: TriageState; liveSession?: OpenCodeLiveSession; meta: TaskMeta } {
  const rawMeta = parseTaskDescription(t.description);
  const meta: TaskMeta = {
    ...rawMeta,
    jira: rawMeta.jira || extractJiraKey(t.content) || undefined,
  };
  const linked = meta.sessions
    .map((sid) => ocSessions.find((s) => s.id === sid))
    .filter((s): s is OpenCodeLiveSession => Boolean(s));
  const liveSession = linked[linked.length - 1];

  if (!liveSession) return { triage: "queued", meta };
  if (liveSession.status === "running") return { triage: "working", liveSession, meta };
  return { triage: "needs_you", liveSession, meta };
}
