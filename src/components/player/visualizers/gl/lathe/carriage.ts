/*
 * Everything that rides on the carriage, drawn in its own frame: +x outward along the rail, the stylus at the
 * origin, one unit a pixel at the pose's scale. The rail and lead screw run out past the rim; the cutter head is an
 * enamelled housing in the cover's most saturated ink tapering to the black nose; the microscope swings in on its
 * arm; the suction nozzle draws the swarf thread up from the stylus.
 */

// -- Local Imports --
import { brushedPlate, dropShadow, heat, lampGlow, screwHead, shadeBy } from "../shared/analog";
import { TAU, clamp, mix, rgba } from "../shared/lines";

// -- Type Imports --
import type { LatheMotion } from "./motion";
import type { LatheDisc, LathePose } from "./pose";
import type { Scratch } from "../shared/analog";
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";

const chroma = (q: readonly number[]) => Math.max(...q) - Math.min(...q);

/** The housing's enamel: the most saturated of the inks, deepened. */
export function enamel(ink: readonly MockRgb[], light: number): MockRgb {
  const pi = [0, 1, 2].reduce((best, i) => (chroma(ink[i]) > chroma(ink[best]) ? i : best), 0);
  return mix(shadeBy(ink[pi], -0.25), shadeBy(ink[pi], -0.05), light);
}

function housing(c: LineCtx) {
  c.beginPath();
  c.moveTo(24, -26);
  c.lineTo(70, -58);
  c.lineTo(214, -58);
  c.quadraticCurveTo(236, -58, 236, -36);
  c.lineTo(236, 36);
  c.quadraticCurveTo(236, 58, 214, 58);
  c.lineTo(70, 58);
  c.lineTo(24, 26);
  c.closePath();
}

export function drawCarriage(
  c: LineCtx,
  scratch: Scratch,
  st: MockStage,
  P: LathePose,
  D: LatheDisc,
  m: LatheMotion,
  ink: readonly MockRgb[],
) {
  const L = st.light;
  const s = P.s;
  c.save();
  c.translate(P.px, P.py);
  c.rotate(P.th);
  c.scale(s, s);
  const steel = mix([46, 46, 52], [206, 207, 212], L);
  const steelD = shadeBy(steel, -0.35);

  // Rail and lead screw, the screw's thread turning as the carriage walks in.
  dropShadow(
    c,
    st,
    () => {
      c.fillStyle = rgba(steelD);
      c.fillRect(150, -128, 3000, 18);
      c.fillRect(150, 110, 3000, 18);
    },
    10,
    5,
  );
  const screwY = -150;
  const ph = (((D.R - D.rc) / s) * 0.9) % 6;
  c.fillStyle = rgba(shadeBy(steel, 0.1));
  c.fillRect(120, screwY - 7, 3000, 14);
  c.strokeStyle = rgba(shadeBy(steel, -0.55), 0.8);
  c.lineWidth = 1.4;
  for (let x = 120 + ph; x < 1400; x += 6) {
    c.beginPath();
    c.moveTo(x, screwY - 7);
    c.lineTo(x + 3, screwY + 7);
    c.stroke();
  }

  // Carriage plate.
  dropShadow(c, st, () => c.drawImage(brushedPlate(scratch, 240, 250, steel, 5, true), 70, -135), 24, 12);
  c.strokeStyle = rgba(steelD, 0.9);
  c.lineWidth = 1.5;
  c.strokeRect(70, -135, 240, 250);
  for (const [x, y] of [[86, -119], [294, -119], [86, 99], [294, 99]]) screwHead(c, x, y, 5, steel, x * 0.01);

  // The cutter head, its cable off the back.
  const paint = enamel(ink, L);
  c.strokeStyle = rgba([16, 16, 18]);
  c.lineWidth = 12;
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(236, 0);
  c.bezierCurveTo(300, 0, 300, 60, 360, 60);
  c.lineTo(3000, 60);
  c.stroke();
  dropShadow(
    c,
    st,
    () => {
      c.fillStyle = rgba([18, 18, 20]);
      c.beginPath();
      c.roundRect(-10, -22, 56, 44, 6);
      c.fill();
      c.fillStyle = rgba(paint);
      housing(c);
      c.fill();
    },
    26,
    14,
  );
  c.save();
  housing(c);
  c.clip();
  const hg = c.createLinearGradient(0, -58, 0, 58);
  hg.addColorStop(0, "rgba(0,0,0,0.25)");
  hg.addColorStop(0.28, "rgba(255,255,255,0.05)");
  hg.addColorStop(0.36, "rgba(255,255,255,0.32)");
  hg.addColorStop(0.44, "rgba(255,255,255,0.04)");
  hg.addColorStop(1, "rgba(0,0,0,0.35)");
  c.fillStyle = hg;
  c.fillRect(0, -60, 240, 120);
  c.restore();
  c.strokeStyle = rgba(shadeBy(paint, -0.5), 0.9);
  c.lineWidth = 1.2;
  housing(c);
  c.stroke();
  c.beginPath();
  c.moveTo(150, -58);
  c.lineTo(150, 58);
  c.stroke();
  for (const [x, y] of [[166, -42], [166, 42], [222, -42], [222, 42]]) screwHead(c, x, y, 4.5, steel, y * 0.02);
  c.fillStyle = rgba(mix([196, 196, 200], [232, 232, 236], L));
  c.fillRect(74, -12, 62, 24);
  c.fillStyle = "rgba(20,20,24,0.85)";
  c.font = '700 12px "Segoe UI", sans-serif';
  c.fillText("SX 74", 83, 5);

  // Depth micrometer.
  c.fillStyle = rgba(shadeBy(steel, 0.25));
  c.beginPath();
  c.arc(196, -82, 16, 0, TAU);
  c.fill();
  c.strokeStyle = rgba(steelD);
  c.lineWidth = 1;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    c.beginPath();
    c.moveTo(196 + Math.cos(a) * 11, -82 + Math.sin(a) * 11);
    c.lineTo(196 + Math.cos(a) * 16, -82 + Math.sin(a) * 16);
    c.stroke();
  }
  // The cutting-depth needle follows the drive like a meter; it rests at the first tick.
  if (m.cutLevel > 0.005) {
    const a = -2.4 + m.cutLevel * 3.6;
    c.strokeStyle = "rgba(220,60,40,0.95)";
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(196, -82);
    c.lineTo(196 + Math.cos(a) * 15, -82 + Math.sin(a) * 15);
    c.stroke();
  }

  // Stylus heater leads and the stylus.
  c.strokeStyle = "rgba(200,120,60,0.9)";
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(30, -10);
  c.quadraticCurveTo(10, -16, 1, -2);
  c.moveTo(30, 10);
  c.quadraticCurveTo(10, 16, 1, 2);
  c.stroke();
  lampGlow(c, st, 0, 0, 16 + 14 * m.cutLevel, heat(0.55 + 0.3 * m.cutLevel), 0.5 + 0.35 * m.cutLevel);
  c.fillStyle = "rgba(255,214,170,1)";
  c.beginPath();
  c.arc(0, 0, 2.2, 0, TAU);
  c.fill();

  // Microscope on its swing arm, its objective looking down at the stylus.
  c.strokeStyle = rgba(steelD);
  c.lineWidth = 14;
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(250, 170);
  c.lineTo(80, 150);
  c.stroke();
  dropShadow(
    c,
    st,
    () => {
      c.save();
      c.translate(-10, 90);
      c.rotate(-0.45);
      c.fillStyle = rgba([24, 24, 28]);
      c.beginPath();
      c.roundRect(-20, -14, 140, 28, 6);
      c.fill();
      c.fillStyle = rgba(shadeBy(steel, 0.35));
      for (const x of [8, 70]) c.fillRect(x, -15, 8, 30);
      c.fillStyle = rgba([10, 10, 12]);
      c.beginPath();
      c.arc(124, 0, 22, 0, TAU);
      c.fill();
      c.strokeStyle = rgba(shadeBy(steel, 0.4));
      c.lineWidth = 3;
      c.stroke();
      c.restore();
    },
    20,
    10,
  );
  // The microscope lamp, lit by the eased loudness.
  c.fillStyle = rgba([30, 30, 34]);
  c.beginPath();
  c.arc(-30, 46, 11, 0, TAU);
  c.fill();
  lampGlow(c, st, -30, 46, 40, heat(0.85), 0.25 + 0.5 * m.lamp);

  // Suction nozzle and its hose, and the swarf thread curling up into it.
  const nx = -18;
  const ny = -34;
  c.strokeStyle = rgba(mix([70, 70, 76], [150, 150, 156], L));
  c.lineWidth = 9;
  c.beginPath();
  c.moveTo(nx, ny);
  c.lineTo(nx - 10, ny - 70);
  c.quadraticCurveTo(nx - 20, ny - 160, 120, -230);
  c.lineTo(900, -300);
  c.stroke();
  c.fillStyle = rgba([12, 12, 14]);
  c.beginPath();
  c.arc(nx, ny, 4, 0, TAU);
  c.fill();
  c.strokeStyle = L ? "rgba(30,30,34,0.8)" : "rgba(255,255,255,0.8)";
  c.lineWidth = 0.9;
  c.lineCap = "butt";
  const whip = clamp(m.whip, -1, 1);
  c.beginPath();
  c.moveTo(0, 0);
  for (let k = 1; k <= 48; k++) {
    const u = k / 48;
    const a = u * 22 + m.curl;
    const w = Math.sin(a) * 7 * (1 + 0.9 * m.cutLevel) * (1 - u) + whip * 16 * Math.sin(u * Math.PI);
    c.lineTo(nx * u - Math.sin(a * 0.5) * 6 * (1 - u) + w * 0.4, ny * u + w + Math.cos(a) * 3 * (1 - u));
  }
  c.stroke();
  c.restore();
}
