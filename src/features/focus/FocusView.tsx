import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../../context/AppContext";
import { useBacklogTriage } from "../../hooks/useBacklogTriage";
import { useResizableSidebar } from "../../hooks/useResizableSidebar";
import { load } from "../../lib/storage";
import { todayStr } from "../../lib/todoist/api";
import { resolveTaskTriage } from "../../lib/todoist/helpers";
import type { Task } from "../../lib/todoist/types";
import { TaskWorkspace } from "../task-workspace/TaskWorkspace";
import { SidebarTaskCard } from "../tasks/SidebarTaskCard";
import { TaskComposer } from "../tasks/TaskComposer";
import { FocusSidebar } from "./FocusSidebar";
import { TriageStage } from "./TriageStage";
import { useLaneFlipAnimation } from "./useLaneFlipAnimation";

export function FocusView() {
  const {
    todoist,
    oc,
    addTask,
    completeWithLog,
    parkTask,
    unparkTask,
    focusTasks,
    bufferTasks,
    waitingTasks,
    backlogTasks,
    setActiveTimer,
    setView,
  } = useApp();

  const focusId = todoist.roles.focus;
  const bufferId = todoist.prefs.bufferOn ? todoist.roles.buffer : undefined;

  const [dismissed, setDismissed] = useState(() => load("tb_plan_dismissed", ""));
  const showPlan =
    todoist.prefs.planBanner &&
    focusTasks.length === 0 &&
    backlogTasks.length > 0 &&
    dismissed !== todayStr();

  const sidebar = useResizableSidebar();
  const triage = useBacklogTriage({
    backlogTasks,
    focusTasks,
    sessions: todoist.sessions,
    defaultServerId: oc.ocConfig.defaultServerId,
    defaultMinutes: todoist.prefs.defaultMinutes,
    initialOpen: focusTasks.length === 0 && backlogTasks.length > 0,
  });

  const [selectedId, setSelectedId] = useState<string | null>(todoist.expandedId);
  const [mobileShowStage, setMobileShowStage] = useState(false);
  const [composeTarget, setComposeTarget] = useState<"focus" | "buffer" | null>(null);

  useEffect(() => {
    if (todoist.expandedId) {
      setSelectedId(todoist.expandedId);
      triage.setTriageOpen(false);
      setMobileShowStage(true);
    }
  }, [todoist.expandedId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        (e.target instanceof Element &&
          e.target.closest("input, textarea, select, dialog, [contenteditable=true]"))
      ) {
        return;
      }
      const k = e.key.toLowerCase();
      if (k === "n") {
        e.preventDefault();
        setComposeTarget("focus");
      } else if (k === "b" && bufferId) {
        e.preventDefault();
        setComposeTarget("buffer");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bufferId]);

  const handlePickFocus = (t: Task) => {
    if (focusId) void todoist.moveTo(t, focusId);
    triage.removeSuggestion(t.id);
  };
  const handlePickStart = (t: Task, minutes: number) => {
    if (focusId) void todoist.moveTo(t, focusId);
    todoist.setExpandedId(t.id);
    setActiveTimer({ task: t, minutes });
    triage.removeSuggestion(t.id);
  };
  const handlePickAgent = (t: Task, serverId?: string) => {
    triage.setTriageOpen(false);
    setSelectedId(t.id);
    setMobileShowStage(true);
    void oc.dispatchTask(t, undefined, serverId);
    triage.removeSuggestion(t.id);
  };

  useEffect(() => {
    if (!triage.triageOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea") return;
      if (e.key === "Escape") {
        e.preventDefault();
        triage.setTriageOpen(false);
        return;
      }
      if (e.key === "1" || e.key === "2" || e.key === "3") {
        const s = triage.triageData?.suggestions?.[Number(e.key) - 1];
        const targetTask = s && backlogTasks.find((item) => item.id === s.taskId);
        if (s && targetTask) {
          e.preventDefault();
          if (s.strategy === "agent") handlePickAgent(targetTask, s.targetServerId);
          else handlePickFocus(targetTask);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [triage.triageOpen, triage.triageData, backlogTasks]);

  const combinedTasks = useMemo(() => {
    const seen = new Set<string>();
    return [...focusTasks, ...bufferTasks].filter((t) => !seen.has(t.id) && Boolean(seen.add(t.id)));
  }, [focusTasks, bufferTasks]);

  const laneNeedsYou = useMemo(
    () =>
      combinedTasks.filter((t) => {
        const r = resolveTaskTriage(t, oc.ocSessions);
        return r.triage === "needs_you" && Boolean(r.liveSession?.form || r.liveSession?.permission);
      }),
    [combinedTasks, oc.ocSessions],
  );
  const laneParked = useMemo(
    () =>
      combinedTasks.filter((t) => {
        const r = resolveTaskTriage(t, oc.ocSessions);
        return r.triage === "needs_you" && !r.liveSession?.form && !r.liveSession?.permission;
      }),
    [combinedTasks, oc.ocSessions],
  );
  const laneWorking = useMemo(
    () => combinedTasks.filter((t) => resolveTaskTriage(t, oc.ocSessions).triage === "working"),
    [combinedTasks, oc.ocSessions],
  );
  const laneQueuedFocus = useMemo(
    () => focusTasks.filter((t) => resolveTaskTriage(t, oc.ocSessions).triage === "queued"),
    [focusTasks, oc.ocSessions],
  );
  const laneQueuedBuffer = useMemo(
    () => bufferTasks.filter((t) => resolveTaskTriage(t, oc.ocSessions).triage === "queued"),
    [bufferTasks, oc.ocSessions],
  );

  const orderedBoardTasks = useMemo(
    () => [...laneNeedsYou, ...laneWorking, ...laneParked, ...laneQueuedFocus, ...laneQueuedBuffer],
    [laneNeedsYou, laneWorking, laneParked, laneQueuedFocus, laneQueuedBuffer],
  );
  const selectedTask =
    orderedBoardTasks.find((t) => t.id === selectedId) ??
    waitingTasks.find((t) => t.id === selectedId) ??
    orderedBoardTasks[0] ??
    null;
  const selectedIsWaiting = Boolean(
    selectedTask && waitingTasks.some((t) => t.id === selectedTask.id),
  );

  useEffect(() => {
    if (selectedTask && !selectedId) setSelectedId(selectedTask.id);
  }, [selectedTask?.id, selectedId]);

  const selectTask = (id: string, openMobile = false) => {
    triage.setTriageOpen(false);
    setSelectedId(id);
    if (todoist.expandedId !== id) todoist.toggleRow(id);
    if (openMobile) setMobileShowStage(true);
  };

  const advanceAfterAction = (actedId: string) => {
    const nextWaiting = laneNeedsYou.find((t) => t.id !== actedId);
    if (nextWaiting) {
      setSelectedId(nextWaiting.id);
      if (todoist.expandedId !== nextWaiting.id) todoist.toggleRow(nextWaiting.id);
    } else {
      setSelectedId(null);
    }
  };

  const queueListRef = useRef<HTMLElement>(null);
  useLaneFlipAnimation(queueListRef, [laneNeedsYou, laneWorking, laneParked, laneQueuedFocus, laneQueuedBuffer]);

  const openTriage = () => {
    triage.setTriageOpen(true);
    setMobileShowStage(true);
    if (!triage.triageData && !triage.triageLoading) void triage.runTriage();
  };

  const renderCard = (t: Task, isBuffer = false) => (
    <SidebarTaskCard
      key={t.id}
      task={t}
      active={selectedTask?.id === t.id}
      variant="focus"
      isBuffer={isBuffer}
      onSelect={() => selectTask(t.id, true)}
      onComplete={() => {
        advanceAfterAction(t.id);
        completeWithLog(t);
      }}
      onMoveToFocus={isBuffer && focusId ? () => void todoist.moveTo(t, focusId) : undefined}
      onPark={() => {
        advanceAfterAction(t.id);
        void parkTask(t);
      }}
      onDemote={todoist.roles.backlog ? () => void oc.demoteToBacklog(t) : undefined}
      onStart={(mins) => {
        todoist.setExpandedId(t.id);
        setActiveTimer({ task: t, minutes: mins });
      }}
      onRunAgent={(srvId) => {
        selectTask(t.id, true);
        void oc.dispatchTask(t, undefined, srvId);
      }}
    />
  );

  const renderWaitingCard = (t: Task) => (
    <SidebarTaskCard
      key={t.id}
      task={t}
      active={selectedTask?.id === t.id}
      variant="focus"
      isWaiting
      onSelect={() => selectTask(t.id, true)}
      onComplete={() => {
        advanceAfterAction(t.id);
        completeWithLog(t);
      }}
      onMoveToFocus={() => void unparkTask(t)}
      onDemote={todoist.roles.backlog ? () => void oc.demoteToBacklog(t) : undefined}
      onRunAgent={(srvId) => {
        selectTask(t.id, true);
        void oc.dispatchTask(t, undefined, srvId);
      }}
    />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col md:h-full">
      <div
        className={`flex min-h-0 flex-1 flex-col items-stretch md:flex-row ${
          sidebar.isResizing ? "cursor-col-resize select-none" : ""
        }`}
      >
        <FocusSidebar
          queueListRef={queueListRef}
          sidebarWidth={sidebar.sidebarWidth}
          sidebarCollapsed={sidebar.sidebarCollapsed}
          mobileHidden={Boolean(mobileShowStage && selectedTask)}
          showPlan={showPlan}
          onDismissPlan={() => setDismissed(todayStr())}
          laneNeedsYou={laneNeedsYou}
          laneWorking={laneWorking}
          laneParked={laneParked}
          laneQueuedFocus={laneQueuedFocus}
          laneQueuedBuffer={laneQueuedBuffer}
          bufferId={bufferId}
          renderCard={renderCard}
          renderWaitingCard={renderWaitingCard}
          onOpenCompose={setComposeTarget}
          onOpenTriage={openTriage}
          onToggleSidebar={sidebar.toggleSidebar}
        />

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

        {composeTarget && (
          <TaskComposer
            key={composeTarget}
            draftKey={composeTarget === "buffer" ? "tb_draft_buffer" : "tb_draft_focus"}
            defaultToLastWorkableTarget
            onCancel={() => setComposeTarget(null)}
            onAdd={(raw, extra) =>
              composeTarget === "buffer" && bufferId
                ? addTask(raw, bufferId, extra)
                : addTask(raw, focusId, { ...extra, targetRole: "focus" })
            }
          />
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
              className="mb-2 inline-flex min-h-11 items-center gap-1.5 text-[12px] font-medium text-orange-400 md:hidden"
            >
              ← Back to Focus queues
              {laneNeedsYou.length > 0 ? ` (${laneNeedsYou.length} waiting)` : ""}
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
              onPickFocus={handlePickFocus}
              onPickStart={handlePickStart}
              onPickAgent={handlePickAgent}
              onRefresh={() => void triage.runTriage()}
              onClose={() => triage.setTriageOpen(false)}
            />
          ) : selectedTask ? (
            <div className="flex min-h-0 flex-1 flex-col md:h-full">
              {oc.failedRuns.has(selectedTask.id) && (
                <div
                  role="status"
                  className="mb-2 flex items-center justify-between rounded border border-amber-800 px-3 py-2 text-sm"
                >
                  Run failed: {oc.failedRuns.get(selectedTask.id)}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => void oc.launchSavedTask(selectedTask)}
                  >
                    Retry
                  </button>
                </div>
              )}
              <TaskWorkspace
                key={selectedTask.id}
                task={selectedTask}
                sidebarCollapsed={sidebar.sidebarCollapsed}
                onToggleSidebar={sidebar.toggleSidebar}
                onHandToAgent={(p, srvId, mdl, rp, nt, files) => {
                  setSelectedId(selectedTask.id);
                  void oc.dispatchTask(selectedTask, p, srvId, mdl, rp, nt, false, files);
                }}
                onStartCountdown={() =>
                  setActiveTimer({
                    task: selectedTask,
                    minutes: selectedTask.duration?.amount ?? todoist.prefs.defaultMinutes,
                  })
                }
                onMove={
                  selectedIsWaiting
                    ? (t) => void unparkTask(t)
                    : selectedTask.section_id === bufferId && focusId
                      ? (t) => void todoist.moveTo(t, focusId)
                      : undefined
                }
                onPark={
                  !selectedIsWaiting
                    ? (reason) => {
                        advanceAfterAction(selectedTask.id);
                        void parkTask(selectedTask, reason);
                      }
                    : undefined
                }
                onDemote={todoist.roles.backlog ? oc.demoteToBacklog : undefined}
                onComplete={() => {
                  advanceAfterAction(selectedTask.id);
                  completeWithLog(selectedTask);
                }}
                onDelete={(taskToDelete) => {
                  advanceAfterAction(taskToDelete.id);
                  void todoist.deleteTask(taskToDelete);
                }}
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
              <p className="text-[15px] font-medium text-zinc-200">No active tasks in Focus</p>
              <p className="mt-1 text-[13px] text-zinc-500">
                Add a task in the left sidebar or pull tasks from your Backlog to begin.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setComposeTarget("focus")}
                  className="min-h-11 rounded-md border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-[13px] font-medium text-zinc-100 hover:bg-zinc-800"
                >
                  + New Focus Task <span className="ml-1 font-mono text-[11px] text-zinc-500">(n)</span>
                </button>
                {backlogTasks.length > 0 && (
                  <button
                    type="button"
                    onClick={openTriage}
                    className="rounded-md bg-orange-600 px-3.5 py-1.5 text-[13px] font-medium text-white hover:bg-orange-500"
                  >
                    ⚡ Triage Backlog ({backlogTasks.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setView("backlog")}
                  className="rounded-md border border-zinc-700 bg-zinc-900 px-3.5 py-1.5 text-[13px] text-zinc-300 hover:text-zinc-100"
                >
                  Browse Backlog →
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
