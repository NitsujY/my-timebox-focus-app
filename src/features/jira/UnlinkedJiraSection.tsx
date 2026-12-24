import type { UnlinkedJiraItem } from "../../hooks/useJiraSync";
import type { JiraAssignedIssue } from "../../lib/opencode";
import { shortRepo } from "../../lib/todoist/helpers";

export function UnlinkedJiraSection({
  items,
  loading,
  error,
  onRefresh,
  onTrack,
  onIgnore,
}: {
  items: UnlinkedJiraItem[];
  loading: boolean;
  error?: string;
  onRefresh: () => void;
  onTrack: (issue: JiraAssignedIssue, matchedSessionIds: string[]) => void;
  onIgnore: (jiraKey: string) => void;
}) {
  return (
    <section className="border-t border-zinc-900 pt-2">
      <div className="mb-1 flex items-center justify-between px-1">
        <p className="text-[11px] text-zinc-500">
          Unlinked Jira{items.length > 0 ? ` (${items.length})` : ""}
        </p>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          title="Refresh assigned Jira tickets via OpenCode Atlassian MCP"
          className="font-mono text-[10px] text-zinc-500 hover:text-zinc-300 disabled:opacity-50"
        >
          {loading ? "Syncing…" : "⟲"}
        </button>
      </div>
      {error && (
        <p className="mb-1 truncate px-1 text-[10.5px] text-amber-400/90" title={error}>
          {error}
        </p>
      )}
      {items.length > 0 && (
        <ul className="space-y-0.5">
          {items.slice(0, 6).map(({ issue, matchedSessionIds }) => (
            <li
              key={issue.key}
              className="flex min-h-7 items-center justify-between gap-2 rounded px-1.5 text-[12px] text-zinc-400 hover:bg-zinc-900"
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400 ${loading ? "animate-pulse" : ""}`}
                />
                {issue.url ? (
                  <a
                    href={issue.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 font-mono text-[10.5px] text-blue-300 hover:underline"
                    title={`Open ${issue.key} in Jira (${issue.status})`}
                  >
                    {issue.key}
                  </a>
                ) : (
                  <span className="shrink-0 font-mono text-[10.5px] text-blue-300" title={issue.status}>
                    {issue.key}
                  </span>
                )}
                {matchedSessionIds.length > 0 && (
                  <span
                    className="shrink-0 text-[10px] text-orange-400"
                    title={`Matches unlinked OpenCode session ${matchedSessionIds[0].slice(0, 10)}`}
                  >
                    🔗
                  </span>
                )}
                <span className="truncate text-zinc-300" title={issue.summary}>
                  {issue.summary}
                </span>
                {issue.suggestedRepo && (
                  <span className="shrink-0 font-mono text-[10px] text-zinc-600">
                    {shortRepo(issue.suggestedRepo)}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onTrack(issue, matchedSessionIds)}
                  className="text-[11px] text-zinc-400 hover:text-orange-500"
                >
                  ＋ Track
                </button>
                <button
                  type="button"
                  onClick={() => onIgnore(issue.key)}
                  className="px-1 text-[11px] text-zinc-600 hover:text-zinc-400"
                  title="Hide this Jira ticket"
                >
                  ×
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
