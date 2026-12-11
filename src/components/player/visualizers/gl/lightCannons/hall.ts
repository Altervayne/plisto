/*
 * Light Cannons' static hall, drawn once per layout and theme: the back wall with its pilasters, plinth and figure, the
 * cut floor slab, the roof slab bored through by painted shafts on a layer of its own so it can drop, and the washes
 * that keep words legible over the hall and the roof.
 */

// -- Local Imports --
import { TAU, concrete, freeRect, grow, guards, mixRgb, offscreen, rgb, rng, wash } from "../shared/concrete";
import { ROOF_TOP, layoutShafts, slabOf } from "./shafts";

// -- Type Imports --
import type { Ctx2D, Guards, Scratch } from "../shared/concrete";
import type { MockStage } from "../shared/mockStage";
import type { Shaft } from "./shafts";

export interface Hall {
  G: Guards;
  light: boolean;
  // The back wall and the floor slab, the roof slab, and the wash laid over the beams behind words.
  back: OffscreenCanvas;
  roof: OffscreenCanvas;
  veil: OffscreenCanvas;
  shafts: Shaft[];
  // The roof's top face and the thickness of the slab; its underside is at `yS`.
  y0: number;
  slab: number;
  yS: number;
  floor: number;
}

// A cut through poured concrete: the section fill, speckled with aggregate.
function section(c: Ctx2D, x: number, y: number, w: number, h: number, cut: readonly number[], seed: number, light: boolean) {
  c.fillStyle = rgb(cut);
  c.fillRect(x, y, w, h);
  const q = rng(seed);
  for (let i = 0; i < (w * h) / 60; i++) {
    c.fillStyle = light ? `rgba(60,62,72,${0.1 + q() * 0.3})` : `rgba(255,255,255,${0.015 + q() * 0.045})`;
    c.beginPath();
    c.arc(x + q() * w, y + q() * h, 0.5 + q() * 1.6, 0, TAU);
    c.fill();
  }
}

export function buildHall(st: MockStage, scratch: Scratch): Hall {
  const { w: W, h: H, dpr } = st;
  const light = st.light === 1;
  const G = guards(st);
  const r = rng(31);
  const amb = st.layout === "ambient";
  const y0 = ROOF_TOP;
  const slab = slabOf(G, H);
  const yS = y0 + slab;
  const floor = Math.min(H, G.floor) - 10;
  const wallTone = light ? [150, 148, 143] : [44, 45, 50];
  const line = light ? "#22242c" : "#6a6c74";
  const [back, b] = offscreen(scratch, W, H + 16, dpr);

  // Sky over the roof, then the back wall of the hall.
  b.fillStyle = light ? "#eef2f4" : "#1a2230";
  b.fillRect(0, 0, W, y0 + 4);
  concrete(b, 0, y0, W, floor - y0, { base: wallTone, seed: 12, dir: "h", board: 15, light, ties: 84, stains: 0.9 });
  const dg = b.createLinearGradient(0, yS, 0, floor);
  dg.addColorStop(0, light ? "rgba(30,34,50,0.42)" : "rgba(0,0,0,0.6)");
  dg.addColorStop(0.5, "rgba(0,0,0,0)");
  dg.addColorStop(1, light ? "rgba(30,34,50,0.22)" : "rgba(0,0,0,0.4)");
  b.fillStyle = dg;
  b.fillRect(0, yS, W, floor - yS);
  // Pilasters give the wall its bays.
  for (let x = 70; x < W; x += amb ? 190 : 150) {
    b.fillStyle = light ? "rgba(30,34,50,0.3)" : "rgba(0,0,0,0.5)";
    b.fillRect(x + 20, yS, 12, floor - yS);
    concrete(b, x, yS, 20, floor - yS, { base: wallTone.map((v) => v + (light ? 16 : 9)), seed: 40 + x, dir: "v", board: 6, light, stains: 0.5 });
  }
  // A plinth and a figure, where the floor is free.
  const hold = G.text.concat([G.art]).map((q) => grow(q, 20)).concat(G.queue ? [G.queue] : []);
  const spot = freeRect([20, floor - 70, W - 40, 70], hold, (w, h) => (h >= 60 ? Math.min(w, 220) : 0), 10);
  if (spot) {
    const px = spot[0] + 30;
    const pw = Math.min(150, spot[2] - 60);
    if (pw > 50) {
      b.fillStyle = light ? "rgba(30,34,50,0.35)" : "rgba(0,0,0,0.6)";
      b.fillRect(px + 10, floor - 30, pw, 30);
      concrete(b, px, floor - 38, pw, 38, { base: wallTone.map((v) => v + (light ? 30 : 16)), seed: 77, dir: "h", board: 7, light, stains: 0.6 });
      b.fillStyle = light ? "#1e2028" : "#040506";
      b.fillRect(px + pw + 16, floor - 10, 3.4, 10);
      b.beginPath();
      b.arc(px + pw + 17.7, floor - 12.2, 2.1, 0, TAU);
      b.fill();
    }
  }
  // The floor slab, cut: the same section fill as the roof. The aggregate is kept out from under the controls.
  const cut = light ? [208, 205, 198] : [13, 14, 17];
  section(b, 0, floor, W, H + 16 - floor, cut, 3, light);
  wash(b, G.ctrl, cut, 0.9, 12);
  b.fillStyle = line;
  b.fillRect(0, floor, W, 2);

  const shafts = layoutShafts(G, W, slab, floor, amb, st.palette, r);

  // The roof on its own layer, so it can drop.
  const [roof, c] = offscreen(scratch, W, slab + 16, dpr);
  section(c, 0, 0, W, slab, cut, 9, light);
  c.fillStyle = line;
  c.fillRect(0, 0, W, 2);
  c.fillRect(0, slab - 2, W, 2);
  c.fillStyle = light ? "rgba(30,34,50,0.3)" : "rgba(0,0,0,0.55)";
  c.fillRect(0, slab, W, 9);
  for (const s of shafts) {
    const path = (k = 1) => {
      c.beginPath();
      c.moveTo(s.x - s.wt * k, -1);
      c.lineTo(s.x + s.wt * k, -1);
      c.lineTo(s.foot + s.wb * k, slab + 10);
      c.lineTo(s.foot - s.wb * k, slab + 10);
      c.closePath();
    };
    c.save();
    c.globalCompositeOperation = "destination-out";
    path();
    c.fill();
    c.restore();
    // The painted throat: bright on the side the sun reaches, deep on the other.
    const tg = c.createLinearGradient(s.x - s.wb, 0, s.x + s.wb, 0);
    const hot = mixRgb(s.col, [255, 255, 255], light ? 0.25 : 0.1);
    const deep = s.col.map((v) => v * (light ? 0.55 : 0.3));
    tg.addColorStop(s.lean > 0 ? 0 : 1, rgb(deep));
    tg.addColorStop(s.lean > 0 ? 1 : 0, rgb(hot));
    c.save();
    path();
    c.clip();
    c.fillStyle = tg;
    c.fillRect(s.x - 200, 0, 400, slab);
    c.fillStyle = light ? "rgba(255,255,255,0.5)" : "rgba(255,255,255,0.25)";
    path(0.5);
    c.fill();
    c.restore();
    c.strokeStyle = line;
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(s.x - s.wt, 0);
    c.lineTo(s.foot - s.wb, slab);
    c.moveTo(s.x + s.wt, 0);
    c.lineTo(s.foot + s.wb, slab);
    c.stroke();
  }

  // The washes behind the words are cast once: one for the hall, drawn over the beams, one on the roof itself.
  const [veil, o] = offscreen(scratch, W, H, dpr);
  wash(o, G.text.filter((q) => q[1] + q[3] > yS), light ? [186, 184, 178] : [22, 23, 27], light ? 0.84 : 0.86, 22);
  c.save();
  c.translate(0, -y0);
  wash(c, G.text.filter((q) => q[1] < yS), light ? [222, 220, 214] : [13, 14, 17], 0.8, 10);
  c.restore();
  return { G, light, back, roof, veil, shafts, y0, slab, yS, floor };
}
