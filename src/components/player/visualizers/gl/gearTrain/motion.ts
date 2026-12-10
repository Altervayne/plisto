/*
 * The Gear Train's motion: the main train's notch spring, the hub, fine and far rates, the clutch that slides the
 * outer gears into mesh, and the light envelopes. The state outlives a new layout, so the wall keeps turning.
 *
 * Every beat, band, hit, surge and cut input is gated on a nonzero drive. Under Calm the trains turn at their base
 * rates, the clutch stays out, and only the loudness moves the rim light.
 */

// -- Local Imports --
import { meshAngle, solveTrain } from "./train";
import { TAU, clampTo, easeBy, smoothstep } from "./shapes";

// -- Type Imports --
import type { TrainLayout } from "./placement";
import type { Frame } from "../kit";

export interface Motion {
  hubBase: number;
  hubV: number;
  notchTarget: number;
  notchPos: number;
  notchVel: number;
  fineA: number;
  fineV: number;
  farA: number;
  farV: number;
  // Loudness, eased: rim light, sheen and the warm glow.
  rim: number;
  // The beat's light and its weight.
  bEnv: number;
  bw: number;
  spin: number;
  spinKick: number;
  engaged: boolean;
  engagedFor: number;
  clutch: number;
  hiPrev: number;
}

export function createMotion(): Motion {
  return {
    hubBase: 0,
    hubV: 0.03,
    notchTarget: 0,
    notchPos: 0,
    notchVel: 0,
    fineA: 0,
    fineV: 0.06,
    farA: 0,
    farV: 0.02,
    rim: 0.3,
    bEnv: 0,
    bw: 0,
    spin: 0,
    spinKick: 0,
    engaged: false,
    engagedFor: 0,
    clutch: 0,
    hiPrev: 0,
  };
}

// A surge keeps the clutch in for at most this many seconds.
const ENGAGED_MAX = 32;

/** Steps the envelopes, the notch spring and the rates by dt; `rand` picks the pinions a high hit lights. */
export function advanceMotion(m: Motion, L: TrainLayout, f: Frame, dt: number, rand: () => number) {
  const sig = f.sig;
  const drive = sig.drive;
  const live = f.playing && drive > 0;
  const gm = Math.min(1, drive);

  m.rim += (sig.loudness - m.rim) * easeBy(dt, 0.35);
  m.bw = Math.max(m.bw * Math.exp(-dt / 0.2), live ? Math.min(1, sig.beatWeight) : 0);
  m.bEnv *= Math.exp(-dt / 0.24);
  if (live && sig.beat > 0) {
    m.notchTarget += (TAU / L.N0) * clampTo(0.75 + 0.45 * sig.beat, 0.75, 1.35);
    m.bEnv = Math.max(m.bEnv, clampTo(0.5 + 0.45 * sig.beat, 0, 1));
  }
  if (live && sig.surge > 0.15) {
    m.engaged = true;
    m.engagedFor = 0;
    m.spinKick = clampTo(0.65 + 0.4 * sig.surge, 0, 1);
  }
  if (live && sig.cut > 0.15) {
    m.engaged = false;
    m.spinKick *= 0.25;
  }
  if (m.engaged && f.playing) {
    m.engagedFor += dt;
    if (m.engagedFor > ENGAGED_MAX) m.engaged = false;
  }
  if (drive === 0) m.engaged = false;
  m.clutch = clampTo(m.clutch + (m.engaged ? dt / 0.55 : -dt / 0.9), 0, 1);
  m.spinKick *= Math.exp(-dt / 4.2);
  m.spin += (m.spinKick - m.spin) * easeBy(dt, 0.45);

  // Notch spring: fast, slightly under-damped, so each beat lands with a small overshoot.
  for (let i = 0; i < 4; i++) {
    const h = dt / 4;
    m.notchVel += (1150 * (m.notchTarget - m.notchPos) - 38 * m.notchVel) * h;
    m.notchPos += m.notchVel * h;
  }
  const hubWant = !f.playing ? 0.014 : 0.03 + (live ? gm * 0.06 * sig.swell + 0.55 * m.spin : 0);
  m.hubV += (hubWant - m.hubV) * easeBy(dt, 0.5);
  m.hubBase += m.hubV * dt;

  const fineWant = !f.playing ? 0.035 : 0.07 + (live ? 0.45 * sig.high + 1.3 * sig.highMotion + 0.9 * m.spin : 0);
  m.fineV += (fineWant - m.fineV) * easeBy(dt, 0.22);
  if (live) m.fineV += sig.highHit * dt * 7;
  m.fineA += m.fineV * dt;

  const farWant = !f.playing ? 0.01 : 0.022 + (live ? 0.11 * sig.swell + 0.3 * sig.bassMotion + 0.35 * m.spin : 0);
  m.farV += (farWant - m.farV) * easeBy(dt, 0.4);
  if (live) m.farV += sig.bassHit * dt * 1.2;
  m.farA -= m.farV * dt;

  solveTrain(L.far, m.farA);
  solveTrain(L.mid, m.fineA);
  solveFront(m, L, dt);

  // High hits: a few pinion jewels glint.
  const hh = live ? sig.highHit : 0;
  if (hh > 0.3 && m.hiPrev <= 0.3 && L.pinions.length) {
    for (let i = 0; i < 4; i++) L.pinions[Math.floor(rand() * L.pinions.length)].glint = 1;
  }
  m.hiPrev = hh;
}

/** Sets the front train's angles; the outer gears follow their clutch and slide in and out of mesh. */
function solveFront(m: Motion, L: TrainLayout, dt: number) {
  const gears = L.front;
  gears[0].th = m.hubBase + m.notchPos;
  for (let i = 1; i < gears.length; i++) {
    const g = gears[i];
    const T = meshAngle(g);
    if (g.clutchRoot) {
      const c = smoothstep(clampTo(m.clutch * 1.5 - g.stag * 0.5, 0, 1));
      if (g.first) {
        g.first = false;
        g.tPrev = T;
        g.phi = T + 1.7 * g.stag;
      }
      const dT = T - g.tPrev;
      g.tPrev = T;
      const want = c > 0.5 && dt > 0 ? dT / dt : g.idle;
      g.vOwn += (want - g.vOwn) * easeBy(dt, c > 0.5 ? 0.12 : 1.8);
      g.phi += c * dT + (1 - c) * g.vOwn * dt;
      // Synchromesh: pull onto the nearest tooth phase as the clutch closes.
      const pitch = TAU / g.N;
      let err = (T - g.phi) % pitch;
      if (err > pitch / 2) err -= pitch;
      else if (err < -pitch / 2) err += pitch;
      g.phi += err * (1 - Math.exp(-dt * 14 * c * c));
      if (c > 0.9 && g.c <= 0.9) g.spark = 1;
      g.c = c;
      g.th = g.phi;
      g.off = (1 - c) * L.shift;
      g.px = g.x + Math.cos(g.a) * g.off;
      g.py = g.y + Math.sin(g.a) * g.off;
    } else {
      g.th = T;
      const r = g.outer ? g.root : null;
      if (r) {
        g.c = r.c;
        g.px = g.x + (r.px - r.x);
        g.py = g.y + (r.py - r.y);
      }
    }
  }
}
