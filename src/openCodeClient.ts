import { ClientError, OpenCode, type OpenCodeClient } from "@opencode/client";

export class OpenCodeConnectionError extends Error {}

export class OpenCodeHttpError extends Error {
  readonly status: number;

  constructor(action: string, status: number, detail: string) {
    super(`${action}: HTTP ${status}${detail ? ` — ${detail}` : ""}`);
    this.status = status;
  }
}

// Keep one client (and one shared event stream) per configured server.
const clients = new Map<string, { endpoint: string; password?: string; client: OpenCodeClient }>();

export function clientForEndpoint(id: string, endpoint: string, password?: string) {
  const cached = clients.get(id);
  if (cached && cached.endpoint === endpoint && cached.password === password) return cached.client;
  const bridge = endpoint === "/opencode-api" || endpoint === "/opencode-homelab-api";
  const origin = typeof window === "undefined" ? "http://localhost" : window.location.origin;
  const base = new URL(endpoint, bridge ? origin : undefined);
  if (!/^https?:$/.test(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error("Use an HTTP(S) server URL without credentials, query or fragment");
  }
  const client = OpenCode.make({
    baseUrl: base.origin,
    headers: password ? { Authorization: `Basic ${btoa(`opencode:${password}`)}` } : {},
    fetch: async (input, init) => {
      // The SDK owns /api. A Vite bridge or a reverse proxy may mount it elsewhere.
      const url = new URL(input instanceof Request ? input.url : input);
      url.pathname = url.pathname.replace(/^\/api(?=\/)/, () => base.pathname.replace(/\/+$/, ""));
      const response = await fetch(url, { ...init, cache: "no-store" });
      if (response.ok) return response;
      // Preserve HTTP status even for errors not declared by this SDK release.
      const body = await response.text().catch(() => "");
      let detail = response.statusText;
      try {
        const data = JSON.parse(body);
        const message = data?.message ?? data?.error?.message ?? data?.error;
        if (typeof message === "string") detail = message;
      } catch {
        if (!body.trimStart().startsWith("<")) detail = body.trim() || detail;
      }
      throw new OpenCodeHttpError(`OpenCode (${id})`, response.status, detail.slice(0, 300));
    },
  });
  clients.set(id, { endpoint, password, client });
  return client;
}

// Only transport failures qualify for the offline queue. Never replay a rejected prompt.
export function unwrapClientError(error: unknown) {
  if (!(error instanceof ClientError) || error.reason !== "Transport") return error;
  if (error.cause instanceof OpenCodeHttpError) return error.cause;
  return new OpenCodeConnectionError(error.message);
}

export function rethrowClientError(error: unknown): never {
  throw unwrapClientError(error);
}
