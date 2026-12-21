/** A box in viewport pixels. */
export interface FlipBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The move from the opened sleeve's cover slot back to the shelf cover: a translation and a scale. */
export interface FlipFrom {
  x: number;
  y: number;
  scale: number;
}

/**
 * Where the shelf cover sits relative to the cover slot of the open gatefold, as the offset of its centre
 * and the ratio of its width to the slot's. The slot is the right half of the gate, which is centred in
 * the room, so it is one page right of the room's centre. Null when the slot has no width to scale from.
 */
export function flipFrom(cover: FlipBox, room: FlipBox, page: number): FlipFrom | null {
  if (page <= 0 || cover.width <= 0) return null;
  const slotX = room.left + room.width / 2 + page / 2;
  const slotY = room.top + room.height / 2;
  return {
    x: cover.left + cover.width / 2 - slotX,
    y: cover.top + cover.height / 2 - slotY,
    scale: cover.width / page,
  };
}
