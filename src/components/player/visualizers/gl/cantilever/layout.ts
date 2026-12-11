/*
 * Cantilever's static layout, cast once per layout and theme: the haze behind, the ground slab, and the megastructures.
 * A structure is a core shaft with slab blocks threaded through it. Each block's run is measured against the words,
 * the controls, the cover and the queue, so it stops short of them, and the core steps sideways out from under a line
 * of words where its slot has the room.
 */

// -- Local Imports --
import { TAU, clamp, concrete, dRect, freeRect, grow, guards, mixRgb, offscreen, rgb, rng, tones, wash } from "../shared/concrete";

// -- Type Imports --
import type { Guards, Scratch, Tones } from "../shared/concrete";
import type { MockStage } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

export interface Block {
  by: number;
  bh: number;
  len: number;
  // +1 rides out to the right, -1 to the left.
  dir: number;
  // The room to the left and to the right of the core.
  lim: [number, number];
  // The block's centre, from the core's.
  off: number;
  bcv: OffscreenCanvas;
  // Windows that can light at night: x, y and the rise of the highs that turns each on.
  lit: [number, number, number][];
  band: number;
  // The ride and the position, eased.
  p: number;
  r: number;
}

export interface Structure {
  cw: number;
  cx: number;
  y: number;
  h: number;
  ccv: OffscreenCanvas;
  blocks: Block[];
  far: boolean;
}

export interface Site {
  G: Guards;
  light: boolean;
  T: Tones;
  back: OffscreenCanvas;
  ground: OffscreenCanvas;
  sts: Structure[];
  floor: number;
}

function structure(R: VisRect, depth: number, light: boolean, T: Tones, r: () => number, hold: VisRect[], words: VisRect[], dpr: number, scratch: Scratch): Structure {
  const far = depth > 0;
  const [x, y, w, h] = R;
  const cw = clamp(w * 0.3, 34, 96) * (far ? 0.7 : 1);
  // The core is moved sideways out from under a line of words, where its slot has the room.
  let cx = x + w / 2;
  for (const q of words) {
    if (q[1] + q[3] < y || q[0] - 10 > cx + cw / 2 || q[0] + q[2] + 10 < cx - cw / 2) continue;
    const l = q[0] - 10 - cw / 2;
    const r2 = q[0] + q[2] + 10 + cw / 2;
    const to = Math.abs(l - cx) < Math.abs(r2 - cx) ? l : r2;
    if (to > x + cw / 2 - 6 && to < x + w - cw / 2 + 6) cx = to;
  }
  const bh = clamp(h / 10, 32, 62) * (far ? 0.66 : 1);
  const gap = bh * (far ? 0.9 : 0.42);
  const n = Math.max(3, Math.floor((h * 0.78) / (bh + gap)));
  const fog = light ? [214, 218, 220] : [20, 24, 32];
  const tint = (c: number[]) => (far ? mixRgb(c, fog, 0.55) : c);
  const k = far ? 0.4 : 1;
  // The core, cast once.
  const [ccv, c] = offscreen(scratch, cw, h, dpr);
  concrete(c, 0, 0, cw, h, { base: tint(T.face), seed: 3 + depth, dir: "v", board: 8, light, k, stains: far ? 0.3 : 1.2 });
  const cg = c.createLinearGradient(0, 0, cw, 0);
  cg.addColorStop(0, light ? "rgba(255,255,255,0.3)" : "rgba(255,255,255,0.07)");
  cg.addColorStop(0.35, "rgba(0,0,0,0)");
  cg.addColorStop(1, light ? "rgba(40,46,70,0.4)" : "rgba(0,0,0,0.55)");
  c.fillStyle = cg;
  c.fillRect(0, 0, cw, h);

  const blocks: Block[] = [];
  for (let i = 0; i < n; i++) {
    const by = y + h * 0.06 + i * (bh + gap);
    // The block's run: from the nearest thing that must stay readable on its left to the nearest on its right.
    let lo = -1e4;
    let hi = 1e4;
    let cut = false;
    for (const q of hold) {
      if (q[1] > by + bh + 6 || q[1] + q[3] < by - 6) continue;
      if (q[0] >= cx) hi = Math.min(hi, q[0] - 14);
      else if (q[0] + q[2] <= cx) lo = Math.max(lo, q[0] + q[2] + 14);
      else cut = true;
    }
    if (cut || hi - lo < cw * 2) continue;
    const len = Math.min(clamp(w * (1.05 + r() * 0.5), 150, 520) * (far ? 0.62 : 1), (hi - lo) * 0.72);
    const ext = len * 0.3;
    const mid = clamp(cx, lo + len / 2, hi - len / 2);
    const lim: [number, number] = [Math.min(ext, mid - len / 2 - lo), Math.min(ext, hi - mid - len / 2)];
    let dir = i % 2 ? 1 : -1;
    if ((dir > 0 ? lim[1] : lim[0]) < 12) dir = -dir;
    const [bcv, b] = offscreen(scratch, len, bh, dpr);
    concrete(b, 0, 0, len, bh, { base: tint(i % 3 ? T.lit : T.face), seed: 20 + i + depth * 9, dir: "h", board: 6, light, k, stains: far ? 0.2 : 0.7 });
    // Two bands of deep-set windows, and a blank end bay.
    const lit: [number, number, number][] = [];
    for (let row = 0; row < 2; row++) {
      for (let wx = 14; wx < len - 26; wx += 11) {
        const wy = bh * (0.2 + row * 0.42);
        const on = !light && r() < 0.16;
        b.fillStyle = rgb(tint(on ? [255, 206, 130] : T.deep));
        b.fillRect(wx, wy, 7, bh * 0.22);
        b.fillStyle = light ? "rgba(255,255,255,0.5)" : "rgba(255,255,255,0.1)";
        b.fillRect(wx, wy + bh * 0.22, 7, 1);
        if (!light && !on && r() < 0.2) lit.push([wx, wy, r()]);
      }
    }
    b.fillStyle = light ? "rgba(40,46,70,0.45)" : "rgba(0,0,0,0.6)";
    b.fillRect(0, bh - 4, len, 4);
    b.fillRect(len - 5, 0, 5, bh);
    b.fillStyle = light ? "rgba(255,255,255,0.7)" : "rgba(255,255,255,0.14)";
    b.fillRect(0, 0, len, 1.5);
    const band = Math.min(23, Math.round((n - 1 - i) * (20 / Math.max(1, n - 1))));
    blocks.push({ by, bh, len, dir, lim, off: mid - cx, bcv, lit, band, p: 0, r: 0 });
  }
  return { cw, cx, y, h, ccv, blocks, far };
}

export function buildSite(st: MockStage, scratch: Scratch): Site {
  const { w: W, h: H, dpr } = st;
  const G = guards(st);
  const light = st.light === 1;
  const T = tones(light);
  const r = rng(29);
  const floor = Math.min(H, G.floor) - 10;
  const blocked = G.text.map((q) => grow(q, 14)).concat(G.ctrl.map((q) => grow(q, 10)), [grow(G.art, 18)], G.queue ? [G.queue] : []);
  const hold = G.text.concat(G.ctrl, [G.art], G.queue ? [G.queue] : []);
  const cap = G.center ? 240 : 420;
  const score = (w: number, h: number) => (w < 90 || h < 240 ? 0 : Math.min(w, cap) * Math.min(h, 700) * (h > w ? 1 : 0.5));
  const area: VisRect = [10, 24, W - 20, floor - 24];
  const fit = (q: VisRect): VisRect => {
    const w = Math.min(q[2], cap);
    const a = st.geo.cover[0] + st.geo.cover[2] / 2;
    return [G.center ? q[0] + (q[2] - w) / 2 : clamp(a - w / 2, q[0], q[0] + q[2] - w), q[1], w, floor - q[1]];
  };

  // Sky, a sun or moon lost in the haze, and far structures as flat shapes.
  const [back, b] = offscreen(scratch, W, H, dpr);
  const sky = b.createLinearGradient(0, 0, 0, floor);
  if (light) {
    sky.addColorStop(0, "#b9c0c6");
    sky.addColorStop(0.6, "#d6dadb");
    sky.addColorStop(1, "#e6e6e0");
  } else {
    sky.addColorStop(0, "#080a11");
    sky.addColorStop(0.55, "#171d2a");
    sky.addColorStop(1, rgb(mixRgb([52, 60, 76], st.palette[0], 0.22)));
  }
  b.fillStyle = sky;
  b.fillRect(0, 0, W, H);
  const sunX = W * (G.center ? 0.84 : 0.8);
  const sunY = H * 0.2;
  const sg = b.createRadialGradient(sunX, sunY, 0, sunX, sunY, H * 0.5);
  sg.addColorStop(0, light ? "rgba(255,250,236,0.95)" : "rgba(170,186,214,0.3)");
  sg.addColorStop(0.07, light ? "rgba(255,248,230,0.6)" : "rgba(150,170,200,0.14)");
  sg.addColorStop(1, "rgba(255,255,255,0)");
  b.fillStyle = sg;
  b.fillRect(0, 0, W, H);
  for (let i = 0; i < 9; i++) {
    const fx = r() * W;
    const fw = 30 + r() * 46;
    const fh = floor * (0.25 + r() * 0.4);
    const a = 0.1 + r() * 0.12;
    b.fillStyle = light ? `rgba(120,128,138,${a})` : `rgba(60,70,90,${a + 0.08})`;
    b.fillRect(fx, floor - fh, fw, fh);
    for (let j = 0; j < 3; j++) b.fillRect(fx - 30 - r() * 50, floor - fh * (0.3 + j * 0.25), fw + 60 + r() * 110, fh * 0.1);
  }
  // The ground slab under the controls.
  const [ground, g] = offscreen(scratch, W, H, dpr);
  concrete(g, 0, floor, W, H - floor, { base: light ? [204, 201, 194] : [26, 27, 32], seed: 6, dir: "h", board: 28, light, k: 0.5, stains: 0 });
  g.fillStyle = light ? "rgba(255,255,255,0.7)" : "rgba(255,255,255,0.12)";
  g.fillRect(0, floor, W, 1.5);
  // Lamp posts and figures along the ground line give the scale.
  for (let x = 30; x < W; x += 58 + r() * 40) {
    if (blocked.some((q) => dRect(x, floor - 8, q) < 6)) continue;
    g.fillStyle = light ? "#2a2c34" : "#06070a";
    if (r() < 0.5) {
      g.fillRect(x, floor - 16, 1.2, 16);
      g.fillRect(x - 2, floor - 16, 5, 1.6);
    } else {
      g.fillRect(x, floor - 6, 2, 6);
      g.beginPath();
      g.arc(x + 1, floor - 7.4, 1.3, 0, TAU);
      g.fill();
    }
  }
  wash(g, G.text, light ? [222, 224, 224] : [16, 19, 26], light ? 0.7 : 0.6);

  const sts: Structure[] = [];
  const first = freeRect(area, blocked, score);
  if (first) {
    const second = freeRect(area, blocked.concat([grow(first, 60)]), score);
    if (second && score(second[2], second[3]) > 0.3 * score(first[2], first[3])) {
      const q = fit(second);
      sts.push(structure([q[0], q[1] + q[3] * 0.22, q[2], q[3] * 0.78], 1, light, T, r, hold.concat([grow(fit(first), 40)]), G.text, dpr, scratch));
    }
    sts.push(structure(fit(first), 0, light, T, r, hold, G.text, dpr, scratch));
  }
  return { G, light, T, back, ground, sts, floor };
}
