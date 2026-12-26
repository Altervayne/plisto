/*
 * Perpetual Aqueduct: a channel that laces between two bell towers on a still lake, drawn with Canvas 2D through
 * the canvas layer in isometric projection. It only ever runs downhill, over six weirs, and still arrives three
 * storeys up, where it falls back onto its own wheel. Paper boats ride the loop. Real light and dark looks.
 *
 * Reactions live in ./perpetualAqueduct/reactions.ts: every beat, hit, surge and bass reaction is gated on a
 * nonzero drive, so under Calm the scene moves only with time and the level.
 *
 * The structure is fitted into the largest free part of the stage, clear of the words, the controls, the
 * visible cover and the corner tile, and glides to a new fit when the geometry changes. In the corner place the
 * anchor is free ground the structure leans toward, and the moon takes the open sky farthest from everything.
 * Finding the fit is spread over frames: the last one holds until the next is found, and the first picture fades in.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { stageRects } from "./stageRects";
import { lookOf } from "./perpetualAqueduct/colours";
import { createHero } from "./perpetualAqueduct/hero";
import { P, clamp, col, createRnd, mix } from "./perpetualAqueduct/iso";
import { createParts } from "./perpetualAqueduct/parts";
import { openSky, placing, unionOf, wordBlocks } from "./perpetualAqueduct/placement";
import { createReactions } from "./perpetualAqueduct/reactions";
import { buildStructure } from "./perpetualAqueduct/structure";
import { buildEnv, clipOut, createSurroundings } from "./perpetualAqueduct/surroundings";

// -- Type Imports --
import type { BuildingCandidate, Frame, Kit, ProgramSource } from "./kit";
import type { Rgb } from "./perpetualAqueduct/iso";
import type { Fit } from "./perpetualAqueduct/placement";
import type { VisRect } from "../../../../visRuntime/protocol";

// How long a new fit takes to settle, in seconds.
const GLIDE = 0.3;
// How far past its footprint the structure draws (spray, glows, its mirror image), in iso units.
const REACH = 4;
// The time a frame may spend looking for a fit, in ms.
const FIT_BUDGET = 16;
// Seconds the first picture takes to fade in.
const APPEAR = 0.25;

/** The programs Perpetual Aqueduct compiles, for warming the shader cache ahead of the stage. */
export const PERPETUAL_AQUEDUCT_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

export function createPerpetualAqueduct(kit: Kit): BuildingCandidate {
  const layer = createCanvasLayer(kit);
  const x = layer.ctx;
  // One seeded stream, drawn in a fixed order: the structure, the surroundings, then the spray at run time.
  const rnd = createRnd(1234567);
  const st = buildStructure(rnd);
  const env = buildEnv(rnd);
  const { sim, step } = createReactions(st, rnd);
  const { drawHero } = createHero(x, st, sim, createParts(x, st, sim));
  const surround = createSurroundings(x, env);
  const HB = unionOf(st.RECTS);

  let fitKey = "";
  let fit: Fit | null = null;
  let lay: (Fit & { ambient: boolean }) | null = null;
  let search: Generator<void, Fit> | null = null;
  // How far the first picture has faded in; it only fades when its fit took more than a frame.
  let shown = 1;

  return {
    mode: "image",
    bloom: 0,
    exposure: 1,
    inkGain: 1,
    trail: null,
    // The scene paints its own vignette.
    vignette: 0,
    building: () => !fit,
    draw(f: Frame) {
      layer.begin();
      const { dpr } = kit.size;
      const rects = stageRects(kit.geo, kit.size);
      const W = rects.width;
      const Hh = rects.height;
      const s = f.sig;
      const dt = f.dt;
      const t = f.t;
      const L = f.light ? 1 : 0;
      const loud = clamp(s.loudness);

      step(s, dt, f.playing, lay?.terrace ?? false);

      // Placement, eased so a layout change glides.
      const key = JSON.stringify([W, Hh, rects.place, rects.cover, rects.tile, rects.hush, rects.keepOut]);
      if (key !== fitKey) {
        fitKey = key;
        search = placing(rects, st.RECTS, st.TRECTS);
      }
      if (search) {
        const until = f.still ? Infinity : performance.now() + FIT_BUDGET;
        let next = search.next();
        while (!next.done && performance.now() < until) next = search.next();
        if (next.done) {
          fit = next.value;
          search = null;
        }
      }
      if (!fit) {
        shown = 0;
        x.setTransform(1, 0, 0, 1, 0, 0);
        x.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
        layer.present();
        return;
      }
      if (!lay || lay.ambient !== f.ambient) lay = { ...fit, ambient: f.ambient };
      const le = 1 - Math.exp(-dt / GLIDE);
      lay.U += (fit.U - lay.U) * le;
      lay.fx += (fit.fx - lay.fx) * le;
      lay.y0 += (fit.y0 - lay.y0) * le;
      lay.mx = fit.mx;
      lay.terrace = fit.terrace;
      const { U, fx, y0, mx } = lay;
      const hx0 = fx + Math.min(mx * HB[0], mx * HB[2]) * U;
      const hw = (HB[2] - HB[0]) * U;
      const hero = { cx: hx0 + hw / 2, w: hw, y0: y0 + HB[1] * U, h: (HB[3] - HB[1]) * U };
      // The far shore sits behind the foot of the first tower.
      const shore = clamp(y0 + 0.9 * U, Hh * 0.36, Hh * 0.8);
      const corner = rects.place === "corner" && rects.tile !== null;
      const big = (r: VisRect) => r[2] > 2 && r[3] > 2;
      const ko = [...rects.hush, ...rects.keepOut.filter((r) => r !== rects.cover)].filter(big);
      const solids = (corner && rects.tile ? [rects.tile, ...rects.hush] : rects.coverShown ? [rects.cover] : []).filter(big);
      const solid: VisRect[] = [...solids, ...ko, [hx0, hero.y0, hw, hero.h]];
      const mr = Math.min(W, Hh) * 0.052;
      const cv = rects.cover;
      const sky =
        corner && rects.tile
          ? openSky(solid, W, Hh, shore, mr, rects.tile)
          : cv[0] > mr * 4
            ? { mx: cv[0] * 0.5, my: Math.max(mr * 2, Math.min(Hh * 0.16, shore * 0.3)) }
            : { mx: W * 0.5, my: Math.max(mr * 2, cv[1] * 0.5) };
      const starTop = P(st.STAR.a, st.STAR.b, -st.STAR.h + 1.2);
      const top = [fx + mx * starTop[0] * U, y0 + starTop[1] * U];
      const orx = clamp(hw * 0.8, 50, W * 0.16);
      const orbit = {
        rx: orx,
        ry: orx * 0.34,
        cx: clamp(top[0], orx * 1.5 + 12, W - orx * 1.5 - 12),
        cy: Math.max(top[1], orx * 0.75 + 16),
      };

      const pal = f.palette;
      const pals = [0, 1, 2].map((i): Rgb => [pal[i * 3] * 255, pal[i * 3 + 1] * 255, pal[i * 3 + 2] * 255]);
      const S = lookOf(pals, L, loud, t, lay.terrace, sim, ko, solid);

      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      x.globalCompositeOperation = "source-over";
      x.globalAlpha = 1;
      x.setLineDash([]);
      surround.drawSurroundings(S, W, Hh, shore, sky, sim.lakeRings);
      surround.drawBirds(S, W, Hh, orbit, false);
      // The structure never draws over the words, the controls or the tile. The clip covers its reach only.
      x.save();
      const reach: VisRect = [hx0 - REACH * U, hero.y0 - REACH * U, hw + 2 * REACH * U, hero.h + 2 * REACH * U];
      clipOut(x, reach, [...solids, ...ko], 6);
      x.setTransform(dpr * U * mx, 0, 0, dpr * U, dpr * fx, dpr * y0);
      drawHero(S);
      x.restore();
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      surround.drawBirds(S, W, Hh, orbit, true);
      surround.drawReeds(S, W, Hh, ko);
      surround.drawMotes(S, W, Hh, hero);
      surround.drawMist(S, W, Hh, shore);

      // A calm wash behind each block of words: in the corner place the tag (tile and words) and the lyric box.
      let g: CanvasGradient;
      for (const tx of corner && rects.tile ? wordBlocks(rects.tile, rects.hush) : rects.hush) {
        const tcx = tx[0] + tx[2] / 2;
        const tcy = tx[1] + tx[3] / 2;
        const tr = Math.max(tx[2], tx[3]) * 0.75;
        const washC = tcy > shore ? mix(S.lakeFar, S.lakeNear, clamp((tcy - shore) / (Hh - shore))) : S.fogC;
        x.save();
        x.translate(tcx, tcy);
        x.scale(1, Math.min(1, (tx[3] + 60) / (tx[2] + 60)));
        g = x.createRadialGradient(0, 0, tr * 0.2, 0, 0, tr);
        g.addColorStop(0, col(washC, 0.55));
        g.addColorStop(1, col(washC, 0));
        x.fillStyle = g;
        x.beginPath();
        x.arc(0, 0, tr, 0, 7);
        x.fill();
        x.restore();
      }
      const vr = Math.hypot(W, Hh) / 2;
      g = x.createRadialGradient(W / 2, Hh / 2, vr * 0.6, W / 2, Hh / 2, vr);
      g.addColorStop(0, col([0, 0, 0], 0));
      g.addColorStop(1, col(mix([0, 0, 0], [70, 76, 90], L), 0.36 - 0.22 * L));
      x.fillStyle = g;
      x.fillRect(0, 0, W, Hh);
      if (shown < 1) {
        shown = Math.min(1, shown + dt / APPEAR);
        x.fillStyle = col([f.ground[0] * 255, f.ground[1] * 255, f.ground[2] * 255], 1 - shown);
        x.fillRect(0, 0, W, Hh);
      }

      layer.present();
    },
    dispose() {
      layer.dispose();
    },
  };
}
