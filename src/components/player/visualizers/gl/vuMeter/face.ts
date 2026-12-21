/*
 * The VU meter's printed face: cream paper by day, black by night with the scale printed in the cover's first ink,
 * warmed by two lamps in the top bezel. The over zone is a thick band in that ink, the percent scale runs inside the
 * arc, and the badge carries the cover above the meter's type line.
 */

// -- Local Imports --
import { MAJOR_DB, scalePos } from "./geometry";
import { brushedPlate, coverImage, deviceBody, dropShadow, heat, screwHead } from "../shared/analog";
import { mix, rgba } from "../shared/lines";

// -- Type Imports --
import type { VuGeometry } from "./geometry";
import type { AnalogFrame, Scratch } from "../shared/analog";
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";

export interface VuFace {
  c: LineCtx;
  st: MockStage;
  F: AnalogFrame;
  g: VuGeometry;
  ink: MockRgb[];
  glow: number;
  // The print colour and its alpha: the face's ink, brighter at night as the lamps warm.
  print: MockRgb;
  pa: number;
  // The angle of a scale position 0..1.
  ang: (u: number) => number;
  // The two bezel lamps, above the stage.
  lamps: [number, number][];
}

/** The face, then the two bezel lamps pooling down it. */
export function drawFace(v: VuFace) {
  const { c, st, F, glow } = v;
  const day = st.light === 1;
  c.fillStyle = rgba(mix([14, 13, 12], [238, 228, 200], st.light));
  c.fillRect(F.x0, 0, F.w, st.h);
  const warm = heat(0.62 + 0.3 * glow);
  for (const [lx, ly] of v.lamps) {
    const g = c.createRadialGradient(lx, ly, 0, lx, ly, F.floor * 0.95);
    if (day) {
      g.addColorStop(0, rgba([255, 246, 220], 0.35 + 0.25 * glow));
      g.addColorStop(1, "rgba(255,246,220,0)");
    } else {
      g.addColorStop(0, rgba(warm, 0.08 + 0.2 * glow));
      g.addColorStop(0.5, rgba(warm, 0.03 + 0.06 * glow));
      g.addColorStop(1, rgba(warm, 0));
    }
    c.save();
    c.globalCompositeOperation = day ? "source-over" : "lighter";
    c.fillStyle = g;
    c.fillRect(F.x0, 0, F.w, st.h);
    c.restore();
  }
  if (day) {
    const g = c.createLinearGradient(0, 0, 0, F.floor);
    g.addColorStop(0, "rgba(120,96,50,0)");
    g.addColorStop(1, "rgba(120,96,50,0.16)");
    c.fillStyle = g;
    c.fillRect(F.x0, 0, F.w, st.h);
  }
}

/** An applied badge: a brushed bezel held by two screws, the cover on its enamel, the type line under it. */
export function drawBadge(v: VuFace, cover: ImageBitmap | null, scratch: Scratch) {
  const { c, st, g, print, pa } = v;
  if (!g.plate) return;
  const [qx, qy, s] = g.plate;
  const m = deviceBody(st).metal;
  const e = 6;
  const outline = () => {
    c.beginPath();
    c.roundRect(qx - e, qy - e, s + e * 2, s + e * 2, 5);
  };
  dropShadow(
    c,
    st,
    () => {
      c.fillStyle = rgba(m);
      outline();
      c.fill();
    },
    6,
    3,
  );
  c.save();
  outline();
  c.clip();
  c.drawImage(brushedPlate(scratch, s + e * 2, s + e * 2, m, 5), qx - e, qy - e);
  c.restore();
  coverImage(c, cover, qx, qy, s, s, 1, 2);
  screwHead(c, qx + s / 2, qy - e / 2 - 0.5, 2.2, m, 0.3);
  screwHead(c, qx + s / 2, qy + s + e / 2 + 0.5, 2.2, m, 1.2);
  c.fillStyle = rgba(print, pa);
  c.textAlign = "center";
  c.textBaseline = "top";
  c.font = "700 30px Georgia, serif";
  c.fillText("VU", qx + s / 2, qy + s + 16);
  c.font = '600 9px "Segoe UI", sans-serif';
  c.fillText("VOLUME UNITS", qx + s / 2, qy + s + 50);
  c.textAlign = "start";
  c.textBaseline = "alphabetic";
}

/** The arc with its over zone, the ticks and figures, and the percent scale inside. */
export function drawScale(v: VuFace) {
  const { c, st, g, ink, print, pa, ang } = v;
  const { px, py, scaleR } = g;
  const day = st.light === 1;
  const zero = scalePos(0);
  c.lineCap = "butt";
  c.strokeStyle = rgba(print, pa);
  c.lineWidth = 2;
  c.beginPath();
  c.arc(px, py, scaleR, ang(0), ang(zero));
  c.stroke();
  c.strokeStyle = rgba(day ? ink[0] : mix(ink[0], [255, 200, 120], 0.3), day ? 0.95 : pa);
  c.lineWidth = 10;
  c.beginPath();
  c.arc(px, py, scaleR + 5, ang(zero), ang(1));
  c.stroke();
  c.textAlign = "center";
  c.textBaseline = "middle";
  for (let db = -20; db <= 3; db += 1) {
    if (db < -10 && db % 5 !== 0) continue;
    const a = ang(scalePos(db));
    const major = MAJOR_DB.includes(db);
    const r0 = scaleR - (major ? 24 : 13);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const col = db > 0 && day ? ink[0] : print;
    c.strokeStyle = rgba(col, pa);
    c.lineWidth = major ? 2.4 : 1.4;
    c.beginPath();
    c.moveTo(px + ca * r0, py + sa * r0);
    c.lineTo(px + ca * scaleR, py + sa * scaleR);
    c.stroke();
    if (major) {
      c.save();
      c.translate(px + ca * (scaleR + 30), py + sa * (scaleR + 30));
      c.rotate(a + Math.PI / 2);
      c.fillStyle = rgba(col, pa);
      c.font = '600 20px "Segoe UI", sans-serif';
      c.fillText(db > 0 ? `+${db}` : String(Math.abs(db)), 0, 0);
      c.restore();
    }
  }
  const r = scaleR - 52;
  c.strokeStyle = rgba(print, pa * 0.6);
  c.lineWidth = 1;
  c.beginPath();
  c.arc(px, py, r, ang(0), ang(zero));
  c.stroke();
  for (let k = 0; k <= 10; k++) {
    const a = ang((k / 10) * zero);
    const len = k % 5 ? 5 : 10;
    c.beginPath();
    c.moveTo(px + Math.cos(a) * r, py + Math.sin(a) * r);
    c.lineTo(px + Math.cos(a) * (r - len), py + Math.sin(a) * (r - len));
    c.stroke();
  }
  c.textAlign = "start";
  c.textBaseline = "alphabetic";
}
