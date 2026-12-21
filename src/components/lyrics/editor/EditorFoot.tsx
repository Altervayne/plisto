// -- Framework Imports --
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";

// -- Icon Imports --
import { Check, ChevronDown, File, FolderOpen } from "lucide-react";

// -- Component Imports --
import { PrimaryButton } from "../../common/PrimaryButton";
import { QuietButton } from "../../common/QuietButton";
import { Tooltip } from "../../common/Tooltip";

// -- Utils Imports --
import { revealFile } from "../../../lib/opener";

// -- i18n Imports --
import { useT } from "../../../i18n";
import type { Dict } from "../../../i18n/en";

// -- Style Imports --
import styles from "./EditorFoot.module.css";

/** An encoding the menu offers: the label a re-read takes, its display name, and the script it covers. */
interface EncodingChoice {
  label: string;
  name: string;
  detail: ((d: Dict) => string) | null;
}

const ENCODINGS: readonly EncodingChoice[] = [
  { label: "utf-8", name: "UTF-8", detail: null },
  {
    label: "windows-1252",
    name: "Windows-1252",
    detail: (d) => d.lyricsEditor.encodingWestern,
  },
  {
    label: "gbk",
    name: "GBK",
    detail: (d) => d.lyricsEditor.encodingChineseSimplified,
  },
  {
    label: "big5",
    name: "Big5",
    detail: (d) => d.lyricsEditor.encodingChineseTraditional,
  },
  {
    label: "shift_jis",
    name: "Shift-JIS",
    detail: (d) => d.lyricsEditor.encodingJapanese,
  },
];

const fold = (name: string) => name.toLowerCase().replace(/[-_]/g, "");

/** The menu row for a decoder name ("windows-1252", "Shift_JIS"), or null for one the menu does not list. */
export function encodingChoice(encoding: string): EncodingChoice | null {
  return ENCODINGS.find((e) => fold(e.label) === fold(encoding)) ?? null;
}

/** A decoder name as the editor shows it. */
export function encodingName(encoding: string): string {
  return encodingChoice(encoding)?.name ?? encoding;
}

/** The file's encoding as a pill that opens the pick: each choice re-reads the file under it. */
function EncodingPick({
  encoding,
  detected,
  onPick,
}: {
  encoding: string;
  detected: boolean;
  onPick: (label: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);
  const titleId = useId();
  const current = encodingChoice(encoding);
  const choices = current
    ? ENCODINGS
    : [...ENCODINGS, { label: encoding, name: encoding, detail: null }];
  const shown = choices.findIndex((c) => fold(c.label) === fold(encoding));

  useEffect(() => {
    if (!open) return;
    itemRefs.current[Math.max(shown, 0)]?.focus();
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    wrapRef.current
      ?.querySelector<HTMLButtonElement>("[aria-haspopup]")
      ?.focus();
  };

  const choose = (index: number) => {
    if (index !== shown) onPick(choices[index].label);
    close();
  };

  const onMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = itemRefs.current.findIndex(
      (el) => el === document.activeElement,
    );
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "Tab") {
      setOpen(false);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      itemRefs.current[(at + step + choices.length) % choices.length]?.focus();
    } else if ((e.key === "Enter" || e.key === " ") && at >= 0) {
      e.preventDefault();
      choose(at);
    }
  };

  const detailOf = (choice: EncodingChoice, index: number): string | null => {
    const kind = choice.detail ? t(choice.detail) : null;
    if (index !== shown || !detected) return kind;
    return kind
      ? t((d) => d.lyricsEditor.encodingDetected, { kind })
      : t((d) => d.lyricsEditor.detected);
  };

  return (
    <span ref={wrapRef} className={styles.pickWrap}>
      <Tooltip label={t((d) => d.lyricsEditor.encodingLabel)}>
        <button
          type="button"
          className={styles.pill}
          aria-label={`${t((d) => d.lyricsEditor.encodingLabel)}: ${encodingName(encoding)}`}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((was) => !was)}
        >
          {encodingName(encoding)}
          <ChevronDown size={12} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </Tooltip>
      {open ? (
        <div
          className={styles.menu}
          role="menu"
          aria-labelledby={titleId}
          onKeyDown={onMenuKeyDown}
        >
          <div id={titleId} className={styles.menuTitle}>
            {t((d) => d.lyricsEditor.encodingLabel)}
          </div>
          {choices.map((choice, i) => {
            const detail = detailOf(choice, i);
            return (
              <div
                key={choice.label}
                ref={(el) => {
                  itemRefs.current[i] = el;
                }}
                className={styles.item}
                role="menuitemradio"
                aria-checked={i === shown}
                tabIndex={-1}
                onClick={() => choose(i)}
              >
                <span className={styles.label}>
                  <span>{choice.name}</span>
                  {detail ? (
                    <small className={styles.detail}>{detail}</small>
                  ) : null}
                </span>
                <span className={styles.check}>
                  {i === shown ? (
                    <Check size={15} strokeWidth={2} aria-hidden="true" />
                  ) : null}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}
    </span>
  );
}

/** A sentence with `{name}` in it, the name set in bold. */
function NamedLine({ template, name }: { template: string; name: string }) {
  const [lead, tail = ""] = template.split("{name}");
  return (
    <span className={styles.sourceText}>
      {lead}
      <b dir="auto">{name}</b>
      {tail}
    </span>
  );
}

/**
 * The editor's foot: where Save writes (the lyrics file, or the new one it creates beside the music
 * file), the encoding the file was read in with its pick, "Show in Explorer" once the file exists, and
 * Save. `target` is the chosen save target when it is not the lyrics file beside the music file, shown as
 * a pill; `into` words the source as "Saves into" the named music file. `saveShown` is false while "Allow and save" stands in for Save, so one accent shows at a time.
 * `extra` sits before the buttons: Timing mode puts its whole-song offset there.
 */
export function EditorFoot({
  name,
  exists,
  into = false,
  target = null,
  revealPath,
  encoding,
  detected,
  saveShown,
  canSave,
  onSave,
  onPickEncoding,
  extra = null,
}: {
  name: string;
  exists: boolean;
  into?: boolean;
  target?: string | null;
  revealPath: string | null;
  /** The decoder the lyrics file was read with; null when there is no file to read. */
  encoding: string | null;
  detected: boolean;
  saveShown: boolean;
  canSave: boolean;
  onSave: () => void;
  onPickEncoding: (label: string) => void;
  extra?: ReactNode;
}) {
  const t = useT();
  const template = into
    ? t((d) => d.lyricsEditor.savesInto)
    : exists
      ? t((d) => d.lyricsEditor.fromFile)
      : t((d) => d.lyricsEditor.newFile);
  return (
    <div className={styles.foot}>
      <span className={styles.source}>
        <File size={14} strokeWidth={1.8} aria-hidden="true" />
        <NamedLine template={template} name={name} />
        {encoding ? (
          <EncodingPick
            encoding={encoding}
            detected={detected}
            onPick={onPickEncoding}
          />
        ) : null}
      </span>
      {target ? (
        <span className={styles.target}>{t((d) => d.lyricsEditor.saveTarget, { target })}</span>
      ) : null}
      <span className={styles.grow} />
      {extra}
      {saveShown ? (
        <>
          {exists ? (
            <QuietButton
              disabled={!revealPath}
              onClick={() => {
                if (revealPath) void revealFile(revealPath);
              }}
            >
              <FolderOpen size={14} strokeWidth={1.8} aria-hidden="true" />
              {t((d) => d.lyricsEditor.showInExplorer)}
            </QuietButton>
          ) : (
            // A disabled button gets no pointer events, so the hint sits on a wrapper.
            <Tooltip label={t((d) => d.lyricsEditor.noFileYet)}>
              <span className={styles.hintWrap}>
                <QuietButton disabled>
                  <FolderOpen size={14} strokeWidth={1.8} aria-hidden="true" />
                  {t((d) => d.lyricsEditor.showInExplorer)}
                </QuietButton>
              </span>
            </Tooltip>
          )}
          <PrimaryButton disabled={!canSave} onClick={onSave}>
            {t((d) => d.lyricsEditor.save)}
          </PrimaryButton>
        </>
      ) : null}
    </div>
  );
}
