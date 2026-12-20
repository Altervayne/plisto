// -- Framework Imports --
import { useLayoutEffect, useMemo, useRef } from "react";
import type { CSSProperties, MouseEvent, RefObject } from "react";

// -- Component Imports --
import { BrowseCover } from "./BrowseCover";
import { BrowseGlow } from "./BrowseGlow";

// -- Hook Imports --
import { useShelfKeys } from "./useShelfKeys";

// -- Utils Imports --
import { layoutLabels, place, windowRange, zIndexOf } from "./shelfLayout";
import { groupLabelText } from "./groupLabelText";
import { recordId, recordLabel } from "./browseRecord";

// -- Type Imports --
import type { BrowseOrder } from "./browseOrder";
import type { ShelfDust } from "./dust/dustLevel";
import type { Placement } from "./shelfLayout";
import type { Needle } from "./needle/useRecordPull";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./BrowseShelf.module.css";

/** The cover edge on the shelf, in CSS pixels. The stage publishes it as --cs for the CSS. */
export const COVER_SIZE = 236;

/** Records this close to the focus get a compositor layer; they are the ones that move most. */
const NEAR = 2;

/**
 * The shelf: a listbox over a window of records around the focus, each placed in CSS 3D by its
 * distance from the focus plus a gap per group boundary, with a floating label over each group's first
 * record, and the focused record's cover-palette glow behind them. Only the window is mounted, so the
 * DOM holds the same few records whatever the library size. The focus itself lives above, as an album
 * id; this reports moves, activations and menu requests. With the slide on, the focused record's record
 * slides out from behind its cover once the shelf lingers on it, and given the needle it can be pulled
 * further to the tonearm. Given dust, each sleeve wears its own.
 */
export function BrowseShelf({
  order,
  focus,
  reduced,
  fadeSeq,
  nowYear,
  stageRef,
  record,
  recordOut,
  lifted = false,
  dust,
  needle,
  onFocus,
  onActivate,
  onStir,
  onMenu,
  onTurn,
  sleeveOpen = false,
}: {
  order: BrowseOrder;
  focus: number;
  reduced: boolean;
  /** Bumped on each jump; every bump replays the cut fade. */
  fadeSeq: number;
  nowYear: number;
  stageRef: RefObject<HTMLDivElement | null>;
  /** Records sit behind the covers: the slide is on and motion is not reduced. */
  record: boolean;
  /** The focused record's record is out. */
  recordOut: boolean;
  /** The focused record is lifted for Play's flight to the Player. */
  lifted?: boolean;
  /** Dust on the sleeves; without it every sleeve stays clean. */
  dust?: ShelfDust;
  /** The needle drop on the focused record's out record. */
  needle?: Needle | null;
  onFocus: (index: number, jump: boolean) => void;
  onActivate: () => void;
  onStir?: () => void;
  onMenu?: (x: number, y: number) => void;
  /** Turns the focused sleeve over or back (T). */
  onTurn?: () => void;
  /** The focused sleeve is open: the keys and wheel leave the shelf where it is. */
  sleeveOpen?: boolean;
}) {
  const t = useT();
  const untitled = t((d) => d.albums.untitled);
  const sceneRef = useRef<HTMLDivElement | null>(null);
  const planeRef = useRef<HTMLDivElement | null>(null);
  const { items, groups, groupOf } = order;
  const count = items.length;

  const shape = useMemo(() => ({ count, groups, groupOf }), [count, groups, groupOf]);
  const onKeyDown = useShelfKeys({
    stageRef,
    shape,
    focus,
    onFocus,
    onActivate,
    onStir,
    onMenu,
    onTurn,
    sleeveOpen,
  });

  const { lo, hi } = windowRange(focus, count);
  const placed: Placement[] = [];
  for (let i = lo; i <= hi; i++) placed.push(place(i, focus, groupOf, COVER_SIZE, reduced));
  const starts = groups.filter((g) => g.start >= lo && g.start <= hi).map((g) => g.start);
  const labels = layoutLabels(
    starts,
    (i) => placed[i - lo],
    focus,
    groupOf,
    COVER_SIZE,
    reduced,
  );

  // A jump cuts to its target under a short fade rather than flying through the records between.
  useLayoutEffect(() => {
    const scene = sceneRef.current;
    if (fadeSeq === 0 || reduced || !scene) return;
    scene.classList.remove(styles.fade);
    void scene.offsetWidth;
    scene.classList.add(styles.fade);
  }, [fadeSeq, reduced]);

  // A regroup or a chip re-places every record: flush the new places with transitions off, so nothing
  // slides from where it sat in the old order.
  const shownOrder = useRef(order);
  useLayoutEffect(() => {
    const plane = planeRef.current;
    if (shownOrder.current === order || !plane) return;
    shownOrder.current = order;
    plane.setAttribute("data-instant", "");
    void plane.offsetWidth;
    plane.removeAttribute("data-instant");
  }, [order]);

  const indexAt = (event: MouseEvent): number | null => {
    const record = (event.target as Element).closest<HTMLElement>("[data-index]");
    return record ? Number(record.dataset.index) : null;
  };

  // A neighbour click focuses it; a click on the focus activates it, once per double-click. A click that
  // ends a pull of the record or a drag of its arm is part of that gesture, never a play.
  const onClick = (event: MouseEvent) => {
    if ((event.target as Element).closest("[data-needle]")) return;
    const index = indexAt(event);
    if (index === null) return;
    stageRef.current?.focus({ preventScroll: true });
    if (index !== focus) onFocus(index, false);
    else if (event.detail <= 1) onActivate();
  };

  // A right-click on a neighbour focuses it; on the focus it opens the record's menu.
  const onContextMenu = (event: MouseEvent) => {
    const index = indexAt(event);
    if (index === null) return;
    event.preventDefault();
    stageRef.current?.focus({ preventScroll: true });
    if (index !== focus) onFocus(index, false);
    else onMenu?.(event.clientX, event.clientY);
  };

  return (
    <div
      ref={stageRef}
      className={styles.stage}
      role="listbox"
      tabIndex={0}
      aria-label={t((d) => d.collection.browseShelf, { n: count })}
      aria-activedescendant={count > 0 ? recordId(items[focus].id) : undefined}
      data-reduced={reduced ? "" : undefined}
      style={{ "--cs": `${COVER_SIZE}px` } as CSSProperties}
      onKeyDown={onKeyDown}
    >
      <BrowseGlow albumId={items[focus].id} reduced={reduced} />
      <div ref={sceneRef} className={styles.scene}>
        <div
          ref={planeRef}
          className={styles.plane}
          onClick={onClick}
          onContextMenu={onContextMenu}
        >
          {placed.map((p, k) => {
            const i = lo + k;
            const album = items[i];
            return (
              <BrowseCover
                key={album.id}
                album={album}
                index={i}
                total={count}
                title={album.title ?? untitled}
                label={recordLabel(album, untitled)}
                transform={p.transform}
                veil={p.veil}
                zIndex={zIndexOf(i, focus)}
                focused={i === focus}
                near={Math.abs(i - focus) <= NEAR}
                record={record && Math.abs(i - focus) <= NEAR}
                out={recordOut && i === focus}
                lifted={lifted && i === focus}
                dust={dust ? dust.level(album) : 0}
                wiped={dust ? dust.wiped(album.id) : false}
                needle={i === focus ? (needle ?? undefined) : undefined}
              />
            );
          })}
          {labels.map((label) => (
            <div
              key={label.start}
              className={label.current ? `${styles.label} ${styles.labelCurrent}` : styles.label}
              aria-hidden="true"
              style={
                {
                  transform: label.transform,
                  maxWidth: label.maxWidth,
                  "--label-opacity": label.opacity,
                } as CSSProperties
              }
            >
              {groupLabelText(groups[groupOf[label.start]].label, t, nowYear)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
