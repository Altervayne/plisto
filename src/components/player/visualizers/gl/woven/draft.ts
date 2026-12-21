/*
 * The weaver's draft of the great kilim: for every warp end and every pass, the yarn it takes, the band whose dye lot
 * it follows, and whether a slit opens on its left. Everything steps along warp and weft, as slit tapestry must. The
 * draft repeats up the cloth, so it is laid out in full-height stripes: the calm dark stripe the words stand on runs
 * the whole length and stays under them however far the cloth has moved. Pure, on typed arrays.
 */

// -- Local Imports --
import { YARN } from "./dyes";

export interface Draft {
  ends: number;
  passes: number;
  yarn: Uint8Array;
  band: Uint8Array;
  slit: Uint8Array;
}

/** What a draft is laid out for, in warp ends from the left and passes from the foot of the cloth. */
export interface DraftPlan {
  ends: number;
  // The passes of one repeat, and the pass a great medallion is centred on.
  passes: number;
  centre: number;
  // The axis the great medallion hangs on.
  axis: number;
  // The calm stripe under the words, or null when the bare warp carries them.
  calm: [number, number] | null;
  // The yarn that stands out on the ground: wool on a dark cloth, a deep dye on a pale one.
  bold: number;
}

// Motifs as bitmaps, top row first; `#` is the motif's yarn and `o` its heart.
const HOOK = ["####", "#..#", "...#", "####"];
const ESS = ["#####.....", "#...#.....", "###.#.....", "....#.....", "....##....", ".....#....", ".....#.###", ".....#...#", ".....#####"];
const HORNS = [
  "####.....####",
  "#..#..#..#..#",
  "#.##.###.##.#",
  "#....#o#....#",
  "######o######",
  "....#ooo#....",
  "######o######",
  "#....#o#....#",
  "#.##.###.##.#",
  "#..#..#..#..#",
  "####.....####",
];
const STAR = ["...#.#...", "..##.##..", ".########", "##.#o#.##", "..#ooo#..", "##.#o#.##", "########.", "..##.##..", "...#.#..."];
const PIP = ["..#..", ".#o#.", "#ooo#", ".#o#.", "..#.."];

const { ground, tone, outline, main, mainDeep, second, secondDeep, accent, wool, third } = YARN;

interface Ring {
  // The outer edge of the ring as a share of the medallion's half size.
  to: number;
  yarn: number;
  band: number;
}

export function makeDraft(plan: DraftPlan): Draft {
  const { ends: N, passes: P, bold } = plan;
  const yarn = new Uint8Array(N * P).fill(ground);
  const band = new Uint8Array(N * P);
  const slit = new Uint8Array(N * P);
  const wrap = (r: number) => ((r % P) + P) % P;

  let lo = 0;
  let hi = N;
  const put = (q: number, r: number, y: number, b: number) => {
    if (q < lo || q >= hi) return;
    const o = wrap(r) * N + q;
    yarn[o] = y;
    band[o] = b;
  };
  const at = (q: number, r: number) => yarn[wrap(r) * N + q];

  /** Stamps a bitmap centred on (cx, cy), its top row highest in the cloth. */
  const stamp = (bits: readonly string[], cx: number, cy: number, y: number, heart: number, b: number, flipX = false, flipY = false, k = 1) => {
    const w = bits[0].length;
    const h = bits.length;
    const x0 = Math.round(cx - (w * k - 1) / 2);
    const y0 = Math.round(cy - (h * k - 1) / 2);
    for (let j = 0; j < h * k; j++) {
      const jj = Math.floor(j / k);
      const row = bits[flipY ? jj : h - 1 - jj];
      for (let i = 0; i < w * k; i++) {
        const ii = Math.floor(i / k);
        const ch = row[flipX ? w - 1 - ii : ii];
        if (ch === "#") put(x0 + i, y0 + j, y, b);
        else if (ch === "o") put(x0 + i, y0 + j, heart, b);
      }
    }
  };

  /** A stepped medallion: a lozenge with `flat` passes of straight side, cut in rings from the outside in. */
  const medallion = (cx: number, cy: number, hw: number, hh: number, flat: number, sx: number, sy: number, rings: readonly Ring[]) => {
    for (let r = Math.ceil(cy - hh); r <= cy + hh; r++) {
      const v = Math.max(0, Math.floor(Math.abs(r - cy) / sy) * sy - flat) / Math.max(1, hh - flat);
      for (let q = Math.ceil(cx - hw); q <= cx + hw; q++) {
        const d = (Math.floor(Math.abs(q - cx) / sx) * sx) / hw + v;
        if (d >= 1) continue;
        let ring = rings[0];
        for (const g of rings) if (d < g.to) ring = g;
        put(q, r, ring.yarn, ring.band);
      }
    }
  };

  /** Latch hooks standing on the four stepped flanks of a medallion. */
  const hooks = (cx: number, cy: number, hw: number, hh: number, flat: number, every: number, y: number, b: number, k: number) => {
    const reach = (HOOK[0].length * k) / 2;
    for (let v = every / 2; v < hh - 2; v += every) {
      const edge = Math.round(v <= flat ? hw : hw * (1 - (v - flat) / (hh - flat)));
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) stamp(HOOK, cx + sx * (edge + reach - 0.5), cy + sy * v, y, y, b, sx < 0, sy < 0, k);
    }
  };

  // -- Border stripes, each `w` ends wide from `x`, `dir` 1 when its inner side is on the right --

  const solid = (x: number, w: number, y: number, b: number) => {
    for (let r = 0; r < P; r++) for (let i = 0; i < w; i++) put(x + i, r, y, b);
  };
  const barber = (x: number, w: number, dir: number, y0: number, y1: number, b: number) => {
    for (let r = 0; r < P; r++) for (let i = 0; i < w; i++) put(x + i, r, (((i * dir + r) % 8) + 8) % 8 < 4 ? y0 : y1, b);
  };
  // Teeth that interlock with the ground beside them.
  const comb = (x: number, w: number, dir: number, y: number, back: number, b: number) => {
    for (let r = 0; r < P; r++) {
      for (let i = 0; i < w; i++) {
        const from = dir > 0 ? i : w - 1 - i;
        put(x + i, r, from < 2 || r % 4 < 2 ? y : back, b);
      }
    }
  };
  // Stepped triangles pointing inwards.
  const peaks = (x: number, w: number, dir: number, y: number, y2: number, back: number, b: number) => {
    const span = w * 2;
    for (let r = 0; r < P; r++) {
      const v = Math.floor(Math.abs((r % span) - w + 0.5));
      for (let i = 0; i < w; i++) {
        const from = dir > 0 ? i : w - 1 - i;
        const h = w - 1 - v - from;
        put(x + i, r, h < 0 ? back : h < 2 ? y : y2, b);
      }
    }
  };
  const running = (x: number, w: number, dir: number, b: number) => {
    const block = 12;
    const mid = x + w / 2;
    for (let r = 0; r < P; r++) {
      const odd = Math.floor(r / block) % 2;
      const line = r % block === 0;
      for (let i = 0; i < w; i++) put(x + i, r, line ? outline : odd ? secondDeep : mainDeep, b + odd * 2);
    }
    for (let k = 0; k * block < P; k++) stamp(ESS, mid, k * block + block / 2 + 0.5, k % 2 ? accent : wool, wool, b + (k % 2) * 2, dir < 0);
  };

  /** The border on one side of the cloth, `w` ends wide from the selvedge. Returns the ends used. */
  const border = (side: number, room: number): number => {
    let used = 0;
    const lay = (w: number, draw: (x: number) => void) => {
      draw(side > 0 ? used : N - used - w);
      used += w;
    };
    lay(2, (x) => solid(x, 2, outline, 20));
    lay(4, (x) => barber(x, 4, side, wool, main, 21));
    lay(1, (x) => solid(x, 1, outline, 20));
    if (room > 44) {
      lay(12, (x) => running(x, 12, side, 16));
      lay(1, (x) => solid(x, 1, outline, 20));
    }
    if (room > 34) lay(5, (x) => comb(x, 5, side, accent, secondDeep, 19));
    if (room > 60) lay(8, (x) => peaks(x, 8, side, bold, main, ground, 14));
    return used;
  };

  const turn = (k: number): Ring[] =>
    k % 2 === 0
      ? [
          { to: 1, yarn: outline, band: 2 },
          { to: 0.96, yarn: main, band: 2 },
          { to: 0.8, yarn: wool, band: 9 },
          { to: 0.75, yarn: outline, band: 4 },
          { to: 0.71, yarn: second, band: 5 },
          { to: 0.54, yarn: accent, band: 11 },
          { to: 0.49, yarn: mainDeep, band: 7 },
          { to: 0.34, yarn: outline, band: 7 },
        ]
      : [
          { to: 1, yarn: outline, band: 3 },
          { to: 0.96, yarn: second, band: 3 },
          { to: 0.8, yarn: accent, band: 10 },
          { to: 0.75, yarn: outline, band: 4 },
          { to: 0.71, yarn: main, band: 6 },
          { to: 0.54, yarn: wool, band: 12 },
          { to: 0.49, yarn: secondDeep, band: 8 },
          { to: 0.34, yarn: outline, band: 8 },
        ];

  /** A field of great hooked medallions from end `a` to `b`, an even number to a repeat, half ones in the gaps between. */
  const field = (a: number, b: number, cx: number) => {
    const w = b - a;
    if (w < 8) return;
    lo = a;
    hi = b;
    const big = w > 84;
    // A narrow field takes more medallions, always an even number, so their two colourings still alternate.
    const count = big ? 2 : Math.max(2, 2 * Math.round(P / (w * 1.45) / 2));
    const half = P / count;
    const hook = big ? 2 : 1;
    // The medallion fills its field up to the hooks, both ways.
    const hw = Math.min(Math.max(cx - a, b - cx), half * 1.5) - HOOK[0].length * hook * 0.75;
    const hh = Math.floor(half / 2) - (big ? 1 : 2);
    const flat = big ? 0 : Math.max(0, Math.round(hh - hw * 1.05));
    // Ground first strewn with small lozenges, which the great motifs then cover.
    for (let r = 0, n = 0; r < P; r += 6, n++) {
      for (let q = Math.round(cx) - 120 + (n % 2) * 6; q < b; q += 12) stamp(PIP, q, r + 3, (n >> 1) % 2 ? mainDeep : secondDeep, tone, 13);
    }
    for (let k = 0; k < count; k++) {
      const cy = Math.round(plan.centre + k * half);
      const gap = cy + half / 2;
      // Half medallions grow in from both sides of the field between two great ones.
      const gw = Math.round(hw * (big ? 0.62 : 0.72));
      const gh = Math.round(hh * (big ? 0.62 : 0.66));
      for (const x of [a - 1, b]) {
        medallion(x, gap, gw, gh, 0, big ? 3 : 2, 2, [
          { to: 1, yarn: outline, band: 15 },
          { to: 0.93, yarn: k % 2 ? main : third, band: 15 },
          { to: 0.66, yarn: outline, band: 13 },
          { to: 0.6, yarn: k % 2 ? wool : accent, band: 17 },
          { to: 0.46, yarn: k % 2 ? secondDeep : mainDeep, band: 13 },
        ]);
      }
    }
    for (let n = 0; n < count; n++) {
      const k = n % 2;
      const cy = Math.round(plan.centre + n * half);
      hooks(cx, cy, hw, hh, flat, big ? 12 : 8, k ? accent : bold, 12, hook);
      medallion(cx, cy, hw, hh, flat, big ? 3 : 2, 2, turn(k));
      const r1 = Math.round(hw * 0.62);
      const r2 = Math.round(hw * 0.31);
      const up = Math.round(hh * 0.31);
      // Stars ride the second ring at its four quarters.
      if (big) {
        for (const sx of [-1, 1]) {
          stamp(STAR, cx + sx * r1, cy, k ? wool : outline, k ? outline : wool, 10);
          for (const sy of [-1, 1]) stamp(PIP, cx + sx * r2, cy + sy * up, k ? wool : outline, k ? outline : accent, 10);
        }
        stamp(HORNS, cx, cy, k ? accent : wool, k ? main : second, 9);
      } else if (hw >= 9) {
        // A column of stars fills the long heart of a narrow medallion.
        for (const v of flat > 4 ? [-1, 0, 1] : [0]) stamp(v ? PIP : STAR, cx, cy + v * Math.max(9, flat * 0.75), v ? second : k ? accent : wool, v ? accent : main, 9);
      }
    }
    lo = 0;
    hi = N;
  };

  /** The calm stripe: one depth on another, close enough that words stand clear of it. */
  const quiet = (a: number, b: number) => {
    lo = a;
    hi = b;
    for (let r = 0; r < P; r++) for (let q = a; q < b; q++) put(q, r, ground, 0);
    const cx = (a + b - 1) / 2;
    const hw = (b - a) / 2;
    const half = P / 2;
    for (let k = 0; k < 2; k++) {
      const cy = plan.centre + k * half;
      medallion(cx, cy, hw, half / 2, 0, 3, 2, [
        { to: 1, yarn: tone, band: 0 },
        { to: 0.9, yarn: ground, band: 0 },
        { to: 0.8, yarn: tone, band: 0 },
        { to: 0.62, yarn: ground, band: 0 },
        { to: 0.56, yarn: tone, band: 0 },
        { to: 0.38, yarn: ground, band: 0 },
      ]);
      stamp(HORNS, cx, cy, tone, tone, 0);
      stamp(STAR, a + 6, cy + half / 2, tone, tone, 0);
      stamp(STAR, b - 6, cy + half / 2, tone, tone, 0);
    }
    lo = 0;
    hi = N;
  };

  const spans: [number, number][] = plan.calm
    ? [
        [0, plan.calm[0]],
        [plan.calm[1], N],
      ]
    : [[0, N]];
  for (const [a, b] of spans) {
    const w = b - a;
    if (w < 8) continue;
    const both = a === 0 && b === N;
    const room = both ? N / 2 : w;
    const left = a === 0 ? a + border(1, room) : a;
    const right = b === N ? b - border(-1, room) : b;
    const cx = plan.axis > a + w * 0.2 && plan.axis < b - w * 0.2 ? plan.axis : (left + right - 1) / 2;
    field(left, right, cx);
  }
  if (plan.calm) {
    const [a, b] = plan.calm;
    quiet(a, b);
    // The stripe is bound by a comb on each side, its teeth reaching into the calm.
    const edge = b - a > 40 ? 6 : 3;
    if (a > 0) comb(a, edge, 1, main, ground, 6);
    if (b < N) comb(b - edge, edge, -1, main, ground, 6);
    if (a > 0) solid(a - 1, 1, outline, 6);
    if (b < N) solid(b, 1, outline, 6);
  }

  // A slit opens where two yarns meet along one warp for more than a pass.
  for (let r = 0; r < P; r++) {
    for (let q = 1; q < N; q++) {
      const meet = at(q, r) !== at(q - 1, r);
      if (meet && (at(q, r + 1) !== at(q - 1, r + 1) || at(q, r - 1) !== at(q - 1, r - 1))) slit[r * N + q] = 1;
    }
  }
  return { ends: N, passes: P, yarn, band, slit };
}
