/*
 * The back of the focused sleeve: whether it is open, and the two reads behind it. Both reads start when
 * the sleeve opens and are made again on every open, so the history counts the latest plays. The
 * credits open every member file, so they can take a while on a network root; each read is pending
 * until it answers, and a failed read is told apart from an empty one. Hearts and stars come from the
 * loaded track rows, through one packed string so the hook re-renders only when one of them changes.
 */

// -- Framework Imports --
import { useCallback, useEffect, useMemo, useState } from "react";

// -- State Imports --
import { useAppStore } from "../../../../state/store";
import { selectPackedRating, unpackRating } from "../../../../state/ratings/useTrackRating";

// -- IPC Imports --
import { getAlbumCredits, getAlbumHistory } from "../../../../lib/ipc";

// -- Type Imports --
import type { MemberRating } from "./sleeveHistory";
import type { AlbumCredits, AlbumHistory } from "../../../../types";

/** One read behind the sleeve. */
export type SleeveRead<T> = { state: "pending" } | { state: "ready"; value: T } | { state: "failed" };

export interface SleeveBack {
  open: boolean;
  /** Opens the sleeve, or closes it when open. */
  turn: () => void;
  close: () => void;
  history: SleeveRead<AlbumHistory>;
  credits: SleeveRead<AlbumCredits>;
  /** Each member's heart and stars, in the order of the track ids given. */
  ratings: MemberRating[];
}

const PENDING = { state: "pending" } as const;

/** The reads of one open, tagged with the album they belong to. */
interface Reads {
  albumId: number;
  history: SleeveRead<AlbumHistory>;
  credits: SleeveRead<AlbumCredits>;
}

/** The focused sleeve's back. A null album closes it; a new album never opens with the old one's reads. */
export function useSleeveBack(albumId: number | null, trackIds: readonly number[]): SleeveBack {
  const [openFor, setOpenFor] = useState<number | null>(null);
  const [reads, setReads] = useState<Reads | null>(null);
  const open = albumId != null && openFor === albumId;

  useEffect(() => {
    if (!open || albumId == null) return;
    let live = true;
    setReads({ albumId, history: PENDING, credits: PENDING });
    const settle = <K extends "history" | "credits">(key: K, read: Reads[K]) => {
      if (live) setReads((prev) => (prev && prev.albumId === albumId ? { ...prev, [key]: read } : prev));
    };
    getAlbumHistory(albumId).then(
      (value) => settle("history", { state: "ready", value }),
      () => settle("history", { state: "failed" }),
    );
    getAlbumCredits(albumId).then(
      (value) => settle("credits", { state: "ready", value }),
      () => settle("credits", { state: "failed" }),
    );
    return () => {
      live = false;
    };
  }, [open, albumId]);

  const packed = useAppStore((s) =>
    open ? trackIds.map((id) => selectPackedRating(id)(s)).join(",") : "",
  );
  const ratings = useMemo(
    () =>
      packed === ""
        ? []
        : packed.split(",").map((p) => {
            const { favourite, stars } = unpackRating(Number(p));
            return { favourite, stars };
          }),
    [packed],
  );

  const turn = useCallback(() => {
    if (albumId == null) return;
    setOpenFor((prev) => (prev === albumId ? null : albumId));
  }, [albumId]);
  const close = useCallback(() => setOpenFor(null), []);

  const current = reads && reads.albumId === albumId ? reads : null;
  return {
    open,
    turn,
    close,
    history: current?.history ?? PENDING,
    credits: current?.credits ?? PENDING,
    ratings,
  };
}
