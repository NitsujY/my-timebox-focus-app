import { useCallback, useEffect, useState } from "react";
import { suggestBacklogTasks, type TriageResult } from "../lib/opencode";
import type { Session, Task } from "../lib/todoist/types";

export function useBacklogTriage(opts: {
  backlogTasks: Task[];
  focusTasks: Task[];
  sessions: Session[];
  defaultServerId: string;
  defaultMinutes: number;
  initialOpen?: boolean;
}) {
  const {
    backlogTasks,
    focusTasks,
    sessions,
    defaultServerId,
    defaultMinutes,
    initialOpen = false,
  } = opts;
  const [triageOpen, setTriageOpen] = useState(initialOpen);
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageData, setTriageData] = useState<TriageResult | null>(null);

  const runTriage = useCallback(async () => {
    if (backlogTasks.length === 0) return;
    setTriageLoading(true);
    try {
      const recentRepos = sessions
        .filter((s) => s.repo && Date.now() - s.timestamp < 24 * 3600_000)
        .map((s) => s.repo!)
        .filter(Boolean);
      const res = await suggestBacklogTasks({
        backlogTasks,
        focusTasks,
        recentRepos,
        serverId: defaultServerId,
        defaultMinutes,
      });
      setTriageData(res);
    } catch {
      /* ignore */
    } finally {
      setTriageLoading(false);
    }
  }, [backlogTasks, focusTasks, sessions, defaultServerId, defaultMinutes]);

  useEffect(() => {
    if (triageOpen && !triageData && !triageLoading && backlogTasks.length > 0) {
      void runTriage();
    }
  }, [triageOpen, triageData, triageLoading, backlogTasks.length, runTriage]);

  const removeSuggestion = useCallback((taskId: string) => {
    setTriageData((prev) =>
      prev ? { ...prev, suggestions: prev.suggestions.filter((s) => s.taskId !== taskId) } : null,
    );
  }, []);

  return {
    triageOpen,
    setTriageOpen,
    triageLoading,
    triageData,
    runTriage,
    removeSuggestion,
  };
}
