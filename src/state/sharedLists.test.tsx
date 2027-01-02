/*
 * The derived lists every card reads: one array for all callers, rebuilt only when its source changes.
 */

// -- Test Imports --
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { useOfflineRoots } from "./store";
import { albumMembers } from "./organize/store";

// -- Type Imports --
import type { AlbumTrackRow } from "../types";

const member = (album_id: number, track_id: number, track_no: number) =>
  ({ album_id, track_id, track_no }) as unknown as AlbumTrackRow;

describe("useOfflineRoots", () => {
  it("gives every component the same array", () => {
    const seen: number[][] = [];
    const Probe = () => {
      seen.push(useOfflineRoots());
      return null;
    };
    renderToStaticMarkup(
      <>
        <Probe />
        <Probe />
      </>,
    );
    expect(seen).toHaveLength(2);
    expect(seen[1]).toBe(seen[0]);
  });
});

describe("albumMembers", () => {
  const membership = [member(1, 12, 2), member(2, 20, 1), member(1, 11, 1)];
  const ids = (rows: AlbumTrackRow[]) => rows.map((r) => r.track_id);

  it("lists one album's members in album order and leaves the membership as it was", () => {
    expect(ids(albumMembers(membership, 1))).toEqual([11, 12]);
    expect(ids(albumMembers(membership, 2))).toEqual([20]);
    expect(ids(membership)).toEqual([12, 20, 11]);
  });

  it("returns the same array until the membership changes", () => {
    const before = albumMembers(membership, 1);
    expect(albumMembers(membership, 1)).toBe(before);
    expect(ids(albumMembers([...membership, member(1, 13, 3)], 1))).toEqual([11, 12, 13]);
  });

  it("returns one empty list for albums with no members", () => {
    expect(albumMembers(membership, 8)).toEqual([]);
    expect(albumMembers(membership, 9)).toBe(albumMembers(membership, 8));
  });
});
