import { useEffect, useMemo, useState, type RefObject } from "react";
import {
  fetchSlashItemsForServer,
  getCachedSlashItems,
  type OpenCodeSlashItem,
} from "../lib/opencode";

export function useSlashAutocomplete(opts: {
  enabled: boolean;
  serverId: string;
  directory?: string;
  text: string;
  onTextChange: (next: string) => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const { enabled, serverId, directory, text, onTextChange, textareaRef } = opts;
  const [slashItems, setSlashItems] = useState<OpenCodeSlashItem[]>(() =>
    getCachedSlashItems(serverId, directory),
  );
  const [slashIndex, setSlashIndex] = useState(0);
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  const [forceOpen, setForceOpen] = useState(false);

  useEffect(() => {
    if (!enabled || !serverId) return;
    let cancelled = false;
    void fetchSlashItemsForServer(serverId, directory).then((items) => {
      if (!cancelled) setSlashItems(items);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, serverId, directory]);

  const activeToken = useMemo(() => {
    if (!enabled || !serverId) return null;
    const m = text.match(/(?:^|\s)\/([a-zA-Z0-9_:-]*)$/);
    if (m) return { query: m[1] ?? "", fullToken: `/${m[1] ?? ""}` };
    if (forceOpen) return { query: "", fullToken: "" };
    return null;
  }, [enabled, serverId, text, forceOpen]);

  const filteredItems = useMemo(() => {
    if (!activeToken) return [];
    const q = activeToken.query.toLowerCase();
    if (!q) return slashItems.slice(0, 12);
    const scored = slashItems
      .map((item) => {
        const idL = item.id.toLowerCase();
        const nameL = item.name.toLowerCase();
        const descL = item.description.toLowerCase();
        if (idL === q) return { item, score: 0 };
        if (idL.startsWith(q)) return { item, score: 1 };
        if (nameL.startsWith(q)) return { item, score: 2 };
        if (idL.includes(q) || nameL.includes(q)) return { item, score: 3 };
        if (descL.includes(q)) return { item, score: 4 };
        return null;
      })
      .filter((x): x is { item: OpenCodeSlashItem; score: number } => x !== null)
      .sort((a, b) => a.score - b.score || a.item.id.localeCompare(b.item.id));
    return scored.slice(0, 10).map((x) => x.item);
  }, [activeToken, slashItems]);

  const isOpen = Boolean(
    enabled && serverId && activeToken && filteredItems.length > 0 && dismissedFor !== text,
  );

  useEffect(() => {
    setSlashIndex(0);
  }, [activeToken?.query, isOpen]);

  const focusEnd = (nextVal: string) => {
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextVal.length, nextVal.length);
      }
    });
  };

  const applySelection = (item: OpenCodeSlashItem) => {
    const replacement = `/${item.id} `;
    const nextVal = text.match(/(?:^|\s)\/[a-zA-Z0-9_:-]*$/)
      ? text.replace(/\/([a-zA-Z0-9_:-]*)$/, replacement)
      : `${text && !text.endsWith(" ") ? `${text} ` : text}${replacement}`;
    onTextChange(nextVal);
    setForceOpen(false);
    setDismissedFor(nextVal);
    focusEnd(nextVal);
  };

  const toggleButton = () => {
    if (isOpen) {
      setForceOpen(false);
      setDismissedFor(text);
      return;
    }
    setDismissedFor(null);
    if (!text.match(/(?:^|\s)\/[a-zA-Z0-9_:-]*$/)) {
      const nextVal = text && !text.endsWith(" ") ? `${text} /` : `${text}/`;
      onTextChange(nextVal);
      focusEnd(nextVal);
    } else {
      setForceOpen(true);
      textareaRef.current?.focus();
    }
  };

  const dismiss = () => {
    setForceOpen(false);
    setDismissedFor(text);
  };

  const resetForceOpen = () => setForceOpen(false);

  return {
    isOpen,
    filteredItems,
    slashIndex,
    setSlashIndex,
    applySelection,
    toggleButton,
    dismiss,
    resetForceOpen,
  };
}
