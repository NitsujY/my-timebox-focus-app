import { useState } from "react";
import { ModelSelect } from "../../components/ModelSelect";
import { SlashCommandMenu } from "../../components/SlashCommandMenu";
import { useApp } from "../../context/AppContext";
import { formatBytes } from "../../hooks/useFileAttachments";
import { shortModelLabel } from "../../lib/opencode";
import type { Task } from "../../lib/todoist/types";
import type { useTaskWorkspace } from "./useTaskWorkspace";

export function PromptComposerBar({
  task: t,
  ws,
  zen,
  isAgentActive,
  onMove,
  onPark,
  onDemote,
  onComplete,
  onInterrupt,
}: {
  task: Task;
  ws: ReturnType<typeof useTaskWorkspace>;
  zen: boolean;
  isAgentActive: boolean;
  onMove?: (t: Task) => void;
  onPark?: (reason?: string) => void;
  onDemote?: (t: Task) => void;
  onComplete?: () => void;
  onInterrupt?: () => void;
}) {
  const { oc } = useApp();
  const { slash, attachments } = ws;
  const [parkOpen, setParkOpen] = useState(false);
  const [parkReason, setParkReason] = useState("");

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (slash.isOpen && slash.filteredItems.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        slash.setSlashIndex((i) => (i + 1) % slash.filteredItems.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        slash.setSlashIndex(
          (i) => (i - 1 + slash.filteredItems.length) % slash.filteredItems.length,
        );
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.shiftKey)) {
        const picked = slash.filteredItems[slash.slashIndex] ?? slash.filteredItems[0];
        if (picked) {
          e.preventDefault();
          slash.applySelection(picked);
          return;
        }
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        slash.dismiss();
        return;
      }
    }
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      slash.resetForceOpen();
      void ws.submitToAgent();
    }
  };

  return (
    <div
      className={`relative mt-1.5 flex shrink-0 flex-col gap-1.5 rounded-xl border bg-zinc-950/95 px-2.5 py-1.5 transition-colors ${
        attachments.isDraggingFiles
          ? "border-orange-500 bg-orange-950/15 ring-2 ring-orange-500/30"
          : "border-zinc-800/90 focus-within:border-orange-500/60"
      }`}
      {...attachments.dragHandlers}
    >
      <input
        ref={attachments.fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void attachments.addFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {attachments.attachError && (
        <div className="flex items-center justify-between rounded-md border border-red-500/40 bg-red-950/40 px-2.5 py-1 text-[11px] text-red-300">
          <span>{attachments.attachError}</span>
          <button
            type="button"
            onClick={() => attachments.setAttachError(null)}
            className="ml-2 text-red-400 hover:text-red-200"
          >
            ×
          </button>
        </div>
      )}

      {attachments.attachedFiles.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {attachments.attachedFiles.map((f, idx) => (
            <div
              key={`${f.name || "att"}-${idx}`}
              className="flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900/90 px-2 py-1 text-[11px] text-zinc-200"
            >
              {f.mime?.startsWith("image/") ? (
                <img
                  src={f.uri}
                  alt={f.name || "Image"}
                  className="h-7 w-7 rounded border border-zinc-700 object-cover"
                />
              ) : (
                <span className="text-orange-300">📄</span>
              )}
              <span className="max-w-[150px] truncate font-mono">{f.name || "file"}</span>
              {f.size ? (
                <span className="font-mono text-[10px] text-zinc-500">{formatBytes(f.size)}</span>
              ) : null}
              <button
                type="button"
                onClick={() => attachments.removeAt(idx)}
                aria-label={`Remove ${f.name || "attachment"}`}
                className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="relative flex items-end gap-2">
        {slash.isOpen && (
          <SlashCommandMenu
            serverId={ws.server}
            items={slash.filteredItems}
            activeIndex={slash.slashIndex}
            onHover={slash.setSlashIndex}
            onSelect={slash.applySelection}
          />
        )}

        {ws.server && (
          <>
            <button
              type="button"
              onClick={slash.toggleButton}
              title="Browse /commands, skills, and tools"
              aria-label="Slash commands and skills"
              className="mb-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-zinc-800 bg-zinc-900 font-mono text-[11.5px] font-semibold text-zinc-400 transition-colors hover:border-orange-500/50 hover:text-orange-300"
            >
              /
            </button>
            <button
              type="button"
              onClick={() => attachments.fileInputRef.current?.click()}
              title="Attach image or document (or drag & drop / paste)"
              aria-label="Attach file"
              className="mb-0.5 inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded border border-zinc-800 bg-zinc-900 text-[12px] text-zinc-400 transition-colors hover:border-orange-500/50 hover:text-orange-300"
            >
              📎
            </button>
          </>
        )}

        <textarea
          ref={ws.promptRef}
          rows={zen && !ws.hasSessionOutput ? 4 : 1}
          value={ws.inputVal}
          onChange={(e) => {
            slash.resetForceOpen();
            ws.updateComposerText(e.target.value);
          }}
          onBlur={ws.flush}
          onKeyDown={handleKeyDown}
          onPaste={attachments.onPaste}
          placeholder={
            attachments.isDraggingFiles
              ? "Drop image or document to attach…"
              : !ws.server
                ? "Add notes, steps, or scratchpad for this focus session…"
                : ws.hasSessionOutput
                  ? `Steer OpenCode on ${ws.targetLabel}… (/ for skills · drop/paste files · ⌘↵ to send)`
                  : `Prompt for ${ws.targetLabel}… (/ for skills · drop/paste files · ⌘↵ to run)`
          }
          className="max-h-36 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent py-0.5 text-[13px] leading-relaxed text-zinc-100 outline-none placeholder:text-zinc-600 sm:text-[13.5px]"
        />

        <div className="flex shrink-0 items-center gap-1 pb-0.5 text-[12px]">
          {zen && ws.server && (
            <ModelSelect
              ariaLabel="OpenCode model"
              value={ws.model}
              onChange={ws.handleModelChange}
              models={ws.serverModels}
              favoriteModels={oc.ocConfig.favoriteModels ?? []}
              defaultLabel={
                ws.effectiveDefaultModel
                  ? `Default (${shortModelLabel(ws.effectiveDefaultModel, ws.serverModels)})`
                  : ws.defaultModelObj
                    ? `Default (${ws.defaultModelObj.name})`
                    : "Default model"
              }
              className="max-w-44 truncate rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-200 outline-none hover:border-zinc-700"
            />
          )}

          {!zen && onMove && (
            <button
              type="button"
              onClick={() => onMove(t)}
              className="inline-flex h-6.5 items-center rounded border border-zinc-800 bg-zinc-900 px-2 text-[11.5px] font-medium text-orange-400 hover:border-orange-500/50 hover:bg-zinc-800"
            >
              → Focus
            </button>
          )}
          {!zen && onPark && (
            parkOpen ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onPark(parkReason);
                  setParkReason("");
                  setParkOpen(false);
                }}
                className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-zinc-950 px-1.5 py-0.5"
              >
                <input
                  type="text"
                  autoFocus
                  value={parkReason}
                  onChange={(e) => setParkReason(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setParkOpen(false);
                      setParkReason("");
                    }
                  }}
                  placeholder="Waiting on… (optional)"
                  className="w-36 bg-transparent text-[11px] text-zinc-200 outline-none placeholder:text-zinc-600"
                />
                <button
                  type="submit"
                  className="rounded bg-amber-600/80 px-1.5 py-0.5 text-[10.5px] font-medium text-white hover:bg-amber-500"
                >
                  Park
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setParkOpen(false);
                    setParkReason("");
                  }}
                  className="px-0.5 text-[11px] text-zinc-500 hover:text-zinc-300"
                >
                  ×
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setParkOpen(true)}
                title="Park in Waiting (pending on something else)"
                className="inline-flex h-6.5 items-center rounded border border-zinc-800 bg-zinc-900 px-2 text-[11.5px] text-amber-300/90 hover:border-amber-500/50 hover:bg-zinc-800"
              >
                ⏸ Park
              </button>
            )
          )}
          {!zen && onDemote && (
            <button
              type="button"
              onClick={() => onDemote(t)}
              className="inline-flex h-6.5 items-center rounded px-1.5 text-[11.5px] text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
            >
              ↓ Backlog
            </button>
          )}
          {!zen && onComplete && (
            <button
              type="button"
              onClick={onComplete}
              className="inline-flex h-6.5 items-center rounded border border-zinc-800 bg-zinc-900 px-2 text-[11.5px] font-medium text-zinc-200 hover:border-zinc-700 hover:bg-zinc-800"
            >
              ✓ Done
            </button>
          )}
          {isAgentActive && onInterrupt && (
            <button
              type="button"
              onClick={() => {
                ws.setPendingSteer(null);
                onInterrupt();
              }}
              className="inline-flex h-6.5 items-center gap-1 rounded border border-red-500/40 bg-red-950/40 px-2 font-mono text-[11.5px] font-medium text-red-300 hover:bg-red-900/50"
            >
              ■ Stop
            </button>
          )}
          <button
            type="button"
            onClick={() => void ws.submitToAgent()}
            title={!ws.server ? "Start timer (⌘↵)" : ws.hasSessionOutput ? "Send (⌘↵)" : "Run (⌘↵)"}
            className="inline-flex h-6.5 cursor-pointer items-center gap-1 rounded bg-orange-600 px-2.5 text-[12px] font-medium text-white transition-colors hover:bg-orange-500"
          >
            {!ws.server
              ? "⏱ Start"
              : ws.hasSessionOutput
                ? "↑ Send"
                : onMove
                  ? "▶ Run & Focus →"
                  : ws.isTargetServerOnline
                    ? "▶ Run"
                    : "⏳ Queue"}
          </button>
        </div>
      </div>
    </div>
  );
}
