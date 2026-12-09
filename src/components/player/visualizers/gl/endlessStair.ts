/*
 * Endless Stair: a loop staircase in isometric projection that climbs forever, on a tower above a fog sea, drawn
 * with Canvas 2D through the canvas layer. Real light and dark looks.
 *
 * The loop: four flights around a rectangle, 8 + 8 + 3 + 3 steps plus four landings. In 3D the path is an open
 * spiral; its end sits K treads nearer the viewer and N risers higher than its start, and the riser is chosen so
 * both project to the same screen point. Columns are painted far to near, so the join reads as solid.
 *
 * Reactions: beat = one step for the procession, and the stair gives under it; level = how many walkers;
 * loudness = fog and sky brightness and the cover light; highHit = lantern glint; surge = the tower splits and a
 * mirrored second ring rises from the fog for a few beats. Every beat, hit and surge reaction is gated on a
 * nonzero drive, so under Calm the scene moves only with time, the level and the loudness.
 *
 * The cover is the light: a palette-tinted glow and rays falling through the fog. In the corner place the stair
 * keeps the anchor and the light hangs at the tile, its rays fanning down across the stage under the words; a
 * block of words away from the tile (the lyric box) gets a bank of fog in front of the stair. Walkers fade out
 * before they reach a control.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { stageRects } from "./stageRects";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { VisRect } from "../../../../visRuntime/protocol";

type Rgb = [number, number, number];
type Pt = [number, number];

/** One stair element: a tread or a landing, its centre and its top face, in tread units. */
interface Element {
  a: Pt;
  landing: boolean;
  q: [Pt, Pt, Pt, Pt];
  glow: number;
}

interface Walker {
  alpha: number;
  px: number;
  py: number;
  dir: number;
  glint: number;
}

interface Colors {
  topA: string;
  topB: string;
  topL: string;
  topAv: Rgb;
  topLv: Rgb;
  lit: string;
  shade: string;
  deep: string;
  lampV: Rgb;
  seam: string;
  nose: string;
  robe: string;
  robePale: string;
  rim: string;
  staff: string;
}

// Geometry in tread units. C0/S0 are the screen axes of one ground unit; z maps 1:1 to screen y.
const C0 = 0.835;
const S0 = 0.55;
const WID = 1.7;
const FL = [8, 8, 3, 3];
const K = FL[0] - FL[2];
const N = 4 + FL[0] + FL[1] + FL[2] + FL[3];
const RISE = (2 * S0 * K) / N;

// How far before a control a walker has faded out, in CSS pixels.
const CONTROL_CLEAR = 16;

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const scale = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
const css = (c: Rgb, a = 1) => `rgba(${c[0] | 0}, ${c[1] | 0}, ${c[2] | 0}, ${a})`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * The title block the stair's side decisions read: the hush rect nearest the visible art, so a lyric box over
 * the anchor is never taken for it. With no text, a line under the cover.
 */
function titleBlock(cover: VisRect, art: VisRect, hush: VisRect[]): VisRect {
  let best: VisRect = [cover[0], cover[1] + cover[3], cover[2], 0];
  let gap = Infinity;
  for (const r of hush) {
    const dx = Math.max(r[0] - art[0] - art[2], art[0] - r[0] - r[2], 0);
    const dy = Math.max(r[1] - art[1] - art[3], art[1] - r[1] - r[3], 0);
    const d = Math.hypot(dx, dy);
    if (d < gap) {
      gap = d;
      best = r;
    }
  }
  return best;
}

/** The programs Endless Stair compiles, for warming the shader cache ahead of the stage. */
export const ENDLESS_STAIR_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

export function createEndlessStair(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const x = layer.ctx;
  let w = 1;
  let h = 1;

  const A_LEN = WID + FL[0];
  const B_LEN = WID + FL[1];
  const C_LEN = WID + FL[2];
  const els: Element[] = [];
  const add = (cx: number, cy: number, hx: number, hy: number, landing: boolean) => {
    const z = els.length * RISE;
    const p = (px: number, py: number): Pt => [(px - py) * C0, (px + py) * S0 - z];
    els.push({
      a: p(cx, cy),
      landing,
      q: [p(cx - hx, cy - hy), p(cx + hx, cy - hy), p(cx + hx, cy + hy), p(cx - hx, cy + hy)],
      glow: 0,
    });
  };
  const HW = WID / 2;
  add(0, 0, HW, HW, true);
  for (let j = 1; j <= FL[0]; j++) add(HW + j - 0.5, 0, 0.5, HW, false);
  add(A_LEN, 0, HW, HW, true);
  for (let j = 1; j <= FL[1]; j++) add(A_LEN, HW + j - 0.5, HW, 0.5, false);
  add(A_LEN, B_LEN, HW, HW, true);
  for (let j = 1; j <= FL[2]; j++) add(A_LEN - HW - j + 0.5, B_LEN, 0.5, HW, false);
  add(A_LEN - C_LEN, B_LEN, HW, HW, true);
  for (let j = 1; j <= FL[3]; j++) add(A_LEN - C_LEN, B_LEN - HW - j + 0.5, HW, 0.5, false);

  // Paint order: the two far flights from the top corner outward, then the two near ones.
  const iB = 1 + FL[0];
  const iC = iB + 1 + FL[1];
  const iD = iC + 1 + FL[2];
  const order = [0];
  for (let i = 1; i < iB; i++) order.push(i);
  for (let i = N - 1; i > iD; i--) order.push(i);
  order.push(iB, iD);
  for (let i = iB + 1; i < iC; i++) order.push(i);
  for (let i = iD - 1; i > iC; i--) order.push(i);
  order.push(iC);
  const rank = new Array<number>(N);
  order.forEach((idx, r) => {
    rank[idx] = r;
  });

  let bx0 = 1e9;
  let bx1 = -1e9;
  let by0 = 1e9;
  let by1 = -1e9;
  for (const e of els) {
    for (const c of e.q) {
      bx0 = Math.min(bx0, c[0]);
      bx1 = Math.max(bx1, c[0]);
      by0 = Math.min(by0, c[1]);
      by1 = Math.max(by1, c[1]);
    }
  }
  const BCX = (bx0 + bx1) / 2;
  const BCY = (by0 + by1) / 2;
  const BW = bx1 - bx0;

  // Walkers: one slot every two elements, switched on in an order that keeps the line spread out.
  const SLOTS = N / 2;
  const PERM = [0, 6, 3, 9, 12, 1, 7, 4, 10, 2, 8, 5, 11];
  const slotRank = new Array<number>(SLOTS);
  PERM.forEach((s, r) => {
    slotRank[s] = r;
  });
  const walkers: Walker[] = [];
  for (let s = 0; s < SLOTS; s++) walkers.push({ alpha: slotRank[s] < 4 ? 1 : 0, px: 0, py: 0, dir: 1, glint: 0 });
  const buckets: number[][] = els.map(() => []);

  // Seeded scatter for stars, fog banks and far towers.
  let seed = 91;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const stars: [number, number, number, number][] = [];
  for (let i = 0; i < 70; i++) stars.push([rnd(), rnd() * 0.6, 0.4 + rnd() * 0.9, rnd() * 6.28]);
  const banks: { u: number; row: number; r: number; v: number; a: number; front: boolean }[] = [];
  for (let i = 0; i < 26; i++) {
    banks.push({
      u: rnd(),
      row: rnd(),
      r: 0.16 + rnd() * 0.22,
      v: (0.004 + rnd() * 0.01) * (rnd() < 0.5 ? -1 : 1),
      a: 0.25 + rnd() * 0.35,
      front: i % 3 === 0,
    });
  }
  // Far stair-towers: [x across the stage, height, scale against the main stair].
  const towers = [
    [0.04, 0.95, 0.34],
    [0.2, 0.55, 0.2],
    [0.34, 0.3, 0.13],
    [0.68, 0.4, 0.15],
    [0.83, 0.75, 0.24],
    [0.97, 1.0, 0.3],
  ];

  // Scene state. The eased values seed from the first frame, so a still reads its own signal.
  let seeded = false;
  let stepPos = 0;
  let stepFrom = 0;
  let stepT = 9;
  let stepAmp = 0;
  let stepping = false;
  let give = 0;
  let loud = 0.4;
  let fold = 0;
  let foldBeats = 0;
  let foldClock = 0;
  let glint = 0;
  let hitSeq = 0;
  let hitArmed = true;
  let controls: VisRect[] = [];

  function poly(pts: number[]) {
    x.beginPath();
    x.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) x.lineTo(pts[i], pts[i + 1]);
    x.closePath();
  }

  function face(x0: number, y0: number, x1: number, y1: number, dep: number, top: string, deep: string, S: number) {
    const yt = Math.min(y0, y1);
    const g = x.createLinearGradient(0, yt, 0, yt + 6.5 * S);
    g.addColorStop(0, top);
    g.addColorStop(1, deep);
    x.fillStyle = g;
    poly([x0, y0, x1, y1, x1, y1 + dep, x0, y0 + dep]);
    x.fill();
  }

  function column(e: Element, idx: number, ox: number, oy: number, S: number, m: number, dep: number, C: Colors) {
    const q = e.q;
    const X = (i: number) => ox + q[i][0] * S * m;
    const Y = (i: number) => oy + q[i][1] * S;
    // The face that ends up on the left takes the light.
    face(X(1), Y(1), X(2), Y(2), dep, m > 0 ? C.shade : C.lit, C.deep, S);
    face(X(3), Y(3), X(2), Y(2), dep, m > 0 ? C.lit : C.shade, C.deep, S);
    let top = e.landing ? C.topL : idx % 2 ? C.topA : C.topB;
    if (e.glow > 0.01) top = css(mix(e.landing ? C.topLv : C.topAv, C.lampV, Math.min(0.6, e.glow * 0.6)));
    x.fillStyle = top;
    poly([X(0), Y(0), X(1), Y(1), X(2), Y(2), X(3), Y(3)]);
    x.fill();
    x.lineWidth = 1;
    x.strokeStyle = C.seam;
    x.beginPath();
    x.moveTo(X(3), Y(3));
    x.lineTo(X(0), Y(0));
    x.lineTo(X(1), Y(1));
    x.stroke();
    x.strokeStyle = C.nose;
    x.beginPath();
    x.moveTo(X(1), Y(1));
    x.lineTo(X(2), Y(2));
    x.lineTo(X(3), Y(3));
    x.stroke();
  }

  /** 1 for a walker clear of every control, falling to 0 as its figure and lantern reach one. */
  function clearance(px: number, py: number, S: number): number {
    let k = 1;
    const x0 = px - 0.9 * S;
    const x1 = px + 0.9 * S;
    const y0 = py - 2.2 * S;
    const y1 = py + 0.15 * S;
    for (const r of controls) {
      const dx = Math.max(r[0] - x1, x0 - r[0] - r[2], 0);
      const dy = Math.max(r[1] - y1, y0 - r[1] - r[3], 0);
      k = Math.min(k, smooth(0, CONTROL_CLEAR, Math.hypot(dx, dy)));
    }
    return k;
  }

  function walker(
    wk: Walker,
    s: number,
    ox: number,
    oy: number,
    S: number,
    m: number,
    hop: number,
    squash: number,
    C: Colors,
    ghost: boolean,
  ) {
    const px = ox + wk.px * S * m;
    const py = oy + wk.py * S;
    const d = wk.dir * m;
    const al = wk.alpha * (ghost ? 0.8 : 1) * clearance(px, py - hop, S);
    if (al < 0.005) return;
    const H = 1.3 * S;
    x.globalAlpha = al * 0.3;
    x.fillStyle = "#000";
    x.beginPath();
    x.ellipse(px, py, 0.3 * S, 0.12 * S, 0, 0, 6.2832);
    x.fill();
    x.save();
    x.translate(px, py - hop);
    x.scale(1, squash);
    x.globalAlpha = al;
    // Staff behind the robe.
    x.strokeStyle = C.staff;
    x.lineWidth = Math.max(1, S * 0.035);
    x.beginPath();
    x.moveTo(d * 0.3 * S, -0.02 * S);
    x.lineTo(d * 0.36 * S, -1.12 * H);
    x.stroke();
    // Robe and hood.
    x.fillStyle = s === 0 ? C.robePale : C.robe;
    x.beginPath();
    x.moveTo(-0.27 * S, 0);
    x.bezierCurveTo(-0.22 * S, -0.5 * H, -0.15 * S, -0.78 * H, -0.12 * S, -0.9 * H);
    x.arc(0, -0.9 * H, 0.12 * S, Math.PI, 0);
    x.bezierCurveTo(0.15 * S, -0.78 * H, 0.22 * S, -0.5 * H, 0.27 * S, 0);
    x.quadraticCurveTo(0, 0.12 * S, -0.27 * S, 0);
    x.fill();
    x.strokeStyle = C.rim;
    x.lineWidth = 1;
    x.beginPath();
    x.moveTo(-0.27 * S, 0);
    x.bezierCurveTo(-0.22 * S, -0.5 * H, -0.15 * S, -0.78 * H, -0.12 * S, -0.9 * H);
    x.arc(0, -0.9 * H, 0.12 * S, Math.PI, Math.PI * 1.45);
    x.stroke();
    // Lantern: a small core and a soft glow, both sized by the glint.
    const lx = d * 0.43 * S;
    const ly = -0.98 * H;
    const g = wk.glint;
    x.strokeStyle = C.staff;
    x.beginPath();
    x.moveTo(d * 0.36 * S, -1.12 * H);
    x.lineTo(lx, ly);
    x.stroke();
    const r = S * (0.42 + 0.55 * g);
    const gr = x.createRadialGradient(lx, ly, 0, lx, ly, r);
    gr.addColorStop(0, css(C.lampV, 0.5 + 0.45 * g));
    gr.addColorStop(0.35, css(C.lampV, 0.16 + 0.2 * g));
    gr.addColorStop(1, css(C.lampV, 0));
    x.fillStyle = gr;
    x.beginPath();
    x.arc(lx, ly, r, 0, 6.2832);
    x.fill();
    x.fillStyle = css(mix(C.lampV, [255, 255, 255], 0.5 + 0.5 * g));
    x.beginPath();
    x.arc(lx, ly, S * (0.055 + 0.05 * g), 0, 6.2832);
    x.fill();
    x.restore();
    x.globalAlpha = 1;
  }

  function ring(ox: number, oy: number, S: number, m: number, dep: number, C: Colors, hop: number, squash: number, ghost: boolean) {
    for (const idx of order) {
      column(els[idx], idx, ox, oy, S, m, dep, C);
      const b = buckets[idx];
      for (let i = 0; i < b.length; i++) walker(walkers[b[i]], b[i], ox, oy, S, m, hop, squash, C, ghost);
    }
  }

  function fogBanks(front: boolean, fy: number, S: number, fogV: Rgb, t: number) {
    for (const b of banks) {
      if (b.front !== front) continue;
      const u = ((((b.u + b.v * t) % 1.3) + 1.3) % 1.3) - 0.15;
      const cx = u * w;
      const cy = fy + (front ? 0.6 + b.row * 3.2 : -1.6 + b.row * 3.4) * S;
      const r = b.r * w;
      x.save();
      x.translate(cx, cy);
      x.scale(1, 0.2);
      const g = x.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, css(fogV, b.a));
      g.addColorStop(1, css(fogV, 0));
      x.fillStyle = g;
      x.beginPath();
      x.arc(0, 0, r, 0, 6.2832);
      x.fill();
      x.restore();
    }
  }

  return {
    mode: "image",
    bloom: 0,
    exposure: 1,
    inkGain: 1,
    trail: null,
    // The scene paints its own vignette.
    vignette: 0,
    draw(f: Frame) {
      layer.begin();
      const rects = stageRects(kit.geo, kit.size);
      w = rects.width;
      h = rects.height;
      controls = rects.controls.map((c) => c.rect);
      const sig = f.sig;
      const dt = f.dt;
      const t = f.t;
      const L = f.light ? 1 : 0;
      const live = f.playing && sig.drive > 0;

      // Walker count from level; each slot fades in and out.
      const want = Math.round(3 + 10 * smooth(0.12, 0.92, sig.level));
      if (!seeded) {
        seeded = true;
        loud = sig.loudness;
        for (let s = 0; s < SLOTS; s++) walkers[s].alpha = slotRank[s] < want ? 1 : 0;
      }

      // Envelopes. The large areas follow loudness, eased once more.
      loud += (sig.loudness - loud) * (1 - Math.exp(-dt / 0.35));
      glint = Math.max(glint * Math.exp(-dt / 0.14), live ? Math.min(1, sig.highHit) : 0);
      if (live && sig.highHit > 0.4 && hitArmed) {
        hitSeq++;
        hitArmed = false;
      } else if (sig.highHit < 0.15) hitArmed = true;

      // The drop: hold the fold for a few beats, with a time cap.
      if (live && sig.surge > 0.2) {
        foldBeats = 6;
        foldClock = 6;
      }
      if (foldClock > 0) foldClock -= dt;
      const foldOn = live && foldBeats > 0 && foldClock > 0;
      fold += ((foldOn ? 1 : 0) - fold) * (1 - Math.exp(-dt / 0.38));

      // The procession: one eased step per beat, or a slow glide when calm or paused.
      const beat = live && sig.beat > 0;
      if (beat) {
        stepFrom = stepping ? Math.round(stepFrom + 1) : Math.floor(stepPos);
        stepT = 0;
        stepping = true;
        stepAmp = 0.6 + 0.4 * Math.min(1, sig.beatWeight || sig.beat);
        if (foldBeats > 0) foldBeats--;
        give = Math.max(give, stepAmp);
      }
      let hop = 0;
      let squash = 1;
      if (live && stepping) {
        stepT += dt;
        const p = Math.min(1, stepT / 0.17);
        const e = 1 - (1 - p) * (1 - p) * (1 - p);
        stepPos = stepFrom + e;
        hop = Math.sin(Math.PI * p) * 0.3 * stepAmp;
        if (p >= 1) squash = 1 - 0.09 * stepAmp * Math.exp(-(stepT - 0.17) / 0.07) * Math.cos((stepT - 0.17) * 30);
      } else {
        stepping = false;
        stepPos += dt * 0.2;
        hop = Math.abs(Math.sin(Math.PI * stepPos)) * 0.06;
      }
      if (stepPos >= N && !stepping) stepPos -= N;
      if (stepping && stepFrom >= N) {
        stepFrom -= N;
        stepPos -= N;
      }

      for (const b of buckets) b.length = 0;
      for (let s = 0; s < SLOTS; s++) {
        const wk = walkers[s];
        wk.alpha += ((slotRank[s] < want ? 1 : 0) - wk.alpha) * (1 - Math.exp(-dt / 0.6));
        if (wk.alpha < 0.02) continue;
        const u = (((s * 2 + stepPos) % N) + N) % N;
        const i0 = Math.floor(u) % N;
        const i1 = (i0 + 1) % N;
        const fr = u - Math.floor(u);
        const a0 = els[i0].a;
        const a1 = els[i1].a;
        wk.px = a0[0] + (a1[0] - a0[0]) * fr;
        wk.py = a0[1] + (a1[1] - a0[1]) * fr;
        wk.dir = a1[0] >= a0[0] ? 1 : -1;
        wk.glint = glint * (0.55 + 0.45 * Math.sin(s * 2.4 + hitSeq * 1.7));
        buckets[rank[i1] > rank[i0] ? i1 : i0].push(s);
        if (beat) els[i1].glow = Math.max(els[i1].glow, stepAmp * wk.alpha);
      }
      for (const e of els) e.glow *= Math.exp(-dt / 0.24);
      give *= Math.exp(-dt / 0.2);

      // Placement: the ring sits behind the cover, its long arm away from the title.
      const cv = rects.cover;
      const tx = titleBlock(cv, rects.tile ?? cv, rects.hush);
      const ccx = cv[0] + cv[2] / 2;
      const ccy = cv[1] + cv[3] / 2;
      const beside = tx[0] > cv[0] + cv[2] * 0.9;
      const m = tx[0] + tx[2] < cv[0] ? 1 : -1;
      let S = cv[2] * 0.16;
      S = Math.min(S, (2 * Math.max(120, Math.min(ccx, w - ccx))) / (BW - 1));
      if (beside) S = Math.min(S, (tx[0] - ccx) / 5.4);
      S = Math.max(14, S);
      const ox = ccx - BCX * S * m;
      let oy = ccy - 1.0 * S - BCY * S;
      oy = Math.max(oy, 8 + 1.8 * S - by0 * S);
      const lift = fold * 1.7 * S;
      const fy = oy + (by1 + 2.2 + 4.2 * fold) * S;

      // Palette-led colours for both looks.
      const pal = f.palette;
      const p0: Rgb = [pal[0] * 255, pal[1] * 255, pal[2] * 255];
      const p1: Rgb = [pal[3] * 255, pal[4] * 255, pal[5] * 255];
      const p2: Rgb = [pal[6] * 255, pal[7] * 255, pal[8] * 255];
      const k = 0.55 + 0.6 * loud;
      const skyTop = mix(mix([7, 9, 20], p1, 0.05), mix([196, 208, 226], p1, 0.08), L);
      const skyLow = mix(
        scale(mix([30, 36, 62], p1, 0.18), 0.7 + 0.5 * loud),
        mix([232, 226, 220], p0, 0.1 + 0.08 * loud),
        L,
      );
      const fogV = mix(scale(mix([78, 88, 128], p1, 0.22), k), mix(mix([206, 204, 214], [255, 250, 240], loud), p0, 0.06), L);
      const stone = mix(mix([186, 190, 208], p2, 0.08), mix([246, 241, 232], p2, 0.05), L);
      const litV = mix(mix([112, 118, 148], p1, 0.1), mix([214, 205, 194], p0, 0.06), L);
      const shadeV = mix(mix([44, 48, 74], p1, 0.1), mix([150, 143, 156], p1, 0.06), L);
      const deepV = mix([8, 9, 20], mix(fogV, [120, 112, 130], 0.35), L);
      const lampV = mix(mix([255, 196, 120], p0, 0.35), mix([255, 150, 60], p0, 0.3), L);
      const robeV = mix(mix([20, 21, 34], p1, 0.14), mix([52, 46, 60], p1, 0.16), L);
      const C: Colors = {
        topA: css(stone),
        topB: css(scale(stone, 0.955)),
        topL: css(mix(stone, [255, 255, 255], 0.12)),
        topAv: stone,
        topLv: mix(stone, [255, 255, 255], 0.12),
        lit: css(litV),
        shade: css(shadeV),
        deep: css(deepV),
        lampV,
        seam: css(deepV, 0.22),
        nose: css(mix(stone, [255, 255, 255], 0.5), 0.55),
        robe: css(robeV),
        robePale: css(mix(stone, robeV, 0.25)),
        rim: css(mix(stone, [255, 255, 255], 0.3), 0.55),
        staff: css(mix(robeV, stone, 0.25)),
      };

      // Sky.
      let g = x.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, css(skyTop));
      g.addColorStop(clamp(fy / h, 0.2, 0.95), css(skyLow));
      g.addColorStop(1, css(mix(skyLow, fogV, 0.6)));
      x.fillStyle = g;
      x.fillRect(0, 0, w, h);

      if (L < 0.95) {
        x.fillStyle = "#dfe4ff";
        for (const s of stars) {
          x.globalAlpha = (1 - L) * (0.25 + 0.3 * Math.sin(t * 0.4 * s[2] + s[3]) ** 2);
          x.fillRect(s[0] * w, s[1] * h, s[2], s[2]);
        }
        x.globalAlpha = 1;
      }

      // The cover is the light: a palette-tinted glow around the tile and rays falling from it into the fog.
      // In the corner place it hangs at the tile, low in the top-left sky, and its rays fan down to the right
      // across the stage, under the words beside it, while the stair keeps the middle.
      const lightV = mix(mix(p0, [255, 236, 200], 0.45), mix(p0, [255, 244, 220], 0.55), L);
      const tl = rects.tile;
      const corner = rects.place === "corner" && tl !== null;
      const lx = corner ? tl[0] + tl[2] / 2 : ccx;
      const ly = corner ? tl[1] + tl[3] / 2 : ccy;
      const R = corner ? Math.max(tl[2], tl[3]) * 1.25 : Math.max(cv[2], cv[3]);
      const fan = corner ? [0.15, 0.3] : [0.18, 0.64];
      x.save();
      x.globalCompositeOperation = L > 0.5 ? "source-over" : "lighter";
      g = x.createRadialGradient(lx, ly, R * 0.3, lx, ly, R * (1.6 + 0.6 * loud));
      g.addColorStop(0, css(lightV, (0.16 + 0.16 * loud) * (1 + L)));
      g.addColorStop(1, css(lightV, 0));
      x.fillStyle = g;
      x.fillRect(0, 0, w, h);
      for (let i = 0; i < 9; i++) {
        const a = Math.PI * (fan[0] + (fan[1] * (i + 0.5)) / 9) + 0.04 * Math.sin(t * 0.07 + i * 1.7);
        const len = (corner ? Math.hypot(w, h) * 0.75 : h) * (0.9 + 0.3 * Math.sin(i * 2.3));
        const spread = 0.022 + 0.012 * ((i * 5) % 3);
        const rg = x.createLinearGradient(lx, ly, lx + Math.cos(a) * len, ly + Math.sin(a) * len);
        const ra = (0.07 + 0.1 * loud) * (0.6 + 0.4 * Math.sin(i * 3.1 + t * 0.21)) * (1 - 0.4 * L);
        rg.addColorStop(0, css(lightV, ra));
        rg.addColorStop(1, css(lightV, 0));
        x.fillStyle = rg;
        x.beginPath();
        x.moveTo(lx, ly);
        x.lineTo(lx + Math.cos(a - spread) * len, ly + Math.sin(a - spread) * len);
        x.lineTo(lx + Math.cos(a + spread) * len, ly + Math.sin(a + spread) * len);
        x.closePath();
        x.fill();
      }
      x.restore();

      // Far stair-towers: small copies of the stair with the same procession, sunk in the haze.
      for (const tw of towers) {
        const S2 = S * tw[2];
        const cx = tw[0] * w;
        const top = fy - (2.4 + tw[1] * 5.5) * S;
        ring(cx - BCX * S2, top - by0 * S2, S2, tw[0] < 0.5 ? 1 : -1, fy - top + 2 * S, C, hop * S2, squash, true);
      }
      g = x.createLinearGradient(0, fy - 12 * S, 0, fy);
      g.addColorStop(0, css(skyLow, 0));
      g.addColorStop(0.5, css(skyLow, 0.45));
      g.addColorStop(1, css(skyLow, 0.75));
      x.fillStyle = g;
      x.fillRect(0, fy - 12 * S, w, h);

      // Fog behind the tower.
      g = x.createLinearGradient(0, fy - 4.5 * S, 0, fy + 1.5 * S);
      g.addColorStop(0, css(fogV, 0));
      g.addColorStop(1, css(fogV, 0.85));
      x.fillStyle = g;
      x.fillRect(0, fy - 4.5 * S, w, h - fy + 4.5 * S);
      fogBanks(false, fy, S, fogV, t);

      // The second ring: mirrored, buried in the fog until the fold lifts it.
      if (fold > 0.01) {
        const ox2 = ccx + BCX * S * m;
        const oy2 = oy + (5.4 + 9 * (1 - fold) * (1 - fold)) * S;
        ring(ox2, oy2, S, -m, 30 * S, C, hop * S, squash, true);
        x.fillStyle = css(fogV, 0.28);
        x.fillRect(0, oy2 + by0 * S - 2 * S, w, h);
      }

      // The stair. Its walls run down into the fog until the fold cuts them short.
      const dep = (3.2 + 15 * (1 - fold) * (1 - fold)) * S;
      ring(ox, oy - lift + give * RISE * S * 1.6, S, m, dep, C, hop * S, squash, false);

      // Fog in front.
      g = x.createLinearGradient(0, fy - 0.6 * S, 0, fy + 3.2 * S);
      g.addColorStop(0, css(fogV, 0));
      g.addColorStop(1, css(fogV, 1));
      x.fillStyle = g;
      x.fillRect(0, fy - 0.6 * S, w, h - fy + 0.6 * S);
      fogBanks(true, fy, S, fogV, t);

      // A block of words standing away from the tile (the lyric box) gets a bank of fog drifting in front of the
      // stair, so the lines read on the fog instead of on the steps.
      if (corner) {
        for (const r of rects.hush) {
          if (Math.max(r[0] - tl[0] - tl[2], r[1] - tl[1] - tl[3]) < 40) continue;
          const bx = r[0] + r[2] / 2 + Math.sin(t * 0.05) * r[2] * 0.03;
          const by = r[1] + r[3] / 2;
          const br = r[2] * 0.62;
          x.save();
          x.translate(bx, by);
          x.scale(1, Math.min(1, (r[3] + 220) / (r[2] * 1.24)));
          g = x.createRadialGradient(0, 0, br * 0.25, 0, 0, br);
          g.addColorStop(0, css(fogV, 0.86));
          g.addColorStop(0.7, css(fogV, 0.74));
          g.addColorStop(1, css(fogV, 0));
          x.fillStyle = g;
          x.beginPath();
          x.arc(0, 0, br, 0, Math.PI * 2);
          x.fill();
          x.restore();
        }
      }

      if (L < 0.98) {
        g = x.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.45, w / 2, h * 0.45, Math.max(w, h) * 0.8);
        g.addColorStop(0, "rgba(0, 0, 8, 0)");
        g.addColorStop(1, `rgba(0, 0, 8, ${0.45 * (1 - L)})`);
        x.fillStyle = g;
        x.fillRect(0, 0, w, h);
      }

      layer.present();
    },
    dispose() {
      layer.dispose();
    },
  };
}
