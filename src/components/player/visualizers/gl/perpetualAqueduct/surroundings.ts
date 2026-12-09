/*
 * The Perpetual Aqueduct's surroundings, in CSS pixels on the stage: sky, moon or hazy sun, clouds, a far shore
 * with a hill town drawn upright and mirrored in the lake, ripples, the moon path, bass rings, punts with
 * lanterns, birds circling the towers, reeds and a heron in the near corners, motes and low mist. All of it
 * stays low in contrast and fades out over the words and the controls.
 */

// -- Local Imports --
import { clamp, col, mix } from "./iso";

// -- Type Imports --
import type { Look } from "./iso";
import type { Ring } from "./reactions";
import type { VisRect } from "../../../../../visRuntime/protocol";

type Ctx = OffscreenCanvasRenderingContext2D;
type Rnd = () => number;

export interface Sky {
  mx: number;
  my: number;
}
export interface Orbit {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}
export interface HeroBox {
  cx: number;
  w: number;
  y0: number;
  h: number;
}

/** Builds the surroundings' seeded layout, in stage fractions. */
export function buildEnv(rnd: Rnd) {
  const ridge = (n: number, oct: [number, number][]) => {
    const ph = oct.map(() => rnd() * 6.3);
    return Array.from({ length: n + 1 }, (_, i) => {
      const u = i / n;
      return oct.reduce((s, [f, a], k) => s + a * Math.sin(u * f * 2 * Math.PI + ph[k]), 0);
    });
  };
  const far = ridge(80, [
    [1.3, 0.5],
    [3.1, 0.3],
    [7.7, 0.12],
    [17, 0.05],
  ]);
  const mid = ridge(80, [
    [0.9, 0.45],
    [2.3, 0.3],
    [6.1, 0.1],
    [13, 0.04],
  ]);
  const near = ridge(60, [
    [0.7, 0.5],
    [1.9, 0.25],
    [4.3, 0.1],
  ]);
  const town = [];
  for (let i = 0; i < 22; i++) {
    town.push({
      u: 0.02 + i * 0.0135 + rnd() * 0.007,
      w: 0.008 + rnd() * 0.011,
      h: 0.014 + rnd() * 0.022,
      lit: rnd() < 0.45,
      roof: rnd() < 0.6,
    });
  }
  const bell = { u: 0.115, w: 0.009, h: 0.085 };
  const cyp = [];
  for (let i = 0; i < 18; i++) cyp.push({ u: rnd(), h: 0.04 + rnd() * 0.05, w: 0.005 + rnd() * 0.005 });
  const clouds = [];
  for (let i = 0; i < 9; i++) {
    clouds.push({ u: rnd(), v: 0.1 + rnd() * 0.6, w: 0.18 + rnd() * 0.3, h: 0.012 + rnd() * 0.02, sp: 0.002 + rnd() * 0.004 });
  }
  const birds = [];
  for (let i = 0; i < 13; i++) {
    birds.push({ ph: rnd() * 6.3, rad: 0.5 + rnd() * 0.55, oy: (rnd() - 0.5) * 0.7, s: 0.7 + rnd() * 0.6, sp: 0.8 + rnd() * 0.45 });
  }
  const motes = [];
  for (let i = 0; i < 70; i++) motes.push({ u: rnd(), v: rnd(), ph: rnd() * 6.3, sp: 0.4 + rnd() * 0.8, r: 0.6 + rnd() * 1.4 });
  const stars = [];
  for (let i = 0; i < 80; i++) stars.push({ u: rnd(), v: rnd() * rnd(), ph: rnd() * 6.3, r: 0.5 + rnd() * 0.8 });
  const rip = [];
  for (let i = 0; i < 110; i++) rip.push({ u: rnd(), v: rnd(), len: 0.012 + rnd() * 0.035, ph: rnd() * 6.3, sp: 0.3 + rnd() * 0.7 });
  const reeds = [];
  for (let i = 0; i < 46; i++) {
    reeds.push({ side: i % 2, u: rnd() * 0.16, h: 0.03 + rnd() * 0.07, lean: (rnd() - 0.5) * 0.5, ph: rnd() * 6.3, seed: rnd() < 0.25 });
  }
  const punts = [
    { u: 0.085, v: 0.3, dir: 1 },
    { u: 0.4, v: 0.5, dir: -1 },
    { u: 0.63, v: 0.22, dir: 1 },
    { u: 0.26, v: 0.82, dir: -1 },
  ];
  return { far, mid, near, town, bell, cyp, clouds, birds, motes, stars, rip, reeds, punts };
}

type Env = ReturnType<typeof buildEnv>;

const lerpAt = (arr: number[], u: number) => {
  const i = clamp(u) * (arr.length - 1);
  const k = Math.floor(i);
  const f = i - k;
  return arr[k] * (1 - f) + arr[Math.min(k + 1, arr.length - 1)] * f;
};

/** Clips to `box` less every keep-out that meets it, grown by pad; false when none meets it and no clip is set. */
export function clipOut(x: Ctx, box: VisRect, keep: VisRect[], pad: number): boolean {
  const holes = keep.filter(
    (r) => r[0] - pad < box[0] + box[2] && r[0] + r[2] + pad > box[0] && r[1] - pad < box[1] + box[3] && r[1] + r[3] + pad > box[1],
  );
  if (holes.length === 0) return false;
  const clip = new Path2D();
  clip.rect(box[0], box[1], box[2], box[3]);
  for (const r of holes) clip.rect(r[0] - pad, r[1] - pad, r[2] + 2 * pad, r[3] + 2 * pad);
  x.clip(clip, "evenodd");
  return true;
}

export function createSurroundings(x: Ctx, env: Env) {
  /** The far shore: three ridges, the hill town and its bell tower, cypresses. Drawn upright and mirrored. */
  function drawShore(S: Look, W: number, Hh: number, hz: number, shore: number, lights: number) {
    const ridgeFill = (arr: number[], base: number, amp: number, c: [number, number, number]) => {
      x.fillStyle = col(c);
      x.beginPath();
      x.moveTo(0, shore + 1);
      for (let i = 0; i < arr.length; i++) x.lineTo((W * i) / (arr.length - 1), base - amp * (arr[i] + 1));
      x.lineTo(W, shore + 1);
      x.closePath();
      x.fill();
    };
    ridgeFill(env.far, hz - Hh * 0.05, Hh * 0.062, S.ridge0);
    const midY = (u: number) => hz + Hh * 0.01 - Hh * 0.05 * (lerpAt(env.mid, u) + 1);
    x.fillStyle = col(S.ridge1);
    for (const h of env.town) {
      const hx = h.u * W;
      const hy = midY(h.u) + 2;
      const hw = h.w * W;
      const hh = h.h * Hh;
      x.fillRect(hx, hy - hh, hw, hh + 4);
      if (h.roof) {
        x.beginPath();
        x.moveTo(hx - 1, hy - hh);
        x.lineTo(hx + hw / 2, hy - hh - hw * 0.4);
        x.lineTo(hx + hw + 1, hy - hh);
        x.fill();
      }
    }
    const bx = env.bell.u * W;
    const by = midY(env.bell.u) + 2;
    const bw = env.bell.w * W;
    const bh = env.bell.h * Hh;
    x.fillRect(bx, by - bh, bw, bh);
    x.beginPath();
    x.moveTo(bx - 1, by - bh);
    x.lineTo(bx + bw / 2, by - bh - bw * 1.2);
    x.lineTo(bx + bw + 1, by - bh);
    x.fill();
    ridgeFill(env.mid, hz + Hh * 0.01, Hh * 0.05, S.ridge1);
    if (lights > 0) {
      x.fillStyle = col(S.warm, 0.7 * lights);
      for (const h of env.town) if (h.lit) x.fillRect(h.u * W + h.w * W * 0.35, midY(h.u) - h.h * Hh * 0.55, 1.6, 1.6);
      x.fillRect(bx + bw * 0.3, by - bh * 0.85, 1.6, 2.2);
    }
    const nearY = (u: number) => hz + Hh * 0.05 - Hh * 0.035 * (lerpAt(env.near, u) + 1);
    x.fillStyle = col(S.ridge2);
    for (const c of env.cyp) {
      const cx = c.u * W;
      const cy = nearY(c.u) + 3;
      const ch = c.h * Hh;
      const cw = c.w * W;
      x.beginPath();
      x.moveTo(cx - cw, cy);
      x.quadraticCurveTo(cx - cw * 1.1, cy - ch * 0.6, cx, cy - ch);
      x.quadraticCurveTo(cx + cw * 1.1, cy - ch * 0.6, cx + cw, cy);
      x.fill();
    }
    ridgeFill(env.near, hz + Hh * 0.05, Hh * 0.035, S.ridge2);
  }

  /** A punt on the lake: a low hull, a figure with a pole, a lantern at the bow and its streak on the water. */
  function drawPunt(px: number, py: number, sc: number, dir: number, S: Look) {
    const len = 34 * sc;
    x.fillStyle = col(S.puntC);
    x.beginPath();
    x.moveTo(px - len, py - 3 * sc);
    x.quadraticCurveTo(px, py + 5 * sc, px + len, py - 3 * sc);
    x.lineTo(px + len * 0.8, py + 2 * sc);
    x.lineTo(px - len * 0.8, py + 2 * sc);
    x.closePath();
    x.fill();
    const fx = px - dir * len * 0.45;
    const h = 17 * sc;
    x.beginPath();
    x.moveTo(fx - 3 * sc, py - 1);
    x.lineTo(fx - 1.6 * sc, py - h * 0.75);
    x.quadraticCurveTo(fx, py - h * 0.9, fx + 1.6 * sc, py - h * 0.75);
    x.lineTo(fx + 3 * sc, py - 1);
    x.closePath();
    x.fill();
    x.beginPath();
    x.arc(fx, py - h * 0.95, 2 * sc, 0, 7);
    x.fill();
    x.strokeStyle = col(S.puntC);
    x.lineWidth = Math.max(1, 1.1 * sc);
    x.lineCap = "round";
    x.beginPath();
    x.moveTo(fx - dir * 7 * sc, py - h * 1.5);
    x.lineTo(fx - dir * 1 * sc, py + 6 * sc);
    x.stroke();
    const lx = px + dir * len * 0.72;
    const ly = py - 9 * sc;
    const on = (0.55 + 0.45 * S.bassE) * (1 - 0.6 * S.L);
    x.beginPath();
    x.moveTo(lx, py - 2 * sc);
    x.lineTo(lx, ly);
    x.stroke();
    x.globalCompositeOperation = S.L > 0.5 ? "source-over" : "lighter";
    const g = x.createRadialGradient(lx, ly, 0, lx, ly, 16 * sc);
    g.addColorStop(0, col(S.warm, 0.6 * on));
    g.addColorStop(1, col(S.warm, 0));
    x.fillStyle = g;
    x.beginPath();
    x.arc(lx, ly, 16 * sc, 0, 7);
    x.fill();
    x.strokeStyle = col(S.warm, 0.5 * on);
    x.lineWidth = Math.max(1, 1.2 * sc);
    for (let i = 0; i < 6; i++) {
      const w = (2.5 + 1.3 * i) * sc * (0.7 + 0.3 * Math.sin(S.t * 2 + i * 1.7 + px));
      const yy = py + (5 + i * 3.4) * sc;
      x.globalAlpha = 1 - i / 7;
      x.beginPath();
      x.moveTo(lx - w, yy);
      x.lineTo(lx + w, yy);
      x.stroke();
    }
    x.globalAlpha = 1;
    x.globalCompositeOperation = "source-over";
    x.fillStyle = col(mix(S.warm, [255, 250, 230], 0.3));
    x.fillRect(lx - 1.5 * sc, ly - 2 * sc, 3 * sc, 4 * sc);
    // The hull's own shadow on the water.
    x.fillStyle = col(S.puntC, 0.22);
    x.beginPath();
    x.ellipse(px, py + 4 * sc, len * 0.9, 2.5 * sc, 0, 0, 7);
    x.fill();
  }

  function drawSurroundings(S: Look, W: number, Hh: number, shore: number, sky: Sky, lakeRings: Ring[]) {
    let g: CanvasGradient;
    const hz = shore - Hh * 0.075;
    g = x.createLinearGradient(0, 0, 0, shore);
    g.addColorStop(0, col(S.skyT));
    g.addColorStop(0.7, col(mix(S.skyT, S.skyH, 0.7)));
    g.addColorStop(1, col(S.skyH));
    x.fillStyle = g;
    x.fillRect(0, 0, W, shore + 1);
    // Stars at night.
    if (S.L < 0.6) {
      for (const s of env.stars) {
        const px = s.u * W;
        const py = s.v * hz * 0.85;
        x.fillStyle = col([220, 228, 255], (0.3 + 0.55 * (0.5 + 0.5 * Math.sin(S.t * 0.9 + s.ph))) * (1 - S.L / 0.6) * S.clear(px, py));
        x.fillRect(px, py, s.r * 1.3, s.r * 1.3);
      }
    }
    // Moon or a hazy sun; its glow is filled only where it is not clear.
    const mr = Math.min(W, Hh) * 0.052;
    g = x.createRadialGradient(sky.mx, sky.my, 0, sky.mx, sky.my, mr * 6);
    g.addColorStop(0, col(S.glowC, 0.42 + 0.2 * S.L));
    g.addColorStop(0.25, col(S.glowC, 0.16));
    g.addColorStop(1, col(S.glowC, 0));
    x.fillStyle = g;
    const gx0 = Math.max(0, sky.mx - mr * 6);
    const gy0 = Math.max(0, sky.my - mr * 6);
    const gx1 = Math.min(W, sky.mx + mr * 6);
    const gy1 = Math.min(shore, sky.my + mr * 6);
    if (gx1 > gx0 && gy1 > gy0) x.fillRect(gx0, gy0, gx1 - gx0, gy1 - gy0);
    x.fillStyle = col(S.discC, 0.9 - 0.4 * S.L);
    x.beginPath();
    x.arc(sky.mx, sky.my, mr, 0, 7);
    x.fill();
    if (S.L < 0.6) {
      x.save();
      x.beginPath();
      x.arc(sky.mx, sky.my, mr, 0, 7);
      x.clip();
      x.fillStyle = col([120, 130, 150], 0.2 * (1 - S.L / 0.6));
      const maria = [
        [-0.3, -0.25, 0.34],
        [0.25, -0.05, 0.26],
        [-0.05, 0.4, 0.3],
        [0.5, 0.45, 0.18],
        [-0.55, 0.25, 0.16],
      ];
      for (const [du, dv, rr] of maria) {
        x.beginPath();
        x.arc(sky.mx + du * mr, sky.my + dv * mr, rr * mr, 0, 7);
        x.fill();
      }
      x.restore();
    }
    // Long low clouds drifting.
    for (const c of env.clouds) {
      const cx = (((c.u + S.t * c.sp * 0.3) % 1.3) - 0.15) * W;
      const cy = c.v * hz * 0.8;
      x.save();
      x.translate(cx, cy);
      x.scale(1, c.h / c.w);
      g = x.createRadialGradient(0, 0, 0, 0, 0, c.w * W * 0.5);
      g.addColorStop(0, col(S.cloudC, 0.22 + 0.12 * S.L));
      g.addColorStop(1, col(S.cloudC, 0));
      x.fillStyle = g;
      x.beginPath();
      x.arc(0, 0, c.w * W * 0.5, 0, 7);
      x.fill();
      x.restore();
    }
    drawShore(S, W, Hh, hz, shore, S.L < 0.5 ? 1 - S.L * 2 : 0);
    // Haze over the far shore.
    g = x.createLinearGradient(0, hz - Hh * 0.15, 0, shore);
    g.addColorStop(0, col(S.skyH, 0));
    g.addColorStop(0.75, col(S.skyH, 0.4));
    g.addColorStop(1, col(S.skyH, 0.15));
    x.fillStyle = g;
    x.fillRect(0, hz - Hh * 0.15, W, shore - hz + Hh * 0.15);

    // The lake: the sky's colours, the far shore upside down, then ripples.
    g = x.createLinearGradient(0, shore, 0, Hh);
    g.addColorStop(0, col(S.lakeFar));
    g.addColorStop(1, col(S.lakeNear));
    x.fillStyle = g;
    x.fillRect(0, shore, W, Hh - shore);
    x.save();
    x.beginPath();
    x.rect(0, shore, W, Hh - shore);
    x.clip();
    const q = 0.8;
    x.translate(0, shore * (1 + q));
    x.scale(1, -q);
    x.globalAlpha = 0.62 - 0.14 * S.L;
    drawShore(S, W, Hh, hz, shore, S.L < 0.5 ? 0.8 - S.L * 1.6 : 0);
    x.restore();
    x.globalAlpha = 1;
    g = x.createLinearGradient(0, shore, 0, shore + Hh * 0.2);
    g.addColorStop(0, col(S.lakeFar, 0.1));
    g.addColorStop(1, col(mix(S.lakeFar, S.lakeNear, 0.4), 0.75));
    x.fillStyle = g;
    x.fillRect(0, shore, W, Hh * 0.2);
    x.fillStyle = col(S.skyH, 0.35);
    x.fillRect(0, shore - 1, W, 2);
    const lakeH = Hh - shore;
    x.lineCap = "round";
    for (const r of env.rip) {
      const v = r.v * r.v;
      const py = shore + 4 + v * lakeH;
      const px = ((r.u + S.t * 0.004 * r.sp) % 1) * W;
      const len = r.len * W * (0.35 + 1.4 * v);
      const a = (0.1 + 0.16 * (0.5 + 0.5 * Math.sin(S.t * 0.6 * r.sp + r.ph))) * S.clear(px, py);
      if (a < 0.01) continue;
      x.strokeStyle = col(S.lakeHi, a);
      x.lineWidth = 0.7 + 0.8 * v;
      x.beginPath();
      x.moveTo(px - len, py);
      x.lineTo(px + len, py);
      x.stroke();
    }
    // The moon's path on the water.
    x.globalCompositeOperation = S.L > 0.5 ? "source-over" : "lighter";
    for (let j = 0; j < 26; j++) {
      const v = (j + 0.5) / 26;
      const py = shore + 3 + v * v * lakeH * 0.95;
      const w = mr * (0.35 + 2.4 * v) * (0.55 + 0.45 * Math.sin(S.t * 1.3 + j * 1.7));
      const px = sky.mx + Math.sin(S.t * 0.7 + j * 2.3) * mr * 0.3 * (0.4 + v);
      const a = (0.4 - 0.22 * v) * (1 - 0.35 * S.L) * S.clear(px, py);
      if (a < 0.01) continue;
      x.strokeStyle = col(S.discC, a);
      x.lineWidth = 1 + 1.4 * v;
      x.beginPath();
      x.moveTo(px - w, py);
      x.lineTo(px + w, py);
      x.stroke();
    }
    x.globalCompositeOperation = "source-over";
    // Rings where the bass lands.
    for (const rg of lakeRings) {
      const k = rg.age / rg.life;
      const py = shore + rg.v * lakeH;
      const px = rg.u * W;
      const rr = (10 + 46 * k) * (0.5 + rg.v);
      x.strokeStyle = col(S.lakeHi, (1 - k) * 0.5 * rg.amp * S.clear(px, py));
      x.lineWidth = 1.2;
      x.beginPath();
      x.ellipse(px, py, rr, rr * 0.28, 0, 0, 7);
      x.stroke();
      if (k > 0.25) {
        x.beginPath();
        x.ellipse(px, py, rr * 0.55, rr * 0.15, 0, 0, 7);
        x.stroke();
      }
    }
    // Punts, far to near.
    env.punts.forEach((pt, i) => {
      const px = (pt.u + Math.sin(S.t * 0.025 + i * 2) * 0.025) * W;
      const py = shore + (0.06 + pt.v * 0.9) * lakeH;
      const sc = ((0.8 + 0.9 * pt.v) * Math.min(W, Hh)) / 760;
      if (S.blocked(px - 46 * sc, py - 30 * sc, 92 * sc, 56 * sc)) return;
      drawPunt(px, py, sc, pt.dir, S);
    });
  }

  /** Birds circle the towers; those on the far half of the circle are drawn before the structure. */
  function drawBirds(S: Look, W: number, Hh: number, orbit: Orbit, front: boolean) {
    const bsc = Math.min(W, Hh) / 800;
    x.strokeStyle = col(S.birdC);
    x.lineWidth = 1.2 * bsc;
    x.lineCap = "round";
    for (const b of env.birds) {
      const ang = S.t * 0.22 * b.sp + S.birdTurn * b.sp + b.ph;
      const far = Math.sin(ang) < 0;
      if (far === front) continue;
      const rad = b.rad * (1 + 0.9 * S.birdE);
      const bxp = orbit.cx + Math.cos(ang) * orbit.rx * rad;
      const byp = orbit.cy + Math.sin(ang) * orbit.ry * rad + b.oy * orbit.ry * 1.6 - S.birdE * orbit.ry * 0.8;
      const a = S.clear(bxp, byp);
      if (a < 0.02) continue;
      const flap = Math.sin(S.t * (5 + 6 * S.birdE) * b.s + b.ph);
      const ws = (far ? 4.6 : 6.2) * b.s * bsc;
      x.globalAlpha = a * (far ? 0.7 : 1);
      x.beginPath();
      x.moveTo(bxp - ws, byp - flap * ws * 0.5);
      x.quadraticCurveTo(bxp - ws * 0.4, byp - ws * 0.2, bxp, byp);
      x.quadraticCurveTo(bxp + ws * 0.4, byp - ws * 0.2, bxp + ws, byp - flap * ws * 0.5);
      x.stroke();
    }
    x.globalAlpha = 1;
  }

  /** Reeds in the near corners and a heron among them, out from under the words and the controls. */
  function drawReeds(S: Look, W: number, Hh: number, ko: VisRect[]) {
    const sc = Math.min(W, Hh);
    // Nothing here stands taller than a fifth of the short side, so the clip covers that band only.
    const band: VisRect = [0, Hh - sc * 0.2, W, sc * 0.2];
    x.save();
    clipOut(x, band, ko, 10);
    const hx = W * 0.052;
    const hy = Hh - sc * 0.012;
    const hs = sc / 800;
    if (!S.blocked(hx - 26 * hs, hy - 70 * hs, 60 * hs, 70 * hs)) {
      const nod = Math.sin(S.t * 0.35) * 1.5 * hs - S.birdE * 5 * hs;
      x.strokeStyle = col(S.reedC);
      x.fillStyle = col(S.reedC);
      x.lineCap = "round";
      x.lineJoin = "round";
      x.lineWidth = 1.5 * hs;
      x.beginPath();
      x.moveTo(hx - 2 * hs, hy);
      x.lineTo(hx - 1 * hs, hy - 26 * hs);
      x.moveTo(hx + 4 * hs, hy);
      x.lineTo(hx + 3 * hs, hy - 26 * hs);
      x.stroke();
      x.beginPath();
      x.ellipse(hx, hy - 33 * hs, 13 * hs, 7.5 * hs, -0.35, 0, 7);
      x.fill();
      x.beginPath();
      x.moveTo(hx - 11 * hs, hy - 30 * hs);
      x.lineTo(hx - 19 * hs, hy - 22 * hs);
      x.lineTo(hx - 7 * hs, hy - 28 * hs);
      x.fill();
      x.lineWidth = 3.2 * hs;
      x.beginPath();
      x.moveTo(hx + 9 * hs, hy - 37 * hs);
      x.bezierCurveTo(hx + 19 * hs, hy - 44 * hs, hx + 4 * hs, hy - 52 * hs, hx + 12 * hs, hy - 61 * hs + nod);
      x.stroke();
      x.beginPath();
      x.ellipse(hx + 13.5 * hs, hy - 62 * hs + nod, 3.6 * hs, 2.6 * hs, 0.2, 0, 7);
      x.fill();
      x.beginPath();
      x.moveTo(hx + 16 * hs, hy - 63.5 * hs + nod);
      x.lineTo(hx + 28 * hs, hy - 60.5 * hs + nod);
      x.lineTo(hx + 16 * hs, hy - 60.5 * hs + nod);
      x.fill();
      x.strokeStyle = col(S.lakeHi, 0.4);
      x.lineWidth = 1 * hs;
      x.beginPath();
      x.ellipse(hx, hy - 33 * hs, 13 * hs, 7.5 * hs, -0.35, Math.PI * 1.05, Math.PI * 1.9);
      x.stroke();
      x.beginPath();
      x.moveTo(hx + 10 * hs, hy - 39 * hs);
      x.bezierCurveTo(hx + 20 * hs, hy - 45 * hs, hx + 5 * hs, hy - 52 * hs, hx + 11 * hs, hy - 62 * hs + nod);
      x.stroke();
    }
    x.lineCap = "round";
    for (const r of env.reeds) {
      const bx = r.side ? W - r.u * W * 0.9 : r.u * W * 0.9;
      const by = Hh + 4;
      const h = r.h * sc * 1.3;
      const sway = Math.sin(S.t * 0.7 + r.ph) * 0.06 + r.lean;
      const tx = bx + sway * h;
      const ty = by - h;
      x.strokeStyle = col(S.reedC, 0.9);
      x.lineWidth = Math.max(1, sc * 0.0022);
      x.beginPath();
      x.moveTo(bx, by);
      x.quadraticCurveTo(bx + sway * h * 0.2, by - h * 0.6, tx, ty);
      x.stroke();
      if (r.seed) {
        x.fillStyle = col(S.reedC);
        x.beginPath();
        x.ellipse(tx, ty + h * 0.06, sc * 0.003, h * 0.08, sway * 0.6, 0, 7);
        x.fill();
      }
    }
    x.restore();
  }

  /** Motes over the whole stage, denser near the structure; never over the words or the controls. */
  function drawMotes(S: Look, W: number, Hh: number, hero: HeroBox) {
    x.globalCompositeOperation = S.L > 0.5 ? "source-over" : "lighter";
    for (const m of env.motes) {
      const near = m.ph > 3;
      const u = near ? hero.cx / W + (((m.u - 0.5) * hero.w) / W) * 1.6 : m.u;
      let v = (m.v - S.t * 0.008 * m.sp) % 1;
      if (v < 0) v += 1;
      const px = u * W + Math.sin(S.t * 0.3 * m.sp + m.ph) * 14;
      const py = near ? hero.y0 + v * hero.h : v * Hh;
      if (S.inKeep(px, py, 6)) continue;
      const tw = 0.5 + 0.5 * Math.sin(S.t * 1.7 * m.sp + m.ph);
      const a = (0.12 + 0.5 * S.loud) * tw;
      x.fillStyle = col(S.moteC, a);
      x.beginPath();
      x.arc(px, py, m.r * (1 + 0.6 * S.loud), 0, 7);
      x.fill();
    }
    x.globalCompositeOperation = "source-over";
  }

  /** Low mist lying on the water. */
  function drawMist(S: Look, W: number, Hh: number, shore: number) {
    const mistC = mix([140, 160, 190], [255, 255, 255], S.L);
    for (let i = 0; i < 5; i++) {
      const cx = W * (0.1 + 0.2 * i) + Math.sin(S.t * 0.05 + i * 2.1) * W * 0.04;
      const cy = Math.min(Hh * 0.95, shore + Hh * (0.02 + 0.05 * (i % 2)));
      x.save();
      x.translate(cx, cy);
      x.scale(1, 0.2);
      const g = x.createRadialGradient(0, 0, 0, 0, 0, W * 0.22);
      g.addColorStop(0, col(mistC, 0.07 + 0.16 * S.L));
      g.addColorStop(1, col(mistC, 0));
      x.fillStyle = g;
      x.beginPath();
      x.arc(0, 0, W * 0.22, 0, 7);
      x.fill();
      x.restore();
    }
  }

  return { drawSurroundings, drawBirds, drawReeds, drawMotes, drawMist };
}
