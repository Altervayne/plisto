/*
 * The Tourbillon's light, drawn each frame over the movement: the sapphire caseback's faint mirror image of the
 * cover, the beat's warm lift at the balance staff, the jewels and screws the studio band catches, the sparks a
 * high hit throws, the band itself, the vignette and the calm rests under the title and the working parts.
 *
 * The cover arrives flipped for GL, so the reflection, a horizontal mirror of the art, draws it under a flip on
 * both axes. Each band fill is bounded to the strip its gradient lights.
 */

// -- Local Imports --
import { TAU, clampTo, star } from "./shapes";

// -- Type Imports --
import type { TourbillonLayout } from "./layout";
import type { MotionFrame } from "./motion";
import type { GlintPoint } from "./plate";
import type { Ctx2D } from "./shapes";
import type { Frame } from "../kit";

type Scratch = (w: number, h: number) => OffscreenCanvas;

interface Spark {
  p: GlintPoint;
  life: number;
  s: number;
}

export interface Sparks {
  list: Spark[];
  cd: number;
}

// The reflection's side in pixels, and the life of a spark in seconds.
const REFLECTION_SIZE = 256;
const SPARK_LIFE = 0.3;
const SPARK_MAX = 20;
// The light band runs along this direction across the stage.
const BAND_AX = 0.86;
const BAND_AY = 0.5;

/** The cover, mirrored, softened and faded toward one corner, for the caseback. */
export function buildReflection(scratch: Scratch, cover: ImageBitmap): OffscreenCanvas {
  const n = REFLECTION_SIZE;
  const c = scratch(n, n);
  const q = c.getContext("2d");
  if (!q) return c;
  q.filter = "blur(3px)";
  q.translate(n, n);
  q.scale(-1, -1);
  q.drawImage(cover, 0, 0, n, n);
  q.setTransform(1, 0, 0, 1, 0, 0);
  q.filter = "none";
  q.globalCompositeOperation = "destination-in";
  const m = q.createLinearGradient(0, 0, n, n);
  m.addColorStop(0, "rgba(0,0,0,0.9)");
  m.addColorStop(0.55, "rgba(0,0,0,0.25)");
  m.addColorStop(1, "rgba(0,0,0,0)");
  q.fillStyle = m;
  q.fillRect(0, 0, n, n);
  return c;
}

/** The caseback over the aperture: the reflection strongest where the band crosses, and a crescent on the edge. */
export function drawReflection(ctx: Ctx2D, L: TourbillonLayout, img: OffscreenCanvas, sweep: number, light: boolean) {
  const [cx, cy] = L.C;
  const Ra = L.R * 1.1;
  const k = (0.1 + 0.12 * Math.max(0, Math.sin(sweep))) * (light ? 0.45 : 1);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, Ra, 0, TAU);
  ctx.clip();
  ctx.globalCompositeOperation = light ? "overlay" : "screen";
  ctx.globalAlpha = k;
  const off = 0.15 * Ra * Math.sin(sweep);
  ctx.drawImage(img, cx - Ra * 1.1 + off, cy - Ra * 1.1, Ra * 2.2, Ra * 2.2);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = Math.max(1, L.R * 0.012);
  ctx.beginPath();
  ctx.arc(cx, cy, Ra - L.R * 0.02, -2.7, -1.5);
  ctx.stroke();
  ctx.restore();
}

/**
 * The additive lights: the beat's lift, the band's glints on the fixed and riding points, the high-hit sparks
 * (picked by `rand`) and the band. `tint` is the band's colour as "r,g,b".
 */
export function drawLights(
  ctx: Ctx2D,
  L: TourbillonLayout,
  pts: GlintPoint[],
  dyn: GlintPoint[],
  sparks: Sparks,
  sig: Frame["sig"],
  m: MotionFrame,
  sweep: number,
  tint: string,
  rand: () => number,
  dt: number,
  W: number,
  H: number,
) {
  const [cx, cy] = L.C;
  ctx.globalCompositeOperation = "lighter";

  // Beat: a warm lift at the balance staff, small and sharp.
  if (m.beatEnv > 0.01) {
    const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, L.R * 0.5);
    gr.addColorStop(0, `rgba(255,214,150,${0.3 * Math.min(1, m.beatEnv)})`);
    gr.addColorStop(1, "rgba(255,214,150,0)");
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.arc(cx, cy, L.R * 0.5, 0, TAU);
    ctx.fill();
  }

  // Jewels and screws catch the band as it passes.
  const Dp = W * BAND_AX + H * BAND_AY;
  for (const q of pts) {
    const d = (q.x * BAND_AX + q.y * BAND_AY) / Dp - m.pos;
    const sp = Math.exp((-d * d) / 0.008) * (0.35 + m.inten * 1.4);
    if (sp > 0.05) star(ctx, q.x - 2, q.y - 2, 5 + L.R * 0.03, Math.min(0.85, sp), q.jewel ? "255,214,224" : "206,224,255");
  }

  // High hits: one or two sparks on a jewel or screw head.
  sparks.cd -= dt;
  const hh = m.live ? sig.highHit : 0;
  if (hh > 0.3 && sparks.cd <= 0 && sparks.list.length < SPARK_MAX) {
    const n = hh > 0.8 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const pool = rand() < 0.5 || !pts.length ? dyn : pts;
      sparks.list.push({ p: pool[Math.floor(rand() * pool.length)], life: SPARK_LIFE, s: (7 + 12 * Math.min(1.3, hh)) * clampTo(L.R / 170, 0.7, 1.5) });
    }
    sparks.cd = 0.07;
  }
  for (let i = sparks.list.length - 1; i >= 0; i--) {
    const k = sparks.list[i];
    k.life -= dt;
    if (k.life <= 0) {
      sparks.list.splice(i, 1);
      continue;
    }
    const q = k.life / SPARK_LIFE;
    const a = q > 0.8 ? (1 - q) / 0.2 : q / 0.8;
    star(ctx, k.p.x - 1.5, k.p.y - 1.5, k.s * (0.7 + 0.3 * a), a, k.p.jewel ? "255,220,228" : "214,230,255");
  }

  // The sweep band and a faint sapphire sheen.
  const len = Math.hypot(BAND_AX, BAND_AY);
  const nx = BAND_AX / len;
  const ny = BAND_AY / len;
  const reach = 2 * (W + H);
  const band = (center: number, half: number, alpha: number) => {
    const g = ctx.createLinearGradient(BAND_AX * Dp * (center - half), BAND_AY * Dp * (center - half), BAND_AX * Dp * (center + half), BAND_AY * Dp * (center + half));
    g.addColorStop(0, `rgba(${tint},0)`);
    g.addColorStop(0.5, `rgba(${tint},${alpha})`);
    g.addColorStop(1, `rgba(${tint},0)`);
    // The strip between the gradient's two ends, a little wider; outside it the gradient is clear.
    const s0 = len * Dp * (center - half) - 2;
    const s1 = len * Dp * (center + half) + 2;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(nx * s0 - ny * reach, ny * s0 + nx * reach);
    ctx.lineTo(nx * s0 + ny * reach, ny * s0 - nx * reach);
    ctx.lineTo(nx * s1 + ny * reach, ny * s1 - nx * reach);
    ctx.lineTo(nx * s1 - ny * reach, ny * s1 + nx * reach);
    ctx.closePath();
    ctx.fill();
  };
  band(m.pos, 0.2, m.inten);
  band(m.pos + 0.07, 0.035, m.inten * 0.5);
  band(0.3 - 0.1 * Math.sin(sweep * 0.5), 0.3, 0.035);
  ctx.globalCompositeOperation = "source-over";
}

/** A ground-coloured rest under the title, and softer ones under the other working parts. `gr` is "r,g,b". */
export function drawRests(ctx: Ctx2D, L: TourbillonLayout, gr: string) {
  const t = L.title;
  if (t) {
    const tr = Math.max(t[2], t[3]) * 0.75 + 30;
    ctx.save();
    ctx.translate(t[0] + t[2] / 2, t[1] + t[3] / 2);
    ctx.scale(1, clampTo((t[3] + 50) / (t[2] + 60), 0.25, 1));
    const tg = ctx.createRadialGradient(0, 0, tr * 0.2, 0, 0, tr);
    tg.addColorStop(0, `rgba(${gr},0.62)`);
    tg.addColorStop(1, `rgba(${gr},0)`);
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.arc(0, 0, tr, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  for (const q of L.rests) {
    ctx.save();
    ctx.translate(q[0] + q[2] / 2, q[1] + q[3] / 2);
    ctx.scale(q[2] * 0.62 + 24, q[3] * 0.8 + 18);
    const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    rg.addColorStop(0, `rgba(${gr},0.5)`);
    rg.addColorStop(0.6, `rgba(${gr},0.3)`);
    rg.addColorStop(1, `rgba(${gr},0)`);
    ctx.fillStyle = rg;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
}
