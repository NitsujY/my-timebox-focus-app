import { useEffect, useMemo, useState } from "react";
import { useApp } from "../../context/AppContext";
import { useBacklogTriage } from "../../hooks/useBacklogTriage";
import { useResizableSidebar } from "../../hooks/useResizableSidebar";
import { btn } from "../../lib/styles";
import { resolveTaskTriage } from "../../lib/todoist/helpers";
import { PAGE, type Task } from "../../lib/todoist/types";
import { AgentQueues } from "../focus/AgentQueues";
import { TriageStage } from "../focus/TriageStage";
import { UnlinkedJiraSection } from "../jira/UnlinkedJiraSection";
import { TaskWorkspace } from "../task-workspace/TaskWorkspace";
import { SidebarTaskCard } from "../tasks/SidebarTaskCard";
import { TaskComposer } from "../tasks/TaskComposer";

export function BacklogView() {
  const {
    todoist,
    oc,
    jira,
    addTask,
    completeWithLog,
    focusTasks,
    backlogTasks,
    setActiveTimer,
    setView,
    showToast,
  } = useApp();

  const focusId = todoist.roles.focus;
  const sidebar = useResizableSidebar();
  const triage = useBacklogTriage({
    backlogTasks,
    focusTasks,
    sessions: todoist.sessions,
    defaultServerId: oc.ocConfig.defaultServerId,
    defaultMinutes: todoist.prefs.defaultMinutes,
  });

  const [composing, setComposing] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(todoist.expandedId);
  const [mobileShowStage, setMobileShowStage] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== "n" ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        (event.target instanceof Element &&
          event.target.closest("input, textarea, select, dialog, [contenteditable=true]"))
      ) {
        return;
      }
      event.preventDefault();
      setComposing(true);
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, []);

  useEffect(() => {
    if (todoist.expandedId && backlogTasks.some((t) => t.id === todoist.expandedId)) {
      setSelectedId(todoist.expandedId);
    }
  }, [todoist.expandedId, backlogTasks]);

  const selectedTask = backlogTasks.find((t) => t.id === selectedId) ?? backlogTasks[0] ?? null;
  useEffect(() => {
    if (selectedTask && selectedTask.id !== selectedId) setSelectedId(selectedTask.id);
  }, [selectedTask?.id, selectedId]);

  const selectTask = (id: string, openMobile = false) => {
    triage.setTriageOpen(false);
    setSelectedId(id);
    if (todoist.expandedId !== id) todoist.toggleRow(id);
    if (openMobile) setMobileShowStage(true);
  };

  const moveToFocus = (t: Task) => {
    if (!focusId) return;
    void todoist.moveTo(t, focusId);
    todoist.setExpandedId(t.id);
    setView("focus");
    showToast(`Moved "${t.content}" to Focus`);
  };

  const startFromBacklog = (t: Task, minutes: number) => {
    if (focusId && t.section_id !== focusId) void todoist.moveTo(t, focusId);
    todoist.setExpandedId(t.id);
    setView("focus");
    setActiveTimer({ task: t, minutes });
  };

  const backlogNeedsYou = useMemo(
    () =>
      backlogTasks.filter((t) => {
        const r = resolveTaskTriage(t, oc.ocSessions);
        return r.triage === "needs_you" && Boolean(r.liveSession?.form || r.liveSession?.permission);
      }),
    [backlogTasks, oc.ocSessions],
  );
  const backlogParked = useMemo(
    () =>
      backlogTasks.filter((t) => {
        const r = resolveTaskTriage(t, oc.ocSessions);
        return r.triage === "needs_you" && !r.liveSession?.form && !r.liveSession?.permission;
      }),
    [backlogTasks, oc.ocSessions],
  );
  const backlogWorking = useMemo(
    () => backlogTasks.filter((t) => resolveTaskTriage(t, oc.ocSessions).triage === "working"),
    [backlogTasks, oc.ocSessions],
  );
  const backlogQueued = useMemo(
    () => backlogTasks.filter((t) => resolveTaskTriage(t, oc.ocSessions).triage === "queued"),
    [backlogTasks, oc.ocSessions],
  );
  const visibleTasks = showAll ? backlogQueued : backlogQueued.slice(0, PAGE);

  const renderCard = (t: Task) => (
    <SidebarTaskCard
      key={t.id}
      task={t}
      active={!triage.triageOpen && selectedTask?.id === t.id}
      variant="backlog"
      onSelect={() => selectTask(t.id, true)}
      onComplete={() => completeWithLog(t)}
      onMoveToFocus={focusId ? () => moveToFocus(t) : undefined}
      onStart={(mins) => startFromBacklog(t, mins)}
      onRunAgent={(srvId) => void oc.dispatchTask(t, undefined, srvId)}
    />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col md:h-full">
      <div
        className={`flex min-h-0 flex-1 flex-col items-stretch md:flex-row ${
          sidebar.isResizing ? "cursor-col-resize select-none" : ""
        }`}
      >
        <aside
          aria-label="Backlog task queue"
          style={{ "--sidebar-w": `${sidebar.sidebarWidth}px` } as React.CSSProperties}
          className={`sidebar-scroll min-h-0 w-full shrink-0 space-y-3 md:h-full md:w-[var(--sidebar-w)] md:overflow-x-hidden md:overflow-y-auto md:pr-1 ${
            sidebar.sidebarCollapsed
              ? "hidden"
              : mobileShowStage && (selectedTask || triage.triageOpen)
                ? "hidden md:block"
                : "block"
          }`}
        >
          <AgentQueues
            waiting={backlogNeedsYou}
            running={backlogWorking}
            review={backlogParked}
            renderTask={renderCard}
          />

          <section className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-zinc-500" />
                <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                  Backlog
                </h2>
                <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                  {backlogTasks.length}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {backlogTasks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      triage.setTriageOpen(true);
                      setMobileShowStage(true);
                      if (!triage.triageData && !triage.triageLoading) void triage.runTriage();
                    }}
                    className="inline-flex items-center gap-1 rounded border border-orange-500/40 bg-zinc-900/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-orange-400 hover:border-orange-500"
                  >
                    ⚡ Triage
                  </button>
                )}
                <button
                  type="button"
                  onClick={sidebar.toggleSidebar}
                  className="hidden items-center justify-center rounded border border-zinc-800 bg-zinc-900/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 hover:text-zinc-200 md:inline-flex"
                  title="Collapse sidebar"
                >
                  «
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setComposing(true)}
              className="w-full rounded border border-zinc-800 px-3 py-2 text-left text-sm hover:border-zinc-700 hover:bg-zinc-900/60"
            >
              + Add to Backlog
            </button>
            {composing && (
              <TaskComposer
                draftKey="tb_draft_backlog"
                onCancel={() => setComposing(false)}
                onAdd={(raw, extra) =>
                  extra?.mode === "agent" || extra?.targetRole === "focus"
                    ? addTask(raw, focusId, { ...extra, targetRole: "focus" })
                    : addTask(raw, todoist.roles.backlog, { ...extra, targetRole: "backlog" })
                }
              />
            )}

            {backlogTasks.length === 0 ? (
              <p className="rounded-lg border border-zinc-900 bg-zinc-950/50 px-3 py-3 text-[12px] text-zinc-500">
                Your parking lot for ideas. Dump anything here — it waits without interrupting you.
              </p>
            ) : (
              <>
                <ul className="space-y-1">{visibleTasks.map(renderCard)}</ul>
                {!showAll && backlogQueued.length > PAGE && (
                  <button
                    type="button"
                    className={`${btn} mt-1 w-full`}
                    onClick={() => setShowAll(true)}
                  >
                    Show all {backlogQueued.length}…
                  </button>
                )}
              </>
            )}
          </section>

          <UnlinkedJiraSection
            items={jira.unlinkedJiraIssues}
            loading={jira.jiraLoading}
            error={jira.jiraError}
            onRefresh={() => void jira.runJiraPull()}
            onTrack={(issue, ids) => void jira.trackJiraIssue(issue, ids, "backlog")}
            onIgnore={jira.ignoreJiraIssue}
          />
        </aside>

        {!sidebar.sidebarCollapsed && (
          <div
            role="separator"
            aria-orientation="vertical"
            onPointerDown={sidebar.startResize}
            onDoubleClick={sidebar.resetSidebarWidth}
            className="group hidden w-3 shrink-0 cursor-col-resize select-none items-stretch justify-center self-stretch py-1 md:flex md:h-full"
          >
            <div
              className={`w-px transition-colors ${
                sidebar.isResizing
                  ? "w-0.5 bg-orange-500"
                  : "bg-zinc-800/80 group-hover:w-0.5 group-hover:bg-orange-500/80"
              }`}
            />
          </div>
        )}

        <div
          className={`flex min-h-0 min-w-0 flex-1 flex-col md:h-full ${
            mobileShowStage && (selectedTask || triage.triageOpen) ? "block" : "hidden md:flex"
          }`}
        >
          {mobileShowStage && (selectedTask || triage.triageOpen) && (
            <button
              type="button"
              onClick={() => {
                setMobileShowStage(false);
                triage.setTriageOpen(false);
              }}
              className="mb-2 inline-flex items-center gap-1.5 text-[12px] font-medium text-orange-400 md:hidden"
            >
              ← Back to Backlog ({backlogTasks.length})
            </button>
          )}

          {triage.triageOpen && backlogTasks.length > 0 ? (
            <TriageStage
              suggestions={triage.triageData?.suggestions ?? []}
              loading={triage.triageLoading}
              source={triage.triageData?.source}
              serverName={triage.triageData?.serverName}
              modelLabel={triage.triageData?.modelLabel}
              backlogTasks={backlogTasks}
              defaultServerId={oc.ocConfig.defaultServerId}
              onPickFocus={moveToFocus}
              onPickStart={startFromBacklog}
              onPickAgent={(t, srvId) => void oc.dispatchTask(t, undefined, srvId)}
              onRefresh={() => void triage.runTriage()}
              onClose={() => triage.setTriageOpen(false)}
            />
          ) : selectedTask ? (
            <div className="flex min-h-0 flex-1 flex-col md:h-full">
              <TaskWorkspace
                key={selectedTask.id}
                task={selectedTask}
                sidebarCollapsed={sidebar.sidebarCollapsed}
                onToggleSidebar={sidebar.toggleSidebar}
                onHandToAgent={(p, srvId, mdl, rp, nt, files) =>
                  void oc.dispatchTask(selectedTask, p, srvId, mdl, rp, nt, false, files)
                }
                onStartCountdown={() =>
                  startFromBacklog(
                    selectedTask,
                    selectedTask.duration?.amount ?? todoist.prefs.defaultMinutes,
                  )
                }
                onMove={focusId ? moveToFocus : undefined}
                onComplete={() => completeWithLog(selectedTask)}
                onDelete={(t) => void todoist.deleteTask(t)}
              />
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-zinc-800/80 bg-zinc-900/30 p-8 text-center">
              {sidebar.sidebarCollapsed && (
                <button
                  type="button"
                  onClick={sidebar.toggleSidebar}
                  className="mb-3 rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1 font-mono text-[11px] text-zinc-300"
                >
                  » Show Sidebar
                </button>
              )}
              <p className="text-[15px] font-medium text-zinc-200">Backlog is empty</p>
              <p className="mt-1 text-[13px] text-zinc-500">
                Add ideas or upcoming tasks in the left sidebar — trigger any task to move it
                directly into Focus.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
