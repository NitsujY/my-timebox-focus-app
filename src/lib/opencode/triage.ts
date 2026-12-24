import type { SessionMessageAssistant } from "@opencode/client";
import { loadOpenCodeConfig, openCodeClient, resolveServer } from "./config.ts";
import { DEFAULT_WORKSPACE_DIR } from "./defaults.ts";
import { parseTaskDescription } from "./meta.ts";
import { createAndPromptOpenCodeSession, deleteOpenCodeSession } from "./sessions.ts";
import type {
  BacklogSignal,
  BacklogSuggestion,
  TriageResult,
  TriageTaskInput,
} from "./types.ts";

function assistantText(message: SessionMessageAssistant) {
  return message.content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

const BLOCKER_RE = /\b(block|fix|bug|broken|fail|error|panic|crash|incident|p0|p1|urgent)\b/i;

export async function suggestBacklogTasks(opts: {
  backlogTasks: TriageTaskInput[];
  focusTasks?: TriageTaskInput[];
  recentRepos?: string[];
  serverId?: string;
  defaultMinutes?: number;
}): Promise<TriageResult> {
  const { backlogTasks, focusTasks = [], recentRepos = [], defaultMinutes = 25 } = opts;
  if (backlogTasks.length === 0) return { suggestions: [], source: "heuristic" };

  const recentRepoSet = new Set(recentRepos.map((r) => r.toLowerCase().trim()).filter(Boolean));
  for (const ft of focusTasks) {
    const meta = parseTaskDescription(ft.description);
    if (meta.repo) recentRepoSet.add(meta.repo.toLowerCase().trim());
  }
  const today = new Date().toISOString().split("T")[0];

  const scored: BacklogSuggestion[] = backlogTasks
    .map((t) => {
      const meta = parseTaskDescription(t.description);
      const signals: BacklogSignal[] = [];
      let score = (t.priority || 1) * 25;

      if (t.due?.date && t.due.date <= today) {
        signals.push("deadline");
        score += 45;
      }
      if (BLOCKER_RE.test(t.content) || (meta.note && BLOCKER_RE.test(meta.note))) {
        signals.push("blocker");
        score += 35;
      }
      const taskRepo = meta.repo.toLowerCase().trim();
      if (taskRepo && recentRepoSet.has(taskRepo)) {
        signals.push("recent");
        score += 30;
      }
      const isAgent = Boolean(meta.queued || meta.prompt);
      if (isAgent) {
        signals.push("agent");
        score += 20;
      }
      const dur = t.duration?.amount ?? defaultMinutes;
      if (dur <= 20) {
        signals.push("quick");
        score += 15;
      }
      return {
        taskId: t.id,
        score,
        suggestedMinutes: dur,
        strategy: (isAgent ? "agent" : "focus") as "agent" | "focus",
        signals,
        targetServerId: meta.server || opts.serverId,
        targetRepo: meta.repo,
      };
    })
    .sort((a, b) => b.score - a.score);

  const heuristicTop = scored.slice(0, 3);
  const srv = resolveServer(opts.serverId);
  const cfg = loadOpenCodeConfig();
  if (srv.enabled === false) return { suggestions: heuristicTop, source: "heuristic" };

  try {
    const client = openCodeClient(srv);
    await client.session.list({ limit: 1 }, { signal: AbortSignal.timeout(2000) });

    const candidates = scored.slice(0, 8).map((s) => {
      const t = backlogTasks.find((item) => item.id === s.taskId)!;
      const meta = parseTaskDescription(t.description);
      return {
        id: t.id,
        title: t.content,
        priority: `P${t.priority || 1}`,
        repo: meta.repo || undefined,
        agentPrompt: meta.prompt || undefined,
        duration: `${s.suggestedMinutes}m`,
      };
    });

    const promptText = `Select top 3 tasks from this backlog to pull into focus right now.
Return ONLY valid JSON array with up to 3 objects: [{"taskId": string, "strategy": "focus" | "agent", "signals": string[]}]
Signals: "blocker", "deadline", "recent", "agent", "quick".
Candidates:
${JSON.stringify(candidates, null, 2)}`;

    const sessionId = await createAndPromptOpenCodeSession({
      title: "[Triage] Backlog Suggestions",
      directory: srv.defaultDir || DEFAULT_WORKSPACE_DIR,
      promptText,
      serverId: srv.id,
      modelKey: srv.defaultModel || cfg.defaultModel,
    });

    const pollStart = Date.now();
    let assistantReply = "";
    while (Date.now() - pollStart < 5000) {
      await new Promise((r) => setTimeout(r, 500));
      const json = await client.message.list({ sessionID: sessionId, limit: 5 });
      const assistant = json.data.find((m) => m.type === "assistant");
      if (assistant) {
        const text = assistantText(assistant);
        if (text.trim()) {
          assistantReply = text.trim();
          break;
        }
      }
    }
    void deleteOpenCodeSession(sessionId, srv.id);

    const match = assistantReply.match(/\[[\s\S]*\]/);
    if (match) {
      const parsed = JSON.parse(match[0]) as Array<{
        taskId: string;
        strategy?: "focus" | "agent";
        signals?: BacklogSignal[];
      }>;
      if (Array.isArray(parsed) && parsed.length > 0) {
        const valid = parsed.flatMap((item) => {
          const orig = scored.find((s) => s.taskId === item.taskId);
          if (!orig) return [];
          const signals = Array.from(new Set([...(item.signals || []), ...orig.signals])).filter(
            (sig): sig is BacklogSignal =>
              ["blocker", "deadline", "recent", "agent", "quick"].includes(sig),
          );
          return [{ ...orig, strategy: item.strategy === "agent" ? ("agent" as const) : orig.strategy, signals }];
        });
        if (valid.length > 0) {
          return {
            suggestions: valid.slice(0, 3),
            source: "opencode",
            serverName: srv.name,
            modelLabel: srv.defaultModel || "OpenCode",
          };
        }
      }
    }
  } catch {
    /* fallback to heuristic */
  }

  return { suggestions: heuristicTop, source: "heuristic" };
}
