import { useEffect, useRef, useState } from "react";
import { btn, input } from "../../lib/styles";
import { ROLE_DEF, type MappingProps, type Role, type RoleMap } from "../../lib/todoist/types";

export function MappingScreen({
  sectionList,
  roles,
  bufferOn,
  onCreate,
  onSave,
  onDone,
}: MappingProps & { onDone?: () => void }) {
  const [draft, setDraft] = useState<RoleMap>(roles);
  const prevRoles = useRef(roles);
  useEffect(() => {
    if (JSON.stringify(prevRoles.current) === JSON.stringify(roles)) return;
    prevRoles.current = roles;
    setDraft(roles);
  }, [roles]);
  const [busy, setBusy] = useState(false);

  const defs = ROLE_DEF.filter((d) => d.role !== "buffer" || bufferOn);
  const picked = defs.map((d) => draft[d.role]).filter((x): x is string => Boolean(x));
  const dup = picked.length !== new Set(picked).size;
  const missing = defs.filter((d) => !draft[d.role]);

  const create = async (role: Role, name: string) => {
    setBusy(true);
    try {
      const s = await onCreate(name);
      setDraft((d) => ({ ...d, [role]: s.id }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {defs.map((d) => (
        <div key={d.role} className="flex items-center gap-3">
          <span className="w-16 shrink-0 text-[13px] text-zinc-400">{d.label}</span>
          <select
            className={`${input} disabled:opacity-40`}
            disabled={busy}
            value={draft[d.role] ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "__create") void create(d.role, d.label);
              else setDraft((cur) => ({ ...cur, [d.role]: v || undefined }));
            }}
          >
            <option value="">— not mapped —</option>
            {sectionList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            <option value="__create">＋ Create “{d.label}” section</option>
          </select>
        </div>
      ))}
      {dup && (
        <p className="text-[13px] text-red-400">Two roles can't share a section — pick another.</p>
      )}
      {missing.length > 0 && (
        <button
          type="button"
          className={`${btn} text-orange-500 disabled:opacity-40`}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              for (const d of missing) {
                if (draft[d.role]) continue;
                const s = await onCreate(d.label);
                setDraft((cur) => ({ ...cur, [d.role]: s.id }));
              }
            } finally {
              setBusy(false);
            }
          }}
        >
          Auto-create missing sections ({missing.map((d) => d.label).join(", ")})
        </button>
      )}
      <div>
        <button
          type="button"
          className={`${btn} bg-zinc-800 text-zinc-100 disabled:opacity-40`}
          disabled={dup || busy}
          onClick={() => {
            onSave(draft);
            onDone?.();
          }}
        >
          Save mapping
        </button>
      </div>
    </div>
  );
}
