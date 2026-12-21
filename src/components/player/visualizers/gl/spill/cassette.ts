/*
 * Draws Spill's cassette: the shell and its tape window, the label printed with the cover under a white strip
 * written in the cover inks, the window between the hubs with the left pack nearly run out, and the two hubs, whose
 * teeth turn with the pencil, the left one faster since its pack is smaller.
 */

// -- Local Imports --
import { oxideOf } from "./tape";
import { dropShadow, glassSheen, screwHead, shadeBy } from "../shared/analog";
import { TAU, mix, rgba } from "../shared/lines";

// -- Type Imports --
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** The shell colour for the theme. */
export const shellOf = (st: Pick<MockStage, "light">): MockRgb => mix([26, 26, 30], [52, 52, 58], st.light);

/** Where the hubs sit: their shared y and each hub's x with its pack's radius, left then right. */
export function hubsOf(cas: VisRect): { hy: number; hubs: [number, number][] } {
  const [x, y, w, h] = cas;
  return { hy: y + h * 0.44, hubs: [[x + w * 0.3, h * 0.13], [x + w * 0.7, h * 0.27]] };
}

/**
 * The label's cover, cropped to the label's shape a little below its middle. The bitmap is flipped for GL, so the
 * crop is taken from the flipped rows and drawn back upright.
 */
function labelCover(c: LineCtx, cover: ImageBitmap, x: number, y: number, w: number, h: number) {
  const S = cover.width;
  const sh = S * (h / w);
  const top = (S - sh) * 0.55;
  c.save();
  c.translate(x, y + h);
  c.scale(1, -1);
  c.drawImage(cover, 0, cover.height - top - sh, S, sh, 0, 0, w, h);
  c.restore();
}

export function drawCassette(c: LineCtx, st: MockStage, cas: VisRect, inks: readonly MockRgb[], cover: ImageBitmap | null, wind: number) {
  const [cx0, cy0, cw, ch] = cas;
  const shell = shellOf(st);
  const oxide = oxideOf(st);
  dropShadow(c, st, () => {
    c.fillStyle = rgba(shell);
    c.beginPath();
    c.roundRect(cx0, cy0, cw, ch, 6);
    c.fill();
  }, 16, 8);
  // The tape window along the bottom edge, where the ribbon leaves.
  c.fillStyle = rgba(shadeBy(shell, -0.2));
  c.beginPath();
  c.moveTo(cx0 + cw * 0.17, cy0 + ch);
  c.lineTo(cx0 + cw * 0.22, cy0 + ch * 0.8);
  c.lineTo(cx0 + cw * 0.78, cy0 + ch * 0.8);
  c.lineTo(cx0 + cw * 0.83, cy0 + ch);
  c.fill();
  const lx = cx0 + cw * 0.06;
  const ly = cy0 + ch * 0.07;
  const lw = cw * 0.88;
  const lh = ch * 0.64;
  c.fillStyle = rgba(mix([236, 232, 222], [248, 246, 240], st.light));
  c.fillRect(lx, ly, lw, lh);
  if (cover) labelCover(c, cover, lx + 2, ly + 2, lw - 4, lh - 4);
  c.fillStyle = "rgba(250,248,242,0.94)";
  c.fillRect(lx + 3, ly + 3, lw - 6, ch * 0.13);
  for (let i = 0; i < 2; i++) {
    c.fillStyle = rgba(inks[i * 2]);
    c.fillRect(lx + 8 + i * lw * 0.2, ly + ch * (0.065 + i * 0.04), lw * (0.55 - i * 0.2), 2);
  }
  const { hy, hubs } = hubsOf(cas);
  const wx = cx0 + cw * 0.38;
  const wy = hy - ch * 0.1;
  const ww = cw * 0.24;
  const wh = ch * 0.2;
  c.fillStyle = rgba(shadeBy(shell, -0.5));
  c.beginPath();
  c.roundRect(wx, wy, ww, wh, 3);
  c.fill();
  c.save();
  c.beginPath();
  c.roundRect(wx, wy, ww, wh, 3);
  c.clip();
  for (const [hx, pr] of hubs) {
    c.fillStyle = rgba(shadeBy(oxide, -0.15));
    c.beginPath();
    c.arc(hx, hy, pr, 0, TAU);
    c.fill();
    c.strokeStyle = rgba(shadeBy(oxide, 0.3), 0.7);
    c.lineWidth = 1;
    c.beginPath();
    c.arc(hx, hy, pr - 0.5, 0, TAU);
    c.stroke();
  }
  glassSheen(c, wx, wy, ww, wh, 0.3);
  c.restore();
  hubs.forEach(([hx], i) => {
    c.fillStyle = rgba(shadeBy(shell, -0.5));
    c.beginPath();
    c.arc(hx, hy, ch * 0.095, 0, TAU);
    c.fill();
    c.fillStyle = "rgba(236,236,240,0.95)";
    c.beginPath();
    c.arc(hx, hy, ch * 0.065, 0, TAU);
    c.fill();
    c.fillStyle = rgba(shadeBy(shell, -0.3));
    c.beginPath();
    c.arc(hx, hy, ch * 0.036, 0, TAU);
    c.fill();
    const ra = wind * (i ? 1 : 2.1);
    c.fillStyle = "rgba(236,236,240,0.95)";
    for (let k = 0; k < 6; k++) {
      c.save();
      c.translate(hx, hy);
      c.rotate(ra + (k * Math.PI) / 3);
      c.fillRect(ch * 0.022, -ch * 0.007, ch * 0.016, ch * 0.014);
      c.restore();
    }
  });
  for (const [sx, sy] of [[0.04, 0.05], [0.96, 0.05], [0.04, 0.92], [0.96, 0.92]]) {
    screwHead(c, cx0 + cw * sx, cy0 + ch * sy, 3.2, [170, 170, 176], sx);
  }
}
