// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  buildItems,
  errorBanner,
  isTicked,
  keeperOf,
  manualGroup,
  previewFor,
  refusalBanner,
  retireLanded,
  showMergeAll,
  summaryText,
  tickedRequests,
} from "./reviewModel";

// -- i18n Imports --
import { createT } from "../../i18n";

// -- Type Imports --
import type { Landed } from "./reviewModel";
import type { TwinGroup } from "../../state/albumTwins/findAlbumTwins";
import type { AlbumMergePreview, AlbumMergeReceipt, AlbumRow } from "../../types";

const t = createT("en");

const group = (ids: number[], tier: "twin" | "possible", sortKey: string): TwinGroup => ({
  key: ids.join(","),
  tier,
  reason: tier === "twin" ? "same" : "yearsDiffer",
  albumIds: ids,
  title: sortKey,
  artist: "A",
  years: [],
  sortKey,
});

const discovery = group([12, 214], "twin", "discovery");
const salt = group([31, 402], "twin", "salt");
const rumours = group([77, 301], "possible", "rumours");

const receipt = (keeper: number): AlbumMergeReceipt =>
  ({ keeper_id: keeper, moved_members: [], moved_entries: [] }) as unknown as AlbumMergeReceipt;
const landed = (g: TwinGroup): Landed => ({
  group: g,
  receipt: receipt(g.albumIds[0]),
  keeperTitle: g.title,
  playlists: 0,
  batch: false,
});

const album = (id: number, kind: "album" | "single" = "album"): AlbumRow => ({
  id,
  title: `T${id}`,
  album_artist: null,
  year: null,
  genre: null,
  cover_id: null,
  kind,
  track_count: 1,
  created_at: 0,
  updated_at: 0,
});

describe("ticks and Merge all", () => {
  it("ticks twins and leaves possible groups unticked by default", () => {
    expect(isTicked(discovery, new Map())).toBe(true);
    expect(isTicked(rumours, new Map())).toBe(false);
  });

  it("merges exactly the ticked groups, each with its keeper", () => {
    const ticks = new Map([
      [salt.key, false],
      [rumours.key, true],
    ]);
    const keepers = new Map([[discovery.key, 214]]);
    expect(tickedRequests([discovery, salt, rumours], ticks, keepers)).toEqual([
      { keeper_id: 214, twin_ids: [12] },
      { keeper_id: 77, twin_ids: [301] },
    ]);
  });

  it("offers Merge all while a twin is open or a group is ticked", () => {
    expect(showMergeAll([rumours], new Map())).toBe(false);
    expect(showMergeAll([rumours], new Map([[rumours.key, true]]))).toBe(true);
    expect(showMergeAll([discovery], new Map([[discovery.key, false]]))).toBe(true);
  });
});

describe("keeper", () => {
  it("defaults to the older album and falls back when the pick left the group", () => {
    expect(keeperOf(discovery, new Map())).toBe(12);
    expect(keeperOf(discovery, new Map([[discovery.key, 214]]))).toBe(214);
    expect(keeperOf(discovery, new Map([[discovery.key, 999]]))).toBe(12);
  });

  it("reads the other plan view on a keeper switch, matched by keeper id", () => {
    const preview: AlbumMergePreview = {
      keeper_id: 12,
      twin_ids: [214],
      by_keeper: [
        { plan: { keeper_id: 214, moved: 9 } as never, refusal: null },
        { plan: { keeper_id: 12, moved: 5 } as never, refusal: null },
      ],
    };
    expect(previewFor(preview, 12)?.plan?.moved).toBe(5);
    expect(previewFor(preview, 214)?.plan?.moved).toBe(9);
    expect(previewFor(undefined, 12)).toBeNull();
  });
});

describe("items", () => {
  it("keeps a merged group's receipt in its sorted place once the group is gone", () => {
    const items = buildItems([discovery, rumours], new Map([[salt.key, landed(salt)]]));
    expect(items.map((i) => i.kind)).toEqual(["open", "open", "merged"]);
    expect(items.map((i) => (i.kind === "open" ? i.group.key : i.landed.group.key))).toEqual([
      discovery.key,
      rumours.key,
      salt.key,
    ]);
  });

  it("retires a receipt once its group is open again, and keeps the map otherwise", () => {
    const held = new Map([[salt.key, landed(salt)]]);
    expect(retireLanded(held, [discovery])).toBe(held);
    expect(retireLanded(held, [salt]).size).toBe(0);
  });
});

describe("by hand", () => {
  it("builds one group from the picked plain albums, and none below two", () => {
    const albums = new Map([album(140), album(392), album(9, "single")].map((a) => [a.id, a]));
    expect(manualGroup([392, 140, 9], albums)?.albumIds).toEqual([140, 392]);
    expect(manualGroup([392, 9, 5], albums)).toBeNull();
  });
});

describe("words", () => {
  it("summarises open, possible and merged groups, and none at all as nothing", () => {
    expect(summaryText({ twins: 2, possible: 2, merged: 0 }, null, t)).toBe("2 same-named sets, 2 possible");
    expect(summaryText({ twins: 1, possible: 2, merged: 1 }, null, t)).toBe("1 same-named set, 2 possible");
    expect(summaryText({ twins: 0, possible: 1, merged: 2 }, null, t)).toBe("2 same-named sets merged, 1 possible");
    expect(summaryText({ twins: 0, possible: 0, merged: 0 }, null, t)).toBe("");
    expect(summaryText({ twins: 0, possible: 0, merged: 0 }, 2, t)).toBe("2 albums picked");
  });

  it("says why a merge was refused and that the list reloaded", () => {
    const text = refusalBanner(
      [{ keeper_id: 12, reason: "keeper_gone", album_id: 12, album_title: null }],
      "Untitled",
      t,
    );
    expect(text).toBe("The album you kept is no longer in your library. The list was refreshed.");
    const single = refusalBanner(
      [{ keeper_id: 140, reason: "twin_single", album_id: 392, album_title: "Les Heures creuses (Disc 2)" }],
      "Untitled",
      t,
    );
    expect(single).toContain("Les Heures creuses (Disc 2) is now a single, and singles can't be merged.");
    expect(refusalBanner([], "Untitled", t)).toBeNull();
  });

  it("words a scan refusal, and passes any other rejection through", () => {
    expect(errorBanner("a scan is already running", t)).toBe("A scan has started. Try again when it finishes.");
    expect(errorBanner("the library changed since the merge", t)).toBe("The library changed since the merge");
  });
});
