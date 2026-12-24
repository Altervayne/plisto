/*
 * Slit-scan (Fluid): the cover in the tile's place, cut into rows a backing pixel high, each showing the cover as it
 * was a moment ago, drawn on the GPU over the film. The art sways on a slow current and takes one push
 * per beat, alternating sides; every row reads that motion through its own delay, set by its band (bass at the foot),
 * so a push travels down the picture as a wave. Each row drags fading, blurred copies of where it has been, like ink
 * drawn through water, and a faint refraction ripples the rows with the level.
 *
 * The wake fades out over the room the tile has on each side, short of the words, the queue and the stage edge.
 * Still, every row shows the same moment and the tile is the cover.
 *
 * The stage is the exposure itself: a slit stands on the cover and film runs past it, out from the tile and across
 * the stage in two planes, so distance from the tile is time. Loudness runs the film faster and fills its lanes, the
 * bands bend it, and a beat steps the slit, which leaves a cut that rides out to the stage edge. Its light is on the
 * eased level; the beat only moves it.
 */

// -- Local Imports --
import { createFilm, lineWorth, stepFilm } from "./slitScan/film";
import { FILM_PROGRAM } from "./slitScan/filmShader";
import { createFilmStage, toneOf } from "./slitScan/filmStage";
import { MAX_ROWS, WAKE, createFlow, rowDelays, stepFlow, wakeRoom } from "./slitScan/flow";
import { createStrips, layRows } from "./slitScan/rows";
import { ROW_PROGRAMS, createRowsGl } from "./slitScan/rowsGl";
import { throwFilm } from "./slitScan/throw";
import { home } from "./shared/coverPlay";
import { clamp } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { readCover } from "./shared/paint";

// -- Type Imports --
import type { Film } from "./slitScan/film";
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";

/** The programs Slit-scan compiles, for warming the shader cache ahead of the stage. */
export const SLIT_SCAN_PROGRAMS: readonly ProgramSource[] = [FILM_PROGRAM, ...ROW_PROGRAMS];

// The cover is read at the most rows the tile can cut it into.
const COVER_SIZE = MAX_ROWS;

// Room round the rows for the wake's blur, and round the tile for its drop shadow, in css px.
const BLUR_PAD = 16;
const SHADE_PAD = 72;

export function createSlitScan(kit: Kit): Candidate {
  const scratch = (w: number, h: number) => new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  const stage = createFilmStage(kit);
  const tile = createRowsGl(kit);
  // Each row lays one strip of art and up to five of wake.
  const art = createStrips(MAX_ROWS);
  const wake = createStrips(MAX_ROWS * WAKE.length);
  let film: Film | null = null;
  let filmAxis = -1;
  let bytes: Uint8ClampedArray | null = null;
  const flow = createFlow();
  const delay = new Float32Array(MAX_ROWS);
  const tmp = new Float32Array(MAX_ROWS);

  // The cover key while the track has no art, so its stand-in colours are read once.
  const none = {};
  let cover: OffscreenCanvas | null = null;
  let coverKey: object | null = null;
  let coverTag = "";

  return {
    mode: "image",
    bloom: 0,
    exposure: 1,
    inkGain: 1,
    trail: null,
    vignette: 0,
    draw(f: Frame) {
      const st = mockStage(kit, f);
      if (st.w < 2 || st.h < 2) return;
      const sig = f.sig;
      const dark = st.light === 0;
      const dpr = st.dpr;
      const W = st.w;
      const H = st.h;

      const tag = f.cover ? "" : st.palette.map((c) => c.join(",")).join("|");
      const ck = f.cover ?? none;
      if (!cover || ck !== coverKey || tag !== coverTag) {
        cover = scratch(COVER_SIZE, COVER_SIZE);
        const data = readCover(scratch, f.cover, COVER_SIZE, st.palette);
        const c = cover.getContext("2d");
        if (!c) throw new Error("2d context unavailable");
        c.putImageData(new ImageData(new Uint8ClampedArray(data), COVER_SIZE, COVER_SIZE), 0, 0);
        tile.load(data, COVER_SIZE);
        coverKey = ck;
        coverTag = tag;
        bytes = data;
        film = null;
        stage.load(cover, toneOf(data));
      }

      const hm = home(st.geo);
      const [roomL, roomR] = wakeRoom(st.geo, hm, W);
      stepFlow(flow, sig, f.playing, f.dt, hm.w, [roomL, roomR]);
      const way = throwFilm(st.geo, hm, W, H);
      if (!film || filmAxis !== way.axis) {
        film = createFilm(lineWorth(bytes ?? [], COVER_SIZE, way.axis));
        filmAxis = way.axis;
      }
      stepFilm(film, sig, f.playing, f.dt);

      stage.draw(film, st, hm, way);
      // The buffers hold only the rows and their blur; the shadow reaches further round the tile.
      const rx = hm.x - roomL - BLUR_PAD;
      const rw = hm.w + roomL + roomR + BLUR_PAD * 2;
      const px = Math.floor(rx * dpr);
      const py = Math.floor((hm.y - BLUR_PAD) * dpr);
      const rows = clamp(Math.round(hm.h * dpr), 120, MAX_ROWS);
      rowDelays(flow.bands, rows, delay, tmp);
      layRows(art, wake, flow, hm, { rows, delay, ripple: flow.ripple, phase: flow.phase });
      tile.draw(art, wake, {
        hm,
        room: [roomL, roomR],
        x: px,
        y: py,
        w: Math.ceil((rx + rw) * dpr) - px,
        h: Math.ceil((hm.y + hm.h + BLUR_PAD) * dpr) - py,
        rows,
        dark,
        left: Math.min(rx, hm.x - SHADE_PAD),
        right: Math.max(rx + rw, hm.x + hm.w + SHADE_PAD),
        top: hm.y - SHADE_PAD,
        bottom: hm.y + hm.h + 90,
      });
    },
    dispose() {
      stage.dispose();
      tile.dispose();
    },
  };
}
