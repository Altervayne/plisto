/*
 * The shared parts of the ring and orbit Classic scenes, in Canvas 2D and CSS pixels, read from the mock stage: the
 * three cover colours as these scenes' inks, the beat as a motion envelope and as a short list of recent beats, the
 * box a scene composes in, and the rest that quiets a scene under the words and the controls and feathers it off
 * outside the hero column and above the seek bar.
 *
 * The rest is ground colour only, so it is built once per `lineKey` on a scratch canvas and drawn last. The general
 * helpers (`clamp`, `ease`, `mix`, `rgba`, `ramp`, `band`, `levelLight`, `lineKey`) are the ones in lines.ts.
 */

// -- Local Imports --
import { clamp, ease, mix, rgba } from "./lines";

// -- Type Imports --
import type { LineCtx } from "./lines";
import type { MockGeo, MockRgb, MockStage } from "./mockStage";
import type { VisualSignal } from "../../../../../state/player/visualSignal";
import type { VisRect } from "../../../../../visRuntime/protocol";

/**
 * The three cover colours as inks for the theme: lifted on the dark ground, deepened on the light one. `light` mixes
 * the two, 0 dark and 1 light.
 */
export function ringInks(palette: readonly MockRgb[], light: number): MockRgb[] {
  return palette.map((c) => {
    const l = (c[0] + c[1] + c[2]) / 3;
    const up = c.map((v) => clamp(l + (v - l) * 1.25 + Math.max(0, 150 - l) * 0.7, 0, 255));
    const k = Math.min(1, 94 / Math.max(1, l));
    const ld = l * k;
    const down = c.map((v) => clamp(ld + (v * k - ld) * 1.55, 0, 255));
    return mix(up, down, light);
  });
}

export interface BeatFollow {
  pk: number;
  env: number;
}

export const beatFollow = (): BeatFollow => ({ pk: 0, env: 0 });

/**
 * Steps the beat as a motion envelope: a one-frame attack and a short release, sized by the beat and its weight.
 * Reads 0 under Calm, since both fields do.
 */
export function followBeat(s: BeatFollow, sig: Pick<VisualSignal, "beat" | "beatWeight">, dt: number, release = 0.24): number {
  s.pk = Math.max(s.pk * Math.exp(-dt / release), sig.beat > 0 ? Math.min(1.4, 0.4 + 0.6 * sig.beat) : 0, sig.beatWeight);
  s.env += (s.pk - s.env) * ease(dt, 0.025);
  return s.env;
}

export interface BeatMark {
  t: number;
  a: number;
}

/** Keeps the last four beats, for reactions that travel after the beat. */
export function keepBeats(list: BeatMark[], sig: Pick<VisualSignal, "beat">, t: number): BeatMark[] {
  if (sig.beat > 0) {
    list.push({ t, a: Math.min(1.4, 0.4 + 0.6 * sig.beat) });
    if (list.length > 4) list.shift();
  }
  return list;
}

export interface StageBox {
  x0: number;
  x1: number;
  w: number;
  floor: number;
  h: number;
}

/** The box a scene composes in: the hero column in the Player, the whole stage in ambient, down to the seek bar. */
export function stageBox(st: MockStage): StageBox {
  const m = st.geo.mask;
  const x0 = m ? m[0] : 0;
  const x1 = m ? m[0] + m[2] : st.w;
  return { x0, x1, w: x1 - x0, floor: st.geo.floor == null ? st.h * 0.85 : st.geo.floor, h: st.h };
}

/** Signed distance from a point to a rounded rect. */
export function sdRound(px: number, py: number, r: VisRect, rad: number): number {
  const qx = Math.abs(px - r[0] - r[2] / 2) - r[2] / 2 + rad;
  const qy = Math.abs(py - r[1] - r[3] / 2) - r[3] / 2 + rad;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad;
}

/**
 * The rects a scene rests under: every block of words, and in the corner place the cover tile joined to the words
 * beside it, so nothing shows in the gap between them.
 */
export function quietRects(geo: Pick<MockGeo, "hush" | "tile" | "place">): VisRect[] {
  const out = geo.hush.map((r): VisRect => [r[0], r[1], r[2], r[3]]);
  const t = geo.tile;
  if (geo.place !== "corner") return out;
  const near = out.find((r) => r[0] > t[0] && r[0] - (t[0] + t[2]) < 48 && r[1] < t[1] + t[3] && r[1] + r[3] > t[1]);
  if (!near) return out.concat([[t[0], t[1], t[2], t[3]]]);
  const x1 = near[0] + near[2];
  const y0 = Math.min(near[1], t[1]);
  const y1 = Math.max(near[1] + near[3], t[1] + t[3]);
  near[0] = t[0];
  near[2] = x1 - t[0];
  near[1] = y0;
  near[3] = y1 - y0;
  return out;
}

/**
 * A ground-coloured rest shaped to a rect: strength `k` over the whole rect, feathered off outside it in nested
 * rounded rects. A wide short rect rests as a stadium, a tall box as a soft-cornered pane.
 */
export function restRect(c: LineCtx, r: VisRect, g: readonly number[], k: number, spread = 10, feather = 40) {
  const steps = 14;
  let done = 0;
  c.fillStyle = rgba(g, 1);
  for (let i = 1; i <= steps; i++) {
    const u = i / steps;
    const want = k * u * u * (3 - 2 * u);
    const m = spread + feather * (1 - u);
    // Each ring adds only what the rings inside it have not laid yet.
    c.globalAlpha = clamp(1 - (1 - want) / (1 - done), 0, 1);
    done = want;
    c.beginPath();
    c.roundRect(r[0] - m, r[1] - m, r[2] + m * 2, r[3] + m * 2, Math.min(r[3] / 2, 64) + m);
    c.fill();
  }
  c.globalAlpha = 1;
}

/**
 * The closing rest at the stage size: a fade to the ground down to the seek bar and outside the hero column, then a
 * rest of strength `k` under the words and the corner tile, and a little less under the controls.
 */
export function restVeil(st: MockStage, scratch: (w: number, h: number) => OffscreenCanvas, k = 0.9): OffscreenCanvas {
  const cv = scratch(Math.max(2, Math.round(st.w * st.dpr)), Math.max(2, Math.round(st.h * st.dpr)));
  const c = cv.getContext("2d");
  if (!c) throw new Error("2d context unavailable");
  c.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
  const g = st.ground;
  const { mask: m, floor } = st.geo;
  if (floor != null) {
    const gr = c.createLinearGradient(0, floor - 44, 0, floor - 6);
    gr.addColorStop(0, rgba(g, 0));
    gr.addColorStop(1, rgba(g, 0.93));
    c.fillStyle = gr;
    c.fillRect(0, floor - 44, st.w, st.h - floor + 44);
  }
  if (m) {
    const fe = 44;
    const xl = m[0];
    const xr = m[0] + m[2];
    let gr = c.createLinearGradient(xl, 0, xl + fe, 0);
    gr.addColorStop(0, rgba(g, 1));
    gr.addColorStop(1, rgba(g, 0));
    c.fillStyle = gr;
    c.fillRect(0, 0, xl + fe, st.h);
    gr = c.createLinearGradient(xr - fe, 0, xr, 0);
    gr.addColorStop(0, rgba(g, 0));
    gr.addColorStop(1, rgba(g, 1));
    c.fillStyle = gr;
    c.fillRect(xr - fe, 0, st.w - xr + fe, st.h);
  }
  for (const r of quietRects(st.geo)) restRect(c, r, g, k);
  for (const q of st.geo.controls) restRect(c, q.rect, g, k * 0.92, 8, 30);
  return cv;
}
