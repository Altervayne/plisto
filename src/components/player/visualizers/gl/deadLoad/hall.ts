/*
 * Dead Load's static hall, drawn once per layout and theme: the board-formed wall with its pour lifts and roof shaft
 * of light, the floor apron, and the rigs. A rig stands in the largest free slot, or on a plain plinth that ends above
 * any words crossing its bay, so the block never falls behind a line of text. The block of each rig has its own layer.
 */

// -- Local Imports --
import { clamp, concrete, freeRect, grow, guards, meets, offscreen, rng, tones, wash } from "../shared/concrete";

// -- Type Imports --
import type { Ctx2D, Guards, Scratch, Tones } from "../shared/concrete";
import type { MockStage } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

export interface Rig {
  x: number;
  y: number;
  w: number;
  h: number;
  // Pylon width, beam depth and anvil step height.
  pw: number;
  bh: number;
  ah: number;
  // The block's size and the rig's centre line.
  rw: number;
  rh: number;
  cx: number;
  anvilTop: number;
  // The top of the block at rest.
  rest: number;
  bcv: OffscreenCanvas;
  // The winch position, 0 at the anvil to 1 at the beam.
  u: number;
}

export interface Slot {
  q: VisRect;
  band: number;
}

export interface Hall {
  G: Guards;
  light: boolean;
  T: Tones;
  wall: OffscreenCanvas;
  rigs: Rig[];
  slots: Slot[];
  floor: number;
  // The shaft of light from the roof slot: left edge, width and lean.
  shaft: [number, number, number];
}

const shadowOf = (light: boolean) => (light ? "rgba(44,50,72,0.4)" : "rgba(0,0,0,0.55)");
const lip = (light: boolean) => (light ? "rgba(255,255,255,0.5)" : "rgba(255,255,255,0.1)");

/** One rig: pylons, beam and anvil cast into the wall layer `g`, and the block on a layer of its own. */
function rigIn(R: VisRect, light: boolean, T: Tones, g: Ctx2D, big: boolean, scratch: Scratch, dpr: number, seed: { n: number }): Rig {
  const [x, y, w, h] = R;
  const pw = Math.max(16, w * 0.13);
  const bh = Math.max(22, h * 0.07);
  const ah = Math.max(20, h * 0.06);
  const rw = w * (big ? 0.6 : 0.54);
  const rh = Math.min(h * (big ? 0.36 : 0.3), rw * 1.35);
  const cx = x + w / 2;
  const anvilTop = y + h - ah * 2;
  const rest = y + bh + h * 0.05;
  for (const px of [x, x + w - pw]) {
    g.fillStyle = shadowOf(light);
    g.fillRect(px + 12, y + 14, pw, h - 14);
    concrete(g, px, y, pw, h, { base: T.face, seed: seed.n++, dir: "v", board: 9, light, ties: 0, stains: 1.4 });
    g.fillStyle = lip(light);
    g.fillRect(px, y, 1.5, h);
    g.fillStyle = light ? "rgba(30,34,50,0.35)" : "rgba(0,0,0,0.5)";
    g.fillRect(px + pw * 0.62, y, pw * 0.38, h);
  }
  g.fillStyle = shadowOf(light);
  g.fillRect(x + 4, y + bh, w + 8, 14);
  concrete(g, x - 8, y, w + 16, bh, { base: T.lit, seed: seed.n++, dir: "h", board: 8, light, stains: 0.4 });
  g.fillStyle = light ? "rgba(30,34,50,0.4)" : "rgba(0,0,0,0.6)";
  g.fillRect(x - 8, y + bh - 4, w + 16, 4);
  const aw = [w * 0.78, w * 0.62];
  for (let i = 0; i < 2; i++) {
    const ax = cx - aw[i] / 2;
    const ay = y + h - ah * (i + 1);
    concrete(g, ax, ay, aw[i], ah, { base: i ? T.lit : T.face, seed: seed.n++, dir: "h", board: 7, light, stains: 0.8 });
    g.fillStyle = light ? "rgba(255,255,255,0.6)" : "rgba(255,255,255,0.12)";
    g.fillRect(ax, ay, aw[i], 1.5);
    g.fillStyle = light ? "rgba(30,34,50,0.3)" : "rgba(0,0,0,0.5)";
    g.fillRect(ax + aw[i] * 0.8, ay, aw[i] * 0.2, ah);
  }
  // A ladder up one pylon and a figure on the anvil step give the block its size.
  g.strokeStyle = light ? "rgba(30,32,40,0.7)" : "rgba(0,0,0,0.85)";
  g.lineWidth = 1;
  const lx = x + pw * 0.2;
  g.beginPath();
  g.moveTo(lx, y + bh);
  g.lineTo(lx, y + h);
  g.moveTo(lx + 6, y + bh);
  g.lineTo(lx + 6, y + h);
  for (let ly = y + bh + 4; ly < y + h; ly += 5) {
    g.moveTo(lx, ly);
    g.lineTo(lx + 6, ly);
  }
  g.stroke();
  const fx = cx - aw[0] / 2 + 7;
  const fy = y + h - ah;
  g.fillStyle = light ? "#22242c" : "#050608";
  g.fillRect(fx - 1.6, fy - 9, 3.2, 9);
  g.beginPath();
  g.arc(fx, fy - 11, 1.9, 0, 7);
  g.fill();
  const [bcv, b] = offscreen(scratch, rw, rh, dpr);
  concrete(b, 0, 0, rw, rh, { base: light ? [190, 186, 177] : [74, 74, 76], seed: seed.n++, dir: "v", board: big ? 15 : 10, light, ties: big ? 46 : 34, stains: 1.2 });
  const sh = b.createLinearGradient(0, 0, rw, 0);
  sh.addColorStop(0, light ? "rgba(255,255,255,0.3)" : "rgba(255,240,210,0.16)");
  sh.addColorStop(0.3, "rgba(0,0,0,0)");
  sh.addColorStop(1, light ? "rgba(30,34,56,0.42)" : "rgba(0,0,0,0.6)");
  b.fillStyle = sh;
  b.fillRect(0, 0, rw, rh);
  b.fillStyle = light ? "rgba(30,34,50,0.5)" : "rgba(0,0,0,0.7)";
  b.fillRect(0, rh - 5, rw, 5);
  b.fillStyle = light ? "rgba(255,255,255,0.7)" : "rgba(255,255,255,0.2)";
  b.fillRect(0, 0, rw, 1.5);
  return { x, y, w, h, pw, bh, ah, rw, rh, cx, anvilTop, rest, bcv, u: 0.5 };
}

export function buildHall(st: MockStage, scratch: Scratch): Hall {
  const { w: W, h: H, dpr } = st;
  const light = st.light === 1;
  const G = guards(st);
  const T = tones(light);
  const r = rng(17);
  const seed = { n: 3 };
  const floor = Math.min(H, G.floor) - 12;
  const blocked = G.text.map((q) => grow(q, 16)).concat(G.ctrl.map((q) => grow(q, 10)), [grow(G.art, 22)], G.queue ? [G.queue] : []);
  const area: VisRect = [14, 48, W - 28, floor - 48];
  const cap = G.center ? 300 : 500;
  const score = (w: number, h: number) => (w < 96 || h < 220 ? 0 : Math.min(w, cap) * Math.min(h, 640) * (h > w ? 1 : 0.6));
  const fitted = (q: VisRect): VisRect => {
    const w = Math.min(q[2], cap);
    const anchor = st.geo.cover[0] + st.geo.cover[2] / 2;
    const x = G.center ? q[0] + (q[2] - w) / 2 : clamp(anchor - w / 2, q[0], q[0] + q[2] - w);
    return [x, q[1], w, q[3]];
  };
  const [wall, g] = offscreen(scratch, W + 24, H + 24, dpr);
  g.translate(12, 12);
  concrete(g, -12, -12, W + 24, H + 24, { base: T.face, seed: 5, dir: "h", board: 17, light, ties: 92, stains: 0.9 });
  // Pour lifts and the shaft of light from the roof slot.
  g.fillStyle = light ? "rgba(30,34,50,0.16)" : "rgba(0,0,0,0.35)";
  for (let y = 120; y < H; y += 150) g.fillRect(-12, y + r() * 14, W + 24, 2);
  const sx = W * 0.08;
  const sw = W * 0.34;
  const lean = H * 0.5;
  g.save();
  g.globalCompositeOperation = light ? "soft-light" : "lighter";
  const sg = g.createLinearGradient(0, 0, 0, H);
  sg.addColorStop(0, light ? "rgba(255,250,235,0.95)" : "rgba(255,226,180,0.3)");
  sg.addColorStop(1, light ? "rgba(255,250,235,0.5)" : "rgba(255,226,180,0.03)");
  g.fillStyle = sg;
  g.beginPath();
  g.moveTo(sx, -12);
  g.lineTo(sx + sw, -12);
  g.lineTo(sx + sw + lean, H + 12);
  g.lineTo(sx + lean - sw * 0.2, H + 12);
  g.closePath();
  g.fill();
  g.restore();
  const vg = g.createLinearGradient(0, 0, W, H);
  vg.addColorStop(0, "rgba(0,0,0,0)");
  vg.addColorStop(1, light ? "rgba(40,46,70,0.34)" : "rgba(0,0,0,0.6)");
  g.fillStyle = vg;
  g.fillRect(-12, -12, W + 24, H + 24);
  // The floor apron under the controls.
  concrete(g, -12, floor + 12, W + 24, H - floor, { base: light ? [206, 203, 196] : T.shade, seed: 9, dir: "h", board: 30, light, k: 0.5, stains: 0 });
  g.fillStyle = lip(light);
  g.fillRect(-12, floor + 12, W + 24, 1.5);

  // A rig stands on the floor, unless words cross its bay lower down: then it stands on a plain plinth.
  const rigs: Rig[] = [];
  const words = G.text.map((q) => grow(q, 16));
  const raise = (a: VisRect, big: boolean) => {
    let base = floor + 12;
    for (const q of words) if (q[0] < a[0] + a[2] + 8 && q[0] + q[2] > a[0] - 8 && q[1] > a[1] + 160) base = Math.min(base, q[1]);
    if (base < floor + 12) {
      g.fillStyle = shadowOf(light);
      g.fillRect(a[0] + 6, base + 10, a[2] + 8, floor + 2 - base);
      concrete(g, a[0] - 8, base, a[2] + 16, floor + 12 - base, { base: T.shade, seed: seed.n++, dir: "h", board: 26, light, k: 0.5, stains: 0 });
      g.fillStyle = lip(light);
      g.fillRect(a[0] - 8, base, a[2] + 16, 1.5);
    }
    rigs.push(rigIn([a[0], a[1], a[2], base - a[1]], light, T, g, big, scratch, dpr, seed));
  };
  const first = freeRect(area, blocked, score);
  if (first) {
    raise(fitted(first), !G.center);
    const second = freeRect(area, blocked.concat([grow(first, 30)]), score);
    if (G.center && second && score(second[2], second[3]) > 0.55 * score(first[2], first[3])) raise(fitted(second), false);
  }
  wash(g, G.text, light ? [214, 210, 202] : [26, 27, 31], light ? 0.75 : 0.7);

  // Clerestory slots under the roof, one per band, left out where words or the cover sit.
  const slots: Slot[] = [];
  const n = 24;
  const slotW = (W - 40) / n;
  for (let i = 0; i < n; i++) {
    const q: VisRect = [20 + i * slotW + 3, 14, slotW - 6, 20];
    if (!blocked.some((b) => meets(grow(q, 6), b))) slots.push({ q, band: i });
  }
  return { G, light, T, wall, rigs, slots, floor, shaft: [sx, sw, lean] };
}
