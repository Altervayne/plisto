/*
 * The Perpetual Aqueduct's reactions to the song, one step per frame. Every beat, hit, surge and bass reaction
 * is gated on a nonzero drive, so under Calm the scene moves only with time and the level.
 *
 * level = flow in the channel and the fall, and how fast the paper boats travel; beat = the wheel turns one
 * paddle, a splash where the fall lands, the next lantern flares; strong beat = the star turns a quarter, a few
 * windows and the tower rooms glow; midHit = a sluice gate lifts and a surge runs down the channel, swelling the
 * fall when it arrives; highHit = spray off the fall and sparkles on the water; bassHit = rings over the pool
 * and the lake; bassMotion = water light, moss, punt lanterns; surge = flood, and the birds scatter wide.
 */

// -- Local Imports --
import { clamp } from "./iso";
import { HEAD, HT, IMPACT } from "./structure";

// -- Type Imports --
import type { Structure } from "./structure";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

type Rnd = () => number;

export interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  r: number;
}
export interface Spark {
  x: number;
  y: number;
  life: number;
  max: number;
  r: number;
}
export interface Ring {
  age: number;
  life: number;
  r: number;
  u: number;
  v: number;
  amp: number;
}
// A paper boat: s is the arc length along the channel; fall runs 0..1 while one goes over.
export interface Float {
  s: number;
  fall: number;
  ph: number;
  x: number;
  y: number;
  leg: number;
  room: number;
}

export type Sim = ReturnType<typeof createReactions>["sim"];

export function createReactions(st: Structure, rnd: Rnd) {
  const S_START = 0.7 - HEAD;
  const floats: Float[] = [];
  for (let i = 0; i < 5; i++) {
    floats.push({ s: S_START + ((st.LANE_LEN - S_START) * (i + 0.35)) / 5, fall: -1, ph: i * 1.7, x: 0, y: 0, leg: 0, room: -1 });
  }
  const sim = {
    flow: 0,
    fallPh: 0,
    creep: 0,
    stepPos: 0,
    floodE: 0,
    beatAge: 9,
    splashPeak: 0,
    splash: 0,
    bassE: 0,
    fallBoost: 0,
    birdE: 0,
    birdTurn: 0,
    doorGlow: 0,
    polyAng: 0,
    drops: [] as Drop[],
    sparks: [] as Spark[],
    pulses: [] as { pos: number }[],
    ripples: [] as Ring[],
    lakeRings: [] as Ring[],
    floats,
  };
  let seeded = false;
  let flood = 0;
  let stepTarget = 0;
  let hitCool = 0;
  let lantNext = 0;
  let midArmed = true;
  let bassArmed = true;
  let gateNext = 0;
  let polyTarget = 0;

  const spawnDrop = (px: number, py: number, vx: number, vy: number, life: number, r: number) => {
    if (sim.drops.length < 220) sim.drops.push({ x: px, y: py, vx, vy, life, max: life, r });
  };

  /** Advances the scene by dt. `terrace` says whether the garden's lantern is in the beat's round. */
  function step(s: VisualSignal, dt: number, play: boolean, terrace: boolean) {
    const live = play && s.drive > 0;
    const level = clamp(s.level);
    if (!seeded) {
      seeded = true;
      sim.bassE = live ? clamp(s.bassMotion) : 0;
    }

    if (live && s.surge > 0.15) {
      flood = 1;
      sim.birdE = 1;
    }
    flood *= Math.exp(-dt / 2.6);
    sim.birdE *= Math.exp(-dt / 4);
    sim.birdTurn += dt * 1.1 * sim.birdE;
    sim.floodE += (flood - sim.floodE) * (1 - Math.exp(-dt / 0.3));
    sim.beatAge += dt;
    const strong = live && s.beat > 0 && s.beatWeight > 0.6;
    if (live && s.beat > 0) {
      stepTarget += Math.PI / 6;
      sim.beatAge = 0;
      sim.splashPeak = 0.4 + 0.6 * clamp(Math.max(s.beatWeight, s.beat * 0.5));
      const n = 7 + Math.round(11 * sim.splashPeak);
      for (let i = 0; i < n; i++) {
        const ang = -Math.PI / 2 + (rnd() - 0.5) * 2.3;
        const sp = (0.9 + rnd() * 1.9) * (0.6 + 0.6 * sim.splashPeak);
        spawnDrop(IMPACT[0] + (rnd() - 0.5) * 0.2, IMPACT[1], Math.cos(ang) * sp, Math.sin(ang) * sp, 0.4 + rnd() * 0.3, 0.016 + rnd() * 0.02);
      }
      const nl = st.LANT.length + (terrace ? 1 : 0);
      (lantNext < st.LANT.length ? st.LANT[lantNext] : st.TER_LANT).flare = 1;
      lantNext = (lantNext + 1) % nl;
    } else if (live && sim.beatAge < 0.15) {
      sim.splashPeak = Math.max(sim.splashPeak, 0.4 + 0.6 * clamp(s.beatWeight));
    }
    if (strong) {
      polyTarget += Math.PI / 2;
      for (let i = 0; i < 2; i++) st.windows[(rnd() * st.windows.length) | 0].glow = 1;
      sim.doorGlow = 1;
    }
    for (const w of st.windows) w.glow *= Math.exp(-dt / 1.4);
    for (const l of st.LANT) l.flare *= Math.exp(-dt / 0.7);
    st.TER_LANT.flare *= Math.exp(-dt / 0.7);
    sim.doorGlow *= Math.exp(-dt / 1.6);
    sim.splash = sim.splashPeak * Math.exp(-sim.beatAge / 0.22);
    hitCool -= dt;
    if (live && s.highHit > 0.3 && hitCool <= 0) {
      hitCool = 0.09;
      for (let i = 0; i < 3; i++) {
        const side = rnd() < 0.5 ? -1 : 1;
        const y = st.FALL_TOP + 0.1 + rnd() * (IMPACT[1] - st.FALL_TOP - 0.1);
        spawnDrop(side * 0.12, y, side * (0.3 + rnd() * 0.9), -0.2 - rnd() * 0.8, 0.3 + rnd() * 0.25, 0.011 + rnd() * 0.013);
      }
      for (let i = 0; i < 3 && sim.sparks.length < 60; i++) {
        const c = st.centreAt(rnd() * st.LANE_LEN);
        sim.sparks.push({ x: c[0] + (rnd() - 0.5) * 0.2, y: c[1] + (rnd() - 0.5) * 0.1, life: 0.34, max: 0.34, r: 0.05 + rnd() * 0.05 });
      }
    }
    const bh = live ? s.bassHit : 0;
    if (bh > 0.3 && bassArmed) {
      bassArmed = false;
      if (sim.ripples.length < 8) sim.ripples.push({ age: 0, life: 1.6, r: 0.3 + 0.2 * bh, u: 0, v: 0, amp: 0.5 + 0.5 * bh });
      if (sim.lakeRings.length < 7) {
        sim.lakeRings.push({ age: 0, life: 2.6, r: 0, u: 0.04 + rnd() * 0.92, v: 0.12 + rnd() * 0.8, amp: 0.5 + 0.5 * bh });
      }
    } else if (bh < 0.1) bassArmed = true;
    for (const list of [sim.ripples, sim.lakeRings]) {
      for (let i = list.length - 1; i >= 0; i--) {
        list[i].age += dt;
        if (list[i].age > list[i].life) list.splice(i, 1);
      }
    }
    for (let i = sim.drops.length - 1; i >= 0; i--) {
      const d = sim.drops[i];
      d.life -= dt;
      if (d.life <= 0) {
        sim.drops.splice(i, 1);
        continue;
      }
      d.vy += 7 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
    }
    for (let i = sim.sparks.length - 1; i >= 0; i--) {
      sim.sparks[i].life -= dt;
      if (sim.sparks[i].life <= 0) sim.sparks.splice(i, 1);
    }
    const idle = play ? 1 : 0.35;
    const flowRate = idle * (0.22 + 1.25 * level + 2.4 * sim.floodE);
    sim.flow += dt * flowRate;
    sim.fallPh += dt * idle * (1.8 + 1.6 * level + 3.2 * sim.floodE);
    sim.creep += dt * idle * (0.09 + 4.6 * sim.floodE);
    sim.stepPos += (stepTarget - sim.stepPos) * (1 - Math.exp(-dt / 0.05));

    const mh = live ? s.midHit : 0;
    if (mh > 0.35 && midArmed) {
      midArmed = false;
      const gt = st.GATES[gateNext];
      gateNext = (gateNext + 1) % st.GATES.length;
      gt.hold = 0.28;
      if (sim.pulses.length < 6) sim.pulses.push({ pos: gt.at });
    } else if (mh < 0.12) midArmed = true;
    for (const gt of st.GATES) {
      gt.hold -= dt;
      const aim = gt.hold > 0 ? 1 : 0;
      gt.open += (aim - gt.open) * (1 - Math.exp(-dt / (aim ? 0.06 : 0.45)));
    }
    for (let i = sim.pulses.length - 1; i >= 0; i--) {
      sim.pulses[i].pos += dt * (0.6 + flowRate * 0.9);
      if (sim.pulses[i].pos > st.LANE_LEN + 0.3) {
        sim.pulses.splice(i, 1);
        sim.fallBoost = 1;
      }
    }
    sim.fallBoost *= Math.exp(-dt / 0.5);
    // Paper boats ride the flow, go over the fall, and come up again past the wheel.
    for (const fl of floats) {
      if (fl.fall < 0) {
        fl.s += dt * (0.16 + flowRate * 0.55);
        if (fl.s >= st.LANE_LEN) fl.fall = 0;
      } else {
        fl.fall += dt / 1.1;
        if (fl.fall >= 1) {
          fl.fall = -1;
          fl.s = S_START;
        }
      }
      if (fl.fall >= 0) {
        fl.x = Math.sin(fl.ph) * 0.05;
        fl.y = st.FALL_TOP + (IMPACT[1] - st.FALL_TOP) * fl.fall * fl.fall;
        fl.leg = -1;
        fl.room = -1;
      } else {
        const c = st.centreAt(fl.s);
        fl.x = c[0];
        fl.y = c[1];
        fl.leg = c[2];
        fl.room = st.CROSS.findIndex((cs) => Math.abs(fl.s - cs) < HT + 0.04);
      }
    }
    if (!live && play) polyTarget += dt * 0.15;
    sim.polyAng += (polyTarget - sim.polyAng) * (1 - Math.exp(-dt / 0.22));
    const bAim = live ? clamp(s.bassMotion) : 0;
    sim.bassE += (bAim - sim.bassE) * (1 - Math.exp(-dt / (bAim > sim.bassE ? 0.08 : 0.6)));
  }

  return { sim, step };
}
