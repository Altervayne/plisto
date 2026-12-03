// -- Framework Imports --
import { useEffect, useMemo, useRef, useState } from "react";

// -- Icon Imports --
import { Check, Plus, Search, X } from "lucide-react";

// -- Component Imports --
import { PrimaryButton } from "../../common/PrimaryButton";
import { SegmentedControl } from "../../common/SegmentedControl";
import { ItemCover } from "../items/ItemCover";
import { PinPopover } from "./PinPopover";

// -- Unit Imports --
import { toggleState } from "./pinItems";
import { buildPinIndex, candidateKey, searchPinIndex } from "./pinSearch";

// -- Hook Imports --
import { usePinLookup } from "./usePinEntries";

// -- State Imports --
import { addPinItem, removePinnedItems } from "../../../state/pins/actions";
import { usePinItems } from "../../../state/pins/store";

// -- Type Imports --
import type { HomeItem } from "../items/homeItem";
import type { PinCandidate, PinIndex, PinScope, PinSearchScope } from "./pinSearch";
import type { PinRow } from "../../../types";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./PinList.module.css";

const WIDTH = 380;

const KINDS: readonly PinScope[] = ["album", "single", "track"];

/** The cover draws from a kind and an id alone. */
function coverItem(candidate: PinCandidate): HomeItem {
  return {
    key: candidateKey(candidate),
    kind: candidate.kind,
    id: candidate.coverId,
    title: candidate.title,
    artist: candidate.artist,
    album: candidate.album,
    year: candidate.year,
    durationSecs: null,
    trackCount: 1,
    trackIds: [],
    genreIds: [],
    gone: false,
  };
}

// One index serves every open popover: it rebuilds only when the library indexes change.
let indexMemo: { lookup: unknown; untitled: string; index: PinIndex } | null = null;

/**
 * One search over filed albums, singles and present tracks, scoped by the toggle. Each row toggles its
 * thing in the box in place and the panel stays open, so a few go in one visit; a removal offers Undo.
 * An empty search offers the newest of each.
 */
export function PinAddPopover({
  pin,
  anchor,
  fallback,
  onClose,
}: {
  pin: PinRow;
  anchor: HTMLElement;
  fallback: () => HTMLElement | null;
  onClose: () => void;
}) {
  const t = useT();
  const lookup = usePinLookup();
  const rows = usePinItems(pin.id);
  const untitled = t((d) => d.albums.untitled);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<PinSearchScope>("all");
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const field = useRef<HTMLInputElement | null>(null);

  useEffect(() => field.current?.focus(), []);

  const index = useMemo(() => {
    if (indexMemo && indexMemo.lookup === lookup && indexMemo.untitled === untitled) return indexMemo.index;
    const built = buildPinIndex(lookup, untitled);
    indexMemo = { lookup, untitled, index: built };
    return built;
  }, [lookup, untitled]);
  const results = useMemo(() => searchPinIndex(index, query, scope), [index, query, scope]);

  const toggle = async (candidate: PinCandidate) => {
    const key = candidateKey(candidate);
    if (busy.has(key)) return;
    setBusy((prev) => new Set(prev).add(key));
    try {
      const { rowId } = toggleState(rows, key);
      if (rowId != null) await removePinnedItems(pin.label, candidate.title, [rowId]);
      else {
        const addKind = candidate.kind === "album" ? "album" : "track";
        await addPinItem(pin, { addKind, targetId: candidate.targetId });
      }
    } finally {
      setBusy((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const label: Record<PinScope, string> = {
    album: t((d) => d.home.pinned.scopeAlbums),
    single: t((d) => d.home.pinned.scopeSingles),
    track: t((d) => d.home.pinned.scopeTracks),
  };
  const meta = (c: PinCandidate): string => {
    const dot = " \u00b7 ";
    if (c.kind === "track") return [c.artist, c.album].filter(Boolean).join(dot);
    const kind = t((d) => (c.kind === "album" ? d.home.item.album : d.home.item.single));
    return [kind, c.artist, c.year != null ? String(c.year) : ""].filter(Boolean).join(dot);
  };
  const shown = KINDS.filter((kind) => results[kind].length > 0);
  const q = query.trim();

  return (
    <PinPopover
      anchor={anchor}
      fallback={fallback}
      ariaLabel={t((d) => d.home.pinned.search)}
      width={WIDTH}
      onClose={onClose}
    >
      {(close) => (
        <div className={styles.add}>
          <label className={styles.search}>
            <Search size={15} strokeWidth={2} aria-hidden="true" />
            <input
              ref={field}
              type="text"
              value={query}
              placeholder={t((d) => d.home.pinned.search)}
              aria-label={t((d) => d.home.pinned.search)}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className={styles.scope}>
            <SegmentedControl<PinSearchScope>
              small
              label={t((d) => d.home.pinned.search)}
              value={scope}
              onChange={setScope}
              segments={[
                { value: "all", label: t((d) => d.home.pinned.scopeAll) },
                { value: "album", label: label.album },
                { value: "single", label: label.single },
                { value: "track", label: label.track },
              ]}
            />
          </div>
          <div className={styles.body}>
            {shown.map((kind) => (
              <div key={kind} className={styles.group}>
                <span className={styles.glabel}>{label[kind]}</span>
                {results[kind].map((candidate) => {
                  const { done } = toggleState(rows, candidateKey(candidate));
                  const word = done
                    ? t((d) => d.home.pinned.removeLabel, { title: candidate.title })
                    : t((d) => d.home.pinned.addLabel, { title: candidate.title });
                  return (
                    <div key={candidateKey(candidate) + candidate.kind} className={styles.row}>
                      <ItemCover item={coverItem(candidate)} variant="row" disc={false} />
                      <span className={styles.text}>
                        <span className={styles.name}>{candidate.title}</span>
                        <span className={styles.meta}>{meta(candidate)}</span>
                      </span>
                      <button
                        type="button"
                        className={styles.toggle}
                        data-done={done ? "" : undefined}
                        aria-label={word}
                        onClick={() => void toggle(candidate)}
                      >
                        {done ? (
                          <>
                            <span className={styles.was}>
                              <Check size={12} strokeWidth={2.4} aria-hidden="true" />
                              {t((d) => d.home.pinned.addedItem)}
                            </span>
                            <span className={styles.rmv}>
                              <X size={12} strokeWidth={2.4} aria-hidden="true" />
                              {t((d) => d.home.pinned.removeItem)}
                            </span>
                          </>
                        ) : (
                          <>
                            <Plus size={12} strokeWidth={2.4} aria-hidden="true" />
                            {t((d) => d.home.pinned.addItem)}
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}
            {shown.length === 0 ? (
              <div className={styles.none}>
                <b>{t((d) => d.home.pinned.noMatchTitle, { q })}</b>
                <span>
                  {t((d) =>
                    scope === "album"
                      ? d.home.pinned.noMatchAlbums
                      : scope === "single"
                        ? d.home.pinned.noMatchSingles
                        : scope === "track"
                          ? d.home.pinned.noMatchTracks
                          : d.home.pinned.noMatchAll,
                  )}
                </span>
              </div>
            ) : null}
          </div>
          <div className={styles.foot}>
            <span>{t((d) => d.home.pinned.addFoot)}</span>
            <PrimaryButton onClick={close}>{t((d) => d.home.done)}</PrimaryButton>
          </div>
        </div>
      )}
    </PinPopover>
  );
}
