/*
 * Fault Line: a wall of precast panels seen square on and close, drawn with Canvas 2D through the canvas layer.
 * Nothing is behind it by day but shadow; by night a light in the cover's colours stands behind it and leaks through
 * every joint. Faults run down the wall from joint to joint. Each beat pulls the wall apart along them: every fault
 * opens at once, grinds most of the way shut and keeps the rest, so a loud passage leaves the wall out of true and a
 * quiet one lets it creep home. The bands set how far each panel stands proud, a strong beat runs a crack across one,
 * a surge drops the upper courses and holds the faults wide, and a cut snaps the wall flush and dims the light.
 * Panels under the words, the cover and the controls are pinned.
 *
 * Every input goes through the shared follower, so under Calm the frames follow the loudness alone. The wall is cast
 * once per layout and theme; a new layout dissolves in over the last frame of the old one. A new track closes the
 * faults and clears the cracks.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { MAX_CRACKS, crack, drawCracks } from "./faultLine/cracks";
import { awayFromRed, backlight, hot } from "./faultLine/light";
import { PAD } from "./faultLine/panels";
import { buildWall } from "./faultLine/wall";
import { clamp, createFollower, dRect, dust, ease, recess, rgb, rng, stageKey, stepFollower } from "./shared/concrete";
import { createDissolve } from "./shared/dissolve";
import { mockStage } from "./shared/mockStage";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Panel } from "./faultLine/panels";
import type { Wall } from "./faultLine/wall";

/** The programs Fault Line compiles, for warming the shader cache ahead of the stage. */
export const FAULT_LINE_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the wall is cast on it.
const SETTLE = 3;

interface Fault {
  // The beat's opening, and its envelope.
  fast: number;
  e: number;
  // The part of the gap the fault keeps.
  res: number;
  gap: number;
}

export function createFaultLine(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const S = createFollower();
  const D = dust(layer.scratch, 500);
  const rr = rng(61);

  let wall: Wall | null = null;
  let faults: Fault[] = [];
  let key = "";
  let builtKey = "";
  let pending = "";
  let age = 0;
  let track = -1;
  let sink = 0;
  let cracks = 0;

  const clear = () => {
    for (const c of faults) c.fast = c.e = c.res = c.gap = 0;
    if (wall) for (const p of wall.panels) p.cracks = [];
    cracks = 0;
  };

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

      // The wall is cast again when the stage, the theme or a working part moved and has held still for a few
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
      if (!wall || builtKey !== key) {
        if (wall !== null && !f.still) fade.capture();
        builtKey = key;
        wall = buildWall(st, layer.scratch);
        faults = Array.from({ length: wall.faults }, () => ({ fast: 0, e: 0, res: 0, gap: 0 }));
        cracks = 0;
      }
      if (f.trackSeq !== track) {
        track = f.trackSeq;
        clear();
      }
      const { G, light, T, panels, edges, floor } = wall;
      const dt = f.dt;
      // The gaps widen on the beat, so the light behind them is never red.
      const pal = st.palette.map(awayFromRed);

      const snap = f.still || !S.seeded;
      stepFollower(S, f, 4);
      if (S.fired) {
        const power = Math.min(1.2, S.fired);
        for (const c of faults) {
          const amp = (0.45 + rr() * 0.55) * 17 * power;
          c.fast = amp;
          c.e = 1;
          c.res = Math.min(7, c.res + amp * 0.2);
        }
        for (let i = 0; i < 46 * power && edges.length; i++) {
          const e = edges[Math.floor(rr() * edges.length)];
          D.add(e[0] + (rr() - 0.5) * 10, e[1] + rr() * e[2], (rr() - 0.5) * 30, rr() * 40, 0.6 + rr() * 0.9, 0.7 + rr() * 1.7, 0.8);
        }
        const free = panels.filter((p) => !p.pinned && !p.gone);
        if (power > 0.95 && cracks < MAX_CRACKS && free.length) {
          crack(free[Math.floor(rr() * free.length)], rr);
          cracks++;
        }
      }
      // A cut lets the faults close at once, a surge holds them open, and between the two they creep home.
      const hold = S.cut > 0.3 ? 0.15 : S.surge > 0.3 ? 30 : 3.2;
      for (const c of faults) {
        c.e *= Math.exp(-dt / 0.17);
        c.res *= Math.exp(-dt / hold);
        c.gap = c.fast * c.e + c.res;
      }
      sink += ((S.surge > 0.05 ? 12 * Math.min(1, S.surge) : 0) - sink) * ease(dt, S.surge > 0.05 ? 0.03 : 0.5);
      D.step(dt, 420);
      for (const q of D.p) if (q.y > floor || G.text.some((t) => dRect(q.x, q.y, t) < 12)) q.age = q.life;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = rgb(st.ground);
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.translate(S.sx, S.sy);
      // What is behind the wall.
      const k = backlight(S.loud, S.cut);
      let voidFill: string | CanvasGradient;
      if (light) voidFill = "rgb(28, 30, 38)";
      else {
        const g = ctx.createLinearGradient(0, 0, W, H);
        g.addColorStop(0, rgb(hot(pal[0], k)));
        g.addColorStop(0.5, rgb(hot(pal[2], k)));
        g.addColorStop(1, rgb(hot(pal[1], k)));
        voidFill = g;
      }
      ctx.fillStyle = voidFill;
      ctx.fillRect(-8, -8, W + 16, H + 16);
      // Mesh in the holes.
      ctx.strokeStyle = light ? "rgba(96,70,52,0.9)" : "rgba(0,0,0,0.85)";
      ctx.lineWidth = 1.6;
      for (const p of panels) {
        if (!p.gone) continue;
        ctx.beginPath();
        for (let x = p.q[0] - 30; x < p.q[0] + p.q[2] + 30; x += 13) {
          ctx.moveTo(x, p.q[1] - 4);
          ctx.lineTo(x + Math.sin(x) * 3, p.q[1] + p.q[3] + 4);
        }
        for (let y = p.q[1] + 8; y < p.q[1] + p.q[3]; y += 13) {
          ctx.moveTo(p.q[0] - 34, y);
          ctx.lineTo(p.q[0] + p.q[2] + 34, y + Math.sin(y) * 2);
        }
        ctx.stroke();
      }

      // At night the gaps are kept small on the glow canvas: the backlight with every panel blacked out over it.
      const [gcv, gc] = wall.glow;
      if (!light) {
        gc.setTransform(1 / 5, 0, 0, 1 / 5, 0, 0);
        gc.fillStyle = voidFill;
        gc.fillRect(0, 0, W, H);
        gc.fillStyle = "#000";
      }
      const place = (p: Panel): [number, number] => {
        let dx = 0;
        for (const [fk, sg] of p.terms) dx += sg * faults[fk].gap;
        return [p.q[0] + dx, p.q[1] + (p.drop ? sink : 0)];
      };
      const cast = wall.cast;
      const blit = (p: Panel, x: number, y: number, grow: number) =>
        ctx.drawImage(cast, (p.q[0] + PAD) * dpr, p.q[1] * dpr, p.q[2] * dpr, p.q[3] * dpr, x - grow, y - grow, p.q[2] + grow * 2, p.q[3] + grow * 2);
      for (const p of panels) {
        if (p.gone) continue;
        const [x, y] = place(p);
        const target = p.pinned ? 0 : 17 * clamp(S.lev[p.band] * 1.3, 0, 1) + (p.band < 6 ? 5 * S.hit : 0);
        p.z = snap ? target : p.z + (target - p.z) * ease(dt, 0.05);
        blit(p, x, y, 0);
        if (!light) gc.fillRect(x - 1, y - 1, p.q[2] + 2, p.q[3] + 2);
      }
      // Panels standing proud throw a shadow on their neighbours.
      ctx.fillStyle = light ? "rgba(34,40,62,0.5)" : "rgba(0,0,0,0.65)";
      for (const p of panels) {
        if (p.gone || p.z < 1.2) continue;
        const [x, y] = place(p);
        ctx.fillRect(x + p.z * 0.7, y + p.z, p.q[2], p.q[3]);
        blit(p, x, y, p.z * 0.1);
      }
      ctx.drawImage(cast, 0, floor * dpr, (W + PAD * 2) * dpr, (H - floor) * dpr, -PAD, floor, W + PAD * 2, H - floor + 8);
      for (const q of wall.plaques) ctx.drawImage(cast, (q[0] + PAD) * dpr, q[1] * dpr, q[2] * dpr, q[3] * dpr, q[0], q[1], q[2], q[3]);
      if (!light) {
        gc.fillRect(-PAD, floor, W + PAD * 2, H - floor + 8);
        for (const q of wall.plaques) gc.fillRect(q[0] - 8, q[1] - 8, q[2] + 16, q[3] + 16);
        for (const q of G.ctrl) gc.fillRect(q[0] - 8, q[1] - 8, q[2] + 16, q[3] + 16);
      }

      const seam = hot(pal[0], k);
      for (const p of panels) {
        if (!p.cracks.length) continue;
        const [x, y] = place(p);
        cracks -= drawCracks(ctx, p, x, y, dt, light, seam);
      }
      D.draw(ctx, T.dust, light ? 0.8 : 0.5);
      // The leak blooms: the gaps, drawn small and stretched back over the wall.
      if (!light) {
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 0.6;
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(gcv, 0, 0, W, H);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
      }
      ctx.restore();
      recess(ctx, G.art, st.geo.tileRadius || 16, light, G.center ? 7 : 4);

      fade.draw(dt);
      layer.present();
    },
    dispose() {
      wall = null;
      faults = [];
      fade.dispose();
      layer.dispose();
    },
  };
}
