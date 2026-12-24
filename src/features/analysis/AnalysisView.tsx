import { useEffect, useState } from "react";
import { useApp } from "../../context/AppContext";
import { load, save } from "../../lib/storage";
import { api } from "../../lib/todoist/api";
import type { CompletedItem } from "../../lib/todoist/types";

export function AnalysisView() {
  const { todoist } = useApp();
  const { sessions, token } = todoist;
  const [range, setRange] = useState(() => load("tb_analysis_range", 30));
  const [apiDone, setApiDone] = useState<CompletedItem[] | null>(null);

  useEffect(() => {
    setApiDone(null);
    api(
      token,
      `/tasks/completed/by_completion_date?since=${new Date(Date.now() - range * 86400_000).toISOString()}&until=${new Date().toISOString()}&limit=200`,
    )
      .then((d) => setApiDone((d as { items?: CompletedItem[] }).items ?? []))
      .catch(() => setApiDone([]));
  }, [token, range]);

  const recent = sessions.filter((s) => s.timestamp >= Date.now() - range * 86400_000);
  const days: { key: string; label: string; focused: number; planned: number }[] = [];
  for (let i = range - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400_000);
    const key = d.toDateString();
    const ds = recent.filter((s) => new Date(s.timestamp).toDateString() === key);
    days.push({
      key,
      label: `${d.getMonth() + 1}/${d.getDate()}`,
      focused: ds.reduce((a, s) => a + s.actual_minutes, 0),
      planned: ds.reduce((a, s) => a + s.planned_minutes, 0),
    });
  }

  const focused = days.reduce((a, d) => a + d.focused, 0);
  const planned = days.reduce((a, d) => a + d.planned, 0);
  const accuracy = planned ? Math.round((focused / planned) * 100) : 0;
  const daysActive = days.filter((d) => d.focused > 0).length;

  const weekAgo = Date.now() - 7 * 86400_000;
  const thisWeek = sessions
    .filter((s) => s.timestamp >= weekAgo)
    .reduce((a, s) => a + s.actual_minutes, 0);
  const lastWeek = sessions
    .filter((s) => s.timestamp >= weekAgo - 7 * 86400_000 && s.timestamp < weekAgo)
    .reduce((a, s) => a + s.actual_minutes, 0);
  const delta = thisWeek - lastWeek;

  const byTask: Record<string, { p: number; a: number }> = {};
  for (const s of recent) {
    const e = (byTask[s.task_name] ??= { p: 0, a: 0 });
    e.p += s.planned_minutes;
    e.a += s.actual_minutes;
  }
  const overruns = Object.entries(byTask)
    .map(([name, v]) => ({ name, ...v, d: v.a - v.p }))
    .filter((t) => t.d > 0)
    .sort((a, b) => b.d - a.d)
    .slice(0, 5);

  const hours = new Array<number>(24).fill(0);
  for (const s of recent) hours[new Date(s.timestamp).getHours()] += s.actual_minutes;
  const maxH = Math.max(1, ...hours);
  const maxF = Math.max(1, ...days.map((d) => d.focused));

  const sessionKeys = new Set(
    recent.map((s) => `${new Date(s.timestamp).toDateString()}|${s.task_name}`),
  );
  const manual = (apiDone ?? []).filter(
    (c) => !sessionKeys.has(`${new Date(c.completed_at).toDateString()}|${c.content}`),
  );

  const accPts = days
    .map((d, i) => ({ i, acc: d.planned ? (d.focused / d.planned) * 100 : null }))
    .filter((p): p is { i: number; acc: number } => p.acc != null);
  const accLine = accPts
    .map(
      (p, j) =>
        `${j === 0 ? "M" : "L"}${((p.i / (range - 1)) * 100).toFixed(1)},${(40 - (Math.min(150, p.acc) / 150) * 40).toFixed(1)}`,
    )
    .join(" ");
  const refY = (40 - (100 / 150) * 40).toFixed(1);
  const h = "mb-2 text-[13px] font-medium text-zinc-500";

  return (
    <div className="space-y-8">
      <div className="flex justify-center gap-1">
        {[7, 30, 90].map((d) => (
          <button
            key={d}
            type="button"
            className={`rounded-md border px-3 py-1 font-mono text-[13px] ${
              range === d
                ? "border-zinc-600 text-zinc-200"
                : "border-zinc-800 text-zinc-500 hover:bg-zinc-800"
            }`}
            onClick={() => {
              setRange(d);
              save("tb_analysis_range", d);
            }}
          >
            {d}d
          </button>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-4 text-center">
        {(
          [
            [`${Math.floor(focused / 60)}h ${focused % 60}m`, `focused (${range} days)`],
            [String(daysActive), "days active"],
            [`${accuracy}%`, "planned vs actual"],
          ] as [string, string][]
        ).map(([v, l]) => (
          <div key={l}>
            <p className="font-mono text-[28px] font-semibold tabular-nums">{v}</p>
            <p className="text-[13px] text-zinc-500">{l}</p>
          </div>
        ))}
      </div>

      <p className="text-center text-[13px] text-zinc-500">
        This week <span className="font-mono tabular-nums text-zinc-300">{thisWeek}m</span> vs last
        week <span className="font-mono tabular-nums text-zinc-300">{lastWeek}m</span>{" "}
        <span className={delta >= 0 ? "text-orange-500" : "text-zinc-500"}>
          ({delta >= 0 ? "+" : ""}
          {delta}m)
        </span>
      </p>

      <section>
        <h2 className={h}>Focused minutes per day</h2>
        <div className="flex h-28 items-end gap-[3px]">
          {days.map((d) => (
            <div
              key={d.key}
              className={`flex-1 rounded-sm ${d.focused ? "bg-orange-500" : "bg-zinc-800"}`}
              style={{ height: `${Math.max(3, (d.focused / maxF) * 100)}%` }}
              title={`${d.label}: ${d.focused}m`}
            />
          ))}
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-zinc-600">
          <span>{days[0]?.label}</span>
          <span>{days[days.length - 1]?.label}</span>
        </div>
      </section>

      {accPts.length >= 2 && (
        <section>
          <h2 className={h}>Estimate accuracy trend (100% = perfect)</h2>
          <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-24 w-full">
            <line
              x1="0"
              y1={refY}
              x2="100"
              y2={refY}
              stroke="#3f3f46"
              strokeWidth="0.3"
              strokeDasharray="1.5 1.5"
            />
            <path d={accLine} fill="none" stroke="#f97316" strokeWidth="0.8" />
          </svg>
        </section>
      )}

      <section>
        <h2 className={h}>Worst estimates (biggest overruns)</h2>
        {overruns.length === 0 ? (
          <p className="text-[13px] text-zinc-500">No overruns in the last {range} days. 🎯</p>
        ) : (
          <table className="w-full text-left">
            <tbody>
              {overruns.map((t) => (
                <tr key={t.name} className="border-b border-zinc-800/60">
                  <td className="py-2 pr-2 text-[14px]">{t.name}</td>
                  <td className="py-2 text-right font-mono text-[13px] tabular-nums text-zinc-500">
                    {t.p}m → {t.a}m
                  </td>
                  <td className="py-2 text-right font-mono text-[13px] tabular-nums text-orange-500">
                    +{t.d}m
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section>
        <h2 className={h}>When you focus (hour of day)</h2>
        <div className="flex h-20 items-end gap-[2px]">
          {hours.map((m, i) => (
            <div
              key={i}
              className={`flex-1 rounded-sm ${m ? "bg-zinc-400" : "bg-zinc-800"}`}
              style={{ height: `${Math.max(3, (m / maxH) * 100)}%` }}
              title={`${i}:00 — ${m}m`}
            />
          ))}
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-zinc-600">
          <span>0:00</span>
          <span>6:00</span>
          <span>12:00</span>
          <span>18:00</span>
          <span>24:00</span>
        </div>
      </section>

      <section>
        <h2 className={h}>Completed without a timer (from Todoist)</h2>
        {apiDone === null ? (
          <p className="text-[13px] text-zinc-500">Loading…</p>
        ) : manual.length === 0 ? (
          <p className="text-[13px] text-zinc-500">Everything completed was timeboxed. ✓</p>
        ) : (
          <>
            <p className="mb-2 text-[13px] text-zinc-500">
              {manual.length} task{manual.length === 1 ? "" : "s"} completed outside a timebox:
            </p>
            <ul className="space-y-1">
              {manual.slice(0, 10).map((c) => (
                <li key={c.id} className="flex justify-between gap-2 text-[14px]">
                  <span className="truncate">{c.content}</span>
                  <span className="shrink-0 font-mono text-[13px] text-zinc-500">
                    {new Date(c.completed_at).toLocaleDateString(undefined, {
                      month: "numeric",
                      day: "numeric",
                    })}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
