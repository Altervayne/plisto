/*
 * Draws Cover Kaleidoscope: the leaded rings round the tile, then the cover in its tile folded through a two-mirror
 * view. Wedge k of the 2 x FOLDS wedges is wedge 0 turned (even k) or mirrored across its edge (odd k), so a mirror
 * swings in from the edge it shares with the last one rather than crossfading over the art. Each ring lays the same
 * wedge again and is one more reflection, holding less light than the ring inside it.
 */

// -- Local Imports --
import { RINGS } from "./motion";
import { FOLDS, HALF, WIN } from "./window";
import { home, shadow } from "../shared/coverPlay";
import { TAU, clamp, levelLight, mix, rgba } from "../shared/lines";
import { quietRects } from "../shared/rings";

// -- Type Imports --
import type { KaleidoMotion } from "./motion";
import type { KaleidoWindow } from "./window";
import type { LineCtx } from "../shared/lines";
import type { MockStage } from "../shared/mockStage";

/** The size the cover is laid at in the glass. */
export const GLASS = 512;
/** The side of the small glass the tile luma is read from. */
export const LUMA_GLASS = 96;

/**
 * The cover as glass: `up` is the art the right way up, `cv` the art laid 3 x 3 with every copy mirrored at its
 * edges, so a view past the art keeps going seamlessly; `win` is the window the rosette is cut from.
 */
export interface KaleidoGlass {
  up: OffscreenCanvas;
  cv: OffscreenCanvas;
  win: KaleidoWindow;
  // The mean luma of the tile at evenly spaced folds, the cover first and the full rosette last.
  lum: number[];
}

/** How a view maps a point p from the centre: to the source point (sx, sy) + rot(theta) p / s. */
interface View {
  s: number;
  theta: number;
  sx: number;
  sy: number;
  // A ring's offset out from the centre: the ring carries its art with it.
  off?: number;
}

// Mirror loss per reflection: each ring outward holds this much of the light of the one inside it.
const LOSS = 0.7;

function wedges(c: LineCtx, g: KaleidoGlass, cx: number, cy: number, phi: number, view: View, r0: number, r1: number, sweepOf: (k: number) => number) {
  for (let k = 0; k < 2 * FOLDS; k++) {
    const a = sweepOf(k);
    if (a <= 0.01) continue;
    c.save();
    c.translate(cx, cy);
    c.rotate(phi);
    c.beginPath();
    const end = (k + a) * HALF + 0.004;
    c.arc(0, 0, r1, k * HALF - 0.004, end);
    if (r0 > 0) c.arc(0, 0, r0, end, k * HALF - 0.004, true);
    else c.lineTo(0, 0);
    c.closePath();
    c.clip();
    if (k % 2) {
      c.rotate(k * HALF);
      c.scale(1, -1);
      c.rotate(-HALF);
    } else c.rotate(k * HALF);
    // The tile keeps the art still while its mirrors turn.
    if (view.off) c.translate(view.off * Math.cos(HALF / 2), view.off * Math.sin(HALF / 2));
    else c.rotate(-phi);
    c.scale(view.s, view.s);
    c.rotate(-view.theta);
    c.translate(-view.sx, -view.sy);
    c.drawImage(g.cv, 0, 0);
    c.restore();
  }
}

/** The folded view: the window wanders a little round its pick and closes in on it. */
function foldedView(g: KaleidoGlass, drift: number, spin: number, S: number): View {
  const U = g.up.width;
  const wu = g.win[0] + 0.04 * Math.sin(drift * 1.3);
  const wv = g.win[1] + 0.04 * Math.cos(drift * 0.9);
  return { s: (S / U) * (Math.SQRT1_2 / WIN), theta: g.win[2] + 0.5 * HALF * Math.sin(drift * 0.7) + spin, sx: U + wu * U, sy: U + wv * U };
}

/** The ring gap from the tile centre to the first lead. */
function ringGap(st: MockStage, S: number, cx: number, cy: number): number {
  const corner = st.geo.place === "corner";
  const held = st.geo.hush.some((q) => cx > q[0] && cx < q[0] + q[2] && cy > q[1] && cy < q[1] + q[3]);
  return corner && !held ? S * 0.72 : S * 0.74;
}

/** The rings, their leads and beads, and the fades that keep them off the words. Drawn under the closing rest. */
export function drawRings(c: LineCtx, st: MockStage, m: KaleidoMotion, g: KaleidoGlass, level: number) {
  const dark = st.light === 0;
  const ground = st.ground;
  const hm = home(st.geo);
  const S = hm.w;
  const { cx, cy } = hm;
  const bright = levelLight(level);
  const corner = st.geo.place === "corner";
  const folded = foldedView(g, m.drift, m.spin, S);
  const gap = ringGap(st, S, cx, cy);
  let r = gap;
  const leads: [number, number, number][] = [];
  RINGS.forEach((th, i) => {
    // In the corner the words sit close beside the tile: three rings at most.
    const a = corner && i > 2 ? 0 : clamp(m.open - i, 0, 1);
    const thick = S * th * (0.85 + 0.4 * m.lv[i]);
    if (a > 0.01) {
      // The window's centre on the ring's inner lead, and its farthest corner no further out than the window's rim,
      // so a ring only ever shows the art the tile is folded from.
      const reach = Math.hypot(thick, (r + thick) * Math.tan(HALF / 2));
      const lean: View = { ...folded, off: r, s: (reach / (WIN * g.up.width)) * (1 + 0.1 * (m.lv[i] - 0.3)) };
      // Light through coloured glass comes out richer than the print it was cut from.
      c.filter = "saturate(1.4)";
      wedges(c, g, cx, cy, m.rot[i] + (i % 2 ? -1 : 1) * m.spin * 0.5, lean, r, r + thick, () => 1);
      c.filter = "none";
      // Mirror loss and the level: the ring is washed back toward the ground.
      const keep = Math.pow(LOSS, i) * bright * a;
      c.globalAlpha = 1 - keep;
      c.fillStyle = rgba(ground, 1);
      c.beginPath();
      c.arc(cx, cy, r + thick + 1, 0, TAU);
      c.arc(cx, cy, r - 1, 0, TAU, true);
      c.fill("evenodd");
      c.globalAlpha = 1;
      leads.push([r, keep, i], [r + thick, keep * LOSS, i]);
    }
    r += thick;
  });

  // The lead came between the rings, with a solder bead where two folds meet.
  const lead = dark ? [58, 58, 66] : [70, 70, 80];
  for (const [rr, k, i] of leads) {
    c.beginPath();
    c.arc(cx, cy, rr, 0, TAU);
    c.lineWidth = 3.2;
    c.strokeStyle = rgba(lead, 0.35 + 0.65 * k);
    c.stroke();
    if (dark) {
      c.beginPath();
      c.arc(cx, cy, rr - 0.8, 0, TAU);
      c.lineWidth = 0.8;
      c.strokeStyle = rgba(mix(lead, [255, 255, 255], 0.5), 0.5 * k);
      c.stroke();
    }
    c.fillStyle = rgba(mix(lead, [190, 190, 200], dark ? 0.35 : 0.1), 0.4 + 0.6 * k);
    c.beginPath();
    for (let q = 0; q < FOLDS; q++) {
      const ang = m.rot[i] + (i % 2 ? -1 : 1) * m.spin * 0.5 + q * 2 * HALF;
      const br = 2.6 + 1.6 * m.lv[i];
      const x = cx + Math.cos(ang) * rr;
      const y = cy + Math.sin(ang) * rr;
      c.moveTo(x + br, y);
      c.arc(x, y, br, 0, TAU);
    }
    c.fill();
  }
  if (leads.length === 0) return;
  if (corner) fanAway(c, st, cx, cy, gap, r);
  else if (st.layout === "ambient") fadeOffWords(c, st, cx, cy, gap, r);
}

/** In the corner the rings open only on the side with the most room, away from the words, as a fan. */
function fanAway(c: LineCtx, st: MockStage, cx: number, cy: number, gap: number, reach: number) {
  const quiet = quietRects(st.geo);
  const ground = st.ground;
  // From the rings' inner lead outward: the tile and the words joined to it end before it.
  const free = (an: number) => {
    for (let d = gap + 2; d < reach; d += 6) {
      const x = cx + Math.cos(an) * d;
      const y = cy + Math.sin(an) * d;
      if (x < 0 || y < 0 || x > st.w || y > st.h) return d;
      if (quiet.some((q) => x > q[0] - 20 && x < q[0] + q[2] + 20 && y > q[1] - 20 && y < q[1] + q[3] + 20)) return d;
    }
    return reach;
  };
  let away = Math.PI / 2;
  let most = -1;
  for (let k = 0; k < 48; k++) {
    const an = (k * TAU) / 48;
    const d = free(an) + free(an - 0.6) + free(an + 0.6);
    if (d > most) {
      most = d;
      away = an;
    }
  }
  const OPEN = 1.5;
  const SOFT = 0.5;
  const cg = c.createConicGradient(away + Math.PI, cx, cy);
  cg.addColorStop(0, rgba(ground, 1));
  cg.addColorStop(0.5 - (OPEN + SOFT) / TAU, rgba(ground, 1));
  cg.addColorStop(0.5 - OPEN / TAU, rgba(ground, 0));
  cg.addColorStop(0.5 + OPEN / TAU, rgba(ground, 0));
  cg.addColorStop(0.5 + (OPEN + SOFT) / TAU, rgba(ground, 1));
  cg.addColorStop(1, rgba(ground, 1));
  c.fillStyle = cg;
  c.beginPath();
  c.arc(cx, cy, reach + 8, 0, TAU);
  c.arc(cx, cy, gap - 3, 0, TAU, true);
  c.fill("evenodd");
}

/**
 * Centred in ambient, the rings stop on the side where they would pass under words beyond the clear disc, rather
 * than run under them behind a rest.
 */
function fadeOffWords(c: LineCtx, st: MockStage, cx: number, cy: number, gap: number, reach: number) {
  const quiet = quietRects(st.geo);
  const D = 72;
  const hit = new Float32Array(D);
  for (let k = 0; k < D; k++) {
    const an = (k * TAU) / D;
    for (let d = gap + 4; d < reach; d += 8) {
      const x = cx + Math.cos(an) * d;
      const y = cy + Math.sin(an) * d;
      if (quiet.some((q) => x > q[0] - 28 && x < q[0] + q[2] + 28 && y > q[1] - 28 && y < q[1] + q[3] + 28)) {
        hit[k] = 1;
        break;
      }
    }
  }
  if (!hit.some((v) => v)) return;
  const cg = c.createConicGradient(0, cx, cy);
  for (let k = 0; k <= D; k++) {
    let v = 0;
    for (let q = -5; q <= 5; q++) v = Math.max(v, hit[(k + q + D) % D] * (1 - Math.abs(q) / 6));
    cg.addColorStop(k / D, rgba(st.ground, v));
  }
  c.fillStyle = cg;
  c.beginPath();
  c.arc(cx, cy, reach + 8, 0, TAU);
  c.arc(cx, cy, gap - 3, 0, TAU, true);
  c.fill("evenodd");
}

/** The tile folded by `fold`, its mirrors turned by `turn`, drawn into the square at (x, y) of side S. */
function foldTile(c: LineCtx, g: KaleidoGlass, x: number, y: number, S: number, fold: number, drift: number, spin: number, turn: number) {
  const U = g.up.width;
  const folded = foldedView(g, drift, 0, S);
  const zoom = Math.SQRT1_2 / WIN;
  const base = S / U;
  // The tile's mirrors turn by half the first ring's clicks; the view turns back by as much, so the wedge the
  // rosette is cut from is always the picked one.
  const view: View = {
    s: base * (1 + (zoom - 1) * fold),
    theta: (folded.theta - turn) * fold + spin,
    sx: 1.5 * U + (folded.sx - 1.5 * U) * fold,
    sy: 1.5 * U + (folded.sy - 1.5 * U) * fold,
  };
  c.drawImage(g.up, x, y, S, S);
  wedges(c, g, x + S / 2, y + S / 2, turn, view, 0, S, (k) => {
    // Wedge 0 is the cover itself at rest; each other mirror swings in from the edge it shares with the last.
    if (k === 0) return fold > 0.005 ? 1 : 0;
    return k % 2 ? clamp(fold * 2, 0, 1) : clamp(fold * 2 - 1, 0, 1);
  });
}

// The side the glass luma is read at, the folds it is read at, and the window drifts it is averaged over.
const LUMA_PX = 32;
export const LUMA_FOLDS = 9;
const LUMA_DRIFTS = [0, 3];

/**
 * The tile's mean luma, 0..1, at fold number i of LUMA_FOLDS evenly spaced from the cover to the full rosette. One
 * entry costs a few milliseconds, so a cover reads them one a frame.
 */
export function lumaEntry(scratch: (w: number, h: number) => OffscreenCanvas, g: KaleidoGlass, i: number): number {
  const n = LUMA_PX;
  const c = scratch(n, n).getContext("2d", { willReadFrequently: true });
  if (!c) return 0;
  const fold = i / (LUMA_FOLDS - 1);
  let sum = 0;
  for (const drift of LUMA_DRIFTS) {
    c.clearRect(0, 0, n, n);
    foldTile(c, g, 0, 0, n, fold, drift, 0, 0);
    const px = c.getImageData(0, 0, n, n).data;
    for (let k = 0; k < px.length; k += 4) sum += 0.2126 * px[k] + 0.7152 * px[k + 1] + 0.0722 * px[k + 2];
  }
  return sum / (255 * n * n * LUMA_DRIFTS.length);
}

/**
 * The cover in its tile on its shadow, folded by the motion; drawn over the closing rest so it never dims. `shade`
 * dims the tile by the beat's share of the fold.
 */
export function drawTile(c: LineCtx, st: MockStage, m: KaleidoMotion, g: KaleidoGlass, shade: number) {
  const hm = home(st.geo);
  shadow(c, hm, st.light === 1);
  c.save();
  c.beginPath();
  c.roundRect(hm.x, hm.y, hm.w, hm.h, hm.rad);
  c.clip();
  foldTile(c, g, hm.x, hm.y, hm.w, m.fold, m.drift, m.spin, m.rot[0] * 0.5);
  if (shade > 0) {
    c.globalAlpha = shade;
    c.fillStyle = "rgb(0,0,0)";
    c.fillRect(hm.x, hm.y, hm.w, hm.h);
    c.globalAlpha = 1;
  }
  c.restore();
}
