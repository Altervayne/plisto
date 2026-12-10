/*
 * The fly governor, the air brake of the spring motor, seen from straight above like the rest of the box. A sprocket
 * under the disc rim shows its tooth tips in the drive holes and turns a shaft that runs out over the bed; the worm
 * on that shaft meshes with a flat wheel on the fly arbor. The arbor stands end-on to the eye: its two vanes sweep
 * round in the plane of the bed, under a brass cock whose jewel marks the arbor's top pivot. Fast, the vanes smear
 * into a faint brass disc. Everything is flat plates and lying cylinders: heights show only as shadow, cast down and
 * right as everywhere in the box.
 */

// -- Local Imports --
import { LIGHT, TAU, clampTo, jewel, mix, rgb, screw } from "./shapes";

// -- Type Imports --
import type { Governor, MusicLayout } from "./layout";
import type { MusicMotion } from "./motion";
import type { Ctx2D } from "./shapes";

// The radii, as shares of the vane, where the swept disc shows faint streaks, and their colours.
const STREAKS: readonly [number, string][] = [
  [0.42, "255, 236, 190"],
  [0.58, "70, 46, 12"],
  [0.77, "255, 236, 190"],
];

/** Draws the governor at its spot, its fly turned to the motion's fan angle. */
export function drawGovernor(x: Ctx2D, L: MusicLayout, G: Governor, S: MusicMotion, lt: number) {
  const { gx, gy, ux, uy, nx, ny, D, k, Lv } = G;
  const { cx, cy, R } = L;
  const { rot, fan, fanSpeed } = S;
  const P = (a: number, b: number): [number, number] => [gx + ux * a + nx * b, gy + uy * a + ny * b];
  const lx = Math.cos(LIGHT);
  const ly = Math.sin(LIGHT);
  // Parts that stand higher off the bed cast longer shadows.
  const shA = mix(0.5, 0.28, lt);
  const shOff = (hgt: number): [number, number] => [0.5 * hgt * k, 0.87 * hgt * k];
  // A steel cylinder lying from a0 to a1 at offset b: bright toward the lamp, dark on the far flank.
  const rod = (a0: number, a1: number, b: number, hw: number, ox = 0, oy = 0) => {
    const [x0, y0] = P(a0, b);
    const [x1, y1] = P(a1, b);
    x.beginPath();
    x.moveTo(x0 + nx * hw + ox, y0 + ny * hw + oy);
    x.lineTo(x1 + nx * hw + ox, y1 + ny * hw + oy);
    x.lineTo(x1 - nx * hw + ox, y1 - ny * hw + oy);
    x.lineTo(x0 - nx * hw + ox, y0 - ny * hw + oy);
    x.closePath();
  };
  const rodFill = (a: number, b: number, hw: number) => {
    const s = nx * lx + ny * ly >= 0 ? 1 : -1;
    const [mx, my] = P(a, b);
    const g = x.createLinearGradient(mx - nx * hw * s, my - ny * hw * s, mx + nx * hw * s, my + ny * hw * s);
    g.addColorStop(0, "#2b3036");
    g.addColorStop(0.45, "#8c95a0");
    g.addColorStop(0.74, "#f4f7fa");
    g.addColorStop(1, "#79818c");
    return g;
  };
  const brass = (r: number) => {
    const g = x.createLinearGradient(gx + lx * r, gy + ly * r, gx - lx * r, gy - ly * r);
    g.addColorStop(0, "#fbe6a8");
    g.addColorStop(0.22, "#d8b062");
    g.addColorStop(0.55, "#a87c30");
    g.addColorStop(1, "#5a4214");
    return g;
  };
  const blur = clampTo((fanSpeed - 5) / 22, 0, 1);

  // Drive: tooth tips in the rim holes, the shaft out from under the disc, the worm.
  const bw = 22 * k;
  const rw = 18 * k;
  const wl = 17 * k;
  const ww = 5.5 * k;
  const aRim = Math.sqrt(Math.max(0, R * R - bw * bw)) - D;
  const th = Math.atan2(uy, ux) + Math.atan2(bw * (nx * -uy + ny * ux), aRim + D);
  const nh = Math.round((TAU * R) / 26);
  for (let i = 0; i < nh; i++) {
    let da = ((i * TAU) / nh + rot - th) % TAU;
    if (da > Math.PI) da -= TAU;
    if (da < -Math.PI) da += TAU;
    const off = da * (R - 11);
    if (Math.abs(off) > 14 * k) continue;
    const ha = (i * TAU) / nh + rot;
    const rr = R - 11;
    const up = 1 - Math.abs(off) / (14 * k);
    x.save();
    x.translate(cx + Math.cos(ha) * rr, cy + Math.sin(ha) * rr);
    x.rotate(ha);
    x.fillStyle = `rgba(190, 200, 212, ${0.35 + 0.6 * up})`;
    x.fillRect(-2.6 * up - 0.6, -2.2, 5.2 * up + 1.2, 4.4);
    x.fillStyle = `rgba(255, 255, 255, ${0.7 * up})`;
    x.fillRect(-2.6 * up - 0.6, -2.2, 5.2 * up + 1.2, 1);
    x.restore();
  }
  const a0 = aRim;
  const a1 = wl + 14 * k;
  x.fillStyle = `rgba(0, 0, 0, ${shA})`;
  rod(a0, a1, bw, 2.6 * k, ...shOff(3));
  x.fill();
  rod(-wl, wl, bw, ww, ...shOff(4));
  x.fill();
  x.fillStyle = rodFill(0, bw, 2.6 * k);
  rod(a0, a1, bw, 2.6 * k);
  x.fill();
  // The disc rim shades the shaft where it comes out from under it.
  {
    const [sx, sy] = P(a0, bw);
    const [ex, ey] = P(a0 + 16 * k, bw);
    const g = x.createLinearGradient(sx, sy, ex, ey);
    g.addColorStop(0, `rgba(0, 0, 0, ${mix(0.6, 0.35, lt)})`);
    g.addColorStop(1, "rgba(0, 0, 0, 0)");
    x.fillStyle = g;
    rod(a0, a0 + 16 * k, bw, 3 * k);
    x.fill();
  }
  // Wheel on the fly arbor: a flat crossed-out brass wheel, the end of the arbor at its centre.
  {
    const sw = (r: number, n: number) => {
      x.beginPath();
      for (let i = 0; i < n * 2; i++) {
        const q = i % 2 ? r - 2.2 * k : r;
        const an = fan + (i * Math.PI) / n;
        x.lineTo(gx + Math.cos(an) * q, gy + Math.sin(an) * q);
      }
      x.closePath();
    };
    const [sx, sy] = shOff(4);
    x.fillStyle = `rgba(0, 0, 0, ${shA})`;
    x.save();
    x.translate(sx, sy);
    sw(rw, 28);
    x.fill();
    x.restore();
    x.fillStyle = brass(rw);
    sw(rw, 28);
    x.fill();
    x.strokeStyle = "rgba(50, 32, 6, 0.6)";
    x.lineWidth = 0.8;
    x.stroke();
    // Four crossings cut out of the web, the bed showing through.
    x.fillStyle = `rgba(20, 10, 4, ${mix(0.75, 0.45, lt)})`;
    for (let i = 0; i < 4; i++) {
      const an = fan + (i * TAU) / 4 + 0.35;
      x.beginPath();
      x.arc(gx, gy, rw * 0.74, an, an + TAU / 4 - 0.7);
      x.arc(gx, gy, rw * 0.32, an + TAU / 4 - 0.7 - 0.15, an + 0.15, true);
      x.closePath();
      x.fill();
    }
  }
  // Worm: a steel cylinder with its thread seen as slanted ribs creeping along it.
  x.fillStyle = rodFill(0, bw, ww);
  rod(-wl, wl, bw, ww);
  x.fill();
  x.save();
  rod(-wl, wl, bw, ww);
  x.clip();
  const pitch = 4.2 * k;
  const crawl = ((fan / TAU) % 1) * pitch;
  for (let a = -wl - pitch * 2 + crawl; a < wl + pitch; a += pitch) {
    const [p0x, p0y] = P(a, bw - ww);
    const [p1x, p1y] = P(a + pitch * 0.9, bw + ww);
    x.strokeStyle = "rgba(18, 22, 28, 0.75)";
    x.lineWidth = 1.3 * k;
    x.beginPath();
    x.moveTo(p0x, p0y);
    x.lineTo(p1x, p1y);
    x.stroke();
    x.strokeStyle = "rgba(255, 255, 255, 0.45)";
    x.lineWidth = 0.7 * k;
    x.beginPath();
    x.moveTo(p0x + ux * 1.2 * k, p0y + uy * 1.2 * k);
    x.lineTo(p1x + ux * 1.2 * k, p1y + uy * 1.2 * k);
    x.stroke();
  }
  x.restore();
  // Pillow blocks either side of the worm, each held by one blued screw.
  for (const a of [-wl - 6 * k, wl + 9 * k]) {
    const [bx, by] = P(a, bw);
    const hw = 4 * k;
    const hl = 8 * k;
    const blk = (ox: number, oy: number) => {
      x.beginPath();
      const c = [
        [-hw, -hl],
        [hw, -hl],
        [hw, hl],
        [-hw, hl],
      ].map(([p, q]) => [bx + ux * p + nx * q + ox, by + uy * p + ny * q + oy]);
      c.forEach(([px, py], j) => (j ? x.lineTo(px, py) : x.moveTo(px, py)));
      x.closePath();
    };
    x.fillStyle = `rgba(0, 0, 0, ${shA})`;
    blk(...shOff(5));
    x.fill();
    const g = x.createLinearGradient(bx + lx * hl, by + ly * hl, bx - lx * hl, by - ly * hl);
    g.addColorStop(0, "#f6dc98");
    g.addColorStop(0.5, "#b98c3c");
    g.addColorStop(1, "#6a4e1a");
    x.fillStyle = g;
    blk(0, 0);
    x.fill();
    x.strokeStyle = "rgba(50, 32, 6, 0.6)";
    x.lineWidth = 0.8;
    x.stroke();
    screw(x, bx + nx * 5 * k, by + ny * 5 * k, 2.4 * k, 0.9 + a, true);
  }

  // The fly: two vanes on the arbor, sweeping in the plane of the bed.
  const hub = 6 * k;
  const vw = 11 * k;
  const vane = (an: number, alpha: number, ox = 0, oy = 0, shade = false) => {
    const c = Math.cos(an);
    const s = Math.sin(an);
    const px = -s;
    const py = c;
    x.beginPath();
    x.moveTo(gx + c * hub + (px * vw) / 2 + ox, gy + s * hub + (py * vw) / 2 + oy);
    x.lineTo(gx + c * Lv + (px * vw) / 2 + ox, gy + s * Lv + (py * vw) / 2 + oy);
    x.lineTo(gx + c * Lv - (px * vw) / 2 + ox, gy + s * Lv - (py * vw) / 2 + oy);
    x.lineTo(gx + c * hub - (px * vw) / 2 + ox, gy + s * hub - (py * vw) / 2 + oy);
    x.closePath();
    if (shade) {
      x.fillStyle = `rgba(0, 0, 0, ${shA * alpha})`;
      x.fill();
      return;
    }
    // The vane is pitched a little: its face brightens as it turns toward the lamp.
    const face = 0.5 + 0.5 * Math.cos(an - LIGHT - Math.PI / 2);
    const hi = mix(0.62, 1.05, face);
    const g = x.createLinearGradient(gx + (px * vw) / 2, gy + (py * vw) / 2, gx - (px * vw) / 2, gy - (py * vw) / 2);
    g.addColorStop(0, rgb([255 * hi, 236 * hi, 172 * hi], alpha));
    g.addColorStop(0.35, rgb([214 * hi, 172 * hi, 92 * hi], alpha));
    g.addColorStop(1, rgb([118 * hi, 84 * hi, 28 * hi], alpha));
    x.fillStyle = g;
    x.fill();
    x.strokeStyle = `rgba(50, 32, 6, ${0.65 * alpha})`;
    x.lineWidth = 0.8;
    x.stroke();
  };
  // One frame of exposure: the vanes smear over the angle they sweep in it.
  const sweep = Math.min(Math.PI, fanSpeed / 14);
  const ng = Math.max(1, Math.ceil(sweep / 0.09));
  const va = (1 - 0.8 * blur) * (ng > 1 ? 1.8 / ng : 1);
  const [vsx, vsy] = shOff(9);
  for (let j = 0; j < ng; j++) for (const b of [0, Math.PI]) vane(fan - (sweep * j) / ng + b, Math.min(1, va * 1.4), vsx, vsy, true);
  if (blur > 0.02) {
    // The swept disc: a faint brass annulus with the vane ends drawn round as a bright rim.
    const g = x.createRadialGradient(gx, gy, hub, gx, gy, Lv);
    g.addColorStop(0, `rgba(178, 132, 56, ${0.7 * blur})`);
    g.addColorStop(0.85, `rgba(226, 186, 108, ${0.6 * blur})`);
    g.addColorStop(1, `rgba(132, 92, 30, ${0.7 * blur})`);
    x.fillStyle = `rgba(0, 0, 0, ${shA * 0.6 * blur})`;
    x.beginPath();
    x.arc(gx + vsx, gy + vsy, Lv, 0, TAU);
    x.fill();
    x.fillStyle = g;
    x.beginPath();
    x.arc(gx, gy, Lv, 0, TAU);
    x.arc(gx, gy, hub, 0, TAU, true);
    x.fill("evenodd");
    // The lamp catches the spinning disc in a band on its near side, as it lies on the punched disc.
    const cg = x.createConicGradient(LIGHT, gx, gy);
    cg.addColorStop(0, `rgba(255, 246, 214, ${0.55 * blur})`);
    cg.addColorStop(0.12, "rgba(255, 246, 214, 0)");
    cg.addColorStop(0.88, "rgba(255, 246, 214, 0)");
    cg.addColorStop(1, `rgba(255, 246, 214, ${0.55 * blur})`);
    x.fillStyle = cg;
    x.beginPath();
    x.arc(gx, gy, Lv, 0, TAU);
    x.arc(gx, gy, hub, 0, TAU, true);
    x.fill("evenodd");
    x.strokeStyle = `rgba(255, 236, 190, ${0.6 * blur})`;
    x.lineWidth = 1.2 * k;
    x.beginPath();
    x.arc(gx, gy, Lv - 0.6 * k, 0, TAU);
    x.stroke();
    x.strokeStyle = `rgba(60, 40, 10, ${0.55 * blur})`;
    x.lineWidth = 1;
    x.beginPath();
    x.arc(gx, gy, Lv + 0.5, 0, TAU);
    x.stroke();
    // Faint streaks where the vane edges and folds trace their circles.
    for (const [q, c] of STREAKS) {
      x.strokeStyle = `rgba(${c}, ${0.3 * blur})`;
      x.lineWidth = 0.8 * k;
      x.beginPath();
      x.arc(gx, gy, Lv * q, 0, TAU);
      x.stroke();
    }
  }
  for (let j = ng - 1; j >= 0; j--) for (const b of [0, Math.PI]) vane(fan - (sweep * j) / ng + b, Math.min(1, va * (j === 0 ? 1.6 : 1)));

  // The cock: a brass arm from a foot screwed to the bed out over the fly to the top pivot.
  const fa = -(Lv + 15 * k);
  const fr = 11 * k;
  const br = 10 * k;
  const [fx, fy] = P(0, fa);
  const cockPath = (ox: number, oy: number) => {
    const bx = gx + ox;
    const by = gy + oy;
    const qx = fx + ox;
    const qy = fy + oy;
    x.beginPath();
    x.arc(qx, qy, fr, 0, TAU);
    x.moveTo(qx + ux * fr * 0.7, qy + uy * fr * 0.7);
    x.lineTo(bx + ux * br * 0.55, by + uy * br * 0.55);
    x.lineTo(bx - ux * br * 0.55, by - uy * br * 0.55);
    x.lineTo(qx - ux * fr * 0.7, qy - uy * fr * 0.7);
    x.closePath();
    x.moveTo(bx + br, by);
    x.arc(bx, by, br, 0, TAU);
  };
  x.fillStyle = `rgba(0, 0, 0, ${shA})`;
  cockPath(...shOff(13));
  x.fill("nonzero");
  // Outline first, so the plate's own fill hides where the three outlines cross inside it.
  x.strokeStyle = "rgba(46, 28, 6, 0.8)";
  x.lineWidth = 1.8;
  cockPath(0, 0);
  x.stroke();
  // Bevel: the edge facing the lamp lit, the far edge dark, the face polished brass between them.
  const e = 1.3 * k;
  x.save();
  cockPath(0, 0);
  x.clip("nonzero");
  x.fillStyle = "#5a3f12";
  x.fillRect(gx - 2 * Lv, gy - 2 * Lv, 4 * Lv, 4 * Lv);
  x.fillStyle = "#fff0c4";
  cockPath(lx * e, ly * e);
  x.fill("nonzero");
  cockPath(-lx * e, -ly * e);
  x.clip("nonzero");
  x.fillStyle = brass(Lv + 30 * k);
  cockPath(lx * e, ly * e);
  x.fill("nonzero");
  x.restore();
  // Lathe rings on the boss, like the disc's.
  x.lineWidth = 0.6;
  for (let i = 0, r = 3; r < br - 1.5; i++, r += 1.4 * k) {
    x.strokeStyle = i % 2 ? "rgba(60, 40, 10, 0.22)" : "rgba(255, 240, 200, 0.3)";
    x.beginPath();
    x.arc(gx, gy, r, 0, TAU);
    x.stroke();
  }
  screw(x, fx + ux * fr * 0.42, fy + uy * fr * 0.42, 3.2 * k, 0.4, true);
  screw(x, fx - ux * fr * 0.42, fy - uy * fr * 0.42, 3.2 * k, 2.0, true);
  jewel(x, gx, gy, 3.4 * k);
}
