import { useEffect, useState } from "react";
import { visibleFormFields, type OpenCodeFormRequest, type OpenCodePermissionRequest } from "../lib/opencode";

type Decision = "once" | "always" | "reject";

export function PermissionCard({ permission, onApprove }: {
  permission: OpenCodePermissionRequest;
  onApprove: (decision: Decision) => Promise<void>;
}) {
  const [pending, setPending] = useState<Decision>();
  const reply = async (decision: Decision) => {
    setPending(decision);
    try {
      await onApprove(decision);
    } finally {
      setPending(undefined);
    }
  };
  return (
    <fieldset disabled={!!pending} aria-busy={!!pending}
      className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-orange-500/40 bg-zinc-950 px-3 py-2 text-[12px]">
      <div className="min-w-0 truncate font-mono text-zinc-200">
        <span className="text-orange-400">Allow {permission.action}: </span>
        {permission.resources.join(" ")}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {(["once", "always", "reject"] as const).map(decision => (
          <button type="button" key={decision} aria-pressed={pending === decision}
            className="rounded border border-zinc-700 px-2.5 py-1 text-zinc-200 hover:bg-zinc-900 aria-pressed:bg-orange-600"
            onClick={() => void reply(decision)}>
            {decision === "once" ? "Allow once" : decision === "always" ? "Always" : "Reject"}
            {pending === decision && <span role="status"> · Sending…</span>}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function QuestionFormCard({
  form,
  fallbackTitle,
  variant = "stage",
  selectedByField: controlledSelected,
  onSelectedChange,
  onSubmitAnswers,
  onSteer,
}: {
  form: OpenCodeFormRequest;
  fallbackTitle?: string;
  variant?: "compact" | "stage" | "zen";
  selectedByField?: Record<string, string | string[]>;
  onSelectedChange?: (next: Record<string, string | string[]>) => void;
  onSubmitAnswers: (
    answers: Record<string, string | string[]>,
    summaryLabel: string,
    steerPrompt?: string,
  ) => Promise<boolean>;
  onSteer: (steerText: string) => void;
}) {
  const [internalSelected, setInternalSelected] = useState<Record<string, string | string[]>>({});
  const [inlineSteer, setInlineSteer] = useState("");
  const [submittingId, setSubmittingId] = useState<string>();
  const submitting = submittingId === form.id;
  const submit = async (...args: Parameters<typeof onSubmitAnswers>) => {
    if (submitting) return;
    setSubmittingId(form.id);
    try {
      await onSubmitAnswers(...args);
    } finally {
      setSubmittingId(current => current === form.id ? undefined : current);
    }
  };
  const selected = controlledSelected ?? internalSelected;

  const updateSelected = (next: Record<string, string | string[]>) => {
    if (onSelectedChange) {
      onSelectedChange(next);
    } else {
      setInternalSelected(next);
    }
  };

  useEffect(() => {
    setInternalSelected({});
    setInlineSteer("");
  }, [form.id]);

  const visibleFields = visibleFormFields(form, selected);
  const isMulti =
    form.fields.length > 1 || form.fields.some((f) => f.type === "multiselect");
  const selectedCount = visibleFields.filter(f => (selected[f.key] ?? ("default" in f ? f.default : undefined)) !== undefined).length;
  const hasSelections = selectedCount > 0;
  const cleanSteer = inlineSteer.trim();

  const buildSummaryLabel = (ans: Record<string, string | string[]>) => {
    const parts: string[] = [];
    for (const f of form.fields) {
      const v = ans[f.key];
      if (v === undefined) continue;
      if (Array.isArray(v)) {
        if (v.length > 0) parts.push(v.join(", "));
      } else if (v) {
        const opt = "options" in f ? f.options?.find(o => o.value === v) : undefined;
        parts.push(opt?.label || v);
      }
    }
    return parts.join(" · ") || "answer";
  };

  const handleOptionClick = (
    field: OpenCodeFormRequest["fields"][number],
    optValue: string,
    optLabel: string,
  ) => {
    if (!isMulti && !cleanSteer) {
      const answer = { [field.key]: optValue };
      updateSelected(answer);
      void submit(answer, optLabel);
      return;
    }
    const next = { ...selected };
    if (field.type === "multiselect") {
      const current = next[field.key] ?? field.default;
      const prevArr = Array.isArray(current) ? current : [];
      const exists = prevArr.includes(optValue);
      const updated = exists
        ? prevArr.filter((x) => x !== optValue)
        : [...prevArr, optValue];
      next[field.key] = updated;
    } else {
      if (next[field.key] === optValue) {
        delete next[field.key];
      } else {
        next[field.key] = optValue;
      }
    }
    updateSelected(next);
  };

  const handleSubmit = () => {
    if (hasSelections) {
      void submit(
        selected,
        buildSummaryLabel(selected),
        cleanSteer || undefined,
      );
      return;
    }
    if (cleanSteer) {
      onSteer(cleanSteer);
      setInlineSteer("");
    }
  };

  const containerCls =
    variant === "compact"
      ? "space-y-3 rounded-lg border border-zinc-800/90 bg-zinc-950/90 p-3"
      : variant === "zen"
        ? "space-y-3.5 rounded-xl border border-orange-500/40 bg-zinc-950/90 p-4 text-[13px]"
        : "space-y-3.5 rounded-xl border border-orange-500/35 bg-zinc-950/80 p-3.5 text-[13px]";

  const gridCls =
    variant === "compact"
      ? "grid gap-1.5 sm:grid-cols-3"
      : variant === "zen"
        ? "grid gap-2 pt-1 sm:grid-cols-2"
        : "grid gap-2 pt-1 sm:grid-cols-2 xl:grid-cols-3";

  return (
    <fieldset disabled={submitting} aria-busy={submitting} className={`min-w-0 ${containerCls}`}>
      {submitting && <span role="status" className="text-orange-300">Submitting answer…</span>}
      {visibleFields.map((field, fIdx) => {
        const curVal = selected[field.key] ?? ("default" in field ? field.default : undefined);
        const options = field.type === "boolean"
          ? [{ value: "true", label: "Yes", description: "" }, { value: "false", label: "No", description: "" }]
          : "options" in field ? field.options : undefined;
        const isOption = (v: string) => options?.some(o => o.value === v);
        const customValue = Array.isArray(curVal)
          ? curVal.filter(v => !isOption(v)).join(", ")
          : String(curVal ?? "");
        const freeText = !options?.length || ("custom" in field && field.custom);
        return (
          <div key={field.key} className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span
                className={
                  variant === "compact"
                    ? "text-[13px] font-medium text-zinc-100"
                    : "text-[15px] font-semibold text-zinc-100"
                }
              >
                {form.fields.length > 1 ? `${fIdx + 1}. ` : ""}
                {field.title || fallbackTitle || form.title}
              </span>
              {field.type === "multiselect" && (
                <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-orange-400/90">
                  Multi-select
                </span>
              )}
            </div>
            {field.description && (
              <p className={variant === "compact" ? "text-[12px] text-zinc-400" : "text-[13px] text-zinc-400"}>
                {field.description}
              </p>
            )}
            {field.type === "external" && field.url && /^https?:\/\//i.test(field.url) && (
              <a href={field.url} target="_blank" rel="noreferrer" className="underline">Open link</a>
            )}
            {freeText && field.type !== "external" && (
              <input aria-label={field.title || field.key} placeholder="Type your answer"
                type={field.type === "number" || field.type === "integer" ? "number" : "text"}
                value={isOption(customValue) ? "" : customValue}
                onChange={(e) => {
                  const text = e.target.value;
                  const choices = Array.isArray(curVal) ? curVal.filter(isOption) : [];
                  updateSelected({ ...selected, [field.key]: field.type === "multiselect" ? [...choices, ...(text ? [text] : [])] : text });
                }}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleSubmit(); } }}
                className="w-full rounded border border-zinc-700 bg-zinc-900 px-3 py-2" />
            )}
            {options && options.length > 0 && (
              <div className={gridCls}>
                {options.map((opt, idx) => {
                  const isPicked = Array.isArray(curVal)
                    ? curVal.includes(opt.value)
                    : String(curVal ?? "") === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={isPicked}
                      onClick={() => handleOptionClick(field, opt.value, opt.label)}
                      className={`group flex flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors ${
                        isPicked
                          ? "border-orange-500 bg-orange-950/35 text-orange-100"
                          : "border-zinc-800 bg-zinc-900/70 hover:border-orange-500/70 hover:bg-zinc-900"
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1.5">
                        <span
                          className={`text-[12px] sm:text-[13px] font-medium ${
                            isPicked
                              ? "text-orange-300"
                              : "text-zinc-100 group-hover:text-orange-400"
                          }`}
                        >
                          {idx + 1}. {opt.label}
                        </span>
                        {isPicked && (
                          <span className="shrink-0 font-mono text-[11px] font-bold text-orange-400">
                            ✓
                          </span>
                        )}
                      </div>
                      {opt.description && (
                        <span className="mt-0.5 line-clamp-2 text-[11px] sm:text-[12px] leading-snug text-zinc-400">
                          {opt.description}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      {/* Inline Steer / Custom Reply bar inside the question card */}
      <div className="flex items-center gap-2 border-t border-zinc-800/80 pt-2.5">
        <input
          type="text"
          value={inlineSteer}
          onChange={(e) => setInlineSteer(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSubmit();
            }
          }}
          placeholder={
            hasSelections
              ? "Add steer note to your selection (optional, Enter to submit)…"
              : "Steer instead of answering (dismisses this question)…"
          }
          className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-900/90 px-3 py-1.5 text-[12px] sm:text-[13px] text-zinc-100 outline-none placeholder:text-zinc-500 focus:border-orange-500/70"
        />
        {(hasSelections || cleanSteer || isMulti) && (
          <button
            type="button"
            disabled={!hasSelections && !cleanSteer}
            onClick={handleSubmit}
            className="shrink-0 rounded-lg bg-orange-600 px-3 py-1.5 text-[12px] font-semibold text-white transition-colors hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {hasSelections && cleanSteer
              ? "Submit + Steer →"
              : hasSelections
                ? `Submit${form.fields.length > 1 ? ` (${selectedCount}/${form.fields.length})` : ""} →`
                : "Steer →"}
          </button>
        )}
      </div>
    </fieldset>
  );
}
