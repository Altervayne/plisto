/*
 * Cover Relief (Classic): Terrain's kin, drawn with Canvas 2D through the canvas layer. The cover in the tile's place
 * is cast as a relief of its own subject and drawn as Terrain draws land, one ridge per pixel row, each front row
 * hiding what is behind it. The height is how far a part of the picture stands from the cover's own ground, not its
 * brightness, so a dark subject on a light ground rises like a light one.
 *
 * Bass lifts the relief and the top rows grow past the tile's upper edge, never into the words above it; each beat
 * rolls one swell up through the rows, moving the land only. Every few rows carries a contour line, lit by the eased
 * level. Quiet, every row sits in its own pixel row and the tile is the cover. Behind, faint ridgelines from the bands.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { castCover } from "./coverRelief/cast";
import { drawRelief, stepStand } from "./coverRelief/relief";
import { createEcho, echoGrab, echoPaint, echoStep, home, shadow } from "./shared/coverPlay";
import { band, begin, clamp, ease, lineKey, ramp, rgba } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { readCover } from "./shared/paint";
import { quietRects, restRect, restVeil, ringInks, stageBox } from "./shared/rings";

// -- Type Imports --
import type { Cast } from "./coverRelief/cast";
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";

/** The programs Cover Relief compiles, for warming the shader cache ahead of the stage. */
export const COVER_RELIEF_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

interface Swell {
  age: number;
  a: number;
}

// The faint ridgelines behind the tile.
const LINES = 14;
const LINE_STEPS = 60;
// A swell's life, in seconds; it climbs the tile in about half of it.
const SWELL_LIFE = 1.2;

export function createCoverRelief(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;

  const s = { bass: 0.2, mid: 0.3, loud: 0.3, stand: 0, bands: new Float32Array(24) };
  let swells: Swell[] = [];
  const echo = createEcho(layer.scratch);

  // The cover key while the track has no art, so its stand-in colours are cast once.
  const none = {};
  let cast: Cast | null = null;
  let castKey: object | null = null;
  let castTag = "";

  let buf: OffscreenCanvas | null = null;
  let img: ImageData | null = null;
  let amp = new Float32Array(1);
  let ybuf = new Int32Array(1);

  let veil: OffscreenCanvas | null = null;
  let veilKey = "";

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
      if (st.w < 2 || st.h < 2) return;
      const sig = f.sig;
      const dt = f.dt;
      const dark = st.light === 0;
      const dpr = st.dpr;

      s.bass += (sig.bass - s.bass) * ease(dt, sig.bass > s.bass ? 0.06 : 0.35);
      s.mid += (sig.mid - s.mid) * ease(dt, 0.2);
      s.loud += (sig.loudness - s.loud) * ease(dt, 0.8);
      s.stand = stepStand(s.stand, f.playing, f.still, dt);
      for (let i = 0; i < 24; i++) s.bands[i] += (sig.bands[i] - s.bands[i]) * ease(dt, 0.1);
      if (sig.beat > 0) {
        swells.push({ age: 0, a: Math.min(1.3, 0.4 + 0.6 * sig.beat) });
        if (swells.length > 4) swells.shift();
      }
      for (const w of swells) w.age += dt;
      swells = swells.filter((w) => w.age < SWELL_LIFE);

      begin(ctx, st);
      // The raised tile at the size of the stage, under the ridgelines.
      echoStep(echo, sig, f.playing, dt);
      echoPaint(ctx, st, echo, 0.4 + 0.4 * sig.level);
      const box = stageBox(st);
      const hm = home(st.geo);
      const bright = 0.3 + 0.7 * sig.level;
      const ground = st.ground;
      const ink = ringInks(st.palette, st.light);

      // Behind: faint ridgelines from the mirrored bands, receding toward the top of the stage.
      ctx.lineWidth = 1.1;
      for (let j = 0; j < LINES; j++) {
        const t = j / (LINES - 1);
        const y = box.floor * (0.25 + 0.7 * Math.pow(t, 1.4));
        const a = 18 + 60 * t;
        ctx.beginPath();
        for (let i = 0; i <= LINE_STEPS; i++) {
          const x = box.x0 + (i / LINE_STEPS) * box.w;
          const b = band(s.bands, Math.abs(i / LINE_STEPS - 0.5) * 2 * 23);
          const nz = Math.sin(i * 0.9 + j * 2.1) * 0.15;
          const yy = y - a * (b + nz) * (0.4 + 0.6 * t);
          if (i) ctx.lineTo(x, yy);
          else ctx.moveTo(x, yy);
        }
        ctx.lineTo(box.x1, box.floor + 20);
        ctx.lineTo(box.x0, box.floor + 20);
        ctx.closePath();
        ctx.fillStyle = rgba(ground, 0.14);
        ctx.fill();
        ctx.strokeStyle = rgba(ramp(ink, t), (0.12 + 0.22 * t) * bright);
        ctx.stroke();
      }
      const key = lineKey(st);
      if (!veil || key !== veilKey) {
        veil = restVeil(st, layer.scratch);
        veilKey = key;
      }
      ctx.drawImage(veil, 0, 0, st.w, st.h);

      // The relief may rise past the tile's top edge, but stops short of any words above it.
      const lift = clamp((s.bass - 0.15) * 1.4 + 0.3 * (s.loud - 0.4), 0, 1.25);
      let room = hm.w * 0.34;
      for (const q of st.geo.hush) {
        if (q[1] + q[3] <= hm.y + 2 && q[0] < hm.x + hm.w && q[0] + q[2] > hm.x) room = Math.min(room, hm.y - (q[1] + q[3]) - 6);
      }
      room = Math.max(0, room);
      const n = Math.max(8, Math.round(hm.w * dpr));
      const up = Math.round(room * dpr);

      const tag = f.cover ? "" : st.palette.map((c) => c.join(",")).join("|");
      const ck = f.cover ?? none;
      if (!cast || cast.n !== n || castKey !== ck || castTag !== tag) {
        cast = castCover(layer.scratch, readCover(layer.scratch, f.cover, n, st.palette), n);
        castKey = ck;
        castTag = tag;
      }
      const BH = n + up;
      if (!buf || !img || buf.width !== n || buf.height !== BH) {
        buf = layer.scratch(n, BH);
        img = new ImageData(n, BH);
        amp = new Float32Array(n);
        ybuf = new Int32Array(n);
      }

      // Each row's lift with the swells in it; a swell rolls up from the bottom row to the top.
      const hMax = Math.min(hm.w * (0.005 + 0.19 * lift), room + hm.h * 0.08) * dpr * s.stand;
      for (let j = 0; j < n; j++) {
        const t = 1 - j / (n - 1);
        let sw = 0;
        for (const w of swells) sw += w.a * Math.exp(-((t - w.age * 2) ** 2) / 0.012) * (1 - w.age / SWELL_LIFE);
        amp[j] = hMax * (1 + 0.9 * sw) + hm.w * dpr * 0.03 * sw;
      }
      const la = clamp(lift * 1.8, 0, 1) * bright;
      drawRelief(
        cast,
        amp,
        {
          up,
          kLit: (0.9 + 0.9 * s.mid) * Math.min(3, hMax / (6 * dpr)) * 0.5,
          foot: 26 * dpr,
          step: la > 0.03 ? Math.max(3, Math.round(n / 46)) : 0,
          line: dark ? [255, 255, 255] : [16, 18, 28],
          lineA: (dark ? 0.5 : 0.42) * la,
          rad: hm.rad * dpr,
        },
        img.data,
        ybuf,
      );
      const bc = buf.getContext("2d");
      if (!bc) throw new Error("2d context unavailable");
      bc.putImageData(img, 0, 0);

      shadow(ctx, hm, !dark);
      ctx.save();
      const y0 = hm.y - room;
      ctx.beginPath();
      ctx.roundRect(hm.x, y0, hm.w, hm.y + hm.h - y0, hm.rad);
      ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(buf, hm.x, y0, n / dpr, BH / dpr);
      ctx.restore();
      echoGrab(echo, layer.canvas, dpr, hm);
      // Whatever rose above the tile stays clear of the words over it.
      for (const r of quietRects(st.geo)) if (r[1] + r[3] <= hm.y + 4) restRect(ctx, r, ground, 0.9);

      layer.present();
    },
    dispose() {
      layer.dispose();
    },
  };
}
