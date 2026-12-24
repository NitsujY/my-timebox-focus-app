import { InlineMarkdown } from "../../components/Markdown";
import { parseTaskDescription, type BacklogSignal, type BacklogSuggestion } from "../../lib/opencode";
import { shortRepo } from "../../lib/todoist/helpers";
import type { Task } from "../../lib/todoist/types";

const SIGNAL_UI: Record<BacklogSignal, { label: string; cls: string }> = {
  blocker: { label: "⚡ blocker", cls: "border-red-500/40 bg-red-950/40 text-red-300" },
  deadline: { label: "⏰ deadline", cls: "border-amber-500/40 bg-amber-950/40 text-amber-300" },
  agent: { label: "◈ agent", cls: "border-orange-500/40 bg-orange-950/40 text-orange-300" },
  recent: { label: "⟲ recent", cls: "border-zinc-700 bg-zinc-900 text-zinc-300" },
  quick: { label: "⚡ quick", cls: "border-zinc-700 bg-zinc-900 text-zinc-300" },
};

const PRI_CLS: Record<number, string> = {
  4: "border-red-500/40 bg-red-950/50 text-red-300",
  3: "border-amber-500/40 bg-amber-950/50 text-amber-300",
  2: "border-blue-500/40 bg-blue-950/50 text-blue-300",
};

export function TriageStage({
  suggestions,
  loading,
  source,
  serverName,
  modelLabel,
  backlogTasks,
  defaultServerId,
  onPickFocus,
  onPickStart,
  onPickAgent,
  onRefresh,
  onClose,
}: {
  suggestions: BacklogSuggestion[];
  loading: boolean;
  source?: "opencode" | "heuristic";
  serverName?: string;
  modelLabel?: string;
  backlogTasks: Task[];
  defaultServerId: string;
  onPickFocus: (t: Task) => void;
  onPickStart: (t: Task, minutes: number) => void;
  onPickAgent: (t: Task, serverId?: string) => void;
  onRefresh: () => void;
  onClose?: () => void;
}) {
  return (
    <div className="flex flex-1 flex-col justify-between space-y-4 rounded-xl border border-zinc-800/90 bg-zinc-950 p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3 font-mono text-[11px]">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-orange-500 animate-pulse" />
          <span className="font-semibold uppercase tracking-wider text-orange-400">
            ⚡ Triage · {suggestions.length} picks from Backlog ({backlogTasks.length})
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-zinc-500">
            {loading
              ? "● evaluating backlog…"
              : source === "opencode"
                ? `${serverName || "OpenCode"} · ${modelLabel || "model"}`
                : "heuristic rank"}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
          >
            ⟲
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
            >
              ✕ Esc
            </button>
          )}
        </div>
      </div>

      {loading && suggestions.length === 0 ? (
        <div className="space-y-1 py-12 text-center font-mono text-[12px] text-zinc-500">
          <p className="text-zinc-300">● Reading backlog ({backlogTasks.length} tasks)</p>
          <p className="text-[11px] text-zinc-600">
            Checking priorities, deadlines, continuity, and agent readiness…
          </p>
        </div>
      ) : suggestions.length === 0 ? (
        <div className="py-8 text-center text-[13px] text-zinc-500">
          No remaining suggestions in backlog.
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto pr-1 [scrollbar-width:thin]">
          <ul className="space-y-3">
            {suggestions.map((s, idx) => {
              const t = backlogTasks.find((item) => item.id === s.taskId);
              if (!t) return null;
              const repoDisplay = shortRepo(parseTaskDescription(t.description).repo);
              return (
                <li
                  key={t.id}
                  className="flex flex-col gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-3.5 transition-colors hover:border-zinc-700 hover:bg-zinc-900/70"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border border-zinc-700 bg-zinc-900 font-mono text-[11px] font-medium text-orange-400">
                        {idx + 1}
                      </span>
                      <div className="min-w-0 space-y-1.5">
                        <p className="text-[15px] font-medium leading-snug text-zinc-100">
                          <InlineMarkdown text={t.content} />
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                          <span
                            className={`rounded border px-1.5 py-0.5 ${
                              PRI_CLS[t.priority] ?? "border-zinc-800 bg-zinc-900 text-zinc-400"
                            }`}
                          >
                            [P{t.priority || 1}]
                          </span>
                          {repoDisplay && (
                            <span className="rounded border border-zinc-800 bg-zinc-900/80 px-1.5 py-0.5 text-zinc-400">
                              {repoDisplay}
                            </span>
                          )}
                          <span className="rounded border border-zinc-800 bg-zinc-900/80 px-1.5 py-0.5 text-zinc-400">
                            ⏱ {s.suggestedMinutes}m
                          </span>
                          {s.signals.map((sig) => (
                            <span
                              key={sig}
                              className={`inline-flex items-center rounded border px-1.5 py-0.5 ${SIGNAL_UI[sig].cls}`}
                            >
                              {SIGNAL_UI[sig].label}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5 pt-0.5 font-mono text-[11px]">
                      {s.strategy === "agent" ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onPickAgent(t, s.targetServerId)}
                            className="rounded border border-orange-500/50 bg-orange-950/60 px-2.5 py-1 font-medium text-orange-300 hover:border-orange-500 hover:bg-orange-900/80"
                          >
                            {idx + 1}: ◈ Run {s.targetServerId || defaultServerId}
                          </button>
                          <button
                            type="button"
                            onClick={() => onPickFocus(t)}
                            className="rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                          >
                            🎯 Focus
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onPickFocus(t)}
                            className="rounded border border-orange-500/50 bg-orange-950/60 px-2.5 py-1 font-medium text-orange-300 hover:border-orange-500 hover:bg-orange-900/80"
                          >
                            {idx + 1}: 🎯 Focus
                          </button>
                          <button
                            type="button"
                            onClick={() => onPickStart(t, s.suggestedMinutes)}
                            className="rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                          >
                            ▶ {s.suggestedMinutes}m
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
