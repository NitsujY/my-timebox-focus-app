import type { Task } from "../lib/todoist/types";

export function DurationChips({
  t,
  durations,
  defaultMinutes = 5,
  onDuration,
}: {
  t: Task;
  durations: number[];
  defaultMinutes?: number;
  onDuration: (t: Task, minutes: number) => void;
}) {
  const effective = t.duration?.amount ?? defaultMinutes;
  return (
    <div className="flex gap-1">
      {durations.map((m) => (
        <button
          key={m}
          type="button"
          className={`rounded-md border px-2 py-0.5 font-mono text-[11px] tabular-nums transition-colors duration-150 ${
            effective === m
              ? "border-zinc-600 text-zinc-200"
              : "border-zinc-800 text-zinc-500 hover:bg-zinc-800"
          }`}
          onClick={() => onDuration(t, m)}
        >
          {m}
        </button>
      ))}
    </div>
  );
}
