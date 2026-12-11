/*
 * Long Exposure: what a camera does to light when nothing in the frame is a subject.
 */

// -- Local Imports --
import * as K from "../kit";

// -- Type Imports --
import type { Ctx, CoverContext } from "../kit";

function film(c: Ctx, k: CoverContext, g?: number, vig?: number): void {
  K.vignette(c, vig == null ? 0.38 : vig);
  K.grain(c, k, g || 0.18);
}

// An out-of-focus highlight: a flat disc, slightly brighter at the rim, the shape of the lens opening.
function bokeh(c: Ctx, x: number, y: number, r: number, col: string, a: number): void {
  K.circle(c, x, y, r, K.alpha(col, a));
  c.strokeStyle = K.alpha(col, a * 0.8);
  c.lineWidth = r * 0.1;
  c.beginPath();
  c.arc(x, y, r * 0.95, 0, 6.2832);
  c.stroke();
}

// A soft-edged bar of light, as wide as its penumbra allows.
function bar(c: Ctx, x: number, y: number, w: number, h: number, col: string, a: number, soft: number): void {
  c.fillStyle = K.lin(c, 0, y, 0, y + h, [[0, K.alpha(col, 0)], [soft, K.alpha(col, a)], [1 - soft, K.alpha(col, a)], [1, K.alpha(col, 0)]]);
  c.fillRect(x, y, w, h);
}

export const exposure = K.defineType("exposure", [
  ["blinds", "Blinds", (c, k) => {
    const p = k.p(["#c8794a", "#ffd9a0", "#5a2a1c"]);
    c.fillStyle = K.lin(c, 0, 0, 100, 100, [[0, p[0]], [1, K.mix(p[0], p[2], 0.55)]]);
    c.fillRect(0, 0, 100, 100);
    c.save();
    c.translate(50, 50);
    c.rotate(-0.32 + k.s(0.12));
    c.transform(1, 0, -0.35, 1, 0, 0);
    for (let i = -7; i < 8; i++) bar(c, -70, i * 9.4 + k.s(1.5), 140, 5.6, p[1], 0.78, 0.2);
    c.restore();
    // Something on the sill stands in the light.
    const x = 66 + k.s(8);
    c.fillStyle = K.alpha(p[2], 0.5);
    for (let l = 0; l < 6; l++) {
      c.save();
      c.translate(x, 100);
      c.rotate(-0.9 + l * 0.34 + k.s(0.05));
      c.beginPath();
      c.ellipse(0, -32 - (l % 2) * 9, 4.4, 20, 0, 0, 6.2832);
      c.fill();
      c.restore();
    }
    film(c, k);
  }],
  ["lightleak", "Light Leak", (c, k) => {
    const p = k.p(["#0f2a30", "#2a5a5a", "#ff4a1e", "#ffd03a"]);
    c.fillStyle = K.lin(c, 0, 0, 0, 100, [[0, p[1]], [0.55, K.mix(p[1], p[0], 0.5)], [0.56, p[0]], [1, "#081a1e"]]);
    c.fillRect(0, 0, 100, 100);
    // The camera back was opened: the last frame burns in from the edge, red first, then through yellow to clear.
    const y = 40 + k.s(22);
    c.save();
    c.globalCompositeOperation = "lighter";
    c.fillStyle = K.lin(c, 100, 0, 30, 0, [[0, "#fff6e0"], [0.12, K.alpha(p[3], 0.9)], [0.4, K.alpha(p[2], 0.5)], [1, K.alpha(p[2], 0)]]);
    c.fillRect(30, 0, 70, 100);
    K.glow(c, 104, y, 74, p[2], 0.85);
    K.glow(c, 108, y + 8, 44, p[3], 0.9);
    K.glow(c, 96, y - 34, 40, p[2], 0.5);
    K.glow(c, 110, y + 46, 50, p[2], 0.6);
    c.restore();
    film(c, k, 0.24);
  }],
  ["trails", "Light Trails", (c, k) => {
    const p = k.p(["#070814", "#ff2a2a", "#fff0c8", "#ff9a3a"]);
    c.fillStyle = K.lin(c, 0, 0, 0, 100, [[0, "#0c1030"], [0.5, "#1a1430"], [1, p[0]]]);
    c.fillRect(0, 0, 100, 100);
    const vx = 62 + k.s(14), vy = 44;
    c.save();
    c.globalCompositeOperation = "lighter";
    c.lineCap = "round";
    for (let i = 0; i < 26; i++) {
      const red = i % 2 === 0, lane = (red ? -1 : 1) * (10 + k.r() * 60), h = k.r() * 6, col = red ? p[1] : k.r() < 0.5 ? p[2] : p[3];
      // Each lamp writes one line from the vanishing point out to the edge of the frame.
      [[1.6, 0.12], [0.6, 0.5], [0.22, 0.9]].forEach((pass) => {
        c.strokeStyle = K.alpha(col, pass[1] * (0.5 + k.r() * 0.5));
        c.lineWidth = pass[0];
        c.beginPath();
        c.moveTo(vx, vy);
        c.bezierCurveTo(vx + lane * 0.1, vy + 3, vx + lane * 0.5 - 14, 78 - h, lane * 2.2 + 30, 108 - h * 2);
        c.stroke();
      });
    }
    c.restore();
    for (let s = 0; s < 9; s++) K.glow(c, vx - 30 + s * 8 + k.r() * 4, vy - 2 - k.r() * 5, 2.4, s % 3 ? "#ffd9a0" : "#a8d0ff", 0.8);
    film(c, k);
  }],
  ["prism", "Prism", (c, k) => {
    const spec = ["#ff3a3a", "#ff9a2a", "#ffe83a", "#3ae06a", "#3ab8ff", "#5a4af0", "#b03af0"];
    c.fillStyle = K.lin(c, 0, 0, 100, 100, [[0, "#e9e4dc"], [1, "#b8b0a6"]]);
    c.fillRect(0, 0, 100, 100);
    c.fillStyle = K.alpha("#000", 0.1);
    c.fillRect(0, 72, 100, 0.5);
    c.fillStyle = K.alpha("#5a5048", 0.16);
    c.fillRect(0, 72.5, 100, 27.5);
    c.save();
    c.translate(46 + k.s(10), 42 + k.s(8));
    c.rotate(-0.5 + k.s(0.25));
    // A glass edge on the sill splits one sunbeam: the bands fan out and blur as they travel.
    for (let i = 0; i < 7; i++) {
      c.fillStyle = K.lin(c, -40, 0, 50, 0, [[0, K.alpha(spec[i], 0)], [0.2, K.alpha(spec[i], 0.75)], [0.8, K.alpha(spec[i], 0.5)], [1, K.alpha(spec[i], 0)]]);
      K.poly(c, [[-40, -3.6 + i * 1.1], [50, -12 + i * 3.6], [50, -8 + i * 3.6], [-40, -2.4 + i * 1.1]], c.fillStyle);
    }
    c.fillStyle = K.lin(c, -70, 0, -30, 0, [[0, K.alpha("#fff", 0)], [1, K.alpha("#fff", 0.8)]]);
    c.fillRect(-70, -3.4, 34, 7.4);
    c.restore();
    film(c, k, 0.15, 0.3);
  }],
  ["condensation", "Condensation", (c, k) => {
    const p = k.p(["#1a2030", "#ff8a3a", "#ffd27a", "#5ab0ff", "#ff4a6a"]);
    K.bg(c, p[0]);
    c.save();
    c.globalCompositeOperation = "lighter";
    for (let i = 0; i < 16; i++) K.glow(c, k.r() * 100, 16 + k.r() * 60 + k.s(3), 9 + k.r() * 20, p[1 + Math.floor(k.r() * 4)], 0.42);
    c.restore();
    c.fillStyle = K.alpha("#c8d4e0", 0.14);
    c.fillRect(0, 0, 100, 100);
    // Drops on the cold side of the glass: each one a tiny lens that turns the street upside down.
    for (let d = 0; d < 150; d++) {
      const x = k.r() * 100, y = k.r() * 100, r = 0.4 + Math.pow(k.r(), 3) * 3.2;
      c.fillStyle = K.lin(c, 0, y - r, 0, y + r, [[0, K.alpha("#05070c", 0.6)], [0.55, K.alpha("#3a4a60", 0.25)], [1, K.alpha("#fff", 0.7)]]);
      K.circle(c, x, y, r);
      c.fill();
      if (r > 2.2) {
        c.fillStyle = K.lin(c, 0, y - 34, 0, y, [[0, K.alpha("#e8f0ff", 0)], [1, K.alpha("#e8f0ff", 0.16)]]);
        c.fillRect(x - r * 0.5, y - 34, r, 34);
      }
    }
    film(c, k, 0.14);
  }],
  ["caustics", "Deep End", (c, k) => {
    const p = k.p(["#0a6a9a", "#2ac0d8", "#d8fff8", "#084a78"]);
    c.fillStyle = K.lin(c, 0, 0, 100, 100, [[0, p[1]], [1, p[0]]]);
    c.fillRect(0, 0, 100, 100);
    for (let t = 0; t < 8; t++) {
      c.fillStyle = K.alpha(p[3], 0.25);
      c.fillRect(0, t * 14 + 3, 100, 0.4);
      c.fillRect(t * 14 + 6, 0, 0.4, 100);
    }
    c.fillStyle = K.alpha(p[3], 0.75);
    c.fillRect(44 + k.s(10), 0, 5, 100);
    // Sunlight focused by the ripples above: a bright net of cells that never closes into a grid.
    const n = K.noise("caustic" + (k.seeded ? k.v() : "")), pts: number[][] = [];
    for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) pts.push([i * 14 - 6 + K.fbm(n, i * 3.1 + j * 7.7, 2) * 16, j * 14 - 6 + K.fbm(n, i * 5.3 + j * 2.9 + 40, 2) * 16]);
    c.save();
    c.globalCompositeOperation = "lighter";
    c.lineCap = "round";
    c.lineJoin = "round";
    [[2.4, 0.1], [0.9, 0.3], [0.3, 0.75]].forEach((pass) => {
      c.strokeStyle = K.alpha(p[2], pass[1]);
      c.lineWidth = pass[0];
      for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
        const a = pts[j * 9 + i], b = pts[j * 9 + i + 1], d = pts[(j + 1) * 9 + i], mx = (a[0] + b[0] + d[0]) / 3, my = (a[1] + b[1] + d[1]) / 3;
        c.beginPath();
        c.moveTo(a[0], a[1]);
        c.quadraticCurveTo(mx + 3, my - 3, b[0], b[1]);
        c.moveTo(a[0], a[1]);
        c.quadraticCurveTo(mx - 3, my + 3, d[0], d[1]);
        c.stroke();
      }
    });
    c.restore();
    film(c, k, 0.12, 0.3);
  }],
  ["flare", "Flare", (c, k) => {
    const p = k.p(["#28304a", "#e8a070", "#fff2d0", "#6ae0c0", "#f06aa0"]);
    c.fillStyle = K.lin(c, 0, 0, 0, 100, [[0, p[0]], [0.62, p[1]], [0.63, "#1c1a22"], [1, "#0e0d12"]]);
    c.fillRect(0, 0, 100, 100);
    const sx = 20 + k.s(8), sy = 56;
    c.save();
    c.globalCompositeOperation = "lighter";
    K.glow(c, sx, sy, 80, p[2], 0.55);
    K.glow(c, sx, sy, 22, "#ffffff", 0.9);
    c.fillStyle = K.lin(c, 0, sy - 1, 0, sy + 1, [[0, K.alpha("#fff", 0)], [0.5, K.alpha("#fff", 0.6)], [1, K.alpha("#fff", 0)]]);
    c.fillRect(0, sy - 1, 100, 2);
    // Ghosts of the iris, strung along the line from the sun through the middle of the frame.
    [[0.5, 4, 3, 0.3], [0.9, 7, 4, 0.2], [1.25, 3, 3, 0.35], [1.7, 11, 4, 0.14], [2.1, 5.4, 2, 0.26]].forEach((g) => {
      const x = sx + (50 - sx) * 2 * g[0] * 0.62, y = sy + (50 - sy) * 2 * g[0] * 0.62 - g[0] * 12;
      c.beginPath();
      for (let a = 0; a < 6; a++) c.lineTo(x + Math.cos(a * 1.0472 + 0.3) * g[1], y + Math.sin(a * 1.0472 + 0.3) * g[1]);
      c.closePath();
      c.fillStyle = K.alpha(p[g[2]], g[3]);
      c.fill();
    });
    c.restore();
    film(c, k, 0.16);
  }],
  ["sparkler", "Sparkler", (c, k) => {
    const p = k.p(["#0a1024", "#ffb84a", "#fff4d8"]);
    c.fillStyle = K.lin(c, 0, 0, 0, 100, [[0, "#141a3a"], [1, p[0]]]);
    c.fillRect(0, 0, 100, 100);
    const n = K.noise("spark" + (k.seeded ? k.v() : "")), pts: number[][] = [];
    for (let i = 0; i < 16; i++) {
      const a = i * 0.83, r = 16 + K.fbm(n, i * 0.5, 2) * 26;
      pts.push([50 + Math.cos(a) * r * 1.1, 50 + Math.sin(a * 1.2) * r]);
    }
    const path = K.curve(pts, 12);
    c.save();
    c.globalCompositeOperation = "lighter";
    c.lineCap = "round";
    c.lineJoin = "round";
    [[5, 0.06], [2.2, 0.16], [0.8, 0.7]].forEach((pass) => {
      c.strokeStyle = K.alpha(pass[0] < 1 ? p[2] : p[1], pass[1]);
      c.lineWidth = pass[0];
      c.beginPath();
      path.forEach((q) => c.lineTo(q[0], q[1]));
      c.stroke();
    });
    // The burning end, and the sparks it threw while the shutter was open.
    const end = path[path.length - 1];
    K.glow(c, end[0], end[1], 12, p[2], 0.9);
    for (let s = 0; s < 46; s++) {
      const q = path[Math.floor(k.r() * path.length)], sa = k.r() * 6.28, sl = 1.5 + k.r() * 5;
      K.line(c, q[0], q[1], q[0] + Math.cos(sa) * sl, q[1] + Math.sin(sa) * sl + sl * 0.3, K.alpha(p[1], 0.3 + k.r() * 0.5), 0.2);
    }
    c.restore();
    film(c, k, 0.18);
  }],
  ["multimoon", "Nine Moons", (c, k) => {
    const p = k.p(["#0a0c18", "#f4ecd8", "#c8552a"]);
    c.fillStyle = K.lin(c, 0, 0, 0, 100, [[0, p[0]], [1, "#1c1a2c"]]);
    c.fillRect(0, 0, 100, 100);
    const n = 9, mid = 4 + Math.round(k.s(2));
    // One frame exposed nine times through an eclipse: the bite grows, the moon turns copper, and it lets go.
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), x = 9 + t * 82, y = 62 - Math.sin(t * Math.PI) * 36, d = Math.abs(i - mid), r = 4.3;
      K.glow(c, x, y, 9, d === 0 ? p[2] : p[1], 0.16);
      K.circle(c, x, y, r, d === 0 ? p[2] : p[1]);
      if (d > 0 && d < 4) {
        c.save();
        K.circle(c, x, y, r + 0.2);
        c.clip();
        K.circle(c, x + (i < mid ? 1 : -1) * d * 2.5, y - 0.6, r * 1.06, "#0c0d18");
        c.restore();
      }
    }
    c.fillStyle = "#06070c";
    c.beginPath();
    c.moveTo(0, 100);
    const rn = K.noise("moon-roofs");
    for (let q = 0; q <= 100; q += 4) {
      const h = 8 + Math.floor(K.fbm(rn, q * 0.3, 2) * 4) * 3.4;
      c.lineTo(q, 100 - h);
      c.lineTo(q + 4, 100 - h);
    }
    c.lineTo(100, 100);
    c.fill();
    film(c, k, 0.18);
  }],
  ["shallow", "Shallow Focus", (c, k) => {
    const p = k.p(["#2a4a2a", "#9ac85a", "#f4e8a0", "#16301c", "#f08aa8"]);
    c.fillStyle = K.lin(c, 0, 0, 0, 100, [[0, p[1]], [1, p[0]]]);
    c.fillRect(0, 0, 100, 100);
    c.save();
    c.globalCompositeOperation = "lighter";
    for (let i = 0; i < 24; i++) bokeh(c, k.r() * 100, k.r() * 62, 3 + k.r() * 8, p[2], 0.07 + k.r() * 0.12);
    c.restore();
    // Grass in front of the focal plane goes to wide soft smears; one stem behind it is sharp.
    for (let g = 0; g < 9; g++) {
      const gx = k.r() * 110 - 5, lean = (k.r() - 0.5) * 40;
      c.strokeStyle = K.alpha(p[3], 0.13);
      c.lineCap = "round";
      [9, 6, 3.4].forEach((w) => {
        c.lineWidth = w;
        c.beginPath();
        c.moveTo(gx, 104);
        c.quadraticCurveTo(gx + lean * 0.3, 60, gx + lean, 10 + k.r() * 30);
        c.stroke();
      });
    }
    const sx = 56 + k.s(14), top = 34 + k.s(6);
    c.strokeStyle = "#1c3a1c";
    c.lineWidth = 0.7;
    c.beginPath();
    c.moveTo(sx - 6, 102);
    c.quadraticCurveTo(sx - 4, 64, sx, top);
    c.stroke();
    for (let pt = 0; pt < 7; pt++) {
      c.save();
      c.translate(sx, top);
      c.rotate(pt * 0.898 + k.s(0.4));
      c.fillStyle = p[4];
      c.beginPath();
      c.ellipse(3.4, 0, 3.2, 1.5, 0, 0, 6.2832);
      c.fill();
      c.restore();
    }
    K.circle(c, sx, top, 1.4, p[2]);
    film(c, k, 0.15);
  }],
  ["windowseat", "Window Seat", (c, k) => {
    const p = k.p(["#d8d4cc", "#1c2c5a", "#f08a4a", "#ffd9a0", "#8a8880"]);
    c.fillStyle = K.lin(c, 0, 0, 100, 0, [[0, p[4]], [0.5, p[0]], [1, K.mix(p[4], "#000", 0.2)]]);
    c.fillRect(0, 0, 100, 100);
    K.rrect(c, 22.5, 11.5, 57, 79, 24, K.alpha("#000", 0.3));
    K.rrect(c, 24, 13, 52, 74, 22, "#4a4844");
    c.save();
    K.rrect(c, 27, 16, 46, 68, 19.5);
    c.clip();
    c.fillStyle = K.lin(c, 0, 16, 0, 84, [[0, p[1]], [0.52, K.mix(p[1], p[2], 0.6)], [0.64, p[2]], [0.72, p[3]], [0.73, "#3a3048"], [1, "#16142a"]]);
    c.fillRect(27, 16, 46, 68);
    for (let i = 0; i < 7; i++) {
      c.fillStyle = K.alpha("#e8c8d8", 0.2 + k.r() * 0.2);
      c.beginPath();
      c.ellipse(30 + k.r() * 40, 67 + k.r() * 12, 8 + k.r() * 12, 1.6 + k.r() * 2, 0, 0, 6.2832);
      c.fill();
    }
    // The wing, and the winglet catching the last of the sun.
    const wy = 60 + k.s(5);
    K.poly(c, [[27, wy + 14], [62, wy], [66, wy + 0.6], [40, wy + 24], [27, wy + 30]], "#b8bcc4");
    K.poly(c, [[62, wy], [64.5, wy - 8], [66.4, wy - 7.6], [66, wy + 0.6]], p[2]);
    c.fillStyle = K.alpha("#fff", 0.1);
    K.poly(c, [[27, 16], [46, 16], [27, 60]], c.fillStyle);
    // The blind, pulled a little way down.
    const bl = 12 + k.s(5);
    c.fillStyle = "#e9e6de";
    c.fillRect(27, 16, 46, bl);
    c.fillStyle = "#b8b4aa";
    c.fillRect(27, 16 + bl - 1.6, 46, 1.6);
    c.fillStyle = K.alpha("#000", 0.2);
    c.fillRect(27, 16 + bl, 46, 1.2);
    c.restore();
    film(c, k, 0.14, 0.3);
  }],
  ["tungsten", "Bare Bulb", (c, k) => {
    const p = k.p(["#1c0e08", "#ff9a2a", "#ffe6b0"]);
    K.bg(c, p[0]);
    const x = 50 + k.s(12), y = 46 + k.s(6);
    c.save();
    c.globalCompositeOperation = "lighter";
    K.glow(c, x, y, 78, p[1], 0.5);
    K.glow(c, x, y, 30, p[1], 0.5);
    c.restore();
    c.fillStyle = "#0c0604";
    c.fillRect(x - 0.4, 0, 0.8, y - 15);
    c.fillRect(x - 3, y - 16, 6, 6);
    c.beginPath();
    c.moveTo(x - 3, y - 10);
    c.bezierCurveTo(x - 4, y - 4, x - 10.5, y - 2, x - 10.5, y + 5);
    c.arc(x, y + 5, 10.5, Math.PI, 0, true);
    c.bezierCurveTo(x + 10.5, y - 2, x + 4, y - 4, x + 3, y - 10);
    c.closePath();
    c.fillStyle = K.rad(c, x, y + 4, 0, 13, [[0, K.alpha(p[2], 0.95)], [0.6, K.alpha(p[1], 0.5)], [1, K.alpha(p[1], 0.25)]]);
    c.fill();
    c.strokeStyle = K.alpha(p[2], 0.5);
    c.lineWidth = 0.25;
    c.stroke();
    // The filament: a coil hung between two posts, burned into the film.
    c.strokeStyle = "#fffdf4";
    c.lineWidth = 0.45;
    c.beginPath();
    c.moveTo(x - 4.6, y - 8);
    c.lineTo(x - 4.6, y + 4);
    for (let i = 0; i <= 12; i++) c.lineTo(x - 4.6 + i * 0.77, y + 4 + (i % 2 ? -1.6 : 1.2));
    c.lineTo(x + 4.6, y - 8);
    c.stroke();
    film(c, k, 0.2, 0.5);
  }],
  ["pan", "Panning Shot", (c, k) => {
    const cols = k.p(["#ff5a3a", "#ffd23a", "#3ab8e8", "#f6f0e0", "#e84a8a", "#2a2a3a", "#7ae0a0"]);
    K.bg(c, "#1a1a26");
    // The camera swung with the traffic, so the street behind it smeared into ruled bands.
    for (let i = 0; i < 150; i++) {
      const y = k.r() * 100, h = 0.3 + Math.pow(k.r(), 2) * 5, x = k.r() * 130 - 40, w = 20 + k.r() * 90, col = cols[Math.floor(k.r() * 7)], a = 0.15 + k.r() * 0.6;
      c.fillStyle = K.lin(c, x, 0, x + w, 0, [[0, K.alpha(col, 0)], [0.25, K.alpha(col, a)], [0.75, K.alpha(col, a)], [1, K.alpha(col, 0)]]);
      c.fillRect(x, y, w, h);
    }
    // The one thing it kept pace with stays sharp.
    const bx = 50 + k.s(18), by = 66;
    c.strokeStyle = "#0c0c12";
    c.lineWidth = 1;
    c.lineCap = "round";
    [bx - 8, bx + 8].forEach((wx) => {
      c.beginPath();
      c.arc(wx, by + 8, 5.4, 0, 6.2832);
      c.stroke();
    });
    c.beginPath();
    c.moveTo(bx - 8, by + 8);
    c.lineTo(bx - 2, by - 1);
    c.lineTo(bx + 5, by - 1);
    c.lineTo(bx + 8, by + 8);
    c.moveTo(bx - 2, by - 1);
    c.lineTo(bx + 1, by + 8);
    c.lineTo(bx + 5, by - 1);
    c.stroke();
    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(bx - 3, by - 3);
    c.lineTo(bx + 2, by - 12);
    c.lineTo(bx + 6, by - 5);
    c.stroke();
    K.circle(c, bx + 3.6, by - 15.4, 2.4, "#0c0c12");
    film(c, k, 0.16);
  }],
]);
