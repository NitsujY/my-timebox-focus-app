import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  fetchOpenCodeSessionSummary,
  type OpenCodeLiveSession,
  type SessionSummary,
} from "../../lib/opencode";
import type { PendingSteer } from "../session/SessionThread";

export function useSessionSummary(opts: {
  taskId: string;
  activeSid: string;
  assignedServerId: string;
  liveSession?: OpenCodeLiveSession;
  zen: boolean;
}) {
  const { taskId, activeSid, assignedServerId, liveSession, zen } = opts;
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [lastSteerAt, setLastSteerAt] = useState(0);
  const [pendingSteer, setPendingSteer] = useState<PendingSteer | null>(null);

  const threadScrollRef = useRef<HTMLDivElement>(null);
  const followLiveRef = useRef(true);
  const needsInitialScrollRef = useRef(true);
  const scrolledForTurnsRef = useRef(false);

  useEffect(() => {
    if (!activeSid) {
      setSummary(null);
      return;
    }
    let cancelled = false;
    const loadSummary = (force = false) => {
      fetchOpenCodeSessionSummary(
        activeSid,
        liveSession?.updatedAt ?? 0,
        assignedServerId,
        force,
      ).then((res) => {
        if (cancelled || !res) return;
        setSummary((prev) => {
          if (!prev) return res;
          const pLast = prev.turns[prev.turns.length - 1];
          const rLast = res.turns[res.turns.length - 1];
          if (
            prev.lastAssistantText === res.lastAssistantText &&
            prev.lastToolCall === res.lastToolCall &&
            prev.turns.length === res.turns.length &&
            prev.filesChanged.length === res.filesChanged.length &&
            prev.recentTools.length === res.recentTools.length &&
            pLast?.text === rLast?.text &&
            pLast?.isStreaming === rLast?.isStreaming &&
            (pLast?.steps?.length ?? 0) === (rLast?.steps?.length ?? 0)
          ) {
            return prev;
          }
          return res;
        });
      });
    };
    loadSummary(true);
    const shouldPoll =
      liveSession?.status === "running" || (lastSteerAt > 0 && Date.now() - lastSteerAt < 20_000);
    const iv = shouldPoll ? window.setInterval(() => loadSummary(true), 1500) : undefined;
    return () => {
      cancelled = true;
      if (iv) window.clearInterval(iv);
    };
  }, [activeSid, liveSession?.updatedAt, liveSession?.status, assignedServerId, lastSteerAt]);

  const turns = summary?.turns ?? [];

  const scrollThreadToBottom = useCallback((smooth = true) => {
    const el = threadScrollRef.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight > 4) {
      el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    }
  }, []);

  useEffect(() => {
    if (!pendingSteer) return;
    const clean = pendingSteer.text.trim();
    const matched = turns.some(
      (turn) =>
        turn.role === "user" &&
        (turn.text.trim() === clean ||
          (turn.timestamp != null && turn.timestamp >= pendingSteer.sentAt - 2000)),
    );
    if (matched && liveSession?.status !== "running") {
      setPendingSteer(null);
      return;
    }
    const timer = window.setTimeout(() => setPendingSteer(null), 15_000);
    return () => window.clearTimeout(timer);
  }, [pendingSteer, turns, liveSession?.status]);

  const hasThreadContent = Boolean(
    turns.length > 0 ||
      pendingSteer ||
      summary?.lastAssistantText ||
      summary?.lastToolCall ||
      liveSession?.form ||
      liveSession?.permission,
  );

  useLayoutEffect(() => {
    needsInitialScrollRef.current = true;
    scrolledForTurnsRef.current = false;
    followLiveRef.current = true;
  }, [taskId, activeSid, zen]);

  useLayoutEffect(() => {
    if (!hasThreadContent) return;
    const needTurnsScroll = turns.length > 0 && !scrolledForTurnsRef.current;
    if (!needsInitialScrollRef.current && !needTurnsScroll) return;
    needsInitialScrollRef.current = false;
    if (turns.length > 0) scrolledForTurnsRef.current = true;
    followLiveRef.current = true;
    scrollThreadToBottom(false);
  }, [taskId, activeSid, zen, hasThreadContent, turns.length, scrollThreadToBottom]);

  useEffect(() => {
    if (!followLiveRef.current) return;
    if (pendingSteer || liveSession?.status === "running") {
      const id = window.requestAnimationFrame(() => scrollThreadToBottom(Boolean(pendingSteer)));
      return () => window.cancelAnimationFrame(id);
    }
  }, [
    turns.length,
    summary?.lastAssistantText,
    summary?.lastToolCall,
    summary?.recentTools?.length,
    liveSession?.status,
    pendingSteer,
    scrollThreadToBottom,
  ]);

  const handleThreadScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    followLiveRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
  };

  const markSteered = (steer?: PendingSteer) => {
    followLiveRef.current = true;
    setLastSteerAt(Date.now());
    if (steer) setPendingSteer(steer);
    window.setTimeout(() => scrollThreadToBottom(true), 40);
  };

  return {
    summary,
    turns,
    pendingSteer,
    setPendingSteer,
    threadScrollRef,
    handleThreadScroll,
    scrollThreadToBottom,
    markSteered,
  };
}
