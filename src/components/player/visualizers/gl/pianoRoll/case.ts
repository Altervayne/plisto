/*
 * The roll's fixed hardware, drawn once per layout onto cached plates: the lacquer case with its long soft
 * reflections and the dark wooden spool box; the take-up spool, the music roll and the brass tracker bar; the
 * roll's cardboard box on the key slip with the cover on its end label, an older box leaning on it.
 */

// -- Local Imports --
import { coverImage, dropShadow, seeded, shadeBy } from "../shared/analog";
import { mix, rgba } from "../shared/lines";

// -- Type Imports --
import type { RollLayout } from "./layout";
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";

export interface RollTones {
  lacquer: MockRgb;
  interior: MockRgb;
  paper: MockRgb;
}

/** The case, box and paper colours: black lacquer by night, white lacquer by day. */
export function rollTones(light: 0 | 1): RollTones {
  return {
    lacquer: mix([14, 13, 14], [238, 236, 232], light),
    interior: mix([20, 14, 10], [70, 52, 38], light),
    paper: mix([120, 104, 80], [228, 216, 190], light),
  };
}

// The lacquer's reflections: centre across the stage, half width, strength.
const SHEENS: readonly [number, number, number][] = [
  [0.12, 0.05, 0.05],
  [0.3, 0.012, 0.08],
  [0.78, 0.08, 0.04],
  [0.9, 0.01, 0.07],
];

/** The case across the stage and the spool box opening the paper runs in. */
export function drawCase(c: LineCtx, st: MockStage, L: RollLayout, t: RollTones) {
  const { F, bx, bw, slipY } = L;
  const light = st.light;
  c.fillStyle = rgba(t.lacquer);
  c.fillRect(F.x0, 0, F.w, F.floor);
  const col = light ? "0,0,0" : "255,255,255";
  for (const [u, w, a] of SHEENS) {
    const x = F.x0 + F.w * u;
    const g = c.createLinearGradient(x - F.w * w, 0, x + F.w * w, 0);
    g.addColorStop(0, `rgba(${col},0)`);
    g.addColorStop(0.5, `rgba(${col},${light ? a * 0.5 : a})`);
    g.addColorStop(1, `rgba(${col},0)`);
    c.fillStyle = g;
    c.fillRect(x - F.w * w, 0, F.w * w * 2, F.floor);
  }
  dropShadow(c, st, () => {
    c.fillStyle = rgba(t.interior);
    c.fillRect(bx, 0, bw, slipY);
  }, 16, 0);
  const ig = c.createLinearGradient(bx, 0, bx + bw, 0);
  ig.addColorStop(0, "rgba(0,0,0,0.55)");
  ig.addColorStop(0.12, "rgba(0,0,0,0)");
  ig.addColorStop(0.88, "rgba(0,0,0,0)");
  ig.addColorStop(1, "rgba(0,0,0,0.55)");
  c.fillStyle = ig;
  c.fillRect(bx, 0, bw, slipY);
}

/** Wound paper between wooden flanges. */
function spool(c: LineCtx, st: MockStage, L: RollLayout, paper: MockRgb, y: number, h: number) {
  const { px, pw, s } = L;
  const g = c.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, rgba(shadeBy(paper, -0.45)));
  g.addColorStop(0.45, rgba(shadeBy(paper, 0.12)));
  g.addColorStop(1, rgba(shadeBy(paper, -0.5)));
  dropShadow(c, st, () => {
    c.fillStyle = g;
    c.beginPath();
    c.roundRect(px - 4 * s, y, pw + 8 * s, h, h * 0.3);
    c.fill();
  }, 10, 4);
  c.fillStyle = rgba(mix([40, 26, 18], [96, 66, 44], st.light));
  for (const ex of [px - 16 * s, px + pw + 4 * s]) {
    c.beginPath();
    c.roundRect(ex, y - 4 * s, 12 * s, h + 8 * s, 3 * s);
    c.fill();
  }
}

/** The take-up spool, the music roll and the brass of the tracker bar, over the paper. */
export function drawSpools(c: LineCtx, st: MockStage, L: RollLayout, t: RollTones) {
  const { px, pw, s, spoolY, topY, rollY, barY } = L;
  spool(c, st, L, t.paper, spoolY, topY - spoolY);
  spool(c, st, L, t.paper, rollY, 26 * s);
  const bg = c.createLinearGradient(0, barY - 6 * s, 0, barY + 7 * s);
  bg.addColorStop(0, "#f2d58a");
  bg.addColorStop(0.5, "#b8862e");
  bg.addColorStop(1, "#6e4c16");
  c.fillStyle = bg;
  c.fillRect(px - 10 * s, barY - 6 * s, pw + 20 * s, 13 * s);
}

/** One cardboard face: shaded across, scuffed paler where hands have held it, shadowed under the lid. */
function face(c: LineCtx, s: number, fw: number, fh: number, tone: MockRgb, seed: number) {
  const g = c.createLinearGradient(0, 0, fw, 0);
  g.addColorStop(0, rgba(shadeBy(tone, 0.08)));
  g.addColorStop(0.75, rgba(tone));
  g.addColorStop(1, rgba(shadeBy(tone, -0.3)));
  c.fillStyle = g;
  c.fillRect(0, 0, fw, fh);
  const r = seeded(seed);
  for (let i = 0; i < 26; i++) {
    c.fillStyle = `rgba(255,240,210,${0.03 + r() * 0.05})`;
    c.fillRect(r() * fw, r() * fh, 1 + r() * 5, 0.8 + r() * 1.5);
  }
  c.fillStyle = "rgba(0,0,0,0.25)";
  c.fillRect(0, 0, fw, 2.5 * s);
}

/** The roll's box on the key slip, where the layout found room. */
export function drawBox(c: LineCtx, st: MockStage, L: RollLayout, ink: readonly MockRgb[], cover: ImageBitmap | null) {
  if (!L.box) return;
  const { x, w, h } = L.box;
  const { s, slipY } = L;
  const light = st.light;
  const card = mix([58, 44, 34], [150, 118, 84], light);
  const y = slipY - h;

  // The older box rests on its near bottom corner, its top against the near box.
  c.save();
  c.translate(x - h * 0.9 * Math.sin(0.1) + 2 * s, slipY);
  c.rotate(0.1);
  dropShadow(c, st, () => {
    c.fillStyle = rgba(shadeBy(card, -0.1));
    c.fillRect(-w * 0.95, -h * 0.9, w * 0.95, h * 0.9);
  }, 10, 3);
  c.translate(-w * 0.95, -h * 0.9);
  face(c, s, w * 0.95, h * 0.9, shadeBy(card, -0.12), 3);
  c.fillStyle = rgba(mix([196, 184, 150], [226, 214, 182], light), 0.9);
  c.fillRect(w * 0.14, h * 0.08, w * 0.67, h * 0.2);
  c.fillStyle = "rgba(60,40,30,0.55)";
  for (let i = 0; i < 3; i++) c.fillRect(w * 0.2, h * (0.12 + i * 0.05), w * (0.5 - i * 0.12), 1.4 * s);
  c.restore();

  // The near box: an end label with the cover, the maker's lines under it, a torn tab at the lid.
  c.save();
  c.translate(x, y);
  dropShadow(c, st, () => {
    c.fillStyle = rgba(card);
    c.fillRect(0, 0, w, h);
  }, 12, 4);
  face(c, s, w, h, card, 9);
  c.fillStyle = "rgba(0,0,0,0.3)";
  c.fillRect(0, h * 0.14, w, 1.5 * s);
  const lw = w - 10 * s;
  const lx = 5 * s;
  const ly = h * 0.2;
  c.fillStyle = rgba(mix([226, 218, 196], [244, 240, 228], light));
  c.fillRect(lx, ly, lw, lw * 1.5);
  coverImage(c, cover, lx + 3 * s, ly + 3 * s, lw - 6 * s, lw - 6 * s);
  c.fillStyle = rgba(shadeBy(ink[1], -0.5), 0.85);
  c.font = `600 ${Math.max(7, Math.round(7.5 * s))}px Georgia, serif`;
  c.textAlign = "center";
  c.fillText("88 NOTE", lx + lw / 2, ly + lw + 6 * s);
  c.fillText("WORD ROLL", lx + lw / 2, ly + lw + 15 * s);
  c.textAlign = "start";
  c.fillStyle = rgba(shadeBy(ink[0], -0.2), 0.8);
  c.fillRect(lx + lw * 0.2, ly + lw * 1.5 - 7 * s, lw * 0.6, 1.5 * s);
  c.fillStyle = "rgba(255,255,255,0.08)";
  c.fillRect(2 * s, 0, 1.5 * s, h);
  c.restore();
}
