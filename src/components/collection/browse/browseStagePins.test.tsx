// -- Test Imports --
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { BrowseRail } from "./BrowseRail";
import { BrowseCover } from "./BrowseCover";
import { browseOrder } from "./browseOrder";

// -- Type Imports --
import type { AlbumRow } from "../../../types";

vi.mock("../../albums/useAlbumCover", () => ({
  useAlbumCover: () => ({ src: "cover.jpg", loading: false }),
}));
vi.mock("../../covers/useAlbumPalette", () => ({ useAlbumPalette: () => null }));
vi.mock("./BrowseListening", () => ({ BrowseListening: () => null }));

const NOW = Date.UTC(2027, 11, 10) / 1000;

function album(id: number, title: string): AlbumRow {
  return {
    id,
    title,
    album_artist: "A",
    year: 2000,
    genre: null,
    cover_id: 1,
    kind: "album",
    track_count: 1,
    created_at: NOW,
    updated_at: NOW,
  };
}

const ALBUMS = [album(1, "Alpha"), album(2, "Bravo"), album(3, "Zulu")];
const KINDS = { albums: true, singles: true };

const cover = (extra: { dust?: number; wiped?: boolean }) =>
  renderToStaticMarkup(
    <BrowseCover
      album={ALBUMS[0]}
      index={0}
      total={3}
      title="Alpha"
      label="Alpha, A"
      transform="none"
      veil={0}
      zIndex={1}
      focused={false}
      near={false}
      record={false}
      out={false}
      lifted={false}
      {...extra}
    />,
  );

describe("Browse after the stage extraction", () => {
  it("draws the letter rail as before: 27 places, no names on the letters", () => {
    const order = browseOrder({ albums: ALBUMS, membership: [], genres: [], by: "none", kinds: KINDS, now: NOW });
    const html = renderToStaticMarkup(<BrowseRail order={order} focus={0} nowYear={2027} onJump={() => {}} />);
    expect(html.match(/<button/g)).toHaveLength(3);
    expect(html.match(/<span/g)).toHaveLength(24);
    expect(html.match(/aria-label=/g)).toHaveLength(1);
    expect(html).toContain('aria-current="true">A</button>');
  });

  it("draws a clean sleeve exactly as one with no dust given", () => {
    const plain = cover({});
    expect(cover({ dust: 0, wiped: false })).toBe(plain);
    expect(plain).not.toContain("data-dust");
    expect(plain).not.toContain("--dust");
  });

  it("lays dust over a dusty sleeve, and marks the wipe", () => {
    expect(cover({ dust: 0.5 })).toContain('data-dust="on"');
    expect(cover({ dust: 0.5, wiped: true })).toContain('data-dust="wiped"');
  });
});

describe("the month rail", () => {
  it("shows all twelve months as initials, a month with no record dimmed", () => {
    const peaks = new Map([
      [1, { month: 2, plays: 3 }],
      [2, { month: 5, plays: 1 }],
    ]);
    const order = browseOrder({
      albums: ALBUMS,
      membership: [],
      genres: [],
      by: "month",
      kinds: KINDS,
      now: NOW,
      filter: new Set([1, 2]),
      peaks,
    });
    const html = renderToStaticMarkup(<BrowseRail order={order} focus={1} nowYear={2027} onJump={() => {}} />);
    expect(html.match(/<button/g)).toHaveLength(2);
    expect(html.match(/<span/g)).toHaveLength(10);
    expect(html).toContain('aria-label="Feb">F</button>');
    expect(html).toContain('aria-current="true" aria-label="May">M</button>');
  });
});
