/*
 * Cantilever: a megastructure in haze, drawn with Canvas 2D through the canvas layer. A core shaft stands in the
 * tallest free slot of the stage with slab blocks threaded through it like drawers, each a street long. The blocks ride
 * out and back with their bands at a block's pace, odd storeys one way and even storeys the other, and every beat rams
 * them all out to their stops and lets them recoil. A surge holds them at their stops and a cut draws them back in. The
 * bass thickens the haze at the foot, the highs light windows at night, and a soffit lamp burns where each block leaves
 * the core as strongly as the song is loud. A block never reaches the words, the cover or the controls.
 *
 * Every input goes through the shared follower, so under Calm the frames follow the loudness alone. The site is cast
 * once per layout and theme; a new layout dissolves in over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { buildSite } from "./cantilever/layout";
import { clamp, createFollower, dust, ease, mend, recess, rgb, rng, stageKey, stepFollower } from "./shared/concrete";
import { createDissolve } from "./shared/dissolve";
import { mockStage } from "./shared/mockStage";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Site } from "./cantilever/layout";

/** The programs Cantilever compiles, for warming the shader cache ahead of the stage. */
export const CANTILEVER_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the site is cast on it.
const SETTLE = 3;

export function createCantilever(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const S = createFollower();
  const D = dust(layer.scratch, 500);
  const rr = rng(77);

  let site: Site | null = null;
  let key = "";
  let builtKey = "";
  let pending = "";
  let age = 0;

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

      // The site is cast again when the stage, the theme or a working part moved and has held still for a few
      // frames. A faded control stays a working part, so a control fade never re-casts it.
      const want = `${stageKey(st)};${dpr}`;
      if (want !== key) {
        if (want === pending) age++;
        else {
          pending = want;
          age = 0;
        }
        if (!key || age >= SETTLE) key = want;
      }
      if (!site || builtKey !== key) {
        if (site !== null && !f.still) fade.capture();
        builtKey = key;
        site = buildSite(st, layer.scratch);
      }
      const { G, light, T, sts, floor } = site;
      const dt = f.dt;
      const snap = f.still || !S.seeded;

      stepFollower(S, f, 5);
      D.step(dt, 300);
      for (const q of D.p) if (q.y > floor) q.age = q.life;
      D.shun(G.text, 12);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = rgb(st.ground);
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.translate(S.sx, S.sy);
      ctx.drawImage(site.back, 0, 0, W, H);

      for (const s of sts) {
        const k = s.far ? 0.6 : 1;
        ctx.drawImage(s.ccv, s.cx - s.cw / 2, s.y, s.cw, s.h);
        for (const b of s.blocks) {
          const stop = b.dir > 0 ? b.lim[1] : b.lim[0];
          const ride = clamp(S.lev[b.band] * 1.2 - 0.25 * S.cut, 0, 1) * 0.55;
          const ram = Math.min(1, S.hit * 0.75 + S.surge);
          // The ride follows its band at a block's pace; only the ram is sudden. A still lands on its pose.
          b.r = snap ? ride : b.r + (ride - b.r) * ease(dt, ride > b.r ? 0.12 : 0.3);
          const target = b.dir * stop * Math.min(1, b.r + ram);
          const was = b.p;
          b.p = snap ? target : b.p + (target - b.p) * ease(dt, Math.abs(target) > Math.abs(b.p) ? 0.03 : 0.12);
          const x = s.cx + b.off - b.len / 2 + b.p * k;
          if (S.fired && !s.far) {
            for (let i = 0; i < 5; i++) {
              D.add(s.cx + (rr() - 0.5) * s.cw, b.by + b.bh, (rr() - 0.5) * 40 + (b.p - was) * 4, 10 + rr() * 50, 0.7 + rr() * 0.9, i % 3 ? 0.7 + rr() * 1.3 : 3 + rr() * 5, 1);
            }
          }
          // The block's shadow falls down the core and across the block below.
          ctx.fillStyle = light ? `rgba(40,46,70,${s.far ? 0.16 : 0.4})` : `rgba(0,0,0,${s.far ? 0.25 : 0.6})`;
          ctx.fillRect(x + 12, b.by + b.bh, b.len - 6, b.bh * 0.34);
          ctx.fillRect(s.cx - s.cw / 2, b.by + b.bh, s.cw, b.bh * 0.42);
          ctx.drawImage(b.bcv, x, b.by, b.len, b.bh);
          if (light || s.far) continue;
          // At night a soffit lamp burns where each block leaves the core, as strong as the song is loud.
          const lx = s.cx + b.dir * s.cw * 0.5;
          const ly = b.by + b.bh;
          const lr = b.bh * 1.5;
          const lg = ctx.createRadialGradient(lx, ly, 0, lx, ly, lr);
          lg.addColorStop(0, `rgba(255, 206, 130, ${0.16 + 0.34 * S.loud})`);
          lg.addColorStop(0.5, `rgba(255, 206, 130, ${0.04 + 0.08 * S.loud})`);
          lg.addColorStop(1, "rgba(255, 206, 130, 0)");
          ctx.globalCompositeOperation = "lighter";
          ctx.fillStyle = lg;
          ctx.fillRect(lx - lr, ly, lr * 2, lr);
          ctx.globalCompositeOperation = "source-over";
          ctx.fillStyle = "rgba(255, 226, 170, 0.9)";
          ctx.fillRect(lx - 3, ly, 6, 1.6);
          // A window comes on over a short rise of the highs, so it never blinks.
          ctx.fillStyle = "rgba(255, 206, 130, 0.9)";
          for (const [wx, wy, ph] of b.lit) {
            const on = clamp((S.high * 1.1 - ph) / 0.08, 0, 1);
            if (on > 0) {
              ctx.globalAlpha = on;
              ctx.fillRect(x + wx, b.by + wy, 7, b.bh * 0.22);
            }
          }
          ctx.globalAlpha = 1;
        }
      }
      // Haze at the foot, thicker with the bass.
      const fogCol = light ? [224, 226, 224] : [30, 36, 48];
      const thick = 0.35 + 0.5 * S.bass;
      const fg = ctx.createLinearGradient(0, floor - H * 0.42, 0, floor);
      fg.addColorStop(0, rgb(fogCol, 0));
      fg.addColorStop(1, rgb(fogCol, Math.min(0.92, thick + 0.2)));
      ctx.fillStyle = fg;
      ctx.fillRect(-10, floor - H * 0.42, W + 20, H * 0.42);
      D.draw(ctx, T.dust, light ? 0.7 : 0.45);
      ctx.drawImage(site.ground, 0, 0, W, H);
      ctx.restore();
      mend(ctx, W, S.sx, S.sy);
      if (G.center) recess(ctx, G.art, st.geo.tileRadius || 16, light, 4);

      fade.draw(dt);
      layer.present();
    },
    dispose() {
      site = null;
      fade.dispose();
      layer.dispose();
    },
  };
}
