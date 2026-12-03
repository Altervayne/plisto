// -- Framework Imports --
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

// -- Icon Imports --
import { ChevronLeft, ChevronRight } from "lucide-react";

// -- Utils Imports --
import { edgeFades } from "../../common/ScrollArea/scrollGeometry";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./ScrollStrip.module.css";

/**
 * One row that scrolls sideways: the native bar hidden, a vertical wheel turned sideways while the row
 * can still move that way, edge fades that grow in as content scrolls past an end, and arrow discs that
 * page the row. It bleeds into the card's padding so a lifted cover and its shadow are never shorn.
 */
export function ScrollStrip({ children }: { children: ReactNode }) {
  const t = useT();
  const ref = useRef<HTMLDivElement | null>(null);
  const [ends, setEnds] = useState({ left: false, right: false });

  const sync = useCallback(() => {
    const row = ref.current;
    if (!row) return;
    const fades = edgeFades({ viewport: row.clientWidth, content: row.scrollWidth, scroll: row.scrollLeft });
    row.style.setProperty("--fade-left", `${fades.top}px`);
    row.style.setProperty("--fade-right", `${fades.bottom}px`);
    const left = fades.top > 0;
    const right = fades.bottom > 0;
    setEnds((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  useLayoutEffect(() => {
    const row = ref.current;
    if (!row) return;
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(row);
    if (row.firstElementChild) observer.observe(row.firstElementChild);
    return () => observer.disconnect();
  }, [sync]);

  // A non-passive listener, so a wheel the row consumes never also scrolls the page under it.
  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      const max = row.scrollWidth - row.clientWidth;
      const canMove = event.deltaY > 0 ? row.scrollLeft < max : row.scrollLeft > 0;
      if (!canMove) return;
      event.preventDefault();
      row.scrollLeft += event.deltaY;
    };
    row.addEventListener("wheel", onWheel, { passive: false });
    return () => row.removeEventListener("wheel", onWheel);
  }, []);

  const page = (direction: 1 | -1) => {
    const row = ref.current;
    if (row) row.scrollBy({ left: direction * row.clientWidth * 0.8, behavior: "smooth" });
  };

  return (
    <div className={styles.wrap}>
      <button
        type="button"
        className={`${styles.arrow} ${styles.left}`}
        data-can={ends.left ? "" : undefined}
        aria-label={t((d) => d.home.item.scrollLeft)}
        tabIndex={ends.left ? 0 : -1}
        onClick={() => page(-1)}
      >
        <ChevronLeft size={16} strokeWidth={2} />
      </button>
      <div className={`${styles.row} hide-native-scrollbar`} ref={ref} onScroll={sync}>
        <div className={styles.track}>{children}</div>
      </div>
      <button
        type="button"
        className={`${styles.arrow} ${styles.right}`}
        data-can={ends.right ? "" : undefined}
        aria-label={t((d) => d.home.item.scrollRight)}
        tabIndex={ends.right ? 0 : -1}
        onClick={() => page(1)}
      >
        <ChevronRight size={16} strokeWidth={2} />
      </button>
    </div>
  );
}
