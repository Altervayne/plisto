/*
 * Shadow Plan's moving parts: each block's height from its band, the shadows it casts, the shock ring and the
 * blocks themselves, walls and roofs leaning away from the eye. By day one sun casts parallel shadows; by night the
 * cover is the only lamp and every shadow fans away from it.
 */

// -- Local Imports --
import { MAX_LIFT } from "./layout";
import { clamp, mixRgb, rgb } from "../shared/concrete";

// -- Type Imports --
import type { Deck } from "./deck";
import type { Estate } from "./layout";
import type { Ctx2D, Follower, Tones } from "../shared/concrete";
import type { VisRect } from "../../../../../visRuntime/protocol";

type Pt = [number, number];

// Seconds the shock ring takes to cross the deck.
export const RING_SECS = 0.6;

const NORMALS: Pt[] = [[0, -1], [1, 0], [0, 1], [-1, 0]];

const quad = (c: Ctx2D, a: Pt, b: Pt, d: Pt, e: Pt) => {
  c.beginPath();
  c.moveTo(a[0], a[1]);
  c.lineTo(b[0], b[1]);
  c.lineTo(d[0], d[1]);
  c.lineTo(e[0], e[1]);
  c.closePath();
};

const cornersOf = (q: VisRect): Pt[] => [[q[0], q[1]], [q[0] + q[2], q[1]], [q[0] + q[2], q[1] + q[3]], [q[0], q[1] + q[3]]];

/** Sets every block's height for the frame: its band, lifted by a surge, sunk by a cut, lunging by its mass on a beat. */
export function setHeights(E: Estate, S: Follower) {
  const lift = 1 + 0.35 * S.surge;
  const sink = 1 - 0.6 * S.cut;
  for (const b of E.blocks) {
    b.h = Math.min(b.top * MAX_LIFT, b.top * (0.2 + 0.8 * clamp(S.lev[b.band] * 1.25, 0, 1)) * lift * sink * (1 + 0.5 * S.hit * b.mass));
  }
}

/**
 * Casts every shadow into the deck's shadow layer in one flat tone, so two shadows crossing do not darken twice,
 * thins it under the words and the controls, and lays it over the deck.
 */
export function drawShadows(ctx: Ctx2D, E: Estate, D: Deck, sun: Pt, light: boolean, W: number, H: number, dpr: number) {
  const { lamp } = E;
  const [scv, sc] = D.shadows;
  sc.setTransform(dpr, 0, 0, dpr, 0, 0);
  sc.clearRect(0, 0, W, H);
  sc.fillStyle = light ? "rgb(44, 50, 72)" : "rgb(0, 0, 0)";
  const cast = (fp: VisRect, h: number) => {
    const P = cornersOf(fp);
    const O = P.map((p): Pt => {
      if (light) return [p[0] + sun[0] * h * 0.62, p[1] + sun[1] * h * 0.62];
      const dx = p[0] - lamp[0];
      const dy = p[1] - lamp[1];
      const d = Math.hypot(dx, dy) || 1;
      return [p[0] + (dx / d) * h * 1.5, p[1] + (dy / d) * h * 1.5];
    });
    for (let i = 0; i < 4; i++) {
      quad(sc, P[i], P[(i + 1) % 4], O[(i + 1) % 4], O[i]);
      sc.fill();
    }
    quad(sc, O[0], O[1], O[2], O[3]);
    sc.fill();
  };
  for (const b of E.blocks) cast(b.fp, b.h);
  if (light) cast(E.G.art, 16);
  sc.globalCompositeOperation = "destination-out";
  sc.globalAlpha = 0.72;
  sc.drawImage(D.quiet, 0, 0, W, H);
  sc.globalCompositeOperation = "source-over";
  sc.globalAlpha = 1;
  ctx.globalAlpha = light ? 0.5 : 0.86;
  ctx.drawImage(scv, 0, 0, W, H);
  ctx.globalAlpha = 1;
}

/** The shock ring through the deck, `ring` seconds after the beat that sent it. */
export function drawRing(ctx: Ctx2D, E: Estate, ring: number, lampCol: number[], light: boolean) {
  if (ring >= RING_SECS) return;
  const k = 1 - ring / RING_SECS;
  ctx.strokeStyle = light ? `rgba(40,44,60,${0.35 * k})` : rgb(lampCol, 0.4 * k);
  ctx.lineWidth = 2.5 * k + 0.5;
  ctx.beginPath();
  ctx.arc(E.cam[0], E.cam[1], 120 + ring * 1500, 0, 7);
  ctx.stroke();
}

/** The blocks, far first: lit walls, storey lines (some lit at night), the roof and its lift head. */
export function drawBlocks(ctx: Ctx2D, E: Estate, S: Follower, T: Tones, sun: Pt, lampCol: number[], light: boolean, W: number, H: number) {
  const { cam, lamp, pd } = E;
  for (const b of E.blocks) {
    const P = cornersOf(b.fp);
    const k = 1 + b.h / pd;
    const Rf = P.map((p): Pt => [cam[0] + (p[0] - cam[0]) * k, cam[1] + (p[1] - cam[1]) * k]);
    const mx = b.fp[0] + b.fp[2] / 2;
    const my = b.fp[1] + b.fp[3] / 2;
    const ld = Math.hypot(lamp[0] - mx, lamp[1] - my) || 1;
    const fall = (0.3 + 0.9 * S.loud) / (1 + (ld / (Math.hypot(W, H) * 0.3)) ** 2 * 0.6);
    for (let i = 0; i < 4; i++) {
      const a = P[i];
      const c = P[(i + 1) % 4];
      const n = NORMALS[i];
      if (n[0] * (cam[0] - (a[0] + c[0]) / 2) + n[1] * (cam[1] - (a[1] + c[1]) / 2) <= 0) continue;
      let top: number[];
      let foot: number[];
      if (light) {
        const lit = clamp(0.5 - 0.6 * (n[0] * sun[0] + n[1] * sun[1]), 0, 1);
        top = mixRgb(T.shade, T.lit, lit).map((v) => v + b.tone);
        foot = mixRgb(top, T.deep, 0.42);
      } else {
        const lit = clamp((n[0] * (lamp[0] - mx) + n[1] * (lamp[1] - my)) / ld, 0, 1) * fall;
        top = mixRgb(T.shade, lampCol, clamp(lit * 0.5, 0, 0.8));
        foot = mixRgb(T.deep, lampCol, clamp(lit * 1.1, 0, 0.9));
      }
      const r0 = Rf[i];
      const r1 = Rf[(i + 1) % 4];
      const g = ctx.createLinearGradient((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (r0[0] + r1[0]) / 2, (r0[1] + r1[1]) / 2);
      g.addColorStop(0, rgb(foot));
      g.addColorStop(1, rgb(top));
      quad(ctx, a, c, r1, r0);
      ctx.fillStyle = g;
      ctx.fill();
      // Storey lines: the tower-block rhythm, and at night some storeys lit.
      const warm = !light && b.lit;
      ctx.lineWidth = warm ? 1.4 : 1;
      for (let s = 1; s < b.floors; s++) {
        const q = 1 + (b.h * s) / b.floors / pd;
        // A storey comes on over a short rise of the highs, so it never blinks.
        const on = warm ? clamp((0.04 + S.high * 0.3 - ((s * 7 + b.band) % 5) / 5) / 0.06, 0, 1) : 0;
        const line = () => {
          ctx.beginPath();
          ctx.moveTo(cam[0] + (a[0] - cam[0]) * q, cam[1] + (a[1] - cam[1]) * q);
          ctx.lineTo(cam[0] + (c[0] - cam[0]) * q, cam[1] + (c[1] - cam[1]) * q);
          ctx.stroke();
        };
        ctx.strokeStyle = light ? "rgba(30,34,48,0.3)" : "rgba(0,0,0,0.45)";
        line();
        if (on > 0) {
          ctx.strokeStyle = `rgba(255, 214, 150, ${0.8 * on})`;
          line();
        }
      }
    }
    const roof = light
      ? T.lit.map((v) => v + 14 + b.tone)
      : mixRgb(T.face, lampCol, clamp(fall * 0.07, 0, 0.2)).map((v) => v + b.tone * 0.4);
    quad(ctx, Rf[0], Rf[1], Rf[2], Rf[3]);
    ctx.fillStyle = rgb(roof);
    ctx.fill();
    ctx.strokeStyle = light ? "rgba(255,255,255,0.75)" : "rgba(255,255,255,0.1)";
    ctx.lineWidth = 1;
    ctx.stroke();
    const rw = Rf[1][0] - Rf[0][0];
    const rh = Rf[3][1] - Rf[0][1];
    const ins = Math.min(5, rw * 0.12, rh * 0.12);
    ctx.strokeStyle = light ? "rgba(40,44,60,0.35)" : "rgba(0,0,0,0.6)";
    ctx.strokeRect(Rf[0][0] + ins, Rf[0][1] + ins, rw - ins * 2, rh - ins * 2);
    // Plant on the roof: a lift head with its own short shadow.
    const bw = Math.min(rw, rh) * 0.3;
    const bx = Rf[0][0] + ins + (rw - ins * 2 - bw) * b.box[0];
    const by = Rf[0][1] + ins + (rh - ins * 2 - bw) * b.box[1];
    ctx.fillStyle = light ? "rgba(44,50,72,0.5)" : "rgba(0,0,0,0.6)";
    ctx.fillRect(bx + 3, by + 3, bw, bw);
    ctx.fillStyle = rgb(roof.map((v) => v + (light ? 10 : 8)));
    ctx.fillRect(bx, by, bw, bw);
  }
}
