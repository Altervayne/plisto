/*
 * Dead Load's moving parts: the clerestory slots, the anvil cracks, and each rig's block with its shadow, cables, gap
 * and work lamp. The block drops in a few frames and the winch brings it most of the way back before the next beat.
 */

// -- Local Imports --
import { clamp, ease, mixRgb, rgb } from "../shared/concrete";

// -- Type Imports --
import type { Ctx2D, Tones } from "../shared/concrete";
import type { MockRgb } from "../shared/mockStage";
import type { Crack } from "./impact";
import type { Rig, Slot } from "./hall";

// Seconds a crack lasts, fading over the last four.
export const CRACK_LIFE = 12;

/** Clerestory: daylight by day, the cover's colour by night. `lev` is the eased bands. */
export function drawSlots(c: Ctx2D, slots: Slot[], lev: Float32Array, pal: MockRgb[], T: Tones, light: boolean) {
  for (const s of slots) {
    const v = clamp(lev[s.band] * 1.2, 0, 1);
    const col = light ? mixRgb([150, 160, 176], [250, 252, 255], v) : mixRgb(T.deep, mixRgb(pal[s.band % 3], [255, 240, 214], 0.35), 0.08 + 0.92 * v);
    c.fillStyle = light ? "rgba(30,34,50,0.55)" : "rgba(0,0,0,0.8)";
    c.fillRect(s.q[0] - 2, s.q[1] - 2, s.q[2] + 4, s.q[3] + 3);
    c.fillStyle = rgb(col);
    c.fillRect(s.q[0], s.q[1] + 20 * (1 - (0.25 + 0.75 * v)), s.q[2], 20 * (0.25 + 0.75 * v));
  }
}

export function drawCracks(c: Ctx2D, cracks: Crack[], light: boolean) {
  for (const k of cracks) {
    const a = Math.min(1, (CRACK_LIFE - k.age) / 4);
    const n = Math.min(k.pts.length, 2 + Math.floor(k.age * 40));
    const trace = (dx: number) => {
      c.beginPath();
      k.pts.slice(0, n).forEach((p, i) => (i ? c.lineTo(p[0] + dx, p[1] + dx) : c.moveTo(p[0] + dx, p[1] + dx)));
      c.stroke();
    };
    c.lineWidth = 1.1;
    c.strokeStyle = light ? `rgba(20,22,32,${0.7 * a})` : `rgba(0,0,0,${0.85 * a})`;
    trace(0);
    c.lineWidth = 0.7;
    c.strokeStyle = `rgba(255,255,255,${(light ? 0.5 : 0.14) * a})`;
    trace(1);
  }
}

/**
 * Moves a rig's winch for the frame and draws it. `e` is the beat's weight on this rig and `lift` how high the winch
 * raises the block between beats; `lamp` is the work lamp's brightness. A still puts the winch where it belongs at once.
 */
export function drawRig(c: Ctx2D, rig: Rig, e: number, lift: number, lamp: number, dt: number, snap: boolean, light: boolean) {
  const travel = rig.anvilTop - rig.rh - rig.rest;
  const goal = lift * (1 - e);
  rig.u = snap ? goal : rig.u + (goal - rig.u) * ease(dt, goal < rig.u ? 0.025 : 0.08);
  const top = rig.anvilTop - rig.rh - travel * rig.u;
  const x = rig.cx - rig.rw / 2;
  // The block's shadow on the wall behind, then the cables, then the block.
  c.fillStyle = light ? "rgba(44,50,72,0.42)" : "rgba(0,0,0,0.6)";
  c.fillRect(x + 16, top + 20, rig.rw, rig.rh);
  c.strokeStyle = light ? "rgba(26,28,36,0.85)" : "rgba(0,0,0,0.95)";
  c.lineWidth = Math.max(1.5, rig.rw * 0.014);
  for (const k of [0.2, 0.8]) {
    c.beginPath();
    c.moveTo(x + rig.rw * k, rig.y + rig.bh);
    c.lineTo(x + rig.rw * k, top + 2);
    c.stroke();
  }
  c.drawImage(rig.bcv, x, top, rig.rw, rig.rh);
  for (const k of [0.2, 0.8]) {
    c.fillStyle = light ? "#2a2c34" : "#0a0a0c";
    c.fillRect(x + rig.rw * k - 4, top - 5, 8, 7);
  }
  // The gap between block and anvil is the darkest thing in the hall.
  const gapH = rig.anvilTop - (top + rig.rh);
  if (gapH > 0.5) {
    c.fillStyle = light ? "rgba(30,34,50,0.3)" : "rgba(0,0,0,0.5)";
    c.fillRect(x + 4, rig.anvilTop - Math.min(gapH, 10), rig.rw - 8, Math.min(gapH, 10));
  }
  // A work lamp on the beam: small, and only as bright as the mids.
  c.fillStyle = rgb(mixRgb(light ? [90, 80, 60] : [40, 30, 14], [255, 196, 96], lamp));
  c.fillRect(rig.cx - 5, rig.y + rig.bh, 10, 4);
  if (!light) {
    const lg = c.createRadialGradient(rig.cx, rig.y + rig.bh + 4, 0, rig.cx, rig.y + rig.bh + 4, rig.w * 0.8);
    lg.addColorStop(0, `rgba(255,196,96,${0.5 * lamp})`);
    lg.addColorStop(1, "rgba(255,196,96,0)");
    c.globalCompositeOperation = "lighter";
    c.fillStyle = lg;
    c.fillRect(rig.x, rig.y + rig.bh, rig.w, rig.w * 0.8);
    c.globalCompositeOperation = "source-over";
  }
}

/** Motes of daylight or lamplight in the roof shaft, twinkling harder with the highs. */
export function drawShaft(c: Ctx2D, shaft: [number, number, number], floor: number, H: number, t: number, high: number, light: boolean) {
  const [sx, sw, lean] = shaft;
  c.fillStyle = light ? "rgba(255,255,255,0.8)" : "rgba(255,230,190,0.7)";
  for (let i = 0; i < 70; i++) {
    const py = (i * 97.3 + t * (6 + (i % 5) * 3)) % (floor + 20);
    const px = sx + (py / H) * lean + ((i * 53.7) % sw) + Math.sin(t * 0.4 + i) * 8;
    const tw = 0.25 + 0.75 * Math.abs(Math.sin(t * (1 + high * 5) + i * 2.4));
    c.globalAlpha = tw * (0.25 + 0.75 * high) * 0.7;
    c.fillRect(px, py, 1.3, 1.3);
  }
  c.globalAlpha = 1;
}
