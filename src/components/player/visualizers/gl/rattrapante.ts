/*
 * Rattrapante: a split-seconds pulsometer drawn with Canvas 2D through the canvas layer. The hands turn on the
 * cover's centre but sweep only a sunk sector of the dial, the widest one whose rays reach no text, no control and
 * no edge. The blued chrono hand climbs the sector at a fixed rate; each beat flies it back onto its banking pin and
 * throws the gilt split hand to where it stood, so the split hand's loupe frames the tempo on the red scale. Counters
 * in the free space count beats, mid hits and the highs. In the corner place the hands turn on the anchor's side
 * and the arbor is in view.
 *
 * Every beat, band, hit and surge reaction is gated on a nonzero drive, so under Calm the scene moves only with
 * time and the loudness. The plate is baked once per layout and theme; everything that moves is drawn each frame.
 * A new layout dissolves in over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { stageRects } from "./stageRects";
import { paintDial } from "./rattrapante/dial";
import { drawCounters, drawHub, lance, smear } from "./rattrapante/hands";
import { advanceMovement, chronoAt, createMovement } from "./rattrapante/mechanism";
import { dialRoom, layoutDial } from "./rattrapante/sector";
import { clampTo, dir, glint, rgba } from "./rattrapante/shapes";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { DialLayout } from "./rattrapante/sector";
import type { Metal, Rgb } from "./rattrapante/shapes";
import type { VisRect } from "../../../../visRuntime/protocol";

/** The programs Rattrapante compiles, for warming the shader cache ahead of the stage. */
export const RATTRAPANTE_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the dial is laid out on it.
const SETTLE = 3;
// Seconds a new layout takes to dissolve in.
const GLIDE = 0.35;
// The sunray sheen's lobes, two bright ones across the arbor.
const SHEEN_STOPS = 96;
const SHEEN_LOBE = Array.from({ length: SHEEN_STOPS + 1 }, (_, i) => Math.pow(Math.abs(Math.cos((i / SHEEN_STOPS) * Math.PI)), 5));

export function createRattrapante(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const m = createMovement();

  let L: DialLayout | null = null;
  let plate: OffscreenCanvas | null = null;
  let vignette: CanvasGradient | null = null;
  let key = "";
  let builtKey = "";
  let builtShape = "";
  let pending = "";
  let age = 0;
  // The last frame of the old layout, fading out over the new one.
  let ghost: OffscreenCanvas | null = null;
  let ghostA = 0;
  // Each long hand's angle last frame, null after a new layout so it leaves no fan across the change.
  let gPrev: number | null = null;
  let bPrev: number | null = null;
  let subPrev: (number | undefined)[] = [];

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
      const W = rects.width;
      const H = rects.height;
      if (W < 2 || H < 2) return;
      const light = f.light;
      const dt = f.dt;
      const floor = kit.geo.floor == null ? null : H - kit.geo.floor / dpr;
      const gm = kit.geo.mask;
      const mask: VisRect | null = gm ? [gm[0] / dpr, H - (gm[1] + gm[3]) / dpr, gm[2] / dpr, gm[3] / dpr] : null;

      // The dial is laid out again when the stage, the theme or a working part moved and has held still for a few
      // frames. A faded control stays a working part, so a control fade never re-lays the dial.
      const shape = [kit.size.w, kit.size.h, dpr, rects.place, ...rects.cover, ...(rects.tile ?? []), floor ?? -1, ...(mask ?? [])]
        .concat(rects.hush.flat(), rects.controls.flatMap((c) => c.rect), f.ambient ? 1 : 0)
        .map((v) => (typeof v === "number" ? Math.round(v) : v))
        .join("|");
      const want = `${shape}|${light ? 1 : 0}`;
      if (want !== key) {
        if (want === pending) age++;
        else {
          pending = want;
          age = 0;
        }
        if (!key || age >= SETTLE) key = want;
      }
      if (!L || !plate || builtKey !== key) {
        // Only a new geometry dissolves; a theme switch is instant.
        const moved = L !== null && !f.still && key.slice(0, key.lastIndexOf("|")) !== builtShape;
        if (moved) {
          ghost ??= layer.scratch(layer.canvas.width, layer.canvas.height);
          if (ghost.width !== layer.canvas.width || ghost.height !== layer.canvas.height) {
            ghost.width = layer.canvas.width;
            ghost.height = layer.canvas.height;
          }
          const gx = ghost.getContext("2d");
          if (gx) {
            gx.globalCompositeOperation = "copy";
            gx.drawImage(layer.canvas, 0, 0);
            ghostA = 1;
          }
        }
        builtKey = key;
        builtShape = key.slice(0, key.lastIndexOf("|"));
        L = layoutDial(dialRoom(rects, mask, floor, f.ambient));
        plate = layer.scratch(kit.size.w, kit.size.h);
        paintDial(plate, L, W, H, dpr, light);
        vignette = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
        vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
        vignette.addColorStop(1, `rgba(0, 0, 0, ${light ? 0.12 : 0.5})`);
        gPrev = null;
        bPrev = null;
        subPrev = [];
      }
      const lay = L;
      advanceMovement(m, f, dt, lay.span);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.drawImage(plate, 0, 0, W, H);

      // Sunray sheen: brighter when loud; a beat jolts the light a little, a surge rakes it across the dial.
      const sg = ctx.createConicGradient(-2.36 + m.rake, lay.cx, lay.cy);
      const lift = 0.22 + 1.0 * m.energy + 0.3 * m.bassEnv;
      const base = light ? 0.06 : 0.025;
      const lobe = light ? 0.2 : 0.09;
      for (let i = 0; i <= SHEEN_STOPS; i++) {
        sg.addColorStop(i / SHEEN_STOPS, `rgba(255, 246, 225, ${((i % 2 ? 0 : base) + lobe * SHEEN_LOBE[i]) * lift})`);
      }
      ctx.fillStyle = sg;
      ctx.fillRect(0, 0, W, H);
      // The cover's glow, filled only over the box its gradient reaches.
      const p = f.palette;
      const pal: Rgb = [p[0] * 255, p[1] * 255, p[2] * 255];
      const gR = lay.R * 1.25;
      const cg = ctx.createRadialGradient(lay.cx, lay.cy, lay.open ? 0 : lay.cv.half * 0.8, lay.cx, lay.cy, gR);
      cg.addColorStop(0, rgba(pal, (0.03 + 0.17 * m.energy) * (light ? 0.5 : 1)));
      cg.addColorStop(1, rgba(pal, 0));
      ctx.fillStyle = cg;
      ctx.fillRect(lay.cx - gR, lay.cy - gR, 2 * gR, 2 * gR);

      drawCounters(ctx, lay, m, subPrev, light);

      // The hands stay inside the sector whatever the springs do.
      const { k, R, z0, span } = lay;
      const lo = lay.a0 + 0.012;
      const hi = lay.a1 - 0.012;
      const hubG = clampTo(z0 + m.g, lo, hi);
      const tipG = clampTo(z0 + m.gTip, lo, hi);
      const hubB = clampTo(z0 + chronoAt(m, span) + m.off, lo, hi);
      const tipB = clampTo(z0 + m.bTip, lo, hi);
      const bendG = clampTo(tipG - hubG, -0.06, 0.06);
      const bendB = clampTo(tipB - hubB, -0.075, 0.075);
      const lenG = R - 30.5 * k;
      const lenB = R - 45 * k;
      const blue: Metal = light ? "blued" : "bluedLit";
      smear(ctx, lay, gPrev ?? hubG, hubG, lenG, 5 * k, "gold", 13.5 * k);
      lance(ctx, lay, hubG, bendG, lenG, 5 * k, "gold", 5 * k, light, 13.5 * k);
      smear(ctx, lay, bPrev ?? hubB, hubB, lenB, 7.4 * k, blue, 0);
      lance(ctx, lay, hubB, bendB, lenB, 7.4 * k, blue, 8 * k, light, 0);
      gPrev = hubG;
      bPrev = hubB;
      if (lay.open) drawHub(ctx, lay, hubB, light, blue);

      if (m.pinGlint > 0.02) {
        const [dx, dy] = dir(lay.pinZ);
        glint(ctx, lay.cx + dx * lay.pinR, lay.cy + dy * lay.pinR, m.pinGlint * (light ? 0.7 : 1), 11 * k * m.pinSize);
      }

      if (vignette) {
        ctx.fillStyle = vignette;
        ctx.fillRect(0, 0, W, H);
      }

      if (ghost && ghostA > 0) {
        const e = ghostA * ghostA * (3 - 2 * ghostA);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = e;
        ctx.drawImage(ghost, 0, 0);
        ctx.globalAlpha = 1;
        ghostA = Math.max(0, ghostA - dt / GLIDE);
        if (ghostA === 0) ghost = null;
      }

      layer.present();
    },
    dispose() {
      ghost = null;
      plate = null;
      layer.dispose();
    },
  };
}
