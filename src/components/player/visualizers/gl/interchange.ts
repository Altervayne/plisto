/*
 * Interchange: the ground under a motorway interchange, drawn with Canvas 2D through the canvas layer. Three decks
 * cross overhead at three heights and angles, each cut into spans on hammerhead piers. Nothing up there is seen, only
 * felt: a beat is a heavy load crossing the near deck, and the middle deck on every other beat, all three on a surge.
 * Each span sags as the load passes and drops dust at its joints. One lamp hangs under each span and the bands play
 * the lamps, lows on the near deck and highs on the far one; a cut drops them to embers. Traffic runs behind the
 * parapets, faster as the song is louder. The decks and piers keep clear of the words and the lyric box.
 *
 * Every input goes through the shared follower, so under Calm the frames follow the loudness alone. The site is cast
 * once per layout and theme; a new layout dissolves in over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { buildSite, deckPoint } from "./interchange/layout";
import { clamp, createFollower, dust, ease, mixRgb, recess, rgb, rng, stageKey, stepFollower } from "./shared/concrete";
import { createDissolve } from "./shared/dissolve";
import { mockStage } from "./shared/mockStage";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Site } from "./interchange/layout";

/** The programs Interchange compiles, for warming the shader cache ahead of the stage. */
export const INTERCHANGE_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the site is cast on it.
const SETTLE = 3;

interface Load {
  di: number;
  s: number;
  v: number;
  w: number;
}

export function createInterchange(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const S = createFollower();
  const D = dust(layer.scratch, 500);
  const rr = rng(21);

  let site: Site | null = null;
  let key = "";
  let builtKey = "";
  let pending = "";
  let age = 0;
  let loads: Load[] = [];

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
        loads = [];
      }
      const { G, light, T, decks, floor, len } = site;
      const dt = f.dt;
      const snap = f.still || !S.seeded;

      stepFollower(S, f, 4);
      if (S.fired) {
        const all = S.surge > 0.6;
        for (let di = 2; di >= 0; di--) {
          if (!(di === 2 || all || (di === 1 && S.n % 2 === 0))) continue;
          const dir = di === 1 ? -1 : 1;
          loads.push({ di, s: -dir * len * 0.43, v: (dir * len) / (0.95 + di * 0.1), w: Math.min(1.2, S.fired) });
        }
      }
      for (const d of decks) for (const sp of d.spans) sp.load = 0;
      for (const q of loads) {
        const d = decks[q.di];
        const s1 = q.s + q.v * dt;
        for (const sp of d.spans) {
          const mid = sp.s0 + d.span / 2;
          const u = (mid - s1) / (d.span * 0.7);
          sp.load = Math.max(sp.load, q.w * Math.exp(-u * u));
          // The joint ahead of the span takes the knock as the load comes onto it.
          if (!sp.cut && (q.s - sp.s0) * (s1 - sp.s0) <= 0) {
            const [x, y] = deckPoint(d, W, sp.s0, d.full);
            for (let i = 0, n = 5 + d.th * 0.25 * q.w; i < n; i++) {
              D.add(x + (rr() - 0.5) * d.th * 0.5, y, (rr() - 0.5) * 22, 10 + rr() * 70, 0.9 + rr() * 1.3, i % 5 ? 0.6 + rr() * 1.2 : 3 + rr() * d.th * 0.08, 0.8);
            }
          }
        }
        q.s = s1;
      }
      loads = loads.filter((q) => Math.abs(q.s) < len * 0.6);
      D.step(dt, 140);
      D.shun(G.text, 12);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = rgb(st.ground);
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(site.bcv, 0, 0, W, H);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, floor);
      ctx.clip();
      ctx.translate(S.sx * 0.6, S.sy);
      for (const d of decks) {
        const sc = d.th / 64;
        ctx.drawImage(d.pcv, 0, 0, W, H);
        d.ph += dt * (30 + 150 * S.loud) * sc * (d.ang > 0 ? -1 : 1);
        ctx.save();
        ctx.translate(W / 2, d.cy);
        ctx.rotate(d.ang);
        // Traffic shows only as roofs sliding behind the parapet.
        for (let i = 0; i < 7; i++) {
          const s = ((((i * 0.31 + (i % 3) * 0.05) * len + d.ph) % len) + len) % len - len / 2;
          const tw = (i % 3 === 0 ? 46 : 20) * sc;
          const tht = (i % 3 === 0 ? 15 : 6) * sc;
          ctx.fillStyle = rgb(mixRgb(light ? [92, 96, 106] : [6, 7, 10], T.sky, d.haze));
          ctx.fillRect(s, -tht, tw, tht + 1);
          if (!light) {
            ctx.fillStyle = `rgba(255,236,190,${0.8 * (1 - d.haze * 0.5)})`;
            ctx.fillRect(d.ang > 0 ? s - 2 * sc : s + tw, -3 * sc, 2 * sc, 2 * sc);
          }
        }
        for (const sp of d.spans) {
          if (sp.cut) continue;
          const sag = 11 * sc * sp.load + 1.4 * sc * Math.min(1, S.hit);
          sp.sag = snap ? sag : sp.sag + (sag - sp.sag) * ease(dt, sag > sp.sag ? 0.025 : 0.16);
          ctx.drawImage(d.scv, (sp.s0 + len / 2) * dpr, 0, d.span * dpr, (d.full + 4) * dpr, sp.s0, sp.sag, d.span, d.full + 4);
        }
        ctx.restore();

        // One lamp under each span, and the pool it throws on the ground.
        ctx.globalCompositeOperation = light ? "soft-light" : "lighter";
        for (const sp of d.spans) {
          if (sp.cut) continue;
          const lev = (S.lev[sp.band] + S.lev[Math.min(23, sp.band + 1)]) / 2;
          const target = clamp(lev * 1.5 + 0.4 * S.surge - 0.6 * S.cut, 0.03, 1);
          sp.v = snap ? target : sp.v + (target - sp.v) * ease(dt, target > sp.v ? 0.07 : 0.3);
          const [lx, ly] = deckPoint(d, W, sp.s0 + d.span / 2, d.full + sp.sag);
          if (lx < -200 || lx > W + 200 || ly > d.gy - 20) continue;
          const col = light ? [255, 250, 236] : mixRgb(d.col, [255, 196, 120], 0.35);
          const a = (light ? 0.2 + 0.7 * sp.v : 0.05 + 0.6 * sp.v) * (1 - d.haze * 0.4);
          // By day the light is the sun falling through the gap between carriageways, so it leans with the sun.
          const wb = (d.gy - ly) * 0.17 + 14 * sc;
          const gx = lx + (light ? (d.gy - ly) * 0.3 : 0);
          const g = ctx.createLinearGradient(0, ly, 0, d.gy);
          g.addColorStop(0, rgb(col, a * 0.5));
          g.addColorStop(1, rgb(col, a * 0.1));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(lx - 5 * sc, ly);
          ctx.lineTo(lx + 5 * sc, ly);
          ctx.lineTo(gx + wb, d.gy);
          ctx.lineTo(gx - wb, d.gy);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = rgb(col, a * 0.8);
          ctx.beginPath();
          ctx.ellipse(gx, d.gy, wb * 1.5, 3 + 7 * sc, 0, 0, 7);
          ctx.fill();
          if (!light) {
            const rg = ctx.createRadialGradient(lx, ly, 0, lx, ly, 90 * sc + 20);
            rg.addColorStop(0, rgb(col, a * 0.7));
            rg.addColorStop(1, rgb(col, 0));
            ctx.fillStyle = rg;
            ctx.fillRect(lx - 120 * sc - 20, ly - 2, 240 * sc + 40, 120 * sc + 20);
            ctx.fillStyle = rgb(mixRgb(col, [255, 255, 255], 0.5), 0.35 + 0.65 * sp.v);
            ctx.fillRect(lx - 6 * sc, ly - 1, 12 * sc, 2.4 * sc + 0.6);
          }
        }
        ctx.globalCompositeOperation = "source-over";
      }
      D.draw(ctx, T.dust, light ? 0.6 : 0.4);
      ctx.drawImage(site.ocv, 0, 0, W, H);
      ctx.restore();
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
