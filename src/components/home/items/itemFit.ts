/*
 * How many items a list box shows: pure fit math over the measured body and the box's footprint. The
 * size is the count - there is no count setting - so every layout fits whole items and never clips one.
 * A scrolling box (Pinned) takes every item and lets the strip or the list scroll instead.
 */

// -- Unit Imports --
import { SIZE_SPAN } from "../boxCatalog";
import { BASE_COL, GAP } from "../bentoGrid";

// -- Type Imports --
import type { BoxSize, BoxType, LayoutKind } from "../boxCatalog";

// The strip item: an 88px cover over its caption, 126px tall, items 14px apart.
const ITEM_WIDTH = 88;
const ITEM_GAP = 14;
const ITEM_HEIGHT = 126;
// The feature row's fixed cover height and the least gap it keeps to the strip below.
export const FEATURE_HEIGHT = 150;
const FEATURE_GAP = 16;
// A large card: its caption's height under the cover, the cover's cap, and the gap between cards.
const CARD_CAPTION = 44;
const CARD_MAX = 240;
const CARD_GAP = 18;
// A list row and the gap between rows.
const ROW_HEIGHT = 46;
const ROW_GAP = 4;
// A list gains the album column at the least body a box three columns wide gets: three base columns and
// their gaps, less the card's padding. A box folded onto fewer columns never measures that wide.
const WIDE_BODY = 3 * BASE_COL + 2 * GAP - 32;

/** Types whose default look is their own, not Feature, until a layout is picked. */
const OWN_LOOK: ReadonlySet<BoxType> = new Set<BoxType>(["favourites"]);

/** The layout a box draws: its saved one, else Feature; null when the type keeps its own look. */
export function drawnLayout(type: BoxType, layout: LayoutKind | undefined): LayoutKind | null {
  if (layout) return layout;
  return OWN_LOOK.has(type) ? null : "feature";
}

/** The measured body under a box's head. */
export interface BodySize {
  width: number;
  height: number;
}

/** What a box draws: the lead, the shape of the rest, and how many of the rest. */
export interface ItemFit {
  /** The first item leads as a feature row. */
  lead: boolean;
  shape: "strip" | "cards" | "list";
  /** Items after the lead; every one of them when the box scrolls. */
  count: number;
  /** A large card's cover edge, for the cards shape. */
  cardSize: number;
  /** A list wide enough for the album column. */
  wide: boolean;
}

/** How many whole cells of `cell` px fit `space` px with `gap` px between them, at least one. */
function whole(space: number, cell: number, gap: number): number {
  return Math.max(1, Math.floor((space + gap) / (cell + gap)));
}

/**
 * The fit for a layout in a body. Feature leads only with two or more items and room for the lead and one
 * strip row. Cards above one row draw one row of large covers, capped in size; at one row they are the
 * strip. List fits whole rows. `total` is how many items the box holds.
 */
export function fitItems(
  layout: LayoutKind,
  body: BodySize,
  size: BoxSize,
  total: number,
  scroll = false,
): ItemFit {
  const span = SIZE_SPAN[size];
  const none: ItemFit = { lead: false, shape: "strip", count: 0, cardSize: ITEM_WIDTH, wide: false };

  if (layout === "list") {
    const count = scroll ? total : Math.min(total, whole(body.height, ROW_HEIGHT, ROW_GAP));
    return { ...none, shape: "list", count, wide: body.width >= WIDE_BODY };
  }

  const cardSize = Math.min(body.height - CARD_CAPTION, CARD_MAX);
  if (layout === "cards" && span.rows > 1 && cardSize > ITEM_WIDTH) {
    const count = scroll ? total : Math.min(total, whole(body.width, cardSize, CARD_GAP));
    return { ...none, shape: "cards", count, cardSize };
  }

  const lead =
    layout === "feature" &&
    total >= 2 &&
    body.height >= FEATURE_HEIGHT + FEATURE_GAP + ITEM_HEIGHT;
  const rest = total - (lead ? 1 : 0);
  if (scroll) return { ...none, lead, count: rest };
  // The strip fills whole rows of the space the lead leaves; a scrolling strip is always one row.
  const stripSpace = lead ? body.height - FEATURE_HEIGHT - FEATURE_GAP : body.height;
  const perRow = whole(body.width, ITEM_WIDTH, ITEM_GAP);
  const rows = whole(stripSpace, ITEM_HEIGHT, ITEM_GAP);
  return { ...none, lead, count: Math.min(rest, perRow * rows) };
}
