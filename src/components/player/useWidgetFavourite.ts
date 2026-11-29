/*
 * The pop-out widget's view of the playing track's favourite. The widget runs in its own webview with no
 * app store, so it reads the track through `get_track_rating` and re-reads when the track changes, on
 * every `library:ratings` event, and when its window regains focus. The last covers a restore point,
 * which replaces ratings without emitting the event.
 */

// -- Framework Imports --
import { useCallback, useEffect, useRef, useState } from "react";

// -- Library Imports --
import { listen } from "@tauri-apps/api/event";

// -- IPC Imports --
import { getTrackRating, RATINGS_EVENT, setTrackFavourite } from "../../lib/ipc";

// -- Type Imports --
import type { TrackRating } from "../../types";

/** What `followTrackRating` reads and listens through; the hook passes the real ones. */
export interface RatingSources {
  read: (trackId: number) => Promise<TrackRating>;
  listen: (event: string, handler: () => void) => Promise<() => void>;
  focus: Pick<EventTarget, "addEventListener" | "removeEventListener">;
}

/** What a follower exposes: the stop function and the optimistic flip. */
export interface RatingFollower {
  stop: () => void;
  /** Flips the heart at once, then runs `write`; a failed write re-reads, or restores the last known read. */
  flip: (on: boolean, write: () => Promise<unknown>) => void;
}

/**
 * Reads the track now and again on each rating event and window focus, handing every fresh read to
 * `onRead`. A read that finishes after a newer one started, or after `stop`, is dropped; a flip counts
 * as newer, so a read already in flight cannot undo it.
 */
export function followTrackRating(
  trackId: number,
  sources: RatingSources,
  onRead: (rating: TrackRating) => void,
): RatingFollower {
  let alive = true;
  let latest = 0;
  let known: TrackRating | null = null;
  let unlisten: (() => void) | null = null;
  const reload = () => {
    const mine = ++latest;
    sources
      .read(trackId)
      .then((r) => {
        if (!alive || mine !== latest) return;
        known = r;
        onRead(r);
      })
      .catch(() => {
        // Keeps the last read; the next event or focus tries again.
      });
  };
  reload();
  sources
    .listen(RATINGS_EVENT, reload)
    .then((fn) => {
      if (alive) unlisten = fn;
      else fn();
    })
    .catch(() => {
      // No listener: this window's own writes still update the heart.
    });
  sources.focus.addEventListener("focus", reload);

  const flip = (on: boolean, write: () => Promise<unknown>) => {
    if (!known) return;
    const before = known;
    latest++;
    onRead({ ...before, favourite: on });
    write().then(
      () => {
        if (alive) known = { ...before, favourite: on };
      },
      () => {
        const mine = ++latest;
        sources
          .read(trackId)
          .then((r) => {
            if (!alive || mine !== latest) return;
            known = r;
            onRead(r);
          })
          .catch(() => {
            if (alive && mine === latest) onRead(before);
          });
      },
    );
  };

  return {
    stop: () => {
      alive = false;
      unlisten?.();
      sources.focus.removeEventListener("focus", reload);
    },
    flip,
  };
}

/** A track's stored read, or null until the first read lands, and the write that flips its heart. */
export interface WidgetFavourite {
  read: TrackRating | null;
  toggle: (on: boolean) => void;
}

/** Follows one library track's favourite; `trackId` null reads nothing (a stream or an opened file). */
export function useWidgetFavourite(trackId: number | null): WidgetFavourite {
  const [read, setRead] = useState<TrackRating | null>(null);
  const follower = useRef<RatingFollower | null>(null);

  useEffect(() => {
    setRead(null);
    follower.current = null;
    if (trackId == null) return;
    const f = followTrackRating(
      trackId,
      { read: getTrackRating, listen: (event, handler) => listen(event, handler), focus: window },
      setRead,
    );
    follower.current = f;
    return () => {
      follower.current = null;
      f.stop();
    };
  }, [trackId]);

  const toggle = useCallback(
    (on: boolean) => {
      if (trackId != null) follower.current?.flip(on, () => setTrackFavourite([trackId], on));
    },
    [trackId],
  );

  return { read, toggle };
}
