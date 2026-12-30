import { useState } from "react";
import { ModelSelect } from "../../components/ModelSelect";
import { useApp } from "../../context/AppContext";
import {
  DEFAULT_WORKSPACE_DIR,
  ORCA_LAUNCHER_URL,
  isFavoriteRepo,
  isOrcaBridgeServer,
  pathToRepoLabel,
  resolveOpenCodeBase,
  shortModelLabel,
  type OpenCodeServer,
} from "../../lib/opencode";
import { input } from "../../lib/styles";
import { shortRepo } from "../../lib/todoist/helpers";

export function ServerNodeCard({
  srv,
  isEditing,
  onToggleEdit,
  onUpdateField,
  onRemove,
  onToggleFavoriteProject,
}: {
  srv: OpenCodeServer;
  isEditing: boolean;
  onToggleEdit: () => void;
  onUpdateField: (patch: Partial<OpenCodeServer>) => void;
  onRemove: () => void;
  onToggleFavoriteProject: (label: string) => void;
}) {
  const { oc, showToast } = useApp();
  const [newRepoLabel, setNewRepoLabel] = useState("");
  const [newRepoDir, setNewRepoDir] = useState("");
  const [syncing, setSyncing] = useState(false);

  const vRes = oc.ocVerifyById[srv.id];
  const isOnline = oc.ocServerOnlineById[srv.id] ?? vRes?.ok ?? false;
  const isAuthError = !isOnline && vRes?.errorKind === "auth";
  const isOrca = isOrcaBridgeServer(srv);
  const isDefault = oc.ocConfig.defaultServerId === srv.id;
  const resolvedBase = resolveOpenCodeBase(srv.endpoint);
  const srvRepos = srv.repos ?? [];
  const srvModels = oc.ocModelsByServer[srv.id] ?? [];
  const favoriteProjects = oc.ocConfig.favoriteProjects ?? [];

  return (
    <li className="space-y-3 rounded-lg border border-zinc-800/90 bg-zinc-900/40 p-4 text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
              oc.ocVerifying
                ? "bg-orange-400 animate-ping"
                : isOnline
                  ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.4)]"
                  : isAuthError
                    ? "bg-amber-400"
                    : "bg-zinc-600"
            }`}
          />
          <span className="font-semibold text-zinc-100">{srv.name}</span>
          <span className="font-mono text-[12px] text-zinc-500">~{srv.id}</span>
          {isDefault ? (
            <span className="rounded border border-orange-500/30 bg-orange-950/50 px-1.5 py-0.5 font-mono text-[10px] text-orange-400">
              primary default
            </span>
          ) : (
            <button
              type="button"
              onClick={() => oc.updateOcConfig({ defaultServerId: srv.id })}
              className="rounded bg-zinc-800/80 px-2 py-0.5 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
            >
              Set primary
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5 text-[12px]">
          <span
            className={`font-mono text-[11px] ${
              vRes?.ok ? "text-emerald-400" : isAuthError ? "text-amber-400" : "text-zinc-500"
            }`}
          >
            {vRes?.ok
              ? `${vRes.latencyMs}ms · ${vRes.sessionCount} active ses`
              : isOnline
                ? "online"
                : isAuthError
                  ? "auth failed (401)"
                  : "offline"}
          </span>
          <button
            type="button"
            onClick={onToggleEdit}
            className="rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
          >
            {isEditing ? "Close" : "Edit node"}
          </button>
        </div>
      </div>

      <div className="font-mono text-[11px] text-zinc-500">
        {resolvedBase}
        {!srv.endpoint.trim() && resolvedBase === "/opencode-api" ? " (local Vite bridge)" : ""} ·{" "}
        {srv.defaultDir || DEFAULT_WORKSPACE_DIR}
      </div>

      {vRes && !vRes.ok && vRes.error && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-[11px] ${
            vRes.errorKind === "auth"
              ? "border-amber-500/30 bg-amber-950/20 text-amber-200"
              : "border-zinc-800 bg-zinc-950 text-zinc-400"
          }`}
        >
          <span className="font-mono">
            <strong className="mr-1.5">
              {vRes.errorKind === "auth"
                ? "[Auth issue]"
                : vRes.errorKind === "mixed_content"
                  ? "[Mixed content]"
                  : vRes.errorKind === "http"
                    ? "[HTTP error]"
                    : "[Connection issue]"}
            </strong>
            {vRes.errorKind === "auth"
              ? "Server is reachable, but Basic Auth password is missing or invalid."
              : vRes.error}
          </span>
          {vRes.errorKind === "auth" && !isEditing && (
            <button
              type="button"
              onClick={onToggleEdit}
              className="rounded border border-amber-500/40 bg-amber-950/40 px-2 py-0.5 text-[10.5px] font-medium text-amber-200 hover:bg-amber-900/40"
            >
              Set password
            </button>
          )}
        </div>
      )}

      {isOrca && !isOnline && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-[11.5px] text-amber-200">
          <span>Local Orca bridge is offline.</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <a
              href={ORCA_LAUNCHER_URL}
              onClick={() => {
                showToast("Launching local Orca bridge…");
                setTimeout(() => void oc.runVerifyOpenCode(), 2000);
              }}
              className="rounded bg-orange-600 px-2.5 py-1 font-medium text-white hover:bg-orange-500"
            >
              ▶ Launch Bridge
            </a>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText("npm run orca:bridge");
                showToast("Copied: npm run orca:bridge");
              }}
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-[10.5px] text-zinc-300 hover:text-zinc-100"
            >
              Copy command
            </button>
          </div>
          <span className="w-full font-mono text-[10px] text-zinc-400">
            First time? Run <code>npm run orca:install-launcher</code> once to register{" "}
            <code>tasktorun-orca://</code>.
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-zinc-800/60 bg-zinc-950/60 px-3 py-2 text-[12px]">
        <span className="text-zinc-400">Default Model for ~{srv.id}:</span>
        <ModelSelect
          ariaLabel={`Default Model for ${srv.name}`}
          value={srv.defaultModel ?? ""}
          onChange={(val) => onUpdateField({ defaultModel: val })}
          models={srvModels}
          favoriteModels={oc.ocConfig.favoriteModels ?? []}
          defaultLabel={
            oc.ocConfig.defaultModel
              ? `Inherit global (${shortModelLabel(oc.ocConfig.defaultModel)})`
              : "(Server default)"
          }
          className="max-w-xs truncate rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1 font-mono text-[11px] text-zinc-200 outline-none focus:border-zinc-700"
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-0.5 text-[11px] text-zinc-500">Projects:</span>
        <button
          type="button"
          disabled={syncing}
          onClick={async () => {
            setSyncing(true);
            try {
              await oc.syncServerProjects(srv.id);
            } finally {
              setSyncing(false);
            }
          }}
          className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] text-orange-400 hover:border-orange-500/50 disabled:opacity-50"
        >
          {syncing ? "Syncing…" : "⟳ Sync from OpenCode"}
        </button>
        {srvRepos.length === 0 ? (
          <span className="font-mono text-[11px] text-zinc-600">
            ~ ({srv.defaultDir || DEFAULT_WORKSPACE_DIR})
          </span>
        ) : (
          srvRepos.map((r) => {
            const isFav = isFavoriteRepo(r, favoriteProjects);
            return (
              <span
                key={r.label}
                title={r.dir}
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] ${
                  isFav
                    ? "border-orange-500/30 bg-orange-950/30 text-orange-200"
                    : "border-zinc-800/80 bg-zinc-950/80 text-zinc-300"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onToggleFavoriteProject(r.label)}
                  className={isFav ? "text-orange-400" : "text-zinc-600 hover:text-orange-400"}
                >
                  {isFav ? "★" : "☆"}
                </button>
                {shortRepo(r.label)}
                {isEditing && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateField({ repos: srvRepos.filter((x) => x.label !== r.label) })
                    }
                    className="ml-0.5 text-zinc-500 hover:text-red-400"
                  >
                    ×
                  </button>
                )}
              </span>
            );
          })
        )}
      </div>

      {isEditing && (
        <div className="space-y-3 border-t border-zinc-800/80 pt-3 text-[12px]">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] text-zinc-500">
                Endpoint URL (empty = local OpenCode)
              </label>
              <input
                className={`${input} py-1.5 font-mono text-[12px]`}
                placeholder="http://127.0.0.1:49374 or https://your-server"
                value={srv.endpoint}
                onChange={(e) => onUpdateField({ endpoint: e.target.value.trim() })}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-500">Default Workspace Path</label>
              <input
                className={`${input} py-1.5 font-mono text-[12px]`}
                placeholder={DEFAULT_WORKSPACE_DIR}
                value={srv.defaultDir ?? DEFAULT_WORKSPACE_DIR}
                onChange={(e) =>
                  onUpdateField({ defaultDir: e.target.value.trim() || DEFAULT_WORKSPACE_DIR })
                }
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-zinc-500">
              Basic Auth Password (optional)
            </label>
            <input
              type="password"
              className={`${input} py-1.5 font-mono text-[12px]`}
              placeholder="Paste password from ~/.config/opencode/service.json"
              value={srv.password ?? ""}
              onChange={(e) => onUpdateField({ password: e.target.value.trim() })}
            />
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded border border-zinc-800/80 bg-zinc-950/70 px-2.5 py-1.5 font-mono text-[10.5px] text-zinc-400">
              <span className="truncate">
                jq -r &apos;.password&apos; ~/.config/opencode/service.json | pbcopy
              </span>
              <button
                type="button"
                onClick={() => {
                  const cmd = "jq -r '.password' ~/.config/opencode/service.json | pbcopy";
                  void navigator.clipboard?.writeText(cmd);
                  showToast("Copied password command");
                }}
                className="shrink-0 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:text-zinc-100"
              >
                Copy
              </button>
            </div>
            <p className="mt-1 text-[10.5px] text-zinc-500">
              For standalone <code className="font-mono text-zinc-400">opencode serve</code>, check
              the printed password or your <code className="font-mono text-zinc-400">OPENCODE_PASSWORD</code> env var.
            </p>
          </div>

          <div className="space-y-1.5 pt-1">
            <label className="block text-[11px] text-zinc-500">
              Add project / repo to ~{srv.id}
            </label>
            <div className="flex gap-1.5">
              <input
                value={newRepoLabel}
                onChange={(e) => setNewRepoLabel(e.target.value)}
                placeholder="Name (e.g. vyond/devops)"
                className="w-36 rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-[12px] text-zinc-200 outline-none placeholder:text-zinc-600"
              />
              <input
                value={newRepoDir}
                onChange={(e) => setNewRepoDir(e.target.value)}
                placeholder={`Path (e.g. ${srv.defaultDir || "/workspace"}/devops)`}
                className="min-w-0 flex-1 rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-[12px] text-zinc-200 outline-none placeholder:text-zinc-600"
              />
              <button
                type="button"
                onClick={() => {
                  const rawDir = newRepoDir.trim();
                  const srvRoot = srv.defaultDir || "/workspace";
                  const dir = rawDir.startsWith("~/")
                    ? `${srvRoot.replace(/\/+$/, "")}/${rawDir.slice(2)}`
                    : rawDir;
                  if (!dir) return;
                  const lbl = newRepoLabel.trim() || pathToRepoLabel(dir, srvRoot);
                  onUpdateField({
                    repos: [
                      ...srvRepos.filter((x) => x.label !== lbl && x.dir !== dir),
                      { label: lbl, dir },
                    ],
                  });
                  setNewRepoLabel("");
                  setNewRepoDir("");
                }}
                className="shrink-0 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[12px] text-zinc-200 hover:bg-zinc-700"
              >
                ＋ Add
              </button>
            </div>
          </div>

          {oc.ocConfig.servers.length > 1 && (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={onRemove}
                className="text-[12px] text-red-400 hover:text-red-300"
              >
                Remove server
              </button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}
