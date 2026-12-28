import { AppHeader } from "./components/AppHeader";
import { AuthPasswordModal } from "./components/AuthPasswordModal";
import { AppProvider, useApp } from "./context/AppContext";
import { AnalysisView } from "./features/analysis/AnalysisView";
import { BacklogView } from "./features/backlog/BacklogView";
import { ConnectView } from "./features/connect/ConnectView";
import { FocusView } from "./features/focus/FocusView";
import { ReviewView } from "./features/review/ReviewView";
import { SettingsPage } from "./features/settings/SettingsPage";
import { TimerView } from "./features/timer/TimerView";
import { save } from "./lib/storage";
import { btn } from "./lib/styles";
import { ROLE_DEF } from "./lib/todoist/types";

function AppShell() {
  const {
    view,
    setView,
    activeTimer,
    setActiveTimer,
    toast,
    setToast,
    todoist,
    oc,
    timers,
    completeTask,
  } = useApp();

  if (!todoist.token || !todoist.projectId) {
    return (
      <ConnectView
        key={todoist.token}
        token={todoist.token}
        error={todoist.oauthErr}
        onDone={(t, p) => {
          save("tb_token", t);
          save("tb_project", p);
          todoist.setToken(t);
          todoist.setProjectId(p);
        }}
      />
    );
  }

  const toastEl = toast && (
    <div className="fixed bottom-20 left-1/2 z-40 -translate-x-1/2 whitespace-nowrap rounded-md border border-zinc-800 bg-zinc-900 px-4 py-2 text-[13px] md:bottom-6">
      {toast.msg}
      {toast.undo && (
        <button
          type="button"
          className="ml-2 text-orange-500"
          onClick={() => {
            toast.undo?.();
            setToast(null);
          }}
        >
          Undo
        </button>
      )}
    </div>
  );

  if (activeTimer) {
    return (
      <>
        {toastEl}
        <TimerView
          task={activeTimer.task}
          minutes={activeTimer.minutes}
          gentle={todoist.prefs.timerEnd === "gentle"}
          onExit={() => setActiveTimer(null)}
          onLog={todoist.logSession}
          onTick={timers.onWorkTick}
          onUpdate={oc.updateTask}
          onComplete={() => {
            void completeTask(activeTimer.task);
            setActiveTimer(null);
          }}
        />
      </>
    );
  }

  const remapNeeded =
    todoist.sectionList.length > 0 &&
    ROLE_DEF.some(
      (d) =>
        d.role !== "waiting" &&
        (d.role !== "buffer" || todoist.prefs.bufferOn) &&
        (!todoist.roles[d.role] || !todoist.sectionList.some((s) => s.id === todoist.roles[d.role])),
    );

  return (
    <div className="flex min-h-screen flex-col md:h-screen">
      <AppHeader />

      {((todoist.error && todoist.error !== todoist.dismissedError) || remapNeeded) && (
        <div className="pointer-events-none fixed top-11 left-1/2 z-30 flex w-full max-w-lg -translate-x-1/2 flex-col items-center gap-2 px-3">
          {todoist.error && todoist.error !== todoist.dismissedError && (
            <div className="pointer-events-auto flex items-center gap-2.5 rounded-full border border-red-500/30 bg-zinc-900/95 px-3.5 py-1.5 text-[12px] text-zinc-300 shadow-lg backdrop-blur">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />
              <span className="truncate">{todoist.error}</span>
              <button
                type="button"
                className="shrink-0 text-zinc-500 hover:text-zinc-200"
                aria-label="Dismiss sync error"
                onClick={() => todoist.setDismissedError(todoist.error)}
              >
                ×
              </button>
            </div>
          )}
          {remapNeeded && (
            <div className="pointer-events-auto flex w-full items-center justify-between gap-4 rounded-md border border-zinc-800 bg-zinc-900/95 px-4 py-2.5 shadow-lg backdrop-blur">
              <p className="text-[13px] text-zinc-400">
                A mapped section changed in Todoist — re-map your sections.
              </p>
              <button
                type="button"
                className={`${btn} shrink-0 text-orange-500`}
                onClick={() => setView("settings")}
              >
                Re-map
              </button>
            </div>
          )}
        </div>
      )}

      <main
        className={`mx-auto flex min-h-0 w-full flex-1 flex-col px-2.5 sm:px-4 ${
          view === "focus" || view === "backlog"
            ? "max-w-none overflow-y-auto py-1.5 md:overflow-hidden"
            : "max-w-5xl overflow-y-auto pt-5 pb-10"
        }`}
      >
        {view === "settings" ? (
          <SettingsPage />
        ) : view === "analysis" ? (
          <AnalysisView />
        ) : view === "review" ? (
          <ReviewView />
        ) : view === "backlog" ? (
          <BacklogView />
        ) : (
          <FocusView />
        )}
      </main>

      <AuthPasswordModal />
      {toastEl}
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}
