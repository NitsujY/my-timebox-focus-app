import { useApp } from "../../context/AppContext";
import type { Task } from "../../lib/todoist/types";

export function QueuedBanner({
  task: t,
  server,
  isTargetServerOnline,
  onStartNow,
  onCancelQueue,
  onDemote,
}: {
  task: Task;
  server: string;
  isTargetServerOnline: boolean;
  onStartNow: () => void;
  onCancelQueue: () => void;
  onDemote?: (t: Task) => void;
}) {
  const { oc } = useApp();
  const message = t.id.startsWith("tmp-")
    ? "Waiting for Todoist sync before launch"
    : isTargetServerOnline
      ? `Queued in Todoist — ${server} is online`
      : `Queued in Todoist — waiting for ${server} to connect`;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-zinc-950 px-3 py-1.5 text-[12px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-amber-300">⏳ {message}</span>
        {!isTargetServerOnline && oc.ocVerifyById[server]?.error?.includes("401") && (
          <button
            type="button"
            onClick={oc.openOcSettingsOrAuth}
            className="rounded border border-amber-500/50 bg-amber-950/60 px-2 py-0.5 text-[11px] font-medium text-amber-200 hover:bg-amber-900/60"
          >
            Set password ⚙
          </button>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {onDemote && (
          <button
            type="button"
            onClick={() => onDemote(t)}
            className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
          >
            ↓ Backlog
          </button>
        )}
        {isTargetServerOnline && !t.id.startsWith("tmp-") && (
          <button
            type="button"
            onClick={onStartNow}
            className="rounded bg-orange-600 px-2 py-0.5 font-medium text-white hover:bg-orange-500"
          >
            Start now →
          </button>
        )}
        <button
          type="button"
          onClick={onCancelQueue}
          className="rounded border border-red-500/30 bg-red-950/40 px-2 py-0.5 text-[11px] text-red-300 hover:bg-red-900/50 hover:text-red-200"
        >
          Cancel Queue
        </button>
      </div>
    </div>
  );
}
