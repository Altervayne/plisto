// -- Framework Imports --
import { useEffect, useId, useRef } from "react";
import type { KeyboardEvent, Ref } from "react";

// -- Icon Imports --
import { AlertTriangle, FolderOpen, Info, Search, X } from "lucide-react";

// -- Component Imports --
import { ScrollArea } from "../../common/ScrollArea/ScrollArea";
import { QuietButton } from "../../common/QuietButton";
import { SegmentedControl } from "../../common/SegmentedControl";
import { FilePickerRow } from "./FilePickerRow";

// -- Hook Imports --
import { usePickerModel } from "./usePickerModel";

// -- Utils Imports --
import { pickerKey } from "./pickerKeys";

// -- Type Imports --
import type { PickerMode } from "./pickerKeys";
import type { Verb } from "./usePickerModel";
import type { ToolSession } from "../../../state/shell/store";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./FilePicker.module.css";

/**
 * The editor's file picker: a search field over the recents, the library matches or the longest files,
 * then Browse files... and the verb to open as. One combobox: the field keeps focus, Up and Down move the
 * target over rows that can open, Enter opens it. `popover` frames it under the header's Change file and
 * Escape closes it; `inline` sets it on the idle stage, where Escape clears the query. Keys pressed inside
 * stop here, so the workbench under a popover never acts on them; modified keys pass to the shell.
 */
export function FilePicker({
  mode,
  session,
  fieldRef,
  onLeave,
  onClose,
}: {
  mode: PickerMode;
  session: ToolSession | null;
  fieldRef?: Ref<HTMLInputElement>;
  onLeave: () => void;
  onClose?: () => void;
}) {
  const t = useT();
  const m = usePickerModel(session, onLeave);
  const { view, target } = m;
  const listId = useId();
  const rowId = (index: number) => `${listId}-${index}`;
  const viewportRef = useRef<HTMLDivElement | null>(null);

  // Keep the target on screen as the keys walk past the list's edge.
  useEffect(() => {
    if (target < 0) return;
    viewportRef.current?.querySelector(`[data-index="${target}"]`)?.scrollIntoView({ block: "nearest" });
  }, [target]);

  const onFieldKey = (event: KeyboardEvent<HTMLInputElement>) => {
    const result = pickerKey(event.key, { rows: view.rows, target, mode, query: m.query });
    if (!result) return;
    event.preventDefault();
    event.stopPropagation();
    if (result.kind === "move") m.moveTo(result.target);
    else if (result.kind === "open") m.pick(view.rows[result.index]);
    else if (result.kind === "clear") m.setQuery("");
    else if (result.kind === "close") onClose?.();
  };

  const onRootKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape") {
      if (mode !== "popover") return;
      event.preventDefault();
      onClose?.();
    }
    event.stopPropagation();
  };

  let label: string;
  if (view.label === "matches") label = t((d) => d.splice.picker.matches, { n: view.count });
  else if (view.label === "longest") label = t((d) => d.splice.picker.longest);
  else label = t((d) => d.splice.picker.recent);

  let list;
  if (view.rows.length > 0) {
    list = (
      <ScrollArea className={styles.list} viewportRef={viewportRef}>
        <div
          id={listId}
          role="listbox"
          aria-label={t((d) => d.splice.picker.label)}
          aria-disabled={m.busy ? true : undefined}
          className={`${styles.rows} ${m.busy ? styles.off : ""}`}
        >
          {view.rows.map((row, i) => (
            <FilePickerRow
              key={row.key}
              row={row}
              id={rowId(i)}
              index={i}
              hot={i === target}
              current={row.key === m.openKey}
              onPick={m.pick}
            />
          ))}
        </div>
      </ScrollArea>
    );
  } else if (view.label === "matches") {
    list = (
      <div className={styles.empty}>
        <b>{t((d) => d.splice.picker.noMatchTitle, { q: m.query.trim() })}</b>
        <span>{t((d) => d.splice.picker.noMatchLine)}</span>
      </div>
    );
  } else if (view.label === "longest") {
    list = (
      <div className={styles.empty}>
        <b>{t((d) => d.splice.picker.noLongTitle)}</b>
      </div>
    );
  } else if (view.label === "recent") {
    list = (
      <div className={styles.empty}>
        <b>{t((d) => d.splice.picker.emptyTitle)}</b>
        <span>{t((d) => d.splice.picker.emptyLine)}</span>
      </div>
    );
  }

  const legend = [
    t((d) => d.splice.picker.keyMove),
    t((d) => d.finder.keyOpen),
    t((d) => d.splice.picker.keyTab),
    ...(mode === "popover" ? [t((d) => d.finder.keyClose)] : []),
  ];

  return (
    <div
      className={mode === "popover" ? styles.popover : styles.inline}
      role={mode === "popover" ? "dialog" : "group"}
      aria-label={t((d) => d.splice.picker.label)}
      onKeyDown={onRootKey}
    >
      <label className={styles.field}>
        <Search size={15} strokeWidth={1.8} className={styles.glyph} aria-hidden="true" />
        <input
          ref={fieldRef}
          type="text"
          className={styles.input}
          autoFocus={mode === "popover"}
          spellCheck={false}
          autoComplete="off"
          role="combobox"
          aria-expanded={view.rows.length > 0}
          aria-autocomplete="list"
          aria-controls={view.rows.length > 0 ? listId : undefined}
          aria-activedescendant={target >= 0 ? rowId(target) : undefined}
          aria-label={t((d) => d.splice.picker.searchLabel)}
          placeholder={t((d) => d.splice.picker.searchPlaceholder)}
          value={m.query}
          onChange={(event) => m.setQuery(event.target.value)}
          onKeyDown={onFieldKey}
        />
        {m.query ? (
          <button
            type="button"
            tabIndex={-1}
            className={styles.clear}
            aria-label={t((d) => d.splice.picker.clearSearch)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => m.setQuery("")}
          >
            <X size={13} strokeWidth={1.8} aria-hidden="true" />
          </button>
        ) : null}
      </label>

      <div className={styles.bar}>
        <span className={styles.label}>{label}</span>
        <button
          type="button"
          className={`${styles.chip} ${m.long ? styles.chipOn : ""}`}
          aria-pressed={m.long}
          onClick={m.toggleLong}
        >
          {t((d) => d.splice.picker.longChip)}
        </button>
        {view.label === "longest" ? (
          <span className={styles.count}>{t((d) => d.splice.picker.longCount, { n: view.count })}</span>
        ) : null}
      </div>

      {m.notice ? (
        <div className={`${styles.notice} ${m.notice === "unsupported" ? styles.warn : ""}`} role="status">
          {m.notice === "unsupported" ? (
            <AlertTriangle size={15} strokeWidth={1.8} aria-hidden="true" />
          ) : (
            <Info size={15} strokeWidth={1.8} aria-hidden="true" />
          )}
          <span>
            {m.notice === "unsupported" ? t((d) => d.splice.unsupported) : t((d) => d.splice.picker.writeRunning)}
          </span>
        </div>
      ) : null}

      {list}

      <div className={styles.keys} aria-hidden="true">
        {legend.map((part) => (
          <span key={part}>{part}</span>
        ))}
      </div>

      <div className={styles.foot}>
        <QuietButton onClick={m.browse} disabled={m.busy}>
          <FolderOpen size={15} strokeWidth={1.8} aria-hidden="true" />
          {t((d) => d.splice.picker.browse)}
        </QuietButton>
        <span className={styles.openAs}>
          <span aria-hidden="true">{t((d) => d.splice.picker.openAs)}</span>
          <SegmentedControl<Verb>
            small
            label={t((d) => d.splice.picker.openAs)}
            value={m.verb}
            onChange={m.setVerb}
            segments={[
              { value: "split", label: t((d) => d.splice.picker.openAsSplit) },
              { value: "trim", label: t((d) => d.splice.picker.openAsTrim) },
            ]}
          />
        </span>
      </div>
    </div>
  );
}
