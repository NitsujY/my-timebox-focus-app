import { useLayoutEffect, useRef, type RefObject } from "react";

export function useLaneFlipAnimation(
  listRef: RefObject<HTMLElement | null>,
  deps: readonly unknown[],
) {
  const prevRows = useRef(new Map<string, { top: number; lane: string; visible: boolean }>());
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const bounds = list.getBoundingClientRect();
    const next = new Map<string, { top: number; lane: string; visible: boolean }>();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const row of list.querySelectorAll<HTMLElement>("[data-task-id]")) {
      const id = row.dataset.taskId!;
      const lane = row.dataset.lane!;
      const rect = row.getBoundingClientRect();
      const top = rect.top - bounds.top + list.scrollTop;
      const visible =
        rect.height > 0 &&
        rect.top >= Math.max(0, bounds.top) &&
        rect.bottom <= Math.min(innerHeight, bounds.bottom);
      const prior = prevRows.current.get(id);
      if (!reduce && prior?.visible && visible && prior.lane !== lane && Math.abs(prior.top - top) > 1) {
        row.animate([{ transform: `translateY(${prior.top - top}px)` }, { transform: "none" }], {
          duration: 200,
          easing: "ease-out",
        });
      }
      next.set(id, { top, lane, visible });
    }
    prevRows.current = next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
