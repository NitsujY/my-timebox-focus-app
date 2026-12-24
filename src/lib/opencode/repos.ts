import { openCodeClient, resolveServer } from "./config.ts";
import { DEFAULT_WORKSPACE_DIR, KNOWN_REPOS } from "./defaults.ts";
import type { OpenCodeConfig, OpenCodeRepo, OpenCodeServer } from "./types.ts";

const serverProjectsCache = new Map<string, { fetchedAt: number; projects: OpenCodeRepo[] }>();

export function getServerRepos(serverId?: string, cfg?: OpenCodeConfig): OpenCodeRepo[] {
  const srv = resolveServer(serverId, cfg);
  return srv.repos && srv.repos.length > 0 ? srv.repos : KNOWN_REPOS;
}

export function dirToShortRepo(dir?: string, extraRepos: OpenCodeRepo[] = []): string {
  if (!dir || dir === DEFAULT_WORKSPACE_DIR) return "";
  const hit =
    extraRepos.find((r) => dir === r.dir || dir.startsWith(r.dir + "/")) ??
    KNOWN_REPOS.find((r) => dir === r.dir || dir.startsWith(r.dir + "/"));
  if (hit) return hit.label.replace(/^vyond\//, "").replace(/^homelab\//, "");
  const parts = dir.replace(/\/$/, "").split("/");
  return parts.slice(-2).join("/");
}

export function pathToRepoLabel(dir: string, defaultDir = DEFAULT_WORKSPACE_DIR): string {
  const clean = dir.replace(/\/+$/, "");
  const known = KNOWN_REPOS.find((r) => r.dir === clean);
  if (known) return known.label;
  if (clean.includes("/Develop/vyond/")) return "vyond/" + clean.split("/Develop/vyond/")[1];
  if (clean.includes("/vyond/")) return "vyond/" + clean.split("/vyond/")[1];
  const def = defaultDir.replace(/\/+$/, "");
  if (clean === def) return "~";
  if (clean.startsWith(def + "/")) {
    const rel = clean.slice(def.length + 1);
    return rel.startsWith("Develop/") ? rel.slice("Develop/".length) : rel;
  }
  const parts = clean.split("/").filter(Boolean);
  if (parts.length === 0) return "~";
  return parts.length >= 2 ? parts.slice(-2).join("/") : parts[0];
}

export function isFavoriteRepo(
  repo: Pick<OpenCodeRepo, "label" | "dir">,
  favoriteProjects: string[] = [],
): boolean {
  if (favoriteProjects.length === 0) return false;
  const normLabel = repo.label.trim().toLowerCase();
  const normDir = repo.dir.trim().replace(/\/+$/, "").toLowerCase();
  return favoriteProjects.some((f) => {
    const nf = f.trim().replace(/\/+$/, "").toLowerCase();
    return nf === normLabel || (Boolean(normDir) && nf === normDir);
  });
}

export function partitionReposByFavorite(
  repos: OpenCodeRepo[],
  favoriteProjects: string[] = [],
): { favorites: OpenCodeRepo[]; others: OpenCodeRepo[] } {
  if (favoriteProjects.length === 0) return { favorites: [], others: repos };
  const order = new Map<string, number>();
  favoriteProjects.forEach((f, idx) => {
    const nf = f.trim().replace(/\/+$/, "").toLowerCase();
    if (nf && !order.has(nf)) order.set(nf, idx);
  });
  const favorites: OpenCodeRepo[] = [];
  const others: OpenCodeRepo[] = [];
  for (const r of repos) {
    const normLabel = r.label.trim().toLowerCase();
    const normDir = r.dir.trim().replace(/\/+$/, "").toLowerCase();
    if (order.has(normLabel) || (normDir && order.has(normDir))) {
      favorites.push(r);
    } else {
      others.push(r);
    }
  }
  favorites.sort((a, b) => {
    const ia =
      order.get(a.label.trim().toLowerCase()) ??
      order.get(a.dir.trim().replace(/\/+$/, "").toLowerCase()) ??
      9999;
    const ib =
      order.get(b.label.trim().toLowerCase()) ??
      order.get(b.dir.trim().replace(/\/+$/, "").toLowerCase()) ??
      9999;
    return ia - ib;
  });
  return { favorites, others };
}

export function mergeRepos(
  savedRepos: OpenCodeRepo[] = [],
  discoveredRepos: OpenCodeRepo[] = [],
): OpenCodeRepo[] {
  const byDir = new Map<string, OpenCodeRepo>();
  for (const r of savedRepos) {
    if (r && r.dir) byDir.set(r.dir.replace(/\/+$/, ""), r);
  }
  for (const r of discoveredRepos) {
    if (!r || !r.dir) continue;
    const key = r.dir.replace(/\/+$/, "");
    if (!byDir.has(key)) byDir.set(key, r);
  }
  return Array.from(byDir.values());
}

export function resolveRepoDir(
  repoToken?: string,
  serverId?: string,
  extraRepos: OpenCodeRepo[] = [],
): string {
  const srv = resolveServer(serverId);
  const srvRoot = srv.defaultDir?.trim() || DEFAULT_WORKSPACE_DIR;
  if (!repoToken || !repoToken.trim()) return srvRoot;
  if (repoToken.startsWith("/")) return repoToken;
  if (repoToken.startsWith("~/")) {
    return `${srvRoot.replace(/\/+$/, "")}/${repoToken.slice(2)}`;
  }
  const clean = repoToken.replace(/^@/, "").toLowerCase();
  const cachedDiscovered = serverProjectsCache.get(srv.id)?.projects ?? [];
  const srvRepos = mergeRepos(getServerRepos(srv.id), mergeRepos(extraRepos, cachedDiscovered));
  const matches = (r: OpenCodeRepo) =>
    r.label.toLowerCase() === clean ||
    r.label.toLowerCase().endsWith(`/${clean}`) ||
    r.dir.toLowerCase().endsWith(`/${clean}`);
  const candidates = [...srvRepos.filter(matches), ...KNOWN_REPOS.filter(matches)];
  const hit = candidates.find((r) => r.dir.includes("/Develop/")) ?? candidates[0];
  if (hit) {
    if (srvRoot !== DEFAULT_WORKSPACE_DIR && hit.dir.startsWith(DEFAULT_WORKSPACE_DIR)) {
      return hit.dir.replace(DEFAULT_WORKSPACE_DIR, srvRoot.replace(/\/+$/, ""));
    }
    return hit.dir;
  }
  return `${srvRoot.replace(/\/+$/, "")}/${clean}`;
}

export async function fetchServerProjects(
  srv: OpenCodeServer,
  force = false,
  signal?: AbortSignal,
): Promise<OpenCodeRepo[]> {
  const cached = serverProjectsCache.get(srv.id);
  if (!force && cached && Date.now() - cached.fetchedAt < 60_000) {
    return cached.projects;
  }
  try {
    const list = await openCodeClient(srv).project.list(undefined, { signal });
    if (!Array.isArray(list)) return cached?.projects ?? [];

    const defaultWorkspace = srv.defaultDir?.trim() || DEFAULT_WORKSPACE_DIR;
    const byLabel = new Map<string, { repo: OpenCodeRepo; score: number }>();
    for (const p of list) {
      if (!p || typeof p.canonical !== "string") continue;
      const dir = p.canonical.replace(/\/+$/, "");
      if (!dir || dir === "/tmp" || dir.startsWith("/private/var")) continue;
      const label = pathToRepoLabel(dir, defaultWorkspace);
      const score = (dir.includes("/Develop/") ? 2 : 0) + (p.vcs ? 1 : 0);
      const prev = byLabel.get(label);
      if (!prev || score > prev.score) {
        byLabel.set(label, { repo: { label, dir }, score });
      }
    }
    const repos = Array.from(byLabel.values())
      .map((e) => e.repo)
      .sort((a, b) => a.label.localeCompare(b.label));
    serverProjectsCache.set(srv.id, { fetchedAt: Date.now(), projects: repos });
    return repos;
  } catch {
    return cached?.projects ?? [];
  }
}
