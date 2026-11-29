// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Children, isValidElement } from "react";
import type { ReactElement, ReactNode } from "react";

// -- Unit Imports --
import { HeartButton } from "./HeartButton";
import { RatingCell } from "./RatingCell";
import { StarRating } from "./StarRating";

// -- Type Imports --
import type { TrackRatingView } from "../../state/ratings/useTrackRating";

// A server render reads a store's initial state, so the per-track rating is served from this map.
const h = vi.hoisted(() => ({ ratings: new Map<number, TrackRatingView>() }));

vi.mock("../../state/ratings/actions", () => ({ rateOne: vi.fn(), heartOne: vi.fn() }));
vi.mock("../../state/ratings/useTrackRating", () => ({
  useTrackRating: (id: number) => h.ratings.get(id) ?? { stars: 0, fromFile: false, favourite: false },
}));
// The click tests call StarRating as a plain function, outside a render, so its focus state is inert.
vi.mock("react", async (orig) => {
  const real = await orig<typeof import("react")>();
  const useState = <S,>(init: S | (() => S)) => [typeof init === "function" ? (init as () => S)() : init, () => {}];
  return { ...real, useState };
});
vi.mock("../../i18n", async (orig) => {
  const real = await orig<typeof import("../../i18n")>();
  return { ...real, useT: () => real.createT("en") };
});

const GONE = "Source file is missing";
const filled = (html: string) => (html.match(/class="[^"]*_on_[^"]*"/g) ?? []).length;

beforeEach(() => {
  h.ratings = new Map([
    [2, { stars: 4, fromFile: false, favourite: true }],
    [3, { stars: 3, fromFile: true, favourite: false }],
  ]);
});

describe("RatingCell", () => {
  it("collapses an unrated track out of the flow by default", () => {
    const html = renderToStaticMarkup(<RatingCell trackId={1} />);
    expect(html).toContain("data-unrated");
    expect(html).toMatch(/class="[^"]*_collapsed_/);
    expect(html).not.toMatch(/_held_/);
    expect(html).toContain('aria-label="Not rated"');
    expect(filled(html)).toBe(0);
  });

  it("shows a rated track at rest with its stars filled", () => {
    const html = renderToStaticMarkup(<RatingCell trackId={2} />);
    expect(html).not.toContain("data-unrated");
    expect(html).toContain('aria-label="Rated 4 of 5"');
    expect(filled(html)).toBe(4);
    expect(html).not.toContain("data-file");
  });

  it("draws a file rating in the file ink", () => {
    const html = renderToStaticMarkup(<RatingCell trackId={3} />);
    expect(html).toContain("data-file");
    expect(filled(html)).toBe(3);
  });

  it("disables every star with a reason on a gone row", () => {
    const html = renderToStaticMarkup(<RatingCell trackId={2} disabledReason={GONE} />);
    // The group and its five stars.
    expect(html.match(/aria-disabled="true"/g)).toHaveLength(6);
    expect(html).toContain("data-disabled");
  });

  it("names each star by the rating it sets", () => {
    const html = renderToStaticMarkup(<RatingCell trackId={1} />);
    expect(html).toContain('aria-label="Rate 1 star"');
    expect(html).toContain('aria-label="Rate 5 stars"');
  });
});

describe("HeartButton", () => {
  it("names the action and fills only a favourite", () => {
    const off = renderToStaticMarkup(<HeartButton trackId={1} reveal />);
    expect(off).toContain('aria-label="Favourite"');
    expect(off).not.toContain("data-on");
    expect(off).toContain("data-reveal");
    const on = renderToStaticMarkup(<HeartButton trackId={2} reveal />);
    expect(on).toContain('aria-label="Remove from favourites"');
    expect(on).toContain("data-on");
    expect(on).not.toContain("data-reveal");
  });

  it("is inert on a gone row", () => {
    expect(renderToStaticMarkup(<HeartButton trackId={2} disabledReason={GONE} />)).toContain('aria-disabled="true"');
  });
});

// The star buttons of a rendered StarRating element, in order.
function starButtons(node: ReactNode): ReactElement<{ onClick: (e: unknown) => void }>[] {
  const group = node as ReactElement<{ children: ReactNode }>;
  return Children.toArray(group.props.children).filter(isValidElement) as ReactElement<{
    onClick: (e: unknown) => void;
  }>[];
}

const click = { stopPropagation: () => {} };

describe("StarRating clicks", () => {
  it("keeps the current star instead of clearing it", () => {
    const onRate = vi.fn();
    const stars = starButtons(StarRating({ stars: 4, onRate }));
    stars[3].props.onClick(click);
    expect(onRate).not.toHaveBeenCalled();
    stars[1].props.onClick(click);
    expect(onRate).toHaveBeenCalledWith(2);
  });

  it("does nothing when disabled", () => {
    const onRate = vi.fn();
    const tree = StarRating({ stars: 0, disabledReason: GONE, onRate }) as ReactElement<{ children: ReactNode }>;
    starButtons(tree.props.children)[2].props.onClick(click);
    expect(onRate).not.toHaveBeenCalled();
  });
});


describe("star group keyboard", () => {
  it("is one tab stop, on the current star", () => {
    const html = renderToStaticMarkup(<RatingCell trackId={2} />);
    expect(html).toContain('role="radiogroup"');
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-checked="true" tabindex="0"[^>]*aria-label="Rate 4 stars"/);
  });

  it("puts the tab stop on the first star when unrated", () => {
    const html = renderToStaticMarkup(<RatingCell trackId={1} />);
    expect(html).toMatch(/tabindex="0"[^>]*aria-label="Rate 1 star"/);
  });
});
