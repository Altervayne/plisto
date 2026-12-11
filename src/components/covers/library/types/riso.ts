/*
 * Riso Club: two or three spot inks that overprint and miss their place.
 */

// -- Local Imports --
import * as K from "../kit";

// -- Type Imports --
import type { Ctx, CoverContext } from "../kit";

const PINK = "#ff4fa8", BLUE = "#1f6fd0", YEL = "#ffd91a", TEAL = "#008f88", ORG = "#ff6b2c", RED = "#e8372c", GRN = "#2fa860", VIO = "#6f4bd8", INK = "#23222a";

// One pass through the drum: the ink multiplies over what is already down and lands a little off register.
function pass(c: Ctx, k: CoverContext, col: string, fn: (col: string) => void): void {
  c.save();
  c.globalCompositeOperation = "multiply";
  c.translate((k.r() - 0.5) * 2.2 + k.s(0.8), (k.r() - 0.5) * 2.2 + k.s(0.8));
  c.rotate((k.r() - 0.5) * 0.012);
  c.fillStyle = col; c.strokeStyle = col;
  fn(col);
  c.restore();
}

function finish(c: Ctx, k: CoverContext): void {
  // Soy ink never lays flat: white pinholes in the solids, a little dirt on the paper.
  K.grain(c, k, 0.34, "screen");
  K.grain(c, k, 0.07);
}

function tone(c: Ctx, col: string, cell: number, ang: number, fn: (x: number, y: number) => number): void { K.halftone(c, fn, cell, ang, col); }

export const riso = K.defineType("riso", [
  ["eclipse", "Eclipse", (c, k) => {
    const p = k.p([PINK, BLUE]);
    K.bg(c, "#f3f0e8");
    const d = 13 + k.s(6);
    pass(c, k, p[0], () => { K.circle(c, 50 - d, 48, 30); c.fill(); });
    pass(c, k, p[1], () => { K.circle(c, 50 + d, 52, 30); c.fill(); });
    finish(c, k);
  }],
  ["citrus", "Citrus", (c, k) => {
    const p = k.p([YEL, ORG, TEAL]);
    K.bg(c, "#f4f1e6");
    const cx = 46 + k.s(5), cy = 54 + k.s(4), rot = k.r() * 6 + k.s(0.5);
    pass(c, k, p[0], () => { K.circle(c, cx, cy, 36); c.fill(); });
    pass(c, k, p[1], () => {
      for (let i = 0; i < 9; i++) {
        const a = rot + i * 0.698;
        c.beginPath(); c.moveTo(cx + Math.cos(a + 0.35) * 5, cy + Math.sin(a + 0.35) * 5);
        c.arc(cx, cy, 30, a + 0.06, a + 0.64); c.closePath(); c.fill();
      }
    });
    pass(c, k, p[2], () => {
      c.beginPath(); c.ellipse(80, 17, 15, 6.5, -0.6, 0, 6.2832); c.fill();
      c.lineWidth = 1.4; c.beginPath(); c.moveTo(68, 26); c.quadraticCurveTo(62, 26, 60, 23); c.stroke();
    });
    finish(c, k);
  }],
  ["lido", "Lido", (c, k) => {
    const p = k.p([BLUE, PINK, YEL]);
    K.bg(c, "#f1f1ee");
    pass(c, k, p[2], () => { K.circle(c, 70 + k.s(8), 26, 16); c.fill(); });
    pass(c, k, p[0], () => {
      for (let i = 0; i < 5; i++) {
        c.beginPath(); c.moveTo(-2, 46 + i * 12);
        for (let x = -2; x <= 102; x += 2) c.lineTo(x, 46 + i * 12 + Math.sin(x * 0.19 + i * 1.7) * 2.6);
        c.lineTo(102, 53 + i * 12); for (let x = 102; x >= -2; x -= 2) c.lineTo(x, 53 + i * 12 + Math.sin(x * 0.19 + i * 1.7 + 0.8) * 2.6);
        c.fill();
      }
    });
    pass(c, k, p[1], () => {
      c.fillRect(14 + k.s(6), 30, 3.4, 50); c.fillRect(27 + k.s(6), 30, 3.4, 50);
      for (let i = 0; i < 4; i++) c.fillRect(14, 38 + i * 10, 16, 2.6);
    });
    finish(c, k);
  }],
  ["monstera", "Windowsill", (c, k) => {
    const p = k.p([TEAL, PINK, YEL]);
    K.bg(c, "#f2efe4");
    pass(c, k, p[2], () => { c.fillRect(0, 0, 100, 100 * 0.42); });
    pass(c, k, p[1], () => { K.poly(c, [[32, 66], [68, 66], [63, 96], [37, 96]]); c.fill(); c.fillRect(29, 61, 42, 7); });
    pass(c, k, p[0], () => {
      const leaves = [[50, 64, -1.57, 34], [50, 64, -2.35, 30], [50, 64, -0.75, 31], [50, 64, -2.9, 22], [50, 64, -0.2, 23]];
      leaves.forEach((l) => {
        const a = l[2] + k.s(0.12), len = l[3], ex = l[0] + Math.cos(a) * len, ey = l[1] + Math.sin(a) * len;
        c.lineWidth = 1.5; c.beginPath(); c.moveTo(l[0], l[1]); c.lineTo(ex, ey); c.stroke();
        c.save(); c.translate(l[0] + Math.cos(a) * len * 0.72, l[1] + Math.sin(a) * len * 0.72); c.rotate(a);
        c.beginPath(); c.ellipse(0, 0, len * 0.36, len * 0.2, 0, 0, 6.2832); c.fill(); c.restore();
      });
    });
    finish(c, k);
  }],
  ["ridge", "Ridge Walk", (c, k) => {
    const p = k.p([VIO, ORG]);
    K.bg(c, "#f4efe6");
    const n = K.noise("riso-ridge" + (k.seeded ? k.v() : ""));
    pass(c, k, p[1], () => { K.circle(c, 30, 30, 15); c.fill(); tone(c, p[1], 2.2, 0.3, (_x, y) => { return y > 30 ? 0 : 0.16; }); });
    [[48, 26, 0.9], [62, 20, 0.55], [76, 16, 1]].forEach((rg, i) => {
      pass(c, k, i === 1 ? p[1] : p[0], (col) => {
        c.save(); c.beginPath(); c.moveTo(0, 100);
        for (let x = 0; x <= 100; x += 2) c.lineTo(x, rg[0] - K.fbm(n, x * 0.045 + i * 9, 3) * rg[1] + i * 4);
        c.lineTo(100, 100); c.closePath();
        if (i === 2) c.fill(); else { c.clip(); tone(c, col, 1.9, 0.5 + i, (_x, y) => { return 0.25 + (y - 20) / 90 * rg[2]; }); }
        c.restore();
      });
    });
    finish(c, k);
  }],
  ["lookout", "Lookout", (c, k) => {
    const p = k.p([BLUE, RED]);
    K.bg(c, "#f0ede6");
    const gx = k.s(5), gy = k.s(3);
    pass(c, k, p[0], () => {
      c.beginPath(); c.moveTo(6, 50); c.quadraticCurveTo(50, 8, 94, 50); c.quadraticCurveTo(50, 92, 6, 50); c.fill();
    });
    pass(c, k, p[1], () => { K.circle(c, 50 + gx, 50 + gy, 19); c.fill(); });
    c.fillStyle = "#f0ede6"; K.circle(c, 57 + gx, 43 + gy, 4.2, "#f0ede6");
    pass(c, k, p[0], () => { for (let i = 0; i < 7; i++) { c.save(); c.translate(50, 50); c.rotate(-1.15 + i * 0.38 - 1.57); c.fillRect(-1.1, 40, 2.2, 8); c.restore(); } });
    finish(c, k);
  }],
  ["bouquet", "Bouquet", (c, k) => {
    const p = k.p([PINK, GRN, YEL]);
    K.bg(c, "#f4f2ea");
    const heads = [[30, 30, 15], [62, 24, 17], [76, 52, 12], [44, 54, 11]];
    pass(c, k, p[1], () => {
      c.lineWidth = 1.8;
      heads.forEach((h) => { c.beginPath(); c.moveTo(h[0], h[1]); c.quadraticCurveTo(h[0], 76, 52, 100); c.stroke(); });
      c.beginPath(); c.ellipse(30, 76, 10, 4, 0.7, 0, 6.2832); c.fill();
    });
    heads.forEach((h, i) => {
      pass(c, k, i % 2 ? p[2] : p[0], () => {
        const rot = k.r() * 3 + k.s(0.6);
        for (let j = 0; j < 7; j++) { c.save(); c.translate(h[0], h[1]); c.rotate(rot + j * 0.898); c.beginPath(); c.ellipse(h[2] * 0.56, 0, h[2] * 0.5, h[2] * 0.27, 0, 0, 6.2832); c.fill(); c.restore(); }
      });
      pass(c, k, i % 2 ? p[0] : p[2], () => { K.circle(c, h[0], h[1], h[2] * 0.26); c.fill(); });
    });
    finish(c, k);
  }],
  ["phases", "Phases", (c, k) => {
    const p = k.p([INK, YEL]);
    K.bg(c, "#efece4");
    pass(c, k, p[0], () => { c.fillRect(0, 0, 100, 100); });
    c.save(); c.globalCompositeOperation = "source-over";
    for (let i = 0; i < 9; i++) {
      const x = 20 + (i % 3) * 30, y = 20 + Math.floor(i / 3) * 30, ph = ((i + (k.seeded ? Math.floor(k.v() * 9) : 0)) % 9) / 8;
      K.circle(c, x, y, 10.5, "#f3f0e6");
      c.save(); K.circle(c, x, y, 10.5); c.clip();
      K.circle(c, x + (ph * 2 - 1) * 21 + 0.8, y + 0.5, 10.5, p[0]);
      c.restore();
    }
    c.restore();
    pass(c, k, p[1], () => { for (let i = 0; i < 9; i++) { K.circle(c, 20 + (i % 3) * 30, 20 + Math.floor(i / 3) * 30, 10.5); c.fill(); } });
    finish(c, k);
  }],
  ["moire", "Two Screens", (c, k) => {
    const p = k.p([RED, TEAL]);
    K.bg(c, "#f3f1ea");
    const a = 0.26 + k.s(0.14);
    pass(c, k, p[0], (col) => { tone(c, col, 3.1, 0.2, (x, y) => { return 0.1 + Math.max(0, 1 - Math.hypot(x - 36, y - 40) / 52) * 0.8; }); });
    pass(c, k, p[1], (col) => { tone(c, col, 3.1, 0.2 + a, (x, y) => { return 0.1 + Math.max(0, 1 - Math.hypot(x - 64, y - 60) / 52) * 0.8; }); });
    finish(c, k);
  }],
  ["stairwell", "Stairwell", (c, k) => {
    const p = k.p([ORG, BLUE, YEL]);
    K.bg(c, "#f2efe8");
    const n = 6, ox = 10, oy = 80, sw = 13.5, sh = 10.5, dz = 7 + k.s(2);
    pass(c, k, p[2], () => { c.fillRect(0, 0, 100, 100); });
    for (let i = 0; i < n; i++) {
      const x = ox + i * sw, y = oy - i * sh;
      ((x, y) => {
        pass(c, k, p[0], () => { K.poly(c, [[x, y], [x + sw, y], [x + sw + dz, y - dz * 0.6], [x + dz, y - dz * 0.6]]); c.fill(); });
        pass(c, k, p[1], () => { c.fillRect(x, y, sw, 100 - y); });
      })(x, y);
    }
    finish(c, k);
  }],
  ["shoal", "Shoal", (c, k) => {
    const p = k.p([TEAL, ORG]);
    K.bg(c, "#eef0ea");
    const odd = Math.floor(k.r() * 20 + (k.seeded ? k.v() * 20 : 0)) % 20;
    for (let i = 0; i < 20; i++) {
      ((i) => {
        const x = 16 + (i % 4) * 23 + (Math.floor(i / 4) % 2) * 8 + (k.r() - 0.5) * 4, y = 13 + Math.floor(i / 4) * 18.5 + (k.r() - 0.5) * 3, flip = i === odd ? -1 : 1;
        pass(c, k, i === odd ? p[1] : p[0], () => {
          c.save(); c.translate(x, y); c.scale(flip, 1);
          c.beginPath(); c.ellipse(0, 0, 8, 3.8, 0, 0, 6.2832); c.fill();
          K.poly(c, [[-6, 0], [-12, -4], [-12, 4]]); c.fill();
          c.restore();
        });
      })(i);
    }
    finish(c, k);
  }],
  ["daybreak", "Daybreak", (c, k) => {
    const p = k.p([YEL, PINK, BLUE]);
    K.bg(c, "#f4f1e8");
    const hz = 62 + k.s(5);
    pass(c, k, p[0], () => {
      for (let i = 0; i < 13; i++) { const a = -Math.PI + i * (Math.PI / 12) - 0.06; c.beginPath(); c.moveTo(50, hz); c.arc(50, hz, 90, a, a + 0.13); c.closePath(); c.fill(); }
    });
    pass(c, k, p[1], () => { c.beginPath(); c.arc(50, hz, 24, Math.PI, 0); c.fill(); });
    pass(c, k, p[2], (col) => {
      c.fillRect(0, hz, 100, 3);
      tone(c, col, 2.1, 0.5, (_x, y) => { return y < hz + 2 ? 0 : 0.25 + (y - hz) / 50; });
    });
    finish(c, k);
  }],
  ["stilllife", "Still Life", (c, k) => {
    const p = k.p([BLUE, YEL, RED]);
    K.bg(c, "#f3efe6");
    pass(c, k, p[2], (col) => { tone(c, col, 2.3, 0.9, (_x, y) => { return y > 70 ? 0.5 : 0; }); c.fillRect(0, 69, 100, 1.6); });
    pass(c, k, p[0], () => {
      const x = 38 + k.s(5);
      c.beginPath(); c.moveTo(x - 6, 22); c.lineTo(x + 6, 22); c.lineTo(x + 5, 36);
      c.bezierCurveTo(x + 24, 44, x + 22, 72, x + 10, 76); c.lineTo(x - 10, 76); c.bezierCurveTo(x - 22, 72, x - 24, 44, x - 5, 36); c.closePath(); c.fill();
    });
    pass(c, k, p[1], () => {
      c.beginPath(); c.ellipse(72 + k.s(4), 70, 12, 8.5, -0.2, 0, 6.2832); c.fill();
      K.circle(c, 85.5 + k.s(1), 66.5, 2.2); c.fill();
    });
    finish(c, k);
  }],
  ["crayon", "Crayon Plate", (c, k) => {
    const p = k.p([VIO, GRN, PINK]);
    K.bg(c, "#f4f2ec");
    ([[p[2], 30, 34, 0.5], [p[1], 62, 44, -0.4], [p[0], 44, 66, 1.3]] as [string, number, number, number][]).forEach((s) => {
      pass(c, k, s[0], () => {
        c.lineWidth = 2.1; c.lineCap = "round"; c.lineJoin = "round";
        c.save(); c.translate(s[1] + k.s(4), s[2] + k.s(4)); c.rotate(s[3] + k.s(0.3));
        c.beginPath();
        for (let i = 0; i < 17; i++) { const x = -24 + i * 3 + (k.r() - 0.5) * 1.6, y = (i % 2 ? 1 : -1) * (15 + k.r() * 9); if (i) c.lineTo(x, y); else c.moveTo(x, y); }
        c.stroke(); c.restore();
      });
    });
    finish(c, k);
  }]
]);
