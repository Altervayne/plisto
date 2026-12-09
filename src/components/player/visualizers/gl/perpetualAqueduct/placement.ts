/*
 * Where the Perpetual Aqueduct stands: the largest scale at which every part of its footprint clears the words,
 * the controls, the visible cover and the stage edges by a margin, found by a scan over scale, mirror and
 * position. Pure, in CSS pixels with a top-left origin.
 *
 * The walled garden is kept only where it costs the structure under 6% of its scale. In the corner place the
 * structure leans toward the anchor, the middle the stage leaves it, giving up to 12% of its scale for it; equal
 * fits break away from the tile, so it stands across the stage from the tag.
 */

// -- Type Imports --
import type { Bounds } from "./iso";
import type { StageRects } from "../stageRects";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** A placement: scale U (CSS px per iso unit), the origin fx, y0, and mx = -1 when mirrored. */
export interface Fit {
  U: number;
  fx: number;
  y0: number;
  mx: number;
  terrace: boolean;
}

/** A rect the structure keeps clear of, with its own padding. */
export interface Keep {
  rect: VisRect;
  pad: number;
}

// The share of the plain fit's scale the garden may cost before it is dropped.
export const TERRACE_KEEP = 0.94;
// The padding around the title block and around every other keep-out.
const TITLE_PAD = 16;
const KEEP_PAD = 9;

/** The edge margin for a stage of W x H. */
export const edgeMargin = (W: number, H: number) => Math.max(14, Math.min(W, H) * 0.028);

/** The hush rect nearest the cover rect's centre: the title block. */
export function titleBlock(rects: StageRects): VisRect | null {
  const cx = rects.cover[0] + rects.cover[2] / 2;
  const cy = rects.cover[1] + rects.cover[3] / 2;
  let best: VisRect | null = null;
  let bestD = Infinity;
  for (const r of rects.hush) {
    const d = Math.hypot(r[0] + r[2] / 2 - cx, r[1] + r[3] / 2 - cy);
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

/** What the structure keeps clear of: every block of words and every keep-out of the stage. */
export function keepsOf(rects: StageRects): Keep[] {
  const title = titleBlock(rects);
  const keep: Keep[] = rects.hush.map((r) => ({ rect: r, pad: r === title ? TITLE_PAD : KEEP_PAD }));
  for (const r of rects.keepOut) keep.push({ rect: r, pad: KEEP_PAD });
  return keep.filter((k) => k.rect[2] > 2 && k.rect[3] > 2);
}

/** The union of a list of footprint boxes. */
export const unionOf = (list: Bounds[], from?: Bounds): Bounds =>
  list.reduce<Bounds>(
    (b, r) => [Math.min(b[0], r[0]), Math.min(b[1], r[1]), Math.max(b[2], r[2]), Math.max(b[3], r[3])],
    from ? [...from] : [1e9, 1e9, -1e9, -1e9],
  );

/** A footprint box on the stage under a fit. */
export function placed(b: Bounds, f: { U: number; fx: number; y0: number; mx: number }): Bounds {
  return [
    f.fx + Math.min(f.mx * b[0], f.mx * b[2]) * f.U,
    f.y0 + b[1] * f.U,
    f.fx + Math.max(f.mx * b[0], f.mx * b[2]) * f.U,
    f.y0 + b[3] * f.U,
  ];
}

/**
 * The best fit of a footprint: scales down from the full stage height in 2.5% steps, scanning mirror and a
 * 4 px grid of origins. It scores clearance, a low stance and, in the corner place, being far from the tile
 * (`away`) and near the anchor (`pull`), where it keeps scanning to 88% of the first scale that fits.
 */
export function fitWith(
  rects: Bounds[],
  hb: Bounds,
  ko: Bounds[],
  W: number,
  H: number,
  m: number,
  away: number | null,
  pull: number | null,
): (Omit<Fit, "terrace"> & { score: number }) | null {
  let best: (Omit<Fit, "terrace"> & { score: number }) | null = null;
  let uTop = 0;
  for (let U = (H - 2 * m) / (hb[3] - hb[1]); U > 14; U *= 0.975) {
    if (best && (pull === null || U < uTop * 0.88)) break;
    for (const mx of [1, -1]) {
      const xl = mx > 0 ? hb[0] : -hb[2];
      const xr = mx > 0 ? hb[2] : -hb[0];
      const fx0 = m - xl * U;
      const fx1 = W - m - xr * U;
      const y00 = m - hb[1] * U;
      const y01 = H - m - hb[3] * U;
      if (fx1 < fx0 || y01 < y00) continue;
      for (let fx = fx0; fx <= fx1; fx += 4) {
        for (let y0 = y00; y0 <= y01; y0 += 4) {
          let clear = 1e9;
          let ok = true;
          for (const b of rects) {
            const bx0 = fx + Math.min(mx * b[0], mx * b[2]) * U;
            const bx1 = fx + Math.max(mx * b[0], mx * b[2]) * U;
            const by0 = y0 + b[1] * U;
            const by1 = y0 + b[3] * U;
            for (const k of ko) {
              const d = Math.max(k[0] - bx1, bx0 - k[2], k[1] - by1, by0 - k[3]);
              if (d < 0) {
                ok = false;
                break;
              }
              if (d < clear) clear = d;
            }
            if (!ok) break;
          }
          if (!ok) continue;
          let score = Math.min(clear, 40) + ((y0 + hb[3] * U) / H) * 30;
          const cx = fx + (mx * (hb[0] + hb[2]) * U) / 2;
          if (away !== null) score += (Math.abs(cx - away) / W) * 6;
          if (pull !== null) {
            if (!uTop) uTop = U;
            score += (U / uTop) * 40 - (Math.abs(cx - pull) / W) * 120;
          }
          if (!best || score > best.score) best = { U, fx, y0, mx, score };
        }
      }
    }
  }
  return best;
}

/** Places the structure, with the garden (`garden`) only where it keeps at least TERRACE_KEEP of the scale. */
export function placeStructure(rects: StageRects, plainFoot: Bounds[], garden: Bounds[]): Fit {
  const W = rects.width;
  const H = rects.height;
  const m = edgeMargin(W, H);
  const ko = keepsOf(rects).map(({ rect: r, pad }): Bounds => [r[0] - pad, r[1] - pad, r[0] + r[2] + pad, r[1] + r[3] + pad]);
  const corner = rects.place === "corner" && rects.tile !== null;
  const away = corner && rects.tile ? rects.tile[0] + rects.tile[2] / 2 : null;
  const pull = corner ? rects.cover[0] + rects.cover[2] / 2 : null;
  const hb = unionOf(plainFoot);
  const plain = fitWith(plainFoot, hb, ko, W, H, m, away, pull);
  const all = plainFoot.concat(garden);
  const withT = fitWith(all, unionOf(garden, hb), ko, W, H, m, away, pull);
  if (withT && plain && withT.U >= plain.U * TERRACE_KEEP) return { U: withT.U, fx: withT.fx, y0: withT.y0, mx: withT.mx, terrace: true };
  if (plain) return { U: plain.U, fx: plain.fx, y0: plain.y0, mx: plain.mx, terrace: false };
  return { U: (H * 0.8) / (hb[3] - hb[1]), fx: W * 0.8, y0: H * 0.6, mx: 1, terrace: false };
}

/** The corner place's blocks of words: hush rects near the tile merge with it into one tag, the rest stand alone. */
export function wordBlocks(tile: VisRect, hush: VisRect[]): VisRect[] {
  let tag: VisRect = [...tile];
  const rest: VisRect[] = [];
  for (const r of hush) {
    const gap = Math.max(r[0] - tag[0] - tag[2], tag[0] - r[0] - r[2], r[1] - tag[1] - tag[3], tag[1] - r[1] - r[3]);
    if (gap < 40) {
      const x0 = Math.min(tag[0], r[0]);
      const y0 = Math.min(tag[1], r[1]);
      tag = [x0, y0, Math.max(tag[0] + tag[2], r[0] + r[2]) - x0, Math.max(tag[1] + tag[3], r[1] + r[3]) - y0];
    } else rest.push(r);
  }
  return [tag, ...rest];
}

/** The moon's place in the corner place: the point of the upper sky farthest from every solid, kept off the edges. */
export function openSky(solid: VisRect[], W: number, H: number, shore: number, mr: number, tile: VisRect) {
  let best = { mx: W * 0.5, my: mr * 2.4 };
  let bestD = -1e9;
  for (let my = mr * 2.4; my <= Math.max(mr * 2.4, Math.min(H * 0.3, shore - mr * 3)); my += 8) {
    for (let mx = mr * 2.4; mx <= W - mr * 2.4; mx += 12) {
      let d = 1e9;
      for (const r of solid) d = Math.min(d, Math.max(r[0] - mx, mx - r[0] - r[2], r[1] - my, my - r[1] - r[3], 0) || -1);
      d += -my * 0.15 + Math.hypot(mx - tile[0], my - tile[1]) * 0.02;
      if (d > bestD) {
        bestD = d;
        best = { mx, my };
      }
    }
  }
  return best;
}
