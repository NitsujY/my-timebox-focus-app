import { InlineMarkdown } from "../../components/Markdown";
import { useApp } from "../../context/AppContext";
import { fmt, resolveTaskTriage, shortRepo } from "../../lib/todoist/helpers";
import type { Task } from "../../lib/todoist/types";

export function SidebarTaskCard({
  task: t,
  active,
  variant = "focus",
  isBuffer = false,
  isWaiting = false,
  onSelect,
  onComplete,
  onMoveToFocus,
  onPark,
  onDemote,
  onStart,
  onRunAgent,
}: {
  task: Task;
  active: boolean;
  variant?: "focus" | "backlog";
  isBuffer?: boolean;
  isWaiting?: boolean;
  onSelect: () => void;
  onComplete: () => void;
  onMoveToFocus?: () => void;
  onPark?: () => void;
  onDemote?: () => void;
  onStart?: (minutes: number) => void;
  onRunAgent: (serverId?: string) => void;
}) {
  const { todoist, oc, timers } = useApp();
  const { triage, liveSession, meta } = resolveTaskTriage(t, oc.ocSessions);
  const isAgentTask = Boolean(
    liveSession || meta.server || meta.repo || meta.prompt || meta.queued || meta.sessions.length > 0,
  );
  const assignedServerId =
    liveSession?.serverId || meta.server || (isAgentTask ? oc.ocConfig.defaultServerId : "");
  const isAssignedOnline = assignedServerId
    ? (oc.ocServerOnlineById[assignedServerId] ?? oc.ocConnected)
    : false;
  const repoShort = shortRepo(meta.repo || liveSession?.repoShort);
  const targetBadge = isAgentTask
    ? [
        oc.ocConfig.servers.length > 1 ||
        (meta.server && meta.server !== oc.ocConfig.defaultServerId)
          ? assignedServerId
          : null,
        repoShort,
      ]
        .filter(Boolean)
        .join("/")
    : null;

  const aSec = timers.agentSecBy[t.id] ?? 0;
  const hSec = timers.humanSecBy[t.id] ?? 0;
  const spent = (todoist.spentBy[t.id] ?? 0) + Math.floor(hSec / 60);
  const planned = t.duration?.amount ?? todoist.prefs.defaultMinutes;
  const isQueuedForAgent = !liveSession && Boolean(meta.queued);
  const priLabel = t.priority === 4 ? "P1" : t.priority === 3 ? "P2" : t.priority === 2 ? "P3" : null;

  const statusLabel = isWaiting
    ? `Waiting${meta.wait ? ` · ${meta.wait}` : ""}`
    : liveSession?.form
    ? "Question"
    : liveSession?.permission
      ? "Permission"
      : triage === "needs_you"
        ? "Ready for review"
        : triage === "working"
          ? `Running${variant === "focus" && aSec > 0 ? ` · ${fmt(aSec)}` : ""}`
          : isQueuedForAgent
            ? `Queued for ${assignedServerId}`
            : isBuffer
              ? "Buffer"
              : `${variant === "focus" ? "Focus · " : ""}${spent > 0 ? `${spent}m/` : ""}${planned}m`;

  const statusCls =
    isWaiting
      ? "text-amber-300/90"
      : triage === "needs_you"
      ? liveSession?.form || liveSession?.permission
        ? "font-medium text-orange-400"
        : "font-medium text-emerald-400"
      : triage === "working"
        ? "text-sky-300"
        : isQueuedForAgent
          ? "text-amber-400"
          : "text-zinc-500";

  return (
    <li
      data-task-id={t.id}
      data-lane={liveSession?.form || liveSession?.permission ? "answer" : triage}
    >
      <div
        onClick={onSelect}
        className={`group relative flex cursor-pointer flex-col gap-1 rounded-r border-l-2 px-3 py-2.5 ${
          active ? "border-zinc-100 bg-zinc-800/80" : "border-transparent hover:bg-zinc-900"
        }`}
      >
        <div className="relative text-[14px] font-medium leading-snug text-zinc-100">
          <button
            type="button"
            aria-label={`View ${t.content}`}
            aria-current={active ? "true" : undefined}
            className="absolute inset-0"
          />
          <span className="pointer-events-none relative line-clamp-2 break-words [&_a]:pointer-events-auto">
            <InlineMarkdown text={t.content} />
          </span>
        </div>

        <div className="flex items-center justify-between gap-1.5 font-mono text-[10.5px]">
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onComplete();
              }}
              title="Mark task Done"
              aria-label="Mark task Done"
              className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border border-zinc-700 text-[9px] text-transparent transition-colors hover:border-orange-500 hover:text-orange-400"
            >
              ✓
            </button>
            {variant === "backlog" && priLabel && (
              <span
                className={
                  t.priority === 4
                    ? "font-medium text-orange-400"
                    : t.priority === 3
                      ? "text-zinc-300"
                      : "text-zinc-400"
                }
              >
                {priLabel}
              </span>
            )}
            <span className={`tabular-nums ${statusCls}`}>{statusLabel}</span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {meta.jira && (
              <span className="rounded border border-blue-500/30 bg-blue-950/40 px-1 py-0.2 font-mono text-[9.5px] text-blue-300">
                {meta.jira}
              </span>
            )}
            {targetBadge && <span className="text-zinc-500">{targetBadge}</span>}

            {triage === "working" && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void oc.stopTaskSession(t);
                }}
                className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-red-500/40 hover:text-red-400"
              >
                Stop
              </button>
            )}

            {onPark && !isWaiting && triage === "needs_you" && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPark();
                }}
                title="Park in Waiting (pending on something else)"
                className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-amber-300/90 hover:border-amber-500/50 hover:text-amber-200"
              >
                ⏸ Park
              </button>
            )}

            {onMoveToFocus && (isWaiting || variant === "backlog" || (triage === "queued" && !isQueuedForAgent && isBuffer)) && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onMoveToFocus();
                }}
                className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
              >
                → Focus
              </button>
            )}

            {triage === "queued" && isQueuedForAgent && (
              <>
                {onDemote && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDemote();
                    }}
                    className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                  >
                    ↓ Backlog
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void oc.stopTaskSession(t);
                  }}
                  className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-red-500/40 hover:text-red-400"
                >
                  Stop
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRunAgent(isAssignedOnline ? assignedServerId : oc.ocConfig.defaultServerId || "local");
                  }}
                  className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] font-medium text-orange-400 hover:border-orange-500/60 hover:text-orange-300"
                >
                  Run
                </button>
              </>
            )}

            {triage === "queued" && !isQueuedForAgent && onDemote && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDemote();
                }}
                title="Move to Backlog"
                aria-label="Move to Backlog"
                className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
              >
                ↓
              </button>
            )}

            {triage === "queued" && !isQueuedForAgent && !isAgentTask && onStart && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onStart(planned);
                }}
                className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200 hover:border-orange-500/60 hover:text-orange-300"
              >
                ⏱ Start
              </button>
            )}

            {triage === "queued" && !isQueuedForAgent && isAgentTask && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRunAgent(assignedServerId);
                }}
                className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] font-medium text-orange-400 hover:border-orange-500/60 hover:text-orange-300"
              >
                Run
              </button>
            )}
          </div>
        </div>

        {variant === "focus" && liveSession?.form && (
          <p className="truncate text-[11.5px] text-orange-300/90">
            {liveSession.form.fields?.[0]?.title || liveSession.form.title}
          </p>
        )}
        {variant === "focus" && liveSession?.permission && (
          <p className="truncate font-mono text-[10.5px] text-orange-300/90">
            Allow {liveSession.permission.action}: {liveSession.permission.resources.join(" ")}
          </p>
        )}
      </div>
    </li>
  );
}
