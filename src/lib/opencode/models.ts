import { openCodeClient } from "./config.ts";
import type { OpenCodeModelOption, OpenCodeModelRef, OpenCodeServer } from "./types.ts";

export function formatModelKey(ref?: OpenCodeModelRef | null): string {
  if (!ref?.providerID || !ref?.id) return "";
  return `${ref.providerID}/${ref.id}`;
}

export function parseModelKey(key?: string): OpenCodeModelRef | undefined {
  const clean = (key ?? "").trim();
  const slash = clean.indexOf("/");
  if (slash <= 0 || slash === clean.length - 1) return undefined;
  return {
    providerID: clean.slice(0, slash),
    id: clean.slice(slash + 1),
  };
}

export function shortModelLabel(key?: string, options?: OpenCodeModelOption[]): string {
  if (!key) return "";
  const hit = options?.find((m) => m.key === key);
  if (hit) return hit.name;
  const slash = key.indexOf("/");
  return slash !== -1 ? key.slice(slash + 1) : key;
}

const serverModelsCache = new Map<string, { fetchedAt: number; models: OpenCodeModelOption[] }>();

export function getCachedServerModels(serverId: string): OpenCodeModelOption[] | undefined {
  return serverModelsCache.get(serverId)?.models;
}

export async function fetchServerModels(
  srv: OpenCodeServer,
  signal: AbortSignal,
): Promise<OpenCodeModelOption[]> {
  const cached = serverModelsCache.get(srv.id);
  if (cached && Date.now() - cached.fetchedAt < 60_000) {
    return cached.models;
  }
  try {
    const client = openCodeClient(srv);
    const [modJson, defJson] = await Promise.all([
      client.model.list(undefined, { signal }),
      client.model.default(undefined, { signal }).catch(() => null),
    ]);
    const defKey =
      defJson?.data?.providerID && defJson?.data?.id
        ? `${defJson.data.providerID}/${defJson.data.id}`
        : "";

    const models: OpenCodeModelOption[] = (modJson.data ?? [])
      .filter((m) => m.enabled !== false && (!m.type || m.type === "chat"))
      .map((m) => {
        const key = `${m.providerID}/${m.id}`;
        return {
          key,
          providerID: m.providerID,
          id: m.id,
          name: m.name || m.id,
          isDefault: key === defKey,
        };
      })
      .sort((a, b) =>
        a.isDefault !== b.isDefault ? (a.isDefault ? -1 : 1) : a.name.localeCompare(b.name),
      );

    serverModelsCache.set(srv.id, { fetchedAt: Date.now(), models });
    return models;
  } catch {
    return cached?.models ?? [];
  }
}
