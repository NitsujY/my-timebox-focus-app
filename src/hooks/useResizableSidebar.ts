import { useCallback, useState, type PointerEvent as ReactPointerEvent } from "react";
import { load, save } from "../lib/storage";

export function useResizableSidebar(defaultWidth = 340) {
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = Number(load("tb_sidebar_width", defaultWidth));
    return saved >= 240 && saved <= 760 ? saved : defaultWidth;
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() =>
    load("tb_sidebar_collapsed", false),
  );
  const [isResizing, setIsResizing] = useState(false);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      save("tb_sidebar_collapsed", next);
      return next;
    });
  }, []);

  const startResize = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = sidebarWidth;
      setIsResizing(true);

      const onMove = (ev: PointerEvent) => {
        const maxW = Math.min(760, Math.max(360, window.innerWidth - 420));
        const next = Math.max(280, Math.min(maxW, startW + (ev.clientX - startX)));
        setSidebarWidth(next);
        save("tb_sidebar_width", next);
      };
      const onUp = () => {
        setIsResizing(false);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [sidebarWidth],
  );

  const resetSidebarWidth = useCallback(() => {
    setSidebarWidth(defaultWidth);
    save("tb_sidebar_width", defaultWidth);
  }, [defaultWidth]);

  return {
    sidebarWidth,
    sidebarCollapsed,
    isResizing,
    toggleSidebar,
    startResize,
    resetSidebarWidth,
  };
}
