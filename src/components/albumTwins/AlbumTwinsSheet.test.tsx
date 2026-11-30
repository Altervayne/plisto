// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { SheetPanel } from "./AlbumTwinsSheet";

// -- Type Imports --
import type { AlbumTwinsReview, MergeBatch } from "./useAlbumTwinsReview";
import type { Landed } from "./reviewModel";
import type { TwinGroup } from "../../state/albumTwins/findAlbumTwins";
import type { AlbumMergeReceipt, AlbumRow } from "../../types";
import type { WriteGate } from "../organize/useWriteGate";

const h = vi.hoisted(() => ({ latest: [] as unknown[] }));

vi.mock("./useMergePreview", () => ({ useExportNote: () => [], useSeen: () => false, useNoteBatcher: () => null }));
vi.mock("../albums/useAlbumCover", () => ({ useAlbumCover: () => ({ src: null, loading: false, reload: () => {} }) }));
vi.mock("../common/Tooltip", () => ({
  Tooltip: (p: { label?: string; children: unknown }) => <span data-tip={p.label}>{p.children as never}</span>,
}));
// A static render never passes the spinner's delay, so the pending state shows its words as attributes.
vi.mock("../organize/ProjectionPending", () => ({
  ProjectionPending: (p: { state: string; title?: string; line?: string; onRetry?: () => void }) => (
    <div data-pending={p.state} data-title={p.title} data-line={p.line} data-retry={p.onRetry ? "yes" : "no"} />
  ),
}));
// The latest undo step holds the receipts listed in h.latest.
vi.mock("../../state/organize/store", () => ({
  useIsLatestAlbumMerge: (receipts: unknown[] | null) =>
    receipts != null && receipts.length > 0 && receipts.every((r) => h.latest.includes(r)),
}));

const album = (id: number, title: string): AlbumRow => ({
  id,
  title,
  album_artist: "A",
  year: null,
  genre: null,
  cover_id: null,
  kind: "album",
  track_count: 0,
  created_at: 0,
  updated_at: 0,
});

const group = (ids: number[], title: string, tier: "twin" | "possible"): TwinGroup => ({
  key: ids.join(","),
  tier,
  reason: tier === "twin" ? "same" : "yearsDiffer",
  albumIds: ids,
  title,
  artist: "A",
  years: [1977, 2004],
  sortKey: title.toLowerCase(),
});

const discovery = group([12, 214], "Discovery", "twin");
const salt = group([31, 402], "Salt Meridian", "twin");
const rumours = group([77, 301], "Rumours", "possible");
const albums = new Map(
  [album(12, "Discovery"), album(214, "Discovery"), album(31, "Salt Meridian"), album(402, "Salt Meridian"), album(77, "Rumours"), album(301, "Rumours")].map(
    (a) => [a.id, a],
  ),
);

const receipt = (keeper: number, moved: number): AlbumMergeReceipt =>
  ({ keeper_id: keeper, moved_members: Array.from({ length: moved }), moved_entries: [] }) as unknown as AlbumMergeReceipt;
const landed = (g: TwinGroup, r: AlbumMergeReceipt, batch: boolean): Landed => ({
  group: g,
  receipt: r,
  keeperTitle: g.title,
  playlists: 2,
  batch,
});

function review(over: Partial<AlbumTwinsReview>): AlbumTwinsReview {
  const groups = over.groups ?? [];
  return {
    status: "ready",
    manual: false,
    groups,
    items: groups.map((g) => ({ kind: "open", group: g })),
    dismissed: [],
    albums,
    members: new Map(),
    previews: new Map(),
    keepers: new Map(),
    ticks: new Map(),
    busy: null,
    banner: null,
    batch: null,
    setKeeper: () => {},
    toggleTick: () => {},
    mergeOne: async () => {},
    mergeAll: async () => {},
    dismiss: async () => {},
    restore: async () => {},
    undoOne: async () => {},
    undoAll: async () => {},
    retry: () => {},
    ...over,
  };
}

const OPEN: WriteGate = { blocked: false, tip: undefined };
const render = (r: AlbumTwinsReview, gate = OPEN) =>
  renderToStaticMarkup(<SheetPanel review={r} gate={gate} onClose={() => {}} />);

beforeEach(() => {
  h.latest = [];
});

describe("SheetPanel states", () => {
  it("shows the loading words, never the empty line, while the library loads", () => {
    const html = render(review({ status: "loading" }));
    expect(html).toContain('data-pending="loading"');
    expect(html).toContain('data-title="Loading your albums..."');
    expect(html).not.toContain("No same-named albums");
  });

  it("shows the failed state with Try again reading the dismissals, never the empty line", () => {
    const html = render(review({ status: "failed" }));
    expect(html).toContain('data-pending="stalled"');
    expect(html).toContain("Your albums didn&#x27;t load");
    expect(html).toContain('data-retry="yes"');
    expect(html).not.toContain("No same-named albums");
  });

  it('says "none" when nothing was ever open, and "none left" once something was dismissed', () => {
    expect(render(review({}))).toContain("No same-named albums - each album name is in your library once.");
    expect(render(review({ dismissed: [rumours] }))).toContain("No same-named albums left.");
  });

  it("titles a by-hand merge and counts the picked albums, with no Merge all", () => {
    const html = render(review({ manual: true, groups: [discovery] }));
    expect(html).toContain("Merge albums</h2>");
    expect(html).toContain("2 albums picked");
    expect(html).not.toContain("Merge all");
  });
});

describe("SheetPanel Merge all", () => {
  it("counts the ticked groups and follows the ticks", () => {
    const groups = [discovery, salt, rumours];
    expect(render(review({ groups }))).toContain("Merge all (2)");
    const ticks = new Map([
      [salt.key, false],
      [rumours.key, true],
    ]);
    expect(render(review({ groups, ticks }))).toContain("Merge all (2)");
    expect(render(review({ groups, ticks: new Map([[discovery.key, false], [salt.key, false]]) }))).toMatch(
      /<button[^>]*disabled[^>]*>.*Merge all \(0\)/,
    );
  });

  it("disables Merge all with a visible tooltip while a scan runs", () => {
    const tip = "A scan is running. Merging waits until it finishes.";
    const html = render(review({ groups: [discovery] }), { blocked: true, tip });
    expect(html).toMatch(new RegExp(`data-tip="${tip.replace(/\./g, "\\.")}"><span[^>]*tabindex="0"><button[^>]*disabled`));
  });

  it("keeps the refusal banner while the reloaded list shows", () => {
    const html = render(
      review({ groups: [salt], banner: "The album you kept is no longer in your library. The list was refreshed." }),
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("<b>Nothing changed.</b> The album you kept is no longer in your library.");
    expect(html).toContain("Merge into Salt Meridian");
  });
});

describe("SheetPanel results", () => {
  it("offers Undo on a merged card only while its merge is the latest step", () => {
    const r = receipt(12, 5);
    const items = [{ kind: "merged" as const, landed: landed(discovery, r, false) }];
    expect(render(review({ items }))).not.toContain("Undo</button>");
    h.latest = [r];
    const html = render(review({ items }));
    expect(html).toContain("Merged into Discovery: 5 tracks moved in, 2 playlists now play it. No music file was touched.");
    expect(html).toContain("Undo</button>");
  });

  it("puts one Undo all over a Merge all, covering both receipts, and no Undo on its cards", () => {
    const a = receipt(12, 5);
    const b = receipt(31, 3);
    const batch: MergeBatch = { keys: [discovery.key, salt.key], receipts: [a, b], tracks: 8, playlists: 5 };
    const items = [
      { kind: "merged" as const, landed: landed(discovery, a, true) },
      { kind: "merged" as const, landed: landed(salt, b, true) },
    ];
    h.latest = [a, b];
    const html = render(review({ items, batch }));
    expect(html).toContain("2 sets merged: 8 tracks moved, 5 playlists changed.");
    expect(html).toContain("Undo all</button>");
    expect(html).not.toContain(">Undo</button>");
    h.latest = [a];
    expect(render(review({ items, batch }))).not.toContain("Undo all</button>");
  });
});
