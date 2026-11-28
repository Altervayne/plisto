// -- Framework Imports --
import { useCallback, useEffect, useRef, useState } from "react";

// -- IPC Imports --
import { lyricsForTrack } from "../../lib/ipc";

// -- Utils Imports --
import { shiftableHash, shiftLyrics, undoShift } from "../../lib/lyricsShift";
import type { ShiftFailure } from "../../lib/lyricsShift";

/** Where the receipt's lyrics shift stands. */
export type ShiftState =
  | { phase: "hidden" }
  | { phase: "offer" }
  | { phase: "running" }
  | { phase: "shifted"; handle: string; reencoded: boolean; undoFailure: ShiftFailure | null }
  | { phase: "failed"; failure: ShiftFailure };

/**
 * The lyrics shift a trim receipt offers. Once mounted it reads the track's lyrics and offers the shift
 * only while the shown source is a synced lyrics file; `ms` is the trimmed head. The shift moves that
 * file back by `ms` and keeps the hash it was offered on, so a file edited in between is refused. A
 * shift returns to the offer once undone. `allow` turns the Lyrics files switch on first, for the
 * refusal that asks for it.
 */
export function useLyricsShift(trackId: number, ms: number) {
  const [state, setState] = useState<ShiftState>({ phase: "hidden" });
  const hash = useRef<string | null>(null);

  useEffect(() => {
    if (ms <= 0) return;
    let live = true;
    void lyricsForTrack(trackId)
      .then((view) => {
        const found = shiftableHash(view);
        if (!live || !found) return;
        hash.current = found;
        setState({ phase: "offer" });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [trackId, ms]);

  const shift = useCallback(
    async (enable?: (on: boolean) => void) => {
      const expected = hash.current;
      if (!expected) return;
      setState({ phase: "running" });
      const done = await shiftLyrics(trackId, ms, expected, enable);
      setState(
        done.ok
          ? { phase: "shifted", handle: done.handle, reencoded: done.reencoded, undoFailure: null }
          : { phase: "failed", failure: done.failure },
      );
    },
    [trackId, ms],
  );

  const undo = useCallback(async () => {
    if (state.phase !== "shifted") return;
    const { handle, reencoded } = state;
    setState({ phase: "running" });
    const failure = await undoShift(handle);
    setState(failure ? { phase: "shifted", handle, reencoded, undoFailure: failure } : { phase: "offer" });
  }, [state]);

  // After a `changed` refusal: reads the lyrics file again, so the offer rests on what is there now.
  const reread = useCallback(async () => {
    setState({ phase: "running" });
    const found = await lyricsForTrack(trackId).then(shiftableHash, () => null);
    hash.current = found;
    setState(found ? { phase: "offer" } : { phase: "hidden" });
  }, [trackId]);

  return { state, shift, undo, reread };
}
