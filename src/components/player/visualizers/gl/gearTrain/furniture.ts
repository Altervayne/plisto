/*
 * The Gear Train's fixed parts and small lights, drawn each frame: the sunray dial in the ring's bore, the great
 * wheel's arbor cap in the corner place, the beat's light on the bezel or the ruby, the jewel glints and clutch
 * sparks, the calm rests under the working parts and the bridge plate under the title.
 */

// -- Local Imports --
import { TAU, clampTo, disc, rgba, roundRect, screwAt, starGlint } from "./shapes";

// -- Type Imports --
import type { TrainLayout } from "./placement";
import type { Ctx2D, Rgb } from "./shapes";

const DIAL_STOPS = 48;
// The sunray dial's two lobes across the bore.
const DIAL_LOBE = Array.from({ length: DIAL_STOPS + 1 }, (_, i) => Math.pow(Math.abs(Math.cos((i / DIAL_STOPS) * Math.PI)), 6));
const CAP_SHEEN: [number, number][] = [
  [0, 0.7],
  [0.07, 0],
  [0.43, 0],
  [0.5, 0.45],
  [0.57, 0],
  [0.93, 0],
  [1, 0.7],
];

/** The dial in the ring's bore: only the segments beyond the cover show. The sunray brushing is fixed to the light. */
export function drawDial(ctx: Ctx2D, L: TrainLayout, light: boolean, rim: number) {
  const { hx, hy, bore } = L;
  const dg = ctx.createRadialGradient(hx, hy, bore * 0.6, hx, hy, bore);
  dg.addColorStop(0, light ? "rgb(226, 222, 212)" : "rgb(22, 23, 30)");
  dg.addColorStop(1, light ? "rgb(196, 190, 178)" : "rgb(8, 9, 13)");
  disc(ctx, hx, hy, bore + 1);
  ctx.fillStyle = dg;
  ctx.fill();
  const sg = ctx.createConicGradient(-2.36, hx, hy);
  const lo = light ? 0.16 : 0.07;
  for (let i = 0; i <= DIAL_STOPS; i++) {
    sg.addColorStop(i / DIAL_STOPS, `rgba(255, 246, 225, ${((i % 2 ? 0.02 : lo) + 0.22 * DIAL_LOBE[i]) * (0.6 + 0.6 * rim)})`);
  }
  ctx.fillStyle = sg;
  ctx.fill();
  ctx.strokeStyle = "rgba(214, 170, 90, 0.8)";
  for (let i = 0; i < 120; i++) {
    const a = (i * TAU) / 120;
    const q0 = bore - (i % 10 === 0 ? 13 : i % 2 === 0 ? 9 : 6);
    ctx.lineWidth = i % 10 === 0 ? 1.6 : 0.8;
    ctx.beginPath();
    ctx.moveTo(hx + Math.cos(a) * q0, hy + Math.sin(a) * q0);
    ctx.lineTo(hx + Math.cos(a) * (bore - 3), hy + Math.sin(a) * (bore - 3));
    ctx.stroke();
  }
}

const capRadius = (L: TrainLayout) => clampTo(L.N0 * L.mu * 0.15, 16, 40);

/**
 * The great wheel's arbor in the corner place: a turned steel cap held by three blued screws round a large ruby in
 * a gold chaton. It turns with the wheel; the sheen on it stays with the light.
 */
export function drawCap(ctx: Ctx2D, L: TrainLayout, shadow: OffscreenCanvas, th: number, shA: number, rim: number) {
  const { hx, hy } = L;
  const rc = capRadius(L);
  ctx.globalAlpha = shA * 0.8;
  ctx.drawImage(shadow, hx - rc * 1.25 + 3, hy - rc * 1.25 + 5, rc * 2.5, rc * 2.5);
  ctx.globalAlpha = 1;
  const g = ctx.createRadialGradient(hx - rc * 0.35, hy - rc * 0.4, rc * 0.1, hx, hy, rc);
  g.addColorStop(0, "#f4f7fa");
  g.addColorStop(0.45, "#a3acb7");
  g.addColorStop(0.85, "#5d6570");
  g.addColorStop(1, "#2a3038");
  disc(ctx, hx, hy, rc);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#1e2329";
  ctx.stroke();
  ctx.lineWidth = 0.6;
  for (let q = rc * 0.42, i = 0; q < rc - 1.5; q += 1.7, i++) {
    ctx.strokeStyle = i % 2 ? "rgba(255, 255, 255, 0.16)" : "rgba(0, 0, 0, 0.14)";
    disc(ctx, hx, hy, q);
    ctx.stroke();
  }
  const sg = ctx.createConicGradient(-2.36, hx, hy);
  for (const [p, a] of CAP_SHEEN) sg.addColorStop(p, `rgba(255, 250, 238, ${a * (0.5 + 0.5 * rim)})`);
  ctx.globalCompositeOperation = "lighter";
  ctx.beginPath();
  ctx.arc(hx, hy, rc - 1, 0, TAU);
  ctx.arc(hx, hy, rc * 0.42, 0, TAU, true);
  ctx.fillStyle = sg;
  ctx.fill("evenodd");
  ctx.globalCompositeOperation = "source-over";
  for (let i = 0; i < 3; i++) {
    const a = th + (i * TAU) / 3 + 0.5;
    screwAt(ctx, hx + Math.cos(a) * rc * 0.7, hy + Math.sin(a) * rc * 0.7, Math.max(2.4, rc * 0.13), a * 2);
  }
  const rj = rc * 0.28;
  disc(ctx, hx, hy, rj * 1.35);
  ctx.fillStyle = "#e9c873";
  ctx.fill();
  ctx.strokeStyle = "#5a3d14";
  ctx.lineWidth = 0.8;
  ctx.stroke();
  const jg = ctx.createRadialGradient(hx - rj * 0.35, hy - rj * 0.35, 0, hx, hy, rj);
  jg.addColorStop(0, "#ff9fb4");
  jg.addColorStop(0.45, "#c81d4c");
  jg.addColorStop(1, "#4d0a1f");
  disc(ctx, hx, hy, rj);
  ctx.fillStyle = jg;
  ctx.fill();
  disc(ctx, hx - rj * 0.35, hy - rj * 0.35, Math.max(0.8, rj * 0.2));
  ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
  ctx.fill();
}

/** The beat's light, added over the scene: a thin ring round the bore, or in the corner place the ruby and the cap's edge. */
export function drawBeatLight(ctx: Ctx2D, L: TrainLayout, k: number) {
  const { hx, hy } = L;
  if (L.corner) {
    const rc = capRadius(L);
    const a = Math.min(1, k);
    const g = ctx.createRadialGradient(hx, hy, 0, hx, hy, rc * 0.9);
    g.addColorStop(0, `rgba(255, 190, 200, ${a * 0.9})`);
    g.addColorStop(0.35, `rgba(255, 120, 140, ${a * 0.35})`);
    g.addColorStop(1, "rgba(255, 120, 140, 0)");
    ctx.globalAlpha = 1;
    ctx.fillStyle = g;
    disc(ctx, hx, hy, rc * 0.9);
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 226, 170, 1)";
    ctx.globalAlpha = a * 0.8;
    ctx.lineWidth = 1.6;
    disc(ctx, hx, hy, rc + 0.5);
    ctx.stroke();
  } else {
    ctx.strokeStyle = "rgb(255, 226, 170)";
    ctx.globalAlpha = Math.min(1, k);
    ctx.lineWidth = 2.2;
    disc(ctx, hx, hy, L.bore + 2.2);
    ctx.stroke();
    ctx.globalAlpha = Math.min(1, k * 0.3);
    ctx.lineWidth = 8;
    disc(ctx, hx, hy, L.bore + 3);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** The pinion jewels' glints and the clutch's sparks, each fading by dt. The caller sets the composite. */
export function drawSparkles(ctx: Ctx2D, L: TrainLayout, dt: number) {
  for (const g of L.front) {
    if (g.glint > 0.02) {
      starGlint(ctx, g.px, g.py, g.glint, 5 + 9 * g.glint);
      g.glint *= Math.exp(-dt / 0.17);
    } else g.glint = 0;
    if (g.spark > 0.02) {
      starGlint(ctx, g.px - Math.cos(g.a) * g.r, g.py - Math.sin(g.a) * g.r, g.spark, 6 + 12 * g.spark);
      g.spark *= Math.exp(-dt / 0.22);
    } else g.spark = 0;
  }
  ctx.globalAlpha = 1;
}

/** A calm rest under each working part: the front train keeps off it, the deep layers fade under it. */
export function drawRests(ctx: Ctx2D, L: TrainLayout, ground: Rgb) {
  const c0 = rgba(ground, 0.55);
  const c1 = rgba(ground, 0.35);
  const c2 = rgba(ground, 0);
  for (const r of L.keepOff) {
    ctx.save();
    ctx.translate(r[0] + r[2] / 2, r[1] + r[3] / 2);
    ctx.scale(r[2] * 0.62 + 24, r[3] * 0.8 + 20);
    const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    sg.addColorStop(0, c0);
    sg.addColorStop(0.65, c1);
    sg.addColorStop(1, c2);
    ctx.fillStyle = sg;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
}

/**
 * The bridge plate under the title: keeps the words readable and reads as part of the movement. Beside a corner
 * tile the left end is under the art, so both screws go to the right end.
 */
export function drawPlate(ctx: Ctx2D, L: TrainLayout, shadow: OffscreenCanvas, stripes: CanvasGradient, ground: Rgb, light: boolean, rim: number) {
  if (!L.plate) return;
  const [x, y, w, h] = L.plate;
  ctx.globalAlpha = light ? 0.25 : 0.5;
  ctx.drawImage(shadow, x - 14, y - 6, w + 28, h + 26);
  ctx.globalAlpha = 1;
  roundRect(ctx, x, y, w, h, 12);
  ctx.fillStyle = rgba(ground, 0.93);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = stripes;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = `rgba(206, 160, 78, ${0.55 + 0.35 * rim})`;
  ctx.stroke();
  roundRect(ctx, x + 2.5, y + 2.5, w - 5, h - 5, 10);
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = light ? "rgba(0, 0, 0, 0.12)" : "rgba(255, 255, 255, 0.07)";
  ctx.stroke();
  const spots: [number, number][] = L.corner
    ? [
        [x + w - 14, y + 16],
        [x + w - 14, y + h - 16],
      ]
    : [
        [x + 14, y + h / 2],
        [x + w - 14, y + h / 2],
      ];
  for (const [sx, sy] of spots) screwAt(ctx, sx, sy, 5, sx * 0.37);
}
