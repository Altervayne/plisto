/*
 * The Perpetual Aqueduct's structure, built once as static Path2D in iso units; one transform places it.
 *
 * One channel laces back and forth between two bell towers. Every leg runs away from the viewer and steps down
 * over a weir, yet each crossing lands one storey higher on the other tower: the storeys of a tower are separate
 * corners of the channel that sit on one line of sight, drawn as one stack. The last leg leaves the top of the
 * second tower and falls onto the wheel at the head of the first leg. The structure stands in a still lake on a
 * quay with a pool and a moored boat; a walled garden runs on from the quay where the free area allows.
 *
 * Every part also records a coarse screen box, the footprint the placement fits clear of the words and controls.
 */

// -- Local Imports --
import { C30, P, addPoly, clamp, flat, poly } from "./iso";
import { arcade, archPts, box, face, facePoly, masonry, span, voussoirs, wear } from "./masonry";

// -- Type Imports --
import type { Box, Bounds, Face, Pt } from "./iso";
import type { Wall, Wear } from "./masonry";

type Rnd = () => number;
type Affine = [number, number, number, number, number, number];

// K: channel half width. G: quay level. GW: lake level. NS: storeys per tower. L: tower spacing. DL: how far the
// last leg overshoots the second tower, which is also how much longer the first leg is; it puts the lip straight
// above the head of the first leg on screen. ST: storey height, the screen rise of two legs less their two weirs,
// so each storey's floor lands on the top of the one before.
export const K = 0.22;
export const KIN = 0.16;
const TH = 0.2;
export const G = 3.0;
export const GW = 3.3;
export const NS = 3;
export const SPACING = 2.0;
const DL = 0.9;
export const L1 = SPACING + DL;
export const DZ = 0.18;
export const HT = 0.3;
const ST = SPACING - 2 * DZ;
export const HEAD = -0.64;
const HS = 0.5;
const D_B: Pt = [0.2 * C30, -0.1];
const D_A: Pt = [-0.2 * C30, -0.1];
export const QA0 = -0.92;
export const QB1 = L1 - HT;
export const POOL_HIT: Pt = [-0.59, -0.13];
// The wheel: radius, half thickness, centre and where it meets the water.
export const WR = 0.52;
export const WT = 0.1;
export const WC = P(0, 0, -0.16);
export const WL = P(0, 0, 0.03);
export const IMPACT: Pt = [WC[0], WC[1] - WR - 0.02];

type LegPt = (s: number, o: number, z: number) => Pt;

/** One stretch of trough: its top, the band under it, the water and the inner rim. */
export interface Seg {
  top: Path2D;
  band: Path2D;
  water: Path2D;
  rim: [Pt, Pt];
}

export interface Leg {
  i: number;
  dir: "a" | "b";
  s0: number;
  s1: number;
  w: number;
  z0: number;
  z1: number;
  pt: LegPt;
  lit: boolean;
  A: Seg;
  B: Seg;
  C: Seg | null;
  corbel: Path2D | null;
  foam: Path2D;
  edge: [Pt, Pt];
  arc: Wall;
}

export interface Win {
  path: Path2D;
  glow: number;
  c: Pt;
}

export interface Tower extends Wear {
  FL: Face;
  body: Box;
  courses: Path2D;
  bands: Path2D;
  vous: Path2D;
  wins: Win[];
}

interface StoreyWall {
  F: Face;
  w: Path2D;
  inner: Path2D;
  outline: Path2D;
}

export interface Storey {
  a0: number;
  a1: number;
  b0: number;
  b1: number;
  zt: number;
  L: StoreyWall;
  R: StoreyWall;
  bl: StoreyWall;
  br: StoreyWall;
  floor: Path2D;
  water: Path2D;
  courses: Path2D;
  vous: Path2D;
  bands: Path2D;
  rail: Path2D;
  y0: number;
  y1: number;
  fig: Figure | null;
}

export interface Crown {
  parapet: Box;
  corbels: Path2D;
  merlons: Box[];
  roofL: Path2D | null;
  roofR: Path2D | null;
  tiles: Path2D | null;
  apex: Pt | null;
}

export interface Lantern {
  p: Pt;
  hang: number;
  flare: number;
  post: Pt | null;
  refl: Pt | null;
}

export interface Figure {
  p: Pt;
  h: number;
  sit: boolean;
}

export interface Rock {
  body: Path2D;
  top: Path2D;
}

export interface Gate {
  leg: number;
  p0: Pt;
  p1: Pt;
  at: number;
  open: number;
  hold: number;
}

export type Structure = ReturnType<typeof buildStructure>;

/** Builds every static path of the structure, consuming `rnd` in a fixed order so the stonework never changes. */
export function buildStructure(rnd: Rnd) {
  // Coarse footprint for the fit: one screen-space box per part. The garden's parts go to their own list.
  const RECTS: Bounds[] = [];
  const TRECTS: Bounds[] = [];
  let trackTo = RECTS;
  const track = (pts: Pt[]) => {
    let x0 = 1e9;
    let y0 = 1e9;
    let x1 = -1e9;
    let y1 = -1e9;
    for (const p of pts) {
      x0 = Math.min(x0, p[0]);
      x1 = Math.max(x1, p[0]);
      y0 = Math.min(y0, p[1]);
      y1 = Math.max(y1, p[1]);
    }
    trackTo.push([x0, y0, x1, y1]);
  };

  // ---- the channel ----
  // A leg runs from one corner to the next and drops DZ at its weir. A: the stretch before the weir, B: after.
  const seg = (pt: LegPt, sa: number, sb: number, z: number, zb: number): Seg => ({
    top: poly([pt(sa, -K, z), pt(sb, -K, z), pt(sb, K, z), pt(sa, K, z)]),
    band: poly([pt(sa, -K, z), pt(sb, -K, z), pt(sb, -K, zb), pt(sa, -K, zb)]),
    water: poly([pt(sa, -KIN, z), pt(sb, -KIN, z), pt(sb, KIN, z), pt(sa, KIN, z)]),
    rim: [pt(sa, -KIN, z), pt(sb, -KIN, z)],
  });
  const LEGS: Leg[] = [];
  const addLeg = (dir: "a" | "b", c: number, s0: number, s1: number, w: number, tEnd: number) => {
    const i = LEGS.length;
    const z0 = i * DZ;
    const z1 = z0 + DZ;
    const zb = z1 + TH;
    const pt: LegPt = dir === "b" ? (s, o, z) => P(c + o, s, z) : (s, o, z) => P(s, c + o, z);
    const from = i === 0 ? s0 : s0 + HT;
    track([pt(s0, -K, zb), pt(s0, K, z0), pt(s1, -K, zb), pt(s1, K, z0)]);
    let arc: Wall;
    if (i === 0) {
      arc = arcade(rnd, face(pt(HEAD, -K, zb), pt(L1 - HT, -K, zb), G - zb, L1 - HT - HEAD), 3, D_B, 0.4);
    } else {
      const sa = s0 + HT + 0.06;
      const sb = tEnd - HT;
      arc = span(rnd, face(pt(sa, -K, zb), pt(sb, -K, zb), HS, sb - sa), dir === "b" ? D_B : D_A);
    }
    // The spout past the second tower, on a corbel.
    const spout = s1 > tEnd;
    LEGS.push({
      i,
      dir,
      s0,
      s1,
      w,
      z0,
      z1,
      pt,
      lit: dir === "b",
      A: seg(pt, from, w, z0, zb),
      B: seg(pt, w, tEnd - HT, z1, zb),
      C: spout ? seg(pt, tEnd + HT, s1, z1, zb + 0.08) : null,
      corbel: spout ? poly([pt(tEnd + HT, -K, zb + 0.08), pt(s1 - 0.1, -K, zb + 0.08), pt(tEnd + HT, -K, zb + 0.62)]) : null,
      // The first 2 DZ past a weir sit behind the upper stretch; the foam shows just after.
      foam: poly([pt(w + 0.3, -KIN, z1), pt(w + 0.66, -KIN, z1), pt(w + 0.58, 0, z1), pt(w + 0.66, KIN, z1), pt(w + 0.3, KIN, z1)]),
      edge: [pt(w, -KIN, z0), pt(w, KIN, z0)],
      arc,
    });
  };
  addLeg("b", 0, HEAD, L1, 1.7, L1);
  for (let k = 0; k < NS; k++) {
    const last = k === NS - 1;
    addLeg("a", L1 + k * SPACING, k * SPACING, (k + 1) * SPACING + (last ? DL : 0), k * SPACING + 0.92, (k + 1) * SPACING);
    if (!last) {
      addLeg("b", (k + 1) * SPACING, L1 + k * SPACING, L1 + (k + 1) * SPACING, L1 + k * SPACING + 0.92, L1 + (k + 1) * SPACING);
    }
  }
  const NL = LEGS.length;
  const LIPA = NS * SPACING + DL;
  const LIPB = L1 + (NS - 1) * SPACING;
  const LIPZ = NL * DZ;
  const lip = poly([P(LIPA, LIPB - K, LIPZ), P(LIPA + 0.06, LIPB - K, LIPZ), P(LIPA + 0.06, LIPB + K, LIPZ), P(LIPA, LIPB + K, LIPZ)]);
  const lipFace = poly([
    P(LIPA, LIPB - K, LIPZ),
    P(LIPA + 0.06, LIPB - K, LIPZ),
    P(LIPA + 0.06, LIPB - K, LIPZ + TH),
    P(LIPA, LIPB - K, LIPZ + TH),
  ]);
  const FALL_TOP = P(LIPA, LIPB, LIPZ)[1];

  // Flow lanes through every leg: offset o to the right of the flow, stepping down at each weir.
  const laneOf = (o: number) => {
    const pts: Pt[] = [];
    LEGS.forEach((g, i) => {
      const off = g.dir === "b" ? o : -o;
      const sh = g.dir === "b" ? -o : o;
      const sa = i === 0 ? g.s0 : g.s0 + sh;
      const sb = i === NL - 1 ? g.s1 : g.s1 + sh;
      if (i === 0) pts.push(g.pt(sa, off, g.z0));
      pts.push(g.pt(g.w, off, g.z0), g.pt(g.w, off, g.z1), g.pt(sb, off, g.z1));
    });
    const p = new Path2D();
    p.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) p.lineTo(pts[i][0], pts[i][1]);
    return { pts, path: p };
  };
  const LANES = [-0.14, -0.07, 0, 0.07, 0.14].map(laneOf);
  const CPT = LANES[2].pts;
  const CLEN = [0];
  for (let i = 1; i < CPT.length; i++) {
    CLEN.push(CLEN[i - 1] + Math.hypot(CPT[i][0] - CPT[i - 1][0], CPT[i][1] - CPT[i - 1][1]));
  }
  const LANE_LEN = CLEN[CLEN.length - 1];
  const legStart = (i: number) => (i === 0 ? 0 : CLEN[3 * i]);
  // Where the channel crosses a tower floor, as arc lengths, one per storey in water order.
  const CROSS: number[] = [];
  for (let i = 0; i < NL - 1; i++) CROSS.push(CLEN[3 * (i + 1)]);
  CROSS.push(legStart(NL - 1) + SPACING + DZ);
  /** The point at arc length s along the centre lane, and the leg it lies on. */
  const centreAt = (s: number): [number, number, number] => {
    let i = 1;
    while (i < CPT.length - 1 && CLEN[i] < s) i++;
    const u = clamp((s - CLEN[i - 1]) / Math.max(1e-6, CLEN[i] - CLEN[i - 1]));
    return [
      CPT[i - 1][0] + (CPT[i][0] - CPT[i - 1][0]) * u,
      CPT[i - 1][1] + (CPT[i][1] - CPT[i - 1][1]) * u,
      Math.floor((i - 1) / 3),
    ];
  };

  // ---- towers ----
  const windows: Win[] = [];
  type WinSpec = [number, number, number, number];
  // The solid shaft under a tower: masonry, string courses, windows.
  const tower = (ac: number, bc: number, zt: number, zb: number, bandsAt: number[], winL: WinSpec[], winR: WinSpec[]) => {
    const a0 = ac - HT;
    const a1 = ac + HT;
    const b0 = bc - HT;
    const b1 = bc + HT;
    const h = zb - zt;
    const FL = face(P(a0, b1, zt), P(a0, b0, zt), h, 2 * HT);
    const FR = face(P(a0, b0, zt), P(a1, b0, zt), h, 2 * HT);
    const body = box(a0, a1, b0, b1, zt, zb);
    const courses = new Path2D();
    masonry(rnd, FL, 0.13, 0.26, courses);
    masonry(rnd, FR, 0.13, 0.26, courses);
    const bands = new Path2D();
    for (const v of bandsAt) {
      for (const F of [FL, FR]) addPoly(bands, [F.at(0, v), F.at(1, v), F.at(1, v + 0.06), F.at(0, v + 0.06)]);
    }
    const vous = new Path2D();
    const wins: Win[] = [];
    for (const [F, list] of [
      [FL, winL],
      [FR, winR],
    ] as const) {
      for (const [s, v, w, hh] of list) {
        const sw = w / F.len;
        const wi = { path: poly(archPts(F, s - sw / 2, s + sw / 2, v, v + hh, 8)), glow: 0, c: F.at(s, v + hh * 0.55) };
        wins.push(wi);
        windows.push(wi);
        voussoirs(F, s - sw / 2, s + sw / 2, v, 0.035, vous);
      }
    }
    track(body.pts);
    const t: Tower = { FL, body, courses, bands, vous, wins, ...wear(rnd, FL, 2, 4, 3, 0.9) };
    return t;
  };
  const TLS = tower(0, L1, DZ, GW, [0.5, 1.9], [
    [0.5, 0.78, 0.13, 0.36],
    [0.5, 1.4, 0.13, 0.3],
    [0.5, 2.25, 0.13, 0.36],
  ], []);
  const TRS = tower(SPACING, L1, 2 * DZ, GW, [0.42], [], [[0.5, 0.56, 0.14, 0.36]]);

  // One open storey: an arch in each wall, the channel crossing the floor. side L: the water comes in through
  // the right wall and leaves through the back; side R: in through the left wall. through: it runs straight on.
  const LANT: Lantern[] = [];
  const FIG: Figure[] = [];
  const storey = (ac: number, bc: number, zf: number, side: "L" | "R", through: boolean, fig: boolean): Storey => {
    const a0 = ac - HT;
    const a1 = ac + HT;
    const b0 = bc - HT;
    const b1 = bc + HT;
    const zt = zf - ST;
    const h = ST;
    const s0 = 0.125;
    const s1 = 0.875;
    const vt = 0.34;
    const mk = (F: Face, D: Pt | null): StoreyWall => {
      const hole = archPts(F, s0, s1, vt, h, 14);
      const w = new Path2D();
      const inner = new Path2D();
      addPoly(w, facePoly(F));
      addPoly(w, hole);
      if (D) {
        addPoly(inner, hole);
        addPoly(
          inner,
          hole.map((p, i): Pt => [p[0] + D[0], p[1] + D[1] + (i === 0 || i === hole.length - 1 ? 0.3 : 0)]),
        );
      }
      return { F, w, inner, outline: poly(facePoly(F)) };
    };
    const FL = face(P(a0, b1, zt), P(a0, b0, zt), h, 2 * HT);
    const FR = face(P(a0, b0, zt), P(a1, b0, zt), h, 2 * HT);
    const st: Storey = {
      a0,
      a1,
      b0,
      b1,
      zt,
      L: mk(FL, [0.1 * C30, -0.05]),
      R: mk(FR, [-0.1 * C30, -0.05]),
      bl: mk(face(P(a1, b1, zt), P(a1, b0, zt), h, 2 * HT), null),
      br: mk(face(P(a0, b1, zt), P(a1, b1, zt), h, 2 * HT), null),
      floor: poly(flat(a0, a1, b0, b1, zf)),
      water: new Path2D(),
      courses: new Path2D(),
      vous: new Path2D(),
      bands: new Path2D(),
      rail: new Path2D(),
      y0: P(a1, b1, zt)[1],
      y1: P(a0, b0, zf)[1],
      fig: null,
    };
    if (side === "L") {
      addPoly(st.water, flat(ac - KIN, ac + KIN, b0, bc + KIN, zf));
      addPoly(st.water, flat(ac - KIN, a1, bc - KIN, bc + KIN, zf));
    } else {
      addPoly(st.water, flat(a0, through ? a1 : ac + KIN, bc - KIN, bc + KIN, zf));
      if (!through) addPoly(st.water, flat(ac - KIN, ac + KIN, bc - KIN, b1, zf));
    }
    for (const F of [FL, FR]) {
      masonry(rnd, F, 0.12, 0.22, st.courses);
      voussoirs(F, s0, s1, vt, 0.06, st.vous);
      addPoly(st.bands, [F.at(0, 0), F.at(1, 0), F.at(1, 0.07), F.at(0, 0.07)]);
      addPoly(st.bands, [F.at(0, 0.2), F.at(1, 0.2), F.at(1, 0.245), F.at(0, 0.245)]);
    }
    // A balustrade across the arch the channel does not use.
    const free = side === "L" ? FL : FR;
    const wet = side === "L" ? FR : FL;
    for (let s = s0 + 0.04; s < s1; s += 0.1) {
      st.rail.moveTo(...free.at(s, h));
      st.rail.lineTo(...free.at(s, h - 0.2));
    }
    st.rail.moveTo(...free.at(s0, h - 0.21));
    st.rail.lineTo(...free.at(s1, h - 0.21));
    if (fig) st.fig = { p: side === "L" ? P(a0 + 0.07, bc + 0.14, zf) : P(ac + 0.16, b0 + 0.07, zf), h: 0.24, sit: false };
    LANT.push({ p: wet.at(0.5, vt + 0.26), hang: 0.16, flare: 0, post: null, refl: null });
    track([P(a0, b1, zt), P(a1, b0, zt), P(a1, b1, zt), P(a0, b0, zf)]);
    return st;
  };
  const TL: Storey[] = [];
  const TR: Storey[] = [];
  const quayLantern = (a: number, b: number): Lantern => ({
    p: P(a, b, G - 0.56),
    post: P(a, b, G),
    hang: 0,
    flare: 0,
    refl: null,
  });
  // Lantern order follows the water: quay, then up the towers storey by storey, then the far end of the quay.
  LANT.push(quayLantern(QA0 + 0.07, HEAD + 0.07));
  for (let k = 0; k < NS; k++) {
    TL.push(storey(k * SPACING, L1 + k * SPACING, (2 * k + 1) * DZ, "L", false, k === 1));
    TR.push(storey((k + 1) * SPACING, L1 + k * SPACING, (2 * k + 2) * DZ, "R", k === NS - 1, k === NS - 1 || k === 0));
  }
  LANT.push(quayLantern(QA0 + 0.07, QB1 - 0.1));

  // Crowns: an overhanging parapet with corbels and merlons, or a slate pyramid roof with a vane.
  const crown = (T: Storey, roof: number): Crown => {
    const ov = 0.07;
    const h = 0.26;
    const a0 = T.a0 - ov;
    const a1 = T.a1 + ov;
    const b0 = T.b0 - ov;
    const b1 = T.b1 + ov;
    const c: Crown = {
      parapet: box(a0, a1, b0, b1, T.zt - h, T.zt),
      corbels: new Path2D(),
      merlons: [],
      roofL: null,
      roofR: null,
      tiles: null,
      apex: null,
    };
    for (let s = 0.08; s < 1; s += 0.16) {
      const pairs: [Pt, Pt][] = [
        [P(a0, b1 - (b1 - b0) * s, T.zt), P(T.a0, b1 - (b1 - b0) * s, T.zt + 0.12)],
        [P(a0 + (a1 - a0) * s, b0, T.zt), P(a0 + (a1 - a0) * s, T.b0, T.zt + 0.12)],
      ];
      for (const [p, q] of pairs) {
        c.corbels.moveTo(p[0], p[1]);
        c.corbels.lineTo(q[0], q[1]);
      }
    }
    const zt = T.zt - h;
    if (roof) {
      const ap = P((a0 + a1) / 2, (b0 + b1) / 2, zt - roof);
      c.roofL = poly([P(a0, b1, zt), P(a0, b0, zt), ap]);
      c.roofR = poly([P(a0, b0, zt), P(a1, b0, zt), ap]);
      c.tiles = new Path2D();
      for (let k = 1; k < 8; k++) {
        const u = k / 8;
        const eaves: [Pt, Pt][] = [
          [P(a0, b1, zt), P(a0, b0, zt)],
          [P(a0, b0, zt), P(a1, b0, zt)],
        ];
        for (const [p, q] of eaves) {
          c.tiles.moveTo(p[0] + (ap[0] - p[0]) * u, p[1] + (ap[1] - p[1]) * u);
          c.tiles.lineTo(q[0] + (ap[0] - q[0]) * u, q[1] + (ap[1] - q[1]) * u);
        }
      }
      c.apex = ap;
      track([[ap[0], ap[1] - 0.34], P(a0, b1, zt), P(a1, b0, zt)]);
    } else {
      const mh = 0.17;
      const mw = 0.11;
      const n = Math.max(3, Math.round((a1 - a0) / 0.2));
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n;
        const bb = b1 - (b1 - b0) * u;
        const aa = a0 + (a1 - a0) * u;
        c.merlons.push(box(a0, a0 + 0.1, bb - mw / 2, bb + mw / 2, zt - mh, zt));
        c.merlons.push(box(aa - mw / 2, aa + mw / 2, b0, b0 + 0.1, zt - mh, zt));
        c.merlons.push(box(a1 - 0.1, a1, bb - mw / 2, bb + mw / 2, zt - mh, zt));
        c.merlons.push(box(aa - mw / 2, aa + mw / 2, b1 - 0.1, b1, zt - mh, zt));
      }
      c.merlons.sort((p, q) => q.key - p.key);
    }
    track(c.parapet.pts);
    return c;
  };
  const TL_C = crown(TL[NS - 1], 1.0);
  const TR_C = crown(TR[NS - 1], 0);
  const STAR = { a: NS * SPACING, b: LIPB, h: -TR[NS - 1].zt + 0.26 + 0.17 + 0.27, r: 0.16 };
  track([P(STAR.a, STAR.b, -STAR.h - 0.5), P(STAR.a, STAR.b, -STAR.h)]);

  // ---- head of the first leg: end wall, wheel ----
  const ENDW = (() => {
    const F = face(P(-K, HEAD, 0), P(K, HEAD, 0), GW, 2 * K);
    const courses = masonry(rnd, F, 0.12, 0.24);
    const vous = new Path2D();
    const gate = poly(archPts(F, 0.2, 0.8, GW - 0.62, GW, 10));
    voussoirs(F, 0.2, 0.8, GW - 0.62, 0.05, vous);
    const wi = { path: poly(archPts(F, 0.36, 0.64, 1.1, 1.5, 8)), glow: 0, c: F.at(0.5, 1.3) };
    windows.push(wi);
    voussoirs(F, 0.36, 0.64, 1.1, 0.035, vous);
    track(facePoly(F));
    return { wall: poly(facePoly(F)), courses, vous, gate, wi, y0: F.at(1, 0)[1], y1: F.at(0, GW)[1] };
  })();
  // Wheel: in line with the channel, its plane spanned by the left-up axis and vertical, axle across the trough.
  const rim = (side: number) => {
    const p = new Path2D();
    for (const rad of [WR, WR * 0.84]) {
      for (let i = 0; i < 48; i++) {
        const q = wheelPt((i * Math.PI) / 24, rad, side);
        if (i) p.lineTo(q[0], q[1]);
        else p.moveTo(q[0], q[1]);
      }
      p.closePath();
    }
    return p;
  };
  const LD3: Pt = [-C30 * 3, -1.5];
  const WHEEL = {
    rimF: rim(-1),
    rimB: rim(1),
    aboveWater: poly([
      [WL[0] + LD3[0], WL[1] + LD3[1]],
      [WL[0] - LD3[0], WL[1] - LD3[1]],
      [WL[0] - LD3[0], WL[1] - 4],
      [WL[0] + LD3[0], WL[1] - 4],
    ]),
    bear: [box(K - 0.1, K + 0.03, -0.07, 0.07, -0.24, 0), box(-K - 0.03, -K + 0.1, -0.07, 0.07, -0.24, 0)],
  };
  track([
    [WC[0] - WR, WC[1] - WR],
    [WC[0] + WR, WC[1] + 0.2],
  ]);
  // The fall column, so the fit keeps it whole.
  track([
    [-0.3, FALL_TOP],
    [0.3, IMPACT[1]],
  ]);

  // ---- quay ----
  const QUAY = (() => {
    const body = box(QA0, -K, HEAD, QB1, G, GW);
    const FLq = face(P(QA0, QB1, G), P(QA0, HEAD, G), GW - G, QB1 - HEAD);
    const FRq = face(P(QA0, HEAD, G), P(-K, HEAD, G), GW - G, -K - QA0);
    const courses = new Path2D();
    masonry(rnd, FLq, 0.1, 0.3, courses);
    masonry(rnd, FRq, 0.1, 0.3, courses);
    const flags = new Path2D();
    for (let a = QA0 + 0.3; a < -K - 0.1; a += 0.3) {
      flags.moveTo(...P(a, HEAD, G));
      flags.lineTo(...P(a, QB1, G));
    }
    for (let b = HEAD + 0.3; b < QB1 - 0.1; b += 0.3 + rnd() * 0.08) {
      flags.moveTo(...P(QA0, b, G));
      flags.lineTo(...P(-K, b, G));
    }
    const SB0 = 1.5;
    const SB1 = 1.9;
    const posts = new Path2D();
    const rail = new Path2D();
    const post = (a: number, b: number) => {
      const p = P(a, b, G);
      posts.moveTo(p[0], p[1]);
      posts.lineTo(p[0], p[1] - 0.17);
    };
    for (let b = HEAD + 0.19; b < QB1 - 0.15; b += 0.14) if (b < SB0 - 0.02 || b > SB1 + 0.02) post(QA0 + 0.04, b);
    for (let a = QA0 + 0.2; a < -K - 0.02; a += 0.14) post(a, HEAD + 0.04);
    const rl = (p: Pt, q: Pt) => {
      rail.moveTo(p[0], p[1] - 0.18);
      rail.lineTo(q[0], q[1] - 0.18);
    };
    rl(P(QA0 + 0.04, QB1 - 0.14, G), P(QA0 + 0.04, SB1, G));
    rl(P(QA0 + 0.04, SB0, G), P(QA0 + 0.04, HEAD + 0.12, G));
    rl(P(QA0 + 0.14, HEAD + 0.04, G), P(-K, HEAD + 0.04, G));
    const steps: Box[] = [];
    for (let i = 0; i < 3; i++) steps.push(box(QA0 - 0.13 * (i + 1), QA0 - 0.13 * i, SB0, SB1, G + 0.09 * (i + 1), GW + 0.04));
    const pool = box(-0.8, -0.38, -0.45, 0.2, G - 0.16, G);
    const poolWater = poly(flat(-0.74, -0.44, -0.39, 0.14, G - 0.1));
    const spout = box(-K - 0.16, -K, -0.2, -0.06, G - 1.12, G - 1.02);
    const bench = [
      box(-0.5, -0.38, 0.7, 1.18, G - 0.12, G - 0.09),
      box(-0.48, -0.4, 0.74, 0.78, G - 0.09, G),
      box(-0.48, -0.4, 1.1, 1.14, G - 0.09, G),
    ];
    const pots = [
      [-0.76, 0.5],
      [-0.76, 2.3],
    ].map(([a, b]) => ({
      bx: box(a - 0.09, a + 0.09, b - 0.09, b + 0.09, G - 0.16, G),
      p: P(a, b, G - 0.16),
      h: 0.5 + rnd() * 0.25,
    }));
    // A boat moored under the front of the quay, a lantern on its stern post.
    const bc: Pt = [-0.52, HEAD - 0.28];
    const hull: Pt[] = [];
    const well: Pt[] = [];
    for (let i = 0; i < 20; i++) {
      const th = (i * Math.PI) / 10;
      const pinch = 1 - 0.55 * Math.abs(Math.cos(th)) ** 3;
      hull.push(P(bc[0] + Math.cos(th) * 0.36, bc[1] + Math.sin(th) * 0.13 * pinch, GW));
      well.push(P(bc[0] + Math.cos(th) * 0.29, bc[1] + Math.sin(th) * 0.085 * pinch, GW - 0.07));
    }
    const side: Pt[] = [];
    for (let i = 10; i <= 20; i++) side.push(hull[i % 20]);
    const boat = {
      hull: poly(hull.map((p): Pt => [p[0], p[1] - 0.09])),
      well: poly(well),
      side: poly([...side, ...side.slice().reverse().map((p): Pt => [p[0], p[1] - 0.09])]),
      lamp: P(bc[0] - 0.32, bc[1], GW - 0.42),
      foot: P(bc[0] - 0.32, bc[1], GW - 0.08),
    };
    track(body.pts);
    track(steps[2].pts);
    track(hull);
    for (const pt of pots) track([pt.p, [pt.p[0], pt.p[1] - pt.h]]);
    return { body, courses, flags, posts, rail, steps, pool, poolWater, spout, bench, pots, boat };
  })();
  FIG.push({ p: P(-0.36, -0.3, G - 0.16), h: 0.2, sit: true }, { p: P(QA0 + 0.16, 1.3, G), h: 0.24, sit: false });
  const ROCKS: Rock[] = [
    [-1.12, -0.6, 0.16],
    [0.08, -0.84, 0.12],
    [-1.16, 0.9, 0.11],
    [-1.1, 2.2, 0.14],
  ].map(([a, b, r]) => {
    const c = P(a, b, GW);
    const pts: Pt[] = [];
    const n = 7;
    for (let i = 0; i < n; i++) {
      const th = Math.PI + (i * Math.PI) / (n - 1);
      const rr = r * (0.75 + rnd() * 0.45);
      pts.push([c[0] + Math.cos(th) * rr * 1.3, c[1] + Math.sin(th) * rr * 0.95]);
    }
    pts.push([c[0] + r * 1.2, c[1] + r * 0.12], [c[0] - r * 1.25, c[1] + r * 0.12]);
    const top = pts.slice(1, 5).map((p): Pt => [p[0], p[1] + 0.02]);
    return { body: poly(pts), top: poly([...top, [c[0], c[1] - r * 0.1]]) };
  });
  // The water in front of the quay, where the reflection shows; the fit keeps the transport off it.
  track([P(QA0, QB1, GW), [P(K, HEAD, GW)[0], P(QA0, HEAD, GW)[1] + 0.85]]);

  // A walled garden running on from the quay past the first tower. Kept only where the free area runs that way.
  trackTo = TRECTS;
  const TER = (() => {
    const b1 = QB1 + 2.0;
    const a1 = -HT;
    const body = box(QA0, a1, QB1, b1, G, GW);
    const FLq = face(P(QA0, b1, G), P(QA0, QB1, G), GW - G, b1 - QB1);
    const courses = masonry(rnd, FLq, 0.1, 0.3);
    const flags = new Path2D();
    for (let a = QA0 + 0.3; a < a1 - 0.1; a += 0.3) {
      flags.moveTo(...P(a, QB1, G));
      flags.lineTo(...P(a, b1, G));
    }
    for (let b = QB1 + 0.3; b < b1 - 0.1; b += 0.3 + rnd() * 0.08) {
      flags.moveTo(...P(QA0, b, G));
      flags.lineTo(...P(a1, b, G));
    }
    // A low wall on the far end and the lake side, with a coping.
    const back = box(QA0, a1, b1 - 0.07, b1, G - 0.3, G);
    const front = box(QA0, QA0 + 0.07, QB1 + 0.1, b1, G - 0.22, G);
    const trees = [
      [-0.52, QB1 + 1.0, 1.15],
      [-0.5, QB1 + 1.38, 0.95],
      [-0.54, QB1 + 1.74, 1.2],
    ].map(([a, b, h]) => ({ p: P(a, b, G), h }));
    const bench = [
      box(-0.8, -0.68, QB1 + 0.75, QB1 + 1.25, G - 0.12, G - 0.09),
      box(-0.78, -0.7, QB1 + 0.79, QB1 + 0.83, G - 0.09, G),
      box(-0.78, -0.7, QB1 + 1.17, QB1 + 1.21, G - 0.09, G),
    ];
    const moss: [number, number, number][] = [];
    for (let i = 0; i < 50; i++) {
      const p = FLq.at(rnd(), FLq.h - rnd() * rnd() * 0.25);
      moss.push([p[0], p[1], 0.01 + rnd() * 0.022]);
    }
    track(body.pts);
    track(back.pts);
    for (const t of trees) track([t.p, [t.p[0], t.p[1] - t.h]]);
    return { body, courses, flags, back, front, trees, bench, moss, b1 };
  })();
  const TER_LANT = quayLantern(QA0 + 0.12, TER.b1 - 0.2);
  const TER_FIG: Figure = { p: P(-0.72, QB1 + 0.4, G), h: 0.24, sit: false };
  track([
    [TER_LANT.p[0] - 0.1, TER_LANT.p[1] - 0.15],
    [TER_LANT.p[0] + 0.1, TER_LANT.p[1]],
  ]);
  trackTo = RECTS;
  for (const l of LANT) {
    track([
      [l.p[0] - 0.08, l.p[1] - 0.12],
      [l.p[0] + 0.08, l.p[1] + 0.1],
    ]);
  }
  // A lantern's mirror image in the lake sits as far under the surface as the lantern stands over it.
  for (const l of [...LANT, TER_LANT]) if (l.post) l.refl = [l.p[0], l.post[1] + (GW - G) * 2 + (l.post[1] - l.p[1])];

  // Mirror images: a wall in a plane of constant a or b reflects in the lake by one affine map of the screen.
  const mirrorA = (a: number): Affine => [1, 1 / C30, 0, -1, 0, 2 * GW - 2 * a];
  const mirrorB = (b: number): Affine => [1, -1 / C30, 0, -1, 0, 2 * GW - 2 * b];
  const REFL = [false, true].map((ter) => {
    const line = ter
      ? [P(QA0, TER.b1, GW), P(QA0, HEAD, GW), P(-K, HEAD, GW), P(K, HEAD, GW)]
      : [P(-HT, L1 + HT, GW), P(-HT, QB1, GW), P(QA0, QB1, GW), P(QA0, HEAD, GW), P(-K, HEAD, GW), P(K, HEAD, GW)];
    const band = (d0: number, d1: number) =>
      poly([
        ...line.map((p): Pt => [p[0], p[1] + d0]),
        ...line
          .slice()
          .reverse()
          .map((p): Pt => [p[0], p[1] + d1]),
      ]);
    const p = new Path2D();
    p.moveTo(line[0][0], line[0][1]);
    for (const q of line.slice(1)) p.lineTo(q[0], q[1]);
    const bands = [
      [0, 0.3, 0.5],
      [0.3, 0.6, 0.36],
      [0.6, 0.95, 0.22],
      [0.95, 1.4, 0.1],
    ].map(([d0, d1, al]) => ({ clip: band(d0, d1), al }));
    return { line: p, bands, y0: line[line.length - 1][1], x0: line[0][0], x1: line[line.length - 1][0] };
  });

  const GATES: Gate[] = [
    { leg: 0, p0: P(-K - 0.03, 1.05, 0), p1: P(K + 0.03, 1.05, 0), at: 1.05 - HEAD, open: 0, hold: 0 },
    {
      leg: 3,
      p0: P(SPACING + 0.6, L1 + SPACING - K - 0.03, 3 * DZ),
      p1: P(SPACING + 0.6, L1 + SPACING + K + 0.03, 3 * DZ),
      at: legStart(3) + 0.6,
      open: 0,
      hold: 0,
    },
  ];

  return {
    RECTS,
    TRECTS,
    LEGS,
    lip,
    lipFace,
    FALL_TOP,
    LIPA,
    LIPB,
    LIPZ,
    LANES,
    LANE_LEN,
    CROSS,
    centreAt,
    windows,
    TLS,
    TRS,
    TL,
    TR,
    LANT,
    FIG,
    TL_C,
    TR_C,
    STAR,
    ENDW,
    WHEEL,
    QUAY,
    ROCKS,
    TER,
    TER_LANT,
    TER_FIG,
    REFL,
    mirrorA,
    mirrorB,
    GATES,
  };
}

/** A point on the wheel: angle th, radius rad, on the near (-1) or far (1) rim. */
export function wheelPt(th: number, rad: number, side: number): Pt {
  return [
    WC[0] + rad * Math.cos(th) * -C30 + side * WT * C30,
    WC[1] + rad * (Math.cos(th) * -0.5 - Math.sin(th)) + side * WT * -0.5,
  ];
}
