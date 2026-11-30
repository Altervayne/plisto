// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { AlbumGrid } from "./AlbumGrid";

// -- Type Imports --
import type { AlbumRow } from "../../types";

const h = vi.hoisted(() => ({ organize: true }));

vi.mock("../../state/player/store", () => ({ useOrganizeEnabled: () => h.organize }));
vi.mock("../albumTwins/SameNamedChip", () => ({ SameNamedChip: () => <i data-chip="1" /> }));
vi.mock("./AlbumCard", () => ({ AlbumCard: () => <i /> }));

const row = (id: number, kind: "album" | "single"): AlbumRow => ({
  id,
  title: `A${id}`,
  album_artist: null,
  year: null,
  genre: null,
  cover_id: null,
  kind,
  track_count: 1,
  created_at: 0,
  updated_at: 0,
});

const render = (kind: "album" | "single") =>
  renderToStaticMarkup(
    <AlbumGrid albums={[row(1, kind), row(2, kind)]} selectedAlbumId={null} onOpen={() => {}} />,
  );

beforeEach(() => {
  h.organize = true;
});

describe("AlbumGrid same-named chip", () => {
  it("shows on the albums wall in organize mode", () => {
    expect(render("album")).toContain('data-chip="1"');
  });

  it("is absent on the singles wall", () => {
    expect(render("single")).not.toContain("data-chip");
  });

  it("is absent in player mode", () => {
    h.organize = false;
    expect(render("album")).not.toContain("data-chip");
  });
});
