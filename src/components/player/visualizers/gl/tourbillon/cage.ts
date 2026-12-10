/*
 * The Tourbillon's moving parts, drawn each frame: the barrel and the train wheels, and in the aperture the lower
 * cage with its escape wheel and fork, the balance and hairspring, the second cage a surge runs, the upper cage,
 * the blued pointer read against the minute track, and the fixed bridge holding the top jewel. Every outline that
 * keeps its shape is built once per layout; only the hairspring, which breathes with the balance, is traced anew.
 */

// -- Local Imports --
import { BLUED, DARKSTEEL, GOLD, ROSE, STEEL, TAU, clampTo, gearPath, jewel, metal, rotVec, sawPath, screw } from "./shapes";

// -- Type Imports --
import type { TourbillonLayout } from "./layout";
import type { MotionFrame, TourbillonMotion } from "./motion";
import type { GlintPoint } from "./plate";
import type { Ctx2D, Tone } from "./shapes";

/** A tapered arm along +x, with its two ends for the highlight gradient. */
interface Arm {
  path: Path2D;
  r0: number;
  r1: number;
}

export interface CageParts {
  barrel: Path2D;
  ratchet: Path2D;
  wheel1: Path2D;
  wheel2: Path2D;
  escape: Path2D;
  escHoles: Path2D;
  armLow: Arm;
  armBalance: Arm;
  armTwin: Arm;
  armTop: Arm;
  pointer: Path2D;
  bridge: Path2D;
  // The balance's twelve timing screws, each with its own gold gradient, in the balance's frame.
  timing: { x: number; y: number; r: number; fill: CanvasGradient }[];
}

function armOf(r0: number, r1: number, w0: number, w1: number): Arm {
  const path = new Path2D();
  path.moveTo(r0, -w0);
  path.quadraticCurveTo((r0 + r1) * 0.5, -w1 * 0.55, r1, -w1);
  path.lineTo(r1, w1);
  path.quadraticCurveTo((r0 + r1) * 0.5, w1 * 0.55, r0, w0);
  path.closePath();
  return { path, r0, r1 };
}

/** Builds every fixed outline of the movement for a layout. */
export function buildCage(ctx: Ctx2D, L: TourbillonLayout): CageParts {
  const { R, Rb, r1, r2 } = L;
  const escHoles = new Path2D();
  for (let i = 0; i < 5; i++) {
    const x = Math.cos((i * TAU) / 5) * R * 0.06;
    const y = Math.sin((i * TAU) / 5) * R * 0.06;
    escHoles.moveTo(x + R * 0.022, y);
    escHoles.arc(x, y, R * 0.022, 0, TAU);
  }
  const pw = Math.max(1.4, R * 0.014);
  const pointer = new Path2D();
  pointer.moveTo(-R * 0.24, -pw * 2.2);
  pointer.lineTo(-R * 0.06, -pw);
  pointer.lineTo(R * 1.19, -pw * 0.35);
  pointer.lineTo(R * 1.21, 0);
  pointer.lineTo(R * 1.19, pw * 0.35);
  pointer.lineTo(-R * 0.06, pw);
  pointer.lineTo(-R * 0.24, pw * 2.2);
  pointer.closePath();
  const bridge = new Path2D();
  bridge.moveTo(-R * 1.36, -R * 0.085);
  bridge.quadraticCurveTo(-R * 0.6, -R * 0.03, 0, -R * 0.1);
  bridge.quadraticCurveTo(R * 0.6, -R * 0.03, R * 1.36, -R * 0.085);
  bridge.arc(R * 1.36, 0, R * 0.085, -Math.PI / 2, Math.PI / 2);
  bridge.quadraticCurveTo(R * 0.6, R * 0.03, 0, R * 0.1);
  bridge.quadraticCurveTo(-R * 0.6, R * 0.03, -R * 1.36, R * 0.085);
  bridge.arc(-R * 1.36, 0, R * 0.085, Math.PI / 2, Math.PI * 1.5);
  bridge.closePath();
  const timing: CageParts["timing"] = [];
  for (let i = 0; i < 12; i++) {
    const an = (i * TAU) / 12 + 0.26;
    const x = Math.cos(an) * R * 0.652;
    const y = Math.sin(an) * R * 0.652;
    const r = R * (i % 3 === 0 ? 0.03 : 0.022);
    const fill = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
    fill.addColorStop(0, GOLD[2]);
    fill.addColorStop(0.6, GOLD[1]);
    fill.addColorStop(1, GOLD[0]);
    timing.push({ x, y, r, fill });
  }
  return {
    barrel: gearPath(Rb, Math.max(40, Math.round(Rb * 0.8)), Math.max(3, Rb * 0.035), 0),
    ratchet: sawPath(Rb * 0.6, Math.max(24, Math.round(Rb * 0.36)), Math.max(3, Rb * 0.05)),
    wheel1: gearPath(r1, Math.max(28, Math.round(r1 * 0.85)), Math.max(2.5, r1 * 0.05), 5),
    wheel2: gearPath(r2, Math.max(20, Math.round(r2 * 0.85)), Math.max(2.2, r2 * 0.07), 4),
    escape: sawPath(R * 0.16, 15, R * 0.05),
    escHoles,
    armLow: armOf(R * 0.06, R * 0.9, R * 0.05, R * 0.03),
    armBalance: armOf(R * 0.05, R * 0.585, R * 0.03, R * 0.022),
    armTwin: armOf(R * 0.09, R * 0.78, R * 0.02, R * 0.016),
    armTop: armOf(R * 0.1, R * 0.9, R * 0.055, R * 0.028),
    pointer,
    bridge,
    timing,
  };
}

/** A wheel turned to `a` with its drop shadow; a spoked wheel gets its rim line and steel arbor. */
function wheel(ctx: Ctx2D, x: number, y: number, r: number, a: number, path: Path2D, tone: Tone, la: number, spoked: boolean) {
  ctx.save();
  ctx.translate(x + 2, y + 3.5);
  ctx.rotate(a);
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  ctx.fill(path, "evenodd");
  ctx.restore();
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.fillStyle = metal(ctx, 0, 0, la - a, tone);
  ctx.fill(path, "evenodd");
  ctx.strokeStyle = "rgba(0,0,0,0.4)";
  ctx.lineWidth = 0.7;
  ctx.stroke(path);
  if (spoked) {
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.84, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = metal(ctx, 0, 0, la - a + 1.2, STEEL);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.15, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

/** The barrel with its ratchet and the two train wheels. */
export function drawTrain(ctx: Ctx2D, L: TourbillonLayout, P: CageParts, S: TourbillonMotion, la: number) {
  wheel(ctx, L.B[0], L.B[1], L.Rb, S.w0, P.barrel, GOLD, la, false);
  wheel(ctx, L.B[0], L.B[1], L.Rb * 0.6, S.w0, P.ratchet, STEEL, la + 0.6, false);
  wheel(ctx, L.P1[0], L.P1[1], L.r1, S.w1, P.wheel1, GOLD, la, true);
  wheel(ctx, L.P2[0], L.P2[1], L.r2, S.w2, P.wheel2, ROSE, la, true);
}

/** A polished arm in the current frame; hp slides the highlight along it. */
function arm(ctx: Ctx2D, a: Arm, tone: Tone, hp: number) {
  const g = ctx.createLinearGradient(a.r0, 0, a.r1, 0);
  const q = clampTo(hp, 0.12, 0.88);
  g.addColorStop(0, tone[1]);
  g.addColorStop(q - 0.1, tone[0]);
  g.addColorStop(q, tone[2]);
  g.addColorStop(q + 0.1, tone[0]);
  g.addColorStop(1, tone[1]);
  ctx.save();
  ctx.translate(1.2, 2.6);
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.fill(a.path);
  ctx.restore();
  ctx.fillStyle = g;
  ctx.fill(a.path);
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = 0.6;
  ctx.stroke(a.path);
}

function ring(ctx: Ctx2D, r: number, wd: number, fill: CanvasGradient) {
  ctx.strokeStyle = "rgba(0,0,0,0.45)";
  ctx.lineWidth = wd;
  ctx.beginPath();
  ctx.arc(1.5, 3, r, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = fill;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.3)";
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.arc(0, 0, r + wd / 2 - 0.3, 0, TAU);
  ctx.stroke();
}

const HAIRSPRING_TURNS = 9;
const HAIRSPRING_STEPS = 300;

/**
 * The cage and everything in the aperture. `dyn` receives the five glint points that ride on it: the three upper
 * eyelet screws, the top jewel and the bridge's screw.
 */
export function drawCage(ctx: Ctx2D, L: TourbillonLayout, P: CageParts, S: TourbillonMotion, m: MotionFrame, light: boolean, dyn: GlintPoint[]) {
  const R = L.R;
  const [cx, cy] = L.C;
  const la = m.la;
  const ca = S.cage + m.shiver;
  const ba = ca + S.bal;
  ctx.save();
  ctx.translate(cx, cy);

  // Lower cage; the escape wheel and pallet fork ride on it.
  ctx.save();
  ctx.rotate(ca + Math.PI / 3);
  for (let i = 0; i < 3; i++) {
    arm(ctx, P.armLow, DARKSTEEL, 0.5 + 0.4 * Math.sin(la * 2 + i * 2.1 + ca));
    ctx.rotate(TAU / 3);
  }
  ctx.restore();
  ring(ctx, R * 0.915, R * 0.05, metal(ctx, 0, 0, la, STEEL));
  ctx.save();
  ctx.rotate(ca);
  ctx.save();
  ctx.translate(0, R * 0.7);
  ctx.rotate(S.escA);
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.save();
  ctx.translate(1, 2.5);
  ctx.fill(P.escape);
  ctx.restore();
  ctx.fillStyle = metal(ctx, 0, 0, la - ca - S.escA, ROSE);
  ctx.fill(P.escape);
  ctx.fillStyle = "#1a0d08";
  ctx.fill(P.escHoles);
  ctx.fillStyle = STEEL[2];
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.02, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.translate(0, R * 0.42);
  ctx.rotate(S.fork);
  ctx.strokeStyle = STEEL[1];
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(1.5, R * 0.022);
  ctx.beginPath();
  ctx.moveTo(0, -R * 0.2);
  ctx.lineTo(0, R * 0.11);
  ctx.moveTo(-R * 0.085, R * 0.13);
  ctx.lineTo(0, R * 0.1);
  ctx.lineTo(R * 0.085, R * 0.13);
  ctx.stroke();
  ctx.fillStyle = "#e0244f";
  ctx.fillRect(-R * 0.1, R * 0.115, R * 0.03, R * 0.05);
  ctx.fillRect(R * 0.07, R * 0.115, R * 0.03, R * 0.05);
  ctx.fillStyle = STEEL[2];
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.018, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.restore();

  // Balance wheel: gold rim, three arms, timing screws.
  ctx.save();
  ctx.rotate(ba);
  for (let i = 0; i < 3; i++) {
    arm(ctx, P.armBalance, GOLD, 0.5 + 0.38 * Math.sin(la + ba + i * 2.1));
    ctx.rotate(TAU / 3);
  }
  ring(ctx, R * 0.6, R * 0.065, metal(ctx, 0, 0, la - ba, GOLD));
  for (const t of P.timing) {
    ctx.fillStyle = t.fill;
    ctx.beginPath();
    ctx.arc(t.x, t.y, t.r, 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // Hairspring: outer end fixed to the cage, inner end turns with the balance.
  ctx.save();
  ctx.rotate(ca);
  const r0 = R * 0.075;
  const r1 = R * 0.37;
  const breathe = 0.035 * Math.sin(S.phase);
  ctx.beginPath();
  for (let i = 0; i <= HAIRSPRING_STEPS; i++) {
    const q = i / HAIRSPRING_STEPS;
    const th = HAIRSPRING_TURNS * TAU * q + S.bal * (1 - q);
    const r = r0 + (r1 - r0) * q * (1 + breathe * (1 - q));
    ctx.lineTo(Math.cos(th) * r, Math.sin(th) * r);
  }
  ctx.lineWidth = Math.max(0.9, R * 0.0075);
  ctx.strokeStyle = light ? "#3458c8" : "#5a86f5";
  ctx.stroke();
  ctx.lineWidth = Math.max(0.4, R * 0.003);
  ctx.strokeStyle = "rgba(200,220,255,0.55)";
  ctx.stroke();
  ctx.fillStyle = STEEL[1];
  ctx.beginPath();
  ctx.arc(r1, 0, R * 0.022, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = metal(ctx, 0, 0, la - ba, GOLD);
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.075, 0, TAU);
  ctx.fill();

  // Second cage: fades in on a surge and counter-rotates.
  if (m.twinK > 0.001) {
    const k = m.twinK;
    ctx.save();
    ctx.globalAlpha = k;
    ctx.rotate(S.twinA);
    ctx.scale(0.92 + 0.08 * k, 0.92 + 0.08 * k);
    for (let i = 0; i < 4; i++) {
      arm(ctx, P.armTwin, BLUED, 0.5 + 0.4 * Math.sin(la * 2 + S.twinA + i));
      ctx.rotate(TAU / 4);
    }
    ring(ctx, R * 0.79, R * 0.035, metal(ctx, 0, 0, la - S.twinA, ROSE));
    for (let i = 0; i < 4; i++) {
      const an = (i * TAU) / 4 + TAU / 8;
      const x = Math.cos(an) * R * 0.79;
      const y = Math.sin(an) * R * 0.79;
      ctx.fillStyle = metal(ctx, x, y, la, GOLD);
      ctx.beginPath();
      ctx.arc(x, y, R * 0.04, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  // Upper cage: three polished arms with a blued screw at each eyelet.
  ctx.save();
  ctx.rotate(ca);
  for (let i = 0; i < 3; i++) {
    arm(ctx, P.armTop, STEEL, 0.5 + 0.42 * Math.sin(la * 2 + ca + i * 2.1));
    ctx.fillStyle = metal(ctx, R * 0.915, 0, la - ca, STEEL);
    ctx.beginPath();
    ctx.arc(R * 0.915, 0, R * 0.062, 0, TAU);
    ctx.fill();
    screw(ctx, R * 0.915, 0, R * 0.036, i * 1.3 - ca);
    const an = ca + (i * TAU) / 3;
    dyn[i].x = cx + Math.cos(an) * R * 0.915;
    dyn[i].y = cy + Math.sin(an) * R * 0.915;
    ctx.rotate(TAU / 3);
  }
  ctx.restore();
  ctx.restore();

  // Seconds pointer on the cage, read against the minute track; a counterweight behind the staff.
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(ca - Math.PI / 2);
  ctx.save();
  ctx.translate(1.5, 3);
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  ctx.fill(P.pointer);
  ctx.restore();
  const pg = ctx.createLinearGradient(-R * 0.24, 0, R * 1.2, 0);
  const sh0 = 0.5 + 0.4 * Math.sin(la * 1.3 + ca);
  pg.addColorStop(0, "#0d1a52");
  pg.addColorStop(clampTo(sh0 - 0.12, 0.01, 0.97), "#2a4cc0");
  pg.addColorStop(clampTo(sh0, 0.02, 0.98), "#a8c2ff");
  pg.addColorStop(clampTo(sh0 + 0.12, 0.03, 0.99), "#2a4cc0");
  pg.addColorStop(1, "#132466");
  ctx.fillStyle = pg;
  ctx.fill(P.pointer);
  ctx.fillStyle = metal(ctx, -R * 0.2, 0, la - ca, STEEL);
  ctx.beginPath();
  ctx.arc(-R * 0.2, 0, R * 0.05, 0, TAU);
  ctx.fill();
  ctx.restore();

  // Fixed bridge across the aperture, black-polished, holding the top jewel.
  const [bx, by] = L.bar;
  const ex = bx * R * 1.36;
  const ey = by * R * 1.36;
  const ang = Math.atan2(by, bx);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(ang);
  const hp = 0.5 + 0.42 * Math.sin(S.sweep + 0.8);
  const g = ctx.createLinearGradient(-R * 1.5, 0, R * 1.5, 0);
  const tone = light ? ["#5a606b", "#aab0bb", "#ffffff"] : ["#15171c", "#3d424c", "#f4f6fa"];
  g.addColorStop(0, tone[1]);
  g.addColorStop(clampTo(hp - 0.16, 0.01, 0.97), tone[0]);
  g.addColorStop(clampTo(hp, 0.02, 0.98), tone[2]);
  g.addColorStop(clampTo(hp + 0.16, 0.03, 0.99), tone[0]);
  g.addColorStop(1, tone[1]);
  const so = rotVec([3, 6], -ang);
  ctx.save();
  ctx.translate(so[0], so[1]);
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  ctx.fill(P.bridge);
  ctx.restore();
  ctx.fillStyle = g;
  ctx.fill(P.bridge);
  ctx.strokeStyle = "rgba(255,255,255,0.45)";
  ctx.lineWidth = 0.7;
  ctx.stroke(P.bridge);
  ctx.restore();
  screw(ctx, cx + ex, cy + ey, R * 0.05, 0.4);
  screw(ctx, cx - ex, cy - ey, R * 0.05, 2.1);
  jewel(ctx, cx, cy, R * 0.042, m.beatEnv > 0.3);
  dyn[3].x = cx;
  dyn[3].y = cy;
  dyn[3].jewel = true;
  dyn[4].x = cx + ex;
  dyn[4].y = cy + ey;
}
