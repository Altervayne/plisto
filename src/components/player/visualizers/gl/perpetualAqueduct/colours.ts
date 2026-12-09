/*
 * The Perpetual Aqueduct's colours for one frame: stone, water, sky and lake in a dark night look and a light
 * day look, each touched by the cover palette (the water by its second colour, the stone and sky lightly).
 */

// -- Local Imports --
import { clamp, col, mix, mul } from "./iso";

// -- Type Imports --
import type { Look, Rgb } from "./iso";
import type { Sim } from "./reactions";
import type { VisRect } from "../../../../../visRuntime/protocol";

const inRect = (r: VisRect, px: number, py: number, p: number) =>
  px > r[0] - p && px < r[0] + r[2] + p && py > r[1] - p && py < r[1] + r[3] + p;

/**
 * The frame's look. `ko` is what the surroundings fade out over (the words and the controls); `solid` adds the
 * cover and the structure, which punts and the heron keep clear of.
 */
export function lookOf(pal: Rgb[], L: number, loud: number, t: number, terrace: boolean, sim: Sim, ko: VisRect[], solid: VisRect[]): Look {
  const bassE = sim.bassE;
  const wBase = mix(pal[1], [84, 196, 222], 0.5);
  const wDeep = mix(mul(wBase, 0.36), mul(wBase, 0.62), L);
  const skyT = mix(mix([12, 16, 30], [188, 200, 210], L), pal[1], 0.05);
  const skyH = mix(mix([52, 56, 78], [236, 228, 214], L), pal[0], 0.14);
  const fogC = mix(skyH, skyT, 0.3);
  return {
    L,
    t,
    loud,
    splash: sim.splash,
    terrace,
    splashPeak: sim.splashPeak,
    beatAge: sim.beatAge,
    floodE: sim.floodE,
    fallBoost: sim.fallBoost,
    bassE,
    flow: sim.flow,
    fallPh: sim.fallPh,
    polyAng: sim.polyAng,
    doorGlow: sim.doorGlow,
    birdE: sim.birdE,
    birdTurn: sim.birdTurn,
    wAng: sim.creep + sim.stepPos,
    fogC,
    fog: (c, d) => mix(c, fogC, d * (0.75 - 0.25 * L)),
    skyT,
    skyH,
    glowC: mix(mix([150, 170, 210], pal[2], 0.25), [255, 244, 222], L),
    discC: mix([226, 230, 236], [255, 250, 238], L),
    cloudC: mix([90, 100, 128], [255, 255, 255], L),
    ridge0: mix(mix(skyH, skyT, 0.35), [40, 48, 70], 0.25 * (1 - L)),
    ridge1: mix(mix(skyH, [30, 36, 52], 0.42), mix(skyH, [150, 150, 150], 0.3), L),
    ridge2: mix(mix(skyH, [16, 22, 30], 0.62), mix(skyH, [118, 126, 112], 0.48), L),
    lakeFar: mix(mix(skyH, [30, 36, 56], 0.45), mix(skyH, [206, 214, 214], 0.5), L),
    lakeNear: mix(mix([9, 12, 22], pal[1], 0.05), mix([150, 168, 176], pal[1], 0.06), L),
    lakeHi: mix([150, 170, 205], [255, 255, 255], L),
    birdC: mix([20, 24, 34], [70, 74, 84], L),
    puntC: mix([8, 10, 16], [66, 68, 76], L),
    reedC: mix([6, 8, 12], [104, 112, 100], L),
    cypC: mix([22, 40, 30], [84, 106, 74], L),
    moteC: mix([255, 214, 150], [255, 255, 255], L),
    paper: mix([240, 226, 196], [255, 252, 244], L),
    sTop: mix(mix([178, 182, 192], [250, 244, 232], L), pal[2], 0.06),
    sL: mix(mix([124, 130, 148], [228, 218, 200], L), pal[2], 0.07),
    sR: mix(mix([58, 63, 82], [146, 140, 144], L), pal[2], 0.05),
    sIn: mix([20, 22, 32], [86, 84, 96], L),
    lineC: col(mix([10, 12, 20], [70, 66, 70], L), 0.26),
    lineD: col(mix([6, 8, 14], [60, 56, 60], L), 0.4),
    wet: mix([20, 26, 34], [120, 116, 112], L),
    lime: mix([210, 220, 220], [255, 255, 250], L),
    brick: mix([120, 70, 58], [186, 116, 92], L),
    roofL: mix([70, 74, 92], [128, 98, 92], L),
    roofR: mix([40, 42, 56], [96, 72, 70], L),
    iron: mix([24, 24, 30], [60, 56, 58], L),
    warm: [255, 186, 102],
    figC: mix([12, 14, 22], [58, 56, 64], L),
    mossC: col(mix(mix([58, 96, 60], [98, 132, 80], L), [150, 200, 120], 0.35 * bassE), 0.72 + 0.2 * bassE),
    vineC: col(mix([40, 70, 44], [74, 104, 62], L), 0.85),
    mossK: 1 + 0.35 * bassE,
    wBase,
    wDeep,
    wCol: mix(wDeep, mix(mix(wBase, [255, 255, 255], 0.38), mix(wBase, [255, 255, 255], 0.55), L), 0.15 + 0.72 * loud),
    foam: mix([226, 244, 250], [255, 255, 255], L),
    wood: mix([100, 76, 58], [150, 114, 84], L),
    woodD: mix([46, 37, 34], [96, 74, 60], L),
    inKeep: (px, py, p) => ko.some((r) => inRect(r, px, py, p)),
    clear: (px, py) => {
      let a = 1;
      for (const r of ko) {
        const d = Math.max(r[0] - px, px - r[0] - r[2], r[1] - py, py - r[1] - r[3]);
        a = Math.min(a, clamp((d + 4) / 26));
      }
      return a;
    },
    blocked: (bx, by, bw, bh) =>
      solid.some((r) => bx < r[0] + r[2] + 8 && bx + bw > r[0] - 8 && by < r[1] + r[3] + 8 && by + bh > r[1] - 8),
  };
}
