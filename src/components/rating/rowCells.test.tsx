// -- Test Imports --
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { AlbumTrackRow } from "../albums/AlbumTrackRow";
import { PlaylistTrackRow } from "../playlists/PlaylistTrackRow";

// -- Type Imports --
import type { AlbumTrackRow as AlbumTrackRowData, PlaylistTrackRow as PlaylistTrackRowData } from "../../types";

vi.mock("../../state/ratings/actions", () => ({ rateOne: vi.fn(), heartOne: vi.fn() }));
vi.mock("../../state/ratings/useTrackRating", () => ({
  useTrackRating: () => ({ stars: 0, fromFile: false, favourite: false }),
}));
vi.mock("../../i18n", async (orig) => {
  const real = await orig<typeof import("../../i18n")>();
  return { ...real, useT: () => real.createT("en") };
});

// The test runner blanks a CSS import, so the module is read directly. The specifier is held in a
// variable so the import stays untyped whether or not node typings are in the program.
const fsModule = "node:fs";
const { readFileSync } = (await import(/* @vite-ignore */ fsModule)) as {
  readFileSync: (url: URL, enc: string) => string;
};
const css = readFileSync(new URL("./RatingCell.module.css", import.meta.url), "utf8");

/** The declarations of the last rule whose selector list ends in `selector`. */
function rule(selector: string): string {
  const at = css.lastIndexOf(`\n${selector} {`);
  if (at < 0) throw new Error(`no rule for ${selector}`);
  return css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
}

const albumRow: AlbumTrackRowData = {
  album_id: 1,
  track_id: 7,
  source_path: "C:\\Music\\a.flac",
  filename: "a.flac",
  duration_secs: 200,
  track_no: 1,
  disc_no: null,
  raw_title: "Fieldwork",
  raw_artist: null,
  title_override: null,
  artist_override: null,
  has_embedded_cover: null,
  missing_at: null,
  keep_own_cover: false,
  genre_ids: [],
};

const slot: PlaylistTrackRowData = {
  id: 3,
  playlist_id: 1,
  track_id: 7,
  position: 0,
  source_path: "C:\\Music\\a.flac",
  display_path: null,
  filename: "a.flac",
  duration_secs: 200,
  raw_title: "Fieldwork",
  raw_artist: null,
  title: null,
  artist: null,
  missing_at: null,
};

describe("unrated stars in auto-width rows", () => {
  it("hold their width in the album drawer", () => {
    const html = renderToStaticMarkup(
      <AlbumTrackRow
        row={albumRow}
        displayNo={1}
        showDisc={false}
        selected={false}
        selecting={false}
        onSetDisc={() => {}}
        onToggleSelect={() => {}}
        onOpen={() => {}}
      />,
    );
    expect(html).toMatch(/data-unrated/);
    expect(html).toMatch(/_held_/);
    expect(html).not.toMatch(/_collapsed_/);
  });

  it("hold their width on playlist rows", () => {
    const html = renderToStaticMarkup(
      <PlaylistTrackRow slot={slot} displayNo={1} peeked={false} onOpen={() => {}} onRemove={() => {}} />,
    );
    expect(html).toMatch(/_held_/);
    expect(html).not.toMatch(/_collapsed_/);
  });

  it("leave the flow only when collapsed", () => {
    expect(rule(".collapsed .stars")).toContain("position: absolute");
    expect(css).not.toMatch(/\.held \.stars \{[^}]*position/);
  });
});
