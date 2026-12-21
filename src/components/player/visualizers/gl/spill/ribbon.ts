/*
 * Spill's layout: where the cassette sits, the ribbon it has thrown, and which way the pencil in its hub leans. The
 * ribbon is grown once per layout by steering a stiff tape from the tape window: a heading integrated in fixed steps,
 * with slow wander, loops of a varying radius, and a turn away whenever the look-ahead meets a working part or the
 * stage edge. Its curvature is capped near three widths, so it never folds over itself.
 */

// -- Local Imports --
import { analogFrame, blocked, inside, seeded, spots } from "../shared/analog";
import { TAU, clamp } from "../shared/lines";
import { quietRects } from "../shared/rings";

// -- Type Imports --
import type { MockStage } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** The step the ribbon is grown at, in CSS pixels. */
export const RIBBON_STEP = 3;

export interface RibbonPoint {
  x: number;
  y: number;
  // Arc length from the shell.
  s: number;
  // How far into a loop the point lies, 0 outside one and 1 at its middle.
  loop: number;
  // The centre of the loop the point is on, or the point itself.
  cx: number;
  cy: number;
  // The twist phase in half turns.
  tw: number;
}

export interface SpillLayout {
  // The cassette's rect: x, y, w, h.
  cas: VisRect;
  // The ribbon's half width.
  hw: number;
  pts: RibbonPoint[];
  // The pencil's resting lean from upright, in radians.
  lean: number;
}

// The pencil's leans from upright, in the order they are tried; past these it would lie on the shell.
const LEANS = [0.35, -0.35, 0.7, -0.7, 0];
// The cassette's width range, and the room it keeps from the stage's top and outer sides.
const CW_MIN = 120;
const CW_MAX = 260;
const TOP = 24;
const SIDE = 16;

/** True in the Player with the cover centered: the cover lies on the tape like a dropped sleeve. */
const isNarrow = (st: MockStage) => st.layout === "player" && st.geo.place !== "corner";

/** Grows the ribbon from the cassette's tape window. */
export function growRibbon(st: MockStage, cas: VisRect, hw: number): RibbonPoint[] {
  const F = analogFrame(st);
  const R = seeded(7 + Math.round(st.w) * 3 + Math.round(st.h));
  // Under a centered Player cover the ribbon may run; the words and controls stay walls.
  const soft = isNarrow(st);
  const under = (x: number, y: number) => soft && inside(x, y, [st.geo.cover]);
  const walls = soft
    ? quietRects(st.geo)
        .concat(st.geo.controls.map((q) => q.rect), st.geo.avoid)
        .map((r): VisRect => [r[0] - 16, r[1] - 16, r[2] + 32, r[3] + 32])
    : blocked(st, 16);
  const x0 = F.x0 + 14;
  const x1 = F.x1 - 14;
  const y0 = 10;
  const y1 = F.floor - 26;
  const free = (x: number, y: number) => x > x0 && x < x1 && y > y0 && y < y1 && !inside(x, y, walls);
  const total = clamp((F.w * 2.4 + F.floor * 1.2) * (soft ? 1.4 : 1), 1500, 4200);
  const kMax = 1 / (hw * 3.2);
  let x = cas[0] + cas[2] * 0.36;
  let y = cas[1] + cas[3] + 2;
  // Leave toward the most open side: the heading of a fan that runs free longest.
  let best = Math.PI / 2;
  let bestRun = -1;
  for (let a = 0; a < TAU; a += 0.2) {
    let run = 0;
    while (run < 600 && free(x + Math.cos(a) * (run + 30), y + Math.sin(a) * (run + 30))) run += 10;
    const down = Math.sin(a) > -0.2 ? 40 : 0;
    if (run + down > bestRun) {
      bestRun = run + down;
      best = a;
    }
  }
  let h = best;
  let s = 0;
  let nextLoop = 60 + R() * 120;
  let loop: { at: number; len: number; dir: number; cx: number; cy: number } | null = null;
  const wph = R() * TAU;
  const pts: RibbonPoint[] = [{ x, y, s: 0, loop: 0, cx: x, cy: y, tw: 0 }];
  while (s < total) {
    let k = 0.004 * Math.sin(s / 170 + wph) + 0.003 * Math.sin(s / 61 + wph * 2);
    // Under the cover the ribbon only crosses: no loops nobody would see, and little wander.
    if (under(x, y)) k *= 0.25;
    if (!loop && s > nextLoop && !under(x, y)) {
      const r = 18 + R() * (st.layout === "ambient" ? 46 : 30);
      const dir = R() < 0.5 ? -1 : 1;
      loop = dir < 0
        ? { at: s, len: TAU * r * 1.08, dir, cx: x + Math.sin(h) * r, cy: y - Math.cos(h) * r }
        : { at: s, len: TAU * r * 1.08, dir, cx: x - Math.sin(h) * r, cy: y + Math.cos(h) * r };
    }
    let lu = 0;
    if (loop) {
      const u = (s - loop.at) / loop.len;
      if (u >= 1) {
        loop = null;
        nextLoop = s + 30 + R() * (60 + s * 0.12);
      } else {
        lu = u;
        // An uneven loop: tighter in its middle, opening at both ends, a full circle in all.
        k = loop.dir * (TAU / loop.len) * (0.55 + 0.9 * Math.sin(Math.PI * u) ** 2);
      }
    }
    // Near the stage edge, lean back toward the middle so the ribbon does not run along the frame.
    const edge = Math.min(x - x0, x1 - x, y - y0, y1 - y);
    if (edge < 70 && !loop) {
      const want = Math.atan2((y0 + y1) / 2 - y, (x0 + x1) / 2 - x);
      k += clamp(Math.sin(want - h), -1, 1) * kMax * 0.35 * (1 - edge / 70);
    }
    // Look ahead; steer to the freer side when the way is shut.
    const la = 46;
    if (!free(x + Math.cos(h) * la, y + Math.sin(h) * la)) {
      let l = 0;
      let r = 0;
      for (let d = 8; d <= 80; d += 8) {
        if (free(x + Math.cos(h - 0.7) * d, y + Math.sin(h - 0.7) * d)) l++;
        if (free(x + Math.cos(h + 0.7) * d, y + Math.sin(h + 0.7) * d)) r++;
      }
      k = (r >= l ? 1 : -1) * kMax * 0.8;
      if (loop) {
        loop = null;
        nextLoop = s + 120 + R() * 200;
      }
      lu = 0;
    }
    h += clamp(k, -kMax, kMax) * RIBBON_STEP;
    x += Math.cos(h) * RIBBON_STEP;
    y += Math.sin(h) * RIBBON_STEP;
    s += RIBBON_STEP;
    // A ribbon that reaches the edge stops short of it: the free end lies on the table, not cut by the frame.
    if (x < x0 - 6 || x > x1 + 6 || y < 2 || y > F.floor - 12) {
      pts.length = Math.max(2, pts.length - 24);
      break;
    }
    pts.push({ x, y, s, loop: loop ? Math.sin(Math.PI * lu) : 0, cx: loop ? loop.cx : x, cy: loop ? loop.cy : y, tw: 0 });
  }
  // Twist: half turns at an uneven pitch along the ribbon.
  let ph = 0;
  for (const p of pts) {
    p.tw = ph;
    ph += RIBBON_STEP / (110 + 90 * Math.sin(p.s / 400 + wph) ** 2);
  }
  return pts;
}

/** The cassette's spot, the ribbon and the pencil's lean for a stage. */
export function laySpill(st: MockStage): SpillLayout {
  const F = analogFrame(st);
  // In the narrow Player the cassette sits low in its column, so the ribbon has the whole column to climb.
  const sp = isNarrow(st)
    ? spots(st, 4, { pad: 8 })
        .filter((r) => r[2] >= 110 && r[3] >= 120)
        .map((r): VisRect => (r[3] > r[2] * 1.2 ? [r[0], r[1] + r[3] - r[2] * 1.1, r[2], r[2] * 1.1] : r))
        .sort((a, b) => b[1] - a[1])
    : spots(st, 4, { square: true, pad: 8 });
  if (sp.length === 0) sp.push([F.x0 + 20, 20, 200, 200]);
  const walls = blocked(st, 6);
  // The pencil stands in the right hub, leaning the way that keeps its end clear of the working parts and inside
  // the stage.
  const standing = (cas: VisRect) => {
    const [x, y, cw, ch] = cas;
    const Lp = ch * 1.05;
    return LEANS.find((a) =>
      [0.5, 0.75, 1].every((u) => {
        const px = x + cw * 0.7 + Math.sin(a) * Lp * u;
        const py = y + ch * 0.44 - Math.cos(a) * Lp * u;
        return py > 6 && px > F.x0 + 6 && px < F.x1 - 6 && !inside(px, py, walls);
      }),
    );
  };
  // A spot is taken only where the cassette and its standing pencil fit: at the cassette's own place in the spot
  // first, then lower in it or against either side.
  const fit = (home: VisRect, cw: number): { cas: VisRect; lean: number } | null => {
    const ch = cw * 0.63;
    const y0 = home[1] + home[3] / 2 - ch / 2 - ch * 0.12;
    const xs = [home[0] + home[2] / 2 - cw / 2, home[0], home[0] + home[2] - cw]
      .map((x) => clamp(x, SIDE, st.w - SIDE - cw));
    for (let y = y0; y <= Math.max(y0, home[1] + home[3] - ch); y += 4) {
      if (y < TOP) continue;
      for (const x of xs) {
        const cas: VisRect = [x, y, cw, ch];
        const lean = standing(cas);
        if (lean !== undefined) return { cas, lean };
      }
    }
    return null;
  };
  const sizeOf = (home: VisRect) => clamp(Math.min(home[2], home[3] * 1.5) * 0.78, CW_MIN, CW_MAX);
  // Every spot is tried at full size before the cassette is made smaller.
  let got: { cas: VisRect; lean: number } | null = null;
  for (let shrink = 0; !got && sp.some((h) => sizeOf(h) - shrink >= CW_MIN); shrink += 10) {
    for (const home of sp) {
      const cw = sizeOf(home) - shrink;
      if (cw < CW_MIN) continue;
      got = fit(home, cw);
      if (got) break;
    }
  }
  if (!got) {
    const home = sp[0];
    const cw = sizeOf(home);
    const ch = cw * 0.63;
    const y = Math.max(TOP, home[1] + home[3] / 2 - ch / 2 - ch * 0.12);
    got = { cas: [home[0] + home[2] / 2 - cw / 2, y, cw, ch], lean: LEANS[0] };
  }
  const hw = clamp(got.cas[2] * 0.019, 3, 4.6);
  return { cas: got.cas, hw, pts: growRibbon(st, got.cas, hw), lean: got.lean };
}
