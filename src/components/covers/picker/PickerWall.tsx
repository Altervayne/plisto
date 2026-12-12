// -- Framework Imports --
import { useEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";

// -- Component Imports --
import { ScrollArea } from "../../common/ScrollArea/ScrollArea";
import { PickerTile } from "./PickerTile";

// -- Utils Imports --
import { libraryCover } from "../library/registry";

// -- Type Imports --
import type { PickerImages } from "./pickerImages";
import type { PickerSection } from "./pickerModel";

// -- Style Imports --
import styles from "./PickerWall.module.css";

/** A request to scroll a section into view; `n` makes a repeat of the same section count. */
export interface WallJump {
  id: string;
  n: number;
}

/**
 * The library wall: one long scroll of sections, each a heading and a grid of tiles. Tiles draw as they
 * near the view. `columnsRef` carries the grid's current column count out to the keyboard steps, and
 * `reveal` brings the focused tile into view after a key move. `lead` heads the scroll, `children` ends it.
 */
export function PickerWall({
  sections,
  images,
  focus,
  current,
  favourites,
  heading,
  blurb,
  jump,
  reveal,
  columnsRef,
  onFocus,
  onUse,
  lead,
  children,
}: {
  sections: PickerSection[];
  images: PickerImages;
  focus: string | null;
  current: string | null;
  favourites: readonly string[];
  heading: (section: PickerSection) => string;
  blurb: (section: PickerSection) => string;
  jump: WallJump | null;
  reveal: { id: string; n: number } | null;
  columnsRef: RefObject<number>;
  onFocus: (coverId: string) => void;
  onUse: (coverId: string) => void;
  lead?: ReactNode;
  children?: ReactNode;
}) {
  const viewport = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!jump) return;
    if (jump.id === "all") viewport.current?.scrollTo({ top: 0 });
    else viewport.current?.querySelector(`[data-section="${CSS.escape(jump.id)}"]`)?.scrollIntoView({ block: "start" });
  }, [jump]);

  useEffect(() => {
    if (!reveal) return;
    viewport.current?.querySelector(`[data-cover="${CSS.escape(reveal.id)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [reveal]);

  // The column count is read off the first grid, which every grid shares.
  useEffect(() => {
    const root = viewport.current;
    if (!root) return;
    const measure = () => {
      const grid = root.querySelector("[data-grid]");
      if (grid) columnsRef.current = getComputedStyle(grid).gridTemplateColumns.split(" ").length;
    };
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(root);
    return () => watcher.disconnect();
  }, [columnsRef, sections]);

  return (
    <ScrollArea className={styles.wall} contentClassName={styles.content} viewportRef={viewport}>
      {lead}
      {sections.map((section) => {
        const note = blurb(section);
        return (
          <section key={section.id} className={styles.section} data-section={section.id}>
            <div className={styles.head}>
              <span className={styles.label}>{heading(section)}</span>
              <span className={styles.count}>{section.coverIds.length}</span>
              {note ? <span className={styles.blurb}>{note}</span> : null}
            </div>
            <div className={styles.grid} data-grid role="listbox" aria-label={heading(section)}>
              {section.coverIds.map((id) => (
                <PickerTile
                  key={id}
                  images={images}
                  coverId={id}
                  name={libraryCover(id)?.name ?? id}
                  focused={focus === id}
                  current={current === id}
                  favourite={favourites.includes(id)}
                  onFocus={onFocus}
                  onUse={onUse}
                />
              ))}
            </div>
          </section>
        );
      })}
      {children}
    </ScrollArea>
  );
}
