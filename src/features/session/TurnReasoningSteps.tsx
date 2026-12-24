import { useState } from "react";
import { SimpleMarkdown } from "../../components/Markdown";
import type { SessionStepItem } from "../../lib/opencode";

export function TurnReasoningSteps({
  steps,
  hasOpaqueReasoning,
  isRunning,
}: {
  steps: SessionStepItem[];
  hasOpaqueReasoning?: boolean;
  isRunning?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const reasoningSteps = steps.filter(
    (s): s is Extract<SessionStepItem, { kind: "reasoning" }> => s.kind === "reasoning",
  );
  const toolSteps = steps.filter(
    (s): s is Extract<SessionStepItem, { kind: "tool" }> => s.kind === "tool",
  );
  const hasReasoning = reasoningSteps.length > 0 || Boolean(hasOpaqueReasoning);
  const totalCount = steps.length + (hasOpaqueReasoning && reasoningSteps.length === 0 ? 1 : 0);

  if (totalCount === 0 && !isRunning) return null;

  const runningTool = [...toolSteps].reverse().find((s) => s.status === "running");
  const lastTool = toolSteps[toolSteps.length - 1];
  const uniqueTools = Array.from(new Set(toolSteps.map((s) => s.name))).slice(0, 4);
  const toolSuffix = uniqueTools.length ? ` (${uniqueTools.join(", ")})` : "";

  const headerText = isRunning
    ? runningTool
      ? `Running ${runningTool.label}`
      : lastTool
        ? `Working · ${lastTool.label}`
        : "Thinking…"
    : hasReasoning && toolSteps.length > 0
      ? `Reasoning & ${toolSteps.length} ${toolSteps.length === 1 ? "step" : "steps"}${toolSuffix}`
      : hasReasoning
        ? reasoningSteps.length > 1
          ? `Reasoning (${reasoningSteps.length} thoughts)`
          : "Reasoning"
        : `${toolSteps.length} ${toolSteps.length === 1 ? "step" : "steps"}${toolSuffix}`;

  return (
    <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/70 text-[12px]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left font-mono text-[11px] text-zinc-400 transition-colors hover:text-zinc-200"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-zinc-500">{open ? "▾" : "▸"}</span>
          {isRunning && (
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500 animate-pulse" />
          )}
          <span className={`truncate ${isRunning ? "font-medium text-zinc-200" : "text-zinc-400"}`}>
            {headerText}
          </span>
        </div>
        {totalCount > 0 && (
          <span className="shrink-0 text-[10px] text-zinc-500">
            {open ? "Hide" : `${totalCount} ${totalCount === 1 ? "item" : "items"}`}
          </span>
        )}
      </button>

      {open && totalCount > 0 && (
        <div className="space-y-2 border-t border-zinc-800/70 px-3 py-2.5">
          {hasOpaqueReasoning && reasoningSteps.length === 0 && (
            <div className="flex items-center gap-2 font-mono text-[11px] italic text-zinc-500">
              <span>✦</span>
              <span>Model reasoning</span>
            </div>
          )}
          {steps.map((step, idx) =>
            step.kind === "reasoning" ? (
              <div
                key={idx}
                className="border-l-2 border-zinc-700/80 py-0.5 pl-2.5 text-[12px] leading-relaxed text-zinc-400"
              >
                <SimpleMarkdown text={step.text} />
              </div>
            ) : (
              <div
                key={idx}
                className={`flex items-center gap-2 font-mono text-[11px] ${
                  step.status === "running"
                    ? "font-medium text-zinc-100"
                    : step.status === "error"
                      ? "text-red-400"
                      : "text-zinc-400"
                }`}
              >
                {step.status === "running" ? (
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500 animate-pulse" />
                ) : step.status === "error" ? (
                  <span className="shrink-0 text-red-400">✕</span>
                ) : (
                  <span className="shrink-0 text-zinc-500">✓</span>
                )}
                <span className="shrink-0 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300">
                  {step.name}
                </span>
                {step.detail && <span className="truncate text-zinc-400">{step.detail}</span>}
              </div>
            ),
          )}
        </div>
      )}
    </div>
  );
}
