import { useEffect, useState } from "react";
import { DurationChips } from "../../components/DurationChips";
import { PermissionCard, QuestionFormCard } from "../../components/OpenCodeDecisions";
import { useApp } from "../../context/AppContext";
import { shortModelLabel, type OpenCodeFileAttachment } from "../../lib/opencode";
import { fmt, shortRepo } from "../../lib/todoist/helpers";
import type { Task } from "../../lib/todoist/types";
import { InlineDiffViewer } from "../session/InlineDiffViewer";
import { SessionThread } from "../session/SessionThread";
import { PromptComposerBar } from "./PromptComposerBar";
import { QueuedBanner } from "./QueuedBanner";
import { TargetConfigDrawer } from "./TargetConfigDrawer";
import { TaskMetaDrawer } from "./TaskMetaDrawer";
import { useTaskWorkspace } from "./useTaskWorkspace";

export function TaskWorkspace({
  task: t,
  sidebarCollapsed,
  onToggleSidebar,
  onHandToAgent,
  onStartCountdown,
  onMove,
  onPark,
  onDemote,
  onComplete,
  onDelete,
}: {
  task: Task;
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  onHandToAgent: (
    prompt?: string,
    serverId?: string,
    model?: string,
    repo?: string,
    note?: string,
    files?: OpenCodeFileAttachment[],
  ) => void;
  onStartCountdown?: () => void;
  onMove?: (t: Task) => void;
  onPark?: (reason?: string) => void;
  onDemote?: (t: Task) => void;
  onComplete?: () => void;
  onDelete: (t: Task) => void;
}) {
  const { todoist, oc, timers, otherProjects } = useApp();
  const [zen, setZen] = useState(false);
  const [isBrowserFs, setIsBrowserFs] = useState(
    () => typeof document !== "undefined" && Boolean(document.fullscreenElement),
  );

  useEffect(() => {
    const onFs = () => setIsBrowserFs(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "e") {
        e.preventDefault();
        setZen((z) => !z);
      } else if (
        e.key.toLowerCase() === "f" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !(e.target as HTMLElement)?.closest?.("input,textarea,select")
      ) {
        e.preventDefault();
        setZen((z) => !z);
      } else if (e.key === "Escape" && zen) {
        e.preventDefault();
        setZen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zen]);

  const ws = useTaskWorkspace({ task: t, zen, onHandToAgent, onStartCountdown });
  const isAgentActive = Boolean(
    ws.triage === "working" ||
      ws.liveSession?.status === "running" ||
      ws.liveSession?.status === "question" ||
      ws.pendingSteer,
  );

  const spent = (todoist.spentBy[t.id] ?? 0) + Math.floor((timers.humanSecBy[t.id] ?? 0) / 60);
  const planned = t.duration?.amount ?? todoist.prefs.defaultMinutes;
  const agentSec = timers.agentSecBy[t.id] ?? 0;
  const onMoveProject = otherProjects.length ? todoist.moveToProject : undefined;
  const onInterrupt = () => void oc.stopTaskSession(t);

  const wordCount = ws.note.trim() ? ws.note.trim().split(/\s+/).filter(Boolean).length : 0;
  const wrapperCls = zen
    ? "fixed inset-0 z-50 flex flex-col overflow-hidden bg-zinc-950 p-4 text-zinc-100 select-text sm:p-6"
    : "flex min-h-0 flex-1 flex-col rounded-xl border border-zinc-800/90 bg-zinc-900/40 px-3 py-2 sm:px-3.5 md:h-full";

  return (
    <div className={wrapperCls}>
      {/* Unified Header (Stage + Zen) */}
      <div
        className={`shrink-0 space-y-1.5 border-b border-zinc-800/80 ${zen ? "pb-3" : "pb-1.5"}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {zen ? (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-orange-500/30 bg-orange-500/10 px-2.5 py-0.5 font-mono text-[11px] font-medium uppercase tracking-wider text-orange-400">
                <span className="h-1.5 w-1.5 rounded-full bg-orange-500 animate-pulse" />
                Zen
              </span>
            ) : (
              onToggleSidebar && (
                <button
                  type="button"
                  onClick={onToggleSidebar}
                  className="hidden h-6 items-center justify-center rounded border border-zinc-800 bg-zinc-900/80 px-1.5 font-mono text-[11px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200 md:inline-flex"
                  title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                >
                  {sidebarCollapsed ? "»" : "«"}
                </button>
              )
            )}
            {!zen && (
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  ws.triage === "needs_you"
                    ? "bg-orange-500"
                    : ws.triage === "working"
                      ? "bg-zinc-200 animate-pulse"
                      : "bg-zinc-600"
                }`}
              />
            )}
            <input
              value={ws.title}
              onChange={(e) => ws.setTitle(e.target.value)}
              onBlur={ws.flush}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              placeholder="Task title…"
              className={`min-w-0 flex-1 bg-transparent font-semibold tracking-[-0.01em] text-zinc-100 outline-none placeholder:text-zinc-600 ${
                zen ? "text-[18px] sm:text-[22px]" : "text-[15px] sm:text-[16px]"
              }`}
            />
            {ws.saveState && (
              <span className="shrink-0 font-mono text-[11px] text-zinc-500">
                {ws.saveState === "saving" ? "Saving…" : "Saved ✓"}
              </span>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5 font-mono text-[11px]">
            {ws.effectiveJira && !ws.configOpen && (
              <span className="inline-flex items-center rounded border border-blue-500/40 bg-blue-950/40 px-1.5 py-0.5 text-[10.5px] font-medium text-blue-300">
                🎫 {ws.effectiveJira}
              </span>
            )}

            <button
              type="button"
              onClick={() => ws.setConfigOpen((o) => !o)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors ${
                ws.configOpen
                  ? "border-orange-500/50 bg-orange-500/10 text-orange-300"
                  : "border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:border-zinc-700"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  !ws.server ? "bg-zinc-500" : ws.isTargetServerOnline ? "bg-orange-500" : "bg-zinc-600"
                }`}
              />
              <span className="max-w-44 truncate sm:max-w-64">
                {!ws.server
                  ? "👤 Human"
                  : `${ws.server}${ws.repo ? `/${shortRepo(ws.repo)}` : ""}${ws.model ? ` · ${shortModelLabel(ws.model)}` : ""}`}
              </span>
              <span className="text-[9px] text-zinc-500">{ws.configOpen ? "▲" : "▼"}</span>
            </button>

            <button
              type="button"
              onClick={ws.toggleNotesOpen}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 transition-colors ${
                ws.notesOpen || wordCount > 0
                  ? "border-orange-500/40 bg-orange-500/10 text-orange-300"
                  : "border-zinc-800 bg-zinc-900/80 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
              }`}
            >
              <span>📝</span>
              <span className="hidden sm:inline">Notes</span>
              {wordCount > 0 && <span className="text-[10px] text-orange-300/80">{wordCount}w</span>}
            </button>

            <button
              type="button"
              onClick={ws.handleCopyContext}
              title="Copy task & OpenCode context"
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 transition-colors ${
                ws.copiedContext
                  ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                  : "border-zinc-800 bg-zinc-900/80 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
              }`}
            >
              <span>{ws.copiedContext ? "✓" : "📋"}</span>
              <span className="hidden sm:inline">{ws.copiedContext ? "Copied" : "Context"}</span>
            </button>

            <button
              type="button"
              onClick={() => ws.setShowMeta((s) => !s)}
              title="More task options"
              className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                ws.showMeta
                  ? "border-orange-500/40 bg-orange-500/10 text-orange-300"
                  : "border-zinc-800 bg-zinc-900/80 text-zinc-400 hover:border-zinc-700"
              }`}
            >
              ⋯
            </button>

            {ws.costLabel && (
              <span
                title={`Total LLM cost ($${ws.sessionCost!.toFixed(4)})`}
                className="inline-flex items-center rounded-md border border-zinc-800 bg-zinc-900/80 px-2 py-0.5 tabular-nums text-zinc-300"
              >
                {ws.costLabel}
              </span>
            )}

            {zen ? (
              <>
                <DurationChips
                  t={t}
                  durations={todoist.prefs.durations}
                  defaultMinutes={todoist.prefs.defaultMinutes}
                  onDuration={todoist.changeDuration}
                />
                {onStartCountdown && (
                  <button
                    type="button"
                    onClick={onStartCountdown}
                    className="rounded-lg border border-zinc-800 bg-zinc-900/80 px-2 py-1 text-zinc-300 hover:bg-zinc-800"
                  >
                    ⏱ Timer
                  </button>
                )}
                {onComplete && (
                  <button
                    type="button"
                    onClick={onComplete}
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-zinc-200 hover:bg-zinc-800"
                  >
                    ✓ Done
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    document.fullscreenElement
                      ? void document.exitFullscreen().catch(() => {})
                      : void document.documentElement.requestFullscreen().catch(() => {})
                  }
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-zinc-400 hover:text-zinc-100"
                  title={isBrowserFs ? "Exit Fullscreen" : "Native Fullscreen"}
                >
                  {isBrowserFs ? "⤡" : "⛶"}
                </button>
              </>
            ) : (
              <span className="tabular-nums text-zinc-500">
                {ws.triage === "working" && agentSec > 0 ? `Working · ${fmt(agentSec)} · ` : ""}
                {spent > 0 ? `${spent}m/` : ""}
                {planned}m
              </span>
            )}

            <button
              type="button"
              onClick={() => setZen((z) => !z)}
              title={zen ? "Exit Zen Mode (Esc or ⌘E)" : "Full screen Zen Mode (⌘E or F)"}
              className={
                zen
                  ? "inline-flex items-center gap-1 rounded-lg border border-orange-500/40 bg-orange-600/10 px-2.5 py-1 font-medium text-orange-400 hover:bg-orange-600/20"
                  : "shrink-0 rounded px-1.5 py-0.5 text-[12px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              }
            >
              {zen ? "⤡ Exit Zen" : "⤢"}
            </button>
          </div>
        </div>

        {(ws.configOpen || (zen && !ws.hasSessionOutput)) && (
          <TargetConfigDrawer
            task={t}
            ws={ws}
            projects={otherProjects}
            onMoveProject={onMoveProject}
          />
        )}

        {(ws.notesOpen || (zen && !ws.hasSessionOutput)) && (
          <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/90 p-2.5">
            <textarea
              ref={ws.noteRef}
              value={ws.note}
              onChange={(e) => ws.setNote(e.target.value)}
              onBlur={ws.flush}
              placeholder="Task notes, specs, steps, links, API snippets, or context…"
              rows={zen && !ws.hasSessionOutput ? 6 : 2}
              className="w-full resize-none overflow-hidden bg-transparent text-[13px] leading-relaxed text-zinc-100 outline-none placeholder:text-zinc-600"
            />
          </div>
        )}
      </div>

      {/* Unified Scrollable Thread + Decisions + Diffs + Queued Banner */}
      <div
        ref={ws.threadScrollRef}
        onScroll={ws.handleThreadScroll}
        className="sidebar-scroll min-h-0 flex-1 space-y-2.5 overflow-x-hidden overflow-y-auto py-2 pr-1"
      >
        {(ws.turns.length > 0 ||
          ws.pendingSteer ||
          ws.summary?.lastAssistantText ||
          ws.summary?.lastToolCall) && (
          <SessionThread
            turns={ws.turns}
            pendingSteer={ws.pendingSteer}
            isRunning={ws.liveSession?.status === "running"}
            serverLabel={ws.targetLabel}
            fallbackText={ws.summary?.lastAssistantText}
            fallbackTool={ws.summary?.lastToolCall}
          />
        )}

        {ws.liveSession?.form && (
          <QuestionFormCard
            form={ws.liveSession.form}
            variant={zen ? "zen" : "stage"}
            selectedByField={ws.draftFormAnswers}
            onSelectedChange={ws.setDraftFormAnswers}
            onSubmitAnswers={(answers, label, steer) =>
              oc.answerFormOption(t, ws.liveSession!.form!, answers, label, steer)
            }
            onSteer={ws.steerFromForm}
          />
        )}

        {ws.liveSession?.permission && (
          <PermissionCard
            key={ws.liveSession.permission.id}
            permission={ws.liveSession.permission}
            onApprove={(dec) => oc.approvePermission(t, dec)}
          />
        )}

        {ws.summary?.filesChanged && ws.summary.filesChanged.length > 0 && (
          <InlineDiffViewer files={ws.summary.filesChanged} onAcceptAndComplete={onComplete} />
        )}

        {ws.queued && !ws.liveSession && (
          <QueuedBanner
            task={t}
            server={ws.server}
            isTargetServerOnline={ws.isTargetServerOnline}
            onStartNow={() => void ws.submitToAgent()}
            onCancelQueue={() => ws.cancelQueue(onInterrupt)}
            onDemote={onDemote}
          />
        )}
      </div>

      {/* Unified Prompt / Steer Composer */}
      <PromptComposerBar
        task={t}
        ws={ws}
        zen={zen}
        isAgentActive={isAgentActive}
        onMove={onMove}
        onPark={onPark}
        onDemote={onDemote}
        onComplete={onComplete}
        onInterrupt={onInterrupt}
      />

      {ws.showMeta && (
        <TaskMetaDrawer
          task={t}
          ws={ws}
          projects={otherProjects}
          onMoveProject={onMoveProject}
          onStartCountdown={onStartCountdown}
          onDelete={onDelete}
        />
      )}
    </div>
  );
}
