/*
 * The Rattrapante's moving parts, drawn each frame: the two long hands on the arbor with their flex and the fan a
 * fast hand leaves, the arbor's cap in the corner place, and the counters' hands and drums.
 */

// -- Local Imports --
import { METAL, TAU, arcA, circle, clampTo, dir } from "./shapes";

// -- Type Imports --
import type { Movement } from "./mechanism";
import type { DialLayout } from "./sector";
import type { Ctx2D, Metal } from "./shapes";

/**
 * A long hand on the arbor, at clock angle a. bend is how far the tip leads the arbor: a thin hand whips when it
 * is stopped or thrown. eye > 0 ends the hand in an open loupe of that radius.
 */
function lancePath(ctx: Ctx2D, L: DialLayout, a: number, bend: number, len: number, w: number, eye: number, ox: number, oy: number) {
  const r0 = L.r0;
  const n = 12;
  ctx.beginPath();
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i <= n; i++) {
      const u = pass ? 1 - i / n : i / n;
      const r = r0 + (len - r0) * u;
      const q = a + bend * u * u;
      const taper = eye ? 1 : u > 0.88 ? (1 - u) / 0.12 : 1;
      const hw = (pass ? -1 : 1) * Math.max(0.01, taper) * w * (0.62 - 0.3 * u);
      const dx = Math.sin(q);
      const dy = -Math.cos(q);
      const px = L.cx + ox + dx * r - dy * hw;
      const py = L.cy + oy + dy * r + dx * hw;
      if (pass === 0 && i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  }
  ctx.closePath();
}

export function lance(
  ctx: Ctx2D,
  L: DialLayout,
  a: number,
  bend: number,
  len: number,
  w: number,
  metal: Metal,
  lift: number,
  light: boolean,
  eye: number,
  alpha = 1,
) {
  const M = METAL[metal];
  const q = a + bend;
  const [dx, dy] = dir(a);
  const ex = L.cx + Math.sin(q) * (len + eye);
  const ey = L.cy - Math.cos(q) * (len + eye);
  ctx.save();
  ctx.globalAlpha = alpha;
  // Shadow on the dial, down and to the right like every other part.
  const shade = `rgba(0,0,0,${light ? 0.2 : 0.6})`;
  ctx.fillStyle = shade;
  lancePath(ctx, L, a, bend, len, w, eye, lift * 0.55, lift);
  ctx.fill();
  if (eye) {
    ctx.lineWidth = w * 0.62;
    ctx.strokeStyle = shade;
    circle(ctx, ex + lift * 0.55, ey + lift, eye);
    ctx.stroke();
  }
  const mx = L.cx + dx * len * 0.7;
  const my = L.cy + dy * len * 0.7;
  const gd = ctx.createLinearGradient(mx + dy * w, my - dx * w, mx - dy * w, my + dx * w);
  gd.addColorStop(0, M[1]);
  gd.addColorStop(0.42, M[2]);
  gd.addColorStop(0.5, M[3]);
  gd.addColorStop(0.6, M[2]);
  gd.addColorStop(1, M[1]);
  ctx.fillStyle = gd;
  lancePath(ctx, L, a, bend, len, w, eye, 0, 0);
  ctx.fill();
  ctx.lineWidth = 0.6;
  ctx.strokeStyle = M[0];
  ctx.stroke();
  if (eye) {
    circle(ctx, ex, ey, eye);
    ctx.lineWidth = w * 0.5 + 1.2;
    ctx.strokeStyle = M[0];
    ctx.stroke();
    const eg = ctx.createLinearGradient(ex - eye, ey - eye, ex + eye, ey + eye);
    eg.addColorStop(0, M[3]);
    eg.addColorStop(0.5, M[2]);
    eg.addColorStop(1, M[1]);
    ctx.lineWidth = w * 0.5;
    ctx.strokeStyle = eg;
    ctx.stroke();
  }
  ctx.restore();
}

/** What the eye keeps of a hand that crossed from a0 to a1 within one frame: a fan, densest where it lands. */
export function smear(ctx: Ctx2D, L: DialLayout, a0: number, a1: number, len: number, w: number, metal: Metal, eye: number) {
  const d = a1 - a0;
  if (Math.abs(d) < 0.035) return;
  const M = METAL[metal];
  const r0 = Math.max(0, L.r0);
  ctx.save();
  ctx.globalAlpha = clampTo(0.1 + 0.05 / Math.abs(d), 0.1, 0.3);
  ctx.fillStyle = M[2];
  ctx.beginPath();
  ctx.arc(L.cx, L.cy, len, arcA(a0), arcA(a1), d < 0);
  ctx.arc(L.cx, L.cy, r0, arcA(a1), arcA(a0), d > 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  const n = clampTo(Math.round(Math.abs(d) / 0.07), 2, 6);
  for (let i = 1; i <= n; i++) lance(ctx, L, a0 + d * (i / (n + 1)), 0, len, w * 0.9, metal, 0, true, eye, 0.1 + 0.22 * (i / n));
}

/** The arbor in view: the chrono hand's counterweight, then the cap over both pipes. */
export function drawHub(ctx: Ctx2D, L: DialLayout, a: number, light: boolean, blue: Metal) {
  const k = L.k;
  const [dx, dy] = dir(a);
  const M = METAL[blue];
  const x = L.cx - dx * 25 * k;
  const y = L.cy - dy * 25 * k;
  circle(ctx, x + 4 * k, y + 7 * k, 9 * k);
  ctx.fillStyle = `rgba(0,0,0,${light ? 0.2 : 0.6})`;
  ctx.fill();
  const wg = ctx.createRadialGradient(x - 3 * k, y - 3 * k, 0, x, y, 9 * k);
  wg.addColorStop(0, M[3]);
  wg.addColorStop(0.5, M[2]);
  wg.addColorStop(1, M[1]);
  circle(ctx, x, y, 9 * k);
  ctx.fillStyle = wg;
  ctx.fill();
  ctx.lineWidth = 0.6;
  ctx.strokeStyle = M[0];
  ctx.stroke();
  const S = METAL.gold;
  const cg = ctx.createRadialGradient(L.cx - 3 * k, L.cy - 3 * k, 0, L.cx, L.cy, 8 * k);
  cg.addColorStop(0, S[3]);
  cg.addColorStop(0.55, S[2]);
  cg.addColorStop(1, S[1]);
  circle(ctx, L.cx, L.cy, 8 * k);
  ctx.fillStyle = cg;
  ctx.fill();
  ctx.lineWidth = 0.7;
  ctx.strokeStyle = S[0];
  ctx.stroke();
  circle(ctx, L.cx, L.cy, 2.6 * k);
  ctx.fillStyle = METAL.steel[3];
  ctx.fill();
  ctx.strokeStyle = METAL.steel[0];
  ctx.stroke();
}

function handPath(ctx: Ctx2D, len: number, tail: number, w: number) {
  ctx.beginPath();
  ctx.moveTo(-tail, -w * 0.5);
  ctx.lineTo(len * 0.86, -w * 0.32);
  ctx.lineTo(len, 0);
  ctx.lineTo(len * 0.86, w * 0.32);
  ctx.lineTo(-tail, w * 0.5);
  ctx.closePath();
  ctx.moveTo(-tail * 0.72 + w * 2.2, 0);
  ctx.arc(-tail * 0.72, 0, w * 2.2, 0, TAU);
}

/** A short straight hand for a counter. */
function hand(ctx: Ctx2D, x: number, y: number, a: number, len: number, tail: number, w: number, metal: Metal, lift: number, light: boolean) {
  const M = METAL[metal];
  ctx.save();
  ctx.translate(x + lift * 0.55, y + lift);
  ctx.rotate(a - Math.PI / 2);
  ctx.fillStyle = `rgba(0,0,0,${light ? 0.22 : 0.6})`;
  handPath(ctx, len, tail, w);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a - Math.PI / 2);
  const gd = ctx.createLinearGradient(0, -w, 0, w);
  gd.addColorStop(0, M[3]);
  gd.addColorStop(0.48, M[2]);
  gd.addColorStop(0.52, M[1]);
  gd.addColorStop(1, M[2]);
  ctx.fillStyle = gd;
  handPath(ctx, len, tail, w);
  ctx.fill();
  ctx.lineWidth = 0.6;
  ctx.strokeStyle = M[0];
  ctx.stroke();
  ctx.restore();
}

/**
 * The counters' hands and the totaliser's drums. `prev` holds each counter's hand angle from the last frame, by
 * index into the layout's counters.
 */
export function drawCounters(ctx: Ctx2D, L: DialLayout, m: Movement, prev: (number | undefined)[], light: boolean) {
  const main: Metal = light ? "blued" : "gold";
  L.subs.forEach((q, i) => {
    let a = 0;
    let metal: Metal = main;
    if (q.kind === "count") {
      a = (m.countA / 20) * TAU;
      drawDrums(ctx, q.win, m, light);
    } else if (q.kind === "tick") a = (m.tickA / 12) * TAU;
    else if (q.kind === "foud") {
      a = m.foud;
      metal = "steel";
    } else {
      a = (-0.33 + 0.66 * clampTo(m.power, -0.03, 1.03)) * TAU;
      metal = "red";
    }
    const len = q.r * 0.86;
    const tail = q.r * 0.22;
    const w = Math.max(2.2, q.r * 0.05);
    // A hand that jumped within the frame leaves two fainter hands behind it.
    const was = prev[i] ?? a;
    const d = a - was;
    if (Math.abs(d) > 0.1 && Math.abs(d) < 2.5) {
      ctx.globalAlpha = 0.22;
      hand(ctx, q.x, q.y, was + d * 0.35, len, tail, w, metal, 0, true);
      ctx.globalAlpha = 0.4;
      hand(ctx, q.x, q.y, was + d * 0.7, len, tail, w, metal, 0, true);
      ctx.globalAlpha = 1;
    }
    prev[i] = a;
    hand(ctx, q.x, q.y, a, len, tail, w, metal, 3 * L.s, light);
    circle(ctx, q.x, q.y, Math.max(3, q.r * 0.07));
    ctx.fillStyle = light ? "#2a4c9c" : "#d6a64a";
    ctx.fill();
    circle(ctx, q.x - 0.6, q.y - 0.6, Math.max(1, q.r * 0.025));
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.fill();
  });
}

/** The totaliser's drums: each digit rides a wheel, so a count rolls past the window and a fast roll streaks. */
function drawDrums(ctx: Ctx2D, win: DialLayout["subs"][number]["win"], m: Movement, light: boolean) {
  if (!win) return;
  const [wx, wy, ww, wh] = win;
  const cw = ww / 3;
  const edge = `rgba(0,0,0,${light ? 0.3 : 0.75})`;
  ctx.save();
  ctx.beginPath();
  ctx.rect(wx, wy, ww, wh);
  ctx.clip();
  ctx.font = `700 ${Math.round(wh * 0.92)}px Georgia, serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < 3; i++) {
    const x0 = wx + (2 - i) * cw;
    const v = m.drum[i];
    const base = Math.floor(v);
    const fr = v - base;
    const fast = Math.abs(m.drumV[i]) > 14;
    ctx.fillStyle = light ? "#f6f4ee" : "#141418";
    ctx.fillRect(x0, wy, cw, wh);
    ctx.fillStyle = light ? "#17181c" : "#f0d48a";
    for (let j = -1; j <= 2; j++) {
      const digit = String((((base + j) % 10) + 10) % 10);
      const y = wy + wh / 2 + (fr - j) * wh;
      if (fast) {
        ctx.globalAlpha = 0.3;
        for (const o of [-0.3, 0, 0.3]) ctx.fillText(digit, x0 + cw / 2, y + o * wh);
        ctx.globalAlpha = 1;
      } else ctx.fillText(digit, x0 + cw / 2, y + 1);
    }
    // The drum curves away at the top and the bottom of the window.
    const sh = ctx.createLinearGradient(0, wy, 0, wy + wh);
    sh.addColorStop(0, edge);
    sh.addColorStop(0.3, "rgba(0,0,0,0)");
    sh.addColorStop(0.7, "rgba(0,0,0,0)");
    sh.addColorStop(1, edge);
    ctx.fillStyle = sh;
    ctx.fillRect(x0, wy, cw, wh);
    if (i < 2) {
      ctx.fillStyle = light ? "rgba(0,0,0,0.35)" : "rgba(0,0,0,0.9)";
      ctx.fillRect(x0 - 0.5, wy, 1, wh);
    }
  }
  ctx.restore();
}
