import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SessionTurn } from "../../lib/opencode";
import { SessionTurnCard, type TurnMeta } from "./SessionTurnCard";

export type PendingSteer = {
  text: string;
  sentAt: number;
  files?: Array<{ name?: string; mime: string; data?: string }>;
};

export function SessionThread({
  turns,
  pendingSteer,
  isRunning,
  serverLabel,
  fallbackText,
  fallbackTool,
}: {
  turns: SessionTurn[];
  pendingSteer: PendingSteer | null;
  isRunning: boolean;
  serverLabel: string;
  fallbackText?: string;
  fallbackTool?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const turnRefs = useRef<(HTMLDivElement | null)[]>([]);
  const highlightTimerRef = useRef<number | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const displayTurns = useMemo(() => {
    const list: SessionTurn[] = [...turns];
    if (list.length === 0 && (fallbackText || fallbackTool)) {
      list.push({
        id: "fallback-assistant",
        role: "assistant",
        text: fallbackText || "",
        tools: fallbackTool ? [fallbackTool] : [],
        steps: fallbackTool
          ? [{ kind: "tool", name: fallbackTool, detail: "", label: fallbackTool, status: "running" }]
          : [],
      });
    }
    if (pendingSteer) {
      const clean = pendingSteer.text.trim();
      const exists = list.some(
        (t) =>
          t.role === "user" &&
          (t.text.trim() === clean ||
            (t.timestamp != null && t.timestamp >= pendingSteer.sentAt - 2000)),
      );
      if (!exists && (clean || (pendingSteer.files && pendingSteer.files.length > 0))) {
        list.push({
          id: `pending-user-${pendingSteer.sentAt}`,
          role: "user",
          text: clean,
          ...(pendingSteer.files?.length ? { files: pendingSteer.files } : {}),
          tools: [],
          steps: [],
          timestamp: pendingSteer.sentAt,
        });
        list.push({
          id: `pending-asst-${pendingSteer.sentAt}`,
          role: "assistant",
          text: "",
          tools: [],
          steps: [],
          isStreaming: true,
          timestamp: pendingSteer.sentAt,
        });
      }
    }
    const last = list[list.length - 1];
    if (last && last.role === "user" && (isRunning || pendingSteer)) {
      list.push({
        id: `live-asst-${last.id}`,
        role: "assistant",
        text: "",
        tools: [],
        steps: [],
        isStreaming: true,
      });
    }
    return list;
  }, [turns, pendingSteer, isRunning, fallbackText, fallbackTool]);

  const turnMeta = useMemo(() => {
    let prompts = 0;
    let responses = 0;
    const metaList: TurnMeta[] = displayTurns.map((t) =>
      t.role === "user"
        ? { role: "user", number: ++prompts, nextResponseIdx: -1, prevPromptIdx: -1 }
        : { role: "assistant", number: ++responses, nextResponseIdx: -1, prevPromptIdx: -1 },
    );
    for (let i = 0; i < displayTurns.length; i++) {
      if (displayTurns[i].role === "user") {
        for (let j = i + 1; j < displayTurns.length; j++) {
          if (displayTurns[j].role === "assistant") {
            metaList[i].nextResponseIdx = j;
            break;
          }
        }
      } else {
        for (let j = i - 1; j >= 0; j--) {
          if (displayTurns[j].role === "user") {
            metaList[i].prevPromptIdx = j;
            break;
          }
        }
      }
    }
    return { metaList, totalPrompts: prompts, totalResponses: responses };
  }, [displayTurns]);

  const scrollToTurn = useCallback(
    (targetIdx: number) => {
      if (targetIdx < 0 || targetIdx >= displayTurns.length) return;
      setActiveIndex(targetIdx);
      const targetTurn = displayTurns[targetIdx];
      if (targetTurn) {
        setHighlightedId(targetTurn.id);
        if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = window.setTimeout(() => setHighlightedId(null), 1600);
      }
      const el = turnRefs.current[targetIdx];
      if (!el) return;
      const scrollContainer = el.closest(".overflow-y-auto") as HTMLElement | null;
      if (scrollContainer) {
        const top =
          el.getBoundingClientRect().top -
          scrollContainer.getBoundingClientRect().top +
          scrollContainer.scrollTop -
          48;
        scrollContainer.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
      } else {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    },
    [displayTurns],
  );

  const handleContainerScroll = useCallback(() => {
    const scrollContainer = containerRef.current?.closest(".overflow-y-auto") as HTMLElement | null;
    if (!scrollContainer) return;
    const distFromBottom =
      scrollContainer.scrollHeight - scrollContainer.scrollTop - scrollContainer.clientHeight;
    if (distFromBottom < 40 && displayTurns.length > 0) {
      setActiveIndex((prev) => (prev !== displayTurns.length - 1 ? displayTurns.length - 1 : prev));
      return;
    }
    const threshold = scrollContainer.getBoundingClientRect().top + 50;
    let bestIdx = 0;
    let minDiff = Infinity;
    for (let i = 0; i < displayTurns.length; i++) {
      const el = turnRefs.current[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.top <= threshold && rect.bottom >= threshold) {
        bestIdx = i;
        break;
      }
      const diff = Math.abs(rect.top - threshold);
      if (diff < minDiff) {
        minDiff = diff;
        bestIdx = i;
      }
    }
    setActiveIndex((prev) => (prev !== bestIdx ? bestIdx : prev));
  }, [displayTurns.length]);

  useEffect(() => {
    const scrollContainer = containerRef.current?.closest(".overflow-y-auto") as HTMLElement | null;
    if (!scrollContainer) return;
    handleContainerScroll();
    let ticking = false;
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(() => {
          handleContainerScroll();
          ticking = false;
        });
      }
    };
    scrollContainer.addEventListener("scroll", onScroll, { passive: true });
    return () => scrollContainer.removeEventListener("scroll", onScroll);
  }, [handleContainerScroll]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (displayTurns.length <= 1 || !e.altKey) return;
      if (e.key === "ArrowUp") {
        e.preventDefault();
        scrollToTurn(Math.max(0, activeIndex - 1));
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        scrollToTurn(Math.min(displayTurns.length - 1, activeIndex + 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, displayTurns.length, scrollToTurn]);

  useEffect(
    () => () => {
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    },
    [],
  );

  const copyText = (id: string, text: string) => {
    if (!text) return;
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopiedId(id);
        window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
      })
      .catch(() => {});
  };

  if (displayTurns.length === 0) return null;
  const currentTurn = displayTurns[activeIndex] ?? displayTurns[0];
  const currentMeta = turnMeta.metaList[activeIndex] ?? turnMeta.metaList[0];

  return (
    <div ref={containerRef} className="relative space-y-2">
      {displayTurns.length > 1 && (
        <div className="sticky top-0 z-20 -mx-1 bg-zinc-950/85 px-1 py-0.5 backdrop-blur-md">
          <div className="flex items-center justify-between gap-2 rounded-md border border-zinc-800/80 bg-zinc-900/90 px-2 py-1 shadow-sm">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                {currentTurn.role === "user" ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                    Prompt #{currentMeta.number}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 font-semibold text-sky-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                    Response #{currentMeta.number}
                  </span>
                )}
              </span>
              <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                ({activeIndex + 1}/{displayTurns.length})
              </span>
              <span className="hidden items-center gap-1 border-l border-zinc-800 pl-2 font-mono text-[10px] text-zinc-400 sm:inline-flex">
                <span>
                  {turnMeta.totalPrompts} {turnMeta.totalPrompts === 1 ? "prompt" : "prompts"}
                </span>
                <span>·</span>
                <span>
                  {turnMeta.totalResponses}{" "}
                  {turnMeta.totalResponses === 1 ? "response" : "responses"}
                </span>
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => scrollToTurn(activeIndex - 1)}
                disabled={activeIndex <= 0}
                className="inline-flex items-center gap-0.5 rounded border border-zinc-700/60 bg-zinc-800/80 px-1.5 py-0.2 font-mono text-[10px] font-medium text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white disabled:pointer-events-none disabled:opacity-30"
                title="Previous [Alt+↑]"
              >
                ↑ Up
              </button>
              <button
                type="button"
                onClick={() => scrollToTurn(activeIndex + 1)}
                disabled={activeIndex >= displayTurns.length - 1}
                className="inline-flex items-center gap-0.5 rounded border border-zinc-700/60 bg-zinc-800/80 px-1.5 py-0.2 font-mono text-[10px] font-medium text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white disabled:pointer-events-none disabled:opacity-30"
                title="Next [Alt+↓]"
              >
                Down ↓
              </button>
              {activeIndex < displayTurns.length - 1 && (
                <button
                  type="button"
                  onClick={() => scrollToTurn(displayTurns.length - 1)}
                  className="inline-flex items-center rounded border border-zinc-700/60 bg-zinc-800/60 px-1.5 py-0.2 font-mono text-[10px] text-zinc-400 hover:border-zinc-500 hover:text-zinc-200"
                  title="Jump to latest"
                >
                  ⇊
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {displayTurns.map((turn, idx) => (
        <SessionTurnCard
          key={turn.id}
          turn={turn}
          meta={turnMeta.metaList[idx]}
          isTurnRunning={
            turn.role === "assistant" &&
            idx === displayTurns.length - 1 &&
            (isRunning || Boolean(turn.isStreaming) || Boolean(pendingSteer))
          }
          highlighted={highlightedId === turn.id}
          copied={copiedId === turn.id}
          serverLabel={serverLabel}
          onCopy={copyText}
          onJump={scrollToTurn}
          cardRef={(el) => {
            turnRefs.current[idx] = el;
          }}
        />
      ))}
    </div>
  );
}
