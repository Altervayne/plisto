// -- Framework Imports --
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

// -- State Imports --
import { applyGenreChange, previewGenreChange } from "../../../state/genres/store";
import { useRestorePointsStore } from "../../../state/restorePoints/store";

// -- Utils Imports --
import { changeOf, panelStands } from "./genrePanel";

// -- Type Imports --
import type { GenrePanel } from "./genrePanel";
import type { GenreChange, GenreChangeImpact, GenreChangeOutcome, GenreRow } from "../../../types";

/** How a change ended for the page: written, or dropped because the genres it named are gone. */
export type GenreChangeEnd = { change: GenreChange; outcome: GenreChangeOutcome } | "stale";

/** The open panel of a genre, its counted impact, and the writes behind it. */
export interface GenreChangeFlow {
  panel: GenrePanel | null;
  /** Null until the change is counted: a confirm waits for it. */
  impact: GenreChangeImpact | null;
  pending: boolean;
  failure: "noPoint" | "failed" | null;
  open: (panel: GenrePanel) => void;
  close: () => void;
  confirm: () => void;
}

/**
 * One genre's change, from the panel to the write. The panel belongs to the genre it was opened on, so
 * opening another genre leaves it behind. `next` is the genre to open after a removal; `onEnd` runs once
 * the library shown is up to date again.
 */
export function useGenreChange(
  genreId: number,
  genres: GenreRow[],
  next: number | null,
  onEnd: (end: GenreChangeEnd) => void,
): GenreChangeFlow {
  const [held, setHeld] = useState<{ genreId: number; panel: GenrePanel } | null>(null);
  const [counted, setCounted] = useState<{ change: GenreChange; impact: GenreChangeImpact } | null>(null);
  const [failed, setFailed] = useState<{ change: GenreChange; reason: "noPoint" | "failed" } | null>(null);
  const [pending, setPending] = useState(false);
  const ended = useRef(onEnd);
  ended.current = onEnd;

  const panel = held?.genreId === genreId && panelStands(held.panel, genres) ? held.panel : null;
  const change = useMemo(() => (panel ? changeOf(genreId, panel) : null), [genreId, panel]);
  const impact = counted !== null && counted.change === change ? counted.impact : null;

  const refuse = useCallback((refused: GenreChange, reason: "stale" | "noPoint" | "failed") => {
    if (reason !== "stale") return setFailed({ change: refused, reason });
    setHeld(null);
    ended.current("stale");
  }, []);

  useEffect(() => {
    if (!change) return;
    let live = true;
    void previewGenreChange(change).then((result) => {
      if (!live) return;
      if (result.ok) setCounted({ change, impact: result.value });
      else refuse(change, result.reason);
    });
    return () => {
      live = false;
    };
  }, [change, refuse]);

  const write = async (confirmed: GenreChange) => {
    setPending(true);
    setFailed(null);
    const result = await applyGenreChange(confirmed, next);
    setPending(false);
    if (!result.ok) return refuse(confirmed, result.reason);
    // Data backups stays mounted beside this page and reads its list only once.
    if (result.value.point_saved) void useRestorePointsStore.getState().load();
    setHeld((now) => (now === held ? null : now));
    ended.current({ change: confirmed, outcome: result.value });
  };

  return {
    panel,
    impact,
    pending,
    failure: failed !== null && failed.change === change ? failed.reason : null,
    open: (opened) => setHeld({ genreId, panel: opened }),
    close: () => setHeld(null),
    confirm: () => {
      if (change && impact && !pending) void write(change);
    },
  };
}
