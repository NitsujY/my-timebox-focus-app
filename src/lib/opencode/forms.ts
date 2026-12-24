import type { FormDraft, OpenCodeFormRequest } from "./types.ts";

export function visibleFormFields(form: OpenCodeFormRequest, draft: FormDraft) {
  return form.fields.filter(
    (field) =>
      field.type === "external" ||
      (!field.hidden &&
        field.when?.every((condition) => {
          const source = form.fields.find((f) => f.key === condition.key);
          const value =
            draft[condition.key] ?? (source && "default" in source ? source.default : undefined);
          const equal = value !== undefined && String(value) === String(condition.value);
          return condition.op === "eq" ? equal : !equal;
        }) !== false),
  );
}

export function formAnswer(form: OpenCodeFormRequest, draft: FormDraft) {
  const answer: Record<string, string | number | boolean | string[]> = {};
  for (const field of visibleFormFields(form, draft)) {
    if (field.type === "external") continue;
    const value = draft[field.key] ?? field.default;
    if (value === undefined || value === "" || (Array.isArray(value) && !value.length)) {
      if (field.required) throw new Error(`Answer ${field.title || field.key} first`);
      continue;
    }
    if (field.type === "number" || field.type === "integer") {
      const n = Number(value);
      if (!Number.isFinite(n) || (field.type === "integer" && !Number.isInteger(n))) {
        throw new Error(`Enter a valid ${field.type} for ${field.title || field.key}`);
      }
      answer[field.key] = n;
    } else if (field.type === "boolean") {
      answer[field.key] = String(value) === "true";
    } else {
      answer[field.key] = value;
    }
  }
  return answer;
}
