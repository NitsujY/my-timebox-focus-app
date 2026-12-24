import { useEffect, useRef, useState, type RefObject } from "react";
import {
  clearTaskDraft,
  formatTaskDescription,
  loadTaskDraft,
  parseTaskDescription,
  type TaskDraft,
  type TaskMeta,
} from "../../lib/opencode";
import type { Task } from "../../lib/todoist/types";

export function useTaskDraftPersistence(opts: {
  task: Task;
  titleLive: RefObject<string>;
  metaLive: RefObject<TaskMeta>;
  unlinkedExplicitlyRef: RefObject<boolean>;
  updateTask: (id: string, fields: { content?: string; description?: string }) => Promise<void>;
}) {
  const { task: t, titleLive, metaLive, unlinkedExplicitlyRef, updateTask } = opts;
  const [saveState, setSaveState] = useState<"" | "saving" | "saved">("");
  const tLive = useRef(t);
  tLive.current = t;
  const savedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const debRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const persist = async (fields: { content?: string; description?: string }) => {
    setSaveState("saving");
    clearTimeout(savedTimer.current);
    try {
      await updateTask(t.id, fields);
      setSaveState("saved");
      savedTimer.current = setTimeout(() => setSaveState(""), 1000);
      const curDraft = loadTaskDraft(t.id);
      const toClear: Array<keyof TaskDraft> = [];
      if (fields.content && curDraft?.title === fields.content) toClear.push("title");
      if (fields.description) {
        if (curDraft?.note && curDraft.note === metaLive.current.note) toClear.push("note");
        if (curDraft?.prompt && curDraft.prompt === metaLive.current.prompt) toClear.push("prompt");
      }
      if (toClear.length > 0) clearTaskDraft(t.id, toClear);
    } catch {
      setSaveState("");
    }
  };

  const flush = () => {
    clearTimeout(debRef.current);
    const v = titleLive.current.trim();
    if (v && v !== tLive.current.content) void persist({ content: v });
    const latestDescMeta = parseTaskDescription(tLive.current.description);
    const mergedSessions = unlinkedExplicitlyRef.current
      ? metaLive.current.sessions
      : Array.from(new Set([...metaLive.current.sessions, ...latestDescMeta.sessions]));
    const formattedDesc = formatTaskDescription({ ...metaLive.current, sessions: mergedSessions });
    if (formattedDesc !== (tLive.current.description ?? "")) {
      void persist({ description: formattedDesc });
    }
  };

  useEffect(() => () => flush(), []);

  const scheduleFlush = () => {
    clearTimeout(debRef.current);
    debRef.current = setTimeout(flush, 500);
  };

  const cancelDebounce = () => clearTimeout(debRef.current);

  return { saveState, persist, flush, scheduleFlush, cancelDebounce };
}
