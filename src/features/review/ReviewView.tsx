import { useEffect, useState } from "react";
import { InlineMarkdown, SimpleMarkdown } from "../../components/Markdown";
import { useApp } from "../../context/AppContext";
import {
  fetchOpenCodeSessionSummary,
  parseTaskDescription,
  shortModelLabel,
  type SessionSummary,
} from "../../lib/opencode";
import { todayStr } from "../../lib/todoist/api";
import type { Task } from "../../lib/todoist/types";
import { SessionThread } from "../session/SessionThread";

export function ReviewView() {
  const { todoist, oc, doneTasks: tasks, setView, showToast } = useApp();
  const { sessions, roles, archivedDay, archiveAll, moveTo, setExpandedId } = todoist;
  const archived = archivedDay === todayStr() && tasks.length === 0;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedSid, setCopiedSid] = useState<string | null>(null);
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);

  const ts = sessions.filter((s) => new Date(s.timestamp).toDateString() === todayStr());
  const focused = ts.reduce((a, s) => a + s.actual_minutes, 0);
  const agentTotal = ts.reduce((a, s) => a + (s.agent_minutes ?? 0), 0);
  const completed = ts.filter((s) => s.completed).length;

  const actualFor = (id: string) =>
    ts.filter((s) => s.task_id === id).reduce((a, s) => a + s.actual_minutes, 0) || null;
  const agentFor = (id: string) =>
    ts.filter((s) => s.task_id === id).reduce((a, s) => a + (s.agent_minutes ?? 0), 0) || null;
  const ocSessionsFor = (t: Task) =>
    Array.from(
      new Set([
        ...parseTaskDescription(t.description).sessions,
        ...ts.filter((s) => s.task_id === t.id).flatMap((s) => s.opencode_sessions ?? []),
      ]),
    );

  const selectedTask = tasks.find((t) => t.id === selectedId) ?? null;
  const selectedMeta = selectedTask ? parseTaskDescription(selectedTask.description) : null;
  const selectedSids = selectedTask ? ocSessionsFor(selectedTask) : [];
  const selectedLastSid = selectedSids[selectedSids.length - 1] ?? "";
  const selectedLive = selectedLastSid
    ? oc.ocSessions.find((s) => s.id === selectedLastSid)
    : undefined;
  const selectedServerId =
    selectedLive?.serverId || selectedMeta?.server || oc.ocConfig.defaultServerId;

  useEffect(() => {
    if (!selectedLastSid) {
      setSummary(null);
      setLoadingSummary(false);
      return;
    }
    let cancelled = false;
    setLoadingSummary(true);
    fetchOpenCodeSessionSummary(selectedLastSid, selectedLive?.updatedAt ?? 0, selectedServerId)
      .then((res) => !cancelled && setSummary(res ?? null))
      .catch(() => !cancelled && setSummary(null))
      .finally(() => !cancelled && setLoadingSummary(false));
    return () => {
      cancelled = true;
    };
  }, [selectedLastSid, selectedLive?.updatedAt, selectedServerId]);

  const copySid = (sid: string) => {
    void navigator.clipboard?.writeText(`opencode -s ${sid}`);
    setCopiedSid(sid);
    window.setTimeout(() => setCopiedSid((cur) => (cur === sid ? null : cur)), 1500);
  };

  const resumeTask = roles.focus
    ? (t: Task) => {
        void moveTo(t, roles.focus!);
        showToast(`Resumed "${t.content}" in Focus`);
      }
    : undefined;

  const openInFocus = roles.focus
    ? (t: Task) => {
        void moveTo(t, roles.focus!);
        setExpandedId(t.id);
        setView("focus");
        showToast(`Opened "${t.content}" in Focus`);
      }
    : undefined;

  const stats: [string, string, string][] = [
    [`${focused}m`, "You driving today", "text-zinc-100"],
    [`${agentTotal}m`, "Agent runtime", "text-zinc-300"],
    [String(completed), "Completed", "text-emerald-400"],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-[18px] font-semibold tracking-tight text-zinc-100">
              Evening Review
            </h1>
            <span className="rounded-full border border-zinc-800 bg-zinc-900/80 px-2 py-0.5 font-mono text-[11px] tabular-nums text-zinc-400">
              {tasks.length} in Done
            </span>
          </div>
          <p className="mt-0.5 text-[12.5px] text-zinc-500">
            {new Date().toLocaleDateString(undefined, {
              weekday: "long",
              month: "short",
              day: "numeric",
            })}
            {" · "}Inspect completed tasks, resume to Focus, or close out the day.
          </p>
        </div>
        {tasks.length > 0 && (
          <button
            type="button"
            onClick={() => void archiveAll()}
            className="rounded-lg border border-orange-500/40 bg-orange-500/10 px-3.5 py-1.5 text-[13px] font-medium text-orange-400 transition-colors hover:border-orange-500/70 hover:bg-orange-500/20"
          >
            Complete all ✓
          </button>
        )}
      </div>

      <div className="grid grid-cols-3 gap-3">
        {stats.map(([v, l, tone]) => (
          <div
            key={l}
            className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 px-4 py-3.5"
          >
            <p className={`font-mono text-[24px] font-semibold tabular-nums ${tone}`}>{v}</p>
            <p className="mt-0.5 text-[12px] text-zinc-500">{l}</p>
          </div>
        ))}
      </div>

      {archived ? (
        <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/30 py-14 text-center">
          <p className="text-[18px] font-semibold text-emerald-400">Day complete ✓</p>
          <p className="mt-1 text-[13px] text-zinc-500">
            All done tasks archived. Rest up for tomorrow.
          </p>
        </div>
      ) : tasks.length === 0 ? (
        <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/30 p-8 text-center">
          <p className="text-[14px] font-medium text-zinc-300">No tasks in Done yet</p>
          <p className="mt-1 text-[13px] text-zinc-500">
            Completed tasks appear here with driving time, agent runtime, and quick view into their
            OpenCode sessions.
          </p>
        </div>
      ) : (
        <div
          className={
            selectedTask ? "grid gap-4 lg:grid-cols-[minmax(0,1fr)_440px] lg:items-start" : ""
          }
        >
          <ul className="space-y-2">
            {tasks.map((t) => {
              const a = actualFor(t.id);
              const ai = agentFor(t.id);
              const sids = ocSessionsFor(t);
              const lastSid = sids[sids.length - 1];
              const meta = parseTaskDescription(t.description);
              const isSelected = t.id === selectedTask?.id;
              return (
                <li
                  key={t.id}
                  onClick={() => setSelectedId((cur) => (cur === t.id ? null : t.id))}
                  className={`cursor-pointer rounded-xl border p-3.5 transition-colors ${
                    isSelected
                      ? "border-orange-500/50 bg-zinc-900/80"
                      : "border-zinc-800/80 bg-zinc-900/35 hover:border-zinc-700 hover:bg-zinc-900/60"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                        <span className="truncate text-[14px] font-medium text-zinc-100" title={t.content}>
                          <InlineMarkdown text={t.content} />
                        </span>
                      </div>
                      {(meta.jira || meta.repo || meta.model || meta.note || meta.prompt) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-4 text-[11px] text-zinc-500">
                          {meta.jira && (
                            <span className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.2 font-mono text-zinc-400">
                              {meta.jira}
                            </span>
                          )}
                          {meta.repo && (
                            <span className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.2 font-mono text-zinc-400">
                              {meta.repo}
                            </span>
                          )}
                          {meta.model && (
                            <span className="font-mono text-zinc-500">{shortModelLabel(meta.model)}</span>
                          )}
                          {(meta.note || meta.prompt) && (
                            <span className="truncate text-zinc-500">
                              · <InlineMarkdown text={(meta.note || meta.prompt).split("\n")[0]} />
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div
                      className="flex shrink-0 items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-2 font-mono text-[12px] tabular-nums">
                        <span className="text-zinc-300" title="You driving">
                          {a != null ? `${a}m` : "—"}
                        </span>
                        <span className="text-zinc-700">/</span>
                        <span className="text-zinc-500" title="Agent runtime">
                          {ai != null ? `${ai}m` : "—"}
                        </span>
                      </div>

                      {lastSid && (
                        <button
                          type="button"
                          onClick={() => copySid(lastSid)}
                          className="rounded border border-zinc-800 bg-zinc-950/70 px-1.5 py-0.5 font-mono text-[11px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                        >
                          {copiedSid === lastSid ? "Copied ✓" : `${lastSid.slice(0, 8)} ↗`}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setSelectedId((cur) => (cur === t.id ? null : t.id))}
                        className={`rounded border px-2 py-0.5 text-[11.5px] transition-colors ${
                          isSelected
                            ? "border-orange-500/50 bg-orange-500/15 text-orange-300"
                            : "border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                        }`}
                      >
                        {isSelected ? "Hide" : "Quick view"}
                      </button>

                      {resumeTask && (
                        <button
                          type="button"
                          onClick={() => resumeTask(t)}
                          className="rounded border border-zinc-800 px-2 py-0.5 text-[11.5px] text-zinc-400 hover:border-orange-500/50 hover:text-orange-400"
                        >
                          Resume
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          {selectedTask && selectedMeta && (
            <aside className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-4 lg:sticky lg:top-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-orange-400">
                    Quick View
                  </p>
                  <h2 className="mt-0.5 text-[15px] font-semibold text-zinc-100">
                    {selectedTask.content}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="rounded px-1.5 py-0.5 text-[14px] text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                  aria-label="Close quick view"
                >
                  ×
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {selectedMeta.jira && (
                  <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-zinc-300">
                    {selectedMeta.jira}
                  </span>
                )}
                {selectedMeta.repo && (
                  <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-zinc-300">
                    {selectedMeta.repo}
                  </span>
                )}
                {selectedMeta.model && (
                  <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-zinc-400">
                    {shortModelLabel(selectedMeta.model)}
                  </span>
                )}
                {selectedLastSid && (
                  <button
                    type="button"
                    onClick={() => copySid(selectedLastSid)}
                    className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                  >
                    {copiedSid === selectedLastSid
                      ? "Copied command ✓"
                      : `opencode -s ${selectedLastSid.slice(0, 8)} ↗`}
                  </button>
                )}
              </div>

              {(selectedMeta.note || selectedMeta.prompt) && (
                <div className="space-y-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 text-[12.5px] text-zinc-300">
                  {selectedMeta.note && (
                    <div>
                      <p className="mb-1 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">
                        Notes
                      </p>
                      <SimpleMarkdown text={selectedMeta.note} />
                    </div>
                  )}
                  {selectedMeta.prompt && (
                    <div className={selectedMeta.note ? "border-t border-zinc-800/70 pt-2" : ""}>
                      <p className="mb-1 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">
                        Prompt
                      </p>
                      <SimpleMarkdown text={selectedMeta.prompt} />
                    </div>
                  )}
                </div>
              )}

              {selectedLastSid && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      OpenCode Session
                    </p>
                    {summary && summary.filesChanged.length > 0 && (
                      <span className="font-mono text-[11px] text-emerald-400">
                        {summary.filesChanged.length} file{summary.filesChanged.length === 1 ? "" : "s"} changed
                      </span>
                    )}
                  </div>
                  <div className="sidebar-scroll max-h-[380px] overflow-y-auto rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-2.5">
                    {loadingSummary && !summary ? (
                      <p className="py-4 text-center text-[12px] text-zinc-500">Loading session…</p>
                    ) : summary && (summary.turns.length > 0 || summary.lastAssistantText) ? (
                      <SessionThread
                        turns={summary.turns}
                        pendingSteer={null}
                        isRunning={selectedLive?.status === "running"}
                        serverLabel={selectedServerId}
                        fallbackText={summary.lastAssistantText}
                        fallbackTool={summary.lastToolCall}
                      />
                    ) : (
                      <p className="py-3 text-center text-[12px] text-zinc-500">
                        Session history unavailable offline. Copy the CLI command above to inspect locally.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {(openInFocus || resumeTask) && (
                <div className="flex items-center justify-end gap-2 border-t border-zinc-800/80 pt-3">
                  {resumeTask && (
                    <button
                      type="button"
                      onClick={() => resumeTask(selectedTask)}
                      className="rounded-md border border-zinc-700 px-3 py-1.5 text-[12px] text-zinc-300 hover:border-zinc-600 hover:text-zinc-100"
                    >
                      Move to Focus
                    </button>
                  )}
                  {openInFocus && (
                    <button
                      type="button"
                      onClick={() => openInFocus(selectedTask)}
                      className="rounded-md bg-orange-600 px-3 py-1.5 text-[12px] font-medium text-white hover:bg-orange-500"
                    >
                      Open in Focus →
                    </button>
                  )}
                </div>
              )}
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
