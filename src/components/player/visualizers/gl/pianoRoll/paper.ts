/*
 * The roll's moving parts: the paper from the bar up to the take-up spool, thin enough that the lamp shows through,
 * its round holes (a held note is a chain), the sustain slot at the edge, the printed expression line and the
 * playing title, artist and album repeated down the margin; the tracker bar's holes lit where the paper opens them;
 * the key slip and the keys the open holes press.
 */

// -- Local Imports --
import { COLS } from "./layout";
import { barRow, ringIndex, rowBase, sustainAt } from "./motion";
import { heat, lampGlow, seeded, shadeBy } from "../shared/analog";
import { TAU, mix, rgba } from "../shared/lines";

// -- Type Imports --
import type { RollTones } from "./case";
import type { RollLayout } from "./layout";
import type { RollMotion } from "./motion";
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";

// Paper fibres drawn each frame.
const FIBRES = 200;
// Px of paper between two printings of the words, at scale 1.
const WORD_STEP = 260;

/** The lamp's colour behind the paper. */
export const LAMP: MockRgb = heat(0.82);

/** Rows of paper between the bar and the take-up spool, plus one entering. */
export const shownRows = (L: RollLayout) => Math.ceil((L.barY - L.topY) / L.row) + 1;

export function drawPaper(c: LineCtx, st: MockStage, L: RollLayout, m: RollMotion, t: RollTones, ink: readonly MockRgb[], words: readonly string[]) {
  const { px, pw, topY, barY, row, hr, colX, s } = L;
  const light = st.light;
  const lampA = 0.25 + 0.6 * m.lamp;
  const span = barY - topY;
  c.fillStyle = rgba(t.paper);
  c.fillRect(px, topY, pw, span);
  if (!light) {
    const gy = barY - span * 0.35;
    const g = c.createRadialGradient(px + pw / 2, gy, 0, px + pw / 2, gy, span * 0.8);
    g.addColorStop(0, rgba(mix(LAMP, t.paper, 0.3), 0.3 * lampA));
    g.addColorStop(1, rgba(LAMP, 0));
    c.save();
    c.globalCompositeOperation = "lighter";
    c.fillStyle = g;
    c.fillRect(px, topY, pw, span);
    c.restore();
  }
  const fr = seeded(6);
  for (let i = 0; i < FIBRES; i++) {
    c.fillStyle = `rgba(80,56,30,${0.03 + fr() * 0.05})`;
    const y = barY - ((fr() * st.h + m.off) % span);
    c.fillRect(px + fr() * pw, y, 1 + fr() * 26, 0.8);
  }

  // What shows through a hole is the lit back of the box.
  const through = mix(mix(LAMP, [255, 236, 200], 0.5), mix(t.interior, [0, 0, 0], 0.4), light);
  c.fillStyle = rgba(through, light ? 1 : 0.55 + 0.45 * lampA);
  const rows = shownRows(L);
  const rNow = Math.floor(m.off / row);
  for (let q = 0; q < rows; q++) {
    const r = rNow - q;
    if (r < 0) break;
    const y = barY - (m.off - r * row) - row / 2;
    const base = rowBase(r);
    c.beginPath();
    for (let k = 0; k < COLS; k++) {
      if (!m.holes[base + k]) continue;
      c.moveTo(colX[k] + hr, y);
      c.arc(colX[k], y, hr, 0, TAU);
    }
    c.fill();
    if (sustainAt(m, r)) c.fillRect(px + pw * 0.035, y - row / 2 + 0.3, pw * 0.055, row - 0.6);
  }

  // Printed in the cover inks: the expression line in the first, the words in the second. Only punched rows carry a
  // value, and the vertices sit on rows of one parity, so the same points are drawn every frame and ride with the
  // paper; the line runs on down to the bar from the newest of them.
  c.save();
  c.beginPath();
  c.rect(px, topY, pw, span);
  c.clip();
  c.strokeStyle = rgba(mix(shadeBy(ink[0], -0.25), [190, 40, 30], 0.35), 0.9);
  c.lineWidth = 1.6 * s;
  c.lineJoin = "round";
  c.beginPath();
  const newest = rNow - 1;
  for (let r = newest - (((newest % 2) + 2) % 2), n = 0; r >= 0 && n < rows; r -= 2, n += 2) {
    const y = barY - (m.off - r * row) - row / 2;
    const x = px + pw * 0.885 + (m.expr[ringIndex(r)] - 0.5) * pw * 0.08;
    if (n === 0) {
      c.moveTo(x, barY);
      c.lineTo(x, y);
    } else c.lineTo(x, y);
  }
  c.stroke();
  c.restore();
  if (words.length) {
    c.fillStyle = rgba(shadeBy(ink[1], -0.55), 0.8);
    c.font = `italic ${Math.round(12 * s)}px Georgia, serif`;
    const step = WORD_STEP * s;
    const n = words.length;
    c.save();
    c.beginPath();
    c.rect(px, topY, pw, span);
    c.clip();
    for (let k = -2; k < Math.ceil(st.h / step) + 2; k++) {
      const y = barY - (m.off % step) - k * step;
      c.save();
      c.translate(px + pw * 0.962, y);
      c.rotate(-Math.PI / 2);
      c.fillText(words[(((Math.floor(m.off / step) + k) % n) + n) % n], 0, 0);
      c.restore();
    }
    c.restore();
  }
  // Shading where the paper curls onto the take-up spool.
  const eg = c.createLinearGradient(0, topY, 0, topY + 30 * s);
  eg.addColorStop(0, "rgba(0,0,0,0.35)");
  eg.addColorStop(1, "rgba(0,0,0,0)");
  c.fillStyle = eg;
  c.fillRect(px, topY, pw, 30 * s);
}

/** The tracker bar's holes: one the paper opens now glows with the lamp behind; then the lamp's glow over the bar. */
export function drawTracker(c: LineCtx, st: MockStage, L: RollLayout, m: RollMotion) {
  const { colX, barY, px, pw, s } = L;
  const base = rowBase(barRow(m, L.row));
  const open = rgba(mix(LAMP, [255, 240, 210], 0.4), 0.95);
  for (let k = 0; k < COLS; k++) {
    c.fillStyle = m.holes[base + k] ? open : "rgba(20,12,4,0.85)";
    c.fillRect(colX[k] - 1.6 * s, barY - 2 * s, 3.2 * s, 5 * s);
  }
  lampGlow(c, st, px + pw / 2, barY - 40 * s, pw * 0.45, LAMP, (st.light ? 0.05 : 0.08) + 0.14 * m.lamp);
}

/** The key slip across the case and the keyboard, each playing key pressed by its column. */
export function drawKeys(c: LineCtx, st: MockStage, L: RollLayout, m: RollMotion, t: RollTones, down: Float32Array) {
  const { F, s, slipY, keyY, keyH, keys, map } = L;
  const light = st.light;
  c.fillStyle = rgba(shadeBy(t.lacquer, light ? -0.08 : 0.06));
  c.fillRect(F.x0, slipY, F.w, 16 * s);
  c.fillStyle = light ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.08)";
  c.fillRect(F.x0, slipY, F.w, 1.5);

  down.fill(0);
  for (let k = 0; k < COLS; k++) if (map[k] >= 0) down[map[k]] = m.key[k];
  const ivory = mix([226, 220, 204], [250, 248, 242], light);
  for (let i = 0; i < keys.length; i++) {
    const q = keys[i];
    if (q.black) continue;
    const d = down[i];
    const y = keyY + d * 5 * s;
    c.fillStyle = rgba(shadeBy(ivory, -0.16 * d));
    c.fillRect(q.x + 0.5, y, q.w - 1, keyH - d * 5 * s);
    c.fillStyle = `rgba(0,0,0,${0.18 + 0.4 * d})`;
    c.fillRect(q.x + 0.5, y, q.w - 1, 2 + d * 5 * s);
    c.fillStyle = "rgba(0,0,0,0.25)";
    c.fillRect(q.x + q.w - 1, y, 1, keyH);
  }
  const bh = keyH * 0.6;
  for (let i = 0; i < keys.length; i++) {
    const q = keys[i];
    if (!q.black) continue;
    const d = down[i];
    const y = keyY + d * 5 * s;
    c.fillStyle = "rgb(16,15,16)";
    c.fillRect(q.x, y - 1, q.w, bh);
    const g = c.createLinearGradient(0, y, 0, y + bh);
    g.addColorStop(0, `rgba(255,255,255,${0.16 - 0.1 * d})`);
    g.addColorStop(0.2, "rgba(255,255,255,0.02)");
    g.addColorStop(1, "rgba(255,255,255,0.1)");
    c.fillStyle = g;
    c.fillRect(q.x + 1.5, y, q.w - 3, bh - 2);
  }
}
