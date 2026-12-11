/*
 * Monument: a memorial on a bare hill, drawn with Canvas 2D through the canvas layer. Two fans of tall concrete blades
 * open away from a heart, wider at the top than at the foot; with the cover centered, the cover is the heart. The bands
 * lean each blade open and light its inner edge, low on the left fan to high on the right, and a beat throws every blade
 * wider and lifts dust at the feet. A surge holds the fans wide and a cut closes them. The only light stands behind the
 * blades, a low sun by day and the cover's colors by night, as strong as the song is loud. Each fan starts beyond the
 * words on its side; words too wide for that sit on an inscription stone.
 *
 * Every input goes through the shared follower, so under Calm the frames follow the loudness alone. The site is cast
 * once per layout and theme; a new layout dissolves in over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { buildSite } from "./monument/layout";
import { clamp, createFollower, dust, ease, mixRgb, recess, rgb, rng, stageKey, stepFollower } from "./shared/concrete";
import { createDissolve } from "./shared/dissolve";
import { mockStage } from "./shared/mockStage";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Site } from "./monument/layout";

/** The programs Monument compiles, for warming the shader cache ahead of the stage. */
export const MONUMENT_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the site is cast on it.
const SETTLE = 3;

export function createMonument(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const S = createFollower();
  const D = dust(layer.scratch, 400);
  const rr = rng(5);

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

      // The site is cast again when the stage, the theme, the cover colors or a working part moved and has held
      // still for a few frames. A faded control stays a working part, so a control fade never re-casts it.
      const want = `${stageKey(st)};${dpr};${st.palette.join()}`;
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
      const { G, light, T, blades, ax, gy, hMax, floor } = site;
      const dt = f.dt;
      const snap = f.still || !S.seeded;

      stepFollower(S, f, 4);
      const wide = Math.min(1, S.hit);
      for (const q of blades) {
        const lev = (S.lev[q.band] + S.lev[Math.min(23, q.band + 1)]) / 2;
        q.lv = lev;
        const target = clamp(0.012 + lev * 0.085 * (0.6 + 0.4 * q.out) + 0.05 * S.surge - 0.03 * S.cut, 0, 0.13);
        q.a = snap ? target : q.a + (target - q.a) * ease(dt, target > q.a ? 0.07 : 0.3);
      }
      if (S.fired) {
        for (let i = 0, n = 40 * Math.min(1.2, S.fired); i < n; i++) {
          const sd = rr() < 0.5 ? -1 : 1;
          D.add(ax + sd * (site.gaps[sd] + rr() * (site.spans[sd] - site.gaps[sd])), gy - 8 - rr() * 4, sd * (10 + rr() * 50), -10 - rr() * 40, 0.8 + rr() * 1.2, rr() < 0.3 ? 5 + rr() * 9 : 0.8 + rr() * 1.2);
        }
      }
      D.step(dt, 60);
      D.shun(G.text, 12);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = rgb(st.ground);
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(site.back, 0, 0, W, H);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, floor);
      ctx.clip();
      ctx.translate(S.sx, S.sy);

      // The light behind the heart.
      const hy = gy - hMax * 0.42;
      const hr = hMax * 0.8;
      const lum = 0.25 + 0.75 * clamp(S.loud * 1.2, 0, 1);
      const hg = ctx.createRadialGradient(ax, hy, 0, ax, hy, hr);
      // The glow dies away on a curve: a straight ramp ends in a rim the eye reads as an edge on a plain sky.
      if (light) {
        hg.addColorStop(0, `rgba(255,250,232,${0.85 * lum})`);
        hg.addColorStop(0.12, `rgba(255,246,222,${0.55 * lum})`);
        hg.addColorStop(0.5, `rgba(255,246,222,${0.2 * lum})`);
        hg.addColorStop(0.8, `rgba(255,246,222,${0.04 * lum})`);
        hg.addColorStop(1, "rgba(255,246,222,0)");
      } else {
        hg.addColorStop(0, rgb(mixRgb(st.palette[1], [255, 240, 210], 0.4), 0.7 * lum));
        hg.addColorStop(0.3, rgb(st.palette[0], 0.3 * lum));
        hg.addColorStop(0.6, rgb(st.palette[0], 0.1 * lum));
        hg.addColorStop(0.85, rgb(st.palette[0], 0.02 * lum));
        hg.addColorStop(1, rgb(st.palette[0], 0));
      }
      ctx.fillStyle = hg;
      ctx.fillRect(ax - hr, hy - hr, hr * 2, hr * 2);

      for (const q of blades) {
        const ang = q.sd * (q.a + wide * 0.06 * (0.5 + 0.5 * q.out));
        ctx.save();
        ctx.translate(q.x, gy + 2);
        ctx.rotate(ang);
        ctx.drawImage(q.im.cv, -q.im.cx, -q.im.ch + 2, q.im.cw, q.im.ch);
        ctx.globalAlpha = clamp((0.12 + 1.1 * q.lv) * lum * (q.far ? 0.6 : 1), 0, 1);
        if (!light) ctx.globalCompositeOperation = "lighter";
        ctx.drawImage(q.im.rv, -q.im.cx, -q.im.ch + 2, q.im.cw, q.im.ch);
        ctx.restore();
      }
      ctx.drawImage(site.base, 0, 0, W, H);
      D.draw(ctx, T.dust, light ? 0.55 : 0.3);
      ctx.restore();
      if (G.center) recess(ctx, G.art, st.geo.tileRadius || 16, light, 7);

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
