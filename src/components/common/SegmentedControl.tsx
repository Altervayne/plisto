// -- Framework Imports --
import type { ReactNode } from "react";

// -- Component Imports --
import { Tooltip } from "./Tooltip";

// -- Utils Imports --
import { formatCount } from "../../lib/format";

// -- Style Imports --
import styles from "./SegmentedControl.module.css";

/**
 * One choice in the control: a stable value and its already-localized label. With an `icon`, the chip
 * shows the icon and the label becomes its accessible name, so an icon-only toggle stays labelled. A
 * `disabled` chip stays in the row, dimmed, and ignores clicks. A `count` trails the label as plain
 * tabular text; `dimmed` marks a chip for an empty set but leaves it looking and acting like any other,
 * so it stays clickable and opens its empty state. A `hint` shows as the chip's tooltip, as for a
 * disabled chip that says why.
 */
export interface Segment<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  count?: number;
  dimmed?: boolean;
  hint?: string;
}

/**
 * A segmented control: a soft recess holding chips, the active one raised. The accent is deliberately
 * absent - the raised chip alone marks the choice, so a screen keeps its restraint with no solid CTA.
 * With `expandActive`, the control fills its width and the active icon chip alone shows its label and
 * grows to take the slack, so an icon-only row reads as a labelled selection without stretching every chip.
 * `small` tightens the chips for a control sitting in a toolbar line.
 */
export function SegmentedControl<T extends string>({
  segments,
  value,
  onChange,
  label,
  expandActive = false,
  small = false,
  tabIndex,
}: {
  segments: Segment<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  expandActive?: boolean;
  small?: boolean;
  /** Passed to every chip, as -1 for a control that must not take focus from the keyboard. */
  tabIndex?: number;
}) {
  return (
    <div
      className={`${styles.control} ${expandActive ? styles.expand : ""} ${small ? styles.small : ""}`}
      role="group"
      aria-label={label}
    >
      {segments.map((segment) => {
        const isActive = value === segment.value;
        // The active icon chip reveals its label only when expanding; every other icon chip stays a
        // square glyph, its label carried by aria-label.
        const withLabel = expandActive && isActive && segment.icon != null;
        const chip = (
          <button
            key={segment.value}
            type="button"
            className={`${styles.segment} ${segment.icon ? styles.iconChip : ""} ${
              isActive ? styles.active : ""
            } ${withLabel ? styles.labelled : ""} ${segment.dimmed ? styles.dimmed : ""}`}
            aria-pressed={isActive}
            tabIndex={tabIndex}
            aria-disabled={segment.disabled ? true : undefined}
            aria-label={segment.icon && !withLabel ? segment.label : undefined}
            onClick={() => {
              if (!segment.disabled) onChange(segment.value);
            }}
          >
            {segment.icon ?? segment.label}
            {withLabel ? <span className={styles.segmentLabel}>{segment.label}</span> : null}
            {segment.count != null ? (
              <span className={styles.count}>{formatCount(segment.count)}</span>
            ) : null}
          </button>
        );
        return segment.hint ? (
          <Tooltip key={segment.value} label={segment.hint}>
            {chip}
          </Tooltip>
        ) : (
          chip
        );
      })}
    </div>
  );
}
