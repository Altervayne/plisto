/*
 * Draws Spring's tank: the rolled zinc pan with its pressed lip and screws, the transducer at each end of every
 * spring (bracket, copper coil bobbin, magnet bead and the short wire to the spring), and the printed label that
 * carries the cover. The pan, the brackets and the bobbins never move against the tank, so they are drawn once per
 * layout; the lamp, the bead and the wire are drawn each frame.
 */

// -- Local Imports --
import { LABEL_ASPECT, labelHeight } from "./lanes";
import { brushedPlate, coverImage, dropShadow, heat, lampGlow, screwHead, seeded, shadeBy } from "../shared/analog";
import { TAU, mix, rgba } from "../shared/lines";

// -- Type Imports --
import type { SpringLayout } from "./lanes";
import type { Scratch } from "../shared/analog";
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";

// The transducer sits this far past each end of a spring.
const END_GAP = 22;

/** The pan's zinc for the theme. */
export const zincOf = (st: Pick<MockStage, "light">): MockRgb => mix([44, 46, 50], [196, 198, 196], st.light);

/** The pan: zinc-plated steel down to the seek bar, rolled streaks and the faint cloud the plating bath leaves. */
function drawPan(c: LineCtx, st: MockStage, L: SpringLayout, scratch: Scratch) {
  const [px, py, pw, ph] = L.pan;
  const zinc = zincOf(st);
  dropShadow(c, st, () => {
    c.fillStyle = rgba(zinc);
    c.beginPath();
    c.roundRect(px, py, pw, ph, 10);
    c.fill();
  }, 22, 10);
  c.save();
  c.beginPath();
  c.roundRect(px, py, pw, ph, 10);
  c.clip();
  c.drawImage(brushedPlate(scratch, pw, ph, zinc, 8), px, py);
  c.fillStyle = rgba(zinc, 0.6);
  c.fillRect(px, py, pw, ph);
  const r = seeded(8);
  for (let i = 0; i < 40; i++) {
    c.fillStyle = `rgba(255,255,255,${0.006 + r() * 0.012})`;
    c.beginPath();
    c.ellipse(px + r() * pw, py + r() * ph, 40 + r() * 120, 20 + r() * 50, r() * 0.4 - 0.2, 0, TAU);
    c.fill();
  }
  c.strokeStyle = "rgba(255,255,255,0.16)";
  c.lineWidth = 2;
  c.beginPath();
  c.roundRect(px + 10, py + 10, pw - 20, ph - 20, 6);
  c.stroke();
  c.strokeStyle = "rgba(0,0,0,0.18)";
  c.lineWidth = 1;
  c.beginPath();
  c.roundRect(px + 12, py + 12, pw - 24, ph - 24, 6);
  c.stroke();
  c.restore();
  for (const [sx, sy] of [[px + 22, py + 22], [px + pw - 22, py + 22], [px + 22, py + ph - 22], [px + pw - 22, py + ph - 22]]) {
    screwHead(c, sx, sy, 5, zinc, sx + sy);
  }
}

/** Calls `draw` once per spring end in the spring's own frame, turned a quarter when the tank stands on end. */
export function eachEnd(c: LineCtx, L: SpringLayout, draw: (x: number, y: number, D: number, side: -1 | 1, si: number) => void) {
  L.lanes.forEach((ln, si) => {
    c.save();
    if (L.up) c.rotate(Math.PI / 2);
    const y = L.up ? -ln.y : ln.y;
    draw(L.a0 - END_GAP, y, ln.D, -1, si);
    draw(L.a0 + L.len + END_GAP, y, ln.D, 1, si);
    c.restore();
  });
}

const coilHeight = (D: number) => D * 0.9 + 6;
const coilX = (x: number, side: -1 | 1) => (side < 0 ? x - 26 : x + 6);
const beadX = (x: number, side: -1 | 1) => (side < 0 ? x + 2 : x - 10);

/** The bracket and the copper bobbin of one transducer. */
function drawMount(c: LineCtx, st: MockStage, x: number, y: number, D: number, side: -1 | 1) {
  const zinc = zincOf(st);
  const bw = 34;
  const bh = D + 26;
  const bx = side < 0 ? x - bw : x;
  dropShadow(c, st, () => {
    c.fillStyle = rgba(shadeBy(zinc, -0.22));
    c.beginPath();
    c.roundRect(bx, y - bh / 2, bw, bh, 3);
    c.fill();
  }, 6, 3);
  c.fillStyle = "rgba(255,255,255,0.14)";
  c.fillRect(bx + 2, y - bh / 2 + 2, bw - 4, 2);
  const cw = 20;
  const ch = coilHeight(D);
  const cx = coilX(x, side);
  c.fillStyle = rgba(mix([132, 74, 40], [168, 92, 48], st.light));
  c.fillRect(cx, y - ch / 2, cw, ch);
  c.fillStyle = "rgba(0,0,0,0.22)";
  for (let k = 0; k < ch; k += 2.2) c.fillRect(cx, y - ch / 2 + k, cw, 0.9);
  c.fillStyle = "rgba(255,220,180,0.35)";
  c.fillRect(cx, y - ch / 2, cw, 2);
}

/** The pan and every transducer mount on a full-stage scratch canvas, at rest. */
export function bakeTank(st: MockStage, L: SpringLayout, scratch: Scratch): OffscreenCanvas {
  const cv = scratch(Math.max(2, Math.round(st.w * st.dpr)), Math.max(2, Math.round(st.h * st.dpr)));
  const c = cv.getContext("2d");
  if (!c) throw new Error("2d context unavailable");
  c.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
  drawPan(c, st, L, scratch);
  eachEnd(c, L, (x, y, D, side) => drawMount(c, st, x, y, D, side));
  return cv;
}

/** The parts of one transducer that change: the drive coil's lamp, the magnet bead and the wire to the spring end. */
export function drawPickup(c: LineCtx, st: MockStage, x: number, y: number, D: number, side: -1 | 1, lamp: number, ex: number, ey: number) {
  const ch = coilHeight(D);
  if (lamp > 0) lampGlow(c, st, coilX(x, side) + 10, y, ch * 1.6, heat(0.6), lamp);
  const mx = beadX(x, side);
  c.fillStyle = rgba([58, 58, 64]);
  c.beginPath();
  c.roundRect(mx, y - 5, 8, 10, 2);
  c.fill();
  c.strokeStyle = rgba([150, 150, 158]);
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(mx + 4, y);
  c.lineTo(ex, ey);
  c.stroke();
}

/** The tank's printed label: the cover, the type and the drive-to-pickup print, slightly askew. */
export function drawLabel(c: LineCtx, st: MockStage, L: SpringLayout, cover: ImageBitmap | null) {
  const sp = L.label;
  if (!sp) return;
  const lh = labelHeight(sp);
  const lw = lh * LABEL_ASPECT;
  c.save();
  c.translate(sp[0] + sp[2] / 2, sp[1] + sp[3] / 2);
  c.rotate(-0.012);
  dropShadow(c, st, () => {
    c.fillStyle = rgba(mix([226, 222, 208], [246, 244, 236], st.light));
    c.fillRect(-lw / 2, -lh / 2, lw, lh);
  }, 4, 1);
  const cs = lh - 12;
  coverImage(c, cover, -lw / 2 + 6, -lh / 2 + 6, cs, cs);
  c.fillStyle = "rgba(30,30,40,0.86)";
  const fs = Math.max(9, lh * 0.2);
  const tx = -lw / 2 + cs + 14;
  c.font = `700 ${fs.toFixed(1)}px "Segoe UI", sans-serif`;
  c.fillText("TYPE 4", tx, -lh / 2 + fs * 1.4);
  c.font = `${(fs * 0.78).toFixed(1)}px "Segoe UI", sans-serif`;
  c.fillText("4AB3C1B", tx, -lh / 2 + fs * 2.6);
  c.fillText("DRIVE  >  PICKUP", tx, -lh / 2 + fs * 3.7);
  c.fillStyle = "rgba(0,0,0,0.06)";
  c.beginPath();
  c.moveTo(lw / 2 - 14, -lh / 2);
  c.lineTo(lw / 2, -lh / 2);
  c.lineTo(lw / 2, -lh / 2 + 14);
  c.fill();
  c.restore();
}
