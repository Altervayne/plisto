/*
 * The extent of the words a text block shows. Text that a line clamp or an overflow box cuts away is still
 * laid out, so a range over the whole block reaches past what is drawn: each text node's line boxes are
 * clipped to the boxes that hide overflow between it and the block. Controls that sit with the words opt in
 * through an explicit data-hush-with-words attribute, so no other button in the block is swept in.
 */

const WITH_WORDS = "[data-hush-with-words]";

/** A box in client pixels. */
export interface ClientBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

// Left, top, right, bottom.
type Edges = [number, number, number, number];

const OPEN: Edges = [-Infinity, -Infinity, Infinity, Infinity];

const intersect = (a: Edges, b: Edges): Edges => [
  Math.max(a[0], b[0]),
  Math.max(a[1], b[1]),
  Math.min(a[2], b[2]),
  Math.min(a[3], b[3]),
];

/** The edges `el` clips its overflow to, open on an axis it lets overflow. */
function ownClip(el: Element): Edges {
  const { overflowX, overflowY } = getComputedStyle(el);
  const x = overflowX !== "visible";
  const y = overflowY !== "visible";
  if (!x && !y) return OPEN;
  const b = el.getBoundingClientRect();
  return [x ? b.left : -Infinity, y ? b.top : -Infinity, x ? b.right : Infinity, y ? b.bottom : Infinity];
}

/** The box around the words of `block` that show, or null when none do. */
export function wordsBox(block: HTMLElement): ClientBox | null {
  const clips = new Map<Element, Edges>();
  const clipOf = (el: Element): Edges => {
    let clip = clips.get(el);
    if (!clip) {
      const above = el === block || !el.parentElement ? OPEN : clipOf(el.parentElement);
      clip = intersect(ownClip(el), above);
      clips.set(el, clip);
    }
    return clip;
  };

  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let box: Edges | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent) continue;
    const clip = clipOf(parent);
    range.selectNodeContents(node);
    const lines = range.getClientRects();
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const [l, t, r, b] = intersect([line.left, line.top, line.right, line.bottom], clip);
      if (r <= l || b <= t) continue;
      box = box ? [Math.min(box[0], l), Math.min(box[1], t), Math.max(box[2], r), Math.max(box[3], b)] : [l, t, r, b];
    }
  }
  // A control marked data-hush-with-words (the favourite heart) counts as part of the words.
  for (const control of block.querySelectorAll(WITH_WORDS)) {
    const parent = control.parentElement;
    const r = control.getBoundingClientRect();
    if (!parent || r.width <= 0 || r.height <= 0) continue;
    const [l, t, rt, b] = intersect([r.left, r.top, r.right, r.bottom], clipOf(parent));
    if (rt <= l || b <= t) continue;
    box = box ? [Math.min(box[0], l), Math.min(box[1], t), Math.max(box[2], rt), Math.max(box[3], b)] : [l, t, rt, b];
  }
  return box && { left: box[0], top: box[1], width: box[2] - box[0], height: box[3] - box[1] };
}
