// -- Framework Imports --
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

// -- Icon Imports --
import { Check, ChevronDown } from "lucide-react";

// -- Component Imports --
import { QuietButton } from "../../common/QuietButton";

// -- Type Imports --
import type { LyricsSourceInfo } from "../../../types";

// -- i18n Imports --
import { useLocale, useT } from "../../../i18n";
import type { Translate } from "../../../i18n";
import type { Locale } from "../../../i18n/types";

// -- Style Imports --
import styles from "./LyricsFoot.module.css";

// ISO 639-2 codes that name no language.
const NO_LANGUAGE = new Set(["und", "xxx", "zxx", "mis", "mul"]);

/** The display name of a tag frame's language code in the app's language, or null when it names none. */
function languageName(code: string | null, locale: Locale): string | null {
  const lower = code?.trim().toLowerCase();
  if (!lower || NO_LANGUAGE.has(lower)) return null;
  try {
    const name = new Intl.DisplayNames([locale], { type: "language" }).of(lower);
    return name && name.toLowerCase() !== lower ? name : null;
  } catch {
    return null;
  }
}

/** What a source holds and where, for its menu row. */
function sourceDetail(source: LyricsSourceInfo, t: Translate, locale: Locale): string {
  const kind =
    source.lyrics === "plain" ? t((d) => d.player.lyrics.kindPlain) : t((d) => d.player.lyrics.kindSynced);
  if (source.kind === "sidecar") return t((d) => d.player.lyrics.besideFile, { kind });
  const language = languageName(source.lang, locale);
  return language ? t((d) => d.player.lyrics.withLanguage, { kind, language }) : kind;
}

/**
 * The column's foot: where the shown lyrics come from, and, only when the track has more than one source,
 * a menu listing them all in precedence order with the shown one checked. A row picks that source; the
 * shown one's row only closes the menu. `sourceIndex` is the shown source's place in the order.
 */
export function LyricsFoot({
  source,
  others,
  sourceIndex = 0,
  onChoose,
}: {
  source: LyricsSourceInfo;
  others: LyricsSourceInfo[];
  sourceIndex?: number;
  onChoose: (index: number) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const footRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);
  const titleId = useId();

  const label =
    source.kind === "sidecar" && source.name
      ? t((d) => d.player.lyrics.fromFile, { name: source.name })
      : t((d) => d.player.lyrics.fromTags);
  const sources = [...others];
  sources.splice(Math.min(sourceIndex, others.length), 0, source);
  const shown = Math.min(sourceIndex, others.length);

  // An outside press closes the menu; focus goes to the shown source on open.
  useEffect(() => {
    if (!open) return;
    itemRefs.current[shown]?.focus();
    const onPointerDown = (e: PointerEvent) => {
      if (!footRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    footRef.current?.querySelector<HTMLButtonElement>("[aria-haspopup]")?.focus();
  };

  const choose = (index: number) => {
    if (index !== shown) onChoose(index);
    close();
  };

  const onMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = itemRefs.current.findIndex((el) => el === document.activeElement);
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "Tab") {
      setOpen(false);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      itemRefs.current[(at + step + sources.length) % sources.length]?.focus();
    } else if ((e.key === "Enter" || e.key === " ") && at >= 0) {
      e.preventDefault();
      choose(at);
    }
  };

  return (
    <div ref={footRef} className={styles.foot}>
      <span className={styles.source}>{label}</span>
      {others.length > 0 ? (
        <QuietButton
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((was) => !was)}
        >
          {t((d) => d.player.lyrics.otherSources, { n: others.length })}
          <ChevronDown size={13} strokeWidth={1.8} aria-hidden="true" />
        </QuietButton>
      ) : null}
      {open ? (
        <div className={styles.menu} role="menu" aria-labelledby={titleId} onKeyDown={onMenuKeyDown}>
          <div id={titleId} className={styles.title}>
            {t((d) => d.player.lyrics.sourcesTitle)}
          </div>
          {sources.map((s, i) => (
            <div
              key={`${s.kind}:${s.name ?? ""}:${s.lang ?? ""}:${i}`}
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
                <span dir="auto">{s.kind === "sidecar" && s.name ? s.name : t((d) => d.player.lyrics.tagsSource)}</span>
                <small className={styles.detail}>{sourceDetail(s, t, locale)}</small>
              </span>
              <span className={styles.check}>
                {i === shown ? <Check size={15} strokeWidth={2} aria-hidden="true" /> : null}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
