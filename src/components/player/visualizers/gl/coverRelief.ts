/*
 * Cover Relief (Classic): Terrain's kin, drawn with Canvas 2D through the canvas layer. The cover in the tile's place
 * is cast as a relief of its own subject and drawn as Terrain draws land, one ridge per pixel row, each front row
 * hiding what is behind it. The height is how far a part of the picture stands from the cover's own ground, not its
 * brightness, so a dark subject on a light ground rises like a light one.
 *
 * Bass lifts the relief and the top rows grow past the tile's upper edge, never into the words above it; each beat
 * rolls one swell up through the rows, moving the land only. Every few rows carries a contour line, lit by the eased
 * level. Quiet, every row sits in its own pixel row and the tile is the cover.
 *
 * Round it the stage is a canyon of cut card in the cover's colours, every cut drawn from the cover's own masses. The
 * bands raise and sink the sheets, loudness slides them apart, and the swell that climbs the tile travels on outward
 * sheet by sheet; only the eased level touches the light.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { castCover } from "./coverRelief/cast";
import { drawRelief, stepStand } from "./coverRelief/relief";
import { CANYON_PROGRAM, createCanyon } from "./coverRelief/stage";
import { home } from "./shared/coverPlay";
import { clamp, ease } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { readCover } from "./shared/paint";

// -- Type Imports --
import type { Cast } from "./coverRelief/cast";
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";

/** The programs Cover Relief compiles, for warming the shader cache ahead of the stage. */
export const COVER_RELIEF_PROGRAMS: readonly ProgramSource[] = [CANYON_PROGRAM, CANVAS_LAYER_PROGRAM];

interface Swell {
  age: number;
  a: number;
}

// A swell's life, in seconds; it climbs the tile in about half of it.
const SWELL_LIFE = 1.2;

export function createCoverRelief(kit: Kit): Candidate {
  const { gl } = kit;
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const canyon = createCanyon(kit, layer.scratch);

  const s = { bass: 0.2, mid: 0.3, loud: 0.3, stand: 0 };
  let swells: Swell[] = [];

  // The cover key while the track has no art, so its stand-in colours are cast once.
  const none = {};
  let cast: Cast | null = null;
  let castKey: object | null = null;
  let castTag = "";

  let buf: OffscreenCanvas | null = null;
  let img: ImageData | null = null;
  let amp = new Float32Array(1);
  let ybuf = new Int32Array(1);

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
      if (sig.beat > 0) {
        swells.push({ age: 0, a: Math.min(1.3, 0.4 + 0.6 * sig.beat) });
        if (swells.length > 4) swells.shift();
      }
      for (const w of swells) w.age += dt;
      swells = swells.filter((w) => w.age < SWELL_LIFE);

      const hm = home(st.geo);
      canyon.draw(f, st, hm);
      ctx.clearRect(0, 0, st.w, st.h);
      const bright = 0.3 + 0.7 * sig.level;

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

      ctx.save();
      const y0 = hm.y - room;
      ctx.beginPath();
      ctx.roundRect(hm.x, y0, hm.w, hm.y + hm.h - y0, hm.rad);
      ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(buf, hm.x, y0, n / dpr, BH / dpr);
      ctx.restore();

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      layer.present();
      gl.disable(gl.BLEND);
    },
    dispose() {
      canyon.dispose();
      layer.dispose();
    },
  };
}
