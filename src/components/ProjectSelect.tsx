import { useEffect, useState } from "react";
import { input } from "../lib/styles";
import { api, arr } from "../lib/todoist/api";
import { ROLE_DEF, type Project, type SectionInfo, type Task } from "../lib/todoist/types";

export function ProjectSelect({
  token,
  projectId,
  onProject,
}: {
  token: string;
  projectId: string;
  onProject: (id: string) => void;
}) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [focusCount, setFocusCount] = useState<Record<string, number>>({});
  const [err, setErr] = useState("");

  useEffect(() => {
    Promise.all([api(token, "/projects"), api(token, "/sections"), api(token, "/tasks")])
      .then(([pr, sec, ts]) => {
        setProjects(arr<Project>(pr));
        const focusSections = new Set(
          arr<SectionInfo & { project_id: string }>(sec)
            .filter((s) => ROLE_DEF[0].names.includes(s.name.toLowerCase()))
            .map((s) => s.id),
        );
        const counts: Record<string, number> = {};
        for (const t of arr<Task & { project_id: string }>(ts)) {
          if (t.section_id && focusSections.has(t.section_id)) {
            counts[t.project_id] = (counts[t.project_id] ?? 0) + 1;
          }
        }
        setFocusCount(counts);
      })
      .catch(() => setErr("Couldn't load projects"));
  }, [token]);

  if (err) return <p className="text-[13px] text-zinc-500">{err}</p>;
  if (!projects) return <p className="text-[13px] text-zinc-500">Loading projects…</p>;

  return (
    <select className={input} value={projectId} onChange={(e) => onProject(e.target.value)}>
      {projects.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
          {focusCount[p.id] ? ` (${focusCount[p.id]} focus)` : ""}
        </option>
      ))}
    </select>
  );
}
