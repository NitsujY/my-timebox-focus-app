import { useEffect, useRef, useState } from "react";
import { alarm } from "../../lib/audio";
import {
  deviceEvents,
  deviceSetPaused,
  deviceStart,
  deviceStop,
  deviceUpdate,
} from "../../lib/hardware/deviceSerial";
import { clearTaskDraft, loadTaskDraft, saveTaskDraft, type TaskDraft } from "../../lib/opencode";
import { fmt } from "../../lib/todoist/helpers";
import type { Session, Task } from "../../lib/todoist/types";

const AUTO_STOP_SEC = 5 * 60;

export function TimerView({
  task,
  minutes,
  gentle = false,
  onExit,
  onLog,
  onComplete,
  onTick,
  onUpdate,
}: {
  task: Task;
  minutes: number;
  gentle?: boolean;
  onExit: () => void;
  onLog: (s: Session) => void;
  onComplete: () => void;
  onTick?: (sec: number) => void;
  onUpdate?: (id: string, fields: { content?: string; description?: string }) => Promise<void>;
}) {
  const safeMinutes = minutes && Number.isFinite(minutes) && minutes > 0 ? minutes : 5;
  const [left, setLeft] = useState(safeMinutes * 60);
  const [paused, setPaused] = useState(false);
  const [timesUp, setTimesUp] = useState(false);
  const [waited, setWaited] = useState(0);
  const [over, setOver] = useState(0);
  const endRef = useRef(Date.now() + safeMinutes * 60_000);
  const elapsedRef = useRef(0);
  const totalRef = useRef(safeMinutes * 60);
  const alarmedRef = useRef(false);
  const autoStoppedRef = useRef(false);
  const pausedRef = useRef(false);
  const pauseStarted = useRef(0);
  const onTickRef = useRef(onTick);
  onTickRef.current = onTick;
  const stopRef = useRef<() => void>(() => {});
  const completeRef = useRef<() => void>(() => {});
  const canNotify = typeof Notification !== "undefined";

  const extend = (m: number) => {
    endRef.current = Math.max(endRef.current, Date.now()) + m * 60_000;
    deviceUpdate(endRef.current);
    totalRef.current += m * 60;
    alarmedRef.current = false;
    autoStoppedRef.current = false;
    setTimesUp(false);
    setWaited(0);
    setOver(0);
    setLeft((endRef.current - Date.now()) / 1000);
  };

  useEffect(() => {
    try {
      if (canNotify && Notification.permission === "default") {
        void Notification.requestPermission().catch?.(() => {});
      }
    } catch {
      /* ignore */
    }
    deviceStart(task, safeMinutes, endRef.current);
    const hb = setInterval(() => deviceUpdate(endRef.current), 10_000);
    const ev = setInterval(async () => {
      try {
        for (const e of await deviceEvents()) {
          if (e.type === "extend") extend(e.minutes ?? 5);
          else if (e.type === "complete") completeRef.current();
          else stopRef.current();
        }
      } catch {
        /* ignore */
      }
    }, 5000);
    const iv = setInterval(() => {
      if (pausedRef.current) return;
      const now = Date.now();
      const rem = Math.max(0, (endRef.current - now) / 1000);
      const ov = Math.max(0, (now - endRef.current) / 1000);
      if (alarmedRef.current) setWaited(Math.max(1, Math.ceil((now - endRef.current) / 60000)));
      elapsedRef.current += 0.25;
      onTickRef.current?.(0.25);
      setLeft(rem);
      setOver(ov);
      const taskTitle = task?.content ?? "Focus";
      document.title = ov > 0 ? `+${fmt(ov)} - ${taskTitle}` : `${fmt(rem)} - ${taskTitle}`;
      if (rem <= 0 && !alarmedRef.current) {
        alarmedRef.current = true;
        try {
          if (canNotify && Notification.permission === "granted") {
            const n = new Notification("Time's up!", { body: taskTitle });
            n.onclick = () => window.focus();
          }
        } catch {
          /* ignore */
        }
        if (!gentle) {
          alarm();
          document.body.classList.add("flash");
          setTimeout(() => document.body.classList.remove("flash"), 4000);
          setTimesUp(true);
        }
      }
      if (ov >= AUTO_STOP_SEC && !autoStoppedRef.current) {
        autoStoppedRef.current = true;
        if (!gentle) alarm();
        stopRef.current();
      }
    }, 250);
    return () => {
      clearInterval(iv);
      clearInterval(hb);
      clearInterval(ev);
      deviceStop();
      document.title = "TaskToRun";
    };
  }, [task?.content, gentle, safeMinutes]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input,textarea")) return;
      if (e.key === " ") {
        e.preventDefault();
        setPaused((p) => !p);
      } else if (e.key === "Enter") onComplete();
      else if (e.key === "Escape") onExit();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onComplete, onExit]);

  useEffect(() => {
    pausedRef.current = paused;
    if (paused) {
      document.title = `⏸ paused - ${task?.content ?? "Focus"}`;
      pauseStarted.current = Date.now();
      deviceSetPaused(true, endRef.current);
    } else if (pauseStarted.current) {
      endRef.current += Date.now() - pauseStarted.current;
      pauseStarted.current = 0;
      deviceSetPaused(false, endRef.current);
    }
  }, [paused, task?.content]);

  const frac = Math.max(0, left / totalRef.current);

  const logAndExit = (completed: boolean) => {
    const secs = elapsedRef.current;
    onLog({
      task_id: task.id,
      task_name: task.content,
      planned_minutes: safeMinutes,
      actual_minutes: secs > 0 ? Math.max(1, Math.round(secs / 60)) : 0,
      completed,
      timestamp: Date.now(),
    });
  };
  stopRef.current = () => {
    logAndExit(false);
    onExit();
  };
  completeRef.current = () => {
    logAndExit(true);
    onComplete();
  };

  const tbtn =
    "min-h-12 rounded-md px-3 py-3 text-[13px] text-zinc-400 transition-colors duration-150 hover:bg-zinc-800 hover:text-zinc-200";

  const [draft] = useState(() => loadTaskDraft(task.id));
  const [notesOpen, setNotesOpen] = useState(() => draft?.notesOpen ?? false);
  const [title, setTitle] = useState(() => draft?.title ?? task.content);
  const [desc, setDesc] = useState(() => draft?.note ?? task.description ?? "");
  const [saveState, setSaveState] = useState<"" | "saving" | "saved">("");
  const titleLive = useRef(title);
  titleLive.current = title;
  const descLive = useRef(desc);
  descLive.current = desc;
  const debRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const persist = async (fields: { content?: string; description?: string }) => {
    if (!onUpdate) return;
    setSaveState("saving");
    clearTimeout(savedTimer.current);
    try {
      await onUpdate(task.id, fields);
      setSaveState("saved");
      savedTimer.current = setTimeout(() => setSaveState(""), 1000);
      const curDraft = loadTaskDraft(task.id);
      const toClear: Array<keyof TaskDraft> = [];
      if (fields.content && curDraft?.title === fields.content) toClear.push("title");
      if (fields.description && curDraft?.note === descLive.current) toClear.push("note");
      if (toClear.length > 0) clearTaskDraft(task.id, toClear);
    } catch {
      setSaveState("");
    }
  };
  const flush = () => {
    clearTimeout(debRef.current);
    const v = titleLive.current.trim();
    if (v && v !== task.content) void persist({ content: v });
    if (descLive.current !== (task.description ?? "")) void persist({ description: descLive.current });
  };
  useEffect(() => () => flush(), []);

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center gap-6 overflow-hidden px-4 py-8">
      <button
        type="button"
        aria-label="Exit timer"
        className="absolute top-4 right-4 z-10 flex h-11 w-11 items-center justify-center rounded-md text-[20px] text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
        onClick={() => {
          logAndExit(false);
          onExit();
        }}
      >
        ✕
      </button>
      <h2 className={`max-w-3xl text-center text-[20px] ${paused ? "text-zinc-600" : "text-zinc-400"}`}>
        {task.content}
      </h2>
      {onUpdate && (
        <button
          type="button"
          className={`-mt-3 text-[12px] transition-colors ${
            notesOpen || task.description ? "text-orange-500" : "text-zinc-600 hover:text-zinc-400"
          }`}
          onClick={() => {
            setNotesOpen((o) => {
              const next = !o;
              saveTaskDraft(task.id, { notesOpen: next });
              return next;
            });
          }}
        >
          {notesOpen ? "Hide notes" : task.description ? "View notes" : "Add notes"}
        </button>
      )}
      {notesOpen && (
        <div className="w-full max-w-md space-y-2 rounded-md border border-zinc-800 bg-zinc-900 p-3">
          <div className="flex items-center gap-2">
            <input
              className="min-w-0 flex-1 bg-transparent p-0 text-[15px] outline-none"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                saveTaskDraft(task.id, { title: e.target.value });
                clearTimeout(debRef.current);
                debRef.current = setTimeout(flush, 500);
              }}
              onBlur={flush}
            />
            {saveState && (
              <span className="shrink-0 text-[12px] text-zinc-500">
                {saveState === "saving" ? "Saving…" : "Saved ✓"}
              </span>
            )}
          </div>
          <div className="border-t border-zinc-800" />
          <textarea
            className="w-full resize-none bg-transparent font-mono text-[12px] leading-snug text-zinc-400 outline-none placeholder:text-zinc-600"
            placeholder="Add notes…"
            rows={3}
            value={desc}
            onChange={(e) => {
              setDesc(e.target.value);
              saveTaskDraft(task.id, { note: e.target.value });
              clearTimeout(debRef.current);
              debRef.current = setTimeout(flush, 500);
            }}
            onBlur={flush}
          />
        </div>
      )}
      <div className="relative flex items-center justify-center">
        <div className="fixed inset-x-0 top-0 h-0.5 bg-zinc-800">
          <div
            className={`h-full transition-[width] duration-150 ${paused ? "bg-zinc-700" : "bg-orange-500"}`}
            style={{ width: `${frac * 100}%` }}
          />
        </div>
        <button
          type="button"
          className={`relative rounded-full p-[5vmin] font-mono text-[min(19vh,23vw)] font-bold leading-none tabular-nums outline-none transition-colors duration-150 ${
            paused
              ? "text-zinc-600"
              : frac <= 0.1
                ? "text-orange-500"
                : "text-zinc-100 hover:bg-zinc-900/60 active:bg-zinc-800/60"
          }`}
          title={paused ? "Resume (Space)" : "Pause (Space)"}
          aria-pressed={paused}
          onClick={() => setPaused((p) => !p)}
        >
          {over > 0 ? `+${fmt(over)}` : fmt(left)}
        </button>
        {paused && (
          <span className="pointer-events-none absolute -bottom-[6vmin] left-1/2 -translate-x-1/2 animate-pulse whitespace-nowrap rounded-md border border-zinc-600 bg-zinc-800 px-4 py-1.5 text-[13px] font-medium uppercase tracking-wide text-zinc-200">
            ⏸ Paused
          </span>
        )}
      </div>
      <div className="flex w-full max-w-xs flex-col gap-2 px-6 sm:w-auto sm:max-w-none sm:flex-row">
        <button type="button" className={tbtn} onClick={() => extend(5)}>
          +5 min
        </button>
        <button
          type="button"
          className={`${tbtn} text-orange-500`}
          onClick={() => {
            logAndExit(true);
            onComplete();
          }}
        >
          Complete ✓
        </button>
        <button
          type="button"
          className={tbtn}
          onClick={() => {
            logAndExit(false);
            onExit();
          }}
        >
          Not done — log &amp; stop
        </button>
      </div>

      {timesUp && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-zinc-950/80">
          <div className="w-full max-w-xs space-y-2 rounded-md border border-zinc-800 bg-zinc-900 p-6">
            <div className="mb-4">
              <h3 className="text-[20px] font-semibold">Time's up!</h3>
              <p className="mt-1 font-mono text-[13px] tabular-nums text-orange-500">
                +{fmt(over)} over — auto-stops at +{fmt(AUTO_STOP_SEC)}
              </p>
            </div>
            <button
              type="button"
              className={`${tbtn} block w-full text-orange-500`}
              onClick={() => {
                logAndExit(true);
                onComplete();
              }}
            >
              Mark complete
            </button>
            <div className="flex gap-2">
              <button type="button" className={`${tbtn} flex-1`} onClick={() => extend(5)}>
                +5 min
              </button>
              {waited > 5 && (
                <button type="button" className={`${tbtn} flex-1`} onClick={() => extend(waited)}>
                  +{waited} min (waited)
                </button>
              )}
            </div>
            <button
              type="button"
              className={`${tbtn} block w-full`}
              onClick={() => {
                logAndExit(false);
                onExit();
              }}
            >
              Not done — log &amp; stop
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
