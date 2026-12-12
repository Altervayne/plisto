/*
 * Interchange's static layout, cast once per layout and theme: the sky and skyline, the ground, and three decks cut
 * into spans on hammerhead piers. Each deck looks for a height that runs clear of the words, the lyric box included,
 * first in its own range and then anywhere above its ground line. Where no height clears them, the deck takes the one
 * that crosses the fewest spans and leaves those spans out. A pier that would stand in the words is left out.
 */

// -- Local Imports --
import { concrete, grow, guards, meets, mixRgb, offscreen, rgb, rng, tones, wash } from "../shared/concrete";

// -- Type Imports --
import type { Guards, Scratch, Tones } from "../shared/concrete";
import type { MockRgb, MockStage } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

export interface Span {
  s0: number;
  band: number;
  // Left out where no height keeps it clear of the words.
  cut: boolean;
  // The lamp's level and the sag, eased, and the load on the span this frame.
  v: number;
  sag: number;
  load: number;
}

export interface DeckSpec {
  th: number;
  ang: number;
  pref: number;
  lo: number;
  hi: number;
  span: number;
  haze: number;
  // The ground line the piers stand on and the lamps throw to.
  gy: number;
  band: number;
}

export interface Deck extends DeckSpec {
  // Where the deck's centre line crosses the stage's middle.
  cy: number;
  ca: number;
  sa: number;
  // The deck's full depth, parapet to the underside the eye looks up into.
  full: number;
  scv: OffscreenCanvas;
  pcv: OffscreenCanvas;
  spans: Span[];
  n: number;
  ph: number;
  col: MockRgb;
  // The cap and column of every pier drawn.
  piers: VisRect[];
}

export interface Site {
  G: Guards;
  light: boolean;
  T: Tones;
  bcv: OffscreenCanvas;
  ocv: OffscreenCanvas;
  decks: Deck[];
  floor: number;
  hz: number;
  len: number;
}

/** Far, middle, near. */
export function deckSpecs(floor: number): DeckSpec[] {
  const hz = floor - 96;
  return [
    { th: 20, ang: -0.05, pref: 0.5, lo: 0.4, hi: 0.8, span: 150, haze: 0.55, gy: hz + 12, band: 16 },
    { th: 36, ang: 0.085, pref: 0.3, lo: 0.2, hi: 0.7, span: 236, haze: 0.26, gy: hz + 50, band: 8 },
    { th: 84, ang: -0.028, pref: 0.05, lo: 0.01, hi: 0.3, span: 430, haze: 0, gy: floor - 5, band: 0 },
  ];
}

/** Whether a deck with its centre line at `cy` keeps 12 px clear of every rect, over the rect's width. */
export function deckClear(cy: number, ang: number, full: number, cx: number, rects: VisRect[]): boolean {
  const sa = Math.sin(ang);
  return !rects.some((q) => {
    const y0 = cy + (q[0] - cx) * sa;
    const y1 = cy + (q[0] + q[2] - cx) * sa;
    return Math.min(y0, y1) - 12 < q[1] + q[3] && Math.max(y0, y1) + full + 12 > q[1];
  });
}

/** Whether the span starting at `s0` keeps clear of every rect, as `deckClear` does over the part of it the span spans. */
export function spanClear(d: DeckSpec, cy: number, W: number, s0: number, rects: VisRect[]): boolean {
  const ca = Math.cos(d.ang);
  const x0 = W / 2 + s0 * ca;
  const x1 = x0 + d.span * ca;
  return rects.every((q) => {
    const xa = Math.max(x0, q[0]);
    const xb = Math.min(x1, q[0] + q[2]);
    return xb <= xa || deckClear(cy, d.ang, d.th * 1.5, W / 2, [[xa, q[1], xb - xa, q[3]]]);
  });
}

/** The height a deck takes when none is clear: the one that crosses the fewest spans, nearest its preference. */
function leastCut(d: DeckSpec, floor: number, W: number, len: number, rects: VisRect[]): number {
  const want = d.pref * floor;
  const full = d.th * 1.5;
  let best = want;
  let hits = Infinity;
  for (let y = 0; y + full + 24 < d.gy; y += 8) {
    let n = 0;
    for (let i = 0, k = Math.ceil(len / d.span); i < k; i++) if (!spanClear(d, y, W, -len / 2 + i * d.span, rects)) n++;
    if (n < hits || (n === hits && Math.abs(y - want) < Math.abs(best - want))) {
      hits = n;
      best = y;
    }
  }
  return best;
}

/**
 * The height a deck takes: the clear one nearest its preference inside its own range, else the nearest clear one
 * anywhere above its ground line with its piers keeping some height. Null when none is clear.
 */
export function placeDeck(d: DeckSpec, floor: number, cx: number, rects: VisRect[]): number | null {
  const full = d.th * 1.5;
  const want = d.pref * floor;
  const search = (y0: number, y1: number) => {
    let best: number | null = null;
    for (let y = y0; y <= y1; y += 8) {
      if (y + full + 24 < d.gy && deckClear(y, d.ang, full, cx, rects) && (best === null || Math.abs(y - want) < Math.abs(best - want))) best = y;
    }
    return best;
  };
  return search(d.lo * floor, d.hi * floor) ?? search(0, d.gy);
}

/** A deck's height and which of its spans are left out. */
export function planDeck(d: DeckSpec, floor: number, W: number, len: number, rects: VisRect[]): { cy: number; cut: boolean[] } {
  const cy = placeDeck(d, floor, W / 2, rects) ?? leastCut(d, floor, W, len, rects);
  const cut: boolean[] = [];
  for (let i = 0, n = Math.ceil(len / d.span); i < n; i++) cut.push(!spanClear(d, cy, W, -len / 2 + i * d.span, rects));
  return { cy, cut };
}

export interface Pier {
  i: number;
  px: number;
  top: number;
}

/** The piers a deck stands on: one under each joint, left out where it would stand in the words. */
export function pierSites(d: DeckSpec, cy: number, W: number, len: number, rects: VisRect[]): Pier[] {
  const ca = Math.cos(d.ang);
  const sa = Math.sin(d.ang);
  const full = d.th * 1.5;
  const pw = d.th * 0.72;
  const capH = d.th * 0.85;
  const out: Pier[] = [];
  for (let i = 0, n = Math.ceil(len / d.span); i <= n; i++) {
    const s = -len / 2 + i * d.span;
    const px = W / 2 + s * ca;
    const top = cy + s * sa + full * 0.92;
    if (px < -pw * 2 || px > W + pw * 2 || top + capH > d.gy - 10) continue;
    if (rects.some((q) => meets(grow(q, 14), [px - pw * 1.5, top, pw * 3, d.gy - top]))) continue;
    out.push({ i, px, top });
  }
  return out;
}

export function buildSite(st: MockStage, scratch: Scratch): Site {
  const { w: W, h: H, dpr } = st;
  const G = guards(st);
  const light = st.light === 1;
  const T = tones(light);
  const r = rng(9);
  const floor = Math.min(H, G.floor);
  const hz = floor - 96;

  const [bcv, b] = offscreen(scratch, W, H, dpr);
  const sg = b.createLinearGradient(0, 0, 0, hz);
  if (light) {
    sg.addColorStop(0, "#aab4be");
    sg.addColorStop(1, "#e4e3dc");
  } else {
    sg.addColorStop(0, "#07080c");
    sg.addColorStop(0.75, "#1a1b24");
    sg.addColorStop(1, "#2c2730");
  }
  b.fillStyle = sg;
  b.fillRect(0, 0, W, hz + 1);
  // A far skyline of slab blocks in the haze.
  for (let x = -20; x < W; x += 30 + r() * 70) {
    const bw = 26 + r() * 60;
    const bh = 30 + r() * 120;
    b.fillStyle = rgb(mixRgb(T.sky, T.shade, light ? 0.16 + r() * 0.1 : 0.3 + r() * 0.25));
    b.fillRect(x, hz - bh, bw, bh);
  }
  const gg = b.createLinearGradient(0, hz, 0, floor);
  gg.addColorStop(0, rgb(mixRgb(T.shade, T.sky, light ? 0.45 : 0.25)));
  gg.addColorStop(1, rgb(mixRgb(T.shade, T.deep, light ? 0.1 : 0.5)));
  b.fillStyle = gg;
  b.fillRect(0, hz, W, floor - hz);
  concrete(b, 0, floor, W, H - floor, { base: light ? T.lit : T.shade, seed: 4, dir: "h", board: 22, light, stains: 0 });
  b.fillStyle = light ? "rgba(40,44,56,0.6)" : "rgba(0,0,0,0.8)";
  b.fillRect(0, floor, W, 1.5);

  const len = W * 1.3;
  const decks = deckSpecs(floor).map((d, di): Deck => {
    const full = d.th * 1.5;
    const { cy, cut } = planDeck(d, floor, W, len, G.text);
    const face = mixRgb(T.face, T.sky, d.haze);
    const lit = mixRgb(light ? T.lit : mixRgb(T.face, T.lit, 0.4), T.sky, d.haze);

    // The deck, cast flat: parapet, girder face, and the underside the eye looks up into.
    const [scv, s] = offscreen(scratch, len, full + 4, dpr);
    const pt = d.th * 0.32;
    concrete(s, 0, 0, len, pt, { base: lit, seed: 50 + di, dir: "h", board: 5, light, k: 1 - d.haze * 0.6, stains: 0 });
    concrete(s, 0, pt, len, d.th - pt, { base: face, seed: 60 + di, dir: "h", board: 7, light, k: 1 - d.haze * 0.6, stains: 1.4 * (1 - d.haze), ties: d.th > 50 ? 40 : 0 });
    s.fillStyle = `rgba(0,0,0,${0.4 * (1 - d.haze * 0.6)})`;
    s.fillRect(0, pt, len, Math.max(1.2, d.th * 0.05));
    s.fillStyle = `rgba(255,255,255,${(light ? 0.6 : 0.16) * (1 - d.haze * 0.5)})`;
    s.fillRect(0, 0, len, 1.2);
    const ug = s.createLinearGradient(0, d.th, 0, full);
    ug.addColorStop(0, rgb(mixRgb(T.deep, T.sky, d.haze * 0.8)));
    ug.addColorStop(1, rgb(mixRgb(mixRgb(T.deep, T.shade, 0.5), T.sky, d.haze * 0.8)));
    s.fillStyle = ug;
    s.fillRect(0, d.th, len, full - d.th);
    const n = Math.ceil(len / d.span);
    for (let i = 0; i <= n; i++) {
      s.fillStyle = `rgba(0,0,0,${0.7 * (1 - d.haze * 0.5)})`;
      s.fillRect(i * d.span - 1.2, 0, 2.4, full);
    }

    // Piers under the joints, left out where one would stand in the words.
    const [pcv, p] = offscreen(scratch, W, H, dpr);
    const pw = d.th * 0.72;
    const capH = d.th * 0.85;
    const shadow = light ? "rgba(40,44,56,0.3)" : "rgba(0,0,0,0.5)";
    const piers: VisRect[] = [];
    p.fillStyle = light ? `rgba(40,44,56,${0.22 * (1 - d.haze)})` : `rgba(0,0,0,${0.4 * (1 - d.haze)})`;
    p.save();
    p.filter = "blur(6px)";
    p.fillRect(-20, d.gy - 3, W + 40, 6 + d.th * 0.2);
    p.restore();
    for (const { i, px, top } of pierSites(d, cy, W, len, G.text)) {
      const col = [px - pw / 2, top + capH, pw, d.gy - top - capH];
      piers.push([px - pw * 1.6, top, pw * 3.2, d.gy - top]);
      concrete(p, col[0], col[1], col[2], col[3], { base: face, seed: 80 + di * 20 + i, dir: "v", board: Math.max(4, pw / 4), light, k: 1 - d.haze * 0.6, stains: 1 - d.haze });
      p.fillStyle = shadow;
      p.fillRect(col[0] + pw * 0.62, col[1], pw * 0.38, col[3]);
      const cap = () => {
        p.beginPath();
        p.moveTo(px - pw * 1.6, top);
        p.lineTo(px + pw * 1.6, top);
        p.lineTo(px + pw * 1.6, top + capH * 0.3);
        p.lineTo(px + pw / 2, top + capH + 1);
        p.lineTo(px - pw / 2, top + capH + 1);
        p.lineTo(px - pw * 1.6, top + capH * 0.3);
        p.closePath();
      };
      p.fillStyle = rgb(mixRgb(face, T.shade, 0.25 * (1 - d.haze)));
      cap();
      p.fill();
      p.save();
      cap();
      p.clip();
      p.fillStyle = shadow;
      p.fillRect(px + pw * 0.12, top, pw * 2, capH + 2);
      p.restore();
    }
    const spans: Span[] = [];
    for (let i = 0; i < n; i++) {
      spans.push({ s0: -len / 2 + i * d.span, band: d.band + Math.floor((i / n) * 8), cut: cut[i], v: 0, sag: 0, load: 0 });
    }
    return { ...d, cy, ca: Math.cos(d.ang), sa: Math.sin(d.ang), full, scv, pcv, spans, n, ph: r() * 500, col: st.palette[di % 3], piers };
  });

  // The lamps' cones cross the words whatever the decks do.
  const [ocv, o] = offscreen(scratch, W, H, dpr);
  wash(o, G.text, light ? [206, 204, 198] : [18, 19, 24], 0.5);
  return { G, light, T, bcv, ocv, decks, floor, hz, len };
}

/** A point on a deck: `s` along its centre line, `dy` below it, in stage pixels. */
export function deckPoint(d: Deck, W: number, s: number, dy = 0): [number, number] {
  return [W / 2 + s * d.ca - dy * d.sa, d.cy + s * d.sa + dy * d.ca];
}
