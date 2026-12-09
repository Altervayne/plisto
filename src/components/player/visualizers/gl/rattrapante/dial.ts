/*
 * The Rattrapante's dial plate, baked once per layout and theme: the grained ground, the sunk and snailed sector
 * with its shadowed wall and chamfer, the seconds track, the red pulsometer scale, the inscriptions, the banking
 * pins and the sunk counters with their scales. Nothing here moves or follows the signal.
 */

// -- Local Imports --
import { METAL, TAU, arcA, circle, clampTo, dir, seeded } from "./shapes";

// -- Type Imports --
import type { DialLayout } from "./sector";
import type { Ctx2D } from "./shapes";

// The scale runs from no time at the zero pin to TMAX seconds at the top stop: 40 beats a minute.
export const TMAX = 1.5;
const BPM = [40, 50, 60, 70, 80, 90, 100, 120, 150, 180, 240];

function sectorPath(c: Ctx2D, L: DialLayout) {
  c.beginPath();
  c.moveTo(L.cx, L.cy);
  c.arc(L.cx, L.cy, L.R, arcA(L.a0), arcA(L.a1));
  c.closePath();
}

function tickAt(c: Ctx2D, x: number, y: number, a: number, r0: number, r1: number, w: number, col: string) {
  c.lineWidth = w;
  c.strokeStyle = col;
  c.beginPath();
  c.moveTo(x + Math.sin(a) * r0, y - Math.cos(a) * r0);
  c.lineTo(x + Math.sin(a) * r1, y - Math.cos(a) * r1);
  c.stroke();
}

/** Paints the plate into `cv`, a canvas of the backing size, for a stage of W x H CSS px at `dpr`. */
export function paintDial(cv: OffscreenCanvas, L: DialLayout, W: number, H: number, dpr: number, light: boolean) {
  const c = cv.getContext("2d");
  if (!c) return;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const { cx, cy, cv: cov, k, R, z0, span } = L;
  const ink = light ? "#1a1b20" : "#e9c977";
  const inkSoft = light ? "rgba(26,27,32,0.5)" : "rgba(233,201,119,0.5)";
  const red = light ? "#b3261e" : "#e0583f";
  const gr = c.createRadialGradient(cx, cy, L.open ? 0 : cov.half, cx, cy, Math.hypot(W, H));
  if (light) {
    gr.addColorStop(0, "#f1efe9");
    gr.addColorStop(1, "#cfccc4");
  } else {
    gr.addColorStop(0, "#17171b");
    gr.addColorStop(1, "#060607");
  }
  c.fillStyle = gr;
  c.fillRect(0, 0, W, H);
  // Opaline grain on silver, a faint lacquer depth on black.
  const rand = seeded(31337);
  const bright = light ? "rgba(255,255,255,0.5)" : "rgba(255,255,255,0.025)";
  const dark = light ? "rgba(0,0,0,0.045)" : "rgba(0,0,0,0.3)";
  for (let i = 0; i < (W * H) / 40; i++) {
    c.fillStyle = rand() > 0.5 ? bright : dark;
    c.fillRect(rand() * W, rand() * H, 1, 1);
  }

  // The sector: sunk, snailed round the hands' centre, its wall shading the upper left of the floor.
  c.save();
  sectorPath(c, L);
  c.clip();
  c.fillStyle = light ? "#e6e3da" : "#0c0c0f";
  c.fillRect(0, 0, W, H);
  for (let r = L.open ? 5 : cov.side * 0.4; r < R; r += 2.2) {
    c.lineWidth = 0.7;
    c.strokeStyle =
      Math.round(r / 2.2) % 2 ? (light ? "rgba(255,255,255,0.75)" : "rgba(255,255,255,0.055)") : light ? "rgba(0,0,0,0.07)" : "rgba(0,0,0,0.45)";
    c.beginPath();
    c.arc(cx, cy, r, arcA(L.a0), arcA(L.a1));
    c.stroke();
  }
  c.shadowColor = light ? "rgba(40,36,28,0.5)" : "rgba(0,0,0,0.95)";
  c.shadowBlur = 14 * k;
  c.shadowOffsetX = 5 * k * dpr;
  c.shadowOffsetY = 8 * k * dpr;
  c.beginPath();
  c.rect(-50, -50, W + 100, H + 100);
  c.moveTo(cx, cy);
  c.arc(cx, cy, R, arcA(L.a0), arcA(L.a1));
  c.closePath();
  c.fillStyle = "#000";
  c.fill("evenodd");
  c.restore();
  // A polished chamfer round the sector.
  sectorPath(c, L);
  c.lineWidth = 1.6 * k;
  c.strokeStyle = light ? "rgba(255,255,255,0.95)" : "rgba(233,201,119,0.55)";
  c.stroke();
  c.beginPath();
  c.arc(cx, cy, R + 1.6 * k, arcA(L.a0), arcA(L.a1));
  c.lineWidth = 0.8;
  c.strokeStyle = light ? "rgba(0,0,0,0.28)" : "rgba(0,0,0,0.9)";
  c.stroke();

  const at = (a: number, r: number) => {
    const [dx, dy] = dir(a);
    return [cx + dx * r, cy + dy * r];
  };
  const tick = (a: number, r0: number, r1: number, w: number, col: string) => tickAt(c, cx, cy, a, r0, r1, w, col);
  const aOf = (t: number) => z0 + span * (t / TMAX);
  // Seconds track: a railway of fortieths of a second, heavier on the eighths and quarters.
  const rs = R - 44 * k;
  c.lineWidth = 1;
  c.strokeStyle = ink;
  c.beginPath();
  c.arc(cx, cy, rs, arcA(z0), arcA(z0 + span));
  c.stroke();
  c.beginPath();
  c.arc(cx, cy, rs - 8 * k, arcA(z0), arcA(z0 + span));
  c.stroke();
  for (let i = 0; i <= TMAX * 40; i++) {
    const q = i % 10 === 0;
    const e = i % 5 === 0;
    tick(aOf(i / 40), rs, rs - (q ? 17 : e ? 12 : 8) * k, q ? 2.2 * k : e ? 1.2 : 0.7, ink);
  }
  // Pulsometer, one pulsation: where the chrono hand stands a beat after zero is the tempo.
  const rp = R - 33 * k;
  c.lineWidth = 1.1;
  c.strokeStyle = red;
  c.beginPath();
  c.arc(cx, cy, rp, arcA(aOf(60 / 300)), arcA(z0 + span));
  c.stroke();
  for (let b = 40; b <= 300; b += b < 200 ? 10 : 20) tick(aOf(60 / b), rp, rp + 4 * k, 0.9, red);
  c.fillStyle = red;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = `700 ${Math.round(11.5 * k + 2.5)}px Georgia, "Times New Roman", serif`;
  for (const b of BPM) {
    const a = aOf(60 / b);
    tick(a, rp, rp + 6.5 * k, 1.5, red);
    const p = at(a, R - 17 * k);
    c.save();
    c.translate(p[0], p[1]);
    c.rotate(a);
    c.fillText(String(b), 0, 0.5);
    c.restore();
  }
  // Inscriptions along the floor of the sector, read from the zero end.
  const ringText = (str: string, r: number, mid: number, pitch: number) => {
    const s0 = mid - ((str.length - 1) * pitch) / 2;
    for (let i = 0; i < str.length; i++) {
      const a = s0 + i * pitch;
      const p = at(a, r);
      c.save();
      c.translate(p[0], p[1]);
      c.rotate(a);
      c.fillText(str[i], 0, 0);
      c.restore();
    }
  };
  const rText = L.open ? R - 96 * k : Math.max(cov.half + 15 * k, R - 96 * k);
  const mid = z0 + span * 0.5;
  c.fillStyle = inkSoft;
  c.font = `700 ${Math.round(8.5 * k + 2.5)}px Georgia, serif`;
  ringText("RATTRAPANTE", rText, mid, (10.5 * k + 2) / rText);
  c.fillStyle = red;
  c.font = `600 ${Math.round(6 * k + 2.5)}px Georgia, serif`;
  ringText("BASE 1 PULSATION", rText - 15 * k, mid, (6.4 * k + 2) / rText);

  // Banking pins: the zero stop the chrono hand flies back onto, and the top stop.
  const lead = z0 - L.pinZ;
  for (const a of [L.pinZ, z0 + span + lead]) {
    const p = at(a, L.pinR);
    const pr = 3.4 * k;
    circle(c, p[0] + pr * 0.5, p[1] + pr * 0.9, pr * 1.1);
    c.fillStyle = light ? "rgba(0,0,0,0.25)" : "rgba(0,0,0,0.7)";
    c.fill();
    const pg = c.createRadialGradient(p[0] - pr * 0.35, p[1] - pr * 0.35, 0, p[0], p[1], pr);
    pg.addColorStop(0, METAL.steel[3]);
    pg.addColorStop(0.55, METAL.steel[2]);
    pg.addColorStop(1, METAL.steel[1]);
    circle(c, p[0], p[1], pr);
    c.fillStyle = pg;
    c.fill();
    c.lineWidth = 0.6;
    c.strokeStyle = METAL.steel[0];
    c.stroke();
  }

  paintCounters(c, L, light, ink, red);
}

/** The counters: sunk and snailed, each with its own scale. */
function paintCounters(c: Ctx2D, L: DialLayout, light: boolean, ink: string, red: string) {
  for (const q of L.subs) {
    const { x, y, r } = q;
    const sh = c.createRadialGradient(x - r * 0.2, y - r * 0.3, r * 0.75, x, y, r * 1.04);
    sh.addColorStop(0, "rgba(0,0,0,0)");
    sh.addColorStop(1, light ? "rgba(0,0,0,0.14)" : "rgba(0,0,0,0.65)");
    circle(c, x, y, r);
    c.fillStyle = light ? "#ece9e1" : "#0d0d10";
    c.fill();
    for (let j = 2; j < r; j += 1.6) {
      c.lineWidth = 0.6;
      c.strokeStyle =
        j % 3.2 < 1.6 ? (light ? "rgba(255,255,255,0.7)" : "rgba(255,255,255,0.05)") : light ? "rgba(0,0,0,0.06)" : "rgba(0,0,0,0.4)";
      circle(c, x, y, j);
      c.stroke();
    }
    c.fillStyle = sh;
    circle(c, x, y, r);
    c.fill();
    c.lineWidth = 1.2;
    c.strokeStyle = light ? "rgba(255,255,255,0.9)" : "rgba(233,201,119,0.4)";
    c.beginPath();
    c.arc(x, y, r + 1, 0.4, 2.8);
    c.stroke();
    c.strokeStyle = light ? "rgba(0,0,0,0.3)" : "rgba(0,0,0,0.9)";
    c.beginPath();
    c.arc(x, y, r + 1, 3.5, 5.9);
    c.stroke();
    c.fillStyle = ink;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = `600 ${Math.round(clampTo(r * 0.17, 9, 16))}px Georgia, serif`;
    const mark = (a: number, major: boolean) => tickAt(c, x, y, a, r * (major ? 0.78 : 0.86), r * 0.93, major ? 1.6 : 0.7, ink);
    const label = (a: number, str: string, rr = 0.6) => c.fillText(str, x + Math.sin(a) * r * rr, y - Math.cos(a) * r * rr);
    if (q.kind === "count") {
      for (let i = 0; i < 20; i++) mark((i / 20) * TAU, i % 5 === 0);
      for (const [i, str] of [
        [0, "20"],
        [5, "5"],
        [15, "15"],
      ] as const)
        label((i / 20) * TAU, str);
      // The drum window: three numbered drums behind a sunk frame.
      if (q.win) {
        const [wx, wy, ww, wh] = q.win;
        c.fillStyle = light ? "rgba(0,0,0,0.3)" : "rgba(0,0,0,0.9)";
        c.fillRect(wx - 2.5, wy - 2.5, ww + 5, wh + 5);
        c.lineWidth = 1;
        c.strokeStyle = light ? "rgba(255,255,255,0.95)" : "rgba(233,201,119,0.6)";
        c.strokeRect(wx - 3, wy - 3, ww + 6, wh + 6);
      }
    } else if (q.kind === "tick") {
      for (let i = 0; i < 12; i++) mark((i / 12) * TAU, i % 3 === 0);
      for (const [i, str] of [
        [0, "12"],
        [3, "3"],
        [6, "6"],
        [9, "9"],
      ] as const)
        label((i / 12) * TAU, str);
    } else if (q.kind === "foud") {
      for (let i = 0; i < 40; i++) mark((i / 40) * TAU, i % 5 === 0);
      label(0, "1/8");
    } else {
      // Reserve: a retrograde sector from empty at the lower left to full at the lower right.
      for (let i = 0; i <= 20; i++) mark((-0.33 + 0.66 * (i / 20)) * TAU, i % 5 === 0);
      c.lineWidth = 3;
      c.strokeStyle = red;
      c.beginPath();
      c.arc(x, y, r * 0.9, arcA(0.23 * TAU), arcA(0.33 * TAU));
      c.stroke();
      label(-0.33 * TAU, "0", 0.62);
      label(0.33 * TAU, "10", 0.6);
      label(0, "5");
    }
  }
}
