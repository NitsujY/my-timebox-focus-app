import { useApp } from "../../context/AppContext";

export function SystemSettingsTab({ onVerify }: { onVerify: () => void }) {
  const { oc } = useApp();

  return (
    <div className="space-y-6">
      <div className="space-y-3 rounded-lg border border-zinc-800/90 bg-zinc-900/40 p-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[13px] font-semibold text-zinc-100">
              Fleet Health &amp; Diagnostics
            </h3>
            <p className="text-[12px] text-zinc-500">
              Connectivity check and ping latency for each registered node.
            </p>
          </div>
          <button
            type="button"
            disabled={oc.ocVerifying}
            onClick={onVerify}
            className="rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] text-orange-400 hover:border-zinc-700 disabled:opacity-50"
          >
            {oc.ocVerifying ? "Testing…" : "Run test"}
          </button>
        </div>

        <div className="divide-y divide-zinc-800/60 rounded border border-zinc-800/80 bg-zinc-950/60 font-mono text-[12px]">
          {oc.ocConfig.servers.map((s) => {
            const v = oc.ocVerifyById[s.id];
            const online = oc.ocServerOnlineById[s.id] ?? v?.ok ?? false;
            const isAuthError = !online && v?.errorKind === "auth";
            const models = oc.ocModelsByServer[s.id] ?? [];
            return (
              <div key={s.id} className="flex items-center justify-between p-2.5">
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      online ? "bg-emerald-400" : isAuthError ? "bg-amber-400" : "bg-zinc-600"
                    }`}
                  />
                  <span className="text-zinc-200">{s.name}</span>
                  <span className="text-zinc-500">~{s.id}</span>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-zinc-400">
                  <span>{models.length} models</span>
                  <span className={isAuthError ? "text-amber-400" : ""}>
                    {v?.ok
                      ? `${v.latencyMs}ms`
                      : online
                        ? "connected"
                        : isAuthError
                          ? "auth failed (401)"
                          : "unreachable"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="space-y-2 rounded-lg border border-red-950/60 bg-red-950/10 p-4">
        <h3 className="text-[13px] font-semibold text-red-400">Danger Zone</h3>
        <p className="text-[12px] text-zinc-400">
          Clear your Todoist authentication tokens, OpenCode server registry, and all cached
          sessions.
        </p>
        <div className="pt-1">
          <button
            type="button"
            className="rounded border border-red-900/60 bg-red-950/40 px-3 py-1.5 text-[12px] font-medium text-red-300 hover:bg-red-900/40"
            onClick={() => {
              if (
                window.confirm(
                  "Are you sure you want to reset all tokens, server configs, and cached state?",
                )
              ) {
                localStorage.clear();
                location.reload();
              }
            }}
          >
            Reset token &amp; all local data
          </button>
        </div>
      </div>
    </div>
  );
}
