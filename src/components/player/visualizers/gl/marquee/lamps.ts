/*
 * The Marquee board in motion and as drawn. The title scrolls along the board; each letter rides the band under it,
 * bass in the middle, and each beat lifts the letters in a wave that starts at the middle and reaches the ends a
 * moment later. Lamps hold whole columns and rows with a short glide between, so the letters stay sharp. The rail
 * nearest the cover shows the bands, and a light runs out along it per beat.
 *
 * The lamps share one supply: the afterglow a hop leaves and the running light are paid for by every lit lamp, so a
 * beat moves the letters and does not brighten the board. Brightness follows the eased level.
 */

// -- Local Imports --
import { BOARD_HEAD, BOARD_RAIL } from "./board";
import { rasterStrip, stripAt } from "./strip";
import { hues } from "../shared/dots";
import { TAU, band, begin, clamp, ease, levelLight, mix, ramp, rgba } from "../shared/lines";

// -- Type Imports --
import type { Board } from "./board";
import type { Strip } from "./strip";
import type { LineCtx } from "../shared/lines";
import type { MockStage } from "../shared/mockStage";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

// Scroll in board columns a second, a hop's height and a band ride in rows, and the wave's delay per column.
const SCROLL_SPEED = 11;
const HOP = 2.6;
const RIDE = 1.5;
const WAVE_DELAY = 0.0042;
// Lamps are filled in batches by place along the board and by value.
const POS_BUCKETS = 8;
const VAL_BUCKETS = 4;

export interface MarqueeRun {
  cur: Strip | null;
  // The strip running out ahead of a new title.
  old: Strip | null;
  title: string | null;
  scroll: number;
  clock: number;
  glowMean: number;
  beats: { t: number; amp: number }[];
}

export const createMarqueeRun = (): MarqueeRun => ({ cur: null, old: null, title: null, scroll: 0, clock: 0, glowMean: 1, beats: [] });

/**
 * Takes a new title: it is rastered once, and enters at the end of the board, a blank stretch behind the old one,
 * which runs out ahead of it.
 */
export function setTitle(R: MarqueeRun, B: Board, words: string, scratch: (w: number, h: number) => OffscreenCanvas) {
  if (words === R.title) return;
  const next = rasterStrip(words, scratch);
  if (R.title !== null && R.cur) {
    next.at = Math.floor(R.scroll) + B.total + 6;
    R.old = R.cur;
  }
  R.cur = next;
  R.title = words;
}

export function stepMarquee(R: MarqueeRun, s: VisualSignal, dt: number, playing: boolean) {
  R.clock += dt;
  R.scroll += dt * (playing ? SCROLL_SPEED : SCROLL_SPEED * 0.35);
  if (playing && s.drive > 0 && s.beat > 0) {
    R.beats.push({ t: R.clock, amp: clamp(0.45 + 0.55 * s.beat, 0.45, 1) });
    if (R.beats.length > 4) R.beats.shift();
  }
}

/** How far a letter centred at board position s is lifted, in rows. */
function liftAt(R: MarqueeRun, B: Board, s: number, bands: ArrayLike<number>): number {
  const d = Math.abs(s - B.mid);
  let up = RIDE * band(bands, clamp(d / B.mid, 0, 1) * 23);
  for (const b of R.beats) {
    const t = R.clock - b.t - d * WAVE_DELAY;
    if (t > 0) up += HOP * b.amp * (t < 0.045 ? t / 0.045 : Math.exp(-(t - 0.045) / 0.15));
  }
  return Math.min(up, BOARD_HEAD + 2);
}

// Holds a whole row or column, with a short glide to the next.
const snap = (v: number) => {
  const i = Math.floor(v);
  const q = clamp((v - i - 0.3) / 0.4, 0, 1);
  return i + q * q * (3 - 2 * q);
};

// The light a lamp gives at a value, as it is drawn: its area by its strength, and its share of the soft copy.
const lampLight = (v: number) =>
  v < 0.06 ? 0 : (0.17 + 0.31 * v) * (0.17 + 0.31 * v) * (1.05 + 0.125 * (Math.min(VAL_BUCKETS - 1, Math.floor(v * VAL_BUCKETS)) + 1));

export function drawMarquee(ctx: LineCtx, B: Board, R: MarqueeRun, st: MockStage, s: VisualSignal, dt: number, glowCv: OffscreenCanvas) {
  const cur = R.cur;
  if (!cur) return;
  const light = st.light === 1;
  const { p, total, ups, cols, from } = B;

  // Each letter's lift, once per place along the board, taken at the letter's own centre so it moves as one piece.
  const base = Math.floor(R.scroll);
  const fx = snap(R.scroll) - base;
  if (R.old && base > cur.at) R.old = null;
  const old = R.old;
  for (let i = 0; i < total + 2; i++) {
    // Before the new strip's start the board still shows the old one, up to the blank stretch between them. The
    // last old letter that would be cut by it is left out whole.
    const U = base + i;
    const S = old && U < cur.at ? old : cur;
    const rel = U - S.at;
    const tc = ((rel % S.TW) + S.TW) % S.TW;
    const at = S.chrOf[tc] < 0 ? 0 : S.at + Math.floor(rel / S.TW) * S.TW + S.centre[S.chrOf[tc]];
    const blank = S === old && (S.chrOf[tc] < 0 ? U : at + 9) >= cur.at - 6;
    const ch = blank ? -1 : S.chrOf[tc];
    cols[i] = tc;
    from[i] = blank ? null : S.tape;
    ups[i] = ch < 0 ? 0 : snap(liftAt(R, B, at - R.scroll, s.bands));
  }
  const fade = Math.exp(-dt / 0.11);
  const lv = levelLight(s.level, 0.62);
  const last = R.beats[R.beats.length - 1];
  const run = last ? R.clock - last.t : 9;
  const runAmp = last ? last.amp : 0;
  const inks = hues(st.palette, light);
  const hot = light ? [20, 22, 30] : [255, 250, 240];
  const paths: Path2D[] = [];
  const off = new Path2D();
  let want = 0;
  let lit = 0;
  for (let i = 0; i < POS_BUCKETS * VAL_BUCKETS; i++) paths.push(new Path2D());
  const { lamps, mem, mid } = B;
  for (let n = 0; n < lamps.length; n++) {
    const q = lamps[n];
    let val = 0;
    let extra = 0;
    if (q.s >= 0) {
      if (q.v === BOARD_RAIL) {
        const d = Math.abs(q.s + 0.5 - mid);
        const e = (d - run * 150) / 5;
        val = 0.12 + 0.6 * Math.pow(band(s.bands, clamp(d / mid, 0, 1) * 23), 1.5);
        extra = runAmp * Math.exp(-e * e) * Math.exp(-run / 0.35);
      } else if (q.v < BOARD_RAIL - 1) {
        const fa = from[q.s];
        const fb = from[q.s + 1];
        const a = fa ? stripAt(fa, cols[q.s], q.v - BOARD_HEAD + ups[q.s]) : 0;
        const b = fb ? stripAt(fb, cols[q.s + 1], q.v - BOARD_HEAD + ups[q.s + 1]) : 0;
        val = a + (b - a) * fx;
      }
    }
    // The running light and the afterglow are not in what the board is owed: the other lamps pay for both.
    want += lampLight(clamp(val, 0, 1));
    val = mem[n] = Math.max(clamp(val + extra, 0, 1), mem[n] * fade);
    lit += lampLight(val);
    if (val < 0.06) {
      off.moveTo(q.x + p * 0.13, q.y);
      off.arc(q.x, q.y, p * 0.13, 0, TAU);
      continue;
    }
    const r = p * (0.17 + 0.31 * val);
    const pb = q.s < 0 ? 0 : Math.min(POS_BUCKETS - 1, Math.floor((q.s / total) * POS_BUCKETS));
    const path = paths[pb * VAL_BUCKETS + Math.min(VAL_BUCKETS - 1, Math.floor(val * VAL_BUCKETS))];
    path.moveTo(q.x + r, q.y);
    path.arc(q.x, q.y, r, 0, TAU);
  }

  // One supply for the board: when a hop leaves more afterglow than the board carries on average, every lamp gives a
  // little, so the light stays level through the beat.
  const glow = lit / Math.max(0.01, want);
  R.glowMean += (glow - R.glowMean) * ease(dt, 1.5);
  const share = clamp(R.glowMean / glow, 0.6, 1);

  begin(ctx, st);
  ctx.fillStyle = rgba(light ? [40, 44, 60] : [205, 210, 228], light ? 0.24 : 0.22);
  ctx.fill(off);
  const colOf = (i: number) => {
    const pb = Math.floor(i / VAL_BUCKETS);
    const vb = i % VAL_BUCKETS;
    return mix(ramp(inks, pb / (POS_BUCKETS - 1)), hot, light ? 0.08 * vb : 0.1 * vb);
  };
  // The light the lit lamps throw around the board: a soft copy under them.
  const gx = glowCv.getContext("2d");
  if (gx) {
    gx.setTransform(1 / 3, 0, 0, 1 / 3, 0, 0);
    gx.clearRect(0, 0, st.w, st.h);
    paths.forEach((path, i) => {
      gx.fillStyle = rgba(colOf(i), 1);
      gx.fill(path);
    });
    ctx.globalCompositeOperation = light ? "multiply" : "lighter";
    ctx.globalAlpha = (light ? 0.3 : 0.6) * lv * share;
    ctx.filter = `blur(${(p * 1.5).toFixed(1)}px)`;
    ctx.drawImage(glowCv, 0, 0, st.w, st.h);
    ctx.filter = "none";
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }
  paths.forEach((path, i) => {
    ctx.fillStyle = rgba(colOf(i), (0.5 + (0.5 * ((i % VAL_BUCKETS) + 1)) / VAL_BUCKETS) * (0.55 + 0.45 * lv) * share);
    ctx.fill(path);
  });
}
