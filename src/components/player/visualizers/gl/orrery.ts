/*
 * Orrery: the solar system seen from straight above, drawn with Canvas 2D through the canvas layer. The cover is the
 * sun; the planets ride stacked discs geared to one crank, so a beat moves Mercury far and Neptune barely. Each
 * planet takes its light from the sun. The words and the controls sit on the orrery's own brass furniture, which
 * follows the extent of the words and fades with the controls. In the corner place the sun is a domed medallion of
 * the art and the corner tile sits in a brass frame the title plate runs into.
 *
 * Every beat, band, hit and surge reaction is gated on a nonzero drive, so under Calm the scene moves only with time
 * and the loudness. The ground is baked once per size and theme; everything that moves is drawn each frame.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { stageRects } from "./stageRects";
import { NOTCH, drawCasting, drawCrank } from "./orrery/castings";
import { drawDiscs, drawWarmth } from "./orrery/discs";
import { crankOf, followRects, plateRect, wantedRects, wordCastings } from "./orrery/furniture";
import { grainPattern, paintGround } from "./orrery/ground";
import { RATIO, firstPlaces, packOrbits, placementKeeps } from "./orrery/layout";
import { drawComet, drawPlanet } from "./orrery/planets";
import { clampTo, easeBy } from "./orrery/shapes";
import { buildRays, drawSun } from "./orrery/sun";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { HeldRect } from "./orrery/furniture";
import type { OrreryLayout } from "./orrery/layout";
import type { Rgb } from "./orrery/shapes";
import type { Rays } from "./orrery/sun";
import type { VisRect } from "../../../../visRuntime/protocol";

/** The programs Orrery compiles, for warming the shader cache ahead of the stage. */
export const ORRERY_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the system is rebuilt on it.
const SETTLE = 3;

export function createOrrery(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;

  let L: OrreryLayout | null = null;
  let ground: OffscreenCanvas | null = null;
  let grain: CanvasPattern | null = null;
  let rays: Rays | null = null;
  let vignette: CanvasGradient | null = null;
  let key = "";
  let builtKey = "";
  let pending = "";
  let age = 0;
  let placed = false;
  let lastWant = "";
  let first = true;
  // Each body's disc angle at crank 0, by BODIES index.
  const ang0 = RATIO.map((_, i) => i * 2.4);
  let crank = 0;
  let notch = 0;
  let notchV = 0;
  let notchT = 0;
  let creep = 0;
  let rim = 0.3;
  let moonA = 0;
  let moonV = 1;
  const comet = { m: Math.PI, v: 0, on: 0 };
  // The rects the furniture follows, eased.
  const held = new Map<string, HeldRect>();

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
      const sig = f.sig;
      const floor = kit.geo.floor == null ? null : H - kit.geo.floor / dpr;
      const m = kit.geo.mask;
      const mask: VisRect | null = m ? [m[0] / dpr, H - (m[1] + m[3]) / dpr, m[2] / dpr, m[3] / dpr] : null;

      // The system is rebuilt when the stage, the theme or the sun moved and has held still for a few frames.
      const want = [kit.size.w, kit.size.h, dpr, light ? 1 : 0, rects.place, ...rects.cover, floor ?? -1, ...(mask ?? [])]
        .map((v) => (typeof v === "number" ? Math.round(v) : v))
        .join("|");
      if (want !== key) {
        if (want === pending) age++;
        else {
          pending = want;
          age = 0;
        }
        if (!key || age >= SETTLE) key = want;
      }
      if (!L || !ground || !rays || builtKey !== key) {
        builtKey = key;
        L = packOrbits({ W, H, cover: rects.cover, radius: rects.radius, corner: rects.place === "corner", mask, floor });
        if (!placed) {
          placed = true;
          for (const [i, q] of firstPlaces(L, placementKeeps(rects))) ang0[i] = q - crank * RATIO[i];
        }
        ground = layer.scratch(kit.size.w, kit.size.h);
        paintGround(ground, L, W, H, dpr, light);
        grain = grainPattern(ctx, layer.scratch(96, 96), light);
        rays = buildRays(ctx, L.s);
        vignette = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
        vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
        vignette.addColorStop(1, `rgba(0, 0, 0, ${light ? 0.12 : 0.5})`);
      }
      const lay = L;
      // The furniture eases only after the words change; when the stage itself moves it follows exactly.
      const moved = want !== lastWant;
      lastWant = want;
      followRects(held, wantedRects(rects, f.ambient), dt, first || f.still || moved);
      first = false;

      const live = f.playing && sig.drive > 0;
      const p = f.palette;
      const pal: Rgb = [p[0] * 255, p[1] * 255, p[2] * 255];
      rim += (sig.loudness - rim) * easeBy(dt, 0.35);
      if (live && sig.beat > 0) notchT += NOTCH;
      for (let i = 0; i < 4; i++) {
        const h = dt / 4;
        notchV += (420 * (notchT - notch) - 26 * notchV) * h;
        notch += notchV * h;
      }
      creep += (!f.playing ? 0.002 : 0.012 + (live ? 0.05 * sig.swell + 0.06 * sig.bassMotion : 0)) * dt;
      crank = notch + creep;
      const mw = !f.playing ? 0.2 : 0.8 + (live ? 5 * sig.high + 9 * sig.highMotion : 0);
      moonV += (mw - moonV) * easeBy(dt, 0.3);
      if (live) moonV += sig.highHit * dt * 6;
      moonA += moonV * dt;
      // The comet: a surge throws it in from aphelion; it runs one pass and fades back out.
      if (live && sig.surge > 0.15 && comet.on < 0.2) {
        comet.m = -0.9;
        comet.v = 0.32;
        comet.on = 1;
      }
      if (comet.on > 0) {
        comet.m += comet.v * dt;
        if (comet.m > 0.9) comet.on = Math.max(0, comet.on - dt / 1.5);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.drawImage(ground, 0, 0, W, H);
      const k = clampTo(0.2 + 0.9 * rim, 0, 1);
      const orbit = (j: number) => ang0[lay.ids[j]] + crank * RATIO[lay.ids[j]];
      drawWarmth(ctx, lay, W, H, pal, light, k);
      drawDiscs(ctx, lay, W, H, orbit, light, rim);
      const sky = { ctx, L: lay, W, H, pal, light, k, moonA };
      drawComet(sky, comet.m, comet.on);
      for (let j = lay.n - 1; j >= 0; j--) drawPlanet(sky, j, orbit(j));
      const words: VisRect[] = [];
      for (const [id, h] of held) if (id.startsWith("hush")) words.push(plateRect(h.r, lay.s));
      drawSun(ctx, lay, rays, words, f.cover, pal, light, k);
      if (vignette) {
        ctx.fillStyle = vignette;
        ctx.fillRect(0, 0, W, H);
      }

      const brass = { ctx, s: lay.s, dpr, light, grain };
      const crankParts = crankOf(held, lay.s);
      if (crankParts) drawCrank(brass, crankParts, notch);
      for (const c of wordCastings(held, lay.s)) drawCasting(brass, c);

      layer.present();
    },
    dispose() {
      layer.dispose();
    },
  };
}
