/*
 * Roll: the open spool box of a player piano, front on, drawn with Canvas 2D through the canvas layer. The music roll
 * sits low and its paper climbs over the brass tracker bar, behind the cover, to the take-up spool at the top; the
 * keyboard lies right under the bar. Each row is punched from the bands as it reaches the bar, lights its tracker
 * hole and presses its key, then rides on up. The beat is the wide sustain slot at the edge; the expression line and
 * the playing title, artist and album are printed on the roll in the cover inks.
 *
 * Large-area light is the lamp in the box alone, on eased loudness, shining through the paper and its holes. Keys
 * whose spot lies under the words, the tile or the controls never play. The case, the spools and the roll's box are
 * laid once per layout on cached canvases under and over the moving parts.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { drawBox, drawCase, drawSpools, rollTones } from "./pianoRoll/case";
import { layRoll, rollStage } from "./pianoRoll/layout";
import { createRollMotion, stepRoll } from "./pianoRoll/motion";
import { drawKeys, drawPaper, drawTracker, shownRows } from "./pianoRoll/paper";
import { analogBands, analogFinish, unmasked } from "./shared/analog";
import { begin, lineKey } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { ringInks } from "./shared/rings";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { RollLayout } from "./pianoRoll/layout";
import type { LineCtx } from "./shared/lines";
import type { MockStage } from "./shared/mockStage";
import type { VisWords } from "../../../../visRuntime/protocol";

/** The programs Roll compiles, for warming the shader cache ahead of the stage. */
export const PIANO_ROLL_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

interface RollPlates {
  under: OffscreenCanvas;
  spools: OffscreenCanvas;
  over: OffscreenCanvas | null;
}

/** The lines printed down the margin: the title, artist and album that are known. */
const marginLines = (w: VisWords | null): string[] => (w ? [w.title, w.artist, w.album].filter((s): s is string => !!s && s.trim() !== "") : []);

export function createPianoRoll(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const motion = createRollMotion();

  let L: RollLayout | null = null;
  let plates: RollPlates | null = null;
  let down = new Float32Array(0);
  let key = "";
  let overKey = "";
  let overCover: ImageBitmap | null = null;
  let words: string[] = [];
  let wordsOf: VisWords | null = null;

  /** A stage-sized canvas in CSS pixels, reusing `held` when the size matches. */
  const sheet = (st: MockStage, held: OffscreenCanvas | null | undefined, draw: (c: LineCtx) => void) => {
    const w = Math.max(2, Math.round(st.w * st.dpr));
    const h = Math.max(2, Math.round(st.h * st.dpr));
    const cv = held && held.width === w && held.height === h ? held : layer.scratch(w, h);
    const c = cv.getContext("2d");
    if (!c) throw new Error("2d context unavailable");
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
    c.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    draw(c);
    return cv;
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
      if (st.w < 2 || st.h < 2) return;
      const tones = rollTones(st.light);
      const ink = ringInks(st.palette, st.light);

      const want = lineKey(st);
      if (!L || !plates || want !== key) {
        key = want;
        L = layRoll(st);
        const lay = L;
        plates = {
          under: sheet(st, plates?.under, (c) => drawCase(c, st, lay, tones)),
          spools: sheet(st, plates?.spools, (c) => drawSpools(c, st, lay, tones)),
          over: plates?.over ?? null,
        };
        overKey = "";
        down = new Float32Array(L.keys.length);
      }
      // The box label carries the cover and its inks; the closing rest shares its canvas.
      const wantOver = `${key}|${ink.map((c) => c.map(Math.round).join(",")).join(";")}`;
      if (!plates.over || overKey !== wantOver || overCover !== f.cover) {
        overKey = wantOver;
        overCover = f.cover;
        const lay = L;
        plates.over = sheet(st, plates.over, (c) => {
          drawBox(c, st, lay, ink, f.cover);
          analogFinish(c, unmasked(rollStage(st)), 0.74);
        });
      }
      if (f.words !== wordsOf) {
        wordsOf = f.words;
        words = marginLines(f.words);
      }

      const rows = shownRows(L);
      stepRoll(motion, f, analogBands(f.sig), 48 * L.s, L.row, rows);

      begin(ctx, st);
      ctx.drawImage(plates.under, 0, 0, st.w, st.h);
      drawPaper(ctx, st, L, motion, tones, ink, words);
      ctx.drawImage(plates.spools, 0, 0, st.w, st.h);
      drawTracker(ctx, st, L, motion);
      drawKeys(ctx, st, L, motion, tones, down);
      ctx.drawImage(plates.over, 0, 0, st.w, st.h);

      layer.present();
    },
    dispose() {
      L = null;
      plates = null;
      layer.dispose();
    },
  };
}
