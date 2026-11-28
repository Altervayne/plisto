// -- Test Imports --
import { describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { selectUpNextCount } from "./QueueColumnHeader";

// -- State Imports --
import { streamSelectors, usePlayerStore } from "../../state/player/store";
import type { PlayerStore } from "../../state/player/store";
import { lyricsSelectors } from "../../state/player/useLyrics";
import { subscribeStatus } from "../../state/player/useLyricsLine";

vi.mock("../../lib/ipc", () => ({}));

// Every store read the queue column makes: its rows' own slices, the header's, and the lyrics hook's.
const columnReads: Array<(s: PlayerStore) => unknown> = [
  (s) => s.queue,
  (s) => s.queueBlocks,
  (s) => s.queueMeta,
  (s) => s.status.queue_index,
  (s) => s.actions,
  selectUpNextCount,
  streamSelectors.isStream,
  streamSelectors.hasParked,
  lyricsSelectors.startSeq,
  lyricsSelectors.nextTrackId,
];

/** Counts the renders a component reading `columnReads` would make: one per change of any result. */
function countRenders(run: () => void): number {
  const read = () => columnReads.map((select) => select(usePlayerStore.getState()));
  let last = read();
  let renders = 0;
  const unsubscribe = usePlayerStore.subscribe(() => {
    const next = read();
    if (next.some((v, i) => !Object.is(v, last[i]))) renders++;
    last = next;
  });
  run();
  unsubscribe();
  return renders;
}

const tick = (secs: number) =>
  usePlayerStore.getState().setStatus({ ...usePlayerStore.getState().status, position_secs: secs });

describe("the lyrics clock against the queue column", () => {
  it("reaches the clock on every status while the queue column renders nothing", () => {
    usePlayerStore.getState().setQueue([11, 12, 13]);
    usePlayerStore.getState().setStatus({
      ...usePlayerStore.getState().status,
      playing: true,
      track_id: 11,
      queue_index: 0,
      queue_len: 3,
      start_seq: 1,
    });

    let heard = 0;
    const unsubscribe = subscribeStatus(() => heard++);
    const renders = countRenders(() => {
      for (let i = 1; i <= 25; i++) tick(i * 0.2);
    });
    unsubscribe();

    expect(heard).toBe(25);
    expect(renders).toBe(0);
  });

  it("renders the column once on a gapless start of the next track", () => {
    const renders = countRenders(() => {
      usePlayerStore.getState().setStatus({
        ...usePlayerStore.getState().status,
        track_id: 12,
        queue_index: 1,
        position_secs: 0,
        start_seq: 2,
      });
      for (let i = 1; i <= 10; i++) tick(i * 0.2);
    });
    expect(renders).toBe(1);
  });
});
