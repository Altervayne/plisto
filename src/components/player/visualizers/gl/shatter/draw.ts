/*
 * The drawing of Shatter: the board-formed wall, the cast recess with the rebar mesh the open seams show, and each
 * sawn piece with its cast shadow, its shaded sawn faces and the cover printed on its face. One light from the
 * upper left, so shadows fall down and to the right and the faces turned that way are the dark ones.
 */

// -- Local Imports --
import { LIFT_MAX, SINK_MAX } from "./blow";
import { TAU, clamp, concrete, mixRgb, offscreen, rgb, rng, tones } from "../shared/concrete";

// -- Type Imports --
import type { Ctx2D, Scratch } from "../shared/concrete";
import type { Home } from "../shared/coverPlay";
import type { Piece, Pt } from "./blow";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** The wall behind the panel, at the stage size. */
export function buildWall(scratch: Scratch, W: number, H: number, dpr: number, light: boolean): OffscreenCanvas {
  const [cv, x] = offscreen(scratch, W, H, dpr);
  concrete(x, 0, 0, W, H, { base: tones(light).face, seed: 7, dir: "h", board: 16, light, k: 0.9, ties: 64, stains: 0.7 });
  return cv;
}

/** The broken section of the cast: grey paste with aggregate, the face a sawn or snapped edge shows. */
export function buildGrit(scratch: Scratch, c: Ctx2D, light: boolean): CanvasPattern | null {
  const [cv, x] = offscreen(scratch, 48, 48, 1);
  const t = tones(light);
  const r = rng(3);
  x.fillStyle = rgb(t.shade);
  x.fillRect(0, 0, 48, 48);
  for (let i = 0; i < 70; i++) {
    const tone = mixRgb(t.deep, t.lit, 0.2 + 0.7 * r());
    x.fillStyle = rgb(tone, 0.85);
    x.beginPath();
    x.ellipse(r() * 48, r() * 48, 0.6 + r() * 2.2, 0.5 + r() * 1.6, r() * 3, 0, TAU);
    x.fill();
  }
  return c.createPattern(cv, "repeat");
}

/** The recess floor under the panel: its dark floor, the rebar mesh the panel was cast on, rust bled from it. */
export function drawMesh(c: Ctx2D, hm: Home, light: boolean) {
  const t = tones(light);
  c.save();
  c.beginPath();
  c.roundRect(hm.x, hm.y, hm.w, hm.h, hm.rad);
  c.clip();
  c.fillStyle = rgb(t.deep);
  c.fillRect(hm.x, hm.y, hm.w, hm.h);
  const bar = Math.max(1.5, hm.w * 0.012);
  const step = hm.w / 7;
  for (let i = 1; i < 7; i++) {
    for (const vert of [false, true]) {
      const o = i * step + (vert ? 0.3 : -0.2) * step * 0.2;
      const [x0, y0, w0, h0] = vert ? [hm.x + o - bar / 2, hm.y, bar, hm.h] : [hm.x, hm.y + o - bar / 2, hm.w, bar];
      c.fillStyle = "rgba(0, 0, 0, 0.6)";
      c.fillRect(x0 + bar * 0.8, y0 + bar * 0.8, w0, h0);
      c.fillStyle = light ? "rgb(86, 78, 70)" : "rgb(52, 46, 41)";
      c.fillRect(x0, y0, w0, h0);
      c.fillStyle = light ? "rgba(170, 160, 150, 0.6)" : "rgba(120, 110, 100, 0.4)";
      if (vert) c.fillRect(x0, y0, bar * 0.35, h0);
      else c.fillRect(x0, y0, w0, bar * 0.35);
    }
  }
  const rr = rng(5);
  for (let i = 0; i < 9; i++) {
    const gx = hm.x + (1 + ((rr() * 6) | 0)) * step;
    const gy = hm.y + rr() * hm.h;
    const len = hm.h * (0.08 + rr() * 0.2);
    const g = c.createLinearGradient(0, gy, 0, gy + len);
    g.addColorStop(0, "rgba(110, 70, 40, 0.35)");
    g.addColorStop(1, "rgba(110, 70, 40, 0)");
    c.fillStyle = g;
    c.fillRect(gx - bar, gy, bar * 2.2, len);
  }
  c.restore();
}

// The grid the panel's layer is sized to, so a moving piece does not resize it on every frame.
const REACH_STEP = 64;

/** The css rect the panel paints this frame: the recess, every piece where it stands and the shadow it throws. */
export function panelReach(pieces: Piece[], hm: Home, dpr: number): VisRect {
  let x0 = hm.x - 16;
  let y0 = hm.y - 16;
  let x1 = hm.x + hm.w + 16;
  let y1 = hm.y + hm.h + 16;
  for (const p of pieces) {
    const lift = clamp(p.z, 0, LIFT_MAX);
    // The shadow's offset and three sigmas of its blur, which is in backing pixels.
    const soft = (3 * (2 + 9 * lift)) / dpr + 4;
    for (const [x, y] of corners(p, hm, 1 + 0.07 * lift)) {
      x0 = Math.min(x0, x - soft);
      y0 = Math.min(y0, y - soft);
      x1 = Math.max(x1, x + 4 + 26 * lift + soft);
      y1 = Math.max(y1, y + 5 + 34 * lift + soft);
    }
  }
  x0 = Math.floor(x0 / REACH_STEP) * REACH_STEP;
  y0 = Math.floor(y0 / REACH_STEP) * REACH_STEP;
  return [x0, y0, Math.ceil(x1 / REACH_STEP) * REACH_STEP - x0, Math.ceil(y1 / REACH_STEP) * REACH_STEP - y0];
}

/** Screen-space corners of a piece: offset, turned about its centroid, scaled by its height off the wall. */
function corners(p: Piece, hm: Home, sc: number): Pt[] {
  const ca = Math.cos(p.a);
  const sa = Math.sin(p.a);
  const ox = hm.x + p.cx * hm.w + p.x;
  const oy = hm.y + p.cy * hm.h + p.y;
  return p.poly.map((q): Pt => {
    const lx = (q[0] - p.cx) * hm.w * sc;
    const ly = (q[1] - p.cy) * hm.h * sc;
    return [ox + lx * ca - ly * sa, oy + lx * sa + ly * ca];
  });
}

function trace(c: Ctx2D, pts: Pt[], ox = 0, oy = 0) {
  c.beginPath();
  pts.forEach((q, i) => (i ? c.lineTo(q[0] + ox, q[1] + oy) : c.moveTo(q[0] + ox, q[1] + oy)));
  c.closePath();
}

/** The chipped arrises of a piece, in panel px: the print broken off to the paste, a notch shaded on its near side. */
function drawChips(c: Ctx2D, p: Piece, hm: Home, grit: CanvasPattern | string, light: boolean) {
  for (const ch of p.chips) {
    const u = p.poly[ch.e];
    const v = p.poly[(ch.e + 1) % p.poly.length];
    const mx = (u[0] + (v[0] - u[0]) * ch.s) * hm.w;
    const my = (u[1] + (v[1] - u[1]) * ch.s) * hm.h;
    const ex = (v[0] - u[0]) * hm.w;
    const ey = (v[1] - u[1]) * hm.h;
    const el = Math.hypot(ex, ey) || 1;
    const tx = ex / el;
    const ty = ey / el;
    const ix = p.cx * hm.w - mx;
    const iy = p.cy * hm.h - my;
    const il = Math.hypot(ix, iy) || 1;
    const s = ch.size;
    const pts: Pt[] = [
      [mx - tx * s, my - ty * s],
      [mx + tx * s * (0.6 + ch.skew), my + ty * s * (0.6 + ch.skew)],
      [mx + (ix / il) * s * 0.9, my + (iy / il) * s * 0.9],
    ];
    trace(c, pts);
    c.fillStyle = grit;
    c.fill();
    c.fillStyle = "rgba(0, 0, 0, 0.18)";
    c.fill();
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(pts[1][0], pts[1][1]);
    c.lineTo(pts[2][0], pts[2][1]);
    c.strokeStyle = light ? "rgba(255, 255, 255, 0.55)" : "rgba(255, 255, 255, 0.28)";
    c.stroke();
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    c.lineTo(pts[2][0], pts[2][1]);
    c.strokeStyle = "rgba(0, 0, 0, 0.5)";
    c.stroke();
  }
}

/**
 * Draws the pieces, sunk ones first and then by height, so a lifted slab passes over the ones still seated. `cover`
 * is the upright cover; the wall's pores show through its print. `wall` is at the stage size times `dpr`.
 */
export function drawPieces(c: Ctx2D, pieces: Piece[], hm: Home, cover: OffscreenCanvas, wall: OffscreenCanvas, dpr: number, grit: CanvasPattern | string, light: boolean) {
  const order = pieces.slice().sort((a, b) => a.z + Math.hypot(a.x, a.y) * 0.002 - (b.z + Math.hypot(b.x, b.y) * 0.002));
  for (const p of order) {
    const lift = clamp(p.z, 0, LIFT_MAX);
    const sink = clamp(-p.z, 0, SINK_MAX);
    const sc = 1 + 0.07 * lift - 0.06 * sink;
    const pts = corners(p, hm, sc);
    // Cast shadow, longer and softer as the piece leaves the wall.
    if (lift > 0.01 || Math.hypot(p.x, p.y) > 1) {
      c.save();
      c.filter = `blur(${2 + 9 * lift}px)`;
      trace(c, pts, 4 + 26 * lift, 5 + 34 * lift);
      c.fillStyle = `rgba(0, 0, 0, ${(light ? 0.4 : 0.65) * (0.5 + 0.5 * Math.min(1, lift + 0.3))})`;
      c.fill();
      c.restore();
    }
    // The sawn faces turned down and right, a quad per edge. The panel is a hand thick: the face never grows past it.
    const th = 2 + 13 * Math.min(1, lift);
    if (lift > 0.02) {
      let area2 = 0;
      for (let j = 0; j < pts.length; j++) {
        const w = pts[(j + 1) % pts.length];
        area2 += pts[j][0] * w[1] - w[0] * pts[j][1];
      }
      for (let i = 0; i < pts.length; i++) {
        const u = pts[i];
        const v = pts[(i + 1) % pts.length];
        const nx = v[1] - u[1];
        const ny = -(v[0] - u[0]);
        if ((nx + ny) * (area2 > 0 ? 1 : -1) <= 0) continue;
        c.beginPath();
        c.moveTo(u[0], u[1]);
        c.lineTo(v[0], v[1]);
        c.lineTo(v[0] + th, v[1] + th * 1.1);
        c.lineTo(u[0] + th, u[1] + th * 1.1);
        c.closePath();
        c.fillStyle = grit;
        c.fill();
        // The face turned down is darker than the one turned right.
        const down = Math.abs(ny) / (Math.hypot(nx, ny) || 1);
        c.fillStyle = `rgba(0, 0, 0, ${0.15 + 0.35 * down})`;
        c.fill();
      }
    }
    // The face: the cover printed on the concrete, rounded at the tile's corners as the panel was cast.
    c.save();
    trace(c, pts);
    c.clip();
    c.translate(hm.x + p.cx * hm.w + p.x, hm.y + p.cy * hm.h + p.y);
    c.rotate(p.a);
    c.scale(sc, sc);
    c.translate(-p.cx * hm.w, -p.cy * hm.h);
    c.beginPath();
    c.roundRect(0, 0, hm.w, hm.h, hm.rad);
    c.clip();
    c.drawImage(cover, 0, 0, hm.w, hm.h);
    c.globalAlpha = light ? 0.22 : 0.3;
    c.drawImage(wall, hm.x * dpr, hm.y * dpr, hm.w * dpr, hm.h * dpr, 0, 0, hm.w, hm.h);
    c.globalAlpha = 1;
    drawChips(c, p, hm, grit, light);
    // A sunk piece sits in the shadow of its neighbours.
    if (sink > 0) {
      c.fillStyle = `rgba(0, 0, 0, ${0.9 * sink})`;
      c.fillRect(0, 0, hm.w, hm.h);
    }
    c.restore();
    // The sawn arris: dark on the seam, a lit hair on the upper left once the piece stands proud.
    trace(c, pts);
    c.lineWidth = 1;
    c.strokeStyle = `rgba(0, 0, 0, ${0.4 + 0.3 * Math.min(1, lift)})`;
    c.stroke();
    if (lift > 0.05) {
      trace(c, pts, -0.6, -0.6);
      c.strokeStyle = `rgba(255, 255, 255, ${(light ? 0.35 : 0.14) * Math.min(1, lift * 2)})`;
      c.stroke();
    }
  }
}
