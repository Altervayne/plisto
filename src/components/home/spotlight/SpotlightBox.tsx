// -- Framework Imports --
import { useState } from "react";

// -- Icon Imports --
import { Maximize2, Pencil, Play, Shuffle } from "lucide-react";

// -- Component Imports --
import { GoneTag } from "../items/ItemCover";
import { IconButton } from "../../common/IconButton";
import { PinPopover } from "../pinned/PinPopover";
import { QuietButton } from "../../common/QuietButton";
import { SpotlightCover } from "./SpotlightCover";
import { SpotlightList } from "./SpotlightList";
import { SpotlightMenu } from "./SpotlightMenu";
import { Tooltip } from "../../common/Tooltip";

// -- Hook Imports --
import { useMeasure } from "./useMeasure";
import { useRevealInAllTracks } from "../items/useItemActions";
import { useSpotlightLibrary, useSpotlightView } from "./useSpotlight";

// -- Unit Imports --
import { MEDIUM_COVER, rowsThatFit, spotlightShape } from "./spotlightFit";
import { resolveSpotlight, spotlightConfig, standInConfig } from "./spotlightTarget";
import { openTarget, spotlightClick } from "./spotlightView";
import { formatDuration } from "../../../lib/format";
import { shuffleStartIndex } from "../../../state/ratings/favourites";

// -- State Imports --
import { usePlayerActions, usePlayerEnabled } from "../../../state/player/store";

// -- Type Imports --
import type { HomeBoxProps } from "../boxRegistry";
import type { PlayFrom } from "../../../types";
import type { SpotlightKind } from "./spotlightTarget";
import type { SpotlightView } from "./spotlightView";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import home from "../HomeBox.module.css";
import pinned from "../pinned/Pinned.module.css";
import list from "../pinned/PinList.module.css";
import styles from "./Spotlight.module.css";

/** The change popover's width. */
const CHANGE_WIDTH = 380;

/** Where a play from the box came from, for the play log. */
const HOME_FROM: PlayFrom = { kind: "home" };

/**
 * The track rows under a target, as many as `count` allows. A row plays the target from itself, or
 * reveals its track with the player off; a gone row is marked and takes no click or focus.
 */
function Tracks({ view, count, onRow }: { view: SpotlightView; count: number; onRow: (row: number) => void }) {
  return (
    <>
      {view.rows.slice(0, count).map((row, i) => {
        const cells = (
          <>
            <span className={styles.no}>{i + 1}</span>
            <span className={styles.title}>
              {row.gone ? <GoneTag /> : null}
              {row.title}
              {row.artist ? <span className={styles.artist}>{row.artist}</span> : null}
            </span>
            <span className={styles.length}>{formatDuration(row.secs)}</span>
          </>
        );
        return row.gone ? (
          <div key={i} className={styles.row} aria-disabled="true" data-gone="">
            {cells}
          </div>
        ) : (
          <button key={i} type="button" className={styles.row} onClick={() => onRow(i)}>
            {cells}
          </button>
        );
      })}
    </>
  );
}

/**
 * Spotlight: one playlist or album shown live, read from the library on every change, so a rename, a
 * reorder or a new track shows at once. Two rows tall it leads with a fixed cover over its tracks, three
 * wide the cover fills the box beside them, one row tall the cover fills the row. With the player off a
 * click opens the target instead of playing it. A target that holds nothing keeps its name; a deleted
 * one leaves a placeholder that offers another pick. The box never removes itself and draws nothing
 * until the playlists and albums have both loaded. The picker's stand-in id shows the most recently
 * changed playlist, else the newest album.
 */
export function SpotlightBox({ box, configure, remove, onNavigate }: HomeBoxProps) {
  const t = useT();
  const lib = useSpotlightLibrary();
  const plays = usePlayerEnabled();
  const player = usePlayerActions();
  const revealTrack = useRevealInAllTracks(onNavigate);
  const [bodyRef, body] = useMeasure<HTMLDivElement>();
  const [rowsRef, rowsArea] = useMeasure<HTMLDivElement>();
  const [changing, setChanging] = useState<HTMLElement | null>(null);

  const standIn = box.id === box.type;
  const untitled = t((d) => d.playlists.untitled);
  const config = standIn ? standInConfig(lib, untitled) : spotlightConfig(box.config);
  const target = resolveSpotlight(config, lib);
  const view = useSpotlightView(target);

  if (target.state === "pending") return null;

  const kindLabel = (kind: SpotlightKind) => t((d) => (kind === "album" ? d.home.item.album : d.home.item.playlist));
  const openLabel = (kind: SpotlightKind) =>
    t((d) => (kind === "album" ? d.home.spotlight.openAlbum : d.home.spotlight.openPlaylist));
  const shape = spotlightShape(box.size, body);
  const playable = view != null && view.ids.length > 0;

  const act = (row: number | null) => {
    if (!view) return;
    const click = spotlightClick(view, plays, row);
    if (click.kind === "open") onNavigate(click.target);
    else if (click.kind === "reveal") revealTrack(click.trackId);
    else if (click.kind === "play") player.play(view.ids, click.start, view.source, view.blocks, HOME_FROM);
  };
  const shuffle = () => {
    if (!view || !playable) return;
    player.setShuffle(true);
    player.play(view.ids, shuffleStartIndex(view.ids.length), view.source, view.blocks, HOME_FROM);
  };

  const kind = target.kind;
  const menu = (
    <SpotlightMenu
      plays={plays && playable}
      openLabel={openLabel(kind)}
      actions={{
        onPlay: () => act(null),
        onShuffle: shuffle,
        onOpen: view ? () => onNavigate(openTarget(view.kind, view.id)) : null,
        onChange: setChanging,
        onRemove: remove,
      }}
    />
  );
  const head = (playInHead: boolean) => (
    <div className={styles.head}>
      <span className={home.label}>{kindLabel(kind)}</span>
      <div className={pinned.acts}>
        {playInHead && plays ? (
          <button
            type="button"
            className={pinned.link}
            data-arrange-hidden=""
            disabled={!playable}
            onClick={() => act(null)}
          >
            <Play size={13} strokeWidth={2} aria-hidden="true" />
            {t((d) => d.home.spotlight.play)}
          </button>
        ) : null}
        {menu}
      </div>
    </div>
  );
  const popover = changing ? (
    <PinPopover
      anchor={changing}
      ariaLabel={t((d) => d.home.spotlight.change)}
      width={CHANGE_WIDTH}
      onClose={() => setChanging(null)}
    >
      {(close) => (
        <div className={list.add}>
          <SpotlightList
            current={config}
            onPick={(next) => {
              configure(next);
              close();
            }}
            bodyClassName={list.body}
          />
          <div className={list.foot}>
            <span>{t((d) => d.home.spotlight.changeFoot)}</span>
          </div>
        </div>
      )}
    </PinPopover>
  ) : null;
  // A placeholder takes the medium cover's edge, or the whole row at one row tall.
  const placeholderEdge = shape === "small" ? body.height : MEDIUM_COVER;

  if (target.state === "gone" || !view) {
    const name = target.state === "gone" && target.name ? target.name : kindLabel(kind);
    return (
      <div className={home.preview}>
        {head(false)}
        <div ref={bodyRef} className={styles.placeholderBody}>
          <span className={styles.placeholder} style={{ width: placeholderEdge, height: placeholderEdge }} />
          <div className={styles.caption}>
            <span className={styles.name}>{t((d) => d.home.spotlight.goneTitle, { name })}</span>
            <span className={styles.sub}>
              {t((d) => (kind === "album" ? d.home.spotlight.goneAlbum : d.home.spotlight.gonePlaylist))}
            </span>
            <div className={styles.buttons} data-arrange-hidden="">
              <button type="button" className={styles.veilButton} onClick={(event) => setChanging(event.currentTarget)}>
                <Pencil size={14} strokeWidth={2} aria-hidden="true" />
                {t((d) => d.home.spotlight.pickAnother)}
              </button>
              <QuietButton onClick={remove}>{t((d) => d.home.removeBox)}</QuietButton>
            </div>
          </div>
        </div>
        {popover}
      </div>
    );
  }

  if (target.state === "emptied") {
    return (
      <div className={home.preview}>
        {head(false)}
        <div ref={bodyRef} className={styles.placeholderBody}>
          <span className={styles.placeholder} style={{ width: placeholderEdge, height: placeholderEdge }} />
          <div className={styles.caption}>
            <span className={`${styles.name} ${styles.big}`}>{view.name}</span>
            <span className={styles.sub}>{view.sub}</span>
            <span className={styles.note}>{t((d) => d.home.spotlight.emptied)}</span>
            <div className={styles.buttons} data-arrange-hidden="">
              <button
                type="button"
                className={styles.veilButton}
                onClick={() => onNavigate(openTarget(view.kind, view.id))}
              >
                <Maximize2 size={14} strokeWidth={2} aria-hidden="true" />
                {openLabel(view.kind)}
              </button>
            </div>
          </div>
        </div>
        {popover}
      </div>
    );
  }

  const count = rowsThatFit(shape, rowsArea.height);
  const coverEdge = shape === "medium" ? MEDIUM_COVER : body.height;
  const coverLabel = plays ? t((d) => d.home.spotlight.play) : openLabel(view.kind);
  const cover =
    coverEdge > 0 ? (
      <button
        type="button"
        className={styles.cover}
        aria-label={`${coverLabel}: ${view.name}`}
        onClick={() => act(null)}
      >
        <SpotlightCover art={view.art} edge={coverEdge} disc={plays} />
      </button>
    ) : null;
  const nameEl = (big: boolean) => (
    <button
      type="button"
      className={`${styles.name} ${styles.nameButton} ${big ? styles.big : ""}`}
      onClick={() => act(null)}
    >
      {view.name}
    </button>
  );
  const buttons = plays ? (
    <div className={styles.buttons} data-arrange-hidden="">
      <button type="button" className={styles.veilButton} disabled={!playable} onClick={() => act(null)}>
        <Play size={14} strokeWidth={2} aria-hidden="true" />
        {t((d) => d.home.spotlight.play)}
      </button>
      <Tooltip label={t((d) => d.home.spotlight.shuffle)}>
        <IconButton disabled={!playable} aria-label={t((d) => d.home.spotlight.shuffle)} onClick={shuffle}>
          <Shuffle size={16} strokeWidth={2} aria-hidden="true" />
        </IconButton>
      </Tooltip>
    </div>
  ) : null;
  const tracks = (
    <div ref={rowsRef} className={styles.tracks}>
      <Tracks view={view} count={count} onRow={act} />
    </div>
  );

  return (
    <div className={home.preview} data-shape={shape}>
      {head(shape === "small")}
      <div ref={bodyRef} className={`${styles.body} ${styles[shape]}`}>
        {shape === "medium" ? (
          <>
            <div className={styles.top}>
              {cover}
              <div className={styles.caption}>
                {nameEl(true)}
                <span className={styles.sub}>{view.sub}</span>
                {buttons}
              </div>
            </div>
            <span className={styles.divider} />
            {tracks}
          </>
        ) : (
          <div className={styles.top}>
            {cover}
            <div className={styles.caption}>
              {nameEl(shape === "large")}
              <span className={styles.sub}>{view.sub}</span>
              {shape === "large" ? (
                <>
                  {buttons}
                  <span className={styles.divider} />
                </>
              ) : null}
              {tracks}
            </div>
          </div>
        )}
      </div>
      {popover}
    </div>
  );
}
