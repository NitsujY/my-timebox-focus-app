import { openCodeClient, resolveServer } from "./config.ts";
import type { OpenCodeSlashItem } from "./types.ts";

export const BUILTIN_TOOL_SLASH_ITEMS: OpenCodeSlashItem[] = [
  {
    id: "explore",
    name: "explore",
    description: "Spawn the fast explore subagent to search files and analyze code",
    kind: "tool",
    argHint: "<query or question>",
  },
  {
    id: "websearch",
    name: "websearch",
    description: "Search the web for documentation, recent releases, or answers",
    kind: "tool",
    argHint: "<search query>",
  },
  {
    id: "webfetch",
    name: "webfetch",
    description: "Fetch and read content from an HTTP/HTTPS URL",
    kind: "tool",
    argHint: "<url> [instructions]",
  },
  {
    id: "browser",
    name: "browser",
    description: "Open and interact with pages in the OpenCode browser",
    kind: "tool",
    argHint: "<url or action>",
  },
  {
    id: "shell",
    name: "shell",
    description: "Execute a shell command in the workspace",
    kind: "tool",
    argHint: "<command>",
  },
  {
    id: "subagent",
    name: "subagent",
    description: "Run a complex multi-step task in a background subagent",
    kind: "tool",
    argHint: "<task description>",
  },
];

export type ServerCatalogEntry = {
  fetchedAt: number;
  commands: Set<string>;
  skills: Set<string>;
  items: OpenCodeSlashItem[];
};

const serverSlashCatalogCache = new Map<string, ServerCatalogEntry>();

export function slashCacheKey(serverId: string, directory?: string): string {
  return `${serverId}::${directory?.trim() || ""}`;
}

export function hasSlashCatalogEntry(serverId: string, directory?: string): boolean {
  return serverSlashCatalogCache.has(slashCacheKey(serverId, directory));
}

export function getSlashCatalogEntry(
  serverId: string,
  directory?: string,
): ServerCatalogEntry | undefined {
  return (
    serverSlashCatalogCache.get(slashCacheKey(serverId, directory)) ??
    serverSlashCatalogCache.get(slashCacheKey(serverId))
  );
}

export function getCachedSlashItems(serverId?: string, directory?: string): OpenCodeSlashItem[] {
  const srv = resolveServer(serverId);
  return getSlashCatalogEntry(srv.id, directory)?.items ?? BUILTIN_TOOL_SLASH_ITEMS;
}

export async function fetchSlashItemsForServer(
  serverId?: string,
  directory?: string,
  force = false,
): Promise<OpenCodeSlashItem[]> {
  const srv = resolveServer(serverId);
  const cacheKey = slashCacheKey(srv.id, directory);
  const cached = serverSlashCatalogCache.get(cacheKey);
  if (!force && cached && Date.now() - cached.fetchedAt < 60_000) {
    return cached.items;
  }
  try {
    const client = openCodeClient(srv);
    const input = directory?.trim() ? { location: { directory: directory.trim() } } : undefined;
    const [cmdJson, skillJson] = await Promise.all([
      client.command.list(input).catch(() => null),
      client.skill.list(input).catch(() => null),
    ]);
    const commands = new Set<string>();
    const skills = new Set<string>();
    const byId = new Map<string, OpenCodeSlashItem>();

    for (const c of cmdJson?.data ?? []) {
      const name = c?.name?.trim();
      if (!name) continue;
      commands.add(name);
      byId.set(name, {
        id: name,
        name,
        description: c.description?.trim() || `Run /${name} command`,
        kind: "command",
      });
    }

    for (const s of skillJson?.data ?? []) {
      const id = (s?.id || s?.name || "").trim();
      if (!id) continue;
      skills.add(id);
      if (!byId.has(id)) {
        byId.set(id, {
          id,
          name: s?.name?.trim() || id,
          description: s?.description?.trim() || `Load ${id} skill`,
          kind: "skill",
        });
      }
    }

    for (const toolItem of BUILTIN_TOOL_SLASH_ITEMS) {
      if (!byId.has(toolItem.id)) byId.set(toolItem.id, toolItem);
    }

    const order = { command: 0, skill: 1, tool: 2 };
    const items = Array.from(byId.values()).sort((a, b) =>
      order[a.kind] !== order[b.kind] ? order[a.kind] - order[b.kind] : a.id.localeCompare(b.id),
    );

    if (commands.size > 0 || skills.size > 0) {
      serverSlashCatalogCache.set(cacheKey, { fetchedAt: Date.now(), commands, skills, items });
    }
    return items;
  } catch {
    return cached?.items ?? BUILTIN_TOOL_SLASH_ITEMS;
  }
}
