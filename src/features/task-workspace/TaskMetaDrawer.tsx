import { DurationChips } from "../../components/DurationChips";
import { useApp } from "../../context/AppContext";
import { extractJiraKey } from "../../lib/opencode";
import { btn } from "../../lib/styles";
import type { Project, Task } from "../../lib/todoist/types";
import type { useTaskWorkspace } from "./useTaskWorkspace";

export function TaskMetaDrawer({
  task: t,
  ws,
  projects,
  onMoveProject,
  onStartCountdown,
  onDelete,
}: {
  task: Task;
  ws: ReturnType<typeof useTaskWorkspace>;
  projects?: Project[];
  onMoveProject?: (t: Task, projectId: string) => void;
  onStartCountdown?: () => void;
  onDelete: (t: Task) => void;
}) {
  const { todoist, oc } = useApp();

  return (
    <div className="space-y-2 border-t border-zinc-800/60 pt-2.5 text-[12px]">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5 text-zinc-400">
          <span className="text-zinc-500">Jira</span>
          <input
            type="text"
            value={ws.jira}
            placeholder={extractJiraKey(ws.title) || "DEVOPS-123"}
            onChange={(e) => ws.setJira(e.target.value)}
            className="w-28 rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-blue-300 outline-none placeholder:text-zinc-600 focus:border-blue-500/60"
          />
        </label>

        <label className="flex items-center gap-1.5 text-zinc-400">
          <span className="text-zinc-500">Session</span>
          <select
            value={ws.activeSid}
            onChange={(e) => ws.linkSession(e.target.value)}
            className="max-w-52 truncate rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-300 outline-none"
          >
            <option value="">Auto-create</option>
            {ws.activeSid && !oc.ocSessions.some((s) => s.id === ws.activeSid) && (
              <option value={ws.activeSid}>
                [{ws.server}] {ws.activeSid.slice(0, 10)}
              </option>
            )}
            {oc.ocSessions.map((s) => {
              const isMatch = ws.matchingJiraSessions.some((m) => m.id === s.id);
              return (
                <option key={s.id} value={s.id}>
                  {isMatch ? `★ [${ws.effectiveJira}] ` : ""}[{s.serverId}] {s.id.slice(0, 10)} ·{" "}
                  {s.title.slice(0, 22)}
                </option>
              );
            })}
          </select>
        </label>

        <DurationChips
          t={t}
          durations={todoist.prefs.durations}
          defaultMinutes={todoist.prefs.defaultMinutes}
          onDuration={todoist.changeDuration}
        />

        {onStartCountdown && (
          <button type="button" className={btn} onClick={onStartCountdown}>
            ⏱ Timer
          </button>
        )}

        {onMoveProject && projects && projects.length > 0 && !t.id.startsWith("tmp-") && (
          <label className={`${btn} relative inline-flex cursor-pointer items-center`}>
            <span>⇄ List</span>
            <select
              aria-label="Move to another list"
              className="absolute inset-0 cursor-pointer opacity-0"
              value=""
              onChange={(e) => e.target.value && onMoveProject(t, e.target.value)}
            >
              <option value="" disabled>
                Move to list…
              </option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <button
          type="button"
          className={`${btn} ${ws.copiedContext ? "border-emerald-500/50 text-emerald-300" : ""}`}
          onClick={ws.handleCopyContext}
        >
          {ws.copiedContext ? "✓ Copied context" : "📋 Copy context"}
        </button>

        <button
          type="button"
          className={`ml-auto text-[12px] ${
            ws.confirming ? "text-red-500" : "text-zinc-600 hover:text-zinc-400"
          }`}
          onClick={() => (ws.confirming ? onDelete(t) : ws.setConfirming(true))}
        >
          {ws.confirming ? "Confirm delete" : "Delete"}
        </button>
      </div>
    </div>
  );
}
