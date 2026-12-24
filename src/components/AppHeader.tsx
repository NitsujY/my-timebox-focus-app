import { useApp } from "../context/AppContext";
import { resolveTaskTriage } from "../lib/todoist/helpers";

export function AppHeader() {
  const { view, setView, showToast, todoist, oc, focusTasks, backlogTasks } = useApp();
  const { projects, projectId, switchProject, error } = todoist;
  const {
    ocConfig,
    ocConnected,
    ocServerOnlineById,
    ocVerifying,
    ocSessions,
    queuedForAgentTasks,
    runVerifyOpenCode,
    autoPilot,
    setAutoPilot,
  } = oc;

  const runningOcCount = ocSessions.filter(
    (s) => s.status === "running" || s.status === "question",
  ).length;
  const needsYouFocusCount = focusTasks.filter(
    (t) => resolveTaskTriage(t, ocSessions).triage === "needs_you",
  ).length;
  const totalServerCount = ocConfig.servers.length;
  const onlineServerCount = ocConfig.servers.filter((s) => ocServerOnlineById[s.id]).length;

  return (
    <header className="shrink-0 z-10 border-b border-zinc-800/80 bg-zinc-950/95 backdrop-blur">
      <div
        className={`mx-auto flex w-full items-center justify-between gap-2 px-3 py-1.5 sm:px-4 ${
          view === "focus" || view === "backlog" ? "max-w-none" : "max-w-5xl"
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
          <span className="hidden shrink-0 text-[13px] font-semibold tracking-tight text-zinc-100 sm:inline">
            TaskToRun
          </span>

          {projects.length >= 2 && (
            <div className="flex min-w-0 items-center gap-1 overflow-x-auto border-zinc-800/80 sm:border-l sm:pl-2 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
              <span className="hidden shrink-0 font-mono text-[10px] text-zinc-500 lg:inline">
                List:
              </span>
              {projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  title={`Switch to ${p.name}`}
                  className={`max-w-32 shrink-0 truncate rounded px-2 py-0.5 text-[11px] transition-colors ${
                    p.id === projectId
                      ? "bg-zinc-800 font-medium text-zinc-100"
                      : "text-zinc-500 hover:bg-zinc-900 hover:text-zinc-300"
                  }`}
                  onClick={() => p.id !== projectId && switchProject(p.id)}
                >
                  {p.name}
                </button>
              ))}
            </div>
          )}

          <div className="hidden shrink-0 items-center gap-1.5 md:flex">
            <button
              type="button"
              onClick={async () => {
                setView("settings");
                const res = await runVerifyOpenCode();
                showToast(
                  res.ok
                    ? `✓ OpenCode connected · ${res.sessionCount} sessions (${res.latencyMs}ms)`
                    : `OpenCode offline (${res.error || "unreachable"})`,
                );
              }}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-zinc-800/90 bg-zinc-900/70 px-2 py-0.5 font-mono text-[10.5px] leading-none tabular-nums text-zinc-400 transition-colors hover:border-zinc-700 hover:bg-zinc-800/80 hover:text-zinc-200"
              title={
                ocConnected
                  ? `Connected to ${onlineServerCount}/${totalServerCount} OpenCode server(s) (${ocSessions.length} sessions)`
                  : "OpenCode offline — click to configure servers"
              }
            >
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  ocVerifying
                    ? "bg-orange-400 animate-ping"
                    : ocConnected
                      ? runningOcCount > 0
                        ? "bg-orange-500 animate-pulse"
                        : "bg-orange-500"
                      : queuedForAgentTasks.length > 0
                        ? "bg-amber-400"
                        : "bg-zinc-600"
                }`}
              />
              {ocConnected ? (
                <>
                  <span className="text-zinc-200">
                    {onlineServerCount}/{totalServerCount}
                  </span>
                  {needsYouFocusCount > 0 && (
                    <>
                      <span className="text-zinc-700" aria-hidden="true">·</span>
                      <span className="font-medium text-orange-400">
                        {needsYouFocusCount} need you
                      </span>
                    </>
                  )}
                  {runningOcCount > 0 && (
                    <>
                      <span className="text-zinc-700" aria-hidden="true">·</span>
                      <span className="font-medium text-zinc-200">{runningOcCount} working</span>
                    </>
                  )}
                </>
              ) : queuedForAgentTasks.length > 0 ? (
                <span className="text-amber-400">{queuedForAgentTasks.length}q</span>
              ) : (
                <span className="text-zinc-500">offline</span>
              )}
            </button>
            {ocConnected && (
              <button
                type="button"
                onClick={() => setAutoPilot((v) => !v)}
                className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 font-mono text-[10.5px] leading-none transition-colors ${
                  autoPilot
                    ? "border-orange-500/60 bg-orange-500/15 text-orange-300"
                    : "border-zinc-800/90 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:bg-zinc-800/80 hover:text-zinc-200"
                }`}
                title="Auto-loop through unstarted Focus (execute) and Backlog (spec & ask) tasks one at a time"
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    autoPilot ? "bg-orange-400 animate-pulse" : "bg-zinc-600"
                  }`}
                />
                <span>{autoPilot ? "Auto-Loop ON" : "Auto-Loop"}</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <nav className="flex shrink-0 items-center gap-0.5">
            {(["focus", "backlog", "review", "analysis"] as const).map((v) => (
              <button
                key={v}
                type="button"
                className="whitespace-nowrap rounded px-2 py-1 text-[12px] capitalize text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200 data-[active=true]:bg-zinc-800/90 data-[active=true]:font-medium data-[active=true]:text-zinc-100"
                data-active={view === v}
                onClick={() => setView(v)}
              >
                {v}
                {v === "focus" && needsYouFocusCount > 0 && (
                  <span className="ml-1 font-mono text-[10.5px] tabular-nums text-orange-400">
                    {needsYouFocusCount}
                  </span>
                )}
                {v === "backlog" && backlogTasks.length > 0 && (
                  <span className="ml-1 font-mono text-[10.5px] tabular-nums text-zinc-500">
                    {backlogTasks.length}
                  </span>
                )}
              </button>
            ))}
          </nav>
          <div className="flex shrink-0 items-center gap-0.5 border-l border-zinc-800/80 pl-1">
            <button
              type="button"
              className={`rounded px-1.5 py-1 text-[12px] text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 ${
                view === "settings" ? "text-zinc-200" : ""
              }`}
              title="Settings"
              onClick={() => setView(view === "settings" ? "focus" : "settings")}
            >
              ⚙
            </button>
            <span
              className={`ml-0.5 h-1.5 w-1.5 shrink-0 rounded-full ${error ? "bg-red-500" : "bg-zinc-700"}`}
              title={error || "in sync"}
            />
          </div>
        </div>
      </div>
    </header>
  );
}
