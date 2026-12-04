import { describe, expect, it } from "vitest";
import { pickSnippet } from "./snippetPick";
import type { SnippetTrack } from "./snippetPick";

function track(id: number, over: Partial<SnippetTrack> = {}): SnippetTrack {
  return { track_id: id, source_path: `/m/${id}.mp3`, duration_secs: 200, missing_at: null, ...over };
}

const seq = (...v: number[]) => {
  let i = 0;
  return () => v[Math.min(i++, v.length - 1)];
};

describe("pickSnippet", () => {
  it("hooks in at 35% and lasts 12 to 15 seconds", () => {
    const low = pickSnippet([track(1)], null, seq(0, 0));
    expect(low).toMatchObject({ trackId: 1, index: 0, startSecs: 70, lengthSecs: 12 });
    const high = pickSnippet([track(1)], null, seq(0, 0.999999));
    expect(high!.lengthSecs).toBeCloseTo(15, 3);
  });

  it("clamps the length to what is left and starts at 0 for an unknown duration", () => {
    expect(pickSnippet([track(1, { duration_secs: 20 })], null, seq(0, 0.9))!.lengthSecs).toBe(13);
    const unknown = pickSnippet([track(1, { duration_secs: null })], null, seq(0, 0))!;
    expect(unknown.startSecs).toBe(0);
    expect(unknown.lengthSecs).toBe(12);
  });

  it("never repeats the last pick when another track can play", () => {
    const two = [track(1), track(2)];
    for (const r of [0, 0.3, 0.6, 0.99]) {
      expect(pickSnippet(two, 1, seq(r, 0))!.trackId).toBe(2);
      expect(pickSnippet(two, 2, seq(r, 0))!.trackId).toBe(1);
    }
  });

  it("a single plays its only track again", () => {
    expect(pickSnippet([track(7)], 7, seq(0.5, 0))!.trackId).toBe(7);
  });

  it("skips missing and pathless tracks and keeps the play-order index", () => {
    const tracks = [track(1, { missing_at: 1700000000 }), track(2, { source_path: "" }), track(3)];
    expect(pickSnippet(tracks, null, seq(0, 0))).toMatchObject({ trackId: 3, index: 2 });
  });

  it("a lone playable track plays even when it was the last pick", () => {
    const tracks = [track(1, { missing_at: 1700000000 }), track(2)];
    expect(pickSnippet(tracks, 2, seq(0, 0))!.trackId).toBe(2);
  });

  it("returns null when nothing can play", () => {
    expect(pickSnippet([], null, seq(0))).toBeNull();
    expect(pickSnippet([track(1, { missing_at: 1700000000 })], null, seq(0))).toBeNull();
  });

  it("a short or zero duration never overshoots the track", () => {
    const short = pickSnippet([track(1, { duration_secs: 8 })], null, seq(0, 0.9))!;
    expect(short.startSecs).toBe(2);
    expect(short.lengthSecs).toBe(6);
    const zero = pickSnippet([track(1, { duration_secs: 0 })], null, seq(0, 0))!;
    expect(zero).toMatchObject({ startSecs: 0, lengthSecs: 12 });
  });

  it("the random source picks among three or more tracks", () => {
    const three = [track(1), track(2), track(3)];
    expect(pickSnippet(three, null, seq(0, 0))!.trackId).toBe(1);
    expect(pickSnippet(three, null, seq(0.5, 0))!.trackId).toBe(2);
    expect(pickSnippet(three, null, seq(0.99, 0))!.trackId).toBe(3);
  });

  it("duplicate ids that empty the pool fall back to a playable track", () => {
    const dup = [track(1), track(1)];
    expect(pickSnippet(dup, 1, seq(0, 0))).not.toBeNull();
  });
});
