import { InlineMarkdown, SimpleMarkdown } from "../../components/Markdown";
import type { SessionTurn } from "../../lib/opencode";
import { TurnReasoningSteps } from "./TurnReasoningSteps";

export type TurnMeta = {
  role: "user" | "assistant";
  number: number;
  nextResponseIdx: number;
  prevPromptIdx: number;
};

export function SessionTurnCard({
  turn,
  meta,
  isTurnRunning,
  highlighted,
  copied,
  serverLabel,
  onCopy,
  onJump,
  cardRef,
}: {
  turn: SessionTurn;
  meta: TurnMeta;
  isTurnRunning: boolean;
  highlighted: boolean;
  copied: boolean;
  serverLabel: string;
  onCopy: (id: string, text: string) => void;
  onJump: (idx: number) => void;
  cardRef: (el: HTMLDivElement | null) => void;
}) {
  const timeStr = turn.timestamp
    ? new Date(turn.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : null;

  if (turn.role === "user") {
    return (
      <div
        ref={cardRef}
        data-turn-id={turn.id}
        data-turn-role="user"
        className={`space-y-1.5 rounded-lg border border-zinc-800/90 border-l-[3px] border-l-amber-500 bg-gradient-to-r from-amber-500/[0.06] via-zinc-900/85 to-zinc-900/70 px-3 py-2 shadow-sm transition-[box-shadow,ring-color] duration-150 ${
          highlighted ? "ring-2 ring-amber-400/80 shadow-lg shadow-amber-500/10" : ""
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800/60 pb-1 font-mono text-[10px] tracking-wider text-zinc-400">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/15 px-1.5 py-0.2 font-mono text-[9.5px] font-semibold tracking-wider text-amber-300">
              PROMPT #{meta.number}
            </span>
            <span className="text-[9.5px] font-medium uppercase text-zinc-400">You</span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {timeStr && <span className="mr-1 font-mono text-[10px] text-zinc-500">{timeStr}</span>}
            {turn.text && (
              <button
                type="button"
                onClick={() => onCopy(turn.id, turn.text)}
                className="inline-flex items-center gap-1 rounded border border-zinc-700/60 bg-zinc-800/70 px-1.5 py-0.2 font-mono text-[9.5px] text-zinc-400 transition-colors hover:border-zinc-500 hover:text-zinc-200"
              >
                {copied ? <span className="font-medium text-emerald-400">Copied</span> : "Copy"}
              </button>
            )}
            {meta.nextResponseIdx >= 0 && (
              <button
                type="button"
                onClick={() => onJump(meta.nextResponseIdx)}
                className="inline-flex items-center gap-1 rounded border border-zinc-700/60 bg-zinc-800/80 px-1.5 py-0.2 font-mono text-[9.5px] text-zinc-300 transition-colors hover:border-zinc-500 hover:text-white"
              >
                Response ↓
              </button>
            )}
          </div>
        </div>

        {turn.files && turn.files.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-0.5">
            {turn.files.map((f, fIdx) =>
              f.mime?.startsWith("image/") && f.data ? (
                <div
                  key={`${f.name || "img"}-${fIdx}`}
                  className="overflow-hidden rounded-md border border-zinc-700/80 bg-zinc-950/90"
                >
                  <img
                    src={`data:${f.mime};base64,${f.data}`}
                    alt={f.name || "Attached image"}
                    className="max-h-40 max-w-[220px] object-contain"
                  />
                  {f.name && (
                    <div className="truncate px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                      {f.name}
                    </div>
                  )}
                </div>
              ) : (
                <div
                  key={`${f.name || "file"}-${fIdx}`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700/80 bg-zinc-950/80 px-2 py-1 font-mono text-[11px] text-zinc-300"
                >
                  <span className="text-amber-300">📎</span>
                  <span className="max-w-[200px] truncate">{f.name || f.mime || "Attachment"}</span>
                </div>
              ),
            )}
          </div>
        )}
        {turn.text && (
          <p className="whitespace-pre-wrap text-[13.5px] font-normal leading-relaxed text-zinc-100">
            <InlineMarkdown text={turn.text} />
          </p>
        )}
      </div>
    );
  }

  return (
    <div
      ref={cardRef}
      data-turn-id={turn.id}
      data-turn-role="assistant"
      className={`space-y-2 rounded-lg border border-zinc-800/80 border-l-[3px] border-l-sky-500/70 bg-zinc-950/75 px-3 py-2.5 transition-[box-shadow,ring-color] duration-150 ${
        highlighted ? "ring-2 ring-sky-400/80 shadow-lg shadow-sky-500/10" : ""
      }`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800/60 pb-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.2 font-mono text-[9.5px] font-semibold tracking-wider text-sky-300">
            RESPONSE #{meta.number}
          </span>
          <span className="truncate font-mono text-[10.5px] text-zinc-400">{serverLabel}</span>
          {isTurnRunning && (
            <span className="inline-flex items-center gap-1 rounded border border-orange-500/30 bg-orange-500/15 px-1.5 py-0.2 font-mono text-[9.5px] text-orange-300">
              <span className="h-1.5 w-1.5 rounded-full bg-orange-500 animate-pulse" />
              Responding…
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {timeStr && <span className="mr-1 font-mono text-[10px] text-zinc-500">{timeStr}</span>}
          {turn.text && (
            <button
              type="button"
              onClick={() => onCopy(turn.id, turn.text)}
              className="inline-flex items-center gap-1 rounded border border-zinc-700/60 bg-zinc-800/70 px-1.5 py-0.2 font-mono text-[9.5px] text-zinc-400 transition-colors hover:border-zinc-500 hover:text-zinc-200"
            >
              {copied ? <span className="font-medium text-emerald-400">Copied</span> : "Copy"}
            </button>
          )}
          {meta.prevPromptIdx >= 0 && (
            <button
              type="button"
              onClick={() => onJump(meta.prevPromptIdx)}
              className="inline-flex items-center gap-1 rounded border border-zinc-700/60 bg-zinc-800/80 px-1.5 py-0.2 font-mono text-[9.5px] text-zinc-300 transition-colors hover:border-zinc-500 hover:text-white"
            >
              ↑ Prompt
            </button>
          )}
        </div>
      </div>

      <TurnReasoningSteps
        steps={turn.steps}
        hasOpaqueReasoning={turn.hasOpaqueReasoning}
        isRunning={isTurnRunning}
      />

      {turn.text ? (
        <div className="pt-0.5">
          <SimpleMarkdown text={turn.text} />
        </div>
      ) : isTurnRunning ? (
        <div className="flex items-center gap-2 rounded-lg border border-zinc-800/50 bg-zinc-900/40 px-3 py-2 font-mono text-[11.5px] text-zinc-400">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500 animate-pulse" />
          <span>{serverLabel} is responding…</span>
        </div>
      ) : null}
    </div>
  );
}
