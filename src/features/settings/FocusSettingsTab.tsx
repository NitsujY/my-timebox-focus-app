import { useApp } from "../../context/AppContext";
import { input } from "../../lib/styles";

const card = "rounded-lg border border-zinc-800/90 bg-zinc-900/40 p-4 space-y-3";
const row = "flex items-center justify-between gap-4 py-2 border-b border-zinc-800/40 last:border-b-0";
const toggleCls = (on: boolean) =>
  `relative h-6 w-10 shrink-0 rounded-full transition-colors ${on ? "bg-orange-500" : "bg-zinc-700"}`;

export function FocusSettingsTab() {
  const { todoist } = useApp();
  const { prefs, updatePrefs } = todoist;

  return (
    <div className="space-y-6">
      <div className={card}>
        <div>
          <h3 className="text-[13px] font-semibold text-zinc-100">Focus Task Capacity</h3>
          <p className="text-[12px] text-zinc-500">
            Maximum active tasks allowed simultaneously in the Focus section.
          </p>
        </div>
        <div className="max-w-xs">
          <input
            className={input}
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            defaultValue={prefs.focusCap}
            onBlur={(e) => {
              const n = parseInt(e.target.value, 10);
              const cap = Number.isFinite(n) && n >= 1 ? n : 3;
              e.target.value = String(cap);
              if (cap !== prefs.focusCap) updatePrefs({ focusCap: cap });
            }}
          />
        </div>
      </div>

      <div className={card}>
        <div>
          <h3 className="text-[13px] font-semibold text-zinc-100">Duration Presets</h3>
          <p className="text-[12px] text-zinc-500">
            Quick timebox intervals (minutes) available for timer presets.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {prefs.durations.map((d) => (
            <span
              key={d}
              className="rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1 font-mono text-[12px] text-zinc-300"
            >
              {d}m
            </span>
          ))}
        </div>
        <input
          className={`${input} font-mono text-[13px]`}
          defaultValue={prefs.durations.join(", ")}
          onBlur={(e) => {
            const ds = e.target.value
              .split(",")
              .map((s) => parseInt(s.trim(), 10))
              .filter((n) => n > 0 && n <= 480);
            if (ds.length) updatePrefs({ durations: [...new Set(ds)].sort((a, b) => a - b) });
          }}
        />
      </div>

      <div className={card}>
        <h3 className="text-[13px] font-semibold text-zinc-100">Session Behavior</h3>
        <div className={row}>
          <div>
            <span className="text-[13px] text-zinc-200">Default duration (no estimate)</span>
            <p className="text-[11px] text-zinc-500">Fallback duration for unestimated tasks</p>
          </div>
          <select
            className={`${input} w-24 py-1.5`}
            value={prefs.defaultMinutes}
            onChange={(e) => updatePrefs({ defaultMinutes: +e.target.value })}
          >
            {prefs.durations.map((d) => (
              <option key={d} value={d}>
                {d}m
              </option>
            ))}
          </select>
        </div>

        <div className={row}>
          <div>
            <span className="text-[13px] text-zinc-200">On complete action</span>
            <p className="text-[11px] text-zinc-500">Move task to Done section or close directly</p>
          </div>
          <div className="flex gap-1">
            {(["done", "close"] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={`rounded-md border px-3 py-1 text-[12px] font-medium ${
                  prefs.completeAction === m
                    ? "border-zinc-600 bg-zinc-800 text-zinc-100"
                    : "border-zinc-800 text-zinc-500 hover:text-zinc-300"
                }`}
                onClick={() => updatePrefs({ completeAction: m })}
              >
                {m === "done" ? "Move to Done" : "Close task"}
              </button>
            ))}
          </div>
        </div>

        <div className={row}>
          <div>
            <span className="text-[13px] text-zinc-200">Timer end alert</span>
            <p className="text-[11px] text-zinc-500">Audio chime behavior when time expires</p>
          </div>
          <div className="flex gap-1">
            {(["hard", "gentle"] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={`rounded-md border px-3 py-1 text-[12px] font-medium ${
                  prefs.timerEnd === m
                    ? "border-zinc-600 bg-zinc-800 text-zinc-100"
                    : "border-zinc-800 text-zinc-500 hover:text-zinc-300"
                }`}
                onClick={() => updatePrefs({ timerEnd: m })}
              >
                {m === "hard" ? "Hard stop" : "Gentle"}
              </button>
            ))}
          </div>
        </div>

        <div className={row}>
          <div>
            <span className="text-[13px] text-zinc-200">Buffer section</span>
            <p className="text-[11px] text-zinc-500">Holding area between Backlog and Focus</p>
          </div>
          <button
            type="button"
            className={toggleCls(prefs.bufferOn)}
            onClick={() => updatePrefs({ bufferOn: !prefs.bufferOn })}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${
                prefs.bufferOn ? "left-4.5" : "left-0.5"
              }`}
            />
          </button>
        </div>

        <div className={row}>
          <div>
            <span className="text-[13px] text-zinc-200">Morning ritual banner</span>
            <p className="text-[11px] text-zinc-500">Daily planning prompt when Focus is empty</p>
          </div>
          <button
            type="button"
            className={toggleCls(prefs.planBanner)}
            onClick={() => updatePrefs({ planBanner: !prefs.planBanner })}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${
                prefs.planBanner ? "left-4.5" : "left-0.5"
              }`}
            />
          </button>
        </div>
      </div>
    </div>
  );
}
