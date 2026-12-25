import { useState, type ReactNode, type RefObject } from "react";
import { useApp } from "../../context/AppContext";
import { save } from "../../lib/storage";
import { todayStr } from "../../lib/todoist/api";
import type { Task } from "../../lib/todoist/types";
import { UnlinkedJiraSection } from "../jira/UnlinkedJiraSection";
import { AgentQueues } from "./AgentQueues";

export function FocusSidebar({
  queueListRef,
  sidebarWidth,
  sidebarCollapsed,
  mobileHidden,
  showPlan,
  onDismissPlan,
  laneNeedsYou,
  laneWorking,
  laneParked,
  laneQueuedFocus,
  laneQueuedBuffer,
  bufferId,
  renderCard,
  renderWaitingCard,
  onOpenCompose,
  onOpenTriage,
  onToggleSidebar,
}: {
  queueListRef: RefObject<HTMLElement | null>;
  sidebarWidth: number;
  sidebarCollapsed: boolean;
  mobileHidden: boolean;
  showPlan: boolean;
  onDismissPlan: () => void;
  laneNeedsYou: Task[];
  laneWorking: Task[];
  laneParked: Task[];
  laneQueuedFocus: Task[];
  laneQueuedBuffer: Task[];
  bufferId?: string;
  renderCard: (t: Task, isBuffer?: boolean) => ReactNode;
  renderWaitingCard?: (t: Task) => ReactNode;
  onOpenCompose: (target: "focus" | "buffer") => void;
  onOpenTriage: () => void;
  onToggleSidebar: () => void;
}) {
  const { todoist, oc, jira, focusTasks, waitingTasks, backlogTasks, trackOcSession, unlinkedOcSessions } =
    useApp();
  const [waitingOpen, setWaitingOpen] = useState(false);
  const cap = todoist.prefs.focusCap;
  const isAuthRequired =
    !oc.ocConnected && Object.values(oc.ocVerifyById).some((v) => v?.error?.includes("401"));

  return (
    <aside
      ref={queueListRef}
      aria-label="Focus task queues"
      style={{ "--sidebar-w": `${sidebarWidth}px` } as React.CSSProperties}
      className={`sidebar-scroll min-h-0 w-full shrink-0 space-y-3 md:h-full md:w-[var(--sidebar-w)] md:overflow-x-hidden md:overflow-y-auto md:pr-1 ${
        sidebarCollapsed ? "hidden" : mobileHidden ? "hidden md:block" : "block"
      }`}
    >
      {oc.queuedForAgentTasks.length > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-zinc-800 bg-zinc-900/90 px-2.5 py-1.5 text-[11.5px]">
          <div className="flex min-w-0 items-center gap-1.5 text-zinc-300">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400 animate-pulse" />
            <span className="truncate">
              {oc.ocConnected
                ? `${oc.queuedForAgentTasks.length} queued`
                : isAuthRequired
                  ? `${oc.queuedForAgentTasks.length} queued (auth req)`
                  : `${oc.queuedForAgentTasks.length} queued offline`}
            </span>
          </div>
          {oc.ocConnected && !oc.ocConfig.autoRunQueued ? (
            <button
              type="button"
              onClick={() => void oc.runQueuedTasks()}
              className="shrink-0 rounded bg-orange-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-orange-500"
            >
              ▶ Run
            </button>
          ) : !oc.ocConnected ? (
            <button
              type="button"
              onClick={oc.openOcSettingsOrAuth}
              className="shrink-0 rounded border border-orange-500/40 bg-orange-950/30 px-2 py-0.5 text-[11px] font-medium text-orange-400"
            >
              ⚙
            </button>
          ) : null}
        </div>
      )}

      {showPlan && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11.5px]">
          <span className="truncate text-zinc-400">Pull up to {cap} tasks</span>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              className="rounded bg-orange-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-orange-500"
              onClick={onOpenTriage}
            >
              ⚡ Triage
            </button>
            <button
              type="button"
              className="px-1 text-zinc-500 hover:text-zinc-300"
              onClick={() => {
                save("tb_plan_dismissed", todayStr());
                onDismissPlan();
              }}
            >
              ×
            </button>
          </div>
        </div>
      )}

      <AgentQueues
        waiting={laneNeedsYou}
        running={laneWorking}
        review={laneParked}
        renderTask={(t) => renderCard(t, t.section_id === bufferId)}
      />

      <section className="queue-lane">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-1.5">
            <span aria-hidden="true" className="w-4 text-center text-zinc-400">
              ○
            </span>
            <h2 className="text-sm font-semibold text-zinc-300">Focus queue</h2>
            <span
              className={`rounded px-1.5 py-0.2 font-mono text-[10px] tabular-nums ${
                focusTasks.length > cap
                  ? "border border-amber-500/40 bg-amber-950/40 text-amber-300"
                  : "text-zinc-500"
              }`}
            >
              {focusTasks.length}/{cap}
              {focusTasks.length > cap ? " over" : ""}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Add to Focus"
              title="Add to Focus (N)"
              onClick={() => onOpenCompose("focus")}
              className="size-9 rounded text-lg text-zinc-200 hover:bg-zinc-800"
            >
              +
            </button>
            {backlogTasks.length > 0 && (
              <button
                type="button"
                onClick={onOpenTriage}
                className="inline-flex items-center gap-1 rounded border border-orange-500/40 bg-zinc-900/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-orange-400 hover:border-orange-500"
              >
                ⚡ Triage
              </button>
            )}
            <button
              type="button"
              onClick={onToggleSidebar}
              className="hidden items-center justify-center rounded border border-zinc-800 bg-zinc-900/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200 md:inline-flex"
              title="Collapse sidebar"
            >
              «
            </button>
          </div>
        </div>

        {laneQueuedFocus.length === 0 && laneQueuedBuffer.length === 0 ? (
          <div className="space-y-1.5 rounded-lg border border-zinc-900 bg-zinc-950/50 p-2.5">
            <div className="flex items-center justify-between text-[11.5px] text-zinc-400">
              <span>
                No queued tasks ({focusTasks.length}/{cap})
              </span>
              <span className="font-mono text-[10.5px] text-zinc-500">
                {backlogTasks.length} in backlog
              </span>
            </div>
            {backlogTasks.length > 0 && (
              <button
                type="button"
                onClick={onOpenTriage}
                className="flex w-full items-center justify-center rounded border border-orange-500/40 bg-orange-950/30 px-2.5 py-1.5 text-[12px] font-medium text-orange-400 hover:border-orange-500"
              >
                ⚡ Triage Backlog ({backlogTasks.length})
              </button>
            )}
          </div>
        ) : (
          <ul className="space-y-1">
            {laneQueuedFocus.map((t) => renderCard(t, false))}
            {laneQueuedBuffer.map((t) => renderCard(t, true))}
          </ul>
        )}

        {bufferId && (
          <button
            type="button"
            onClick={() => onOpenCompose("buffer")}
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/30 px-3 py-2 text-left text-[13px] text-zinc-400 transition-all hover:border-zinc-700 hover:bg-zinc-900/80 hover:text-zinc-100"
          >
            <span className="flex items-center gap-2 font-medium">
              <span className="text-orange-500">+</span>
              <span>Add to Buffer</span>
            </span>
            <kbd className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] uppercase text-zinc-500">
              b
            </kbd>
          </button>
        )}
      </section>

      {waitingTasks.length > 0 && renderWaitingCard && (
        <section className="queue-lane border-t border-zinc-900 pt-2">
          <button
            type="button"
            onClick={() => setWaitingOpen((o) => !o)}
            className="flex w-full items-center justify-between px-1 py-0.5 text-left text-xs font-medium text-amber-300/90 hover:text-amber-200"
          >
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="w-4 text-center">
                {waitingOpen ? "▾" : "▸"}
              </span>
              <span>Waiting / Parked</span>
            </span>
            <span className="font-mono text-[10.5px] tabular-nums text-zinc-500">
              {waitingTasks.length}
            </span>
          </button>
          {waitingOpen && <ul className="mt-1 space-y-1">{waitingTasks.map(renderWaitingCard)}</ul>}
        </section>
      )}

      {unlinkedOcSessions.length > 0 && (
        <section className="border-t border-zinc-900 pt-2">
          <p className="mb-1 px-1 text-[11px] text-zinc-500">Unlinked sessions (24h)</p>
          <ul className="space-y-0.5">
            {unlinkedOcSessions.slice(0, 6).map((s) => (
              <li
                key={s.id}
                className="flex min-h-7 items-center justify-between gap-2 rounded px-1.5 text-[12px] text-zinc-400 hover:bg-zinc-900"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      s.status === "running" ? "bg-zinc-300 animate-pulse" : "bg-orange-500"
                    }`}
                  />
                  {oc.ocConfig.servers.length > 1 && (
                    <span className="shrink-0 rounded border border-zinc-800 bg-zinc-900 px-1 py-0.2 font-mono text-[10px] text-zinc-400">
                      {s.serverId}
                    </span>
                  )}
                  <span className="truncate text-zinc-300">{s.title}</span>
                  {s.repoShort && (
                    <span className="shrink-0 font-mono text-[10px] text-zinc-600">
                      {s.repoShort}
                    </span>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void trackOcSession(s)}
                    className="text-[11px] text-zinc-400 hover:text-orange-500"
                  >
                    ＋ Track
                  </button>
                  <button
                    type="button"
                    onClick={() => oc.ignoreOcSession(s.id)}
                    className="px-1 text-[11px] text-zinc-600 hover:text-zinc-400"
                  >
                    ×
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <UnlinkedJiraSection
        items={jira.unlinkedJiraIssues}
        loading={jira.jiraLoading}
        error={jira.jiraError}
        onRefresh={() => void jira.runJiraPull()}
        onTrack={(issue, ids) => void jira.trackJiraIssue(issue, ids, "focus")}
        onIgnore={jira.ignoreJiraIssue}
      />
    </aside>
  );
}
