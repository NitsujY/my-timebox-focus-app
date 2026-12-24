import { useMemo, useState } from "react";
import { useApp } from "../../context/AppContext";
import {
  isFavoriteRepo,
  pathToRepoLabel,
  type OpenCodeModelOption,
  type OpenCodeRepo,
} from "../../lib/opencode";
import { shortRepo } from "../../lib/todoist/helpers";

export function FavoritesSettingsCards({
  allDiscoveredModels,
  onToggleFavoriteProject,
}: {
  allDiscoveredModels: OpenCodeModelOption[];
  onToggleFavoriteProject: (labelOrDir: string) => void;
}) {
  const { oc } = useApp();
  const { ocConfig, updateOcConfig } = oc;
  const [favModelQuery, setFavModelQuery] = useState("");
  const [favProjectQuery, setFavProjectQuery] = useState("");
  const [newFavProjLabel, setNewFavProjLabel] = useState("");
  const [newFavProjDir, setNewFavProjDir] = useState("");

  const favoriteModels = ocConfig.favoriteModels ?? [];
  const favoriteProjects = ocConfig.favoriteProjects ?? [];

  const allKnownProjects = useMemo(() => {
    const map = new Map<string, OpenCodeRepo>();
    for (const srv of ocConfig.servers) {
      for (const r of [...(srv.repos ?? []), ...(oc.ocProjectsByServer[srv.id] ?? [])]) {
        if (!r?.label) continue;
        const key = r.label.trim().toLowerCase();
        if (!map.has(key)) map.set(key, r);
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      shortRepo(a.label).localeCompare(shortRepo(b.label)),
    );
  }, [ocConfig.servers, oc.ocProjectsByServer]);

  const handleAddFavoriteProject = () => {
    const rawLabel = newFavProjLabel.trim();
    const rawDir = newFavProjDir.trim();
    if (!rawLabel && !rawDir) return;
    const label = rawLabel || pathToRepoLabel(rawDir);
    const norm = label.toLowerCase();
    const nextFavs = favoriteProjects.some((f) => f.trim().toLowerCase() === norm)
      ? favoriteProjects
      : [...favoriteProjects, label];
    if (rawDir) {
      const targetSrvId = ocConfig.defaultServerId || ocConfig.servers[0]?.id;
      const nextServers = ocConfig.servers.map((srv) => {
        if (srv.id !== targetSrvId) return srv;
        const existing = srv.repos ?? [];
        const hasRepo = existing.some(
          (r) =>
            r.label.toLowerCase() === norm ||
            r.dir.replace(/\/+$/, "") === rawDir.replace(/\/+$/, ""),
        );
        return hasRepo ? srv : { ...srv, repos: [{ label, dir: rawDir }, ...existing] };
      });
      updateOcConfig({ favoriteProjects: nextFavs, servers: nextServers });
    } else {
      updateOcConfig({ favoriteProjects: nextFavs });
    }
    setNewFavProjLabel("");
    setNewFavProjDir("");
  };

  return (
    <>
      <div className="space-y-3 rounded-lg border border-zinc-800/90 bg-zinc-900/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-[13px] font-semibold text-zinc-100">Favorite Models</h3>
            <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
              {favoriteModels.length} selected
            </span>
          </div>
          {favoriteModels.length > 0 && (
            <button
              type="button"
              onClick={() => updateOcConfig({ favoriteModels: [] })}
              className="rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200"
            >
              Clear all
            </button>
          )}
        </div>
        {favoriteModels.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {favoriteModels.map((key) => {
              const found = allDiscoveredModels.find((m) => m.key === key);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() =>
                    updateOcConfig({ favoriteModels: favoriteModels.filter((k) => k !== key) })
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-orange-500/30 bg-orange-950/30 px-2 py-0.5 font-mono text-[11px] text-orange-300"
                >
                  ★ {found ? `${found.name} (${found.providerID})` : key} ×
                </button>
              );
            })}
          </div>
        )}
        {allDiscoveredModels.length > 0 ? (
          <div className="space-y-2">
            <input
              type="text"
              value={favModelQuery}
              onChange={(e) => setFavModelQuery(e.target.value)}
              placeholder="Filter models by name or provider…"
              className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-[11.5px] text-zinc-200 outline-none placeholder:text-zinc-600"
            />
            <div className="max-h-48 divide-y divide-zinc-800/50 overflow-y-auto rounded-md border border-zinc-800/80 bg-zinc-950/60">
              {allDiscoveredModels
                .filter((m) => {
                  const q = favModelQuery.trim().toLowerCase();
                  return (
                    !q ||
                    m.name.toLowerCase().includes(q) ||
                    m.providerID.toLowerCase().includes(q) ||
                    m.key.toLowerCase().includes(q)
                  );
                })
                .map((m) => {
                  const isFav = favoriteModels.includes(m.key);
                  return (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() =>
                        updateOcConfig({
                          favoriteModels: isFav
                            ? favoriteModels.filter((k) => k !== m.key)
                            : [...favoriteModels, m.key],
                        })
                      }
                      className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left font-mono text-[11.5px] ${
                        isFav ? "bg-orange-950/20 text-orange-200" : "text-zinc-300 hover:bg-zinc-900"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className={isFav ? "text-orange-400" : "text-zinc-600"}>
                          {isFav ? "★" : "☆"}
                        </span>
                        <span className="truncate">{m.name}</span>
                      </span>
                      <span className="shrink-0 text-[10.5px] text-zinc-500">{m.providerID}</span>
                    </button>
                  );
                })}
            </div>
          </div>
        ) : (
          <p className="font-mono text-[11px] text-zinc-500">
            Connect an OpenCode server to load available models.
          </p>
        )}
      </div>

      <div className="space-y-3 rounded-lg border border-zinc-800/90 bg-zinc-900/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-[13px] font-semibold text-zinc-100">Favorite Projects</h3>
            <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
              {favoriteProjects.length} pinned
            </span>
          </div>
          {favoriteProjects.length > 0 && (
            <button
              type="button"
              onClick={() => updateOcConfig({ favoriteProjects: [] })}
              className="rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200"
            >
              Clear all
            </button>
          )}
        </div>
        {favoriteProjects.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {favoriteProjects.map((fav) => (
              <button
                key={fav}
                type="button"
                onClick={() => onToggleFavoriteProject(fav)}
                className="inline-flex items-center gap-1 rounded-md border border-orange-500/30 bg-orange-950/30 px-2 py-0.5 font-mono text-[11px] text-orange-300"
              >
                ★ {shortRepo(fav)} ×
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="text"
            value={newFavProjLabel}
            onChange={(e) => setNewFavProjLabel(e.target.value)}
            placeholder="Project name (e.g. my-app)"
            className="min-w-[140px] flex-1 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-[11.5px] text-zinc-200 outline-none placeholder:text-zinc-600"
          />
          <input
            type="text"
            value={newFavProjDir}
            onChange={(e) => setNewFavProjDir(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAddFavoriteProject()}
            placeholder="Path (optional, e.g. ~/Develop/my-app)"
            className="min-w-[180px] flex-1 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-[11.5px] text-zinc-200 outline-none placeholder:text-zinc-600"
          />
          <button
            type="button"
            disabled={!newFavProjLabel.trim() && !newFavProjDir.trim()}
            onClick={handleAddFavoriteProject}
            className="shrink-0 rounded-md border border-orange-500/40 bg-orange-950/40 px-2.5 py-1.5 font-mono text-[11px] text-orange-300 disabled:opacity-40"
          >
            ＋ Pin project
          </button>
        </div>
        {allKnownProjects.length > 0 && (
          <div className="space-y-2">
            <input
              type="text"
              value={favProjectQuery}
              onChange={(e) => setFavProjectQuery(e.target.value)}
              placeholder="Filter projects by name or path…"
              className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-[11.5px] text-zinc-200 outline-none placeholder:text-zinc-600"
            />
            <div className="max-h-48 divide-y divide-zinc-800/50 overflow-y-auto rounded-md border border-zinc-800/80 bg-zinc-950/60">
              {allKnownProjects
                .filter((p) => {
                  const q = favProjectQuery.trim().toLowerCase();
                  return !q || p.label.toLowerCase().includes(q) || p.dir.toLowerCase().includes(q);
                })
                .map((p) => {
                  const isFav = isFavoriteRepo(p, favoriteProjects);
                  return (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => onToggleFavoriteProject(p.label)}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left font-mono text-[11.5px] ${
                        isFav ? "bg-orange-950/20 text-orange-200" : "text-zinc-300 hover:bg-zinc-900"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className={isFav ? "text-orange-400" : "text-zinc-600"}>
                          {isFav ? "★" : "☆"}
                        </span>
                        <span className="truncate">{shortRepo(p.label)}</span>
                      </span>
                      <span className="max-w-[55%] truncate text-[10.5px] text-zinc-500">
                        {p.dir}
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
