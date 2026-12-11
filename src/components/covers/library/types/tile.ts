/*
 * Tile & Cloth: repeats from real floors, walls and bolts of fabric, each with one repair.
 */

// -- Local Imports --
import * as K from "../kit";

// -- Type Imports --
import type { Ctx, CoverContext, Rand } from "../kit";

/**
 * Lays n x n tiles with a grout gap. draw(s, i, j, r, odd) paints one tile in a 0..s box. One tile per
 * cover is the replacement that never quite matched; the seed moves it.
 */
function lay(
  c: Ctx,
  k: CoverContext,
  n: number,
  grout: string,
  gap: number,
  draw: (s: number, i: number, j: number, r: Rand, odd: boolean) => void,
): void {
  K.bg(c, grout);
  const s = 100 / n, odd = Math.floor(k.r() * n * n + (k.seeded ? k.v() * n * n : 0)) % (n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const r = K.rng(K.hash("t" + i + ":" + j)), w = s - gap;
    c.save();
    c.translate(i * s + gap / 2, j * s + gap / 2);
    c.beginPath();
    c.rect(0, 0, w, w);
    c.clip();
    draw(w, i, j, r, j * n + i === odd);
    // No two tiles leave the kiln the same shade.
    const t = r();
    c.fillStyle = t < 0.5 ? K.alpha("#000", t * 0.16) : K.alpha("#fff", (t - 0.5) * 0.2);
    c.fillRect(0, 0, w, w);
    c.fillStyle = K.lin(c, 0, 0, w, w, [[0, K.alpha("#fff", 0.1)], [0.5, K.alpha("#fff", 0)]]);
    c.fillRect(0, 0, w, w);
    c.restore();
  }
}

function done(c: Ctx, k: CoverContext): void {
  K.grain(c, k, 0.08);
}

export const tile = K.defineType("tile", [
  ["azulejo", "Azulejo", (c, k) => {
    const p = k.p(["#f2f0e6", "#1c4fa0", "#f0c040"]);
    lay(c, k, 4, "#cfc8b4", 0.7, (s, _i, _j, _r, odd) => {
      c.fillStyle = p[0];
      c.fillRect(0, 0, s, s);
      if (odd) {
        K.circle(c, s / 2, s / 2, s * 0.12, p[1]);
        return;
      }
      [[0, 0], [s, 0], [0, s], [s, s]].forEach((q) => {
        K.circle(c, q[0], q[1], s * 0.46, p[1]);
        K.circle(c, q[0], q[1], s * 0.3, p[0]);
        K.circle(c, q[0], q[1], s * 0.16, p[2]);
      });
      c.save();
      c.translate(s / 2, s / 2);
      c.rotate(0.785);
      c.fillStyle = p[1];
      c.fillRect(-s * 0.13, -s * 0.13, s * 0.26, s * 0.26);
      c.restore();
      K.circle(c, s / 2, s / 2, s * 0.06, p[0]);
    });
    done(c, k);
  }],
  ["zellige", "Zellige", (c, k) => {
    const p = k.p(["#0f6a5c", "#e9e2cc", "#1a3f8a", "#d9a12a", "#111a18"]);
    lay(c, k, 4, "#e2dccb", 0.9, (s, i, j, _r, odd) => {
      c.fillStyle = (i + j) % 2 ? p[0] : p[2];
      c.fillRect(0, 0, s, s);
      c.save();
      c.translate(s / 2, s / 2);
      c.fillStyle = odd ? p[4] : p[1];
      c.fillRect(-s * 0.33, -s * 0.33, s * 0.66, s * 0.66);
      c.rotate(0.785);
      c.fillRect(-s * 0.33, -s * 0.33, s * 0.66, s * 0.66);
      c.fillStyle = p[3];
      c.rotate(0.3927);
      c.fillRect(-s * 0.15, -s * 0.15, s * 0.3, s * 0.3);
      c.rotate(0.785);
      c.fillRect(-s * 0.15, -s * 0.15, s * 0.3, s * 0.3);
      c.restore();
    });
    done(c, k);
  }],
  ["seigaiha", "Seigaiha", (c, k) => {
    const p = k.p(["#16305e", "#eef0ea", "#c8452c"]);
    K.bg(c, p[1]);
    const R = 12.5, odd = 5 + Math.floor(k.r() * 20 + (k.seeded ? k.v() * 20 : 0));
    let n = 0;
    for (let row = 0; row < 11; row++) for (let x = -R + (row % 2) * R; x < 100 + R; x += R * 2) {
      const y = row * R * 0.72 + R * 0.4, hot = n++ === odd;
      for (let q = 0; q < 4; q++) K.circle(c, x, y, R * (1 - q * 0.25), q % 2 ? p[1] : hot ? p[2] : p[0]);
    }
    // Dyed cotton: the weave breaks up every edge a little.
    for (let t = 0; t < 100; t += 0.9) {
      c.fillStyle = K.alpha("#fff", 0.07);
      c.fillRect(0, t, 100, 0.3);
      c.fillRect(t, 0, 0.3, 100);
    }
    done(c, k);
  }],
  ["encaustic", "Hallway Floor", (c, k) => {
    const p = k.p(["#b8543a", "#e6d2a8", "#23222a", "#5a7a8a"]);
    lay(c, k, 4, "#3a3632", 0.5, (s, _i, _j, _r, odd) => {
      c.fillStyle = p[1];
      c.fillRect(0, 0, s, s);
      const q = s * 0.29;
      K.poly(c, [[q, 0], [s - q, 0], [s, q], [s, s - q], [s - q, s], [q, s], [0, s - q], [0, q]], odd ? p[3] : p[0]);
      [[0, 0], [s, 0], [0, s], [s, s]].forEach((v) => {
        K.poly(c, [[v[0] - q, v[1]], [v[0], v[1] - q], [v[0] + q, v[1]], [v[0], v[1] + q]], p[2]);
      });
      c.save();
      c.translate(s / 2, s / 2);
      c.rotate(0.785);
      c.fillStyle = p[1];
      c.fillRect(-s * 0.12, -s * 0.12, s * 0.24, s * 0.24);
      c.restore();
    });
    done(c, k);
  }],
  ["metro", "Station Wall", (c, k) => {
    const p = k.p(["#1f6f5a", "#f2ecd8", "#10382e"]);
    K.bg(c, "#22201c");
    const odd = Math.floor(k.r() * 30 + (k.seeded ? k.v() * 30 : 0));
    let n = 0;
    for (let row = 0; row < 8; row++) for (let i = -1; i < 4; i++) {
      const x = i * 25 + (row % 2) * 12.5, y = row * 12.5, r = K.rng(row * 31 + i * 7 + 5), isOdd = n++ === odd;
      c.fillStyle = isOdd ? p[1] : K.mix(p[0], r() < 0.5 ? "#000" : "#6fd0b0", r() * 0.16);
      c.fillRect(x + 0.4, y + 0.4, 24.2, 11.7);
      // A bevelled, glazed brick: the top edge catches the tube lights, the bottom sits in shadow.
      c.fillStyle = K.alpha("#fff", 0.3);
      c.fillRect(x + 1.4, y + 1.2, 22.2, 0.9);
      c.fillStyle = K.alpha("#000", 0.22);
      c.fillRect(x + 0.4, y + 10.6, 24.2, 1.5);
      c.fillStyle = K.alpha("#fff", 0.1);
      c.fillRect(x + 3, y + 2.6, 7, 6.6);
    }
    c.fillStyle = p[2];
    c.fillRect(0, 62.5, 100, 12.5);
    c.fillStyle = p[1];
    c.fillRect(0, 61.9, 100, 0.9);
    c.fillRect(0, 74.7, 100, 0.9);
    done(c, k);
  }],
  ["talavera", "Talavera", (c, k) => {
    const p = k.p(["#f6f1e0", "#1a3fa0", "#f0a820", "#d8501e", "#2f8a4a"]);
    lay(c, k, 3, "#d8d0bc", 0.8, (s, _i, _j, _r, odd) => {
      c.fillStyle = p[0];
      c.fillRect(0, 0, s, s);
      c.save();
      c.translate(s / 2, s / 2);
      for (let a = 0; a < 8; a++) {
        c.rotate(0.785);
        c.fillStyle = a % 2 ? p[2] : odd ? p[4] : p[1];
        c.beginPath();
        c.ellipse(s * 0.25, 0, s * 0.19, s * 0.085, 0, 0, 6.2832);
        c.fill();
      }
      K.circle(c, 0, 0, s * 0.1, p[3]);
      K.circle(c, 0, 0, s * 0.04, p[0]);
      c.restore();
      [[0, 0], [s, 0], [0, s], [s, s]].forEach((q) => {
        K.circle(c, q[0], q[1], s * 0.17, p[4]);
        K.circle(c, q[0], q[1], s * 0.09, p[2]);
      });
      c.strokeStyle = p[1];
      c.lineWidth = s * 0.025;
      c.strokeRect(s * 0.03, s * 0.03, s * 0.94, s * 0.94);
    });
    done(c, k);
  }],
  ["hexfloor", "Washroom Floor", (c, k) => {
    const p = k.p(["#f1efe8", "#1c1c20", "#d8b23a"]);
    K.bg(c, "#b9b5a8");
    const R = 4.6, w = R * 1.732, flowers: Record<string, number> = {}, odd = Math.floor(k.r() * 4 + (k.seeded ? k.v() * 4 : 0)) % 4;
    let nf = 0;
    for (let fj = 2; fj < 16; fj += 5) for (let fi = 2 + (fj % 2); fi < 13; fi += 5) flowers[fi + ":" + fj] = nf++ % 4 === odd ? 2 : 1;
    // A tile next to a flower goes dark: the border of the rosette.
    function near(i: number, j: number): boolean {
      const nb = j % 2 ? [[0, -1], [1, -1], [-1, 0], [1, 0], [0, 1], [1, 1]] : [[-1, -1], [0, -1], [-1, 0], [1, 0], [-1, 1], [0, 1]];
      for (let q = 0; q < 6; q++) if (flowers[(i + nb[q][0]) + ":" + (j + nb[q][1])]) return true;
      return false;
    }
    for (let j = -1; j < 16; j++) for (let i = -1; i < 14; i++) {
      const x = i * w + (j % 2 ? w / 2 : 0), y = j * R * 1.5, f = flowers[i + ":" + j], r = K.rng(i * 53 + j * 17 + 9);
      c.beginPath();
      for (let a = 0; a < 6; a++) c.lineTo(x + Math.sin(a * 1.0472) * (R - 0.38), y + Math.cos(a * 1.0472) * (R - 0.38));
      c.closePath();
      c.fillStyle = f === 2 ? "#c8452c" : f ? p[2] : near(i, j) ? p[1] : K.mix(p[0], "#c8c2b0", r() * 0.5);
      c.fill();
    }
    done(c, k);
  }],
  ["terrazzo", "Terrazzo", (c, k) => {
    const p = k.p(["#e8d5cc", "#2f4a5a", "#c8553a", "#f3efe6", "#8fa89a", "#1c1c20", "#e0b050"]);
    K.bg(c, p[0]);
    for (let i = 0; i < 150; i++) {
      const x = k.r() * 104 - 2, y = k.r() * 104 - 2, s = 0.8 + Math.pow(k.r(), 2.2) * 7, n = 3 + Math.floor(k.r() * 4), a0 = k.r() * 6.28;
      const pts: number[][] = [];
      for (let q = 0; q < n; q++) {
        const a = a0 + (q / n) * 6.28 + (k.r() - 0.5) * 0.7;
        pts.push([x + Math.cos(a) * s * (0.6 + k.r() * 0.5), y + Math.sin(a) * s * (0.6 + k.r() * 0.5)]);
      }
      K.poly(c, pts, p[1 + Math.floor(k.r() * 6 + (k.seeded && i % 5 === 0 ? k.v() * 6 : 0)) % 6]);
    }
    // A brass divider strip, as the floor was poured in bays.
    c.fillStyle = "#b8923a";
    c.fillRect(62 + k.s(10), 0, 0.9, 100);
    c.fillStyle = K.alpha("#fff", 0.4);
    c.fillRect(62.2 + k.s(0), 0, 0.2, 100);
    done(c, k);
  }],
  ["waxprint", "Wax Print", (c, k) => {
    const p = k.p(["#f08a1c", "#17245a", "#f6e9c8", "#b8261e"]);
    K.bg(c, p[1]);
    for (let j = -1; j < 4; j++) for (let i = -1; i < 4; i++) {
      const x = i * 34 + (j % 2 ? 17 : 0) + 10, y = j * 30 + 12;
      K.circle(c, x, y, 14.5, p[0]);
      for (let a = 0; a < 14; a++) {
        c.save();
        c.translate(x, y);
        c.rotate(a * 0.4488);
        K.poly(c, [[5, -1.3], [13.4, 0], [5, 1.3]], p[1]);
        c.restore();
      }
      K.circle(c, x, y, 5, p[3]);
      K.circle(c, x, y, 2.2, p[2]);
      K.circle(c, x + 17, y + 15, 2.6, p[2]);
    }
    // Cracks in the wax resist let dye through as fine pale veins.
    const r = K.rng(k.seeded ? Math.floor(k.v() * 1e6) : 5150);
    c.strokeStyle = K.alpha(p[2], 0.55);
    c.lineWidth = 0.22;
    for (let v = 0; v < 26; v++) {
      let vx = r() * 100, vy = r() * 100;
      c.beginPath();
      c.moveTo(vx, vy);
      for (let s2 = 0; s2 < 6; s2++) {
        vx += (r() - 0.5) * 12;
        vy += (r() - 0.5) * 12;
        c.lineTo(vx, vy);
      }
      c.stroke();
    }
    done(c, k);
  }],
  ["quilt", "Flying Geese", (c, k) => {
    const cols = k.p(["#b8402c", "#2f5a7a", "#d9a43a", "#4a7a5a", "#8a4a6a", "#d87a5a", "#34424a"]), cream = "#efe6d0";
    K.bg(c, cream);
    const s = 12.5;
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const x = i * s, y = j * s, col = cols[Math.floor(k.r() * 7 + (k.seeded && k.r() < 0.25 ? k.v() * 7 : 0)) % 7], up = i % 2 === 0;
      c.fillStyle = K.mix(cream, "#d8c8a0", k.r() * 0.6);
      c.fillRect(x, y, s, s);
      K.poly(c, up ? [[x, y + s], [x + s / 2, y], [x + s, y + s]] : [[x, y], [x + s / 2, y + s], [x + s, y]], col);
      // Calico: a small print on some of the patches.
      if (k.r() < 0.45) for (let d = 0; d < 3; d++) K.circle(c, x + s * (0.38 + d * 0.12), y + s * (up ? 0.7 : 0.3), 0.42, K.alpha(cream, 0.7));
    }
    c.setLineDash([1.2, 0.9]);
    c.strokeStyle = K.alpha("#fff", 0.6);
    c.lineWidth = 0.28;
    for (let q = 1; q < 8; q++) {
      c.beginPath();
      c.moveTo(q * s + 0.5, 0);
      c.lineTo(q * s + 0.5, 100);
      c.moveTo(0, q * s + 0.5);
      c.lineTo(100, q * s + 0.5);
      c.stroke();
    }
    c.setLineDash([]);
    done(c, k);
  }],
  ["houndstooth", "Houndstooth", (c, k) => {
    const p = k.p(["#ece6d8", "#1a1a1e", "#c8372c"]);
    K.bg(c, p[0]);
    const s = 12.5, u = s / 4, hot = Math.floor(k.r() * 8 + (k.seeded ? k.v() * 8 : 0)) % 8;
    for (let j = -1; j < 9; j++) for (let i = -1; i < 9; i++) {
      const x = i * s, y = j * s;
      c.fillStyle = (i + j + 80) % 8 === hot && j % 3 === 1 ? p[2] : p[1];
      K.poly(c, [[x, y], [x + 2 * u, y], [x + 2 * u, y - u], [x + 3 * u, y], [x + 4 * u, y], [x + 2 * u, y + 2 * u], [x + 2 * u, y + 3 * u], [x + u, y + 4 * u], [x + u, y + 2 * u], [x, y + 3 * u], [x, y + 2 * u], [x - u, y + 2 * u]]);
      c.fill();
    }
    // Twill: the diagonal of the weave shows as fine ribs across both yarns.
    c.strokeStyle = K.alpha("#fff", 0.1);
    c.lineWidth = 0.3;
    for (let t = -100; t < 100; t += 1.1) {
      c.beginPath();
      c.moveTo(t, 100);
      c.lineTo(t + 100, 0);
      c.stroke();
    }
    K.grain(c, k, 0.12);
  }],
  ["sashiko", "Sashiko", (c, k) => {
    const p = k.p(["#17274a", "#f1eee2", "#d8432c"]);
    K.bg(c, p[0]);
    for (let t = 0; t < 100; t += 0.7) {
      c.fillStyle = K.alpha("#fff", 0.035);
      c.fillRect(0, t, 100, 0.25);
      c.fillStyle = K.alpha("#000", 0.08);
      c.fillRect(t, 0, 0.25, 100);
    }
    c.setLineDash([1.9, 1.15]);
    c.lineCap = "butt";
    c.lineWidth = 0.75;
    const R = 12.5, red = Math.floor(k.r() * 16 + (k.seeded ? k.v() * 16 : 0)) % 16;
    let n = 0;
    // Seven-treasures: every circle is stitched in running stitch and shares its quarters with four neighbours.
    for (let j = 0; j <= 4; j++) for (let i = 0; i <= 4; i++) {
      c.strokeStyle = p[1];
      c.beginPath();
      c.arc(i * 25, j * 25, R * 1.414, 0, 6.2832);
      c.stroke();
      if (i < 4 && j < 4) {
        c.strokeStyle = n++ === red ? p[2] : p[1];
        c.beginPath();
        c.arc(i * 25 + R, j * 25 + R, R * 1.414, 0, 6.2832);
        c.stroke();
      }
    }
    c.setLineDash([]);
    done(c, k);
  }],
  ["tumbling", "Tumbling Blocks", (c, k) => {
    const p = k.p(["#f0e2c0", "#c8763a", "#4a2a1c", "#2f6a6a"]);
    K.bg(c, p[2]);
    const a = 10, h = a * 0.866, odd = Math.floor(k.r() * 30 + (k.seeded ? k.v() * 30 : 0)), g = 0.25;
    let n = 0;
    for (let j = -1; j < 8; j++) for (let i = -1; i < 7; i++) {
      const x = i * a * 1.732 + (j % 2 ? h : 0), y = j * a * 1.5, isOdd = n++ === odd + 12;
      K.poly(c, [[x, y - a + g], [x + h - g, y - a / 2], [x, y - g], [x - h + g, y - a / 2]], isOdd ? p[3] : p[0]);
      K.poly(c, [[x - h + g, y - a / 2 + g], [x - g, y + g], [x - g, y + a - g], [x - h + g, y + a / 2]], p[1]);
      K.poly(c, [[x + h - g, y - a / 2 + g], [x + g, y + g], [x + g, y + a - g], [x + h - g, y + a / 2]], K.mix(p[2], p[1], 0.25));
    }
    // Inlaid veneer: each face keeps its own grain direction.
    K.grain(c, k, 0.1);
  }],
  ["fans", "Foyer Fans", (c, k) => {
    const p = k.p(["#0f3a40", "#d8b35a", "#f1e8d0", "#1c6a66", "#0a2226"]);
    K.bg(c, p[4]);
    const R = 14.5, odd = Math.floor(k.r() * 20 + (k.seeded ? k.v() * 20 : 0));
    let n = 0;
    for (let row = 9; row >= -1; row--) for (let x = -R + (row % 2 ? R : 0); x < 100 + R; x += R * 2) {
      const y = 100 - row * R * 0.98 + 4, hot = n++ === odd + 8;
      c.beginPath();
      c.arc(x, y, R, Math.PI, 0);
      c.closePath();
      c.fillStyle = hot ? p[2] : row % 2 ? p[0] : p[3];
      c.fill();
      c.strokeStyle = p[1];
      c.lineWidth = 0.55;
      c.stroke();
      for (let s = 1; s < 6; s++) {
        const a = Math.PI + (s * Math.PI) / 6;
        K.line(c, x, y, x + Math.cos(a) * R, y + Math.sin(a) * R, K.alpha(p[1], 0.8), 0.3);
      }
      c.beginPath();
      c.arc(x, y, R * 0.36, Math.PI, 0);
      c.closePath();
      c.fillStyle = p[1];
      c.fill();
    }
    done(c, k);
  }],
]);
