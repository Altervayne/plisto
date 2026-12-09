/*
 * Three Gravities: the inside corner of a stone room seen along its diagonal, drawn with Canvas 2D through the
 * canvas layer. Three staircases join the floor and the two walls into one loop, and each stair is shared by two
 * gravities (one group's tread is the other's riser). The scene is symmetric under a cyclic swap of the axes, so a
 * 120 degree roll on screen lands on the same architecture with another gravity upright. Real light and dark looks.
 *
 * Reactions: beat = every walker takes one step and the room is knocked a degree off true; bassMotion = the three
 * lamps sway; beatWeight = the lamp flames and halos; loudness = the arch light and its shafts; surge = the room
 * rolls to the next gravity, cut = it drifts back. Every beat, hit and surge reaction is gated on a nonzero drive,
 * so under Calm the scene moves only with time and the loudness.
 *
 * The room frames on the cover rect (the anchor in the corner place, where its dust shafts are the middle of the
 * stage). Each block of words gets a wash in the room's own shadow or paper tone: soft behind the title, deep and
 * flat behind the tag and the lyric box in the corner place. Walkers and lamps fade out before they reach a control.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { stageRects } from "./stageRects";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { VisRect } from "../../../../visRuntime/protocol";

type Rgb = [number, number, number];
type Pt2 = [number, number];
type V3 = [number, number, number];

interface Deco {
  plane: Path2D;
  planeAxis: number;
  tiles: Path2D;
  edge: number[];
  windowFrame: Path2D;
  window: Path2D[];
  windowGrad: number[];
  patch: Path2D;
  patchGrad: number[];
  beams: Path2D[];
  beamGrad: number[];
  doors: Path2D[];
  doorFrames: Path2D[];
  shadows: { path: Path2D; grad: number[] }[];
}

interface Cell {
  key: number;
  faces: { axis: number; q: number[] }[];
  tint: number;
}

interface Walker {
  g: number;
  off: number;
  key: number;
  x: number;
  y: number;
  a: number;
  k: number;
  dx: number;
  dy: number;
}

const C = Math.cos(Math.PI / 6);
const TAU = Math.PI * 2;
const THIRD = TAU / 3;
const AXIS2: Pt2[] = [
  [C, 0.5],
  [-C, 0.5],
  [0, -1],
];
const AXIS_ANGLE = [Math.PI / 6, (Math.PI * 5) / 6, -Math.PI / 2];
const LIGHT_ANGLE = (-115 * Math.PI) / 180;
const FAR = 60;
const LOOP = 24;
const PER_GROUP = 4;
const MOTES = 34;
const CORD = 15;

// How far before a control a walker or lamp has faded out, in CSS pixels.
const CONTROL_CLEAR = 16;
// The part of a lamp's halo, as a share of its radius, that keeps clear of a control.
const HALO_CLEAR = 0.5;
// The halo radius at rest, in room units, and how fast a lamp glides to its place, in seconds.
const HALO_REST = 2.3;
const LAMP_GLIDE = 0.15;
// Blocks of words this close to the tile join it as one tag, in CSS pixels.
const TAG_GAP = 40;

const proj = (v: V3): Pt2 => [(v[0] - v[1]) * C, (v[0] + v[1]) * 0.5 - v[2]];
const sigma = (v: V3): V3 => [v[2], v[0], v[1]];
const turn = (v: V3, k: number): V3 => {
  let r = v;
  for (let i = 0; i < k; i++) r = sigma(r);
  return r;
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mix3 = (a: Rgb, b: Rgb, t: number): Rgb => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const css = (c: Rgb, a = 1) => `rgba(${c[0] | 0}, ${c[1] | 0}, ${c[2] | 0}, ${a})`;
const ease = (t: number) => 1 - (1 - t) * (1 - t) * (1 - t);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const add = (o: V3, u: V3, a: number, v: V3, b: number): V3 => [
  o[0] + u[0] * a + v[0] * b,
  o[1] + u[1] * a + v[1] * b,
  o[2] + u[2] * a + v[2] * b,
];

/** Points from a flat list of coordinates, three to a point. */
const pts = (...n: number[]): V3[] =>
  Array.from({ length: n.length / 3 }, (_, i) => [n[i * 3], n[i * 3 + 1], n[i * 3 + 2]]);

function polyPath(pts3: V3[], k: number): Path2D {
  const p = new Path2D();
  pts3.forEach((v, i) => {
    const q = proj(turn(v, k));
    if (i) p.lineTo(q[0], q[1]);
    else p.moveTo(q[0], q[1]);
  });
  p.closePath();
  return p;
}

/** An arch in the plane (o, u, v): w wide, h tall, round top, shrunk by s about its base centre. */
function archPts(o: V3, u: V3, v: V3, w: number, h: number, s: number): V3[] {
  const ws = w * s;
  const hs = h * s;
  const r = ws / 2;
  const mid = w / 2;
  const pts = [add(o, u, mid - r, v, 0), add(o, u, mid - r, v, hs - r)];
  for (let i = 1; i < 12; i++) {
    const a = Math.PI - (i / 12) * Math.PI;
    pts.push(add(o, u, mid + Math.cos(a) * r, v, hs - r + Math.sin(a) * r));
  }
  pts.push(add(o, u, mid + r, v, hs - r), add(o, u, mid + r, v, 0));
  return pts;
}

/** The corner place's blocks of words: those near the tile merge with it into one tag, the rest stand alone. */
function wordBlocks(tile: VisRect | null, hush: VisRect[]): VisRect[] {
  if (!tile) return hush;
  let tag: VisRect = [...tile];
  const rest: VisRect[] = [];
  for (const r of hush) {
    const gap = Math.max(r[0] - tag[0] - tag[2], tag[0] - r[0] - r[2], r[1] - tag[1] - tag[3], tag[1] - r[1] - r[3]);
    if (gap < TAG_GAP) {
      const x0 = Math.min(tag[0], r[0]);
      const y0 = Math.min(tag[1], r[1]);
      tag = [x0, y0, Math.max(tag[0] + tag[2], r[0] + r[2]) - x0, Math.max(tag[1] + tag[3], r[1] + r[3]) - y0];
    } else rest.push(r);
  }
  return [tag, ...rest];
}

/** The programs Three Gravities compiles, for warming the shader cache ahead of the stage. */
export const THREE_GRAVITIES_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Static geometry, built for gravity z and turned twice.
function buildDeco(): Deco[] {
  const X: V3 = [1, 0, 0];
  const Y: V3 = [0, 1, 0];
  const Z: V3 = [0, 0, 1];
  const deco: Deco[] = [];
  for (let k = 0; k < 3; k++) {
    const g2 = (a: V3, b: V3) => {
      const pa = proj(turn(a, k));
      const pb = proj(turn(b, k));
      return [pa[0], pa[1], pb[0], pb[1]];
    };
    const win: V3 = [0, 1, 4];
    const tiles = new Path2D();
    for (let i = 2; i <= 18; i += 2) {
      const lines: [V3, V3][] = [
        [
          [i, 0, 0],
          [i, 18, 0],
        ],
        [
          [0, i, 0],
          [18, i, 0],
        ],
      ];
      for (const [a, b] of lines) {
        const pa = proj(turn(a, k));
        const pb = proj(turn(b, k));
        tiles.moveTo(pa[0], pa[1]);
        tiles.lineTo(pb[0], pb[1]);
      }
    }
    deco.push({
      plane: polyPath(pts(0, 0, 0, FAR, 0, 0, FAR, FAR, 0, 0, FAR, 0), k),
      planeAxis: (2 + k) % 3,
      tiles,
      edge: g2([0, 0, 0], [FAR, 0, 0]),
      windowFrame: polyPath(archPts(add(win, Y, -0.3, Z, -0.3), Y, Z, 4.1, 6.6, 1), k),
      window: [1, 0.74, 0.5, 0.28].map((s) => polyPath(archPts(win, Y, Z, 3.5, 6, s), k)),
      windowGrad: g2([0, 2.75, 4], [0, 2.75, 10]),
      patch: polyPath(pts(3.6, 1, 0, 3.6, 4.5, 0, 10.5, 5.6, 0, 10.5, 2.1, 0), k),
      patchGrad: g2([3.6, 2.75, 0], [10.5, 3.8, 0]),
      beams: [
        polyPath(pts(0, 1, 10, 0, 4.5, 10, 10.5, 5.6, 0, 10.5, 2.1, 0), k),
        polyPath(pts(0, 1, 4, 0, 4.5, 4, 3.6, 4.5, 0, 3.6, 1, 0), k),
      ],
      beamGrad: g2([0, 2.75, 7], [8, 3.5, 0]),
      doors: [polyPath(archPts([0, 8, 10], Y, Z, 2, 3.1, 1), k), polyPath(archPts([8, 0, 10], X, Z, 2, 3.1, 1), k)],
      doorFrames: [
        polyPath(archPts([0, 7.75, 10], Y, Z, 2.5, 3.4, 1), k),
        polyPath(archPts([7.75, 0, 10], X, Z, 2.5, 3.4, 1), k),
      ],
      shadows: [
        {
          path: polyPath(pts(0.5, 8.4, 0, 10.6, 8.4, 0, 10.6, 10.9, 0, 0.5, 10.9, 0), k),
          grad: g2([10.6, 9, 0], [1, 9, 0]),
        },
        {
          path: polyPath(pts(0, 8.4, 0.5, 0, 10.9, 0.5, 0, 10.9, 10.4, 0, 8.4, 10.4), k),
          grad: g2([0, 9, 10.4], [0, 9, 1]),
        },
      ],
    });
  }
  return deco;
}

// Blocks: three stairs (two lanes wide, three cells thick) and three columns, as unit cells.
function buildCells(): Cell[] {
  const cellSet = new Map<string, V3>();
  for (let k = 0; k < 3; k++) {
    const put = (v: V3) => {
      const c = turn(v, k);
      cellSet.set(c.join(","), c);
    };
    for (let x = 0; x <= 9; x++) {
      for (let z = 0; z <= 9; z++) {
        if (x + z >= 7 && x + z <= 9) {
          put([x, 8, z]);
          put([x, 9, z]);
        }
      }
    }
    for (let z = 0; z <= 5; z++) put([11, 5, z]);
    put([11, 5, 6]);
    put([12, 5, 6]);
    put([11, 4, 6]);
    put([11, 6, 6]);
    put([10, 5, 6]);
  }
  const has = (x: number, y: number, z: number) => cellSet.has(`${x},${y},${z}`);
  const cells: Cell[] = [];
  for (const [x, y, z] of cellSet.values()) {
    const faces: Cell["faces"] = [];
    const quad = (axis: number, pts: V3[]) => {
      const q: number[] = [];
      for (const p of pts) q.push(...proj(p));
      faces.push({ axis, q });
    };
    if (!has(x, y, z + 1)) quad(2, pts(x, y, z + 1, x + 1, y, z + 1, x + 1, y + 1, z + 1, x, y + 1, z + 1));
    if (!has(x + 1, y, z)) quad(0, pts(x + 1, y, z, x + 1, y + 1, z, x + 1, y + 1, z + 1, x + 1, y, z + 1));
    if (!has(x, y + 1, z)) quad(1, pts(x, y + 1, z, x + 1, y + 1, z, x + 1, y + 1, z + 1, x, y + 1, z + 1));
    if (faces.length)
      cells.push({
        key: x + y + z,
        faces,
        tint: (x * 7 + y * 13 + z * 29) % 4,
      });
  }
  cells.sort((a, b) => a.key - b.key);
  return cells;
}

export function createThreeGravities(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const x = layer.ctx;
  const deco = buildDeco();
  const cells = buildCells();

  // Walker route for gravity z: out of a door on the left wall, down one stair, up the next into a door.
  const route0: V3[] = [];
  for (let i = 0; i <= 8; i++) route0.push([i + 0.5, 8.5, 10 - i]);
  route0.push([9.5, 8.5, 2]);
  for (let y = 7; y >= 0; y--) route0.push([9.5, y + 0.5, 10 - y]);
  const ROUTE = route0.length;
  const routes = [0, 1, 2].map((k) => route0.map((p) => turn(p, k)));
  const upAxis = [2, 0, 1];
  const walkers: Walker[] = [];
  for (let g = 0; g < 3; g++) {
    for (let i = 0; i < PER_GROUP; i++) {
      walkers.push({
        g,
        off: i * (LOOP / PER_GROUP) + g * 2,
        key: 0,
        x: 0,
        y: 0,
        a: 0,
        k: 1,
        dx: 0,
        dy: 0,
      });
    }
  }
  const order = walkers.slice();

  // Lamps hang in front of everything, one per gravity; the cord runs off screen along that gravity's up.
  const lamp0: V3 = [11, 5.7, 12.95];
  const lamps = [0, 1, 2].map((k) => ({
    bob: turn(lamp0, k),
    up: turn([0, 0, 1], k),
    side: turn([0.7071, -0.7071, 0], k),
    // Where the lamp has been moved to keep clear of the controls, in CSS pixels.
    off: [0, 0] as Pt2,
    placed: false,
  }));

  // Dust in the shafts, as (along, across, depth) in the shaft; the shaft runs from the arch to its floor patch.
  const motes = [0, 1, 2].map(() =>
    Array.from({ length: MOTES }, (_, i) => ({
      u: (i * 0.618) % 1,
      v: (i * 0.371) % 1,
      w: (i * 0.733) % 1,
      s: 0.6 + ((i * 7) % 5) * 0.15,
    })),
  );
  const motePos = (m: { u: number; v: number; w: number }): V3 => [
    3.6 * m.u + 6.9 * m.w * m.u,
    1 + 3.5 * m.v + 1.1 * m.v * m.u * 0.3,
    (4 + 6 * m.w) * (1 - m.u),
  ];

  // Scene state. The eased values seed from the first frame, so a still reads its own signal.
  let seeded = false;
  let steps = 0;
  let stepT = 1;
  let stepDur = 0.2;
  let hop = 0.15;
  let idleClock = 0;
  let roll = 0;
  let rollVel = 0;
  let rollTarget = 0;
  let rollRate = 0.9;
  let sway = 0;
  let swayPhase = 0;
  let lum = 0.3;
  let beatEnv = 0;
  let kick = 0;
  let kickV = 0;
  let kickSign = 1;
  let controls: VisRect[] = [];

  /** 1 for a box clear of every control, falling to 0 as it comes within CONTROL_CLEAR of one. */
  function clearance(x0: number, y0: number, x1: number, y1: number): number {
    let k = 1;
    for (const r of controls) {
      const dx = Math.max(r[0] - x1, x0 - r[0] - r[2], 0);
      const dy = Math.max(r[1] - y1, y0 - r[1] - r[3], 0);
      k = Math.min(k, smooth(0, CONTROL_CLEAR, Math.hypot(dx, dy)));
    }
    return k;
  }

  /**
   * The shift that takes a lamp at `at`, with a clear radius `reach`, out of the zone around every control. It
   * leaves by the nearest edge that keeps it on the stage.
   */
  function lampShift(at: Pt2, reach: number, w: number, h: number): Pt2 {
    const m = reach + CONTROL_CLEAR;
    let px = at[0];
    let py = at[1];
    for (let pass = 0; pass < 2; pass++) {
      for (const r of controls) {
        const l = r[0] - m;
        const rt = r[0] + r[2] + m;
        const t = r[1] - m;
        const b = r[1] + r[3] + m;
        if (px <= l || px >= rt || py <= t || py >= b) continue;
        const outs: Pt2[] = [
          [l, py],
          [rt, py],
          [px, t],
          [px, b],
        ];
        outs.sort((p, q) => Math.hypot(p[0] - px, p[1] - py) - Math.hypot(q[0] - px, q[1] - py));
        const onStage = outs.find((o) => o[0] >= reach && o[0] <= w - reach && o[1] >= reach && o[1] <= h - reach);
        [px, py] = onStage ?? outs[0];
      }
    }
    return [px - at[0], py - at[1]];
  }

  /** A hooded figure standing on its own gravity: robe, hood, and two feet that trade places on the step. */
  function drawWalker(wk: Walker, ink: string, rim: string, t: number) {
    const up = AXIS2[upAxis[wk.g]];
    const px = -up[1];
    const py = up[0];
    const swing = Math.sin(Math.PI * t);
    const lift = hop * swing;
    const fl = Math.hypot(wk.dx, wk.dy) || 1;
    const fx = wk.dx / fl;
    const fy = wk.dy / fl;
    const side = fx * px + fy * py >= 0 ? 1 : -1;
    const wx = wk.x + up[0] * lift;
    const wy = wk.y + up[1] * lift;
    const P = (a: number, b: number): Pt2 => [wx + px * a * side + up[0] * b, wy + py * a * side + up[1] * b];
    const lean = 0.06 * swing;
    x.save();
    x.globalAlpha = wk.a * wk.k;
    x.fillStyle = ink;
    const stride = 0.16 * Math.cos(Math.PI * t);
    for (const s of [stride, -stride]) {
      const q = P(s, 0.02);
      x.beginPath();
      x.ellipse(q[0], q[1], 0.1, 0.06, Math.atan2(py, px), 0, TAU);
      x.fill();
    }
    const a0 = P(-0.26, 0.08);
    const a1 = P(-0.15 + lean, 0.86);
    const b1 = P(0.15 + lean, 0.86);
    const b0 = P(0.26, 0.08);
    const m = P(0, 0.14);
    const hc = P(lean * 1.6, 1.1);
    const c0 = P(-0.2, 0.5);
    const c1 = P(-0.16 + lean, 1.32);
    const c2 = P(0.04 + lean, 1.3);
    const c3 = P(0.2 + lean, 1.22);
    const c4 = P(0.2, 0.5);
    x.beginPath();
    x.moveTo(a0[0], a0[1]);
    x.quadraticCurveTo(c0[0], c0[1], a1[0], a1[1]);
    x.quadraticCurveTo(c1[0], c1[1], c2[0], c2[1]);
    x.quadraticCurveTo(c3[0], c3[1], b1[0], b1[1]);
    x.quadraticCurveTo(c4[0], c4[1], b0[0], b0[1]);
    x.quadraticCurveTo(m[0], m[1], a0[0], a0[1]);
    x.fill();
    x.strokeStyle = rim;
    x.lineWidth = 0.035;
    x.beginPath();
    x.moveTo(a0[0], a0[1]);
    x.quadraticCurveTo(c0[0], c0[1], a1[0], a1[1]);
    x.stroke();
    x.fillStyle = rim;
    x.beginPath();
    x.arc(hc[0] + px * side * 0.05, hc[1] + py * side * 0.05, 0.055, 0, TAU);
    x.fill();
    x.restore();
  }

  return {
    mode: "image",
    bloom: 0,
    exposure: 1,
    inkGain: 1,
    trail: null,
    // The scene paints its own vignette.
    vignette: 0,
    draw(f: Frame) {
      layer.begin();
      const { dpr } = kit.size;
      const rects = stageRects(kit.geo, kit.size);
      const w = rects.width;
      const h = rects.height;
      controls = rects.controls.map((c) => c.rect);
      const s = f.sig;
      const dt = f.dt;
      const L = f.light ? 1 : 0;
      const live = f.playing && s.drive > 0;

      if (!seeded) {
        seeded = true;
        lum = clamp01(s.loudness);
      }

      // Beat: one step for every walker. Calm walks on a slow clock; paused stands still.
      stepT = Math.min(1, stepT + dt / stepDur);
      if (live && s.beat > 0 && stepT > 0.55) {
        steps++;
        stepT = 0;
        stepDur = 0.2;
        hop = 0.1 + 0.2 * Math.min(1, s.beat);
        kickV += kickSign * 0.22 * (0.5 + 0.5 * Math.min(1, s.beatWeight || s.beat));
        kickSign = -kickSign;
      } else if (f.playing && s.drive === 0) {
        idleClock += dt;
        if (idleClock > 2.6) {
          idleClock = 0;
          steps++;
          stepT = 0;
          stepDur = 1.1;
          hop = 0.05;
        }
      }
      beatEnv = Math.max(beatEnv * Math.exp(-dt / 0.22), live ? Math.min(1, s.beatWeight) : 0);

      // Surge rolls to the next gravity, cut drifts one back.
      if (live && s.surge > 0) {
        rollTarget++;
        rollRate = 0.9;
      }
      if (live && s.cut > 0 && rollTarget > 0) {
        rollTarget--;
        rollRate = 0.5;
      }
      rollVel += (rollRate * rollRate * (rollTarget - roll) - 2 * rollRate * rollVel) * dt;
      roll += rollVel * dt;
      kickV += (-60 * kick - 7 * kickV) * dt;
      kick += kickV * dt;
      const rollAngle = -roll * THIRD + kick;

      const swayAim = live ? Math.min(1, s.bassMotion) : 0;
      sway += (swayAim - sway) * (1 - Math.exp(-dt / (swayAim > sway ? 0.12 : 1.4)));
      swayPhase += dt * 1.7;
      lum += (clamp01(s.loudness + 0.03 * Math.sin(f.t * 0.5)) - lum) * (1 - Math.exp(-dt / 0.25));
      const glow = 0.16 + 0.84 * Math.pow(lum, 1.2);

      // Stone ramp: shadow, mid, pale; a little of the cover in the mid tone.
      const pal = f.palette;
      const p: Rgb[] = [0, 1, 2].map((i): Rgb => [pal[i * 3] * 255, pal[i * 3 + 1] * 255, pal[i * 3 + 2] * 255]);
      const c0 = mix3([9, 10, 17], [66, 62, 72], L);
      const c1 = mix3(mix3([50, 54, 72], [158, 152, 150], L), p[1], 0.08);
      const c2 = mix3([142, 148, 164], [240, 234, 222], L);
      const ink = mix3([4, 5, 10], [34, 31, 40], L);
      const lift = 0.8 + 0.2 * lum;
      const tone = (t: number): Rgb => {
        const v = clamp01(t * lift);
        return v < 0.5 ? mix3(c0, c1, v * 2) : mix3(c1, c2, v * 2 - 1);
      };
      const shade = [0, 1, 2].map((a) => 0.5 + 0.5 * Math.cos(AXIS_ANGLE[a] + rollAngle - LIGHT_ANGLE));
      const faceCol = shade.map((sh) => [0.93, 0.97, 1, 1.04].map((m) => css(tone(sh * m))));
      const inkCss = (a: number) => css(ink, a);
      const lightCol = (i: number): Rgb => mix3(mix3([196, 214, 255], [255, 226, 170], L), p[i % 3], 0.22);

      const cv = rects.cover;
      const cw = cv[2];
      const fit = Math.min(w / 21, h / 17);
      const u = Math.min(Math.max(fit, cw * 0.14), fit * 1.3);
      const cx = mix(w / 2, cv[0] + cw / 2, 0.6);
      const cy = mix(h / 2, cv[1] + cv[3] / 2, 0.6);
      const sc = u * (1 + 0.012 * sway);
      const cosR = Math.cos(rollAngle);
      const sinR = Math.sin(rollAngle);
      /** A point of the room in CSS pixels on the stage. */
      const toStage = (px: number, py: number): Pt2 => [
        cx + sc * (px * cosR - py * sinR),
        cy + sc * (px * sinR + py * cosR),
      ];
      const inRoom = () => {
        x.setTransform(dpr, 0, 0, dpr, 0, 0);
        x.translate(cx, cy);
        x.rotate(rollAngle);
        x.scale(sc, sc);
      };

      x.fillStyle = css(c0);
      x.fillRect(0, 0, w, h);
      inRoom();
      x.lineJoin = "round";

      // The three planes of the corner.
      for (const d of deco) {
        x.fillStyle = css(tone(shade[d.planeAxis] * 0.9));
        x.fill(d.plane);
      }
      x.lineWidth = 0.03;
      x.strokeStyle = inkCss(0.13);
      for (const d of deco) x.stroke(d.tiles);
      const pit = x.createRadialGradient(0, 0, 0, 0, 0, 11);
      pit.addColorStop(0, inkCss(0.7));
      pit.addColorStop(0.5, inkCss(0.28));
      pit.addColorStop(1, inkCss(0));
      x.fillStyle = pit;
      x.fillRect(-11, -11, 22, 22);
      x.lineWidth = 0.06;
      x.strokeStyle = inkCss(0.45);
      x.beginPath();
      for (const d of deco) {
        x.moveTo(d.edge[0], d.edge[1]);
        x.lineTo(d.edge[2], d.edge[3]);
      }
      x.stroke();

      // Stair shadows, light patches, arches and doors, all lying on the planes.
      deco.forEach((d, k) => {
        for (const sh of d.shadows) {
          const g = x.createLinearGradient(sh.grad[0], sh.grad[1], sh.grad[2], sh.grad[3]);
          g.addColorStop(0, inkCss(0.5));
          g.addColorStop(1, inkCss(0));
          x.fillStyle = g;
          x.fill(sh.path);
        }
        const lc = lightCol(k);
        const pg = x.createLinearGradient(d.patchGrad[0], d.patchGrad[1], d.patchGrad[2], d.patchGrad[3]);
        pg.addColorStop(0, css(lc, 0.72 * glow));
        pg.addColorStop(1, css(lc, 0));
        x.fillStyle = pg;
        x.fill(d.patch);

        x.fillStyle = css(tone(shade[(d.planeAxis + 1) % 3] * 0.9 + 0.12));
        x.fill(d.windowFrame);
        x.fillStyle = inkCss(0.94);
        x.fill(d.window[0]);
        const wg = x.createLinearGradient(d.windowGrad[0], d.windowGrad[1], d.windowGrad[2], d.windowGrad[3]);
        wg.addColorStop(0, css(lc, 0.34 * glow));
        wg.addColorStop(1, css(lc, 0.12 * glow));
        x.fillStyle = wg;
        for (const pth of d.window) x.fill(pth);
        x.lineWidth = 0.05;
        x.strokeStyle = inkCss(0.5);
        x.stroke(d.window[0]);

        d.doors.forEach((door, i) => {
          x.fillStyle = css(tone(shade[(d.planeAxis + 1) % 3] * 0.9 + 0.1));
          x.fill(d.doorFrames[i]);
          x.fillStyle = inkCss(0.92);
          x.fill(door);
        });
      });

      // Walkers: place, then draw between the blocks in depth order. One that nears a control fades out.
      const e = ease(stepT);
      for (const wk of walkers) {
        const idx = (((steps + wk.off) % LOOP) + LOOP) % LOOP;
        const r = routes[wk.g];
        let a = 1;
        let from = idx - 1;
        let to = idx;
        if (idx === 0) {
          from = 0;
          a = e;
        } else if (idx === ROUTE) {
          to = ROUTE - 1;
          a = 1 - e;
        } else if (idx > ROUTE) a = 0;
        wk.a = a;
        if (a <= 0) {
          wk.key = 1e9;
          continue;
        }
        const A = r[from];
        const B = r[to];
        const p3: V3 = [mix(A[0], B[0], e), mix(A[1], B[1], e), mix(A[2], B[2], e)];
        const p2 = proj(p3);
        const d2 = proj([B[0] - A[0], B[1] - A[1], B[2] - A[2]]);
        wk.x = p2[0];
        wk.y = p2[1];
        wk.dx = d2[0];
        wk.dy = d2[1];
        wk.key = p3[0] + p3[1] + p3[2] - 0.5;
        const up = AXIS2[upAxis[wk.g]];
        const foot = toStage(wk.x, wk.y);
        const head = toStage(wk.x + up[0] * 1.5, wk.y + up[1] * 1.5);
        const pad = 0.35 * sc;
        wk.k = clearance(
          Math.min(foot[0], head[0]) - pad,
          Math.min(foot[1], head[1]) - pad,
          Math.max(foot[0], head[0]) + pad,
          Math.max(foot[1], head[1]) + pad,
        );
      }
      order.sort((a, b) => a.key - b.key);
      const walkerInk = [0, 1, 2].map((g) => css(mix3(mix3([18, 18, 26], [40, 36, 46], L), p[g], 0.12)));
      const walkerRim = css(mix3([255, 236, 200], [255, 250, 240], L), 0.55 + 0.3 * glow);
      const show = (wk: Walker) => wk.a * wk.k > 0.005;
      let j = 0;
      x.lineWidth = 0.035;
      x.strokeStyle = inkCss(0.3);
      for (const cell of cells) {
        while (j < order.length && order[j].key < cell.key) {
          if (show(order[j])) drawWalker(order[j], walkerInk[order[j].g], walkerRim, stepT);
          j++;
        }
        for (const face of cell.faces) {
          const q = face.q;
          x.fillStyle = faceCol[face.axis][cell.tint];
          x.beginPath();
          x.moveTo(q[0], q[1]);
          x.lineTo(q[2], q[3]);
          x.lineTo(q[4], q[5]);
          x.lineTo(q[6], q[7]);
          x.closePath();
          x.fill();
          x.stroke();
        }
      }
      for (; j < order.length; j++) if (show(order[j])) drawWalker(order[j], walkerInk[order[j].g], walkerRim, stepT);

      // Light shafts from the arches, as two thin sheets each.
      deco.forEach((d, k) => {
        const lc = lightCol(k);
        const bg = x.createLinearGradient(d.beamGrad[0], d.beamGrad[1], d.beamGrad[2], d.beamGrad[3]);
        bg.addColorStop(0, css(lc, 0.2 * glow));
        bg.addColorStop(1, css(lc, 0));
        x.fillStyle = bg;
        for (const b of d.beams) x.fill(b);
      });

      // Dust: each shaft's motes sink along that shaft's gravity.
      motes.forEach((list, k) => {
        const lc = lightCol(k);
        x.fillStyle = css(mix3(lc, [255, 255, 255], 0.5));
        for (const m of list) {
          m.u += dt * 0.025 * m.s * (f.playing ? 1 : 0.3);
          if (m.u > 1) {
            m.u -= 1;
            m.v = (m.v + 0.377) % 1;
          }
          const q = proj(turn(motePos(m), k));
          const wob = 0.08 * Math.sin(f.t * 0.7 * m.s + m.v * 20);
          x.globalAlpha = (0.25 + 0.6 * glow) * Math.sin(Math.PI * m.u) * mix(1, 0.7, L);
          x.beginPath();
          x.arc(q[0] + wob, q[1] + wob * 0.5, 0.022 + 0.012 * m.s, 0, TAU);
          x.fill();
        }
      });
      x.globalAlpha = 1;

      // Lamps: bass sways them, the beat lifts the flame. A lamp fades before it reaches a control, and
      // nothing of it is drawn over one.
      x.save();
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (const r of controls) {
        x.beginPath();
        x.rect(0, 0, w, h);
        x.rect(r[0], r[1], r[2], r[3]);
        x.clip("evenodd");
      }
      inRoom();
      lamps.forEach((lp, k) => {
        const ang = (0.03 + 0.26 * sway) * Math.sin(swayPhase + k * 2.1);
        const ca = Math.cos(ang) * CORD;
        const sa = Math.sin(ang) * CORD;
        const pivot = add(lp.bob, lp.up, CORD, lp.side, 0);
        const swung = proj(add(pivot, lp.up, -ca, lp.side, sa));
        const top = proj(pivot);
        const up = AXIS2[upAxis[k]];
        const px = -up[1];
        const py = up[0];
        const lc = mix3([255, 244, 220], p[k], 0.45);
        const rad = HALO_REST + 0.7 * beatEnv;
        const was = toStage(swung[0], swung[1]);
        const reach = HALO_REST * HALO_CLEAR * sc;
        const aim = lampShift(was, reach, w, h);
        if (lp.placed) {
          const glide = 1 - Math.exp(-dt / LAMP_GLIDE);
          lp.off = [lp.off[0] + (aim[0] - lp.off[0]) * glide, lp.off[1] + (aim[1] - lp.off[1]) * glide];
        } else {
          lp.off = aim;
          lp.placed = true;
        }
        // The shift in room units: the stage rotated back and scaled down.
        const bob: Pt2 = [
          swung[0] + (lp.off[0] * cosR + lp.off[1] * sinR) / sc,
          swung[1] + (lp.off[1] * cosR - lp.off[0] * sinR) / sc,
        ];
        const fade = clearance(
          was[0] + lp.off[0] - reach,
          was[1] + lp.off[1] - reach,
          was[0] + lp.off[0] + reach,
          was[1] + lp.off[1] + reach,
        );
        x.globalAlpha = fade;
        x.lineWidth = 0.05;
        x.strokeStyle = inkCss(0.85);
        x.beginPath();
        x.moveTo(top[0], top[1]);
        x.lineTo(bob[0] + up[0] * 0.4, bob[1] + up[1] * 0.4);
        x.stroke();
        const halo = x.createRadialGradient(bob[0], bob[1], 0, bob[0], bob[1], rad);
        const ha = (0.2 + 0.25 * lum + 0.3 * beatEnv) * mix(1, 0.75, L);
        halo.addColorStop(0, css(lc, ha));
        halo.addColorStop(0.35, css(lc, ha * 0.35));
        halo.addColorStop(1, css(lc, 0));
        x.fillStyle = halo;
        x.fillRect(bob[0] - rad, bob[1] - rad, rad * 2, rad * 2);
        x.fillStyle = inkCss(0.95);
        x.beginPath();
        x.moveTo(bob[0] + up[0] * 0.42, bob[1] + up[1] * 0.42);
        x.lineTo(bob[0] + px * 0.26, bob[1] + py * 0.26);
        x.lineTo(bob[0] - up[0] * 0.34, bob[1] - up[1] * 0.34);
        x.lineTo(bob[0] - px * 0.26, bob[1] - py * 0.26);
        x.closePath();
        x.fill();
        x.fillStyle = css(mix3(lc, [255, 255, 255], 0.4), 0.75 + 0.25 * beatEnv);
        x.beginPath();
        x.arc(bob[0], bob[1], 0.12 + 0.05 * beatEnv, 0, TAU);
        x.fill();
      });
      x.restore();
      x.globalAlpha = 1;

      // Screen-space vignette.
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      const reach = Math.hypot(w, h) * 0.5;
      const vg = x.createRadialGradient(w / 2, h / 2, reach * 0.45, w / 2, h / 2, reach);
      vg.addColorStop(0, inkCss(0));
      vg.addColorStop(1, inkCss(mix(0.6, 0.32, L)));
      x.fillStyle = vg;
      x.fillRect(0, 0, w, h);

      // A wash behind each block of words, in the stone's own shadow or paper tone. In the corner place the
      // blocks are the tag (tile and words together) and the lyric box, each held deep and flat, since the room
      // runs on behind them on every side.
      const washC = mix3(mix3(c0, c1, 0.3), mix3(c1, c2, 0.75), L);
      const deepC = mix3(c0, mix3(c1, c2, 0.85), L);
      const corner = rects.place === "corner";
      for (const tx of corner ? wordBlocks(rects.tile, rects.hush) : rects.hush) {
        const tr = Math.max(tx[2], tx[3]) * 0.8;
        x.save();
        x.translate(tx[0] + tx[2] / 2, tx[1] + tx[3] / 2);
        x.scale(1, Math.min(1, (tx[3] + 70) / (tx[2] + 70)));
        const tw = x.createRadialGradient(0, 0, tr * 0.2, 0, 0, tr);
        if (corner) {
          tw.addColorStop(0, css(deepC, 0.74));
          tw.addColorStop(0.62, css(deepC, 0.6));
          tw.addColorStop(1, css(deepC, 0));
        } else {
          tw.addColorStop(0, css(washC, 0.55));
          tw.addColorStop(1, css(washC, 0));
        }
        x.fillStyle = tw;
        x.beginPath();
        x.arc(0, 0, tr, 0, TAU);
        x.fill();
        x.restore();
      }

      layer.present();
    },
    dispose() {
      layer.dispose();
    },
  };
}
