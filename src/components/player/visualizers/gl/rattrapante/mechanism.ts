/*
 * The Rattrapante's movement: the pushers' trip, and the springs that fly the chrono hand back onto its pin, throw
 * the split hand, whip the hand tips, roll the drums and swing the counter hands. Stepped in 2 ms sub-steps, so a
 * stiff spring holds at any frame rate.
 *
 * Every beat, hit, band, surge and cut input is gated on a nonzero drive. Under Calm the chrono climbs on time and
 * comes back by itself from the top stop, and only the loudness moves the reserve and the sheen.
 */

// -- Local Imports --
import { TMAX } from "./dial";
import { TAU, clampTo, easeBy } from "./shapes";

// -- Type Imports --
import type { Frame } from "../kit";

/** The movement's state. Angles are offsets from the scale's zero, in radians. */
export interface Movement {
  // The chrono: time since its last start, whether it runs, and its flyback offset.
  el: number;
  running: boolean;
  off: number;
  offV: number;
  bTip: number;
  bTipV: number;
  // The split hand, its target and its tip.
  g: number;
  gV: number;
  gT: number;
  gTip: number;
  gTipV: number;
  // The totaliser, its hand and its drums.
  count: number;
  countA: number;
  countV: number;
  drum: number[];
  drumV: number[];
  // The mid-hit counter.
  ticks: number;
  tickA: number;
  tickV: number;
  midArmed: boolean;
  midAge: number;
  // The foudroyante.
  small: number;
  foudV: number;
  foud: number;
  // The reserve needle.
  power: number;
  powerV: number;
  energy: number;
  bassEnv: number;
  // The sheen's rake, the pin's glint, and how hard the last trip was.
  rake: number;
  rakeV: number;
  pinGlint: number;
  pinSize: number;
  vigor: number;
  started: boolean;
}

export function createMovement(): Movement {
  return {
    el: 0,
    running: true,
    off: 0,
    offV: 0,
    bTip: 0,
    bTipV: 0,
    g: 0,
    gV: 0,
    gT: 0,
    gTip: 0,
    gTipV: 0,
    count: 0,
    countA: 0,
    countV: 0,
    drum: [0, 0, 0],
    drumV: [0, 0, 0],
    ticks: 0,
    tickA: 0,
    tickV: 0,
    midArmed: true,
    midAge: 1,
    small: 0,
    foudV: 0,
    foud: 0,
    power: 0.2,
    powerV: 0,
    energy: 0.2,
    bassEnv: 0,
    rake: 0,
    rakeV: 0,
    pinGlint: 0,
    pinSize: 1,
    vigor: 0.3,
    started: false,
  };
}

/** The chrono hand's angle from zero before its flyback offset, on a scale of `span`. */
export const chronoAt = (m: Movement, span: number) => (clampTo(m.el, 0, TMAX) / TMAX) * span;

/** A press of the pushers: the split hand is thrown to the chrono hand, the chrono flies back and restarts. */
function trip(m: Movement, span: number, v: number, counted: boolean) {
  const at = chronoAt(m, span) + m.off;
  m.gT = clampTo(at, 0, span);
  m.gV += 2.4 * v;
  m.off = at;
  m.offV = 0;
  m.el = 0;
  m.running = true;
  m.vigor = v;
  if (counted) m.count++;
  m.rakeV += 2.6 * v;
}

/** Steps the movement by dt on a scale of `span`. */
export function advanceMovement(m: Movement, f: Frame, dt: number, span: number) {
  const sig = f.sig;
  const live = f.playing && sig.drive > 0;
  m.energy += (clampTo((sig.loudness - 0.4) / 0.45, 0, 1) - m.energy) * easeBy(dt, 0.4);
  m.bassEnv += (clampTo(live ? sig.bassMotion : 0, 0, 1) - m.bassEnv) * easeBy(dt, 0.08);
  if (!m.started) {
    m.started = true;
    m.g = m.gT = span / 3;
  }

  if (live && sig.beat > 0) {
    // The sooner a beat follows the last trip, the heavier it must be to trip the pushers again.
    const w = sig.beatWeight;
    const need = m.el < 0.28 ? 9 : 0.6 - 0.45 * clampTo((m.el - 0.45) / 0.6, 0, 1);
    if (w >= need || !m.running) trip(m, span, clampTo(w / 1.1, 0.18, 1.2), true);
    else m.gV += 0.5 + 1.2 * w;
    m.foudV += 6;
  }
  if (live && sig.cut > 0.15) m.running = false;
  if (live && sig.surge > 0.15) {
    // Everything back to zero at once, as hard as it goes.
    trip(m, span, 1.25, false);
    m.gT = 0;
    m.count = 0;
    m.ticks = 0;
    for (let i = 0; i < 3; i++) m.drum[i] = ((m.drum[i] % 10) + 10) % 10;
    m.countA = ((m.countA % 20) + 20) % 20;
    m.tickA = ((m.tickA % 12) + 12) % 12;
    m.rakeV += 9;
  }
  // With no beats to wait for, the chrono comes back by itself from the top stop.
  if (f.playing && !live && m.el > TMAX + 0.4) trip(m, span, 0.18, false);
  if (f.playing && m.running) m.el += dt;

  // Mid hits tick the second counter, one division each.
  m.midAge += dt;
  const mh = live ? sig.midHit : 0;
  if (mh > 0.45 && m.midArmed && m.midAge > 0.11) {
    m.ticks++;
    m.midArmed = false;
    m.midAge = 0;
    m.tickV += 4 * mh;
    m.gV -= 0.55 * mh;
  }
  if (mh < 0.3) m.midArmed = true;

  const v = m.vigor;
  const fb = TAU * (2 + 7 * v);
  const zb = 0.7 - 0.45 * clampTo(v, 0, 1);
  const n = Math.max(1, Math.ceil(dt / 0.002));
  const h = dt / n;
  const hubB0 = chronoAt(m, span);
  const bass = live ? sig.bassMotion : 0;
  for (let i = 0; i < n; i++) {
    // Flyback: a spring toward the pin, and the pin gives a little of the blow back.
    m.offV += (-fb * fb * m.off - 2 * zb * fb * m.offV) * h;
    m.off += m.offV * h;
    if (m.off < 0) {
      m.off = -m.off * 0.3;
      m.offV = -m.offV * (0.1 + 0.2 * clampTo(v, 0, 1));
      if (Math.abs(m.offV) > 2) {
        m.pinGlint = Math.max(m.pinGlint, clampTo(Math.abs(m.offV) / 14, 0, 1));
        m.pinSize = 0.6 + 0.6 * v;
      }
    }
    m.gV += (1700 * (m.gT - m.g) - 30 * m.gV) * h;
    m.g += m.gV * h;
    if (m.g < 0) {
      m.g = 0;
      m.gV = Math.abs(m.gV) * 0.35;
    }
    // Tips: a stiff spring on each arbor, so a thrown or stopped hand whips and rings.
    const hb = hubB0 + m.off;
    m.bTipV += (7200 * (hb - m.bTip) - 30 * m.bTipV) * h;
    m.bTip += m.bTipV * h;
    m.gTipV += (7200 * (m.g - m.gTip) - 30 * m.gTipV) * h;
    m.gTip += m.gTipV * h;
    m.countV += (900 * (m.count - m.countA) - 20 * m.countV) * h;
    m.countA += m.countV * h;
    m.tickV += (1500 * (m.ticks - m.tickA) - 26 * m.tickV) * h;
    m.tickA += m.tickV * h;
    for (let d = 0; d < 3; d++) {
      const target = d === 0 ? m.count : Math.floor(m.count / (d === 1 ? 10 : 100));
      m.drumV[d] += (520 * (target - m.drum[d]) - 17 * m.drumV[d]) * h;
      m.drum[d] += m.drumV[d] * h;
    }
    const pT = clampTo(0.12 + 0.8 * m.energy + 0.12 * bass, 0, 1);
    m.powerV += (90 * (pT - m.power) - 9 * m.powerV) * h;
    m.power += m.powerV * h;
    m.rakeV += (-200 * m.rake - 11 * m.rakeV) * h;
    m.rake += m.rakeV * h;
  }
  // Foudroyante: eighths of a second, shown snapped to its divisions.
  const fw = !f.playing ? 0 : 1.5 + (live ? 22 * sig.high + 34 * sig.highMotion : 0);
  m.foudV += (fw - m.foudV) * easeBy(dt, 0.18);
  if (live) m.foudV += sig.highHit * dt * 40;
  m.small += m.foudV * dt;
  m.foud = Math.floor(m.small / (TAU / 8)) * (TAU / 8);
  m.pinGlint *= Math.exp(-dt / 0.09);
}
