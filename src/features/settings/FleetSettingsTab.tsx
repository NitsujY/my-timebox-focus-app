import { useMemo, useState } from "react";
import { ModelSelect } from "../../components/ModelSelect";
import { useApp } from "../../context/AppContext";
import {
  DEFAULT_WORKSPACE_DIR,
  ORCA_DEFAULT_SERVER,
  type OpenCodeModelOption,
  type OpenCodeServer,
} from "../../lib/opencode";
import { input } from "../../lib/styles";
import { FavoritesSettingsCards } from "./FavoritesSettingsCards";
import { ServerNodeCard } from "./ServerNodeCard";

const toggleCls = (on: boolean) =>
  `relative h-6 w-10 shrink-0 rounded-full transition-colors ${on ? "bg-orange-500" : "bg-zinc-700"}`;

export function FleetSettingsTab() {
  const { oc } = useApp();
  const { ocConfig, updateOcConfig } = oc;

  const [editingSrvId, setEditingSrvId] = useState<string | null>(null);
  const [showAddServer, setShowAddServer] = useState(false);
  const [newId, setNewId] = useState("");
  const [newName, setNewName] = useState("");
  const [newEndpoint, setNewEndpoint] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newDir, setNewDir] = useState(DEFAULT_WORKSPACE_DIR);

  const allDiscoveredModels = useMemo(() => {
    const map = new Map<string, OpenCodeModelOption>();
    for (const srv of ocConfig.servers) {
      for (const m of oc.ocModelsByServer[srv.id] ?? []) {
        if (!map.has(m.key)) map.set(m.key, m);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [ocConfig.servers, oc.ocModelsByServer]);

  const favoriteProjects = ocConfig.favoriteProjects ?? [];
  const toggleFavoriteProject = (labelOrDir: string) => {
    const clean = labelOrDir.trim();
    if (!clean) return;
    const norm = clean.replace(/\/+$/, "").toLowerCase();
    const exists = favoriteProjects.some(
      (f) => f.trim().replace(/\/+$/, "").toLowerCase() === norm,
    );
    updateOcConfig({
      favoriteProjects: exists
        ? favoriteProjects.filter((f) => f.trim().replace(/\/+$/, "").toLowerCase() !== norm)
        : [...favoriteProjects, clean],
    });
  };

  const addServer = () => {
    const cleanId = newId.trim().toLowerCase().replace(/[^a-z0-9-_]/g, "");
    if (!cleanId || ocConfig.servers.some((s) => s.id === cleanId)) return;
    const srv: OpenCodeServer = {
      id: cleanId,
      name: newName.trim() || cleanId,
      endpoint: newEndpoint.trim(),
      password: newPassword.trim(),
      defaultDir: newDir.trim() || DEFAULT_WORKSPACE_DIR,
      repos: [],
      enabled: true,
    };
    updateOcConfig({ servers: [...ocConfig.servers, srv] });
    setNewId("");
    setNewName("");
    setNewEndpoint("");
    setNewPassword("");
    setShowAddServer(false);
    setEditingSrvId(cleanId);
  };

  return (
    <div className="space-y-6">
      {oc.queuedForAgentTasks.length > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-md border border-amber-500/30 bg-amber-950/20 px-3.5 py-2.5 text-[12px] text-amber-300">
          <span>
            ⏳ <strong>{oc.queuedForAgentTasks.length}</strong> task
            {oc.queuedForAgentTasks.length === 1 ? "" : "s"} queued in Todoist
          </span>
          {oc.ocConnected && (
            <button
              type="button"
              onClick={() => void oc.runQueuedTasks()}
              className="rounded bg-orange-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-orange-500"
            >
              ▶ Run queued now
            </button>
          )}
        </div>
      )}

      <div className="space-y-3 rounded-lg border border-zinc-800/90 bg-zinc-900/40 p-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h3 className="text-[13px] font-semibold text-zinc-100">Global Default Model</h3>
            <p className="mt-0.5 text-[12px] text-zinc-500">
              Default model used for new sessions when not overridden per task or server.
            </p>
          </div>
          <ModelSelect
            ariaLabel="Global Default OpenCode Model"
            value={ocConfig.defaultModel ?? ""}
            onChange={(val) => updateOcConfig({ defaultModel: val })}
            models={allDiscoveredModels}
            favoriteModels={ocConfig.favoriteModels ?? []}
            defaultLabel="(Server default — let each node decide)"
            className="max-w-xs truncate rounded-md border border-zinc-800 bg-zinc-950 px-3 py-1.5 font-mono text-[12px] text-zinc-200 outline-none"
          />
        </div>
      </div>

      <FavoritesSettingsCards
        allDiscoveredModels={allDiscoveredModels}
        onToggleFavoriteProject={toggleFavoriteProject}
      />

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-semibold text-zinc-100">
            Execution Servers &amp; Projects ({ocConfig.servers.length})
          </h3>
          <div className="flex items-center gap-1.5">
            {!ocConfig.servers.some((s) => s.id === "orca") && (
              <button
                type="button"
                onClick={() =>
                  updateOcConfig({ servers: [...ocConfig.servers, { ...ORCA_DEFAULT_SERVER }] })
                }
                className="rounded-md border border-orange-500/40 bg-orange-950/30 px-2.5 py-1 text-[12px] text-orange-300 hover:bg-orange-950/50"
              >
                ＋ Add Orca (Antigravity)
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowAddServer(true)}
              className="rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[12px] text-zinc-300 hover:text-zinc-100"
            >
              ＋ Add server
            </button>
          </div>
        </div>

        <ul className="space-y-3">
          {ocConfig.servers.map((srv) => (
            <ServerNodeCard
              key={srv.id}
              srv={srv}
              isEditing={editingSrvId === srv.id}
              onToggleEdit={() => setEditingSrvId((cur) => (cur === srv.id ? null : srv.id))}
              onUpdateField={(patch) =>
                updateOcConfig({
                  servers: ocConfig.servers.map((s) => (s.id === srv.id ? { ...s, ...patch } : s)),
                })
              }
              onRemove={() => {
                if (ocConfig.servers.length <= 1) return;
                const nextServers = ocConfig.servers.filter((s) => s.id !== srv.id);
                updateOcConfig({
                  servers: nextServers,
                  defaultServerId:
                    ocConfig.defaultServerId === srv.id
                      ? nextServers[0].id
                      : ocConfig.defaultServerId,
                });
              }}
              onToggleFavoriteProject={toggleFavoriteProject}
            />
          ))}
        </ul>

        {!showAddServer ? (
          <button
            type="button"
            onClick={() => setShowAddServer(true)}
            className="w-full rounded-lg border border-dashed border-zinc-800 py-2.5 text-[12px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
          >
            ＋ Add execution server (devbox, cloud VM, or homelab)
          </button>
        ) : (
          <div className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-900/70 p-4 text-[12px]">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-200">New Execution Server</span>
              <button
                type="button"
                onClick={() => setShowAddServer(false)}
                className="text-zinc-500 hover:text-zinc-300"
              >
                Cancel
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                className={`${input} py-1.5 font-mono text-[12px]`}
                placeholder="ID slug (e.g. devbox-2)"
                value={newId}
                onChange={(e) => setNewId(e.target.value)}
              />
              <input
                className={`${input} py-1.5 text-[12px]`}
                placeholder="Display name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>
            <input
              className={`${input} py-1.5 font-mono text-[12px]`}
              placeholder="Endpoint URL (e.g. https://devbox.vyond.ts.net/api)"
              value={newEndpoint}
              onChange={(e) => setNewEndpoint(e.target.value)}
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                className={`${input} py-1.5 font-mono text-[12px]`}
                placeholder="Default dir (/workspace)"
                value={newDir}
                onChange={(e) => setNewDir(e.target.value)}
              />
              <input
                type="password"
                className={`${input} py-1.5 font-mono text-[12px]`}
                placeholder="Basic Auth password (optional)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={addServer}
                disabled={!newId.trim()}
                className="rounded bg-orange-600 px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-orange-500 disabled:opacity-40"
              >
                Save Execution Server
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-3 rounded-lg border border-zinc-800/90 bg-zinc-900/40 p-4">
        <h3 className="text-[13px] font-semibold text-zinc-100">Automation &amp; Queueing</h3>
        <div className="flex items-center justify-between gap-4 py-1">
          <div>
            <span className="text-[13px] font-medium text-zinc-200">
              Auto-run queued tasks when server connects
            </span>
            <p className="text-[12px] text-zinc-500">
              Automatically start tasks marked <code className="font-mono text-zinc-400">queue=1</code>{" "}
              when their node comes online.
            </p>
          </div>
          <button
            type="button"
            className={toggleCls(ocConfig.autoRunQueued)}
            onClick={() => updateOcConfig({ autoRunQueued: !ocConfig.autoRunQueued })}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${
                ocConfig.autoRunQueued ? "left-4.5" : "left-0.5"
              }`}
            />
          </button>
        </div>
      </div>
    </div>
  );
}
