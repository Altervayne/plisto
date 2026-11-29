// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { isValidElement } from "react";

// -- Unit Imports --
import { ratingMenuEntries } from "./ratingMenuEntries";
import { SelectionRatePopover } from "./SelectionRatePopover";

// -- State Imports --
import { useAppStore } from "../../state/store";
import { heartOne } from "../../state/ratings/actions";

// -- i18n Imports --
import { createT } from "../../i18n";

// -- Type Imports --
import type { MenuItem } from "../common/ContextMenu/contextMenuTypes";
import type { TrackRatingView } from "../../state/ratings/useTrackRating";
import type { TrackRow } from "../../types";

const h = vi.hoisted(() => ({ view: { stars: 0, fromFile: false, favourite: false } as TrackRatingView }));

vi.mock("../../state/ratings/actions", () => ({ rateOne: vi.fn(), heartOne: vi.fn() }));
vi.mock("../../state/ratings/useTrackRating", async (orig) => ({
  ...(await orig<typeof import("../../state/ratings/useTrackRating")>()),
  useTrackRating: () => h.view,
}));
vi.mock("../common/Tooltip/Tooltip", () => ({ Tooltip: ({ children }: { children: unknown }) => children }));
vi.mock("../../hooks/useMountTransition", () => ({
  useMountTransition: () => ({ mounted: true, state: "enter" }),
}));
vi.mock("../../i18n", async (orig) => {
  const real = await orig<typeof import("../../i18n")>();
  return { ...real, useT: () => real.createT("en") };
});

const t = createT("en");
const track = (id: number, over: Partial<TrackRow> = {}) => ({ id, missing_at: null, genre_ids: [], ...over }) as TrackRow;

const entries = (id: number, lead = false) => ratingMenuEntries(t, id, lead).filter((e): e is MenuItem => !("separator" in e));

function panelHtml(item: MenuItem): string {
  const node = item.panel?.({ close: () => {}, back: () => {} });
  expect(isValidElement(node)).toBe(true);
  return renderToStaticMarkup(node);
}

beforeEach(() => {
  vi.clearAllMocks();
  h.view = { stars: 0, fromFile: false, favourite: false };
  useAppStore.setState({
    tracks: [
      track(1),
      track(2, { stars: 4, favourite: true, favourite_at: 5 }),
      track(3, { raw_rating: 3 }),
      track(4, { missing_at: 9 }),
    ],
  });
});

describe("ratingMenuEntries", () => {
  it("offers Favourite and Rate for an unrated track, with the key hints as text", () => {
    const [fav, rate] = entries(1);
    expect(fav).toMatchObject({ label: "Favourite", hint: "L", disabled: false });
    expect(rate).toMatchObject({ label: "Rate", disabled: false });
    expect(typeof rate.panel).toBe("function");
  });

  it("reads Remove from favourites on a favourite and un-hearts it", () => {
    const [fav] = entries(2);
    expect(fav.label).toBe("Remove from favourites");
    fav.onSelect();
    expect(heartOne).toHaveBeenCalledWith(2, false);
  });

  it("hearts an unhearted track", () => {
    entries(1)[0].onSelect();
    expect(heartOne).toHaveBeenCalledWith(1, true);
  });

  it("greys both out with the reason on a gone track", () => {
    for (const item of entries(4)) {
      expect(item.disabled).toBe(true);
      expect(item.tooltip).toBe("Source file is missing");
    }
  });

  it("greys both out for a track that is not loaded, without a missing-file reason", () => {
    for (const item of entries(99)) {
      expect(item.disabled).toBe(true);
      expect(item.tooltip).toBeUndefined();
    }
  });

  it("leads with a divider only when asked", () => {
    expect(ratingMenuEntries(t, 1, true)[0]).toEqual({ separator: true });
    expect(ratingMenuEntries(t, 1, false)).toHaveLength(2);
  });
});

describe("the Rate panel", () => {
  it("captions an unrated track and disables Clear rating", () => {
    const html = panelHtml(entries(1)[1]);
    expect(html).toContain("Not rated");
    expect(html).toMatch(/aria-disabled="true"[^>]*>.*Clear rating/);
  });

  it("captions a user rating by its stars", () => {
    h.view = { stars: 4, fromFile: false, favourite: true };
    const html = panelHtml(entries(2)[1]);
    expect(html).toContain("4 stars");
    expect(html).not.toContain("from the file");
    expect(html).toContain("Clear rating");
  });

  it("says when the rating comes from the file", () => {
    h.view = { stars: 1, fromFile: true, favourite: false };
    expect(panelHtml(entries(3)[1])).toContain("1 star (from the file)");
  });
});

describe("SelectionRatePopover", () => {
  const render = (tracks: TrackRow[]) =>
    renderToStaticMarkup(<SelectionRatePopover tracks={tracks} onRate={() => {}} onClose={() => {}} />);

  it("names the mixed values most stars first, unrated last", () => {
    const html = render([track(1, { stars: 4 }), track(2), track(3, { stars: 2 })]);
    expect(html).toContain("Mixed: 4 stars, 2 stars, not rated");
    expect(html).not.toContain('aria-checked="true"');
  });

  it("shows a shared rating and counts the tracks", () => {
    const html = render([track(1, { stars: 4 }), track(2, { stars: 4 }), track(3, { stars: 4 })]);
    expect(html).toContain("Rate 3 tracks");
    expect(html).toContain('aria-label="Rated 4 of 5"');
    expect(html).not.toContain("Mixed");
  });

  it("reads a lone track without a count", () => {
    expect(render([track(1)])).toContain("Rate this track");
  });

  it("offers Clear rating, inert when no track shows a rating", () => {
    expect(render([track(1)])).toMatch(/aria-disabled="true"[^>]*>.*Clear rating/);
  });

  it("keeps Clear rating live when a track shows a rating", () => {
    const html = render([track(1), track(2, { stars: 3 })]);
    expect(html).toContain("Clear rating");
    expect(html).not.toMatch(/aria-disabled="true"[^>]*><svg[^>]*><path d="M18 6/);
  });
});
