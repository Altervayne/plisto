/*
 * Drives the needle drop for the shelf's front record. The record is taken by its exposed rim and the
 * arm by its head, each with pointer capture, so the whole gesture belongs to the element that started
 * it; the shelf ignores clicks inside it, so a pull never plays the album. The state lives in a small
 * store that only the disc and the arm read, so a pointer move re-renders those two and nothing else.
 * Anything that puts the record back (a focus move, the wheel, a key) retracts the needle and silences it.
 */

// -- Framework Imports --
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";

// -- Library Imports --
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { StoreApi } from "zustand/vanilla";

// -- State Imports --
import {
  cutBrowseSnippet,
  fadeBrowseSnippet,
  liveBrowseSnippet,
  startBrowseSnippetAt,
  useBrowseSnippetStore,
} from "../../../../state/collection/browseSnippet";

import { usePlayerStore } from "../../../../state/player/store";

// -- Unit Imports --
import { NEEDLE_OUT, needleStep } from "./needleMachine";
import { needleEngineFree } from "../linger/silencePolicy";
import { needleTrack, pullAt, pullSpan, secsAt } from "./needleMath";

// -- Type Imports --
import type { NeedleEvent, NeedleState } from "./needleMachine";
import type { AlbumTrackRow } from "../../../../types";

export interface NeedlePointer {
  onPointerDown: (event: ReactPointerEvent<Element>) => void;
  onPointerMove: (event: ReactPointerEvent<Element>) => void;
  onPointerUp: (event: ReactPointerEvent<Element>) => void;
  onPointerCancel: (event: ReactPointerEvent<Element>) => void;
}

/** What the front record's disc and arm need. */
export interface Needle {
  store: StoreApi<NeedleState>;
  /** The disc, measured for the pull's span and the arm's radius. */
  discRef: RefObject<HTMLSpanElement | null>;
  disc: NeedlePointer;
  arm: NeedlePointer;
  /** The track time under a radius, on the track the grooves span. */
  timeAt: (radius: number) => number;
  /** Puts the record back for Play, leaving a playing drop to carry on. */
  settle: () => void;
}

export interface RecordPullOptions {
  albumId: number | null;
  single: boolean;
  /** The album's tracks in play order. */
  tracks: readonly AlbumTrackRow[];
  /** The linger has the front record out. */
  out: boolean;
  /** The gesture is offered: the record slides and the player is on. */
  enabled: boolean;
  playerEnabled: boolean;
  slide: boolean;
  /** Silences the linger's snippet and keeps it silent until the next stir. */
  stopLinger: () => void;
}

/**
 * The needle drop on the front record, or null while it is not offered. It is also withheld while a
 * playing track, a stream or a takeover would keep the drop silent, unless a drop is already under way.
 */
export function useRecordPull(options: RecordPullOptions): Needle | null {
  const store = useMemo(() => createStore<NeedleState>(() => NEEDLE_OUT), []);
  const discRef = useRef<HTMLSpanElement | null>(null);
  const live = useRef(options);
  live.current = options;
  // The track a drop plays, chosen when the record is first taken.
  const snippetTrack = useRef<number | null>(null);
  const grab = useRef<{ x: number; span: number } | null>(null);

  const send = useCallback(
    (event: NeedleEvent) => {
      const step = needleStep(store.getState(), event);
      if (step.state !== store.getState()) store.setState(step.state, true);
      step.effects.forEach((effect) => {
        const o = live.current;
        if (effect.kind === "hush") {
          const heard = liveBrowseSnippet();
          snippetTrack.current =
            heard && heard.albumId === o.albumId ? heard.trackId : null;
          o.stopLinger();
        } else if (effect.kind === "stop") {
          fadeBrowseSnippet();
        } else {
          const track = needleTrack(o.tracks, snippetTrack.current);
          const started =
            o.albumId != null &&
            track != null &&
            startBrowseSnippetAt(
              o.albumId,
              track.track_id,
              secsAt(effect.radius, track.duration_secs),
              {
                slide: o.slide,
                playerEnabled: o.playerEnabled,
              },
            );
          if (!started) send({ type: "ended" });
        }
      });
    },
    [store],
  );

  const { albumId, out, enabled } = options;
  useEffect(() => {
    if (!out || !enabled) send({ type: "retract" });
  }, [albumId, out, enabled, send]);

  // The needle's snippet went quiet on its own: the arm goes back to its rest.
  useEffect(
    () =>
      useBrowseSnippetStore.subscribe((now, before) => {
        if (before.active && !now.active) send({ type: "ended" });
      }),
    [send],
  );

  useEffect(
    () => () => {
      if (store.getState().phase === "playing") cutBrowseSnippet();
    },
    [store],
  );

  const disc = useMemo<NeedlePointer>(() => {
    const release = () => {
      if (!grab.current) return;
      grab.current = null;
      send({ type: "releaseRecord" });
    };
    return {
      onPointerDown: (event) => {
        const node = discRef.current;
        if (event.button !== 0 || !node) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        grab.current = {
          x: event.clientX,
          span: node.offsetWidth * pullSpan(live.current.single),
        };
        send({ type: "grabRecord" });
      },
      onPointerMove: (event) => {
        const g = grab.current;
        if (!g) return;
        send({
          type: "moveRecord",
          pull: pullAt(store.getState().from, event.clientX - g.x, g.span),
        });
      },
      onPointerUp: release,
      onPointerCancel: release,
    };
  }, [send, store]);

  const arm = useMemo<NeedlePointer>(() => {
    const radiusOf = (event: ReactPointerEvent<Element>): number | null => {
      const node = discRef.current;
      if (!node || node.offsetWidth === 0) return null;
      const box = node.getBoundingClientRect();
      const dx = event.clientX - (box.left + box.width / 2);
      const dy = event.clientY - (box.top + box.height / 2);
      return Math.hypot(dx, dy) / node.offsetWidth;
    };
    const move = (event: ReactPointerEvent<Element>) => {
      const radius = radiusOf(event);
      if (radius != null) send({ type: "moveArm", radius });
    };
    return {
      onPointerDown: (event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        send({ type: "grabArm" });
      },
      onPointerMove: (event) => {
        if (store.getState().phase === "dragging") move(event);
      },
      onPointerUp: (event) => {
        if (store.getState().phase !== "dragging") return;
        move(event);
        send({ type: "releaseArm" });
      },
      // A cancelled drag never drops the needle.
      onPointerCancel: () => {
        if (store.getState().phase !== "dragging") return;
        send({ type: "moveArm", radius: Infinity });
        send({ type: "releaseArm" });
      },
    };
  }, [send, store]);

  const timeAt = useCallback(
    (radius: number) =>
      secsAt(
        radius,
        needleTrack(live.current.tracks, snippetTrack.current)?.duration_secs ??
          null,
      ),
    [],
  );
  const settle = useCallback(() => send({ type: "settle" }), [send]);
  const needle = useMemo<Needle>(
    () => ({ store, discRef, disc, arm, timeAt, settle }),
    [store, disc, arm, timeAt, settle],
  );
  const engineFree = usePlayerStore((s) =>
    needleEngineFree({
      trackId: s.status.track_id,
      playing: s.status.playing,
      stream: s.status.stream != null,
      takeover: s.status.output_taken_over,
    }),
  );
  const phase = useStore(store, (s) => s.phase);
  return enabled && (engineFree || phase !== "out") ? needle : null;
}

// Read when no needle is offered, so the hook below is never called conditionally.
const IDLE = createStore<NeedleState>(() => NEEDLE_OUT);

/** A slice of the needle's state; the resting state while no needle is offered. */
export function useNeedleState<T>(
  needle: Needle | null | undefined,
  select: (state: NeedleState) => T,
): T {
  return useStore(needle?.store ?? IDLE, select);
}
