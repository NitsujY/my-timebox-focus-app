import type { SessionMessageAssistant } from "@opencode/client";
import { OpenCodeHttpError, unwrapClientError } from "./client.ts";
import { getOpenCodeWebUrl, loadOpenCodeConfig, openCodeClient, resolveServer } from "./config.ts";
import { DEFAULT_WORKSPACE_DIR, KNOWN_REPOS } from "./defaults.ts";
import { getServerRepos } from "./repos.ts";
import { createAndPromptOpenCodeSession, deleteOpenCodeSession } from "./sessions.ts";
import type {
  JiraAssignedIssue,
  JiraPullResult,
  OpenCodeLiveSession,
  OpenCodeRepo,
  OpenCodeServer,
} from "./types.ts";

const JIRA_CACHE_KEY = "tb_jira_assigned_cache";

export function loadCachedJiraIssues(): JiraPullResult | null {
  try {
    const raw = localStorage.getItem(JIRA_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as JiraPullResult;
    return parsed && Array.isArray(parsed.issues) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveCachedJiraIssues(res: JiraPullResult): void {
  try {
    localStorage.setItem(JIRA_CACHE_KEY, JSON.stringify(res));
  } catch {
    /* ignore quota errors */
  }
}

export function inferRepoFromJiraText(
  key: string,
  summary: string,
  description = "",
  availableRepos: OpenCodeRepo[] = KNOWN_REPOS,
): string {
  const combined = `${key} ${summary} ${description}`.toLowerCase();
  const repos = availableRepos.length > 0 ? availableRepos : KNOWN_REPOS;

  for (const r of repos) {
    const slug = r.label.replace(/^vyond\//, "").replace(/^homelab\//, "").toLowerCase();
    if (slug.length >= 4 && combined.includes(slug)) return r.label;
  }

  if (/\b(eks|k8s|kubernetes|helm|ingress|argocd|manifest)\b/.test(combined)) return "vyond/eks-manifest";
  if (/\b(qa|autotest|account-pool)\b/.test(combined)) return "vyond/qa-autotest-account-pool";
  if (/\b(review-hub|software-review)\b/.test(combined)) return "vyond/devops-software-review-hub";
  if (/\b(ai-helper)\b/.test(combined)) return "vyond/devops-ai-helper";
  if (/\b(turbo)\b/.test(combined)) return "vyond/turbo";
  if (/\b(next)\b/.test(combined)) return "vyond/next";
  if (key.toUpperCase().startsWith("DEVOPS-")) return "vyond/devops";
  return "";
}

export function findMatchingSessionsForJira(
  jiraKey?: string | null,
  sessions: OpenCodeLiveSession[] = [],
): OpenCodeLiveSession[] {
  const clean = (jiraKey ?? "").trim().toUpperCase();
  if (!clean) return [];
  return sessions.filter(
    (s) =>
      (s.title ?? "").toUpperCase().includes(clean) ||
      (s.directory ?? "").toUpperCase().includes(clean),
  );
}

function assistantText(message: SessionMessageAssistant) {
  return message.content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

async function pollAssistantReply(
  srv: OpenCodeServer,
  sessionId: string,
  timeoutMs = 60_000,
): Promise<string> {
  const pollStart = Date.now();
  let latestText = "";
  while (Date.now() - pollStart < timeoutMs) {
    await new Promise((r) => setTimeout(r, 700));
    const client = openCodeClient(srv);
    const [json, active] = await Promise.all([
      client.message.list({ sessionID: sessionId, limit: 12 }),
      client.session.active().catch(() => null),
    ]);
    const isStillRunning = Boolean(active?.[sessionId]);
    const assistantMsgs = json.data.filter((m) => m.type === "assistant");
    const errMsg = assistantMsgs.find((m) => m.error?.message?.trim())?.error?.message?.trim();
    for (const assistant of assistantMsgs) {
      const text = assistantText(assistant);
      if (text.trim()) {
        latestText = text.trim();
        break;
      }
    }
    if (errMsg && !isStillRunning && !latestText) throw new Error(errMsg);
    if (!isStillRunning && latestText) return latestText;
  }
  return latestText;
}

export async function fetchAssignedJiraIssues(opts?: {
  serverId?: string;
  jql?: string;
  liveSessions?: OpenCodeLiveSession[];
  availableRepos?: OpenCodeRepo[];
}): Promise<JiraPullResult> {
  const srv = resolveServer(opts?.serverId);
  const cfg = loadOpenCodeConfig();
  try {
    await openCodeClient(srv).session.list({ limit: 1 }, { signal: AbortSignal.timeout(2500) });
  } catch (error) {
    const reason = unwrapClientError(error);
    return {
      issues: loadCachedJiraIssues()?.issues ?? [],
      serverName: srv.name,
      fetchedAt: Date.now(),
      error:
        reason instanceof OpenCodeHttpError
          ? reason.message
          : `OpenCode server "${srv.name}" is unreachable. Start or connect OpenCode to query Jira MCP.`,
    };
  }

  const jql =
    opts?.jql?.trim() || "assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC";

  const promptText = `Fetch Jira issues matching this JQL using Atlassian MCP in a single \`execute\` call:
\`\`\`js
await search({ namespace: "atlassian", query: "searchJiraIssuesUsingJql" });
const res = await tools.atlassian.getAccessibleAtlassianResources({});
const resources = res?.data?.resources ?? res?.resources ?? [];
const cloudId = resources[0]?.cloudId;
return await tools.atlassian.searchJiraIssuesUsingJql({
  cloudId,
  jql: ${JSON.stringify(jql)},
  maxResults: 15,
});
\`\`\`
Return ONLY a raw JSON array (no markdown prose outside JSON) where each item has:
[
  {
    "key": "DEVOPS-123",
    "summary": "Issue title",
    "status": "In Progress",
    "priority": "Medium",
    "url": "https://<site>.atlassian.net/browse/DEVOPS-123",
    "description": "Short 1-2 sentence summary or linked OpenCode session ID if mentioned"
  }
]`;

  let sessionId = "";
  try {
    sessionId = await createAndPromptOpenCodeSession({
      title: "[MCP] Pull Assigned Jira Issues",
      directory: srv.defaultDir || DEFAULT_WORKSPACE_DIR,
      promptText,
      serverId: srv.id,
      modelKey: srv.defaultModel || cfg.defaultModel,
    });
    const reply = await pollAssistantReply(srv, sessionId, 60_000);
    void deleteOpenCodeSession(sessionId, srv.id);

    const match = reply.match(/\[[\s\S]*\]/);
    if (!match) {
      return {
        issues: loadCachedJiraIssues()?.issues ?? [],
        serverName: srv.name,
        fetchedAt: Date.now(),
        error: reply
          ? `Could not parse Jira response: ${reply.slice(0, 140)}`
          : "Timed out waiting for Atlassian MCP response from OpenCode.",
      };
    }

    const parsed = JSON.parse(match[0]) as Array<Partial<JiraAssignedIssue>>;
    const liveSessions = opts?.liveSessions ?? [];
    const repos = opts?.availableRepos ?? getServerRepos(srv.id, cfg);

    const issues: JiraAssignedIssue[] = (Array.isArray(parsed) ? parsed : [])
      .filter((item) => item && typeof item.key === "string" && item.key.trim())
      .map((item) => {
        const key = item.key!.trim().toUpperCase();
        const summary = (item.summary ?? "").trim() || key;
        const desc = (item.description ?? "").trim();
        const matched = findMatchingSessionsForJira(key, liveSessions).map((s) => s.id);
        const sesInDesc = Array.from(desc.matchAll(/\b(ses_[A-Za-z0-9]+)\b/g)).map((m) => m[1]);
        return {
          key,
          summary,
          status: (item.status ?? "To Do").trim(),
          priority: item.priority?.trim(),
          url: item.url?.trim(),
          description: desc || undefined,
          suggestedRepo: inferRepoFromJiraText(key, summary, desc, repos) || undefined,
          matchedSessionIds: Array.from(new Set([...matched, ...sesInDesc])),
        };
      });

    const result: JiraPullResult = { issues, serverName: srv.name, fetchedAt: Date.now() };
    saveCachedJiraIssues(result);
    return result;
  } catch (e) {
    if (sessionId) void deleteOpenCodeSession(sessionId, srv.id);
    return {
      issues: loadCachedJiraIssues()?.issues ?? [],
      serverName: srv.name,
      fetchedAt: Date.now(),
      error: e instanceof Error ? e.message : "Failed to query Jira MCP via OpenCode",
    };
  }
}

export async function syncSessionToJiraIssue(opts: {
  jiraKey: string;
  sessionID: string;
  sessionTitle?: string;
  serverId?: string;
  repo?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const cleanKey = opts.jiraKey.trim().toUpperCase();
  if (!cleanKey || !opts.sessionID) {
    return { ok: false, error: "Missing Jira key or OpenCode session ID" };
  }
  const srv = resolveServer(opts.serverId);
  const cfg = loadOpenCodeConfig();
  const webUrl =
    getOpenCodeWebUrl(opts.sessionID, srv) || `http://127.0.0.1:49374/session/${opts.sessionID}`;
  const label = `OpenCode Session [${srv.id}] ${opts.sessionID}${opts.sessionTitle ? ` — ${opts.sessionTitle}` : ""}`;

  const promptText = `Link OpenCode session "${opts.sessionID}" to Jira issue ${cleanKey} using the Atlassian MCP:
1. Call getAccessibleAtlassianResources to get cloudId.
2. Call tools.atlassian.addGraphContext({
  cloudId,
  relationshipType: "jira-work-item-links-jira-work-item-remote-link",
  objectIdentifier: "${cleanKey}",
  targetObjectIdentifier: "${webUrl}",
  title: ${JSON.stringify(label)}
}).
3. Reply with ONLY: {"ok": true}`;

  let helperSid = "";
  try {
    helperSid = await createAndPromptOpenCodeSession({
      title: `[MCP] Link ${opts.sessionID.slice(0, 10)} → ${cleanKey}`,
      directory: srv.defaultDir || DEFAULT_WORKSPACE_DIR,
      promptText,
      serverId: srv.id,
      modelKey: srv.defaultModel || cfg.defaultModel,
    });
    const reply = await pollAssistantReply(srv, helperSid, 45_000);
    void deleteOpenCodeSession(helperSid, srv.id);
    if (!reply) {
      return { ok: false, error: "Timed out waiting for Atlassian MCP response from OpenCode." };
    }
    return { ok: true };
  } catch (e) {
    if (helperSid) void deleteOpenCodeSession(helperSid, srv.id);
    return { ok: false, error: e instanceof Error ? e.message : "Failed to link session in Jira" };
  }
}

export async function transitionJiraIssueStatus(opts: {
  jiraKey: string;
  targetStatuses: string[];
  serverId?: string;
}): Promise<{ ok: boolean; status?: string; skipped?: boolean; error?: string }> {
  const cleanKey = opts.jiraKey.trim().toUpperCase();
  const targets = opts.targetStatuses.map((s) => s.trim()).filter(Boolean);
  if (!cleanKey || targets.length === 0) {
    return { ok: false, error: "Missing Jira key or target statuses" };
  }
  const srv = resolveServer(opts.serverId);
  const cfg = loadOpenCodeConfig();

  const promptText = `Transition Jira issue ${cleanKey} to one of these target statuses (in priority order): ${JSON.stringify(targets)}.
Use a single \`execute\` call:
1. Prefer \`jira\` MCP (\`await search({ namespace: "jira" })\`) if available; otherwise use \`atlassian\` MCP (\`getAccessibleAtlassianResources\`, \`getJiraIssue\`, \`getTransitionsForJiraIssue\`, \`transitionJiraIssue\`).
2. Check the current status of ${cleanKey}. If it already matches any target status (case-insensitive), do not transition and return \`{"ok": true, "status": "<currentStatus>", "skipped": true}\`.
3. Otherwise, list available transitions for ${cleanKey} and find the first target status in priority order that matches a transition name or destination status name (case-insensitive, exact match first, then substring match).
4. Execute that transition and return ONLY raw JSON: \`{"ok": true, "status": "<newStatus>"}\`. If no matching transition is available, return ONLY: \`{"ok": false, "error": "No matching transition"}\`.`;

  let helperSid = "";
  try {
    helperSid = await createAndPromptOpenCodeSession({
      title: `[MCP] Transition ${cleanKey} → ${targets[0]}`,
      directory: srv.defaultDir || DEFAULT_WORKSPACE_DIR,
      promptText,
      serverId: srv.id,
      modelKey: srv.defaultModel || cfg.defaultModel,
    });
    const reply = await pollAssistantReply(srv, helperSid, 45_000);
    void deleteOpenCodeSession(helperSid, srv.id);
    if (!reply) {
      return { ok: false, error: "Timed out waiting for Jira transition response from OpenCode." };
    }
    const match = reply.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        const parsed = JSON.parse(match[0]) as {
          ok?: boolean;
          status?: string;
          skipped?: boolean;
          error?: string;
        };
        return {
          ok: Boolean(parsed.ok),
          status: parsed.status,
          skipped: parsed.skipped,
          error: parsed.error,
        };
      } catch {
        /* fall through */
      }
    }
    return { ok: true };
  } catch (e) {
    if (helperSid) void deleteOpenCodeSession(helperSid, srv.id);
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Failed to transition Jira issue",
    };
  }
}
