import { useEffect, useState, type FormEvent } from "react";
import { useApp } from "../context/AppContext";
import { resolveOpenCodeBase } from "../lib/opencode";

export function AuthPasswordModal() {
  const { oc, setView, showToast } = useApp();
  const srv = oc.ocConfig.servers.find((s) => s.id === oc.authPromptServerId);

  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [showPass, setShowPass] = useState(false);

  useEffect(() => {
    if (srv) {
      setPassword(srv.password || "");
      setError("");
      setShowPass(false);
    }
  }, [srv?.id]);

  if (!srv) return null;

  const copyCmd = `python3 -c 'import json,os; print(json.load(open(os.path.expanduser("~/.config/opencode/service.json")))["password"], end="")' | pbcopy`;
  const dismiss = () => {
    setError("");
    oc.dismissAuthPrompt(srv.id);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const clean = password.trim();
    if (!clean) {
      setError("Please enter the OpenCode password.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await oc.saveServerPassword(srv.id, clean);
      if (!res.ok) setError(res.error || "Failed to authenticate.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={dismiss}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md space-y-4 rounded-xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              OpenCode Password Required — {srv.name}
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              <span className="font-mono text-zinc-300">{resolveOpenCodeBase(srv.endpoint)}</span>{" "}
              returned HTTP 401. Paste your password to connect and run queued tasks.
            </p>
          </div>
          <button
            type="button"
            onClick={dismiss}
            className="rounded px-1.5 py-0.5 text-xs text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
            aria-label="Dismiss"
          >
            ✕
          </button>
        </div>

        {srv.id === "local" && (
          <div className="space-y-1.5 rounded-lg border border-zinc-800 bg-zinc-950/90 p-2.5 text-[11px] text-zinc-400">
            <div className="flex items-center justify-between gap-2">
              <span>
                Find it in <code className="text-zinc-200">~/.config/opencode/service.json</code>
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(copyCmd);
                  showToast("Copied command to clipboard");
                }}
                className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10.5px] font-medium text-zinc-200 hover:bg-zinc-800"
              >
                Copy terminal cmd
              </button>
            </div>
            <div className="select-all truncate font-mono text-[10px] text-zinc-500">{copyCmd}</div>
          </div>
        )}

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-zinc-300">Password</label>
          <div className="flex items-center gap-2">
            <input
              type={showPass ? "text" : "password"}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError("");
              }}
              placeholder="Paste OpenCode password…"
              autoFocus
              className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-orange-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-[11px] text-zinc-400 hover:text-zinc-200"
            >
              {showPass ? "Hide" : "Show"}
            </button>
          </div>
          {error && <p className="text-[11px] text-red-400">{error}</p>}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              dismiss();
              setView("settings");
            }}
            className="text-xs text-zinc-400 hover:text-zinc-200"
          >
            Open Settings →
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={dismiss}
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
            >
              Not now
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-orange-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-orange-500 disabled:opacity-50"
            >
              {saving ? "Connecting…" : "Save & Connect"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
