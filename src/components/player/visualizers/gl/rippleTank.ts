/*
 * Ripple Tank: a ripple tank as seen on its screen, in one fragment shader. Two sources run side by side, the low end
 * of the song driving one and the mids and highs the other; the crests are thin lines of light and the still water
 * where two waves cancel is left dark. Each beat drops one ring at a source, alternating, and the ring crosses the
 * pattern moving and tinting the crests it meets without adding light. With the cover centred the sources sit on its
 * left and right edges; in the corner place they stand free about the anchor.
 *
 * Brightness follows the level alone. The words are held clear by the kit's hush, the controls by a list of rects.
 * The sources are laid out once per layout and theme, and ease to a new layout after it has held still for a few frames.
 */

// -- Local Imports --
import { CLEAR_SLOTS, RIPPLE_FS } from "./rippleTank/shader";
import { MAX_RINGS, layoutSources, packRings, stepAmps, stepPhase, stepRings } from "./rippleTank/field";
import { FS_VS, HUSH_SLOTS } from "./shaders";
import { TAU, clamp, ease, grow, inks, lineKey, room } from "./shared/lines";
import { mockStage } from "./shared/mockStage";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Pt, Ring, Sources } from "./rippleTank/field";
import type { Room } from "./shared/lines";

const RIPPLE_PROGRAM: ProgramSource = { name: "rippleTank", vs: FS_VS, fs: RIPPLE_FS };

/** The programs Ripple Tank compiles, for warming the shader cache ahead of the stage. */
export const RIPPLE_TANK_PROGRAMS: readonly ProgramSource[] = [RIPPLE_PROGRAM];

// Frames a new stage geometry must hold before the sources move to it.
const SETTLE = 3;
// Crest wavelength, css px.
const WAVELENGTH = 31;

export function createRippleTank(kit: Kit): Candidate {
  const { gl } = kit;
  const rects = new Float32Array(CLEAR_SLOTS * 4);
  const ringU = new Float32Array(MAX_RINGS * 4);
  const rings: Ring[] = [];
  const amp: [number, number] = [0.4, 0.4];
  const at: [Pt, Pt] = [[0, 0], [0, 0]];

  let want: Sources | null = null;
  let sep = 100;
  let L: Room | null = null;
  let key = "";
  let builtKey = "";
  let pending = "";
  let age = 0;
  let ph = 0;
  let turn = 0;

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
      const light = st.light === 1;

      // The sources move when the stage, the theme or a working part moved and has held still for a few frames.
      const k = lineKey(st);
      if (k !== key) {
        if (k === pending) age++;
        else {
          pending = k;
          age = 0;
        }
        if (!key || age >= SETTLE) key = k;
      }
      const first = want === null;
      if (first || builtKey !== key) {
        builtKey = key;
        L = room(st);
        want = layoutSources(L);
      }
      if (!L || !want) return;
      const e = first || f.still ? 1 : ease(f.dt, 0.18);
      for (let i = 0; i < 2; i++) {
        at[i][0] += (want.at[i][0] - at[i][0]) * e;
        at[i][1] += (want.at[i][1] - at[i][1]) * e;
      }
      sep += (want.sep - sep) * e;

      const s = f.sig;
      const live = f.playing && s.drive > 0;
      stepAmps(amp, s, f.dt);
      ph = stepPhase(ph, s, f.playing, f.dt);
      turn = stepRings(rings, at, turn, s, live, f.dt);
      packRings(rings, ringU);

      // The controls and the blocks of words past the kit's hush slots.
      rects.fill(0);
      const clear = st.geo.hush
        .slice(HUSH_SLOTS)
        .map((r) => grow(r, 10, 6))
        .concat(L.ctl.map((r) => grow(r, 6, 4)))
        .slice(0, CLEAR_SLOTS);
      clear.forEach((r, i) => rects.set(r, i * 4));

      const cols = inks(st.palette, light);
      const p = kit.program(RIPPLE_PROGRAM);
      kit.setCommon(p, f);
      kit.set1(p, "uK", TAU / WAVELENGTH);
      kit.set1(p, "uPh", ph % (TAU * 64));
      kit.set1(p, "uLight", light ? 1 : 0);
      kit.set1(p, "uBright", 0.4 + 0.5 * clamp(s.level, 0, 1));
      kit.set1(p, "uSep", sep);
      kit.set2(p, "uS0", at[0][0], at[0][1]);
      kit.set2(p, "uS1", at[1][0], at[1][1]);
      kit.set2(p, "uAmp", amp[0], amp[1]);
      gl.uniform4fv(kit.uniform(p, "uRing"), ringU);
      gl.uniform4fv(kit.uniform(p, "uRect"), rects);
      const x0 = L.masked && L.b.x0 > 0 ? L.b.x0 : -200;
      const x1 = L.masked ? L.b.x1 : st.w + 200;
      gl.uniform4f(kit.uniform(p, "uBox"), x0, 0, x1, L.b.y1 + 14);
      gl.uniform3f(kit.uniform(p, "uGround"), f.ground[0], f.ground[1], f.ground[2]);
      cols.forEach((c, i) => gl.uniform3f(kit.uniform(p, `uC${i}`), c[0] / 255, c[1] / 255, c[2] / 255));
      kit.drawQuad();
    },
    dispose() {
      L = null;
      want = null;
    },
  };
}
