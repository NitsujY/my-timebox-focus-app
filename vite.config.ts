import { defineConfig, type Connect, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

type UpstreamTarget = { base: string; auth: string };

function createProxyMiddleware(
  resolveTarget: () => UpstreamTarget | null,
  opts?: { preferRequestAuth?: boolean; unavailableMsg?: string; onError?: () => void },
): Connect.NextHandleFunction {
  return async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Accept");
    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.end();
      return;
    }

    const target = resolveTarget();
    if (!target) {
      res.statusCode = 503;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error: opts?.unavailableMsg ?? "OpenCode service not running" }));
      return;
    }

    try {
      const chunks: Buffer[] = [];
      if (req.method !== "GET" && req.method !== "HEAD") {
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
      }
      const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
      const reqAuth = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
      const authHeader = opts?.preferRequestAuth ? reqAuth || target.auth : target.auth;

      const upstream = await fetch(`${target.base}/api${req.url || ""}`, {
        method: req.method || "GET",
        headers: {
          ...(authHeader ? { Authorization: authHeader } : {}),
          ...(body ? { "Content-Type": "application/json" } : {}),
          Accept: req.headers.accept || "application/json",
        },
        body,
      });

      res.statusCode = upstream.status;
      const ct = upstream.headers.get("content-type");
      if (ct) res.setHeader("Content-Type", ct);

      if (ct?.includes("text/event-stream") && upstream.body) {
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Connection", "keep-alive");
        const reader = upstream.body.getReader();
        res.on("close", () => reader.cancel().catch(() => {}));
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(Buffer.from(value));
        }
        res.end();
      } else {
        res.end(await upstream.text());
      }
    } catch (err) {
      opts?.onError?.();
      res.statusCode = 502;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error: String(err) }));
    }
  };
}

// Local OpenCode daemon bridge: proxies /opencode-api/* and /opencode-homelab-api/* during dev.
function opencodeBridgePlugin(): Plugin {
  let cachedBase = "";
  let cachedAt = 0;
  let cachedHomelabPass: string | null = null;
  let cachedHomelabAt = 0;

  function resolveService(): UpstreamTarget | null {
    try {
      if (!cachedBase || Date.now() - cachedAt > 10_000) {
        const out = execSync("opencode service status", { encoding: "utf8", timeout: 1500 }).trim();
        if (out.startsWith("http")) {
          cachedBase = out.replace(/\/$/, "");
          cachedAt = Date.now();
        }
      }
      if (!cachedBase) return null;
      const cfg = JSON.parse(
        readFileSync(join(homedir(), ".config", "opencode", "service.json"), "utf8"),
      ) as { password?: string };
      const auth = cfg.password
        ? "Basic " + Buffer.from(`opencode:${cfg.password}`).toString("base64")
        : "";
      return { base: cachedBase, auth };
    } catch {
      return null;
    }
  }

  function resolveHomelab(): UpstreamTarget {
    if (cachedHomelabPass === null || Date.now() - cachedHomelabAt > 60_000) {
      try {
        cachedHomelabPass =
          execSync(
            'ssh -o BatchMode=yes -o ConnectTimeout=2 opencode "grep ^OPENCODE_PASSWORD= /etc/opencode/opencode.env | cut -d= -f2-"',
            { encoding: "utf8", timeout: 2500 },
          ).trim() || "";
      } catch {
        cachedHomelabPass = cachedHomelabPass ?? "";
      }
      cachedHomelabAt = Date.now();
    }
    const auth = cachedHomelabPass
      ? "Basic " + Buffer.from(`opencode:${cachedHomelabPass}`).toString("base64")
      : "";
    return { base: "http://192.168.50.74:4096", auth };
  }

  return {
    name: "opencode-local-bridge",
    configureServer(server) {
      server.middlewares.use(
        "/orca-api",
        createProxyMiddleware(
          () => ({ base: "http://127.0.0.1:49375", auth: "" }),
          { unavailableMsg: "Local Orca bridge not running (run npm run orca:bridge)" },
        ),
      );
      server.middlewares.use(
        "/opencode-homelab-api",
        createProxyMiddleware(resolveHomelab, { preferRequestAuth: true }),
      );
      server.middlewares.use(
        "/opencode-api",
        createProxyMiddleware(resolveService, { onError: () => { cachedBase = ""; } }),
      );
    },
  };
}

export default defineConfig({
  // ponytail: relative base so Pages works under any repo name
  base: "./",
  server: { host: true },
  plugins: [
    opencodeBridgePlugin(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg", "apple-touch-icon.png"],
      manifest: {
        name: "TaskToRun",
        short_name: "TaskToRun",
        description: "Timebox & OpenCode task execution cockpit",
        theme_color: "#4f46e5",
        background_color: "#ffffff",
        display: "standalone",
        icons: [
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      // ponytail: enabled in dev so PWA install can be tested with `npm run dev`
      devOptions: { enabled: true },
    }),
  ],
});
