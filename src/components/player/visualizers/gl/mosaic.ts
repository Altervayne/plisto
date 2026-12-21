/*
 * Mosaic (Classic): beside Halftone and Dot Cover, drawn with Canvas 2D through the canvas layer. The scene lays the
 * cover in the tile's place as a mosaic: hand-cut tesserae that follow the contours of the art, smaller at its edges,
 * set in grout, with lettering set as an inscription. Every tessera has the cover's colour on one face and the same
 * tone in the nearest of the cover's three colours on the other; each beat sends a narrow ring out from the centre
 * that turns them over, photo to poster or back. With loudness, rows are laid round the tile along its outline.
 *
 * The back keeps the front's tone, so a turn adds no light; the rows' strength follows the eased level and the bands
 * catch single tesserae. The tesserae are laid once per cover and size, the rows once per tile rect, the rest under
 * the words once per layout and theme.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { drawRows, drawTile } from "./mosaic/draw";
import { ROWS, acrossFor, layRows, layTile } from "./mosaic/lay";
import { createTurn, stepTurn } from "./mosaic/turn";
import { coverSource, createEcho, echoGrab, echoPaint, echoStep, grid, home, letters, shadow } from "./shared/coverPlay";
import { begin, clamp, ease, lineKey } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { readCover, rng } from "./shared/paint";
import { restRect, restVeil, stageBox } from "./shared/rings";

// -- Type Imports --
import type { RowTessera, Tessera } from "./mosaic/lay";
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";

/** The programs Mosaic compiles, for warming the shader cache ahead of the stage. */
export const MOSAIC_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

export function createMosaic(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;

  const turn = createTurn();
  const echo = createEcho(layer.scratch);
  const bands = new Float32Array(24);
  let laid = 0.3;

  // The cover key while the track has no art, so its stand-in colours are laid once.
  const none = {};
  let coverKey: object | null = null;
  let coverTag = "";
  let tiles = new Map<number, Tessera[]>();
  let rows: RowTessera[][] = [];
  let rowsKey = "";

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

      stepTurn(turn, sig.beat, dt);
      laid += (sig.loudness - laid) * ease(dt, 0.9);
      for (let i = 0; i < 24; i++) bands[i] += (sig.bands[i] - bands[i]) * ease(dt, 0.08);

      const hm = home(st.geo);
      const N = acrossFor(hm.w);
      const src = coverSource(f.cover, none, st.palette, (n) => readCover(layer.scratch, f.cover, n, st.palette));
      if (src.key !== coverKey || src.tag !== coverTag) {
        coverKey = src.key;
        coverTag = src.tag;
        tiles = new Map();
        rowsKey = "";
      }
      let list = tiles.get(N);
      if (!list) {
        list = layTile({ g64: grid(src, 64, 64), g128: grid(src, 128, 128), g256: grid(src, 256, 256), text: letters(src) }, st.palette, N, rng(4127));
        tiles.set(N, list);
      }
      const rk = [hm.x, hm.y, hm.w, hm.h].map(Math.round).join(",");
      if (rk !== rowsKey) {
        rows = layRows(hm, N, grid(src, 64, 64), rng(911));
        rowsKey = rk;
      }
      const key = lineKey(st);
      if (!veil || key !== veilKey) {
        veil = restVeil(st, layer.scratch);
        veilKey = key;
      }

      begin(ctx, st);
      // The laid tile at the size of the stage: big tesserae in the colours of the art.
      echoStep(echo, sig, f.playing, dt);
      echoPaint(ctx, st, echo, 0.3 + 0.4 * sig.level);
      const look = { hm, N, turn, bands, palette: st.palette, ground: st.ground, dark, bright: 0.3 + 0.7 * sig.level };
      const want = clamp((laid - 0.35) / 0.5, 0, 1) * ROWS;
      const box = stageBox(st);
      // In the corner the closing rest takes the tile and its words as one block, which would take the rows with it:
      // there the rows go on after it and only the words are rested again.
      const corner = st.geo.place === "corner";
      if (!corner) drawRows(ctx, look, rows, want, box);
      ctx.drawImage(veil, 0, 0, st.w, st.h);
      if (corner) {
        drawRows(ctx, look, rows, want, box);
        for (const r of st.geo.hush) restRect(ctx, r, st.ground, 0.9);
      }

      // The tile goes over the rest, so the corner words' rest never dims it.
      shadow(ctx, hm, !dark);
      drawTile(ctx, look, list);
      echoGrab(echo, layer.canvas, st.dpr, hm);

      layer.present();
    },
    dispose() {
      veil = null;
      tiles = new Map();
      layer.dispose();
    },
  };
}
