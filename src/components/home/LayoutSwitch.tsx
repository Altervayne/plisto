// -- Framework Imports --
import { useRef } from "react";
import type { KeyboardEvent } from "react";

// -- Icon Imports --
import { GalleryHorizontal, LayoutPanelTop, List } from "lucide-react";
import type { LucideIcon } from "lucide-react";

// -- Component Imports --
import { Tooltip } from "../common/Tooltip/Tooltip";

// -- Type Imports --
import type { LayoutKind } from "./boxCatalog";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./LayoutSwitch.module.css";

const GLYPH: Record<LayoutKind, LucideIcon> = {
  feature: LayoutPanelTop,
  cards: GalleryHorizontal,
  list: List,
};

/**
 * The Arrange foot's layout switch: one glyph segment per offered layout, each named by its tooltip. A
 * box showing its own look (`on` null) has no segment pressed. At a one-row size Feature has no room for
 * its lead, so its segment reads short and its tooltip says why. Arrows move focus along the segments;
 * a click or Enter switches.
 */
export function LayoutSwitch({
  offered,
  on,
  oneRow,
  onSwitch,
}: {
  offered: readonly LayoutKind[];
  on: LayoutKind | null;
  oneRow: boolean;
  onSwitch: (kind: LayoutKind) => void;
}) {
  const t = useT();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const focusable = on ? Math.max(0, offered.indexOf(on)) : 0;

  const name = (kind: LayoutKind) => {
    if (kind === "feature" && oneRow) return t((d) => d.home.layout.featureShort);
    return t((d) => d.home.layout[kind]);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const forward = event.key === "ArrowRight" || event.key === "ArrowDown";
    const back = event.key === "ArrowLeft" || event.key === "ArrowUp";
    // Ctrl+Arrow belongs to the box: it reorders it.
    if ((!forward && !back) || event.ctrlKey) return;
    const step = forward ? 1 : -1;
    event.preventDefault();
    event.stopPropagation();
    const at = refs.current.findIndex((node) => node === document.activeElement);
    const next = (Math.max(0, at) + step + offered.length) % offered.length;
    refs.current[next]?.focus();
  };

  return (
    <div className={styles.switch} role="radiogroup" aria-label={t((d) => d.home.layout.label)} onKeyDown={onKeyDown}>
      {offered.map((kind, index) => {
        const Glyph = GLYPH[kind];
        return (
          <Tooltip key={kind} label={name(kind)}>
            <button
              ref={(node) => {
                refs.current[index] = node;
              }}
              type="button"
              role="radio"
              className={styles.segment}
              aria-checked={kind === on}
              aria-label={name(kind)}
              data-short={kind === "feature" && oneRow ? "" : undefined}
              tabIndex={index === focusable ? 0 : -1}
              onClick={() => {
                if (kind !== on) onSwitch(kind);
              }}
            >
              <Glyph size={14} strokeWidth={2} aria-hidden="true" />
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}
