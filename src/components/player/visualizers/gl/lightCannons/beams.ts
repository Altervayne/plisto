/*
 * Light Cannons' moving light: each shaft's beam, widening a little on its way down and ending in a pool on the floor,
 * and the dust and motes, which show only where a beam lights them. A beam that meets words, controls or the cover
 * fades out above them and throws no pool.
 */

// -- Local Imports --
import { TAU, clamp, ease, mixRgb, rgb } from "../shared/concrete";
import { beamW, beamX } from "./shafts";

// -- Type Imports --
import type { Ctx2D, Dust } from "../shared/concrete";
import type { Hall } from "./hall";
import type { Shaft } from "./shafts";

// How far above its end a stopped beam takes to fade out, in px.
const FADE = 48;

// The beam's tone: the shaft's colour warmed toward white.
const beamTone = (s: Shaft, light: boolean) => mixRgb(s.col, [255, 248, 232], light ? 0.6 : 0.35);

/** Eases each shaft's strength toward the bands it plays; the surge lifts every beam and the cut thins them. */
export function stepShafts(shafts: Shaft[], lev: Float32Array, surge: number, cut: number, dt: number, snap: boolean) {
  for (const s of shafts) {
    let a = 0;
    for (let i = 0; i < s.nb; i++) a += lev[Math.min(23, s.band + i)];
    const target = clamp((a / s.nb) * 1.5 + 0.5 * surge - 0.6 * cut, 0.04, 1);
    s.v = snap ? target : s.v + (target - s.v) * ease(dt, target > s.v ? 0.08 : 0.28);
  }
}

/** Every beam with its pool and the light it throws back onto the wall. `drop` is how far the roof has dropped. */
export function drawBeams(c: Ctx2D, h: Hall, drop: number, loud: number) {
  const { shafts, yS, floor, light } = h;
  c.globalCompositeOperation = light ? "soft-light" : "lighter";
  for (let pass = 0; pass < (light ? 2 : 1); pass++) {
    for (const s of shafts) {
      const col = beamTone(s, light);
      const a = (light ? 0.22 + 0.75 * s.v : 0.08 + 0.8 * s.v) * (0.75 + 0.25 * loud);
      const t0 = yS + drop;
      const reach = s.end >= floor;
      // A beam that runs clear keeps one slope to the floor; a stopped one fades to nothing over its last stretch.
      const g = c.createLinearGradient(0, yS, 0, s.end);
      if (reach) {
        g.addColorStop(0, rgb(col, a));
        g.addColorStop(1, rgb(col, a * 0.45));
      } else {
        const k = clamp((s.end - FADE - yS) / (s.end - yS), 0, 1);
        g.addColorStop(0, rgb(col, a));
        g.addColorStop(k, rgb(col, a * (1 - 0.55 * ((k * (s.end - yS)) / (floor - yS)))));
        g.addColorStop(1, rgb(col, 0));
      }
      c.fillStyle = g;
      const y1 = s.end;
      c.beginPath();
      c.moveTo(beamX(s, yS, t0) - beamW(s, yS, t0), t0);
      c.lineTo(beamX(s, yS, t0) + beamW(s, yS, t0), t0);
      c.lineTo(beamX(s, yS, y1) + beamW(s, yS, y1), y1);
      c.lineTo(beamX(s, yS, y1) - beamW(s, yS, y1), y1);
      c.closePath();
      c.fill();
      if (!reach) continue;
      c.fillStyle = rgb(col, a * (light ? 1 : 0.9));
      c.beginPath();
      c.ellipse(beamX(s, yS, floor), floor, beamW(s, yS, floor) * 1.5, 5, 0, 0, TAU);
      c.fill();
      // Light thrown back off the floor onto the wall behind.
      const fx = beamX(s, yS, floor);
      const sp = c.createRadialGradient(fx, floor, 0, fx, floor, 170);
      sp.addColorStop(0, rgb(col, a * 0.5));
      sp.addColorStop(1, rgb(col, 0));
      c.fillStyle = sp;
      c.fillRect(fx - 170, floor - 170, 340, 170);
    }
  }
  c.globalCompositeOperation = "source-over";
}

/** How lit a point is: the strength of the beam around it, faded where the beam ends. */
function lit(shafts: Shaft[], yS: number, x: number, y: number): number {
  let v = 0;
  for (const s of shafts) {
    if (y < s.end && Math.abs(x - beamX(s, yS, y)) < beamW(s, yS, y)) v = Math.max(v, s.v * clamp((s.end - y) / FADE, 0, 1));
  }
  return v;
}

/** The dust shed by the roof and the glittering motes; each shows only inside a beam. `t` is the clock, `high` the eased highs. */
export function drawDust(c: Ctx2D, h: Hall, D: Dust, w: number, t: number, high: number) {
  const { shafts, yS, floor, light } = h;
  for (const q of D.p) {
    const v = lit(shafts, yS, q.x, q.y);
    const k = q.age / q.life;
    if (q.y > floor) {
      q.age = q.life;
      continue;
    }
    c.fillStyle = light ? `rgba(255,252,240,${(0.1 + 0.9 * v) * (1 - k)})` : `rgba(255,236,200,${(0.04 + 0.85 * v) * (1 - k)})`;
    c.fillRect(q.x, q.y, q.r * 1.4, q.r * 1.4);
  }
  for (let i = 0; i < 140; i++) {
    const x = (i * 211.7 + Math.sin(t * 0.3 + i) * 14) % w;
    const y = yS + ((i * 97.1 + t * (4 + (i % 7))) % (floor - yS));
    const v = lit(shafts, yS, x, y);
    if (v < 0.05) continue;
    c.fillStyle = `rgba(255,250,236,${v * (0.2 + 0.8 * high) * (0.4 + 0.6 * Math.abs(Math.sin(t * 2 + i * 1.7)))})`;
    c.fillRect(x, y, 1.5, 1.5);
  }
}
