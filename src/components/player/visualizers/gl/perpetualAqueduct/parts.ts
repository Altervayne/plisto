/*
 * Painters for the Perpetual Aqueduct's parts, in iso units under the structure's transform: walls with their
 * wear, the trough and its running water, the towers and their open storeys, the crowns, the brass star,
 * figures, lanterns, gates and the paper boats.
 */

// -- Local Imports --
import { C30, P, clamp, col, mix, mul } from "./iso";

// -- Type Imports --
import type { Box, Look, Rgb } from "./iso";
import type { Blob, Vine, Wall } from "./masonry";
import type { Sim, Float } from "./reactions";
import type { Crown, Figure, Gate, Lantern, Leg, Seg, Storey, Structure, Tower, Win } from "./structure";

type Ctx = OffscreenCanvasRenderingContext2D;
type V3 = [number, number, number];

// The stellated octahedron: two tetrahedra through the corners of a cube.
const STAR_V: V3[] = [
  [1, 1, 1],
  [1, -1, -1],
  [-1, 1, -1],
  [-1, -1, 1],
  [-1, -1, -1],
  [-1, 1, 1],
  [1, -1, 1],
  [1, 1, -1],
];
const STAR_F: V3[] = [
  [0, 1, 2],
  [0, 3, 1],
  [0, 2, 3],
  [1, 3, 2],
  [4, 5, 6],
  [4, 7, 5],
  [4, 6, 7],
  [5, 7, 6],
];

export type Parts = ReturnType<typeof createParts>;

export function createParts(x: Ctx, st: Structure, sim: Sim) {
  function faceFill(path: Path2D, y0: number, y1: number, c: Rgb, fog: Rgb, fade: number, rule: CanvasFillRule = "nonzero") {
    const g = x.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, col(c));
    g.addColorStop(1, col(mix(c, fog, fade)));
    x.fillStyle = g;
    x.fill(path, rule);
  }
  function drawBox(bx: Box, cT: Rgb, cL: Rgb, cR: Rgb, fog: Rgb, fade: number) {
    faceFill(bx.left, bx.y0, bx.y1, cL, fog, fade);
    faceFill(bx.right, bx.y0, bx.y1, cR, fog, fade);
    x.fillStyle = col(cT);
    x.fill(bx.top);
  }
  function blobs(list: Blob[], c: string, k = 1) {
    x.fillStyle = c;
    x.beginPath();
    for (const m of list) {
      x.moveTo(m[0] + m[2] * k, m[1]);
      x.arc(m[0], m[1], m[2] * k, 0, 7);
    }
    x.fill();
  }
  function vinesOf(vines: Vine[], S: Look) {
    x.strokeStyle = S.vineC;
    x.lineWidth = 0.014;
    x.lineCap = "round";
    for (const v of vines) {
      const sway = Math.sin(S.t * 0.6 + v.ph) * 0.03;
      x.beginPath();
      x.moveTo(v.x, v.y);
      x.quadraticCurveTo(v.x, v.y + v.len * 0.6, v.x + sway, v.y + v.len);
      x.stroke();
    }
    x.fillStyle = S.mossC;
    x.beginPath();
    for (const v of vines) {
      const sway = Math.sin(S.t * 0.6 + v.ph) * 0.03;
      for (const [u, off, rr] of v.leaves) {
        const px = v.x + sway * u * u + off;
        const py = v.y + v.len * u;
        x.moveTo(px + rr, py);
        x.ellipse(px, py, rr, rr * 0.7, 0.5, 0, 7);
      }
    }
    x.fill();
  }

  /** A wall with openings: the arcade or a bridge span. lite draws the plain wall only, for the mirror image. */
  function drawWall(A: Wall, lit: boolean, S: Look, fd: number, lite = false) {
    const F = A.F;
    const base = S.fog(lit ? S.sL : S.sR, fd);
    x.save();
    x.clip(A.outline);
    x.fillStyle = col(S.fog(S.sIn, fd * 0.7));
    x.fill(A.inner, "evenodd");
    x.restore();
    faceFill(A.wall, A.y0, A.y1, base, S.fogC, 0.3 + 0.2 * fd, "evenodd");
    x.save();
    x.clip(A.wall, "evenodd");
    x.fillStyle = col(mul(base, 0.82));
    x.fill(A.recess);
    if (!lite) {
      // Wet streaks under the leaks, with a thin line of lime down each.
      for (const s of A.streaks) {
        const p0 = F.at(s[0], 0.05);
        const p1 = F.at(s[0], s[1]);
        const w = s[2] * F.len * 0.5;
        const g = x.createLinearGradient(0, p0[1], 0, p1[1]);
        g.addColorStop(0, col(S.wet, 0.55 * (1 - fd)));
        g.addColorStop(1, col(S.wet, 0));
        x.fillStyle = g;
        x.beginPath();
        x.moveTo(p0[0] - w * C30, p0[1]);
        x.lineTo(p0[0] + w * C30, p0[1]);
        x.lineTo(p1[0] + w * 0.4, p1[1]);
        x.lineTo(p1[0] - w * 0.4, p1[1]);
        x.closePath();
        x.fill();
        x.strokeStyle = col(S.lime, 0.35 * (1 - fd));
        x.lineWidth = 0.012;
        x.beginPath();
        x.moveTo(p0[0], p0[1]);
        x.lineTo(p1[0] + 0.01, p1[1] - s[1] * 0.25);
        x.stroke();
      }
    }
    x.strokeStyle = S.lineC;
    x.lineWidth = 0.011;
    x.stroke(A.courses);
    x.strokeStyle = S.lineD;
    x.lineWidth = 0.014;
    x.stroke(A.vous);
    x.fillStyle = col(mul(base, 0.62));
    x.fill(A.chips);
    if (A.patch) {
      x.fillStyle = col(S.fog(S.brick, fd));
      x.fill(A.patch.p);
      x.strokeStyle = col(mul(S.brick, 0.6), 0.7);
      x.lineWidth = 0.008;
      x.stroke(A.patch.grid);
    }
    if (!lite) {
      blobs(A.moss, S.mossC, S.mossK);
      // Water light thrown up by the bass.
      if (S.bassE > 0.02) {
        x.globalCompositeOperation = S.L > 0.5 ? "source-over" : "lighter";
        x.strokeStyle = col(mix(S.wBase, [255, 255, 255], 0.6), (0.04 + 0.22 * S.bassE) * (1 - 0.4 * S.L) * (1 - fd));
        x.lineWidth = 0.014;
        x.setLineDash([0.07, 0.16]);
        const n = Math.max(2, Math.round((A.y1 - A.y0) * 2.2));
        const dx = (A.x1 - A.x0 + 0.2) / 30;
        for (let i = 0; i < n; i++) {
          const y = A.y0 + ((A.y1 - A.y0) * (i + 0.5)) / n;
          x.beginPath();
          for (let k = 0; k <= 30; k++) {
            const xx = A.x0 - 0.1 + k * dx;
            const yy = y + 0.03 * Math.sin(xx * 5 + S.t * 2.2 + i * 1.7) + 0.018 * Math.sin(xx * 11 - S.t * 3.1 + i);
            if (k) x.lineTo(xx, yy);
            else x.moveTo(xx, yy);
          }
          x.stroke();
        }
        x.setLineDash([]);
        x.globalCompositeOperation = "source-over";
      }
    }
    x.restore();
    // String courses stand proud: lit top, shadow line under.
    x.fillStyle = col(mix(base, S.sTop, 0.45));
    x.fill(A.bands);
    x.strokeStyle = col([0, 0, 0], 0.18 * (1 - fd));
    x.lineWidth = 0.012;
    x.stroke(A.bands);
    if (lite) return;
    vinesOf(A.vines, S);
  }
  /** One half of a span: the start half lies behind the leg before it, the end half in front of the tower it meets. */
  function drawSpan(g: Leg, end: boolean, S: Look) {
    x.save();
    const clip = end ? g.arc.clipE : g.arc.clipS;
    if (clip) x.clip(clip);
    drawWall(g.arc, g.lit, S, 0.07);
    x.restore();
    if (!end) drawBand(g, g.A, S, 0.06);
  }
  function drawBand(g: Leg, sg: Seg, S: Look, fd: number) {
    x.fillStyle = col(S.fog(g.lit ? S.sL : S.sR, fd));
    x.fill(sg.band);
    x.strokeStyle = S.lineC;
    x.lineWidth = 0.011;
    x.stroke(sg.band);
  }

  /** Still or running water inside a clip: the glow, five lanes of foam dashes, the surges. */
  function drawWater(path: Path2D, S: Look) {
    const centre = st.LANES[2].path;
    x.fillStyle = col(S.wCol);
    x.fill(path);
    x.save();
    x.clip(path);
    if (S.L < 0.98) {
      x.globalCompositeOperation = "lighter";
      x.strokeStyle = col(S.wBase, (0.05 + 0.22 * S.loud + 0.1 * S.floodE) * (1 - S.L));
      x.lineWidth = 0.3;
      x.stroke(centre);
      x.globalCompositeOperation = "source-over";
    }
    x.lineCap = "round";
    x.lineWidth = 0.022 + 0.014 * S.floodE;
    x.strokeStyle = col(S.foam, 0.3 + 0.4 * S.loud + 0.2 * S.floodE);
    for (let i = 0; i < 5; i++) {
      x.setLineDash([0.14 + 0.05 * i, 0.4 + 0.13 * ((i * 3) % 5)]);
      x.lineDashOffset = -(S.flow * (0.85 + 0.09 * ((i * 2) % 5)) + i * 0.37);
      x.stroke(st.LANES[i].path);
    }
    for (const p of sim.pulses) {
      const fade = clamp(1.2 - p.pos / st.LANE_LEN) * clamp((st.LANE_LEN - p.pos) / 0.4 + 0.2);
      x.setLineDash([0.55, 999]);
      x.lineDashOffset = -(p.pos - 0.3);
      x.lineWidth = 0.4;
      x.strokeStyle = col(mix(S.wCol, S.foam, 0.55), 0.55 * fade);
      x.stroke(centre);
      x.lineWidth = 0.15;
      x.strokeStyle = col(S.foam, 0.8 * fade);
      x.stroke(centre);
    }
    x.setLineDash([]);
    x.restore();
  }
  function drawSeg(g: Leg, sg: Seg, S: Look, fd: number, band = true) {
    if (band) drawBand(g, sg, S, fd);
    x.fillStyle = col(S.fog(S.sTop, fd * 0.6));
    x.fill(sg.top);
    drawWater(sg.water, S);
    x.strokeStyle = col([0, 10, 20], 0.26);
    x.lineWidth = 0.035;
    x.lineCap = "butt";
    x.beginPath();
    x.moveTo(...sg.rim[0]);
    x.lineTo(...sg.rim[1]);
    x.stroke();
  }
  function drawLeg(g: Leg, S: Look, fd: number) {
    if (g.C && g.corbel) {
      x.fillStyle = col(S.fog(mul(S.sR, 0.85), fd));
      x.fill(g.corbel);
      drawSeg(g, g.C, S, fd);
      x.fillStyle = col(S.fog(S.sTop, fd));
      x.fill(st.lip);
      x.fillStyle = col(S.fog(S.sR, fd));
      x.fill(st.lipFace);
    }
    drawSeg(g, g.B, S, fd);
    // Foam under the weir, a bright line along its lip.
    x.save();
    x.clip(g.B.water);
    x.fillStyle = col(S.foam, 0.5 + 0.3 * S.loud + 0.2 * S.floodE);
    x.fill(g.foam);
    x.restore();
    drawSeg(g, g.A, S, fd, g.i === 0);
    x.strokeStyle = col(S.foam, 0.9);
    x.lineWidth = 0.04;
    x.lineCap = "butt";
    x.beginPath();
    x.moveTo(...g.edge[0]);
    x.lineTo(...g.edge[1]);
    x.stroke();
    for (const gt of st.GATES) if (gt.leg === g.i) drawGate(gt, S);
    for (const fl of sim.floats) if (fl.leg === g.i && fl.room < 0 && fl.fall < 0) drawFloat(fl, S);
  }

  /** A paper boat with a candle. */
  function drawFloat(fl: Float, S: Look) {
    const px = fl.x;
    const py = fl.y + Math.sin(S.t * 3 + fl.ph) * 0.008;
    if (S.L < 0.7) {
      x.globalCompositeOperation = "lighter";
      const g = x.createRadialGradient(px, py - 0.03, 0, px, py - 0.03, 0.2);
      g.addColorStop(0, col(S.warm, 0.5 * (1 - S.L)));
      g.addColorStop(1, col(S.warm, 0));
      x.fillStyle = g;
      x.beginPath();
      x.arc(px, py - 0.03, 0.2, 0, 7);
      x.fill();
      x.globalCompositeOperation = "source-over";
    }
    x.fillStyle = col(S.paper);
    x.strokeStyle = col(S.figC, 0.5 + 0.4 * S.L);
    x.lineWidth = 0.01;
    x.lineJoin = "round";
    x.beginPath();
    x.moveTo(px - 0.075, py - 0.02);
    x.lineTo(px + 0.075, py - 0.02);
    x.lineTo(px + 0.045, py + 0.022);
    x.lineTo(px - 0.045, py + 0.022);
    x.closePath();
    x.fill();
    x.stroke();
    x.beginPath();
    x.moveTo(px - 0.035, py - 0.02);
    x.lineTo(px, py - 0.095);
    x.lineTo(px + 0.035, py - 0.02);
    x.closePath();
    x.fill();
    x.stroke();
    x.fillStyle = col(mix(S.warm, [255, 250, 230], 0.4));
    x.beginPath();
    x.arc(px, py - 0.035, 0.016, 0, 7);
    x.fill();
  }

  function drawTower(T: Tower, S: Look, fd: number) {
    const cL = S.fog(S.sL, fd);
    const cR = S.fog(S.sR, fd);
    faceFill(T.body.left, T.body.y0, T.body.y1, cL, S.fogC, 0.45);
    faceFill(T.body.right, T.body.y0, T.body.y1, cR, S.fogC, 0.45);
    for (const fpath of [T.body.left, T.body.right]) {
      x.save();
      x.clip(fpath);
      x.strokeStyle = S.lineC;
      x.lineWidth = 0.011;
      x.stroke(T.courses);
      x.restore();
    }
    x.save();
    x.clip(T.body.left);
    blobs(T.moss, S.mossC, S.mossK);
    x.restore();
    x.fillStyle = col(mix(cL, S.sTop, 0.4));
    x.fill(T.bands);
    x.strokeStyle = col([0, 0, 0], 0.16);
    x.lineWidth = 0.01;
    x.stroke(T.bands);
    x.strokeStyle = S.lineD;
    x.lineWidth = 0.014;
    x.stroke(T.vous);
    for (const w of T.wins) drawWindow(w, S, fd);
    vinesOf(T.vines, S);
  }
  function drawWindow(w: Win, S: Look, fd: number) {
    x.fillStyle = col(S.fog(S.sIn, fd * 0.4));
    x.fill(w.path);
    if (w.glow > 0.01) {
      x.fillStyle = col(S.warm, clamp(w.glow * (0.8 + 0.2 * (1 - S.L))));
      x.fill(w.path);
    }
  }
  function drawStorey(sto: Storey, S: Look, fd: number, id: number) {
    const cL = S.fog(S.sL, fd);
    const cR = S.fog(S.sR, fd);
    const cIn = mix(cR, S.sIn, 0.35);
    // The two far walls, seen through the arches, warm when the room is lit.
    const lit = S.doorGlow * (0.5 - 0.25 * S.L);
    x.fillStyle = col(mix(cIn, S.warm, lit));
    x.fill(sto.bl.w, "evenodd");
    x.fillStyle = col(mix(mul(cIn, 0.82), S.warm, lit * 0.8));
    x.fill(sto.br.w, "evenodd");
    x.fillStyle = col(S.fog(S.sTop, fd));
    x.fill(sto.floor);
    drawWater(sto.water, S);
    for (const fl of sim.floats) if (fl.room === id && fl.fall < 0) drawFloat(fl, S);
    for (const [W, c] of [
      [sto.L, cL],
      [sto.R, cR],
    ] as const) {
      x.save();
      x.clip(W.outline);
      x.fillStyle = col(S.fog(S.sIn, fd * 0.6));
      x.fill(W.inner, "evenodd");
      x.restore();
      faceFill(W.w, sto.y0, sto.y1, c, S.fogC, 0.22, "evenodd");
      x.save();
      x.clip(W.w, "evenodd");
      x.strokeStyle = S.lineC;
      x.lineWidth = 0.011;
      x.stroke(sto.courses);
      x.strokeStyle = S.lineD;
      x.lineWidth = 0.013;
      x.stroke(sto.vous);
      x.restore();
    }
    x.fillStyle = col(mix(cL, S.sTop, 0.45));
    x.fill(sto.bands);
    x.strokeStyle = col([0, 0, 0], 0.16);
    x.lineWidth = 0.01;
    x.stroke(sto.bands);
    x.strokeStyle = col(mix(S.sL, S.sTop, 0.4));
    x.lineWidth = 0.022;
    x.lineCap = "butt";
    x.stroke(sto.rail);
    if (sto.fig) drawFigure(sto.fig, S);
  }
  function drawCrown(C: Crown, S: Look, fd: number) {
    const cT = S.fog(S.sTop, fd);
    const cL = S.fog(S.sL, fd);
    const cR = S.fog(S.sR, fd);
    x.strokeStyle = col(mul(cR, 0.7));
    x.lineWidth = 0.02;
    x.stroke(C.corbels);
    drawBox(C.parapet, cT, mix(cL, cT, 0.2), mix(cR, cT, 0.15), S.fogC, 0);
    if (C.roofL && C.roofR && C.tiles && C.apex) {
      x.fillStyle = col(S.fog(S.roofL, fd));
      x.fill(C.roofL);
      x.fillStyle = col(S.fog(S.roofR, fd));
      x.fill(C.roofR);
      x.strokeStyle = col([0, 0, 0], 0.22);
      x.lineWidth = 0.01;
      x.stroke(C.tiles);
      // Vane on the apex.
      const ap = C.apex;
      x.strokeStyle = col(S.iron);
      x.lineWidth = 0.018;
      x.beginPath();
      x.moveTo(ap[0], ap[1]);
      x.lineTo(ap[0], ap[1] - 0.32);
      x.stroke();
      const sw = Math.sin(S.t * 0.4) * 0.5;
      x.fillStyle = col(S.iron);
      x.beginPath();
      x.moveTo(ap[0], ap[1] - 0.3);
      x.lineTo(ap[0] + 0.16 * Math.cos(sw), ap[1] - 0.27);
      x.lineTo(ap[0], ap[1] - 0.22);
      x.closePath();
      x.fill();
    }
    for (const m of C.merlons) drawBox(m, cT, cL, cR, S.fogC, 0);
  }

  function drawStar(ca: number, cb: number, h: number, r: number, ang: number, S: Look) {
    const c = Math.cos(ang);
    const sn = Math.sin(ang);
    const tl = 0.42;
    const ct = Math.cos(tl);
    const stl = Math.sin(tl);
    const V = STAR_V.map(([a, b, z]): V3 => {
      const a1 = a * c - b * sn;
      const b1 = a * sn + b * c;
      const b2 = b1 * ct - z * stl;
      const z2 = b1 * stl + z * ct;
      return [a1 * r, b2 * r, z2 * r];
    });
    const lightD: V3 = [-0.35, -0.75, 0.56];
    const view: V3 = [-0.577, -0.577, 0.577];
    const faces = STAR_F.map((fc) => {
      const [p0, p1, p2] = fc.map((i) => V[i]);
      const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
      const v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
      let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const cen = [(p0[0] + p1[0] + p2[0]) / 3, (p0[1] + p1[1] + p2[1]) / 3, (p0[2] + p1[2] + p2[2]) / 3];
      if (n[0] * cen[0] + n[1] * cen[1] + n[2] * cen[2] < 0) n = n.map((q) => -q);
      const nl = Math.hypot(n[0], n[1], n[2]) || 1;
      n = n.map((q) => q / nl);
      return {
        pts: [p0, p1, p2],
        key: cen[0] + cen[1] - cen[2],
        lam: Math.max(0, n[0] * lightD[0] + n[1] * lightD[1] + n[2] * lightD[2]),
        vis: n[0] * view[0] + n[1] * view[1] + n[2] * view[2],
      };
    })
      .filter((q) => q.vis > -0.05)
      .sort((p, q) => q.key - p.key);
    // Weathered brass: it takes the lantern colour when a strong beat lights the rooms.
    const lo = mix(mul(S.sL, 0.62), [120, 84, 40], 0.45);
    const hi = mix(S.sTop, [236, 196, 120], 0.55);
    const c0 = P(ca, cb, -h);
    const gl = S.doorGlow * (1 - 0.6 * S.L);
    if (gl > 0.02) {
      const g = x.createRadialGradient(c0[0], c0[1], 0, c0[0], c0[1], r * 3.4);
      g.addColorStop(0, col(S.warm, 0.42 * gl));
      g.addColorStop(1, col(S.warm, 0));
      x.fillStyle = g;
      x.beginPath();
      x.arc(c0[0], c0[1], r * 3.4, 0, 7);
      x.fill();
    }
    x.lineJoin = "round";
    x.lineWidth = 0.01;
    x.strokeStyle = col(mul(lo, 0.55), 0.8);
    for (const fc of faces) {
      x.beginPath();
      fc.pts.forEach((p, i) => {
        const q = P(ca + p[0], cb + p[1], -(h + p[2]));
        if (i) x.lineTo(q[0], q[1]);
        else x.moveTo(q[0], q[1]);
      });
      x.closePath();
      x.fillStyle = col(mix(mix(lo, hi, Math.pow(fc.lam, 0.8)), S.warm, 0.35 * gl * fc.lam));
      x.fill();
      x.stroke();
    }
  }

  function drawFigure(fg: Figure, S: Look) {
    const [px, py] = fg.p;
    const h = fg.h;
    x.fillStyle = col(S.figC);
    x.beginPath();
    if (fg.sit) {
      x.moveTo(px - 0.05, py);
      x.lineTo(px - 0.04, py - h * 0.55);
      x.quadraticCurveTo(px, py - h * 0.75, px + 0.04, py - h * 0.55);
      x.lineTo(px + 0.1, py - 0.02);
      x.lineTo(px + 0.1, py);
      x.closePath();
    } else {
      x.moveTo(px - 0.055, py);
      x.lineTo(px - 0.03, py - h * 0.7);
      x.quadraticCurveTo(px, py - h * 0.86, px + 0.03, py - h * 0.7);
      x.lineTo(px + 0.055, py);
      x.closePath();
    }
    x.fill();
    x.beginPath();
    x.arc(px, py - h * (fg.sit ? 0.72 : 0.9), h * 0.13, 0, 7);
    x.fill();
  }

  function drawLantern(l: Lantern, S: Look) {
    x.strokeStyle = col(S.iron);
    if (l.post) {
      x.lineWidth = 0.022;
      x.beginPath();
      x.moveTo(l.post[0], l.post[1]);
      x.lineTo(l.p[0], l.p[1] + 0.05);
      x.stroke();
    } else {
      x.lineWidth = 0.012;
      x.beginPath();
      x.moveTo(l.p[0], l.p[1] - l.hang);
      x.lineTo(l.p[0], l.p[1] - 0.06);
      x.stroke();
    }
    const on = 0.35 + 0.65 * l.flare;
    x.fillStyle = col(S.iron);
    x.beginPath();
    x.moveTo(l.p[0] - 0.05, l.p[1] - 0.06);
    x.lineTo(l.p[0] + 0.05, l.p[1] - 0.06);
    x.lineTo(l.p[0], l.p[1] - 0.11);
    x.closePath();
    x.fill();
    x.fillStyle = col(mix(S.warm, [255, 250, 230], 0.3 * l.flare), 0.6 + 0.4 * on);
    x.fillRect(l.p[0] - 0.04, l.p[1] - 0.06, 0.08, 0.11);
  }
  function lanternGlow(p: [number, number], flare: number, S: Look) {
    const on = (0.3 + 0.7 * flare) * (1 - 0.55 * S.L);
    const r = 0.35 + 0.35 * flare;
    const g = x.createRadialGradient(p[0], p[1], 0, p[0], p[1], r);
    g.addColorStop(0, col(S.warm, 0.5 * on));
    g.addColorStop(1, col(S.warm, 0));
    x.fillStyle = g;
    x.beginPath();
    x.arc(p[0], p[1], r, 0, 7);
    x.fill();
  }
  /** A lantern's light on the lake: a broken streak under its mirror image. */
  function lanternStreak(l: Lantern, S: Look) {
    if (!l.refl) return;
    const on = (0.25 + 0.75 * l.flare) * (1 - 0.6 * S.L);
    x.strokeStyle = col(S.warm, 0.5 * on);
    x.lineCap = "round";
    for (let i = 0; i < 6; i++) {
      const w = (0.05 + 0.02 * i) * (0.7 + 0.3 * Math.sin(S.t * 2.1 + i * 1.9 + l.p[0] * 7));
      const yy = l.refl[1] - 0.12 + i * 0.07;
      x.globalAlpha = 1 - i / 7;
      x.lineWidth = 0.02;
      x.beginPath();
      x.moveTo(l.refl[0] - w, yy);
      x.lineTo(l.refl[0] + w, yy);
      x.stroke();
    }
    x.globalAlpha = 1;
  }

  function drawGate(gt: Gate, S: Look) {
    const h = 0.62;
    const p0 = gt.p0;
    const p1 = gt.p1;
    x.lineCap = "butt";
    x.strokeStyle = col(S.woodD);
    x.lineWidth = 0.05;
    x.beginPath();
    x.moveTo(p0[0], p0[1] + 0.05);
    x.lineTo(p0[0], p0[1] - h);
    x.moveTo(p1[0], p1[1] + 0.05);
    x.lineTo(p1[0], p1[1] - h);
    x.stroke();
    x.lineWidth = 0.06;
    x.strokeStyle = col(S.wood);
    x.beginPath();
    x.moveTo(p0[0], p0[1] - h);
    x.lineTo(p1[0], p1[1] - h);
    x.stroke();
    // Winch wheel on the crossbeam.
    const mc = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2 - h - 0.02];
    x.lineWidth = 0.014;
    x.strokeStyle = col(S.iron);
    x.beginPath();
    x.ellipse(mc[0], mc[1], 0.065, 0.065, 0, 0, 7);
    x.stroke();
    x.beginPath();
    x.moveTo(mc[0], mc[1]);
    x.lineTo(mc[0], mc[1] + h - 0.38 * gt.open - 0.26);
    x.stroke();
    const lift = 0.36 * gt.open;
    const ph = 0.26;
    x.fillStyle = col(mix(S.wood, [255, 230, 190], 0.15));
    x.beginPath();
    x.moveTo(p0[0], p0[1] - lift);
    x.lineTo(p1[0], p1[1] - lift);
    x.lineTo(p1[0], p1[1] - lift - ph);
    x.lineTo(p0[0], p0[1] - lift - ph);
    x.closePath();
    x.fill();
    x.strokeStyle = col(S.woodD, 0.8);
    x.lineWidth = 0.012;
    x.stroke();
    if (gt.open > 0.05) {
      x.fillStyle = col(S.foam, 0.6 * gt.open);
      x.beginPath();
      x.ellipse(
        (p0[0] + p1[0]) / 2,
        (p0[1] + p1[1]) / 2 + 0.02,
        0.2,
        0.06 * gt.open + 0.02,
        Math.atan2(p1[1] - p0[1], p1[0] - p0[0]),
        0,
        7,
      );
      x.fill();
    }
  }

  return {
    faceFill,
    drawBox,
    blobs,
    drawWall,
    drawSpan,
    drawLeg,
    drawFloat,
    drawTower,
    drawWindow,
    drawStorey,
    drawCrown,
    drawStar,
    drawFigure,
    drawLantern,
    lanternGlow,
    lanternStreak,
  };
}
