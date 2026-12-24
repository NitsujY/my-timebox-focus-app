import { useState } from "react";
import { ModelSelect } from "../../components/ModelSelect";
import { RepoSelectOptions } from "../../components/RepoSelectOptions";
import { useApp } from "../../context/AppContext";
import {
  DEFAULT_WORKSPACE_DIR,
  KNOWN_REPOS,
  mergeRepos,
  pathToRepoLabel,
  shortModelLabel,
  type OpenCodeModelOption,
  type OpenCodeRepo,
  type OpenCodeServer,
} from "../../lib/opencode";

export function ComposerTargetBar({
  effectiveServerId,
  effectiveRepo,
  pickedModel,
  activeSrvObj,
  serverRepos,
  serverModels,
  defaultModelObj,
  effectiveDefaultModel,
  isAgentComposer,
  isSlashMenuOpen,
  onSelectHuman,
  onSelectServer,
  onSelectRepo,
  onSelectModel,
  onToggleSlash,
}: {
  effectiveServerId: string;
  effectiveRepo: string;
  pickedModel: string;
  activeSrvObj?: OpenCodeServer;
  serverRepos: OpenCodeRepo[];
  serverModels: OpenCodeModelOption[];
  defaultModelObj?: OpenCodeModelOption;
  effectiveDefaultModel: string;
  isAgentComposer: boolean;
  isSlashMenuOpen: boolean;
  onSelectHuman: () => void;
  onSelectServer: (s: OpenCodeServer, nextRepos: OpenCodeRepo[]) => void;
  onSelectRepo: (repo: string) => void;
  onSelectModel: (model: string) => void;
  onToggleSlash: () => void;
}) {
  const { oc } = useApp();
  const [showCustomFolder, setShowCustomFolder] = useState(false);
  const [customFolderDir, setCustomFolderDir] = useState("");
  const [refreshingProjects, setRefreshingProjects] = useState(false);

  const ocServers = oc.ocConfig.servers;
  const defaultServerId = oc.ocConfig.defaultServerId;
  const favoriteModels = oc.ocConfig.favoriteModels ?? [];
  const favoriteProjects = oc.ocConfig.favoriteProjects ?? [];

  const handleAddCustomFolder = () => {
    const rawDir = customFolderDir.trim();
    if (!rawDir) return;
    const srvRoot = activeSrvObj?.defaultDir || DEFAULT_WORKSPACE_DIR;
    const resolvedDir = rawDir.startsWith("~/")
      ? `${srvRoot.replace(/\/+$/, "")}/${rawDir.slice(2)}`
      : rawDir;
    const label = pathToRepoLabel(resolvedDir, srvRoot);
    const targetSrvId = effectiveServerId || defaultServerId || ocServers[0]?.id || "local";
    oc.addProjectToServer(targetSrvId, label, resolvedDir);
    onSelectRepo(label);
    setCustomFolderDir("");
    setShowCustomFolder(false);
  };

  return (
    <div className="space-y-2 border-t border-zinc-800/70 px-3 py-2 text-[12px]">
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={onSelectHuman}
          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10.5px] transition-colors ${
            !effectiveServerId
              ? "bg-zinc-200 font-medium text-zinc-950"
              : "bg-zinc-800/70 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          }`}
        >
          Human
        </button>
        {ocServers.map((s) => {
          const active = effectiveServerId === s.id;
          const online = oc.ocServerOnlineById[s.id];
          return (
            <button
              key={s.id}
              type="button"
              onClick={() =>
                onSelectServer(
                  s,
                  mergeRepos(s.repos?.length ? s.repos : KNOWN_REPOS, oc.ocProjectsByServer[s.id] ?? []),
                )
              }
              className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 font-mono text-[10.5px] transition-colors ${
                active
                  ? "bg-zinc-200 font-medium text-zinc-950"
                  : "bg-zinc-800/70 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  online ? (active ? "bg-orange-600" : "bg-orange-500") : "bg-zinc-600"
                }`}
              />
              <span>{s.id}</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-1.5">
        <select
          aria-label="Project repository"
          value={effectiveRepo}
          onChange={(e) => {
            if (e.target.value === "__add_custom__") return setShowCustomFolder(true);
            setShowCustomFolder(false);
            onSelectRepo(e.target.value);
          }}
          className="min-w-0 flex-1 rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-200 outline-none hover:border-zinc-700 focus:border-orange-500/70"
        >
          <option value="">~ ({activeSrvObj?.defaultDir || DEFAULT_WORKSPACE_DIR})</option>
          <RepoSelectOptions repos={serverRepos} favoriteProjects={favoriteProjects} />
          <option value="__add_custom__">+ Open other folder…</option>
        </select>

        <button
          type="button"
          disabled={refreshingProjects}
          onClick={async () => {
            setRefreshingProjects(true);
            try {
              await oc.refreshProjectsForServer(effectiveServerId || defaultServerId);
            } finally {
              setRefreshingProjects(false);
            }
          }}
          title="Refresh projects from OpenCode"
          className="shrink-0 rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-50"
        >
          {refreshingProjects ? "…" : "⟳"}
        </button>

        {isAgentComposer && (
          <button
            type="button"
            onClick={onToggleSlash}
            title="Browse /commands, skills, and tools"
            aria-label="Slash commands and skills"
            className={`shrink-0 rounded border px-2 py-1 font-mono text-[10.5px] transition-colors ${
              isSlashMenuOpen
                ? "border-orange-500/60 bg-orange-950/50 text-orange-300"
                : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
            }`}
          >
            /
          </button>
        )}
      </div>

      {showCustomFolder && (
        <div className="flex w-full items-center gap-1.5 rounded border border-zinc-800 bg-zinc-950/80 p-1.5">
          <input
            type="text"
            placeholder="Path (e.g. ~/Develop/my-project)"
            value={customFolderDir}
            onChange={(e) => setCustomFolderDir(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddCustomFolder();
              }
              if (e.key === "Escape") setShowCustomFolder(false);
            }}
            className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-orange-500"
            autoFocus
          />
          <button
            type="button"
            onClick={handleAddCustomFolder}
            className="shrink-0 rounded bg-orange-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-orange-500"
          >
            Add
          </button>
          <button
            type="button"
            onClick={() => setShowCustomFolder(false)}
            className="shrink-0 px-1 text-[11px] text-zinc-500 hover:text-zinc-300"
          >
            ×
          </button>
        </div>
      )}

      {effectiveServerId && (
        <div className="flex items-center gap-2 pt-0.5">
          <span className="w-11 shrink-0 font-mono text-[10.5px] text-zinc-500">Model</span>
          <ModelSelect
            ariaLabel="OpenCode model"
            value={pickedModel}
            onChange={onSelectModel}
            models={serverModels}
            favoriteModels={favoriteModels}
            defaultLabel={
              effectiveDefaultModel
                ? `Default (${shortModelLabel(effectiveDefaultModel, serverModels)})`
                : defaultModelObj
                  ? `Default (${defaultModelObj.name})`
                  : "Default model"
            }
            wrapperClassName="flex min-w-0 flex-1 items-center gap-1"
            className="min-w-0 flex-1 truncate rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-200 outline-none hover:border-zinc-700 focus:border-orange-500/70"
          />
        </div>
      )}
    </div>
  );
}
