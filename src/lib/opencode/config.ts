import { clientForEndpoint, OpenCodeHttpError, unwrapClientError } from "./client.ts";
import { DEFAULT_OC_CONFIG, DEFAULT_SERVERS, KNOWN_REPOS } from "./defaults.ts";
import type { OpenCodeConfig, OpenCodeServer, OpenCodeVerifyResult } from "./types.ts";

const OC_CFG_KEY = "tb_oc_config";

export function loadOpenCodeConfig(): OpenCodeConfig {
  try {
    const raw = localStorage.getItem(OC_CFG_KEY);
    if (!raw) return { ...DEFAULT_OC_CONFIG, servers: [...DEFAULT_SERVERS] };
    const parsed = JSON.parse(raw) as Partial<OpenCodeConfig>;
    let servers: OpenCodeServer[];
    if (Array.isArray(parsed.servers) && parsed.servers.length > 0) {
      const mapped = parsed.servers.map((s) => {
        const preset = DEFAULT_SERVERS.find((d) => d.id === s.id);
        const isLegacyHomelabSample =
          s.id === "homelab" && s.endpoint === "https://homelab.tailnet.ts.net/api";
        const isUnconfiguredSample =
          s.id === "devbox" && s.endpoint === "https://devbox.vyond.ts.net/api";
        return {
          ...preset,
          ...s,
          password: s.password ? s.password : (preset?.password ?? ""),
          endpoint: isLegacyHomelabSample ? "http://opencode:4096/api" : s.endpoint,
          enabled: isUnconfiguredSample
            ? false
            : isLegacyHomelabSample
              ? true
              : (s.enabled ?? preset?.enabled ?? true),
          defaultModel: s.defaultModel ?? preset?.defaultModel ?? "",
          repos: s.repos && s.repos.length > 0 ? s.repos : (preset?.repos ?? KNOWN_REPOS),
        };
      });
      servers =
        mapped.length === 1 && mapped[0].id === "local"
          ? [mapped[0], ...DEFAULT_SERVERS.slice(1)]
          : mapped;
    } else {
      servers = [
        {
          ...DEFAULT_SERVERS[0],
          endpoint: parsed.endpoint ?? "",
          password: parsed.password || DEFAULT_SERVERS[0].password || "",
        },
        ...DEFAULT_SERVERS.slice(1),
      ];
    }
    const defaultServerId =
      parsed.defaultServerId && servers.some((s) => s.id === parsed.defaultServerId)
        ? parsed.defaultServerId
        : servers[0].id;
    const primary = servers.find((s) => s.id === defaultServerId) ?? servers[0];
    return {
      endpoint: primary.endpoint ?? "",
      password: primary.password ?? "",
      autoRunQueued: parsed.autoRunQueued ?? true,
      defaultServerId,
      defaultModel: parsed.defaultModel ?? "",
      favoriteModels: Array.isArray(parsed.favoriteModels)
        ? parsed.favoriteModels.filter((x): x is string => typeof x === "string")
        : [],
      favoriteProjects: Array.isArray(parsed.favoriteProjects)
        ? parsed.favoriteProjects.filter((x): x is string => typeof x === "string")
        : [],
      servers,
    };
  } catch {
    return { ...DEFAULT_OC_CONFIG, servers: [...DEFAULT_SERVERS] };
  }
}

export function saveOpenCodeConfig(cfg: OpenCodeConfig): void {
  try {
    localStorage.setItem(OC_CFG_KEY, JSON.stringify(cfg));
  } catch {
    /* ignore quota errors */
  }
}

export function resolveServer(serverId?: string, cfg?: OpenCodeConfig): OpenCodeServer {
  const effective = cfg ?? loadOpenCodeConfig();
  const list = effective.servers.length > 0 ? effective.servers : DEFAULT_SERVERS;
  if (serverId?.trim()) {
    const clean = serverId.trim().replace(/^~/, "").toLowerCase();
    const hit = list.find(
      (s) => s.id.toLowerCase() === clean || s.name.toLowerCase() === clean,
    );
    if (hit) return hit;
  }
  return list.find((s) => s.id === effective.defaultServerId) ?? list[0];
}

export function isLocalLoopbackHttp(url: string): boolean {
  try {
    const u = new URL(url);
    return (
      u.protocol === "http:" &&
      (u.hostname === "127.0.0.1" ||
        u.hostname === "localhost" ||
        u.hostname === "::1" ||
        u.hostname === "[::1]")
    );
  } catch {
    return false;
  }
}

export function isOrcaBridgeServer(srv: Pick<OpenCodeServer, "id" | "endpoint">): boolean {
  const ep = (srv.endpoint || "").toLowerCase();
  return srv.id.toLowerCase() === "orca" || ep.includes(":49375") || ep.includes("/orca-api");
}

export function isHomelabEndpoint(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes("opencode:4096") ||
    lower.includes("192.168.50.74") ||
    lower.includes("100.107.128.96") ||
    lower.includes("opencode-homelab") ||
    lower.includes("homelab.tailnet.ts.net") ||
    lower.includes("/opencode-homelab-api")
  );
}

export function resolveOpenCodeBase(rawEndpoint?: string): string {
  const clean = (rawEndpoint ?? loadOpenCodeConfig().endpoint).trim().replace(/\/+$/, "");
  const staticHttps =
    typeof window !== "undefined" &&
    window.location.protocol === "https:" &&
    !["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);

  if (!clean || clean === "/opencode-api") {
    return staticHttps ? "http://127.0.0.1:49374/api" : "/opencode-api";
  }
  if (staticHttps && clean === "/opencode-homelab-api") {
    return "https://opencode-homelab.taila12039.ts.net/api";
  }
  if (staticHttps && clean === "/orca-api") {
    return "http://127.0.0.1:49375/api";
  }

  if (typeof window !== "undefined" && isHomelabEndpoint(clean) && clean.startsWith("http://")) {
    const isLocalVite =
      (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") &&
      (window.location.port === "5173" || window.location.port === "4173");
    if (isLocalVite) return "/opencode-homelab-api";
    if (window.location.protocol === "https:") {
      return "https://opencode-homelab.taila12039.ts.net/api";
    }
  }

  if (
    clean.endsWith("/opencode-api") ||
    clean.endsWith("/opencode-homelab-api") ||
    clean.endsWith("/orca-api") ||
    clean.endsWith("/api")
  ) {
    return clean;
  }
  try {
    const u = new URL(clean);
    if (u.pathname === "" || u.pathname === "/") {
      if (u.port === "5173" || u.port === "4173") return `${clean}/opencode-api`;
      return `${clean}/api`;
    }
  } catch {
    /* relative path */
  }
  return clean;
}

export function openCodeClient(srv: OpenCodeServer) {
  return clientForEndpoint(srv.id, resolveOpenCodeBase(srv.endpoint), srv.password?.trim());
}

export function getOpenCodeWebUrl(sessionID?: string, srv?: OpenCodeServer): string | null {
  const s = srv ?? resolveServer();
  const base = resolveOpenCodeBase(s.endpoint);
  let root = "";
  if (base === "/opencode-api" || isLocalLoopbackHttp(base)) {
    root = "http://127.0.0.1:49374";
  } else if (base.endsWith("/opencode-api")) {
    root = base.slice(0, -"/opencode-api".length);
  } else if (base.endsWith("/api")) {
    root = base.slice(0, -4);
  } else {
    root = base;
  }
  if (!root) return null;
  return sessionID ? `${root}/session/${sessionID}` : root;
}

export async function verifyServerConnection(srv: OpenCodeServer): Promise<OpenCodeVerifyResult> {
  const base = resolveOpenCodeBase(srv.endpoint);
  const start = performance.now();

  if (
    typeof window !== "undefined" &&
    window.location.protocol === "https:" &&
    base.startsWith("http://") &&
    !isLocalLoopbackHttp(base)
  ) {
    return {
      serverId: srv.id,
      serverName: srv.name,
      ok: false,
      endpoint: base,
      sessionCount: 0,
      activeCount: 0,
      latencyMs: 0,
      error:
        "Blocked by browser Mixed Content (non-loopback HTTP endpoint requires https:// e.g. Tailscale Serve / Cloudflare Tunnel, or open app via http://).",
      errorKind: "mixed_content",
      checkedAt: Date.now(),
    };
  }

  try {
    const client = openCodeClient(srv);
    const options = { signal: AbortSignal.timeout(8000) };
    const [sessions, active] = await Promise.all([
      client.session.list({ limit: 30, order: "desc" }, options),
      client.session.active(options),
    ]);
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    return {
      serverId: srv.id,
      serverName: srv.name,
      ok: true,
      endpoint: base,
      sessionCount: sessions.data.length,
      activeCount: Object.keys(active).length,
      latencyMs,
      checkedAt: Date.now(),
    };
  } catch (error) {
    const e = unwrapClientError(error);
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const errorKind: OpenCodeVerifyResult["errorKind"] =
      e instanceof OpenCodeHttpError
        ? e.status === 401 || e.status === 403
          ? "auth"
          : "http"
        : "connection";
    return {
      serverId: srv.id,
      serverName: srv.name,
      ok: false,
      endpoint: base,
      sessionCount: 0,
      activeCount: 0,
      latencyMs,
      error:
        e instanceof OpenCodeHttpError
          ? e.message
          : `Cannot reach OpenCode. Check the endpoint, browser local network permission and OpenCode CORS for ${typeof window === "undefined" ? "the app origin" : window.location.origin}.`,
      errorKind,
      checkedAt: Date.now(),
    };
  }
}

export async function verifyAllOpenCodeServers(
  override?: Partial<OpenCodeConfig>,
): Promise<Record<string, OpenCodeVerifyResult>> {
  const cfg = { ...loadOpenCodeConfig(), ...override };
  const list = (cfg.servers.length > 0 ? cfg.servers : DEFAULT_SERVERS).filter(
    (s) => s.enabled !== false,
  );
  const results = await Promise.all(list.map((s) => verifyServerConnection(s)));
  const map: Record<string, OpenCodeVerifyResult> = {};
  for (const r of results) map[r.serverId] = r;
  return map;
}

export async function verifyOpenCodeConnection(
  override?: Partial<OpenCodeConfig>,
): Promise<OpenCodeVerifyResult> {
  const cfg = { ...loadOpenCodeConfig(), ...override };
  return verifyServerConnection(resolveServer(cfg.defaultServerId, cfg));
}
