/*
 * The great kilim: a flat-woven cloth across the whole stage, growing row by row over a taut warp the pattern is inked
 * on. Loudness sets how fast rows go in; the bands choose the dye lot each motif takes for the passes being woven, so
 * the cloth keeps the shape of the song. New weft lies in loose arcs until a beat: the reed comes down, packs it
 * across the whole width, lays one silk float and starts the next pass in bright yarn. At its highest the fell stays
 * put and the cloth winds down over the breast beam at the foot, so weaving never ends.
 *
 * The cloth and the warp ahead live on one canvas used as a ring, a strip per weft row, so a row is painted once. Under
 * Calm rows pack themselves as they go in, nothing swings and the lots follow the loudness alone.
 */

// -- Local Imports --
import { LOTS, YARN, dyeLots, dyeYarns, fromLch } from "./dyes";
import { makeDraft } from "./draft";
import { planKilim } from "./plan";
import { barePatch, context, drawApron, drawBobbins, drawReed, mod, rawWarp } from "./gear";
import { paintRow, threadTable } from "./threads";
import { clamp, css, ease, mix, rng, shade } from "../shared/paint";

// -- Type Imports --
import type { Lch } from "./dyes";
import type { Cloth } from "./gear";
import type { Frame } from "../kit";
import type { CoverGrid } from "../shared/coverPlay";
import type { MockStage } from "../shared/mockStage";
import type { Ctx2D, Rgb, Scratch } from "../shared/paint";

// Weft rows that lie loose before they pack themselves.
const LOOSE = 12;
// The passes one dye lot lasts.
const LOT_PASSES = 4;
const LOT_RING = 128;
const BANDS = 24;
// Backing pixels of thread painted in one frame while the cloth is first laid. Counted rather than timed, so every
// run draws the same frames.
const FILL = 420_000;

export function createKilim(scratch: Scratch) {
  let cl: Cloth | null = null;
  let strung = false;
  let dyed: Lch[] = [];
  const lotRing = new Uint8Array(LOT_RING * BANDS);
  const env = new Float32Array(BANDS);
  const st = { rows: 0, packed: 0, loose: 0, inked: 0, lotAt: -1, gap: 1, packing: false, strike: 0, hit: false, swing: 0, spin: 0, side: 1, target: 0 };
  let brightRows = new Set<number>();
  let rnd = rng(1);

  const lotOf = (pass: number, band: number) => lotRing[mod(Math.floor(pass / LOT_PASSES), LOT_RING) * BANDS + band];
  const bright = (r: number) => (brightRows.has(r) ? 2 : 0);

  /** Chooses the lots for the passes row `r` opens, from what each band is doing now. */
  const chooseLots = (r: number, loud: number, bands: boolean) => {
    const block = Math.floor(r / ((cl as Cloth).plan.rows * LOT_PASSES));
    while (st.lotAt < block) {
      st.lotAt++;
      for (let b = 0; b < BANDS; b++) {
        const v = bands ? loud * 1.9 + env[b] * 1.9 - 0.55 : loud * 3.2;
        lotRing[mod(st.lotAt, LOT_RING) * BANDS + b] = clamp(Math.round(v + (rnd() - 0.5) * 0.9), 0, LOTS - 1);
      }
    }
  };

  const paint = (c: Cloth, r: number, bare: boolean) => {
    if (c.draft) paintRow(c.strip.data, c.plan.w, c.plan.x0, r, c.plan.rows, c.draft, c.table, c.ink, lotOf, bright, bare);
  };
  const toRing = (c: Cloth, r: number, bare: boolean) => {
    paint(c, r, bare);
    c.rx.putImageData(c.strip, 0, (c.cap - 1 - mod(r, c.cap)) * c.plan.row);
  };

  const bottom = (c: Cloth) => c.plan.h + c.plan.under;
  /** How far the cloth has wound on, in backing px. */
  const wound = (c: Cloth) => Math.max(0, Math.round(st.rows * c.plan.row - (bottom(c) - c.plan.top)));
  const rowsTo = (c: Cloth, y: number) => Math.floor((bottom(c) - y) / c.plan.row);

  /** Copies the backing rows [y0, y0 + n) of the stage out of the ring, to `dy`. */
  const blit = (x: Ctx2D, c: Cloth, y0: number, n: number, dy = y0) => {
    const { w, row } = c.plan;
    const H = c.cap * row;
    let left = n;
    let y = mod(y0 - bottom(c) - wound(c), H);
    let to = dy;
    while (left > 0) {
      const take = Math.min(left, H - y);
      x.drawImage(c.ring, 0, y, w, take, 0, to, w, take);
      left -= take;
      to += take;
      y = 0;
    }
  };

  /** The cloth turning over the breast beam: rows close up and fall away from the light. */
  const drawBeam = (x: Ctx2D, c: Cloth, dpr: number) => {
    const { w, h, beam } = c.plan;
    if (c.apron) {
      const g = x.createLinearGradient(0, beam - 9 * dpr, 0, beam);
      g.addColorStop(0, "rgba(20, 16, 12, 0)");
      g.addColorStop(1, "rgba(20, 16, 12, 0.38)");
      x.fillStyle = g;
      x.fillRect(0, beam - 9 * dpr, w, 9 * dpr);
      x.drawImage(c.apron, 0, beam);
      return;
    }
    const deep = h - beam;
    const R = deep * 1.06;
    const step = Math.max(1, Math.round(dpr));
    for (let y = 0; y < deep; y += step) {
      const src = beam + Math.round(R * Math.asin(Math.min(1, y / R)));
      blit(x, c, Math.min(src, h + c.plan.under - step), step, beam + y);
    }
    const g = x.createLinearGradient(0, beam - deep * 0.3, 0, h);
    const tone = shade(c.ink.gap, -0.35);
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      g.addColorStop(u, css(tone, 0.12 * u + 0.74 * (1 - Math.sqrt(1 - 0.96 * u * u))));
    }
    x.fillStyle = g;
    x.fillRect(0, beam - deep * 0.3, w, h);
  };

  /** One silk float: a long satin run over the widest motif the newest row crosses near a random spot. */
  const silkFloat = (c: Cloth, r: number, weight: number) => {
    const { draft, plan } = c;
    if (!draft) return;
    const N = draft.ends;
    const o = mod(Math.floor(r / plan.rows), draft.passes) * N;
    const calm = plan.draft.calm;
    let best = 0;
    let at = -1;
    let len = 0;
    for (let q = 0, a = 0; q <= N; q++) {
      if (q < N && draft.yarn[o + q] === draft.yarn[o + a]) continue;
      const y = draft.yarn[o + a];
      const inside = calm && a >= calm[0] - 1 && a < calm[1];
      const v = y > YARN.outline && !inside ? Math.min(26, q - a) * (0.5 + rnd()) : 0;
      if (v > best) {
        best = v;
        at = a;
        len = q - a;
      }
      a = q;
    }
    if (at < 0 || len < 3) return;
    const run = Math.min(len - 1, Math.round(10 + 16 * weight));
    const from = at + Math.floor((len - run) * rnd());
    const y = draft.yarn[o + at];
    // Silk in the motif's own dye, brighter than its wool.
    const k = (y * LOTS + LOTS - 1) * 3;
    const col = mix([c.lots[k], c.lots[k + 1], c.lots[k + 2]], [255, 248, 232], y === YARN.wool ? 0.5 : 0.22);
    const { end, row, x0 } = plan;
    const x = x0 + from * end;
    const w = run * end;
    const h = Math.max(row * 2, Math.round(end * 0.62));
    const top = mod(-(r + 1), c.cap) * row;
    const s = c.rx;
    s.fillStyle = "rgba(0, 0, 0, 0.5)";
    s.beginPath();
    s.roundRect(x + 1, top + row * 0.6, w, h, h / 2);
    s.fill();
    const g = s.createLinearGradient(0, top, 0, top + h);
    g.addColorStop(0, css(shade(col, 0.4)));
    g.addColorStop(0.5, css(col));
    g.addColorStop(1, css(shade(col, -0.3)));
    s.fillStyle = g;
    s.beginPath();
    s.roundRect(x, top, w, h, h / 2);
    s.fill();
  };

  /** Beds the loose rows into the cloth. */
  const bed = (c: Cloth) => {
    while (st.loose > 0) {
      toRing(c, st.packed, false);
      brightRows.delete(st.packed - c.plan.rows * 4);
      st.packed++;
      st.loose--;
    }
  };

  return {
    /** Strings the warp for a new cloth on `s`; `lay` then draws up its draft and fills it in. */
    start(s: MockStage, g: CoverGrid, wood: Rgb, seed: number, still: boolean) {
      const plan = planKilim(s);
      const dark = s.light === 0;
      const yarns = dyeYarns(g, dark);
      const lots = dyeLots(yarns);
      const { w, h, row, rows, end } = plan;
      const same = cl && cl.plan.w === w && cl.plan.h === h && cl.plan.row === row;
      const cap = Math.ceil((h + plan.under) / row) + rows * 8;
      const ring = same && cl ? cl.ring : scratch(w, cap * row);
      const open = same && cl ? cl.open : scratch(w, LOOSE * row);
      const reed = scratch(w, Math.round(19 * s.dpr));
      drawReed(reed, plan, wood, s.dpr);
      rnd = rng(seed);
      const hue = yarns[YARN.wool];
      cl = {
        plan,
        draft: null,
        table: threadTable(end, row),
        ink: {
          lots,
          wool: fromLch(dark ? [0.4, hue[1] * 0.6, hue[2]] : [0.87, hue[1] * 0.8, hue[2]]),
          gap: fromLch(dark ? [0.155, yarns[0][1] * 0.8, yarns[0][2]] : [0.7, hue[1], hue[2]]),
          ink: dark ? 0.62 : 0.6,
        },
        lots,
        ring,
        rx: context(ring),
        cap,
        open,
        ox: context(open),
        strip: new ImageData(w, row),
        reed,
        plain: null,
        raw: null,
        apron: null,
        bobbins: [],
      };
      strung = true;
      cl.raw = rawWarp(scratch, cl, cl.ink.wool);
      cl.plain = barePatch(scratch, cl, dark);
      dyed = yarns;
      cl.rx.clearRect(0, 0, w, cap * row);
      const n = Math.round(s.w / 82);
      for (let i = 0; i < n; i++) {
        const q = Math.round(((i + 0.25 + rnd() * 0.5) / n) * plan.draft.ends);
        const calm = plan.draft.calm;
        if (calm && q > calm[0] - 3 && q < calm[1] + 3) continue;
        cl.bobbins.push({ q, len: 16 + rnd() * 34, phase: rnd() * 6.28, col: null });
      }
      brightRows = new Set();
      const fell = still ? plan.top + (plan.start - plan.top) * 0.4 : plan.start;
      Object.assign(st, { rows: rowsTo(cl, fell), target: rowsTo(cl, fell), packed: 0, loose: 0, inked: 0, lotAt: -1, gap: 1, packing: false, strike: 0, hit: false, swing: 0, spin: 0, side: 1 });
      st.inked = st.target;
      // The part woven before the song: calm passages and fuller ones, as if from an earlier sitting.
      const blocks = Math.ceil(st.target / (rows * LOT_PASSES)) + 1;
      while (st.lotAt < blocks) {
        st.lotAt++;
        for (let b = 0; b < BANDS; b++) lotRing[mod(st.lotAt, LOT_RING) * BANDS + b] = clamp(Math.round(1.1 + Math.sin(st.lotAt * 0.9 + b * 0.35) * 0.9 + (rnd() - 0.5)), 0, LOTS - 1);
      }
    },

    /**
     * One frame's share of the first build: the draft and the apron, then the cloth already there from the foot up, then the ink on
     * the warp above it. True once all of it is in place; `all` does it in one go.
     */
    lay(all: boolean, light: boolean): boolean {
      const c = cl;
      if (!c) return false;
      const { plan } = c;
      const fresh = !c.draft;
      if (fresh) {
        c.draft = makeDraft(plan.draft);
        c.apron = light ? drawApron(scratch, c, dyed) : null;
      }
      const top = rowsTo(c, 0) + 2;
      if (fresh && !all) return false;
      let left = all ? Infinity : Math.ceil(FILL / (plan.w * plan.row));
      while (st.packed < st.target && left-- > 0) toRing(c, st.packed++, false);
      while (st.packed >= st.target && st.inked < top && left-- > 0) toRing(c, st.inked++, true);
      return st.inked >= top;
    },

    step(f: Frame) {
      const c = cl;
      if (!c) return;
      const { plan } = c;
      const { sig } = f;
      const on = f.playing && !f.still && sig.drive > 0;
      const ahead = rowsTo(c, 0) + Math.ceil(wound(c) / plan.row) + 2;
      while (st.inked < ahead) toRing(c, st.inked++, true);

      for (let b = 0; b < BANDS; b++) env[b] += ((sig.bands[b] ?? 0) - env[b]) * ease(f.dt, 0.35);
      if (f.playing && !f.still) {
        st.rows += f.dt * (plan.h / plan.row / 108) * (0.32 + 1.15 * sig.loudness + (on ? 0.35 * sig.mid : 0));
      }
      const strike = on && sig.beat > 0;
      if (strike) {
        st.packing = true;
        st.hit = true;
        st.spin += (0.9 + sig.beatWeight) * st.side;
        st.side = -st.side;
      }
      // Weft goes in while the reed is up.
      const due = Math.floor(st.rows);
      while (!st.packing && st.packed + st.loose < due) {
        const r = st.packed + st.loose;
        chooseLots(r, sig.loudness, on);
        if (!on) {
          // Calm mid-song: what lay loose is bedded first, so the rows stay in order.
          if (st.loose) {
            bed(c);
            continue;
          }
          toRing(c, r, false);
          st.packed++;
          continue;
        }
        if (st.loose >= LOOSE) {
          st.packing = true;
          break;
        }
        paint(c, r, false);
        c.ox.putImageData(c.strip, 0, st.loose * plan.row);
        st.loose++;
      }
      if (st.packing) {
        st.gap -= f.dt / 0.075;
        if (st.gap <= 0 || !on) {
          const any = st.loose > 0;
          bed(c);
          if (st.hit && any) {
            silkFloat(c, st.packed - 1, clamp(sig.beatWeight));
            for (let i = 0; i < plan.rows; i++) brightRows.add(st.packed + i);
          }
          st.hit = false;
          st.packing = false;
          st.gap = 0;
        }
      } else st.gap = Math.min(1, st.gap + f.dt / 0.22);
      st.strike = st.packing && st.hit ? Math.min(1, st.strike + f.dt / 0.06) : st.strike * Math.exp(-f.dt / 0.16);
      // The bobbins hang on their yarn as damped pendulums.
      st.spin += (-st.swing * 42 - st.spin * 3.2) * f.dt;
      st.swing += st.spin * f.dt;
      if (!on) {
        st.swing *= Math.exp(-f.dt / 0.5);
        st.spin *= Math.exp(-f.dt / 0.3);
      }
    },

    /** Draws the stage under the identity transform, in backing pixels. */
    draw(x: Ctx2D, s: MockStage) {
      const c = cl;
      if (!c || !strung) {
        x.fillStyle = css(s.ground);
        x.fillRect(0, 0, s.w * s.dpr, s.h * s.dpr);
        return;
      }
      const { plan } = c;
      const { w, h, row, end, x0 } = plan;
      const dark = s.light === 0;
      const { dpr } = s;
      x.imageSmoothingEnabled = false;
      // Until the pattern has reached them, the threads are strung but bare.
      if (st.inked < rowsTo(c, 0) + 2 && c.raw) {
        c.raw.setTransform(new DOMMatrix([1, 0, 0, 1, 0, bottom(c) - row]));
        x.fillStyle = c.raw;
      } else x.fillStyle = css(s.ground);
      x.fillRect(0, 0, w, h);
      blit(x, c, 0, plan.beam);
      if (c.plain) x.drawImage(c.plain, 0, 0);

      // The loose weft: each row stands off the last, bowed between the warps it is caught on.
      const fell = bottom(c) + wound(c) - st.packed * row;
      const g = st.gap;
      const bow = 14;
      const lift = (q: number, k: number) => {
        const u = (q % bow) / bow;
        return Math.round(g * ((k + 1) * row * 0.9 + Math.sin(u * Math.PI) * end * (0.35 + k * 0.1)));
      };
      const across = Math.max(1, Math.round(bow / 7));
      for (let q = 0; q < plan.draft.ends; q += across) {
        const sx = Math.max(0, x0 + q * end);
        const sw = Math.min(w, x0 + (q + across) * end) - sx;
        for (let k = 0; k < st.loose; k++) x.drawImage(c.open, sx, k * row, sw, row, sx, fell - (k + 1) * row - lift(q, k), sw, row);
      }
      const edge = fell - st.loose * row - (st.loose ? Math.round(g * (st.loose * row * 0.9 + end * 0.4)) : 0);
      // The reed's own shade on the warp, and the cloth's thickness at the fell.
      x.fillStyle = css([0, 0, 0], dark ? 0.4 : 0.2);
      x.fillRect(0, edge - Math.round(2 * dpr), w, Math.round(2 * dpr));

      const rest = Math.round(42 * dpr);
      const by = Math.round(edge - c.reed.height - rest * (1 - st.strike));
      x.fillStyle = css([0, 0, 0], dark ? 0.35 : 0.14);
      x.fillRect(0, by + Math.round(8 * dpr), w, Math.round(4 * dpr));
      x.drawImage(c.reed, 0, by);

      if (c.draft && st.packed >= st.target) drawBobbins(x, c, c.draft, st.packed, st.swing, fell, dpr, dark);
      if (c.draft) drawBeam(x, c, dpr);
      x.imageSmoothingEnabled = true;
    },

    /** Takes the cloth off, so nothing is drawn until the next `start`. */
    clear() {
      strung = false;
    },

    dispose() {
      cl = null;
    },
  };
}
