import type { OpenCodeSlashItem } from "../lib/opencode";

export function SlashCommandMenu({
  serverId,
  items,
  activeIndex,
  onHover,
  onSelect,
  floating = true,
}: {
  serverId: string;
  items: OpenCodeSlashItem[];
  activeIndex: number;
  onHover: (idx: number) => void;
  onSelect: (item: OpenCodeSlashItem) => void;
  floating?: boolean;
}) {
  if (items.length === 0) return null;
  const cls = floating
    ? "absolute bottom-full left-0 right-0 z-40 mb-1.5 max-h-60 overflow-y-auto rounded-xl border border-zinc-700/90 bg-zinc-950/98 p-1.5 shadow-2xl backdrop-blur-md"
    : "mx-2 mb-2 max-h-52 overflow-y-auto rounded-lg border border-zinc-700/90 bg-zinc-950 p-1 shadow-xl";

  return (
    <div role="listbox" aria-label="Slash commands, skills, and tools" className={cls}>
      <div className="mb-1 flex items-center justify-between border-b border-zinc-800/80 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
        <span>Commands · Skills · Tools ({serverId})</span>
        <span>↑↓ · Tab · Esc</span>
      </div>
      {items.map((item, idx) => {
        const active = idx === activeIndex;
        const badgeCls =
          item.kind === "command"
            ? "border-orange-500/40 bg-orange-950/50 text-orange-300"
            : item.kind === "skill"
              ? "border-sky-500/40 bg-sky-950/50 text-sky-300"
              : "border-emerald-500/40 bg-emerald-950/50 text-emerald-300";
        return (
          <button
            key={`${item.kind}:${item.id}`}
            type="button"
            role="option"
            aria-selected={active}
            onMouseEnter={() => onHover(idx)}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(item);
            }}
            className={`flex w-full items-start justify-between gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
              active ? "bg-zinc-800/90 text-zinc-100" : "text-zinc-300 hover:bg-zinc-900"
            }`}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[12px] font-semibold text-orange-400">
                  /{item.id}
                </span>
                {item.argHint && (
                  <span className="font-mono text-[10.5px] text-zinc-500">{item.argHint}</span>
                )}
              </div>
              <p className="truncate text-[11px] text-zinc-400">{item.description}</p>
            </div>
            <span
              className={`mt-0.5 shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider ${badgeCls}`}
            >
              {item.kind}
            </span>
          </button>
        );
      })}
    </div>
  );
}
