import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { OpenCode } from "@opencode/client";
import { createOrcaBridgeHandler } from "../scripts/orca-bridge.mjs";
import { isOrcaBridgeServer } from "../src/lib/opencode/config.ts";

test("orca bridge satisfies @opencode/client schemas end-to-end", async (t) => {
  const calls = [];
  const handler = createOrcaBridgeHandler({
    agent: "antigravity",
    runOrca: async (args) => {
      calls.push(args);
      if (args[0] === "status") return { graph: { state: "ready" } };
      if (args[0] === "agent" && args[1] === "list") {
        return {
          agents: [
            {
              orcaSessionId: "ses-work-1",
              kind: "chat",
              agent: "antigravity",
              state: "working",
              worktreeId: "repo1::/Users/me/proj",
              repo: "proj",
              title: "Active task",
              updatedAt: 1700000002000,
            },
            {
              orcaSessionId: "ses-done-2",
              kind: "chat",
              agent: "antigravity",
              state: "done",
              worktreeId: "repo1::/Users/me/proj",
              repo: "proj",
              title: "Done task",
              updatedAt: 1700000001000,
            },
          ],
        };
      }
      if (args[0] === "agent" && args[1] === "models") {
        return {
          models: [
            { id: "gemini-4-neon", label: "Gemini Neon", isDefault: true, efforts: [{ value: "medium", label: "Medium" }] },
          ],
        };
      }
      if (args[0] === "repo" && args[1] === "list") {
        return { repos: [{ id: "r1", path: "/Users/me/proj", displayName: "proj", kind: "git", addedAt: 1700000000000 }] };
      }
      if (args[0] === "agent" && args[1] === "launch") {
        return { orcaSessionId: "orca_session_id:ses-new-3" };
      }
      if (args[0] === "agent" && args[1] === "send") {
        return { accepted: true };
      }
      if (args[0] === "agent" && args[1] === "read") {
        return {
          agent: "antigravity",
          entries: [
            { kind: "message", role: "user", text: "hello" },
            { kind: "tool", name: "execute", state: "completed" },
            { kind: "message", role: "assistant", text: "world" },
          ],
        };
      }
      throw new Error(`Unexpected orca call: ${args.join(" ")}`);
    },
  });

  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const client = OpenCode.make({ baseUrl });

  const health = await (await fetch(`${baseUrl}/api/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.orcaReady, true);

  const sessions = await client.session.list({ limit: 10, order: "desc" });
  assert.equal(sessions.data.length, 2);
  assert.equal(sessions.data[0].id, "ses-work-1");
  assert.equal(sessions.data[0].location.directory, "/Users/me/proj");

  const active = await client.session.active();
  assert.deepEqual(active, { "ses-work-1": { type: "running" } });

  const models = await client.model.list();
  assert.equal(models.data[0].providerID, "antigravity");
  assert.equal(models.data[0].id, "gemini-4-neon");

  const defModel = await client.model.default();
  assert.equal(defModel.data?.id, "gemini-4-neon");

  const projects = await client.project.list();
  assert.equal(projects[0].canonical, "/Users/me/proj");

  const created = await client.session.create({
    title: "New Task",
    location: { directory: "/Users/me/proj" },
    model: { providerID: "antigravity", id: "gemini-4-neon" },
  });
  assert.equal(created.id, "ses-new-3");

  await client.session.prompt({ sessionID: "ses-new-3", text: "Run tests", delivery: "steer" });
  assert.ok(
    calls.some(
      (c) =>
        c[0] === "agent" &&
        c[1] === "send" &&
        c[2] === "orca_session_id:ses-new-3" &&
        c[3] === "Run tests" &&
        c.includes("--now"),
    ),
  );

  const msgs = await client.message.list({ sessionID: "ses-new-3", limit: 20 });
  // Returned newest-first so summary.ts reverses back to chronological order.
  assert.equal(msgs.data.length, 2);
  assert.equal(msgs.data[0].type, "assistant");
  assert.equal(msgs.data[1].type, "user");

  const forms = await client.form.list();
  assert.deepEqual(forms.data, []);
  const perms = await client.permission.request.list();
  assert.deepEqual(perms.data, []);
});

test("isOrcaBridgeServer detects orca id and bridge endpoints", () => {
  assert.equal(isOrcaBridgeServer({ id: "orca", endpoint: "" }), true);
  assert.equal(isOrcaBridgeServer({ id: "custom", endpoint: "http://127.0.0.1:49375/api" }), true);
  assert.equal(isOrcaBridgeServer({ id: "local", endpoint: "" }), false);
});
