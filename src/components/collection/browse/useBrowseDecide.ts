/*
 * Play on the shelf: the front cover's click, Enter / Space and the Play disc. The album starts (an
 * audible snippet carries on in place), the front record lifts while the rest of Browse dims, and its
 * cover flies into the Player's, where the play button takes the focus. Escape mid-flight comes back to
 * Browse: a playback already started keeps playing, one still waiting on the tracks never starts, and
 * the shelf takes the keys again. With the player off the record opens on its wall instead.
 */

// -- Framework Imports --
import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

// -- State Imports --
import { usePlayerEnabled } from "../../../state/player/store";

// -- Unit Imports --
import { leaveForPlayer } from "../../home/spin/leaveForPlayer";
import { SPIN, phaseMs } from "../../home/spin/spinMotion";
import { browseAlbumPlayable, startBrowseAlbum } from "./browseStart";
import { sourceForContainer } from "../../albums/playbackSource";

// -- Type Imports --
import type { LeaveHandle } from "../../home/spin/leaveForPlayer";
import type { Linger } from "./linger/useLinger";
import type { AlbumRow } from "../../../types";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import cover from "./BrowseCover.module.css";

export interface BrowseDecideOptions {
  album: AlbumRow | null;
  reduced: boolean;
  stageRef: RefObject<HTMLDivElement | null>;
  linger: Linger;
  /** Opens the record on its wall: Enter / Space with the player off. */
  open: () => void;
  onOpenPlayer: () => void;
  onBackToBrowse: () => void;
  /** Told the album as Play starts it. */
  onStart?: (albumId: number) => void;
}

export interface BrowseDecide {
  /** Plays the front record; the second click of a double-click is ignored. */
  decide: (event?: { detail: number }) => void;
  /** The front record is lifted for the flight. */
  lifting: boolean;
  /** A hand-off is under way: the shelf holds still. */
  leaving: () => boolean;
}

// Set by an Escape that came back from the Player; the Browse that mounts next focuses its shelf.
let refocusShelf = false;

/** Play from the Browse shelf, with its hand-off to the Player. */
export function useBrowseDecide({
  album,
  reduced,
  stageRef,
  linger,
  open,
  onOpenPlayer,
  onBackToBrowse,
  onStart,
}: BrowseDecideOptions): BrowseDecide {
  const t = useT();
  const player = usePlayerEnabled();
  const [lifting, setLifting] = useState(false);
  const handle = useRef<LeaveHandle | null>(null);
  const endLift = useRef<(() => void) | null>(null);
  const alive = useRef(true);

  const leaving = useCallback(() => handle.current != null, []);

  useEffect(() => {
    alive.current = true;
    if (refocusShelf) {
      refocusShelf = false;
      stageRef.current?.focus({ preventScroll: true });
    }
    return () => {
      alive.current = false;
      handle.current = null;
      endLift.current?.();
    };
  }, [stageRef]);

  const decide = (event?: { detail: number }) => {
    if (event && event.detail > 1) return;
    if (handle.current) {
      handle.current.hurry();
      return;
    }
    if (!album) return;
    if (!player) {
      open();
      return;
    }
    if (!browseAlbumPlayable(album.id)) return;
    linger.decide();
    onStart?.(album.id);
    const start = startBrowseAlbum(
      album.id,
      sourceForContainer(album, t((d) => d.albums.untitled)),
      performance.now(),
    );
    const stage = stageRef.current;
    const settle = () => {
      handle.current = null;
      if (alive.current) setLifting(false);
    };
    handle.current = leaveForPlayer({
      reduced,
      stage,
      face: stage?.querySelector<HTMLElement>(`[aria-selected="true"] > .${cover.face}`) ?? null,
      lift: () =>
        new Promise<boolean>((resolve) => {
          setLifting(true);
          const done = () => {
            window.clearTimeout(timer);
            endLift.current = null;
            // A shelf that went away mid-lift (a click elsewhere) ends the hand-off where it is.
            resolve(alive.current && stage != null && stage.isConnected);
          };
          const timer = window.setTimeout(done, phaseMs(SPIN.liftMs));
          endLift.current = done;
        }),
      skipLift: () => endLift.current?.(),
      navigate: onOpenPlayer,
      escape: "cancel",
      onCancel: (left) => {
        start.cancel();
        settle();
        if (left) {
          refocusShelf = true;
          onBackToBrowse();
        } else {
          stage?.focus({ preventScroll: true });
        }
      },
      onEnd: settle,
      focusOnLand: "[data-player-play]",
    });
  };

  return { decide, lifting, leaving };
}
