// -- Framework Imports --
import { useEffect, useRef } from "react";
import type { KeyboardEvent } from "react";

// -- Icon Imports --
import { Check, Copy, Search } from "lucide-react";

// -- Component Imports --
import { ScrollArea } from "../../common/ScrollArea/ScrollArea";

// -- Unit Imports --
import { BOX_ICON } from "./boxIcons";
import { BOX_LABEL } from "../boxLabels";
import { pickerRows, stepRow } from "./pickerModel";
import { PICKER_STEPS } from "./pickerSteps";

// -- Type Imports --
import type { BoxType } from "../boxCatalog";
import type { PickerGroup } from "./pickerModel";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./Picker.module.css";

/**
 * The picker's left pane: the filter over a listbox of the mode's boxes, by section. Focus opens in the
 * filter; Down enters the list, the arrows wrap, Enter picks. The shown row is the one tab stop, so Tab
 * from the filter lands where the preview is.
 */
export function PickerList({
  groups,
  shown,
  query,
  onQuery,
  onShow,
  onChoose,
}: {
  groups: PickerGroup[];
  shown: BoxType | null;
  query: string;
  onQuery: (query: string) => void;
  onShow: (type: BoxType) => void;
  onChoose: (type: BoxType) => void;
}) {
  const t = useT();
  const filterRef = useRef<HTMLInputElement | null>(null);
  const rowRefs = useRef(new Map<BoxType, HTMLButtonElement>());
  const rows = pickerRows(groups);

  useEffect(() => {
    filterRef.current?.focus();
  }, []);

  const moveTo = (type: BoxType | null) => {
    if (!type) return;
    onShow(type);
    rowRefs.current.get(type)?.focus();
  };

  const onFilterKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "ArrowDown") return;
    event.preventDefault();
    moveTo(stepRow(rows, null, 1));
  };

  const onRowKey = (event: KeyboardEvent<HTMLButtonElement>, type: BoxType, onHome: boolean) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      moveTo(stepRow(rows, type, event.key === "ArrowDown" ? 1 : -1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (!onHome) onChoose(type);
    }
  };

  return (
    <div className={styles.left}>
      <label className={styles.filter}>
        <Search size={14} strokeWidth={2} aria-hidden="true" />
        <input
          ref={filterRef}
          type="text"
          value={query}
          placeholder={t((d) => d.home.picker.filter)}
          aria-label={t((d) => d.home.picker.filter)}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={onFilterKey}
        />
      </label>

      <ScrollArea className={styles.listScroll} contentClassName={styles.listBody}>
        <div role="listbox" aria-label={t((d) => d.home.picker.list)}>
          {groups.map((group) => (
            <div key={group.section} role="group" aria-labelledby={`picker-${group.section}`}>
              <h4 id={`picker-${group.section}`} className={styles.groupTitle}>
                {t((d) => d.home.sections[group.section])}
              </h4>
              {group.rows.map((row) => {
                const Icon = BOX_ICON[row.type];
                return (
                  <button
                    key={row.type}
                    ref={(node) => {
                      if (node) rowRefs.current.set(row.type, node);
                      else rowRefs.current.delete(row.type);
                    }}
                    type="button"
                    role="option"
                    aria-selected={row.type === shown}
                    tabIndex={row.type === shown ? 0 : -1}
                    className={styles.row}
                    data-shown={row.type === shown ? "" : undefined}
                    data-on-home={row.onHome ? "" : undefined}
                    onMouseEnter={() => onShow(row.type)}
                    onFocus={() => onShow(row.type)}
                    // A box with a second step opens it from a click; any other click only shows it.
                    onClick={() => (PICKER_STEPS[row.type] ? onChoose(row.type) : onShow(row.type))}
                    onKeyDown={(event) => onRowKey(event, row.type, row.onHome)}
                  >
                    <span className={styles.rowIcon}>
                      <Icon size={15} strokeWidth={2} />
                    </span>
                    <span className={styles.rowName}>{t(BOX_LABEL[row.type])}</span>
                    {row.many ? (
                      <span className={styles.badge}>
                        <Copy size={11} strokeWidth={2} />
                        {t((d) => d.home.picker.many)}
                      </span>
                    ) : null}
                    {row.onHome ? (
                      <span className={`${styles.badge} ${styles.badgeQuiet}`}>
                        <Check size={11} strokeWidth={2.4} />
                        {t((d) => d.home.picker.onHome)}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        {rows.length === 0 ? (
          <div className={styles.noMatch}>
            <b>{t((d) => d.home.picker.noMatchTitle, { q: query.trim() })}</b>
            <span>{t((d) => d.home.picker.noMatchLine)}</span>
          </div>
        ) : null}
      </ScrollArea>
    </div>
  );
}
