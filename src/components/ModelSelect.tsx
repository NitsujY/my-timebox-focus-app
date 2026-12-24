import { useMemo, useState } from "react";
import { shortModelLabel, type OpenCodeModelOption } from "../lib/opencode";

export function ModelSelect({
  value,
  onChange,
  models,
  favoriteModels = [],
  defaultLabel,
  ariaLabel = "OpenCode model",
  title,
  className = "",
  wrapperClassName = "inline-flex items-center gap-1 min-w-0",
}: {
  value: string;
  onChange: (val: string) => void;
  models: OpenCodeModelOption[];
  favoriteModels?: string[];
  defaultLabel: string;
  ariaLabel?: string;
  title?: string;
  className?: string;
  wrapperClassName?: string;
}) {
  const [showAll, setShowAll] = useState(false);
  const favSet = useMemo(() => new Set(favoriteModels), [favoriteModels]);
  const favModels = useMemo(() => models.filter((m) => favSet.has(m.key)), [models, favSet]);
  const hasFavFilter = favModels.length > 0;
  const visibleModels = hasFavFilter && !showAll ? favModels : models;

  return (
    <span className={wrapperClassName}>
      <select
        aria-label={ariaLabel}
        title={title}
        value={value}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "__expand_all__") return setShowAll(true);
          if (v === "__collapse_favs__") return setShowAll(false);
          onChange(v);
        }}
        className={className}
      >
        <option value="">{defaultLabel}</option>
        {value && !visibleModels.some((m) => m.key === value) && (
          <option value={value}>{shortModelLabel(value, models)}</option>
        )}
        {visibleModels.map((m) => (
          <option key={m.key} value={m.key}>
            {hasFavFilter && showAll && favSet.has(m.key) ? "★ " : ""}
            {m.name} ({m.providerID}){m.isDefault ? " [node default]" : ""}
          </option>
        ))}
        {hasFavFilter && !showAll && models.length > favModels.length && (
          <option value="__expand_all__">＋ Show all models ({models.length})…</option>
        )}
        {hasFavFilter && showAll && (
          <option value="__collapse_favs__">★ Favorites only ({favModels.length})</option>
        )}
      </select>
      {hasFavFilter && models.length > favModels.length && (
        <button
          type="button"
          onClick={() => setShowAll((prev) => !prev)}
          title={
            showAll
              ? `Show only ${favModels.length} favorite model(s)`
              : `Expand to all ${models.length} models`
          }
          className="shrink-0 rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
        >
          {showAll ? `★ ${favModels.length}` : `All (${models.length})`}
        </button>
      )}
    </span>
  );
}
