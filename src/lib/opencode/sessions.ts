import { fetchSlashItemsForServer, getSlashCatalogEntry, hasSlashCatalogEntry } from "./catalog.ts";
import { rethrowClientError } from "./client.ts";
import { loadOpenCodeConfig, openCodeClient, resolveServer } from "./config.ts";
import { DEFAULT_SERVERS } from "./defaults.ts";
import type { formAnswer } from "./forms.ts";
import { fetchServerModels, formatModelKey, getCachedServerModels, parseModelKey } from "./models.ts";
import { dirToShortRepo, fetchServerProjects } from "./repos.ts";
import type {
  OpenCodeFileAttachment,
  OpenCodeFormRequest,
  OpenCodeLiveSession,
  OpenCodeModelOption,
  OpenCodePermissionRequest,
  OpenCodeRepo,
  OpenCodeServer,
} from "./types.ts";

export async function fetchSingleServerSnapshot(
  srv: OpenCodeServer,
  linkedSessions: Set<string>,
  previous: OpenCodeLiveSession[] = [],
): Promise<{
  ok: boolean;
  sessions: OpenCodeLiveSession[];
  models: OpenCodeModelOption[];
  projects: OpenCodeRepo[];
}> {
  try {
    const client = openCodeClient(srv);
    const signal = AbortSignal.timeout(8000);
    const sesJson = await client.session.list({ limit: 30, order: "desc" }, { signal });
    const [activeMap, models, projects] = await Promise.all([
      client.session.active({ signal }),
      fetchServerModels(srv, signal),
      fetchServerProjects(srv, false, signal),
    ]);
    const directories = new Set([""]);
    for (const session of sesJson.data) {
      if ((activeMap[session.id] || linkedSessions.has(session.id)) && session.location?.directory) {
        directories.add(session.location.directory);
      }
    }

    const formBySession = new Map<string, OpenCodeFormRequest>();
    const permBySession = new Map<string, OpenCodePermissionRequest>();

    async function readRequests<T extends { sessionID: string }>(
      requests: Promise<{ data: T[] }>,
      directory: string,
      target: Map<string, T>,
      prior: (s: OpenCodeLiveSession) => T | undefined,
    ) {
      try {
        for (const request of (await requests).data) target.set(request.sessionID, request);
      } catch {
        for (const session of previous) {
          if (session.serverId !== srv.id || session.directory !== directory || target.has(session.id)) {
            continue;
          }
          const request = prior(session);
          if (request) target.set(session.id, request);
        }
      }
    }

    await Promise.all(
      Array.from(directories).flatMap((directory) => {
        const input = directory ? { location: { directory } } : undefined;
        return [
          readRequests(client.form.list(input, { signal }), directory, formBySession, (s) => s.form),
          readRequests(
            client.permission.request.list(input, { signal }),
            directory,
            permBySession,
            (s) => s.permission,
          ),
        ];
      }),
    );

    const list: OpenCodeLiveSession[] = (sesJson.data ?? []).map((s) => {
      const isRunning = Boolean(activeMap[s.id]);
      const form = formBySession.get(s.id);
      const perm = permBySession.get(s.id);
      const idleAt = s.time?.idle ?? 0;
      const viewedAt = s.time?.viewed ?? 0;
      const isUnreadIdle = !isRunning && idleAt > 0 && idleAt > viewedAt;
      const status: OpenCodeLiveSession["status"] =
        form || perm ? "question" : isRunning ? "running" : isUnreadIdle ? "ready" : "idle";
      const directory = s.location?.directory ?? "";
      return {
        id: s.id,
        title: s.title?.trim() || "Untitled session",
        directory,
        repoShort: dirToShortRepo(directory, projects),
        serverId: srv.id,
        serverName: srv.name,
        modelKey: formatModelKey(s.model) || undefined,
        status,
        updatedAt: s.time?.updated ?? s.time?.created ?? 0,
        busyAt: s.time?.busy,
        idleAt: s.time?.idle,
        viewedAt: s.time?.viewed,
        cost: s.cost,
        form,
        permission: perm,
      };
    });

    return { ok: true, sessions: list, models, projects };
  } catch {
    return { ok: false, sessions: [], models: [], projects: [] };
  }
}

export async function fetchOpenCodeSnapshot(linkedSessions = new Set<string>()): Promise<{
  connected: boolean;
  serverOnlineById: Record<string, boolean>;
  modelsByServer: Record<string, OpenCodeModelOption[]>;
  projectsByServer: Record<string, OpenCodeRepo[]>;
  sessions: OpenCodeLiveSession[];
}> {
  const cfg = loadOpenCodeConfig();
  const enabledServers = (cfg.servers.length > 0 ? cfg.servers : DEFAULT_SERVERS).filter(
    (s) => s.enabled !== false,
  );
  if (enabledServers.length === 0) {
    return {
      connected: false,
      serverOnlineById: {},
      modelsByServer: {},
      projectsByServer: {},
      sessions: [],
    };
  }

  const results = await Promise.all(
    enabledServers.map(async (srv) => ({
      srv,
      res: await fetchSingleServerSnapshot(srv, linkedSessions),
    })),
  );

  const serverOnlineById: Record<string, boolean> = {};
  const modelsByServer: Record<string, OpenCodeModelOption[]> = {};
  const projectsByServer: Record<string, OpenCodeRepo[]> = {};
  const sessions: OpenCodeLiveSession[] = [];
  let connected = false;

  for (const { srv, res } of results) {
    serverOnlineById[srv.id] = res.ok;
    if (res.ok) {
      connected = true;
      modelsByServer[srv.id] = res.models;
      projectsByServer[srv.id] = res.projects;
      sessions.push(...res.sessions);
    }
  }

  sessions.sort((a, b) => b.updatedAt - a.updatedAt);
  return { connected, serverOnlineById, modelsByServer, projectsByServer, sessions };
}

function toApiFileAttachments(files?: OpenCodeFileAttachment[]) {
  if (!files || files.length === 0) return [];
  return files.map((f) => ({
    uri: f.uri,
    ...(f.name ? { name: f.name } : {}),
    source: f.source ?? ({ type: "inline" } as const),
  }));
}

export async function createAndPromptOpenCodeSession(opts: {
  title?: string;
  directory: string;
  promptText: string;
  files?: OpenCodeFileAttachment[];
  serverId?: string;
  modelKey?: string;
  onSessionCreated?: (sessionID: string) => void;
}): Promise<string> {
  const srv = resolveServer(opts.serverId);
  const cfg = loadOpenCodeConfig();
  const client = openCodeClient(srv);
  const discoveredDefaultModel = getCachedServerModels(srv.id)?.find((m) => m.isDefault)?.key;
  const effectiveModelKey =
    opts.modelKey || srv.defaultModel || cfg.defaultModel || discoveredDefaultModel;
  const modelRef = parseModelKey(effectiveModelKey);
  const { id: sessionID } = await client.session
    .create(
      {
        title: opts.title?.trim() || undefined,
        location: { directory: opts.directory },
        model: modelRef ?? undefined,
      },
      { signal: AbortSignal.timeout(15000) },
    )
    .catch(rethrowClientError);
  opts.onSessionCreated?.(sessionID);

  if (opts.promptText.trim() || (opts.files && opts.files.length > 0)) {
    try {
      await sendOpenCodePrompt(sessionID, opts.promptText.trim(), srv.id, {
        files: opts.files,
        directory: opts.directory,
      });
    } catch (err) {
      await client.session.remove({ sessionID }).catch(() => {});
      throw err;
    }
  }
  return sessionID;
}

export async function renameOpenCodeSession(
  sessionID: string,
  title: string,
  serverId?: string,
): Promise<void> {
  const cleanTitle = title.trim();
  if (!sessionID || !cleanTitle) return;
  await openCodeClient(resolveServer(serverId))
    .session.update({ sessionID, title: cleanTitle })
    .catch(rethrowClientError);
}

export async function switchOpenCodeSessionModel(
  sessionID: string,
  modelKey: string,
  serverId?: string,
): Promise<void> {
  const modelRef = parseModelKey(modelKey);
  if (!sessionID || !modelRef) return;
  await openCodeClient(resolveServer(serverId))
    .session.switchModel({ sessionID, model: modelRef })
    .catch(rethrowClientError);
}

export async function cancelOpenCodeForm(
  sessionID: string,
  formID: string,
  serverId?: string,
  message?: string,
): Promise<void> {
  await openCodeClient(resolveServer(serverId))
    .session.form.cancel({ sessionID, formID, message })
    .catch(rethrowClientError);
}

const TOOL_SLASH_PROMPTS: Record<string, (args: string) => string> = {
  explore: (a) => `Use the explore subagent to investigate: ${a}`,
  websearch: (a) => `Use the websearch tool to search for: ${a}`,
  webfetch: (a) => `Use the webfetch tool to fetch and read: ${a}`,
  browser: (a) => `Use the browser tool to: ${a}`,
  shell: (a) => `Use the shell tool to run: \`${a}\``,
  subagent: (a) => `Use a subagent to execute: ${a}`,
};

export async function sendOpenCodePrompt(
  sessionID: string,
  text: string,
  serverId?: string,
  opts?: {
    preserveForms?: boolean;
    pendingFormId?: string;
    pendingPermissionId?: string;
    files?: OpenCodeFileAttachment[];
    directory?: string;
  },
): Promise<void> {
  const srv = resolveServer(serverId);
  const client = openCodeClient(srv);

  const formIds = new Set<string>();
  if (opts?.pendingFormId) formIds.add(opts.pendingFormId);
  if (!opts?.preserveForms) {
    const forms = await client.session.form.list({ sessionID }).catch(() => []);
    for (const form of forms) formIds.add(form.id);
  }

  const trimmed = text.trim();
  const dir = opts?.directory?.trim() || undefined;
  if ((trimmed.includes("/") || trimmed.includes("@")) && !hasSlashCatalogEntry(srv.id, dir)) {
    await fetchSlashItemsForServer(srv.id, dir).catch(() => {});
  }
  const catalog = getSlashCatalogEntry(srv.id, dir);

  const skillIdSet = new Set<string>();
  if (catalog && catalog.skills.size > 0) {
    const tokenRegex = /(?:^|\s)[/@]([a-zA-Z0-9_:-]+(?:\/[a-zA-Z0-9_:-]+)*)/g;
    let m: RegExpExecArray | null;
    while ((m = tokenRegex.exec(trimmed)) !== null) {
      if (catalog.skills.has(m[1])) skillIdSet.add(m[1]);
    }
  }

  const apiFiles = toApiFileAttachments(opts?.files);
  let dispatched = false;
  let effectiveText = text;

  if (trimmed.startsWith("/")) {
    const slashMatch = trimmed
      .slice(1)
      .match(/^([a-zA-Z0-9_:-]+(?:\/[a-zA-Z0-9_:-]+)*)(?:\s+([\s\S]*))?$/);
    if (slashMatch) {
      const [, slashName, rawArgs = ""] = slashMatch;
      const restArgs = rawArgs.trim();

      if (catalog?.commands.has(slashName)) {
        const matchedSkills = Array.from(skillIdSet).map((id) => ({ id }));
        await client.session
          .command({
            sessionID,
            name: slashName,
            text: restArgs,
            files: apiFiles.length ? apiFiles : undefined,
            skills: matchedSkills.length ? matchedSkills : undefined,
            delivery: "steer",
          })
          .catch(rethrowClientError);
        dispatched = true;
      } else if (catalog?.skills.has(slashName)) {
        skillIdSet.add(slashName);
        if (!restArgs) effectiveText = `/${slashName}`;
      } else {
        if (slashName === "browser" && catalog?.skills.has("browser")) skillIdSet.add("browser");
        const rewrite = TOOL_SLASH_PROMPTS[slashName];
        if (rewrite && restArgs) effectiveText = rewrite(restArgs);
      }
    }
  }

  if (!dispatched) {
    const matchedSkills = Array.from(skillIdSet).map((id) => ({ id }));
    await client.session
      .prompt({
        sessionID,
        text: effectiveText,
        files: apiFiles.length ? apiFiles : undefined,
        skills: matchedSkills.length ? matchedSkills : undefined,
        delivery: "steer",
      })
      .catch(rethrowClientError);
  }

  await Promise.all(
    Array.from(formIds, (formID) =>
      client.session.form.cancel({ sessionID, formID }).catch(() => {}),
    ),
  );

  if (opts?.pendingPermissionId) {
    await replyOpenCodePermission(sessionID, opts.pendingPermissionId, "reject", serverId).catch(
      () => {},
    );
  }
}

export async function replyOpenCodeForm(
  sessionID: string,
  formID: string,
  answer: ReturnType<typeof formAnswer>,
  serverId?: string,
): Promise<void> {
  await openCodeClient(resolveServer(serverId))
    .session.form.reply({ sessionID, formID, answer })
    .catch(rethrowClientError);
}

export async function replyOpenCodePermission(
  sessionID: string,
  requestID: string,
  decision: "once" | "always" | "reject" = "once",
  serverId?: string,
): Promise<void> {
  await openCodeClient(resolveServer(serverId))
    .permission.reply({ sessionID, requestID, decision })
    .catch(rethrowClientError);
}

export async function interruptOpenCodeSession(
  sessionID: string,
  serverId?: string,
): Promise<void> {
  const client = openCodeClient(resolveServer(serverId));
  const forms = await client.session.form.list({ sessionID }).catch(() => []);
  await Promise.all(
    forms.map(({ id: formID }) => client.session.form.cancel({ sessionID, formID }).catch(() => {})),
  );
  await client.session.interrupt({ sessionID }).catch(rethrowClientError);
}

export async function deleteOpenCodeSession(sessionID: string, serverId?: string): Promise<void> {
  if (!sessionID) return;
  await openCodeClient(resolveServer(serverId)).session.remove({ sessionID }).catch(() => {});
}
