/*
 * The shine of Palette: how loud each nut reads, the glisten of the wet paint on the nuts, the ridge of a fresh stir
 * and the blade lifting off it.
 */

// -- Local Imports --
import { clamp, hash, TAU } from "../shared/paint";

// -- Type Imports --
import type { Knife, Nut, Wet } from "./painter";
import type { Ctx2D } from "../shared/paint";

// Seconds a fresh stir shines, and the blade stays in sight.
const SET_SECS = 0.8;
const KNIFE_SECS = 0.45;

/**
 * How loud nut `i` reads: its two bands while the reaction is live. Under Calm the bands are not read; every nut
 * glistens with the loudness at its own fixed share of it.
 */
export function nutLevel(live: boolean, bands: ArrayLike<number>, loudness: number, i: number): number {
  return live ? (bands[i * 2] + bands[i * 2 + 1]) / 2 : loudness * (0.3 + 0.5 * hash(i, 21));
}

/** The glisten of every nut: a lit spot on the upper left that grows and brightens with its level and the loudness. */
export function drawGlisten(c: Ctx2D, nuts: readonly Nut[], lvl: ArrayLike<number>, loudness: number) {
  const shine = 0.25 + 0.5 * loudness;
  for (let i = 0; i < nuts.length; i++) {
    const p = nuts[i];
    const a = clamp(shine * 0.4 + lvl[i] * 0.75);
    c.fillStyle = `rgba(255, 255, 255, ${a})`;
    c.beginPath();
    c.ellipse(p.x - p.R * 0.3, p.y - p.R * 0.36, p.R * (0.16 + 0.2 * lvl[i]), p.R * (0.08 + 0.1 * lvl[i]), -0.6, 0, TAU);
    c.fill();
  }
}

/** Ages each wet stir by `dt` and draws the ridges still shining. */
export function drawWet(c: Ctx2D, wet: readonly Wet[], dt: number) {
  c.lineCap = "round";
  c.lineWidth = 2;
  for (const m of wet) {
    m.age += dt;
    const a = 0.7 * Math.pow(Math.max(0, 1 - m.age / SET_SECS), 2);
    if (a < 0.02) continue;
    c.strokeStyle = `rgba(255, 252, 240, ${a})`;
    c.beginPath();
    c.moveTo(m.a[0], m.a[1]);
    c.lineTo(m.b[0], m.b[1]);
    c.stroke();
  }
}

/** Ages the knife by `dt` and draws it; returns null once it has gone. */
export function drawKnife(c: Ctx2D, knife: Knife | null, dt: number): Knife | null {
  if (!knife) return null;
  knife.age += dt;
  const a = 1 - knife.age / KNIFE_SECS;
  if (a <= 0) return null;
  c.save();
  c.globalAlpha = a;
  c.translate(knife.x + Math.cos(knife.ang) * knife.age * 90, knife.y + Math.sin(knife.ang) * knife.age * 90);
  c.rotate(knife.ang);
  c.fillStyle = "rgba(0, 0, 0, 0.22)";
  c.beginPath();
  c.moveTo(4, 6);
  c.quadraticCurveTo(50, -10, 92, 6);
  c.quadraticCurveTo(50, 22, 4, 6);
  c.fill();
  const g = c.createLinearGradient(0, -14, 0, 14);
  g.addColorStop(0, "#f4f6f8");
  g.addColorStop(0.5, "#aab2bd");
  g.addColorStop(1, "#5d6570");
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(0, 0);
  c.quadraticCurveTo(46, -17, 90, 0);
  c.quadraticCurveTo(46, 17, 0, 0);
  c.fill();
  c.restore();
  return knife;
}
