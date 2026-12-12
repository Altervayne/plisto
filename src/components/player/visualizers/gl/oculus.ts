/*
 * Oculus: looking straight up into a corbelled concrete dome, drawn with Canvas 2D through the canvas layer. Ring
 * over ring of coffered courses step in to one round opening, and the cover hangs in the opening. All the light comes
 * through that hole. The bands light the courses, lows on the ring next to the opening and highs on the widest, and a
 * beat is a tremor that leaves the opening and runs outward course by course, each one bearing down as it passes
 * while grit falls from the steps. A surge lights every course and a cut leaves only the opening lit. The opening is
 * cut wide enough to hold the centred words.
 *
 * Every input goes through the shared follower, so under Calm the frames follow the loudness alone. The site is cast
 * once per layout and theme; a new layout dissolves in over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { buildSite, swell, tremor, COURSE_LAG } from "./oculus/layout";
import { TAU, clamp, createFollower, dust, ease, mend, mixRgb, recess, rgb, rng, stageKey, stepFollower } from "./shared/concrete";
import { createDissolve } from "./shared/dissolve";
import { mockStage } from "./shared/mockStage";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Site, Wave } from "./oculus/layout";

/** The programs Oculus compiles, for warming the shader cache ahead of the stage. */
export const OCULUS_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the site is cast on it.
const SETTLE = 3;

export function createOculus(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const S = createFollower();
  const D = dust(layer.scratch, 500);
  const rr = rng(13);

  let site: Site | null = null;
  let key = "";
  let builtKey = "";
  let pending = "";
  let age = 0;
  let waves: Wave[] = [];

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
        waves = [];
      }
      const { G, light, T, ax, ay, R, N, far, lv, sc, floor } = site;
      const dt = f.dt;
      const snap = f.still || !S.seeded;

      stepFollower(S, f, 3);
      if (S.fired) waves.push({ age: 0, w: Math.min(1.2, S.fired) });
      for (const q of waves) q.age += dt;
      waves = waves.filter((q) => q.age < N * COURSE_LAG + 1);
      for (let k = 0; k <= N; k++) {
        sc[k] = swell(k, tremor(waves, k));
        // Grit leaves a step as the tremor reaches it, and falls toward the eye: outward, and growing.
        if (k > 0 && k < N) {
          for (const q of waves) {
            if (q.age - k * COURSE_LAG <= 0 || q.age - dt - k * COURSE_LAG > 0) continue;
            for (let i = 0; i < 9; i++) {
              const a = rr() * TAU;
              const x = ax + Math.cos(a) * R[k];
              const y = ay + Math.sin(a) * R[k];
              if (x > 0 && x < W && y > 0 && y < floor) D.add(x, y, Math.cos(a) * (20 + rr() * 60), Math.sin(a) * (20 + rr() * 60), 0.7 + rr() * 1.1, i % 4 ? 0.7 + rr() * 1.3 : 3 + rr() * 5, 0.4);
            }
          }
        }
      }
      D.step(dt, 0);
      D.shun(G.text, 12);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = rgb(st.ground);
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.translate(S.sx, S.sy);
      // Each course is drawn at its own scale, the wide ones first: a course that bears down swells toward the eye.
      for (let k = N - 1; k >= 0; k--) {
        ctx.save();
        if (k < N - 1) {
          ctx.beginPath();
          ctx.arc(ax, ay, R[k + 1] * sc[k + 1], 0, 7);
          ctx.clip();
        }
        ctx.translate(ax, ay);
        ctx.scale(sc[k], sc[k]);
        ctx.translate(-ax, -ay);
        ctx.drawImage(site.dcv, 0, 0, W, H);
        ctx.restore();
      }

      const lum = 0.3 + 0.7 * clamp(S.loud * 1.2, 0, 1);
      ctx.globalCompositeOperation = light ? "soft-light" : "lighter";
      for (let k = 0; k < N; k++) {
        const b0 = Math.min(22, Math.floor((k / N) * 24));
        const target = clamp(((S.lev[b0] + S.lev[b0 + 1]) / 2) * 1.5 + 0.5 * S.surge - (k ? 0.6 * S.cut : 0), 0.03, 1);
        lv[k] = snap ? target : lv[k] + (target - lv[k]) * ease(dt, target > lv[k] ? 0.07 : 0.3);
        const r1 = R[k] * sc[k];
        const r2 = R[k + 1] * sc[k + 1];
        const col = light ? [255, 250, 236] : mixRgb(st.palette[k % 3], [255, 232, 200], 0.25);
        const a = (light ? 0.1 + 0.8 * lv[k] : (0.03 + 0.5 * lv[k]) * (1 - 0.45 * (k / N))) * lum;
        const g = ctx.createRadialGradient(ax, ay, r1, ax, ay, r2);
        g.addColorStop(0, rgb(col, a));
        g.addColorStop(1, rgb(col, a * 0.2));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(ax, ay, r2, 0, 7);
        ctx.arc(ax, ay, r1, 7, 0, true);
        ctx.fill("evenodd");
      }
      ctx.globalCompositeOperation = "source-over";

      // The step between two courses: shade under it, a lit edge on it.
      for (let k = 1; k < N; k++) {
        const rb = R[k] * sc[k];
        ctx.lineWidth = 12;
        ctx.strokeStyle = light ? "rgba(30,34,50,0.2)" : "rgba(0,0,0,0.34)";
        ctx.beginPath();
        ctx.arc(ax, ay, rb - 6, 0, 7);
        ctx.stroke();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = light ? "rgba(30,34,50,0.6)" : "rgba(0,0,0,0.8)";
        ctx.beginPath();
        ctx.arc(ax, ay, rb, 0, 7);
        ctx.stroke();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = light ? "rgba(255,255,255,0.75)" : `rgba(255,255,255,${0.1 + 0.25 * lv[k]})`;
        ctx.beginPath();
        ctx.arc(ax, ay, rb + 1.6, 0, 7);
        ctx.stroke();
      }

      // By day one patch of sun walks the dome, on the side where the dome is in view. By night the opening glows.
      if (light) {
        const ph = Math.atan2(H * 0.45 - ay, W * 0.5 - ax) + (G.center ? f.t * 0.05 : Math.sin(f.t * 0.06) * 0.5);
        const pd = R[Math.min(N, 3)];
        const pr = R[0] * 1.05;
        const px = ax + Math.cos(ph) * pd;
        const py = ay + Math.sin(ph) * pd;
        const g = ctx.createRadialGradient(px, py, pr * 0.55, px, py, pr);
        g.addColorStop(0, `rgba(255,250,232,${0.62 * lum})`);
        g.addColorStop(1, "rgba(255,250,232,0)");
        ctx.fillStyle = g;
        ctx.fillRect(px - pr, py - pr, pr * 2, pr * 2);
      } else {
        const g = ctx.createRadialGradient(ax, ay, R[0] * 0.6, ax, ay, R[Math.min(N, 3)]);
        g.addColorStop(0, rgb(st.palette[1], 0.34 * lum));
        g.addColorStop(1, rgb(st.palette[1], 0));
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = g;
        ctx.fillRect(ax - far, ay - far, far * 2, far * 2);
        ctx.globalCompositeOperation = "source-over";
      }
      for (const q of D.p) q.r *= 1 + dt * 0.5;
      D.draw(ctx, T.dust, light ? 0.6 : 0.4);
      ctx.restore();
      mend(ctx, W, S.sx, S.sy);
      ctx.drawImage(site.ocv, 0, 0, W, H);
      recess(ctx, G.art, st.geo.tileRadius || 16, light, G.center ? 7 : 4);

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
