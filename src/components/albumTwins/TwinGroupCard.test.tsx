// -- Test Imports --
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { TwinGroupCard } from "./TwinGroupCard";
import { NoteBatcher } from "./noteBatcher";

// -- Type Imports --
import type { TwinGroup } from "../../state/albumTwins/findAlbumTwins";
import type { AlbumMergeKeeperPreview, AlbumMergePlanView, AlbumRow, AlbumTrackRow } from "../../types";

vi.mock("./useMergePreview", () => ({ useExportNote: () => [], useSeen: () => false }));
vi.mock("../albums/useAlbumCover", () => ({ useAlbumCover: () => ({ src: null, loading: false, reload: () => {} }) }));
// Shows the tooltip label in the markup, which the real bubble only mounts on hover.
vi.mock("../common/Tooltip", () => ({
  Tooltip: (p: { label?: string; children: unknown }) => <span data-tip={p.label}>{p.children as never}</span>,
}));

const album = (id: number, over: Partial<AlbumRow>): AlbumRow => ({
  id,
  title: "Discovery",
  album_artist: "Daft Punk",
  year: 2001,
  genre: "Electronic",
  cover_id: null,
  kind: "album",
  track_count: 0,
  created_at: 1_700_000_000,
  updated_at: 0,
  ...over,
});

const member = (albumId: number, trackId: number, no: number): AlbumTrackRow => ({
  album_id: albumId,
  track_id: trackId,
  source_path: "",
  filename: `t${trackId}.flac`,
  duration_secs: 200,
  track_no: no,
  disc_no: null,
  raw_title: `Track ${trackId}`,
  raw_artist: null,
  title_override: null,
  artist_override: null,
  has_embedded_cover: null,
  missing_at: null,
  keep_own_cover: false,
  genre_ids: [],
});

const albums = new Map([
  [12, album(12, {})],
  [214, album(214, { genre: "House" })],
]);
const members = new Map([
  [12, [1, 2, 3, 4].map((n) => member(12, n, n))],
  [214, [10].map((n) => member(214, n, n))],
]);
const group: TwinGroup = {
  key: "12,214",
  tier: "twin",
  reason: "same",
  albumIds: [12, 214],
  title: "Discovery",
  artist: "Daft Punk",
  years: [2001],
  sortKey: "discovery",
};

const view = (keeper: number, moved: number): AlbumMergePlanView => ({
  keeper_id: keeper,
  moved,
  total_tracks: 5,
  kept_numbers: [],
  renumbered: [],
  shared_titles: 0,
  fields: [],
  cover: { kind: "members", from_album_id: null },
  entries: [],
  keeper_playlists: [],
});
const previews: AlbumMergeKeeperPreview[] = [{ plan: view(12, 1) }, { plan: view(214, 4) }];

const OPEN = { blocked: false, tip: undefined };

function render(over: Partial<Parameters<typeof TwinGroupCard>[0]> = {}) {
  return renderToStaticMarkup(
    <TwinGroupCard
      group={group}
      albums={albums}
      members={members}
      manual={false}
      keeperId={12}
      preview={previews[0]}
      playlistName={() => "List"}
      notes={new NoteBatcher(async () => [])}
      ticked
      gate={OPEN}
      busy={false}
      onKeep={() => {}}
      onTick={() => {}}
      onMerge={() => {}}
      onDismiss={() => {}}
      {...over}
    />,
  );
}

describe("TwinGroupCard", () => {
  it("shows the tick, the reason, the older-album tag and the plan of the keeper", () => {
    const html = render();
    expect(html).toContain('role="checkbox" aria-checked="true"');
    expect(html).toContain("Same name and album artist");
    expect(html).toContain("Older album");
    expect(html).toContain("Merged in, then removed");
    expect(html).toContain("<b>1 track</b> moves into Discovery.");
    expect(html).toContain("and 1 more");
    expect(html).toContain("Not the same album");
  });

  it("reads the other plan view on a keeper switch", () => {
    const html = render({ keeperId: 214, preview: previews[1] });
    expect(html).toContain("<b>4 tracks</b> move into Discovery.");
    expect(html).not.toContain("<b>1 track</b>");
  });

  it("drops the tick, the reason and the dismiss when picked by hand, and shows each artist", () => {
    const mixed = new Map([...albums, [214, album(214, { album_artist: "Other Artist" })]]);
    const html = render({ manual: true, albums: mixed });
    expect(html).not.toContain('role="checkbox"');
    expect(html).not.toContain("Not the same album");
    expect(html).not.toContain("Same name and album artist");
    expect(html).toContain("Other Artist");
  });

  it("warns on a dropped album artist", () => {
    const p: AlbumMergeKeeperPreview = {
      plan: { ...view(12, 1), fields: [{ field: "album_artist", kept: "Daft Punk", filled: null, dropped: ["Other"] }] },
    };
    expect(render({ manual: true, preview: p })).toMatch(/class="[^"]*warn[^"]*"[^>]*>.*Album artist: <b>Daft Punk<\/b> kept, Other dropped\./);
  });

  it("disables Merge with the scan tooltip while the gate holds, and keeps the pick and dismiss live", () => {
    const html = render({ gate: { blocked: true, tip: "A scan is running. Merging waits until it finishes." } });
    expect(html).toMatch(/data-tip="A scan is running\. Merging waits until it finishes\."><span[^>]*tabindex="0"><button[^>]*disabled/);
    expect(html).not.toMatch(/<button[^>]*role="radio"[^>]*disabled/);
    expect(html).not.toMatch(/<button[^>]*disabled[^>]*>Not the same album/);
  });

  it("keeps the keeper pick live while a merge runs, with only Merge waiting", () => {
    const html = render({ busy: true });
    expect(html).not.toMatch(/<button[^>]*role="radio"[^>]*disabled/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>.*Merge into Discovery<\/button>/);
  });

  it("disables Merge with the load tooltip while albums and playlists load", () => {
    const html = render({ gate: { blocked: true, tip: "Available once albums and playlists have loaded" } });
    expect(html).toContain('data-tip="Available once albums and playlists have loaded"');
  });

  it("enables Merge with no tooltip once the gate opens", () => {
    const html = render();
    expect(html).not.toContain("data-tip");
    expect(html).toMatch(/<button type="button" class="[^"]*">.*Merge into Discovery<\/button>/);
  });
});
