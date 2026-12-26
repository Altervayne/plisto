// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { ChangeConfirm, MergeSentence } from "./ChangeConfirm";

// -- Utils Imports --
import { genreRows } from "../../../state/genres/genreLibrary.fixture";

// -- Type Imports --
import type { GenreChangeFlow } from "./useGenreChange";

const h = vi.hoisted(() => ({ status: "ready" as string }));
vi.mock("../../../state/projectionStatus", () => ({
  useOrgStatus: () => h.status,
  usePlaylistsStatus: () => "ready",
}));

const flow = (over: Partial<GenreChangeFlow> = {}): GenreChangeFlow => ({
  panel: { kind: "remove" },
  impact: { tracks: 5, genres: 1, takes_point: false },
  pending: false,
  failure: null,
  open: vi.fn(),
  close: vi.fn(),
  confirm: vi.fn(),
  ...over,
});
const render = (over?: Partial<GenreChangeFlow>) =>
  renderToStaticMarkup(<ChangeConfirm flow={flow(over)} sentence="Remove?" destructive />);
const confirmOff = (html: string) => /<button[^>]*data-confirm=""[^>]*disabled/.test(html);
const SAFE = "A restore point is saved first.";

beforeEach(() => {
  h.status = "ready";
});

describe("ChangeConfirm", () => {
  it("promises a restore point only when one will be saved", () => {
    expect(render()).not.toContain(SAFE);
    expect(render({ impact: { tracks: 100, genres: 1, takes_point: true } })).toContain(SAFE);
  });

  it("waits for the count, the albums and a write already running", () => {
    expect(confirmOff(render())).toBe(false);
    expect(confirmOff(render({ impact: null }))).toBe(true);
    expect(confirmOff(render({ pending: true }))).toBe(true);
    h.status = "loading";
    expect(confirmOff(render())).toBe(true);
  });

  it("says why nothing changed", () => {
    expect(render({ failure: "noPoint" })).toContain("Nothing changed: no restore point could be saved.");
    expect(render({ failure: "failed" })).toContain("Nothing changed. Try again.");
  });
});

describe("MergeSentence", () => {
  it("counts the tracks and sets both names in bold, whatever they hold", () => {
    const [from, into] = genreRows("{name}:1", "R&B:4");
    expect(renderToStaticMarkup(<MergeSentence from={from} into={into} tracks={1} />)).toBe(
      "Move 1 track to <b>R&amp;B</b> and remove <b>{name}</b>?",
    );
  });
});
