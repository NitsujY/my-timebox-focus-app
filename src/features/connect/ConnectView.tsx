import { useEffect, useState } from "react";
import { startOAuth } from "../../lib/auth";
import { loadOpenCodeConfig } from "../../lib/opencode";
import { load } from "../../lib/storage";
import { btn, input } from "../../lib/styles";
import { api, arr } from "../../lib/todoist/api";
import type { Project } from "../../lib/todoist/types";

export function ConnectView({
  token: initial,
  error: oauthError,
  onDone,
}: {
  token: string;
  error?: string;
  onDone: (token: string, projectId: string) => void;
}) {
  const [token, setToken] = useState(initial);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [err, setErr] = useState(oauthError ?? "");

  const fetchProjects = async () => {
    setErr("");
    const cleanToken = token.trim();
    if (!cleanToken) return;
    try {
      const ps = arr<Project & { is_inbox_project?: boolean; inbox_project?: boolean }>(
        await api(cleanToken, "/projects", "GET", undefined, {
          noRefresh: cleanToken !== load("tb_token", "").trim(),
        }),
      );
      const pick =
        ps.find((p) => !p.is_inbox_project && !p.inbox_project && p.name !== "Inbox") ?? ps[0];
      if (pick) onDone(cleanToken, pick.id);
      else setProjects(ps);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const ocCfg = loadOpenCodeConfig();
      const isOcPass =
        Boolean(cleanToken) &&
        (ocCfg.password?.trim() === cleanToken ||
          ocCfg.servers.some((s) => s.password?.trim() === cleanToken));
      if (isOcPass) {
        setErr(
          "That's your OpenCode password — paste your Todoist API token here (or click Connect with Todoist above).",
        );
      } else if (msg.startsWith("401 ") || msg.startsWith("403 ")) {
        setErr(
          `Todoist rejected the token (${msg}). Get your personal API token at Todoist Settings → Integrations → Developer, or click "Connect with Todoist" above.`,
        );
      } else {
        setErr(`Couldn't load projects (${msg}) — check your connection and retry`);
      }
    }
  };

  useEffect(() => {
    if (initial) void fetchProjects();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="w-full max-w-sm space-y-4 px-4">
        <h1 className="text-[20px] font-semibold">Connect TaskToRun to Todoist</h1>
        <button
          type="button"
          className="w-full rounded-md bg-orange-600 px-3 py-2 text-[15px] font-medium text-white transition-colors duration-150 hover:bg-orange-500"
          onClick={startOAuth}
        >
          Connect with Todoist
        </button>
        <div className="flex items-center gap-3 text-[12px] text-zinc-600">
          <span className="h-px flex-1 bg-zinc-800" />
          or paste an API token
          <span className="h-px flex-1 bg-zinc-800" />
        </div>
        <input
          className={input}
          type="password"
          placeholder="API token"
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
        {err && <p className="text-[13px] text-zinc-500">{err}</p>}
        {!projects ? (
          <button
            type="button"
            className={`${btn} text-orange-500 disabled:opacity-40`}
            disabled={!token}
            onClick={() => void fetchProjects()}
          >
            Load projects
          </button>
        ) : (
          <ul className="divide-y divide-zinc-800">
            {projects.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="w-full rounded-md px-2 py-2 text-left text-[15px] transition-colors duration-150 hover:bg-zinc-900"
                  onClick={() => onDone(token, p.id)}
                >
                  {p.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
