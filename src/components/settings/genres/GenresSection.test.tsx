// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { GenresSection } from "./GenresSection";

// -- Utils Imports --
import { genreRows, LIBRARY_ROWS } from "../../../state/genres/genreLibrary.fixture";

// -- Type Imports --
import type { GenreRow } from "../../../types";

const h = vi.hoisted(() => ({
  status: "ready" as string,
  genres: [] as GenreRow[],
  openId: null as number | null,
  records: vi.fn(),
}));

vi.mock("../../../state/projectionStatus", () => ({
  useOrgStatus: () => h.status,
  usePlaylistsStatus: () => "ready",
}));
vi.mock("../../../state/organize/store", () => ({
  useGenres: () => h.genres,
  useAlbums: () => [],
  useSingles: () => [],
  useMembership: () => [],
  useCreateGenre: () => vi.fn(),
  useRenameGenre: () => vi.fn(),
}));
vi.mock("../../../state/store", () => ({ useTracks: () => [] }));
vi.mock("../../../state/restorePoints/store", () => ({ useRestorePointsStore: {} }));
vi.mock("../../../state/genres/store", () => ({
  useOpenGenreId: () => h.openId,
  useOpenGenre: () => vi.fn(),
}));
vi.mock("../../../state/genres/genreRecords", () => ({
  buildGenreRecords: () => {
    h.records();
    return new Map();
  },
}));

const render = (shown = true) =>
  renderToStaticMarkup(<GenresSection shown={shown} viewportRef={{ current: null }} />);
const rows = (html: string) => html.match(/data-genre="/g)?.length ?? 0;

beforeEach(() => {
  h.status = "ready";
  h.genres = LIBRARY_ROWS;
  h.openId = null;
  h.records.mockClear();
});

describe("GenresSection", () => {
  it("lists every genre under its steps, with the most used one open", () => {
    const html = render();
    expect(rows(html)).toBe(LIBRARY_ROWS.length);
    expect(html).toContain('data-mark="1000+"');
    expect(html).toContain('placeholder="Search or add a genre"');
    expect(html).toMatch(/aria-current="true"[^>]*><span[^>]*>Rock</);
  });

  it("opens the genre last seen, and falls back once it is gone", () => {
    const jazz = LIBRARY_ROWS.find((g) => g.name === "Jazz");
    h.openId = jazz?.id ?? null;
    expect(render()).toContain('value="Jazz"');
    h.openId = -1;
    expect(render()).toContain('value="Rock"');
  });

  it("drops search, order and steps for a small library", () => {
    h.genres = genreRows("Rock:3", "Jazz:2");
    const html = render();
    expect(rows(html)).toBe(2);
    expect(html).not.toContain("data-mark");
    expect(html).not.toContain('type="search"');
    expect(html).toContain('placeholder="Add genre"');
  });

  it("says so when there is no genre, and still takes one", () => {
    h.genres = [];
    const html = render();
    expect(html).toContain("No genres yet");
    expect(html).toContain('data-setting-id="addGenre"');
  });

  it("builds nothing while another section is on show, but keeps its landing row", () => {
    const html = render(false);
    expect(rows(html)).toBe(0);
    expect(h.records).not.toHaveBeenCalled();
    expect(html).toContain('data-setting-id="addGenre"');
  });

  it("keeps the list but disables every write and reads no records while albums load", () => {
    h.status = "loading";
    const html = render();
    expect(rows(html)).toBe(LIBRARY_ROWS.length);
    expect(h.records).not.toHaveBeenCalled();
    const openers = html.match(/<button[^>]*data-opens[^>]*>/g) ?? [];
    expect(openers.length).toBeGreaterThan(1);
    expect(openers.every((b) => b.includes("disabled"))).toBe(true);
  });
});
