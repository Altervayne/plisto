// -- Framework Imports --
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

// -- Component Imports --
import { IconButton } from "../../common/IconButton";
import { PickerPreview } from "./PickerPreview";
import { PickerRail } from "./PickerRail";
import { PickerWall } from "./PickerWall";
import { LicenceLine } from "./LicenceLine";
import { SearchField } from "../../common/SearchField";

// -- Icon Imports --
import { X } from "lucide-react";

// -- Hook Imports --
import { useMountTransition } from "../../../hooks/useMountTransition";

// -- State Imports --
import { usePickerStore } from "../../../state/covers/pickerStore";

// -- Utils Imports --
import { inTextEntry } from "../../../lib/keyScope";
import { CATALOG, libraryCover } from "../library/registry";
import { PickerImages } from "./pickerImages";
import { lookupStyle } from "./styleText";
import { buildSections, coverSeed, firstCover, stepFocus, tileCount } from "./pickerModel";
import type { RailId, StepKey } from "./pickerModel";

// -- Type Imports --
import type { PickerTarget } from "../../../state/covers/pickerStore";
import type { WallJump } from "./PickerWall";

// -- i18n Imports --
import { createT, useLocale } from "../../../i18n";

// -- Style Imports --
import styles from "./CoverPicker.module.css";

/** The sheet's exit before it unmounts, matching --dur-soft on the exit keyframe. */
const EXIT_MS = 200;
const TOTAL = CATALOG.reduce((n, type) => n + type.covers.length, 0);
const ARROWS: readonly string[] = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];

/**
 * The cover picker: the item on the left wearing the focused cover, a rail of styles, and one long wall of
 * Plisto covers on the right with search, favourites and recents. `onUse` applies a cover; while it is
 * absent the sheet only previews. A dimmed modal portaled to the body, closed by Escape, the backdrop or
 * Cancel.
 */
export function CoverPicker({
  target,
  onClose,
  onUse,
}: {
  target: PickerTarget;
  onClose: () => void;
  onUse?: (coverId: string) => void;
}) {
  const locale = useLocale();
  const t = useMemo(() => createT(locale), [locale]);
  const favourites = usePickerStore((s) => s.favourites);
  const recents = usePickerStore((s) => s.recents);
  const toggleFavourite = usePickerStore((s) => s.toggleFavourite);

  const [query, setQuery] = useState("");
  const [rail, setRail] = useState<RailId>("all");
  const [focusId, setFocusId] = useState<string | null>(null);
  const [jump, setJump] = useState<WallJump | null>(null);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const [licenceOpen, setLicenceOpen] = useState(false);
  const columns = useRef(5);
  const search = useRef<HTMLInputElement>(null);

  // Own the card's lifetime so a close plays its exit before the host drops it.
  const [open, setOpen] = useState(true);
  const card = useMountTransition(open, EXIT_MS);
  const requestClose = useCallback(() => setOpen(false), []);
  useEffect(() => {
    if (!card.mounted) onClose();
  }, [card.mounted, onClose]);

  // The renders belong to this picker: made once per target, every blob URL revoked on the way out.
  const [images, setImages] = useState<PickerImages | null>(null);
  useEffect(() => {
    const made = new PickerImages({
      seed: coverSeed(target.kind, target.id),
      title: target.title,
      untitled: t((d) => d.albums.untitled),
    });
    setImages(made);
    return () => made.dispose();
  }, [target, t]);

  const styleText = useCallback((id: string) => lookupStyle(t, id) ?? { name: id, blurb: "" }, [t]);
  const sections = useMemo(
    () => buildSections({ styles: CATALOG, styleText, rail, query, favourites, recents }),
    [styleText, rail, query, favourites, recents],
  );

  // A focus that left the wall (a search, a rail change) falls to the first tile.
  const onWall = focusId != null && sections.some((s) => s.coverIds.includes(focusId));
  const focus = onWall ? focusId : firstCover(sections);
  const focused = focus ? libraryCover(focus) : undefined;

  const move = useCallback((id: string | null) => {
    if (id == null) return;
    setFocusId(id);
    setReveal((r) => ({ id, n: (r?.n ?? 0) + 1 }));
  }, []);

  const select = useCallback((id: RailId) => {
    setRail(id);
    setQuery("");
    setJump((j) => ({ id, n: (j?.n ?? 0) + 1 }));
  }, []);

  const apply = useCallback(
    (id: string | null) => {
      if (id && onUse) onUse(id);
    },
    [onUse],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (licenceOpen) setLicenceOpen(false);
        else requestClose();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        search.current?.focus();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const typing = inTextEntry(document.activeElement);
      if (ARROWS.includes(event.key)) {
        // Left and right belong to the caret while typing.
        if (typing && (event.key === "ArrowLeft" || event.key === "ArrowRight")) return;
        event.preventDefault();
        move(stepFocus(sections, focus, event.key as StepKey, columns.current));
      } else if (event.key === "Enter") {
        if (document.activeElement instanceof HTMLButtonElement) return;
        event.preventDefault();
        apply(focus);
      } else if ((event.key === "f" || event.key === "F") && !typing && focus) {
        event.preventDefault();
        toggleFavourite(focus);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sections, focus, licenceOpen, move, apply, requestClose, toggleFavourite]);

  if (!card.mounted) return null;

  const title =
    target.kind === "tracks"
      ? t((d) => d.coverLibrary.picker.title.tracks, { n: target.count ?? 0 })
      : t((d) => d.coverLibrary.picker.title[target.kind]);
  const kindWord = target.kind === "tracks" ? "" : `${t((d) => d.coverLibrary.picker.kind[target.kind as "album"])} · `;
  const styleName = focused ? (lookupStyle(t, focused.typeId)?.name ?? "") : "";
  const total = tileCount(sections);

  const headingOf = (section: { id: string; kind: string }) =>
    section.kind === "fav"
      ? t((d) => d.coverLibrary.picker.rail.fav)
      : section.kind === "recent"
        ? t((d) => d.coverLibrary.picker.rail.recent)
        : (lookupStyle(t, section.id)?.name ?? section.id);
  const blurbOf = (section: { id: string; kind: string; coverIds: string[] }) => {
    if (query.trim() !== "") return "";
    if (section.kind === "fav") return t((d) => d.coverLibrary.picker.favBlurb);
    if (section.kind === "recent") return t((d) => d.coverLibrary.picker.recentBlurb);
    return lookupStyle(t, section.id)?.blurb ?? "";
  };

  const railLibrary = [
    { id: "all", label: t((d) => d.coverLibrary.picker.rail.all), count: TOTAL },
    { id: "fav", label: t((d) => d.coverLibrary.picker.rail.fav), count: favourites.length },
    { id: "recent", label: t((d) => d.coverLibrary.picker.rail.recent), count: recents.length },
  ];
  const railStyles = CATALOG.map((type) => ({ id: type.id, label: lookupStyle(t, type.id)?.name ?? type.id, count: type.covers.length }));

  return createPortal(
    <div className={styles.overlay} data-state={card.state}>
      <div className={styles.backdrop} onClick={requestClose} aria-hidden="true" />
      <div className={styles.panel} role="dialog" aria-modal="true" aria-label={title}>
        <div className={styles.header}>
          <div className={styles.heading}>
            <h2 className={styles.title}>{title}</h2>
            <p className={styles.sub}>{t((d) => d.coverLibrary.picker.sub)}</p>
          </div>
          <IconButton aria-label={t((d) => d.common.close)} onClick={requestClose}>
            <X size={16} strokeWidth={1.8} aria-hidden="true" />
          </IconButton>
        </div>

        <div className={styles.body}>
          {images ? (
            <PickerPreview
              images={images}
              coverId={focus}
              coverName={focused?.name ?? ""}
              styleName={styleName}
              title={target.title}
              meta={`${kindWord}${target.subtitle}`}
              favourite={focus != null && favourites.includes(focus)}
              labels={{
                favourite: t((d) => d.coverLibrary.picker.favourite),
                use: t((d) => d.coverLibrary.picker.use),
                cancel: t((d) => d.coverLibrary.picker.cancel),
              }}
              onToggleFavourite={() => focus && toggleFavourite(focus)}
              onUse={onUse ? () => apply(focus) : undefined}
              onCancel={requestClose}
            />
          ) : (
            <div />
          )}
          <PickerRail
            active={query.trim() !== "" ? "" : rail}
            library={railLibrary}
            styleEntries={railStyles}
            labels={{
              library: t((d) => d.coverLibrary.picker.rail.libraryGap),
              styles: t((d) => d.coverLibrary.picker.rail.stylesGap),
            }}
            onSelect={select}
          />
          <div className={styles.main}>
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder={t((d) => d.coverLibrary.picker.search, { n: TOTAL })}
              ref={search}
            />
            {images ? (
              <PickerWall
                sections={sections}
                images={images}
                focus={focus}
                current={null}
                favourites={favourites}
                heading={headingOf}
                blurb={blurbOf}
                jump={jump}
                reveal={reveal}
                columnsRef={columns}
                onFocus={setFocusId}
                onUse={(id) => {
                  setFocusId(id);
                  apply(id);
                }}
              >
                {total === 0 && query.trim() !== "" ? (
                  <div className={styles.empty}>
                    <div className={styles.emptyTitle}>{t((d) => d.coverLibrary.picker.noResult, { q: query.trim() })}</div>
                    <div className={styles.emptyHint}>{t((d) => d.coverLibrary.picker.noResultHint)}</div>
                    <button type="button" className={styles.clear} onClick={() => setQuery("")}>
                      {t((d) => d.coverLibrary.picker.clearSearch)}
                    </button>
                  </div>
                ) : null}
              </PickerWall>
            ) : null}
            <div className={styles.foot}>
              <div className={styles.keys}>
                {(["move", "use", "fav", "close"] as const).map((key) => (
                  <span key={key}>
                    <kbd>{t((d) => d.coverLibrary.picker.keys[`${key}Cap`])}</kbd> {t((d) => d.coverLibrary.picker.keys[key])}
                  </span>
                ))}
              </div>
              <LicenceLine open={licenceOpen} onToggle={() => setLicenceOpen((v) => !v)} onClose={() => setLicenceOpen(false)} />
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
