// -- Framework Imports --
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

// -- Icon Imports --
import { Check, ChevronLeft, ChevronRight, ListFilter, X } from "lucide-react";

// -- Component Imports --
import { ScrollArea } from "../common/ScrollArea/ScrollArea";
import { DuplicatesFilterRow } from "./DuplicatesFilterRow";
import { RatingValueGlyph } from "./RatingValueGlyph";

// -- Utils Imports --
import {
  EMPTY_INDEX,
  FACET_KEYS,
  facetOptions,
  hasFacet,
  removeFacet,
  toggleFacet,
} from "./trackFacets";

// -- Type Imports --
import type { FacetKey, GridFacet } from "./trackFacets";
import type { AlbumRow, TrackRow } from "../../types";

// -- i18n Imports --
import { useT } from "../../i18n";
import type { Dict } from "../../i18n/en";

// -- Style Imports --
import styles from "./FacetFilter.module.css";

/** Each facet's dict label, reusing the field names the peek already carries. */
export const FACET_LABEL: Record<FacetKey, (d: Dict) => string> = {
  artist: (d) => d.tracks.fields.artist,
  album_artist: (d) => d.tracks.fields.albumArtist,
  album: (d) => d.tracks.fields.album,
  genre: (d) => d.tracks.fields.genre,
  year: (d) => d.tracks.fields.year,
  rating: (d) => d.ratings.field,
};

/** A Rating value as the menu and its chip name it. */
const RATING_VALUE_LABEL: Record<string, (d: Dict) => string> = {
  "5": (d) => d.ratings.facet.five,
  "4+": (d) => d.ratings.facet.fourUp,
  "3+": (d) => d.ratings.facet.threeUp,
  unrated: (d) => d.ratings.facet.unrated,
  favourite: (d) => d.ratings.facet.favourites,
};

/**
 * The grid's facet control: a quiet trigger opening a two-step menu (pick a facet, then a value), with the
 * active filters trailing as removable accent-weak chips. Values within a facet OR, chips across facets
 * AND, matching filterByFacets. Options come from the passed rows, so the menu offers only values present
 * in the current scope. Presentational over the store: the parent holds the chips and what a pick does.
 * Two top-level entries, "Missing metadata" and "Gone from disk", each toggle a whole-row narrowing that
 * composes with the facets, each its own accent-weak chip trailing beside them. A third, "Possible
 * duplicates...", opens the review sheet instead of narrowing. Escape closes the open menu, or clears
 * every filter when the menu is already closed.
 */
export function FacetFilter({
  tracks,
  genreNameById,
  albumIndex = EMPTY_INDEX,
  facets,
  onChange,
  missingMetadata,
  onMissingMetadataChange,
  gone,
  onGoneChange,
}: {
  tracks: TrackRow[];
  genreNameById: Map<number, string>;
  albumIndex?: Map<number, AlbumRow>;
  facets: GridFacet[];
  onChange: (facets: GridFacet[]) => void;
  missingMetadata: boolean;
  onMissingMetadataChange: (on: boolean) => void;
  gone: boolean;
  onGoneChange: (on: boolean) => void;
}) {
  const t = useT();
  // A value as shown: Rating values are codes with their own labels, the rest display as they are.
  const valueLabel = (facet: FacetKey, value: string) =>
    facet === "rating" ? t(RATING_VALUE_LABEL[value] ?? (() => value)) : value;
  const [open, setOpen] = useState(false);
  // Which facet's values the menu is showing; null rests on the facet list.
  const [step, setStep] = useState<FacetKey | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const options = useMemo(
    () => facetOptions(tracks, genreNameById, albumIndex),
    [tracks, genreNameById, albumIndex],
  );

  const anyActive = facets.length > 0 || missingMetadata || gone;
  // Loosen everything at once: the facet chips, the missing-metadata narrowing, and the gone narrowing
  // all back off.
  const clearAll = () => {
    onChange([]);
    onMissingMetadataChange(false);
    onGoneChange(false);
  };

  const close = () => {
    setOpen(false);
    setStep(null);
  };

  // While open, an outside press dismisses the menu.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) close();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  // Escape closes the open menu; with it already closed, Escape clears the whole chip bar.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape") return;
    if (open) {
      event.stopPropagation();
      close();
    } else if (anyActive) {
      event.stopPropagation();
      clearAll();
    }
  };

  return (
    <div className={styles.wrap} ref={wrapRef} onKeyDown={onKeyDown}>
      <button
        type="button"
        className={open ? `${styles.trigger} ${styles.triggerOpen}` : styles.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <ListFilter size={15} strokeWidth={1.8} aria-hidden="true" />
        {t((d) => d.tracks.filter)}
      </button>

      {missingMetadata ? (
        <span className={styles.chip}>
          <span className={styles.chipText}>{t((d) => d.tracks.missingMetadata)}</span>
          <button
            type="button"
            className={styles.chipRemove}
            aria-label={t((d) => d.tracks.removeFilter)}
            onClick={() => onMissingMetadataChange(false)}
          >
            <X size={12} strokeWidth={3} />
          </button>
        </span>
      ) : null}

      {gone ? (
        <span className={styles.chip}>
          <span className={styles.chipText}>{t((d) => d.tracks.goneFromDisk)}</span>
          <button
            type="button"
            className={styles.chipRemove}
            aria-label={t((d) => d.tracks.removeFilter)}
            onClick={() => onGoneChange(false)}
          >
            <X size={12} strokeWidth={3} />
          </button>
        </span>
      ) : null}

      {facets.map(({ facet, value }) => (
        <span key={`${facet}:${value}`} className={styles.chip}>
          <span className={styles.chipText}>
            {t(FACET_LABEL[facet])}: {valueLabel(facet, value)}
          </span>
          <button
            type="button"
            className={styles.chipRemove}
            aria-label={t((d) => d.tracks.removeFilter)}
            onClick={() => onChange(removeFacet(facets, facet, value))}
          >
            <X size={12} strokeWidth={3} />
          </button>
        </span>
      ))}

      {anyActive ? (
        <button type="button" className={styles.clear} onClick={clearAll}>
          {t((d) => d.tracks.clearFilters)}
        </button>
      ) : null}

      {open ? (
        <div className={styles.menu} role="menu">
          {step == null ? (
            <ul className={styles.list}>
              <li>
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={missingMetadata}
                  className={missingMetadata ? `${styles.row} ${styles.rowActive}` : styles.row}
                  onClick={() => onMissingMetadataChange(!missingMetadata)}
                >
                  <span className={styles.rowLabel}>{t((d) => d.tracks.missingMetadata)}</span>
                  {missingMetadata ? (
                    <Check
                      size={14}
                      strokeWidth={2.4}
                      className={styles.rowIcon}
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={gone}
                  className={gone ? `${styles.row} ${styles.rowActive}` : styles.row}
                  onClick={() => onGoneChange(!gone)}
                >
                  <span className={styles.rowLabel}>{t((d) => d.tracks.goneFromDisk)}</span>
                  {gone ? (
                    <Check
                      size={14}
                      strokeWidth={2.4}
                      className={styles.rowIcon}
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              </li>
              <DuplicatesFilterRow onPick={close} />
              {FACET_KEYS.map((facet) => {
                const count = options[facet].length;
                return (
                  <li key={facet}>
                    <button
                      type="button"
                      className={styles.row}
                      disabled={count === 0}
                      onClick={() => setStep(facet)}
                    >
                      <span className={styles.rowLabel}>{t(FACET_LABEL[facet])}</span>
                      <ChevronRight
                        size={15}
                        strokeWidth={1.8}
                        className={styles.rowIcon}
                        aria-hidden="true"
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <>
              <button type="button" className={styles.back} onClick={() => setStep(null)}>
                <ChevronLeft size={15} strokeWidth={1.8} aria-hidden="true" />
                {t(FACET_LABEL[step])}
              </button>
              <ScrollArea className={styles.scroll}>
                <ul className={styles.list} role="listbox" aria-label={t(FACET_LABEL[step])}>
                  {options[step].map((value) => {
                    const active = hasFacet(facets, step, value);
                    return (
                      <Fragment key={value}>
                        {step === "rating" && value === "favourite" ? (
                          <li className={styles.groupDivider} role="separator" />
                        ) : null}
                        <li>
                          <button
                            type="button"
                            role="option"
                            aria-selected={active}
                            className={active ? `${styles.row} ${styles.rowActive}` : styles.row}
                            onClick={() => onChange(toggleFacet(facets, step, value))}
                          >
                            {step === "rating" ? <RatingValueGlyph value={value} /> : null}
                            <span className={styles.rowLabel}>{valueLabel(step, value)}</span>
                            {active ? (
                              <Check
                                size={14}
                                strokeWidth={2.4}
                                className={styles.rowIcon}
                                aria-hidden="true"
                              />
                            ) : null}
                          </button>
                        </li>
                      </Fragment>
                    );
                  })}
                </ul>
              </ScrollArea>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
