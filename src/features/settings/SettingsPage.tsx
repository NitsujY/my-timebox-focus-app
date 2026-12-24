import { useState } from "react";
import { useApp } from "../../context/AppContext";
import { FleetSettingsTab } from "./FleetSettingsTab";
import { FocusSettingsTab } from "./FocusSettingsTab";
import { HardwareSyncTab } from "./HardwareSyncTab";
import { SystemSettingsTab } from "./SystemSettingsTab";

export function SettingsPage() {
  const { todoist, oc, showToast } = useApp();
  const [activeTab, setActiveTab] = useState<"fleet" | "focus" | "hardware" | "system">("fleet");

  const onlineServerCount = oc.ocConfig.servers.filter(
    (s) => oc.ocServerOnlineById[s.id] ?? oc.ocVerifyById[s.id]?.ok ?? false,
  ).length;

  const verify = async () => {
    const res = await oc.runVerifyOpenCode();
    showToast(
      res.ok
        ? `✓ Verified (${res.sessionCount} sessions · ${res.latencyMs}ms)`
        : `Connection failed: ${res.error || "unreachable"}`,
    );
  };

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-col gap-4 border-b border-zinc-800/80 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[17px] font-semibold tracking-tight text-zinc-100">
              TaskToRun Settings
            </h1>
            <p className="text-[12px] text-zinc-400">
              Configure execution fleet, default AI models, focus protocols, and hardware display.
            </p>
          </div>
          <button
            type="button"
            disabled={oc.ocVerifying}
            onClick={() => void verify()}
            className="rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1 text-[12px] font-medium text-orange-400 hover:border-zinc-700 hover:text-orange-300 disabled:opacity-50"
          >
            {oc.ocVerifying ? "Verifying fleet…" : "Verify fleet"}
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-950 p-1">
          {(
            [
              ["fleet", "⚡ Fleet & Agents"],
              ["focus", "⏱ Focus & Timer"],
              ["hardware", "📟 Hardware & Sync"],
              ["system", "⚙ System & Data"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-[13px] font-medium transition-all ${
                activeTab === id
                  ? "bg-zinc-800 text-zinc-100 shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <span>{label}</span>
              {id === "fleet" && (
                <span
                  className={`inline-flex items-center rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                    onlineServerCount > 0
                      ? "border border-emerald-800/40 bg-emerald-950/70 text-emerald-400"
                      : "bg-zinc-800 text-zinc-500"
                  }`}
                >
                  {onlineServerCount}/{oc.ocConfig.servers.length} online
                </span>
              )}
              {id === "hardware" && todoist.prefs.deviceOn && (
                <span className="h-1.5 w-1.5 rounded-full bg-orange-400" />
              )}
            </button>
          ))}
        </div>
      </div>

      {activeTab === "fleet" && <FleetSettingsTab />}
      {activeTab === "focus" && <FocusSettingsTab />}
      {activeTab === "hardware" && <HardwareSyncTab />}
      {activeTab === "system" && <SystemSettingsTab onVerify={() => void verify()} />}
    </div>
  );
}
