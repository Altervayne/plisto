/*
 * Draws the pencil pushed into Spill's right hub, standing out of the shell toward the eye as one winds a cassette by
 * hand. The view looks down at a slant, so the upright pencil runs up the screen foreshortened, its end nearer and a
 * little wider. `rot` turns the hex shaft in the hub clockwise on screen, the way the hubs turn, so the stamped grade and the ridges move with each beat.
 */

// -- Local Imports --
import { shadeBy } from "../shared/analog";
import { TAU, clamp, rgba } from "../shared/lines";

// -- Type Imports --
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";

const PAINT: MockRgb = [222, 172, 52];
// The squash of a circle seen at the view's slant.
const ELL = 0.42;

/** Draws the pencil standing in the hole at (bx, by), `lean` radians from upright, `ch` the cassette's height. */
export function drawPencil(c: LineCtx, st: Pick<MockStage, "light">, bx: number, by: number, ch: number, lean: number, rot: number, shell: MockRgb) {
  const day = st.light === 1;
  const Lp = ch * 0.95;
  const wb = ch * 0.044;
  const wt = wb * 1.22;
  const sl = Math.sin(lean);
  const cl = Math.cos(lean);
  // Its shadow falls on the shell down and to the right, away from the light at the upper left.
  c.save();
  c.filter = "blur(1.6px)";
  c.fillStyle = day ? "rgba(30,26,40,0.24)" : "rgba(0,0,0,0.5)";
  const ex = bx + Lp * (0.4 + 0.4 * sl);
  const ey = by + Lp * 0.34;
  const nx = -(ey - by);
  const ny = ex - bx;
  const nl = Math.hypot(nx, ny) || 1;
  c.beginPath();
  c.moveTo(bx + (nx / nl) * wb, by + (ny / nl) * wb);
  c.lineTo(ex + (nx / nl) * wt, ey + (ny / nl) * wt);
  c.lineTo(ex - (nx / nl) * wt, ey - (ny / nl) * wt);
  c.lineTo(bx - (nx / nl) * wb, by - (ny / nl) * wb);
  c.fill();
  c.beginPath();
  c.arc(ex, ey, wt * 1.05, 0, TAU);
  c.fill();
  c.restore();

  c.save();
  c.translate(bx, by);
  c.rotate(lean);
  // The hex shaft: the faces turned toward the eye, each shaded by how it meets the light.
  for (let k = 0; k < 6; k++) {
    const e0 = -rot + (k * Math.PI) / 3;
    const e1 = e0 + Math.PI / 3;
    const m = e0 + Math.PI / 6;
    if (Math.cos(m) <= 0.02) continue;
    const lit = clamp(0.62 - 0.42 * Math.sin(m) * cl + 0.22 * Math.cos(m), 0.2, 1.1);
    c.fillStyle = rgba(lit > 0.62 ? shadeBy(PAINT, (lit - 0.62) * 0.9) : shadeBy(PAINT, -(0.62 - lit) * 1.2));
    c.beginPath();
    c.moveTo(Math.sin(e0) * wb, Math.cos(e0) * wb * ELL);
    c.lineTo(Math.sin(e1) * wb, Math.cos(e1) * wb * ELL);
    c.lineTo(Math.sin(e1) * wt, -Lp + Math.cos(e1) * wt * ELL);
    c.lineTo(Math.sin(e0) * wt, -Lp + Math.cos(e0) * wt * ELL);
    c.closePath();
    c.fill();
    // The ridge between two faces catches a hair of light.
    c.strokeStyle = `rgba(255,240,200,${Math.max(0, 0.25 * Math.cos(e0))})`;
    c.lineWidth = 0.6;
    c.beginPath();
    c.moveTo(Math.sin(e0) * wb, Math.cos(e0) * wb * ELL);
    c.lineTo(Math.sin(e0) * wt, -Lp + Math.cos(e0) * wt * ELL);
    c.stroke();
    // The stamped grade on one face, so the turn reads on a still.
    if (k === 0) {
      const u = Math.sin(m) * 0.86;
      const a = Math.cos(m);
      c.fillStyle = `rgba(20,40,24,${0.85 * a})`;
      for (let j = 0; j < 5; j++) {
        const y0 = -Lp * (0.22 + j * 0.07);
        const w = wb + (wt - wb) * (-y0 / Lp);
        c.fillRect(u * w - 0.9 * a, y0 + Math.cos(m) * w * ELL, 1.8 * a + 0.3, Lp * 0.045);
      }
    }
  }
  // The hub's hole round the shaft: a dark lip in front of the pencil where it goes in.
  c.strokeStyle = rgba(shadeBy(shell, -0.6), 0.9);
  c.lineWidth = 1.4;
  c.beginPath();
  c.ellipse(0, 0, wb * 1.15, wb * 1.15 * ELL, 0, 0.1, Math.PI - 0.1);
  c.stroke();
  // The ferrule: a ribbed metal band lit on the left; then the eraser, worn to a slanted end.
  const fy = -Lp;
  const fh = wt * 1.3;
  const eh = wt * 0.7;
  const mg = c.createLinearGradient(-wt, 0, wt, 0);
  mg.addColorStop(0, "rgb(150,150,156)");
  mg.addColorStop(0.3, "rgb(236,236,240)");
  mg.addColorStop(1, "rgb(88,88,96)");
  c.fillStyle = mg;
  c.beginPath();
  c.ellipse(0, fy, wt * 1.04, wt * 1.04 * ELL, 0, 0, Math.PI);
  c.lineTo(-wt * 1.04, fy - fh);
  c.ellipse(0, fy - fh, wt * 1.04, wt * 1.04 * ELL, 0, Math.PI, 0, true);
  c.closePath();
  c.fill();
  c.strokeStyle = "rgba(0,0,0,0.3)";
  c.lineWidth = 0.7;
  for (const q of [0.3, 0.7]) {
    c.beginPath();
    c.ellipse(0, fy - fh * q, wt * 1.04, wt * 1.04 * ELL, 0, 0.15, Math.PI - 0.15);
    c.stroke();
  }
  const eg = c.createLinearGradient(-wt, 0, wt, 0);
  eg.addColorStop(0, "rgb(214,140,134)");
  eg.addColorStop(0.35, "rgb(232,162,154)");
  eg.addColorStop(1, "rgb(150,88,86)");
  c.fillStyle = eg;
  c.beginPath();
  c.ellipse(0, fy - fh, wt * 0.98, wt * 0.98 * ELL, 0, 0, Math.PI);
  c.lineTo(-wt * 0.98, fy - fh - eh * 0.7);
  c.lineTo(wt * 0.98, fy - fh - eh * 1.15);
  c.closePath();
  c.fill();
  c.fillStyle = "rgb(238,180,170)";
  c.beginPath();
  c.ellipse(0, fy - fh - eh * 0.92, wt * 0.99, wt * 0.99 * ELL * 1.15, -0.2, 0, TAU);
  c.fill();
  c.restore();
}
