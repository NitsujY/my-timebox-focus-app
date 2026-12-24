import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { parseTaskDescription, type OpenCodeLiveSession } from "../lib/opencode";
import { load, save } from "../lib/storage";
import type { Task } from "../lib/todoist/types";

const WORK_LIMIT = 45 * 60;
const BREAK_GAP = 15 * 60_000;

export function useTaskTimers(opts: {
  expandedId: string | null;
  tasksRef: RefObject<Task[]>;
  ocSessionsRef: RefObject<OpenCodeLiveSession[]>;
  hasActiveTimer: boolean;
  showToast: (msg: string) => void;
}) {
  const { expandedId, tasksRef, ocSessionsRef, hasActiveTimer, showToast } = opts;
  const [humanSecBy, setHumanSecBy] = useState<Record<string, number>>(() =>
    load("tb_human_sec", {}),
  );
  const humanSecRef = useRef<Record<string, number>>(load("tb_human_sec", {}));
  const [agentSecBy, setAgentSecBy] = useState<Record<string, number>>(() =>
    load("tb_agent_sec", {}),
  );
  const agentSecRef = useRef<Record<string, number>>(load("tb_agent_sec", {}));

  useEffect(() => {
    const iv = setInterval(() => {
      if (expandedId) {
        const prevSec = humanSecRef.current[expandedId] ?? 0;
        const nextSec = prevSec + 1;
        humanSecRef.current[expandedId] = nextSec;
        if (nextSec % 15 === 0) save("tb_human_sec", humanSecRef.current);
        if (Math.floor(nextSec / 60) !== Math.floor(prevSec / 60)) {
          setHumanSecBy((prev) => ({ ...prev, [expandedId]: nextSec }));
        }
      }
      const runningIds = new Set(
        ocSessionsRef.current.filter((s) => s.status === "running").map((s) => s.id),
      );
      if (runningIds.size === 0) return;

      let anyInc = false;
      let anyMinuteRollover = false;
      const nextAgentSec = { ...agentSecRef.current };
      for (const t of tasksRef.current) {
        const meta = parseTaskDescription(t.description);
        if (meta.sessions.some((sid) => runningIds.has(sid))) {
          const prevSec = nextAgentSec[t.id] ?? 0;
          const nextSec = prevSec + 1;
          nextAgentSec[t.id] = nextSec;
          anyInc = true;
          if (Math.floor(nextSec / 60) !== Math.floor(prevSec / 60)) anyMinuteRollover = true;
        }
      }
      if (anyInc) {
        agentSecRef.current = nextAgentSec;
        if (Object.values(nextAgentSec).some((s) => s % 15 === 0)) {
          save("tb_agent_sec", nextAgentSec);
        }
        if (anyMinuteRollover) setAgentSecBy(nextAgentSec);
      }
    }, 1000);
    return () => clearInterval(iv);
  }, [expandedId, ocSessionsRef, tasksRef]);

  const clearTaskTime = useCallback((taskId: string) => {
    delete humanSecRef.current[taskId];
    delete agentSecRef.current[taskId];
    setHumanSecBy((prev) => {
      const next = { ...prev };
      delete next[taskId];
      save("tb_human_sec", next);
      return next;
    });
    setAgentSecBy((prev) => {
      const next = { ...prev };
      delete next[taskId];
      save("tb_agent_sec", next);
      return next;
    });
  }, []);

  const workRef = useRef(load("tb_work_sec", 0));
  const nudgedRef = useRef(false);
  const onWorkTick = useCallback(
    (sec: number) => {
      workRef.current += sec;
      save("tb_work_sec", Math.round(workRef.current));
      if (workRef.current >= WORK_LIMIT && !nudgedRef.current) {
        nudgedRef.current = true;
        showToast("45 min of focus — take a 15 min break 🍵");
      }
    },
    [showToast],
  );

  useEffect(() => {
    if (hasActiveTimer) {
      if (Date.now() - load("tb_last_stop", 0) >= BREAK_GAP) {
        workRef.current = 0;
        save("tb_work_sec", 0);
        nudgedRef.current = false;
      }
    } else {
      save("tb_last_stop", Date.now());
    }
  }, [hasActiveTimer]);

  return { humanSecBy, agentSecBy, clearTaskTime, onWorkTick };
}
