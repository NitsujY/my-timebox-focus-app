#!/usr/bin/env node
// Local HTTP bridge translating minimal OpenCode REST routes to `orca` CLI (`antigravity`).
// Contract: docs/orca-bridge.md. Binds strictly to 127.0.0.1.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import http from "node:http";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const DEFAULT_PORT = Number(process.env.ORCA_BRIDGE_PORT || 49375);
export const DEFAULT_AGENT = process.env.ORCA_BRIDGE_AGENT || "antigravity";

const SAFE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const ZERO_TOKENS = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };
const MODEL_CAPABILITIES = { tools: true, input: ["text"], output: ["text"] };

function resolveOrcaBin() {
  if (process.env.ORCA_BIN) return process.env.ORCA_BIN;
  const appBin = "/Applications/Orca.app/Contents/Resources/bin/orca";
  return existsSync(appBin) ? appBin : "orca";
}

function stripSessionPrefix(id) {
  return String(id || "").replace(/^orca_session_id:/, "");
}

function toOrcaSessionArg(id) {
  const clean = stripSessionPrefix(id).trim();
  if (!SAFE_ID_RE.test(clean)) throw new Error("Invalid session ID");
  return `orca_session_id:${clean}`;
}

function extractWorktreeDir(worktreeId) {
  const s = String(worktreeId || "");
  const sep = s.indexOf("::");
  return sep !== -1 ? s.slice(sep + 2) : homedir();
}

function mapModel(m, agent) {
  return {
    id: m.id,
    modelID: m.id,
    providerID: agent,
    type: "chat",
    name: m.label || m.id,
    capabilities: MODEL_CAPABILITIES,
    variants: Array.isArray(m.efforts) ? m.efforts.map((e) => ({ id: e.value, name: e.label || e.value })) : [],
    time: { released: 0 },
    cost: [],
    status: "active",
    enabled: true,
    limit: { context: 200000, output: 16384 },
  };
}

function mapAgentToSession(a, agent) {
  const id = stripSessionPrefix(a.orcaSessionId);
  const directory = extractWorktreeDir(a.worktreeId);
  const updated = Number(a.updatedAt) || Date.now();
  const isWorking = a.state === "working";
  return {
    id,
    projectID: a.repo || "orca",
    agent: a.agent || agent,
    cost: 0,
    tokens: ZERO_TOKENS,
    time: {
      created: updated,
      updated,
      ...(isWorking ? { busy: updated } : { idle: updated }),
    },
    title: a.title || a.workspace || "Orca session",
    location: { directory },
  };
}

function mapEntriesToMessages(entries, sessionId, agent) {
  const now = Date.now();
  const chronological = [];
  let idx = 0;

  for (const entry of entries ?? []) {
    idx += 1;
    const ts = now - ((entries.length - idx) * 1000);
    if (entry.kind === "message" && entry.role === "user") {
      chronological.push({
        id: `${sessionId}_u_${idx}`,
        type: "user",
        text: String(entry.text || ""),
        time: { created: ts },
      });
      continue;
    }
    if (entry.kind === "tool") {
      const prev = chronological[chronological.length - 1];
      const toolPart = {
        type: "tool",
        name: String(entry.name || "tool"),
        state: {
          status: entry.state === "error" ? "error" : entry.state === "running" ? "running" : "completed",
          input: {},
        },
      };
      if (prev && prev.type === "assistant") {
        prev.content.push(toolPart);
      } else {
        chronological.push({
          id: `${sessionId}_a_${idx}`,
          type: "assistant",
          agent,
          model: { providerID: agent, id: "default" },
          content: [toolPart],
          time: { created: ts, completed: ts },
        });
      }
      continue;
    }
    if (entry.kind === "message" && entry.role === "assistant") {
      const textPart = { type: "text", text: String(entry.text || "") };
      const prev = chronological[chronological.length - 1];
      if (prev && prev.type === "assistant" && !prev.content.some((p) => p.type === "text")) {
        prev.content.push(textPart);
      } else {
        chronological.push({
          id: `${sessionId}_a_${idx}`,
          type: "assistant",
          agent,
          model: { providerID: agent, id: "default" },
          content: [textPart],
          time: { created: ts, completed: ts },
        });
      }
    }
  }
  // OpenCode message.list returns newest-first (summary.ts reverses it).
  return chronological.reverse();
}

export function createOrcaBridgeHandler(opts = {}) {
  const agent = opts.agent || DEFAULT_AGENT;
  const orcaBin = opts.orcaBin || resolveOrcaBin();
  const runOrca =
    opts.runOrca ||
    (async (args) => {
      const { stdout } = await execFileAsync(orcaBin, args, {
        maxBuffer: 8 * 1024 * 1024,
        timeout: 30_000,
      });
      const parsed = JSON.parse(stdout);
      if (parsed && parsed.ok === false) {
        throw new Error(parsed.error?.message || parsed.error || "Orca command failed");
      }
      return parsed?.result ?? parsed;
    });

  // Short-lived caches to coalesce parallel poll requests from TaskToRun.
  const cache = new Map();
  async function cached(key, ttlMs, loader) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.value;
    const value = await loader();
    cache.set(key, { at: Date.now(), value });
    return value;
  }

  async function listAgents() {
    const res = await cached("agents", 2000, () => runOrca(["agent", "list", "--json"]));
    return Array.isArray(res?.agents) ? res.agents : [];
  }

  async function listModels() {
    const res = await cached(`models:${agent}`, 30_000, () =>
      runOrca(["agent", "models", "--agent", agent, "--json"]),
    );
    return Array.isArray(res?.models) ? res.models : [];
  }

  async function listRepos() {
    const res = await cached("repos", 30_000, () => runOrca(["repo", "list", "--json"]));
    return Array.isArray(res?.repos) ? res.repos : [];
  }

  function sendJson(res, status, data) {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(data));
  }

  async function readJsonBody(req) {
    const chunks = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    if (chunks.length === 0) return {};
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  }

  return async function handleRequest(req, res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Accept");
    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.end();
      return;
    }

    const url = new URL(req.url || "/", "http://127.0.0.1");
    const path = url.pathname.replace(/^\/api(?=\/|$)/, "") || "/";

    try {
      if (req.method === "GET" && path === "/health") {
        try {
          const st = await runOrca(["status", "--json"]);
          const ready = st?.graph?.state === "ready" || Boolean(st);
          return sendJson(res, 200, { ok: true, bridge: true, orcaReady: ready, agent });
        } catch (err) {
          return sendJson(res, 200, {
            ok: false,
            bridge: true,
            orcaReady: false,
            agent,
            error: String(err?.message || err),
          });
        }
      }

      if (req.method === "POST" && path === "/wake") {
        await execFileAsync(orcaBin, ["open"], { timeout: 15_000 }).catch(() => {});
        cache.clear();
        return sendJson(res, 200, { ok: true });
      }

      if (req.method === "GET" && path === "/session") {
        const agents = await listAgents();
        const limit = Number(url.searchParams.get("limit") || 30);
        const sessions = agents
          .filter((a) => a.kind === "chat")
          .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
          .slice(0, Math.max(1, Math.min(limit, 100)))
          .map((a) => mapAgentToSession(a, agent));
        return sendJson(res, 200, { data: sessions, cursor: { previous: null, next: null } });
      }

      if (req.method === "GET" && path === "/session/active") {
        const agents = await listAgents();
        const active = {};
        for (const a of agents) {
          if (a.state === "working" && a.orcaSessionId) {
            active[stripSessionPrefix(a.orcaSessionId)] = { type: "running" };
          }
        }
        return sendJson(res, 200, { data: active });
      }

      if (req.method === "POST" && path === "/session") {
        const body = await readJsonBody(req);
        const dir = body?.location?.directory?.trim();
        const args = ["agent", "launch", "--agent", agent, "--surface", "chat", "--json"];
        if (dir) args.push("--worktree", `path:${dir}`);
        if (body?.model?.id) args.push("--model", String(body.model.id));
        const launched = await runOrca(args);
        cache.delete("agents");
        const id = stripSessionPrefix(
          launched?.orcaSessionId || launched?.sessionId || launched?.outcome?.orcaSessionId,
        );
        if (!id) throw new Error("Orca launch did not return an orcaSessionId");
        const now = Date.now();
        return sendJson(res, 200, {
          data: {
            id,
            projectID: "orca",
            agent,
            cost: 0,
            tokens: ZERO_TOKENS,
            time: { created: now, updated: now, idle: now },
            title: body?.title || "Orca session",
            location: { directory: dir || homedir() },
          },
        });
      }

      const promptMatch = path.match(/^\/session\/([^/]+)\/prompt$/);
      if (req.method === "POST" && promptMatch) {
        const sessionArg = toOrcaSessionArg(decodeURIComponent(promptMatch[1]));
        const body = await readJsonBody(req);
        const text = String(body?.text || "").trim();
        if (!text) return sendJson(res, 400, { error: "Prompt text is required" });
        const args = ["agent", "send", sessionArg, text, "--json"];
        if (body?.delivery === "steer") args.push("--now");
        await runOrca(args);
        cache.delete("agents");
        return sendJson(res, 200, { ok: true });
      }

      const msgMatch = path.match(/^\/session\/([^/]+)\/message$/);
      if (req.method === "GET" && msgMatch) {
        const rawId = decodeURIComponent(msgMatch[1]);
        const sessionArg = toOrcaSessionArg(rawId);
        const limit = Math.max(1, Math.min(Number(url.searchParams.get("limit") || 50), 100));
        const readRes = await runOrca(["agent", "read", sessionArg, "--limit", String(limit), "--json"]);
        const data = mapEntriesToMessages(readRes?.entries, stripSessionPrefix(rawId), readRes?.agent || agent);
        return sendJson(res, 200, { data, cursor: { previous: null, next: null } });
      }

      if (req.method === "GET" && path === "/model") {
        const models = (await listModels()).map((m) => mapModel(m, agent));
        return sendJson(res, 200, { location: { directory: homedir() }, data: models });
      }

      if (req.method === "GET" && path === "/model/default") {
        const raw = await listModels();
        const def = raw.find((m) => m.isDefault) || raw[0] || null;
        return sendJson(res, 200, {
          location: { directory: homedir() },
          data: def ? mapModel(def, agent) : null,
        });
      }

      if (req.method === "GET" && path === "/project") {
        const repos = await listRepos();
        const projects = repos
          .filter((r) => typeof r?.path === "string" && r.path)
          .map((r) => {
            const t = Number(r.addedAt) || Date.now();
            return {
              id: r.id || r.path,
              canonical: r.path,
              name: r.displayName || undefined,
              vcs: r.kind === "git" ? "git" : undefined,
              time: { created: t, updated: t, active: t },
              sandboxes: [],
            };
          });
        return sendJson(res, 200, projects);
      }

      // ponytail: Orca CLI has no form/permission/slash/SSE APIs; return empty so polling works cleanly.
      if (
        req.method === "GET" &&
        (path === "/form" ||
          path === "/permission/request" ||
          path === "/command" ||
          path === "/skill" ||
          /^\/session\/[^/]+\/form$/.test(path))
      ) {
        return sendJson(res, 200, /^\/session\/[^/]+\/form$/.test(path) ? [] : { data: [] });
      }

      if (req.method === "GET" && path === "/event") {
        res.statusCode = 204;
        res.end();
        return;
      }

      return sendJson(res, 404, { error: `Unsupported Orca bridge route: ${req.method} ${path}` });
    } catch (err) {
      return sendJson(res, 502, { message: String(err?.message || err) });
    }
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const server = http.createServer(createOrcaBridgeHandler());
  server.listen(DEFAULT_PORT, "127.0.0.1", () => {
    console.log(`[orca-bridge] listening on http://127.0.0.1:${DEFAULT_PORT}/api (agent=${DEFAULT_AGENT})`);
  });
}
