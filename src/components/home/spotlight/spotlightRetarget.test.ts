// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { mergedAlbums, retargetSpotlights, revertSpotlights } from "./spotlightRetarget";

// -- Type Imports --
import type { MergedAlbum } from "./spotlightRetarget";
import type { AlbumMergeReceipt } from "../../../types";

// Twin 2 (stamp 20) and twin 3 (stamp 30) merged into keeper 1 (stamp 10).
const MERGED: MergedAlbum[] = [
  { twinId: 2, twinStamp: 20, keeperId: 1, keeperStamp: 10 },
  { twinId: 3, twinStamp: 30, keeperId: 1, keeperStamp: 10 },
];

const spot = (id: string, kind: string, target: number, stamp: number) => ({
  id: `spotlight:${id}`,
  type: "spotlight",
  size: "2x2",
  config: { kind, id: target, stamp, name: "Salt Meridian" },
});

const LAYOUT = [
  { id: "spin", type: "spin", size: "2x2" },
  spot("a", "album", 2, 20),
  spot("b", "album", 3, 30),
  spot("c", "album", 2, 99),
  spot("d", "playlist", 2, 20),
  spot("e", "album", 4, 40),
];

const configOf = (json: string, id: string) =>
  (JSON.parse(json) as { id: string; config?: unknown }[]).find((entry) => entry.id === `spotlight:${id}`)?.config;

describe("retargetSpotlights", () => {
  it("points every Spotlight on a merged twin at the keeper, keeping its name", () => {
    const result = retargetSpotlights(JSON.stringify(LAYOUT), MERGED)!;
    expect(configOf(result.json, "a")).toEqual({ kind: "album", id: 1, stamp: 10, name: "Salt Meridian" });
    expect(configOf(result.json, "b")).toEqual({ kind: "album", id: 1, stamp: 10, name: "Salt Meridian" });
    expect(result.changes.map((c) => c.boxId)).toEqual(["spotlight:a", "spotlight:b"]);
  });

  it("leaves a stale stamp, a playlist with the same id, other albums and other boxes exactly as stored", () => {
    const parsed = JSON.parse(retargetSpotlights(JSON.stringify(LAYOUT), MERGED)!.json) as unknown[];
    expect(parsed[0]).toEqual(LAYOUT[0]);
    expect(parsed.slice(3)).toEqual(LAYOUT.slice(3));
  });

  it("changes nothing when no Spotlight follows a twin, or the layout is unset or unreadable", () => {
    expect(retargetSpotlights(JSON.stringify([LAYOUT[0], LAYOUT[5]]), MERGED)).toBeNull();
    expect(retargetSpotlights(undefined, MERGED)).toBeNull();
    expect(retargetSpotlights("not json", MERGED)).toBeNull();
  });
});

describe("revertSpotlights", () => {
  it("puts each rewritten Spotlight back on its twin", () => {
    const merged = retargetSpotlights(JSON.stringify(LAYOUT), MERGED)!;
    const reverted = revertSpotlights(merged.json, merged.changes)!;
    expect(JSON.parse(reverted)).toEqual(LAYOUT);
  });

  it("writes back only where the box still points at the keeper", () => {
    const merged = retargetSpotlights(JSON.stringify(LAYOUT), MERGED)!;
    // Since the merge, box a was pointed at another album and box b was removed.
    const edited = (JSON.parse(merged.json) as { id: string; config?: unknown }[])
      .filter((entry) => entry.id !== "spotlight:b")
      .map((entry) => (entry.id === "spotlight:a" ? { ...entry, config: { kind: "album", id: 4, stamp: 40 } } : entry));
    expect(revertSpotlights(JSON.stringify(edited), merged.changes)).toBeNull();
  });

  it("puts back the boxes still on the keeper and leaves a changed one alone", () => {
    const merged = retargetSpotlights(JSON.stringify(LAYOUT), MERGED)!;
    const edited = (JSON.parse(merged.json) as { id: string; config?: unknown }[]).map((entry) =>
      entry.id === "spotlight:a" ? { ...entry, config: { kind: "playlist", id: 1, stamp: 10 } } : entry,
    );
    const reverted = revertSpotlights(JSON.stringify(edited), merged.changes)!;
    expect(configOf(reverted, "a")).toEqual({ kind: "playlist", id: 1, stamp: 10 });
    expect(configOf(reverted, "b")).toEqual({ kind: "album", id: 3, stamp: 30, name: "Salt Meridian" });
  });
});

describe("mergedAlbums", () => {
  const receipt = (keeper: number, twins: [number, number][]) =>
    ({
      keeper_id: keeper,
      removed_albums: twins.map(([id, created_at]) => ({ id, created_at })),
    }) as unknown as AlbumMergeReceipt;

  it("pairs every removed twin with its keeper and the keeper's stamp", () => {
    const stamps = new Map([[1, 10]]);
    expect(
      mergedAlbums(
        [
          receipt(1, [
            [2, 20],
            [3, 30],
          ]),
        ],
        (id) => stamps.get(id),
      ),
    ).toEqual(MERGED);
  });

  it("pairs nothing for a keeper whose stamp is unknown", () => {
    expect(mergedAlbums([receipt(8, [[9, 90]])], () => undefined)).toEqual([]);
  });
});
