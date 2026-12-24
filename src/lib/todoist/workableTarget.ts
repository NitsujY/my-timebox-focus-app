import type { OpenCodeServer } from "../opencode/types.ts";
import { load, save } from "../storage.ts";

const LAST_WORKABLE_TARGET_KEY = "tb_last_workable_target";

export type WorkableTarget = {
  server: string;
  repo?: string;
  model?: string;
};

export function saveLastWorkableTarget(target: WorkableTarget) {
  if (!target.server) return;
  save(LAST_WORKABLE_TARGET_KEY, {
    server: target.server,
    ...(target.repo ? { repo: target.repo } : {}),
  });
}

export function resolveLastWorkableTarget(
  ocServers: OpenCodeServer[],
  ocServerOnlineById: Record<string, boolean>,
  defaultServerId: string,
): WorkableTarget {
  const saved = load<WorkableTarget | null>(LAST_WORKABLE_TARGET_KEY, null);
  const hasServer = (id?: string) => Boolean(id && ocServers.some((s) => s.id === id));
  const isOnline = (id?: string) => Boolean(id && hasServer(id) && ocServerOnlineById[id]);

  if (saved?.server && isOnline(saved.server)) return saved;
  if (isOnline(defaultServerId)) return { server: defaultServerId };
  const firstOnline = ocServers.find((s) => ocServerOnlineById[s.id]);
  if (firstOnline) return { server: firstOnline.id };
  if (saved?.server && hasServer(saved.server)) return saved;
  if (hasServer(defaultServerId)) return { server: defaultServerId };
  return { server: ocServers[0]?.id || defaultServerId || "" };
}
