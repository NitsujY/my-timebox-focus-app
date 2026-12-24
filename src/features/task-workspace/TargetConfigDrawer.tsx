import { ModelSelect } from "../../components/ModelSelect";
import { RepoSelectOptions } from "../../components/RepoSelectOptions";
import { useApp } from "../../context/AppContext";
import { DEFAULT_WORKSPACE_DIR, getOpenCodeWebUrl, shortModelLabel } from "../../lib/opencode";
import type { Project, Task } from "../../lib/todoist/types";
import type { useTaskWorkspace } from "./useTaskWorkspace";

export function TargetConfigDrawer({
  task: t,
  ws,
  projects,
  onMoveProject,
}: {
  task: Task;
  ws: ReturnType<typeof useTaskWorkspace>;
  projects?: Project[];
  onMoveProject?: (t: Task, projectId: string) => void;
}) {
  const { oc } = useApp();
  const favoriteModels = oc.ocConfig.favoriteModels ?? [];
  const favoriteProjects = oc.ocConfig.favoriteProjects ?? [];
  const currentProjectName = projects?.find((p) => p.id === t.project_id)?.name;

  return (
    <div className="space-y-2.5 rounded-xl border border-zinc-800/90 bg-zinc-950/95 p-3 text-[12px] shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
          <span className="text-zinc-500">Target:</span>
          <button
            type="button"
            onClick={ws.handleSelectNoneHuman}
            className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 transition-colors ${
              !ws.server
                ? "bg-zinc-200 font-medium text-zinc-950"
                : "bg-zinc-800/70 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            None (Human)
          </button>
          {oc.ocConfig.servers.map((s) => {
            const active = ws.server === s.id;
            const online = oc.ocServerOnlineById[s.id];
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => ws.handleSelectServer(s.id)}
                className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 transition-colors ${
                  active
                    ? "bg-zinc-200 font-medium text-zinc-950"
                    : "bg-zinc-800/70 text-zinc-400 hover:text-zinc-200"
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

          {ws.server && (
            <>
              <span className="text-zinc-600">/</span>
              <div className="flex items-center gap-1">
                <select
                  value={ws.repo}
                  onChange={(e) =>
                    e.target.value === "__add_custom__"
                      ? ws.setShowCustomFolder(true)
                      : ws.handleSelectRepo(e.target.value)
                  }
                  className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-zinc-200 outline-none"
                >
                  <option value="">
                    ~ ({ws.activeSrvObj?.defaultDir || DEFAULT_WORKSPACE_DIR})
                  </option>
                  <RepoSelectOptions repos={ws.serverRepos} favoriteProjects={favoriteProjects} />
                  <option value="__add_custom__">+ Open other folder…</option>
                </select>
                <button
                  type="button"
                  disabled={ws.refreshingProjects}
                  onClick={() => void ws.refreshProjects()}
                  title="Refresh project folders from OpenCode"
                  className="rounded border border-zinc-800 bg-zinc-900/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-50"
                >
                  {ws.refreshingProjects ? "…" : "⟳"}
                </button>
              </div>
            </>
          )}
        </div>

        {ws.server && (
          <div className="flex items-center gap-1.5 font-mono text-[11px]">
            <span className="text-zinc-500">Model:</span>
            <ModelSelect
              ariaLabel="OpenCode model"
              value={ws.model}
              onChange={ws.handleModelChange}
              models={ws.serverModels}
              favoriteModels={favoriteModels}
              defaultLabel={
                ws.effectiveDefaultModel
                  ? `Default (${shortModelLabel(ws.effectiveDefaultModel, ws.serverModels)})`
                  : ws.defaultModelObj
                    ? `Default (${ws.defaultModelObj.name})`
                    : "Default model"
              }
              className="max-w-52 truncate rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-200 outline-none hover:border-zinc-700"
            />
          </div>
        )}
      </div>

      {ws.server && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-900 pt-2 font-mono text-[11px] text-zinc-400">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 truncate">
            <span className="text-zinc-600">Dir:</span>
            <span className="truncate">
              {ws.liveSession?.directory ||
                ws.serverRepos.find((r) => r.label === ws.repo)?.dir ||
                ws.activeSrvObj?.defaultDir ||
                DEFAULT_WORKSPACE_DIR}
            </span>
          </div>
          {ws.activeSid && (
            <div className="flex shrink-0 items-center gap-2">
              {getOpenCodeWebUrl(ws.activeSid, ws.activeSrvObj) && (
                <a
                  href={getOpenCodeWebUrl(ws.activeSid, ws.activeSrvObj)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-orange-400 hover:text-orange-300"
                >
                  Web ↗
                </a>
              )}
              <button
                type="button"
                onClick={() => void navigator.clipboard?.writeText(`opencode -s ${ws.activeSid}`)}
                className="text-zinc-500 hover:text-zinc-300"
              >
                {ws.activeSid.slice(0, 10)} 📋
              </button>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-zinc-900 pt-2 font-mono text-[11px]">
        {onMoveProject && projects && projects.length > 0 && !t.id.startsWith("tmp-") && (
          <label className="flex items-center gap-1.5 text-zinc-400">
            <span className="text-zinc-500">Project list:</span>
            <select
              aria-label="Move to another list"
              value={t.project_id || ""}
              onChange={(e) => e.target.value && onMoveProject(t, e.target.value)}
              className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-zinc-200 outline-none hover:border-zinc-700"
            >
              <option value="" disabled>
                {currentProjectName || "Move to project…"}
              </option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}

        {ws.effectiveJira && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-zinc-500">Jira:</span>
            <span className="inline-flex items-center gap-1 rounded border border-blue-500/40 bg-blue-950/40 px-1.5 py-0.5 text-blue-300">
              🎫 {ws.effectiveJira}
            </span>
            {ws.unlinkedJiraSession && (
              <button
                type="button"
                onClick={() => ws.linkSession(ws.unlinkedJiraSession!.id)}
                className="inline-flex items-center gap-1 rounded border border-orange-500/50 bg-orange-950/50 px-2 py-0.5 text-orange-300 hover:border-orange-400"
              >
                🔗 Link {ws.unlinkedJiraSession.id.slice(0, 10)}
              </button>
            )}
            {ws.activeSid && (
              <button
                type="button"
                disabled={ws.jiraSyncState === "syncing"}
                onClick={() => void ws.syncJiraNow()}
                className="rounded border border-blue-500/30 bg-blue-950/30 px-2 py-0.5 text-blue-300 hover:border-blue-400 disabled:opacity-50"
              >
                {ws.jiraSyncState === "syncing"
                  ? "Linking to Jira…"
                  : ws.jiraSyncState === "synced"
                    ? `✓ Linked in ${ws.effectiveJira}`
                    : ws.jiraSyncState === "error"
                      ? "⚠ Retry Jira Link"
                      : "🔗 Sync to Jira"}
              </button>
            )}
          </div>
        )}
      </div>

      {ws.showCustomFolder && (
        <div className="flex w-full items-center gap-1.5 rounded border border-zinc-800 bg-zinc-950/70 p-1.5">
          <input
            type="text"
            placeholder="Path (e.g. ~/Develop/my-project)"
            value={ws.customFolderDir}
            onChange={(e) => ws.setCustomFolderDir(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") ws.handleAddCustomFolder();
              if (e.key === "Escape") ws.setShowCustomFolder(false);
            }}
            className="flex-1 bg-transparent px-2 py-1 font-mono text-[11px] text-zinc-100 outline-none placeholder:text-zinc-600"
            autoFocus
          />
          <button
            type="button"
            onClick={ws.handleAddCustomFolder}
            className="shrink-0 rounded bg-orange-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-orange-500"
          >
            Add &amp; Select
          </button>
          <button
            type="button"
            onClick={() => ws.setShowCustomFolder(false)}
            className="shrink-0 text-[11px] text-zinc-500 hover:text-zinc-300"
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
