/*
 * Shadow Plan: a housing estate seen from straight above the cover, drawn with Canvas 2D through the canvas layer.
 * Slabs, towers and podiums stand on a paved deck; a height cannot be seen from above, only read, by how far a roof
 * leans away from the eye and by the length of the shadow it throws. The bands set the heights left to right, so
 * the spectrum is read in shadow. A beat lunges every block up by its mass and sends a shock ring across the deck; a
 * surge stands the estate at full height and a cut sinks it. By day one sun casts parallel shadows; by night the
 * cover is the only lamp, its reach set by the loudness, and every shadow fans away from it.
 *
 * Every input goes through the shared follower, so under Calm the frames follow the loudness alone. The estate and
 * the deck are laid out once per layout and theme; a new layout dissolves in over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { buildDeck } from "./shadowPlan/deck";
import { drawBlocks, drawRing, drawShadows, setHeights } from "./shadowPlan/draw";
import { layoutEstate } from "./shadowPlan/layout";
import { createFollower, mixRgb, recess, rgb, stageKey, stepFollower, tones } from "./shared/concrete";
import { createDissolve } from "./shared/dissolve";
import { mockStage } from "./shared/mockStage";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Deck } from "./shadowPlan/deck";
import type { Estate } from "./shadowPlan/layout";

/** The programs Shadow Plan compiles, for warming the shader cache ahead of the stage. */
export const SHADOW_PLAN_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the estate is laid out on it.
const SETTLE = 3;

export function createShadowPlan(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const S = createFollower();

  let E: Estate | null = null;
  let D: Deck | null = null;
  let key = "";
  let builtKey = "";
  let pending = "";
  let age = 0;
  // Seconds since the last beat sent a ring.
  let ring = 9;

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
      const light = st.light === 1;

      // The estate is laid out again when the stage, the theme or a working part moved and has held still for a few
      // frames. A faded control stays a working part, so a control fade never re-lays it.
      const want = `${stageKey(st)};${dpr}`;
      if (want !== key) {
        if (want === pending) age++;
        else {
          pending = want;
          age = 0;
        }
        if (!key || age >= SETTLE) key = want;
      }
      if (!E || !D || builtKey !== key) {
        if (E !== null && !f.still) fade.capture();
        builtKey = key;
        E = layoutEstate(st);
        D = buildDeck(layer.scratch, E, W, H, dpr, light);
      }

      stepFollower(S, f, 4);
      const T = tones(light);
      const lampCol = mixRgb(st.palette[0], [255, 236, 204], 0.45);
      if (S.fired) ring = 0;
      ring += f.dt;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = rgb(st.ground);
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.translate(S.sx, S.sy);
      ctx.drawImage(D.ground, -12, -12, W + 24, H + 24);

      const sunA = 0.72 + 0.22 * Math.sin(f.t * 0.05);
      const sun: [number, number] = [Math.cos(sunA), Math.sin(sunA)];
      if (!light) {
        // The cover lamp: its reach follows the loudness and it dies away on a curve, never at a rim.
        const { lamp } = E;
        const R = Math.hypot(W, H) * (0.3 + 0.55 * S.loud);
        const g = ctx.createRadialGradient(lamp[0], lamp[1], E.G.art[2] * 0.4, lamp[0], lamp[1], R);
        g.addColorStop(0, rgb(lampCol, 0.62));
        g.addColorStop(0.35, rgb(lampCol, 0.26));
        g.addColorStop(0.7, rgb(lampCol, 0.07));
        g.addColorStop(1, rgb(lampCol, 0));
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = g;
        ctx.fillRect(-12, -12, W + 24, H + 24);
        ctx.globalCompositeOperation = "source-over";
      }

      setHeights(E, S);
      drawShadows(ctx, E, D, sun, light, W, H, dpr);
      drawRing(ctx, E, ring, lampCol, light);
      drawBlocks(ctx, E, S, T, sun, lampCol, light, W, H);
      ctx.restore();
      if (E.G.center) recess(ctx, E.G.art, st.geo.tileRadius || 16, light, 5);

      fade.draw(f.dt);
      layer.present();
    },
    dispose() {
      E = null;
      D = null;
      fade.dispose();
      layer.dispose();
    },
  };
}
