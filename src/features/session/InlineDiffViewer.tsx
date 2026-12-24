import { useState } from "react";
import type { SessionFileDiff } from "../../lib/opencode";

export function InlineDiffViewer({
  files,
  onAcceptAndComplete,
}: {
  files: SessionFileDiff[];
  onAcceptAndComplete?: () => void;
}) {
  const [activeIdx, setActiveIdx] = useState(0);
  if (files.length === 0) return null;
  const safeIdx = activeIdx < files.length ? activeIdx : 0;
  const activeFile = files[safeIdx];
  const patchLines = activeFile.patch ? activeFile.patch.split("\n") : [];

  return (
    <div
      className="mt-2.5 overflow-hidden rounded-lg border border-zinc-800/90 bg-zinc-950 font-mono text-[11px]"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 bg-zinc-900/70 px-2.5 py-1.5">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {files.map((f, idx) => (
            <button
              key={f.file}
              type="button"
              onClick={() => setActiveIdx(idx)}
              className={`inline-flex shrink-0 items-center gap-1 rounded px-2 py-0.5 transition-colors ${
                idx === safeIdx ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
              }`}
              title={f.file}
            >
              <span>{f.shortFile}</span>
              <span className="text-emerald-400">+{f.additions}</span>
              <span className="text-red-400">-{f.deletions}</span>
            </button>
          ))}
        </div>
        {onAcceptAndComplete && (
          <button
            type="button"
            onClick={onAcceptAndComplete}
            className="shrink-0 rounded border border-emerald-500/40 bg-emerald-600/20 px-2 py-0.5 font-sans text-[11px] font-medium text-emerald-300 transition-colors hover:bg-emerald-600/30"
          >
            ✓ Accept &amp; Mark Done
          </button>
        )}
      </div>

      <div className="space-y-0.5 overflow-x-auto p-2.5 leading-relaxed">
        {patchLines.length === 0 ? (
          <div className="text-zinc-500">
            Modified {activeFile.file} (+{activeFile.additions} -{activeFile.deletions})
          </div>
        ) : (
          patchLines.map((line, i) => {
            const isAdd = line.startsWith("+") && !line.startsWith("+++");
            const isDel = line.startsWith("-") && !line.startsWith("---");
            const isHunk = line.startsWith("@@");
            return (
              <div
                key={i}
                className={`whitespace-pre rounded-sm px-1.5 ${
                  isAdd
                    ? "bg-emerald-500/12 text-emerald-300"
                    : isDel
                      ? "bg-red-500/12 text-red-300"
                      : isHunk
                        ? "text-zinc-500"
                        : "text-zinc-400"
                }`}
              >
                {line}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
