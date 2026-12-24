import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchServerProjects,
  loadOpenCodeConfig,
  mergeRepos,
  pathToRepoLabel,
  resolveOpenCodeBase,
  resolveServer,
  saveOpenCodeConfig,
  verifyAllOpenCodeServers,
  verifyServerConnection,
  type OpenCodeConfig,
  type OpenCodeRepo,
  type OpenCodeVerifyResult,
} from "../lib/opencode";
import { saveLastWorkableTarget } from "../lib/todoist/workableTarget";
import type { AppView } from "./useOpenCodeController";

export function useOpenCodeConfig(opts: {
  token: string;
  projectId: string;
  view: AppView;
  setView: (v: AppView | ((cur: AppView) => AppView)) => void;
  ocConfig: OpenCodeConfig;
  setOcConfig: React.Dispatch<React.SetStateAction<OpenCodeConfig>>;
  syncOpenCode: (onlyServer?: string) => void;
  setOcProjectsByServer: React.Dispatch<React.SetStateAction<Record<string, OpenCodeRepo[]>>>;
  showToast: (msg: string) => void;
}) {
  const {
    token,
    projectId,
    view,
    setView,
    ocConfig,
    setOcConfig,
    syncOpenCode,
    setOcProjectsByServer,
    showToast,
  } = opts;

  const [ocVerifyById, setOcVerifyById] = useState<Record<string, OpenCodeVerifyResult>>({});
  const [ocVerifying, setOcVerifying] = useState(false);
  const [authPromptServerId, setAuthPromptServerId] = useState<string | null>(null);
  const dismissedAuthServersRef = useRef<Set<string>>(new Set());
  const verifyDebounceRef = useRef<number | null>(null);

  const runVerifyOpenCode = useCallback(
    async (override?: Partial<OpenCodeConfig>): Promise<OpenCodeVerifyResult> => {
      setOcVerifying(true);
      try {
        const all = await verifyAllOpenCodeServers(override);
        setOcVerifyById(all);
        void syncOpenCode();
        const cfg = { ...loadOpenCodeConfig(), ...override };
        const defSrv = resolveServer(cfg.defaultServerId, cfg);
        return (
          all[defSrv.id] ??
          Object.values(all)[0] ?? {
            serverId: defSrv.id,
            serverName: defSrv.name,
            ok: false,
            endpoint: resolveOpenCodeBase(defSrv.endpoint),
            sessionCount: 0,
            activeCount: 0,
            latencyMs: 0,
            checkedAt: Date.now(),
          }
        );
      } finally {
        setOcVerifying(false);
      }
    },
    [syncOpenCode],
  );

  const updateOcConfig = useCallback(
    (patch: Partial<OpenCodeConfig>) => {
      setOcConfig((cur) => {
        const nextServers = patch.servers ?? cur.servers;
        const nextDefaultId = patch.defaultServerId ?? cur.defaultServerId;
        const primary = nextServers.find((s) => s.id === nextDefaultId) ?? nextServers[0];
        const next: OpenCodeConfig = {
          ...cur,
          ...patch,
          servers: nextServers,
          defaultServerId: primary ? primary.id : nextDefaultId,
          endpoint: patch.endpoint ?? primary?.endpoint ?? cur.endpoint,
          password: patch.password ?? primary?.password ?? cur.password,
        };
        saveOpenCodeConfig(next);
        if (patch.defaultServerId && patch.defaultServerId !== cur.defaultServerId) {
          saveLastWorkableTarget({ server: next.defaultServerId });
        }
        if (verifyDebounceRef.current) window.clearTimeout(verifyDebounceRef.current);
        verifyDebounceRef.current = window.setTimeout(() => void runVerifyOpenCode(next), 400);
        return next;
      });
    },
    [runVerifyOpenCode, setOcConfig],
  );

  useEffect(() => {
    if (authPromptServerId || view === "settings") return;
    const hit = ocConfig.servers.find(
      (s) =>
        s.enabled !== false &&
        !dismissedAuthServersRef.current.has(s.id) &&
        ocVerifyById[s.id]?.error?.includes("401"),
    );
    if (hit) setAuthPromptServerId(hit.id);
  }, [ocVerifyById, ocConfig.servers, authPromptServerId, view]);

  useEffect(() => {
    if (!token || !projectId) return;
    void runVerifyOpenCode();
  }, [token, projectId, runVerifyOpenCode, ocConfig.defaultServerId]);

  const openOcSettingsOrAuth = useCallback(() => {
    const hit = ocConfig.servers.find(
      (s) => s.enabled !== false && ocVerifyById[s.id]?.error?.includes("401"),
    );
    if (hit) {
      dismissedAuthServersRef.current.delete(hit.id);
      setAuthPromptServerId(hit.id);
      return;
    }
    setView("settings");
  }, [ocConfig.servers, ocVerifyById, setView]);

  const dismissAuthPrompt = useCallback((serverId: string) => {
    dismissedAuthServersRef.current.add(serverId);
    setAuthPromptServerId(null);
  }, []);

  const saveServerPassword = useCallback(
    async (serverId: string, nextPass: string): Promise<{ ok: boolean; error?: string }> => {
      const srv = ocConfig.servers.find((s) => s.id === serverId);
      if (!srv) return { ok: false, error: "Server not found" };
      const nextServers = ocConfig.servers.map((s) =>
        s.id === srv.id ? { ...s, password: nextPass } : s,
      );
      const nextCfg: OpenCodeConfig = {
        ...ocConfig,
        servers: nextServers,
        ...(ocConfig.defaultServerId === srv.id ? { password: nextPass } : {}),
      };
      saveOpenCodeConfig(nextCfg);
      setOcConfig(nextCfg);
      const res = await verifyServerConnection({ ...srv, password: nextPass });
      if (res.ok) {
        dismissedAuthServersRef.current.delete(srv.id);
        setAuthPromptServerId(null);
        void runVerifyOpenCode(nextCfg);
        showToast(`Connected to ${srv.name}`);
        return { ok: true };
      }
      return { ok: false, error: res.error || "Failed to authenticate." };
    },
    [ocConfig, setOcConfig, runVerifyOpenCode, showToast],
  );

  const refreshProjectsForServer = useCallback(
    async (serverId: string) => {
      const srv = ocConfig.servers.find((s) => s.id === serverId);
      if (!srv) return [];
      try {
        const discovered = await fetchServerProjects(srv, true);
        setOcProjectsByServer((prev) => ({ ...prev, [serverId]: discovered }));
        showToast(`Refreshed ${discovered.length} projects on ~${serverId}`);
        return discovered;
      } catch {
        showToast(`Failed to refresh projects on ~${serverId}`);
        return [];
      }
    },
    [ocConfig.servers, setOcProjectsByServer, showToast],
  );

  const addProjectToServer = useCallback(
    (serverId: string, label: string, dir: string) => {
      const srv = ocConfig.servers.find((s) => s.id === serverId);
      const cleanDir = dir.trim();
      if (!srv || !cleanDir) return;
      const cleanLabel = label.trim() || pathToRepoLabel(cleanDir, srv.defaultDir);
      const nextRepos = [
        ...(srv.repos ?? []).filter((x) => x.dir !== cleanDir && x.label !== cleanLabel),
        { label: cleanLabel, dir: cleanDir },
      ];
      updateOcConfig({
        servers: ocConfig.servers.map((s) => (s.id === serverId ? { ...s, repos: nextRepos } : s)),
      });
      setOcProjectsByServer((prev) => ({
        ...prev,
        [serverId]: mergeRepos(prev[serverId] ?? [], [{ label: cleanLabel, dir: cleanDir }]),
      }));
      showToast(`Added "${cleanLabel}" to ~${serverId}`);
    },
    [ocConfig.servers, updateOcConfig, setOcProjectsByServer, showToast],
  );

  const syncServerProjects = useCallback(
    async (serverId: string) => {
      const srv = ocConfig.servers.find((s) => s.id === serverId);
      if (!srv) return 0;
      try {
        const discovered = await fetchServerProjects(srv, true);
        if (discovered.length === 0) {
          showToast(`No projects returned by ${srv.name}`);
          return 0;
        }
        const merged = mergeRepos(srv.repos ?? [], discovered);
        const addedCount = merged.length - (srv.repos?.length ?? 0);
        updateOcConfig({
          servers: ocConfig.servers.map((s) => (s.id === serverId ? { ...s, repos: merged } : s)),
        });
        setOcProjectsByServer((prev) => ({ ...prev, [serverId]: discovered }));
        showToast(
          `✓ Synced ${discovered.length} projects from ${srv.name} (${addedCount > 0 ? `+${addedCount} new` : "all up to date"})`,
        );
        return discovered.length;
      } catch (err) {
        showToast(`Failed to sync projects: ${String(err)}`);
        return 0;
      }
    },
    [ocConfig.servers, updateOcConfig, setOcProjectsByServer, showToast],
  );

  return {
    ocVerifyById,
    ocVerifying,
    runVerifyOpenCode,
    updateOcConfig,
    authPromptServerId,
    openOcSettingsOrAuth,
    dismissAuthPrompt,
    saveServerPassword,
    refreshProjectsForServer,
    addProjectToServer,
    syncServerProjects,
  };
}
