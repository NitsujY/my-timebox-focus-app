import { ProjectSelect } from "../../components/ProjectSelect";
import { useApp } from "../../context/AppContext";
import { deviceSerialSupported } from "../../lib/hardware/deviceSerial";
import { btn } from "../../lib/styles";
import { MappingScreen } from "../connect/MappingScreen";

const card = "rounded-lg border border-zinc-800/90 bg-zinc-900/40 p-4 space-y-3";
const row = "flex items-center justify-between gap-4 py-2 border-b border-zinc-800/40 last:border-b-0";
const toggleCls = (on: boolean) =>
  `relative h-6 w-10 shrink-0 rounded-full transition-colors ${on ? "bg-orange-500" : "bg-zinc-700"}`;

export function HardwareSyncTab() {
  const { todoist, device } = useApp();
  const { prefs, updatePrefs, sessions, syncComments } = todoist;
  const serialSupported = deviceSerialSupported();
  const unsynced = sessions.filter(
    (s) => !s.synced && s.task_id !== "demo" && !s.task_id.startsWith("tmp-"),
  ).length;

  return (
    <div className="space-y-6">
      <div className={card}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-[13px] font-semibold text-zinc-100">
                ESP32 Cockpit Companion Display
              </h3>
              <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                v3 HUD + Permissions
              </span>
            </div>
            <p className="text-[12px] text-zinc-500">
              Live Agent Fleet HUD, touch Permission Approval Deck, and timer display over Web Serial USB.
            </p>
          </div>
          {prefs.deviceOn && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10.5px] ${
                !serialSupported
                  ? "border-red-500/40 bg-red-950/30 text-red-300"
                  : device.deviceConnected
                    ? "border-emerald-500/40 bg-emerald-950/30 text-emerald-300"
                    : "border-zinc-700 bg-zinc-900 text-zinc-400"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  !serialSupported
                    ? "bg-red-400"
                    : device.deviceConnected
                      ? "bg-emerald-400"
                      : "bg-zinc-500"
                }`}
              />
              {!serialSupported
                ? "Web Serial unsupported"
                : device.deviceConnected
                  ? "USB connected"
                  : "Waiting for USB"}
            </span>
          )}
        </div>

        <div className={row}>
          <div>
            <span className="text-[13px] text-zinc-200">Drive display over USB Serial</span>
            <p className="text-[11px] text-zinc-500">
              Streams live agent lanes, permission prompts, quick actions, and countdown timers
            </p>
          </div>
          <button
            type="button"
            className={toggleCls(prefs.deviceOn)}
            onClick={() => updatePrefs({ deviceOn: !prefs.deviceOn })}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${
                prefs.deviceOn ? "left-4.5" : "left-0.5"
              }`}
            />
          </button>
        </div>

        {prefs.deviceOn && serialSupported && (
          <div className={row}>
            <div>
              <span className="text-[13px] text-zinc-200">USB connection &amp; diagnostics</span>
              <p className="text-[11px] text-zinc-500">
                Pick the ESP32 serial port or send a mock permission prompt to test touch approvals
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                className={btn}
                onClick={() => void device.reconnectDevice()}
              >
                {device.deviceConnected ? "Switch port" : "Connect USB"}
              </button>
              <button
                type="button"
                className={`${btn} ${device.testPermissionActive ? "border-orange-500/50 text-orange-400" : ""}`}
                disabled={!device.deviceConnected}
                onClick={() =>
                  device.testPermissionActive
                    ? device.clearTestPermission()
                    : device.triggerTestPermission()
                }
              >
                {device.testPermissionActive ? "Dismiss test" : "Test permission"}
              </button>
            </div>
          </div>
        )}

        <div className={row}>
          <div>
            <span className="text-[13px] text-zinc-200">Screen off after idle</span>
            <p className="text-[11px] text-zinc-500">
              Sleeps when disconnected or when no agents / timers are active
            </p>
          </div>
          <div className="flex gap-1">
            {[1, 5, 15, 30, 0].map((m) => (
              <button
                key={m}
                type="button"
                className={`rounded-md border px-2.5 py-1 text-[12px] font-medium ${
                  prefs.screenOffMin === m
                    ? "border-zinc-600 bg-zinc-800 text-zinc-100"
                    : "border-zinc-800 text-zinc-500 hover:text-zinc-300"
                }`}
                onClick={() => updatePrefs({ screenOffMin: m })}
              >
                {m === 0 ? "Never" : `${m}m`}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className={card}>
        <div>
          <h3 className="text-[13px] font-semibold text-zinc-100">Todoist Project &amp; Sections</h3>
          <p className="text-[12px] text-zinc-500">
            Connected Todoist project and workflow section role mappings.
          </p>
        </div>

        <div className="space-y-2">
          <label className="block text-[11px] font-medium text-zinc-400">
            Target Todoist Project
          </label>
          <ProjectSelect
            token={todoist.token}
            projectId={todoist.projectId}
            onProject={todoist.switchProject}
          />
        </div>

        <div className="space-y-2 pt-2">
          <label className="block text-[11px] font-medium text-zinc-400">Section Roles</label>
          <MappingScreen
            sectionList={todoist.sectionList}
            roles={todoist.roles}
            bufferOn={prefs.bufferOn}
            onCreate={todoist.createSection}
            onSave={todoist.updateRoles}
          />
        </div>

        <div className="border-t border-zinc-800/60 pt-3">
          <div className={row}>
            <div>
              <span className="text-[13px] text-zinc-200">Timer logs → task comments</span>
              <p className="text-[11px] text-zinc-500">
                Back up actual vs planned session records to task comments
              </p>
            </div>
            <button
              type="button"
              className={`${btn} font-medium text-orange-500 disabled:opacity-40`}
              disabled={unsynced === 0}
              onClick={syncComments}
            >
              {unsynced ? `Sync ${unsynced} logs` : "All synced ✓"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
