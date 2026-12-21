/*
 * Lays Mosaic's floor to its plan, zone by zone from the emblema or the rosette outward. A generator, so a scene can
 * spread the work over frames; the mason's count only grows, and a finished stone never changes.
 */

// -- Local Imports --
import { courses, frameStrip, layChain, layPlain, layRosette, layScales, layScroll, layTwist, layWheel, ringStrip, wheelRings } from "./motifs";
import { growRect } from "./plan";

// -- Type Imports --
import type { Mason } from "./mason";
import type { FloorPlan } from "./plan";
import type { StoneBox } from "./stones";

/** The radius of the outer field's scales, in floor stones. */
export const SCALE = 5.6;

/** The width of the scroll round the wheel, in floor stones. */
export const SCROLL = 6.6;

/** The order of the plain stones, which are down before the music starts. */
const ALWAYS = -1;

/** Where the wheel's own rings start and end. */
export function wheelSpan(p: FloorPlan): [number, number] {
  const inner = p.corner ? p.hub + p.twist + p.u * 1.4 : p.hub * 0.98;
  return [inner, p.rim - (SCROLL + 1.6) * p.u];
}

export function* pave(m: Mason, p: FloorPlan, box: StoneBox, R: () => number): Generator<void, void> {
  const u = p.u;
  const fine = u * 0.78;
  const [a, b, c] = box.marbles;
  const plain = () => {
    m.zone = { from: ALWAYS, to: ALWAYS, band: -1, glint: 0 };
  };

  // The emblema stands in its own tray: nothing is laid under it.
  plain();
  m.reserve(p.tile[0] - 1, p.tile[1] - 1, p.tile[2] + 2, p.tile[3] + 2);

  // A fillet of light stone and one of dark hold the tile, then the mat runs out to the first border.
  const rim = u * (p.corner ? 0.55 : 0.7);
  courses(m, R, frameStrip(growRect(p.tile, 1.5), p.tileRad, rim), 0, rim, 1, fine, () => box.line, false);
  layPlain(m, R, p.mat, fine, box.quiet);
  yield;
  for (const q of [...p.panels, ...(p.corner ? [p.mat] : [])]) {
    const st = frameStrip(q, u * 0.6, u * 3);
    courses(m, R, st, 0, u * 0.75, 1, u * 0.9, () => box.line, false);
    courses(m, R, st, u * 0.75, u * 2.25, 2, u * 0.9, () => b.base, false);
    courses(m, R, st, u * 2.25, u * 3, 1, u * 0.9, () => box.line, false);
    layPlain(m, R, q, fine, box.quiet);
    yield;
  }
  if (p.foot < p.h) {
    const rule = u * 0.8;
    courses(m, R, { len: p.w, at: (s, d) => [s, p.foot + d] }, 0, rule, 1, u, () => box.mid, false);
    layPlain(m, R, [0, p.foot + rule, p.w, p.h - p.foot - rule], u, box.quiet, 0.5);
    yield;
  }

  // The first border: round the mat, or round the rosette.
  if (p.corner) {
    m.zone = { from: 0.02, to: 0.16, band: 2, glint: 1 };
    yield* layRosette(m, R, p.cx, p.cy, p.hub, u, box);
    m.zone = { from: 0.14, to: 0.3, band: 5, glint: 1 };
    const st = ringStrip(p.cx, p.cy, p.hub, p.twist);
    yield* layTwist(m, R, st, p.twist, u * 0.8, box, b, c);
    courses(m, R, ringStrip(p.cx, p.cy, p.hub + p.twist, u * 1.4), 0, u * 1.4, 2, u, (k) => (k ? box.line : a.deep), false);
  } else {
    m.zone = { from: 0, to: 0.14, band: 1, glint: 1 };
    const st = frameStrip(p.mat, u * 1.2, p.twist + u * 3);
    courses(m, R, st, 0, u * 1.5, 2, u * 0.85, (k) => (k ? a.deep : box.line), false);
    const inner = growRect(p.mat, u * 1.5);
    yield* layTwist(m, R, frameStrip(inner, u * 2.4, p.twist), p.twist, u * 0.82, box, a, b);
    courses(m, R, frameStrip(growRect(inner, p.twist), u * 2.4 + p.twist, u * 1.6), 0, u * 1.6, 2, u * 0.85, (k) => (k ? box.line : a.deep), false);
  }
  yield;

  // The scroll and its fillets close the wheel. They go down before the wheel's rings are fitted inside them.
  const [r0, r1] = wheelSpan(p);
  m.zone = { from: 0.62, to: 0.76, band: 15, glint: 1 };
  const w = SCROLL * u;
  courses(m, R, ringStrip(p.cx, p.cy, r1, u * 0.8), 0, u * 0.8, 1, u, () => box.line, false);
  yield* layScroll(m, R, ringStrip(p.cx, p.cy, r1 + u * 0.8, w), w, u * 0.9, box, a);
  courses(m, R, ringStrip(p.cx, p.cy, r1 + u * 0.8 + w, u * 0.8), 0, u * 0.8, 1, u, () => box.line, false);
  yield;

  const rings = wheelRings(r0, r1, p.sectors);
  const n = rings.length - 1;
  yield* layWheel(m, p.cx, p.cy, rings, p.sectors, u, box, (k) => {
    const from = (p.corner ? 0.26 : 0.1) + ((p.corner ? 0.38 : 0.54) * k) / n;
    m.zone = { from, to: from + 0.12, band: 4 + Math.round((9 * k) / n), glint: 0.9 };
  });

  // Round a rosette the wheel turns once more outside the scroll, in larger figures.
  if (p.skirt > p.rim) {
    const wide = wheelRings(p.rim, p.skirt - u * 1.6, p.sectors);
    yield* layWheel(m, p.cx, p.cy, wide, p.sectors, u, box, (k) => {
      m.zone = { from: 0.7 + 0.06 * k, to: 0.84 + 0.05 * k, band: 17 + k, glint: 0.9 };
    });
    courses(m, R, ringStrip(p.cx, p.cy, p.skirt - u * 1.6, u * 1.6), 0, u * 1.6, 2, u, (k) => (k ? box.line : c.base), false);
    yield;
  }

  if (p.chain > 0) {
    m.zone = { from: 0.86, to: 1, band: 22, glint: 0.9 };
    const q = growRect([0, 0, p.w, p.foot], -p.chain);
    yield* layChain(m, q, p.chain, box, b, a);
  }

  // The scales fill what the wheel leaves, nearest the rim first.
  const far = Math.max(...[[0, 0], [p.w, 0], [0, p.foot], [p.w, p.foot]].map(([x, y]) => Math.hypot(x - p.cx, y - p.cy)));
  const r = SCALE * u;
  yield* layScales(
    m,
    p.w,
    p.foot,
    r,
    u,
    box,
    (x, y) => Math.hypot(x - p.cx, y - p.cy) < p.skirt - r * 1.5,
    (x, y) => {
      const k = Math.min(1, Math.max(0, (Math.hypot(x - p.cx, y - p.cy) - p.skirt) / Math.max(1, far - p.skirt)));
      m.zone = { from: (p.corner ? 0.8 : 0.7) + 0.12 * k, to: 0.8 + 0.2 * k, band: 16 + Math.round(7 * k), glint: 0.8 };
    },
  );
}
