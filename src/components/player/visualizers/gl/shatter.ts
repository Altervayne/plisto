/*
 * Shatter (Brutalist): the cover cast as a thick concrete panel in the tile's place, drawn with Canvas 2D through the
 * canvas layer. The panel is sawn into heavy pieces along a few straight cuts over a rebar mesh. Each beat lands as a
 * blow at one point: the piece under it is driven into the recess and the others are thrown up and out from that
 * point by their own mass, never further than a fifth of the panel, so a moment shows the panel at several depths.
 *
 * Each lock jolts the frame, lets dust out of the seams and may chip an arris; the chips stay until the next track.
 * Locked, the seams close to hairlines and the tile is the cover again. Nothing lights: depth reads from the family's
 * one light at the upper left.
 *
 * The wall around it is broken too: the panel's cuts run on through it as cracks, a mural in the cover's colours lies
 * under the casting, loudness slides the slabs apart over it and each blow crosses them as a shock. Every input goes
 * through the shared follower, so under Calm the wall only opens and closes with the loudness.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { cutPanel, landBeat, settle } from "./shatter/blow";
import { buildGrit, buildWall, drawMesh, drawPieces } from "./shatter/draw";
import { createBrokenStage } from "./shatter/stage";
import { createFollower, dust, grow, mend, recess, rgb, rng, stageKey, stepFollower, tones } from "./shared/concrete";
import { controlRects, coverSource, grid, home } from "./shared/coverPlay";
import { mockStage } from "./shared/mockStage";
import { readCover } from "./shared/paint";

// -- Type Imports --
import type { Piece, Pt } from "./shatter/blow";
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { MockRgb } from "./shared/mockStage";

/** The programs Shatter compiles, for warming the shader cache ahead of the stage. */
export const SHATTER_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Chips a panel can carry over one track.
const CHIP_MAX = 70;

/** The cover upright on an n px canvas; with no pixels, its three colours from top to bottom. */
function uprightCover(scratch: (w: number, h: number) => OffscreenCanvas, cover: ImageBitmap | null, n: number, palette: readonly MockRgb[]) {
  const cv = scratch(n, n);
  const c = cv.getContext("2d");
  if (!c) throw new Error("2d context unavailable");
  if (cover) {
    c.translate(0, n);
    c.scale(1, -1);
    c.drawImage(cover, 0, 0, n, n);
  } else {
    const g = c.createLinearGradient(0, 0, 0, n);
    palette.forEach((p, i) => g.addColorStop(i / Math.max(1, palette.length - 1), rgb(p)));
    c.fillStyle = g;
    c.fillRect(0, 0, n, n);
  }
  return cv;
}

export function createShatter(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const S = createFollower();
  const D = dust(layer.scratch, 600);
  const hit: Pt = [0.5, 0.5];
  const broken = createBrokenStage(layer.scratch, ctx);

  let pieces: Piece[] = [];
  let pieceKey = "";
  let track = -1;
  let chips = 0;
  let lockT = 9;

  let wall: OffscreenCanvas | null = null;
  let grit: CanvasPattern | string = "#000";
  let wallKey = "";

  // The cover key while the track has no art, so its stand-in colours are drawn once.
  const none = {};
  let face: OffscreenCanvas | null = null;
  let faceKey = "";
  let faceSrc: object | null = null;

  return {
    mode: "image",
    bloom: 0,
    exposure: 1,
    inkGain: 1,
    trail: null,
    vignette: 0,
    draw(f: Frame) {
      layer.begin();
      const st = mockStage(kit, f);
      const { w: W, h: H, dpr } = st;
      if (W < 2 || H < 2) return;
      const dt = f.dt;
      const light = st.light === 1;
      const t = tones(light);
      const hm = home(st.geo);
      const corner = st.geo.place === "corner";

      stepFollower(S, f, 5);
      const pk = hm.w.toFixed(0);
      if (pk !== pieceKey) {
        pieces = cutPanel();
        pieceKey = pk;
      }
      // A new track casts a fresh panel: the chips of the last one go.
      if (f.trackSeq !== track) {
        track = f.trackSeq;
        for (const p of pieces) p.chips = [];
        chips = 0;
      }
      const wk = `${W}x${H}x${dpr}${light ? "l" : "d"}`;
      if (!wall || wk !== wallKey) {
        wall = buildWall(layer.scratch, W, H, dpr, light);
        grit = buildGrit(layer.scratch, ctx, light) ?? rgb(t.shade);
        wallKey = wk;
      }
      const n = Math.max(8, Math.round(hm.w * dpr));
      const src = f.cover ?? none;
      const fk = `${n};${f.cover ? "" : st.palette.join("|")}`;
      if (!face || faceSrc !== src || faceKey !== fk) {
        face = uprightCover(layer.scratch, f.cover, n, st.palette);
        faceSrc = src;
        faceKey = fk;
      }

      const on = f.playing && f.sig.drive > 0;
      const ctl = controlRects(st.geo);
      const hush = st.geo.hush.map((r) => grow(r, 10));
      const stops = hush.concat(ctl.concat(st.geo.avoid).map((r) => grow(r, 6)));

      const landed = landBeat(pieces, S, f.sig.bassHit, on, hm, hush, corner, hit);
      const art = coverSource(f.cover, none, st.palette, (k) => readCover(layer.scratch, f.cover, k, st.palette));
      const spec = {
        w: W,
        h: H,
        dpr,
        s: Math.sqrt((W * H) / 680000),
        light,
        tile: hm.r,
        words: st.geo.hush.concat(ctl),
        corner,
        seed: 1013 + 977 * f.trackSeq,
      };
      if (landed) broken.blow(hm.x + landed.hit[0] * hm.w, hm.y + landed.hit[1] * hm.h, landed.weight * (0.3 + 0.7 * S.loud));
      broken.step(f, S, spec, `${stageKey(st)}|${dpr}|${f.trackSeq}|${art.tag}`, art.key, () => grid(art, 64, 64), wall, D);
      if (landed) {
        // Grit off the struck point.
        const { r, weight } = landed;
        const gx = hm.x + landed.hit[0] * hm.w;
        const gy = hm.y + landed.hit[1] * hm.h;
        for (let i = 0; i < 10 + 14 * weight; i++) D.add(gx, gy, (r() - 0.5) * 260, -60 - r() * 200, 0.5 + r() * 0.5, 0.7 + r() * 1.1, 1.2);
        D.add(gx, gy, 0, -10, 1.2, 9 + 8 * weight);
      }

      // Lock: the frame jolts, dust leaves the seams, and now and then an arris chips.
      for (const p of settle(pieces, dt, hm, stops, corner, on && S.cut > 0.5)) {
        lockT = Math.min(lockT, 0.25 * (1 - Math.min(1, p.m / 3)));
        const r = rng((f.t * 1000 + p.cx * 977) | 0);
        const k = Math.round(3 + 3 * p.m);
        for (let i = 0; i < k; i++) {
          const e = (r() * p.poly.length) | 0;
          const u = p.poly[e];
          const v = p.poly[(e + 1) % p.poly.length];
          const s = r();
          D.add(hm.x + (u[0] + (v[0] - u[0]) * s) * hm.w, hm.y + (u[1] + (v[1] - u[1]) * s) * hm.h, (r() - 0.5) * 70, -20 - r() * 50, 0.8 + r() * 0.7, r() > 0.55 ? 4 + r() * 5 : 0.8 + r());
        }
        if (chips < CHIP_MAX && r() < 0.16 * p.m) {
          p.chips.push({ e: (r() * p.poly.length) | 0, s: 0.15 + 0.7 * r(), size: ((4 + r() * 7) * hm.w) / 320, skew: r() });
          chips++;
        }
      }
      lockT += dt;
      D.step(dt, 160);
      D.shun(hush.concat(ctl), 6);
      // The lock thud: a short jolt straight down.
      const thud = lockT < 0.25 ? Math.cos(lockT * 40) * 3 * Math.exp(-lockT / 0.08) : 0;
      const sx = S.sx;
      const sy = S.sy + thud;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.translate(sx, sy);
      broken.draw(ctx, wall, W, H);
      // The wall's light follows the eased loudness: a wide soft pool above the panel.
      const pool = ctx.createRadialGradient(hm.cx - hm.w * 0.3, hm.cy - hm.w * 0.6, 10, hm.cx, hm.cy, Math.max(W, H) * 0.7);
      pool.addColorStop(0, `rgba(255, 246, 228, ${(light ? 0.18 : 0.1) * (0.3 + S.loud)})`);
      pool.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = pool;
      ctx.fillRect(-10, -10, W + 20, H + 20);
      recess(ctx, hm.r, hm.rad, light, 9);
      drawMesh(ctx, hm, light);
      drawPieces(ctx, pieces, hm, face, wall, dpr, grit, light);
      D.draw(ctx, t.dust, light ? 0.65 : 0.55);
      ctx.restore();
      mend(ctx, W, sx, sy);

      layer.present();
    },
    dispose() {
      pieces = [];
      wall = null;
      broken.dispose();
      face = null;
      layer.dispose();
    },
  };
}
