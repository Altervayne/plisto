/*
 * Paints a composed year image on a Canvas 2D context, in image pixels; the caller sets the scale, so the
 * preview and the saved file run the same code. Covers arrive as decoded bitmaps from their bytes, so
 * nothing drawn taints the canvas.
 */

// -- Local Imports --
import { roundRect, setFont, shadow } from "./canvasKit";
import { LOOKS } from "./exportLooks";
import { paintChart } from "./paintCharts";

// -- Type Imports --
import type { ExportLook } from "./exportChoices";
import type { ExportContent } from "./exportContent";
import type { Composition, Op, TextOp } from "./exportLayout";
import type { Look } from "./exportLooks";

/** The pictures a composition draws, already decoded. A missing cover draws as a recess. */
export interface PaintArt {
  covers: ReadonlyMap<number, CanvasImageSource | null>;
  logo: CanvasImageSource | null;
  fontFamily: string;
}

const ELLIPSIS = "\u2026";
const LOGO_ASPECT = 334.6 / 282.6;

/** Cuts `value` with an ellipsis until it fits `maxW`. */
function clip(ctx: CanvasRenderingContext2D, value: string, maxW: number): string {
  if (ctx.measureText(value).width <= maxW) return value;
  let end = value.length;
  while (end > 0 && ctx.measureText(value.slice(0, end) + ELLIPSIS).width > maxW) end -= 1;
  return end > 0 ? value.slice(0, end).trimEnd() + ELLIPSIS : "";
}

/** Draws one text op; returns where its text ends, for an op that follows it. */
function paintText(ctx: CanvasRenderingContext2D, op: TextOp, look: Look, family: string, after: number): number {
  const value = op.caps ? op.text.toUpperCase() : op.text;
  const tracking = op.caps ? op.size * 0.08 : op.size >= 60 ? -op.size * 0.03 : 0;
  let size = op.size;
  setFont(ctx, size, op.weight, family, tracking);
  if (op.fit) {
    const wide = ctx.measureText(value).width;
    if (wide > op.maxW) {
      size = Math.max(8, (size * op.maxW) / wide);
      setFont(ctx, size, op.weight, family, tracking);
    }
  }
  const x = op.follow != null ? after + op.follow : op.x;
  const shown = clip(ctx, value, op.maxW);
  ctx.fillStyle = look.inks[op.ink];
  ctx.textAlign = op.align;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(shown, x, op.y);
  const w = ctx.measureText(shown).width;
  return op.align === "left" ? x + w : op.align === "right" ? x : x + w / 2;
}

function paintGround(ctx: CanvasRenderingContext2D, width: number, height: number, look: Look): void {
  const ground = ctx.createLinearGradient(0, 0, width * 0.4, height);
  ground.addColorStop(0, look.ground[0]);
  ground.addColorStop(1, look.ground[1]);
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, width, height);
  const bloom = ctx.createRadialGradient(width * 0.85, height * 0.08, 0, width * 0.85, height * 0.08, width * 0.75);
  bloom.addColorStop(0, look.bloom);
  bloom.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = bloom;
  ctx.fillRect(0, 0, width, height);
}

/** The year sleeve with its record peeking out, drawn like the page's sleeve on a 100-unit square. */
function paintSleeve(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, content: ExportContent, family: string): void {
  const u = size / 100;
  // The record, turned and slid right from behind the sleeve.
  const r = size * 0.47;
  const cx = x + size * 0.5 + size * 0.19 * 0.94;
  const cy = y + size * 0.5;
  ctx.save();
  shadow(ctx, "rgba(0, 0, 0, 0.35)", size * 0.06);
  const vinyl = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  vinyl.addColorStop(0.9, "#26262c");
  vinyl.addColorStop(1, "#141417");
  ctx.fillStyle = vinyl;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.04)";
  ctx.lineWidth = Math.max(1, u * 0.3);
  for (let g = r * 0.38; g < r * 0.95; g += u * 1.6) {
    ctx.beginPath();
    ctx.arc(cx, cy, g, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = content.labelColor ?? "#5a5a66";
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#26262c";
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.035, 0, Math.PI * 2);
  ctx.fill();

  // The sleeve itself.
  ctx.save();
  shadow(ctx, "rgba(0, 0, 0, 0.35)", size * 0.08, size * 0.03);
  const front = ctx.createLinearGradient(x, y, x + size * 0.4, y + size);
  front.addColorStop(0, "#242430");
  front.addColorStop(1, "#131318");
  ctx.fillStyle = front;
  roundRect(ctx, x, y, size, size, Math.max(4, size * 0.053));
  ctx.fill();
  ctx.restore();

  setFont(ctx, 11 * u, 700, family, -0.4 * u);
  ctx.textAlign = "left";
  ctx.fillStyle = "#f1f1f6";
  ctx.fillText(String(content.year), x + 8 * u, y + 15 * u);
  setFont(ctx, 3.4 * u, 600, family, 0.35 * u);
  ctx.fillStyle = "rgba(255, 255, 255, 0.6)";
  ctx.fillText(content.sleeveCaption, x + 8.4 * u, y + 21.5 * u);

  const max = Math.max(1, ...content.months.map((m) => m.plays));
  content.months.forEach((m, i) => {
    const h = m.plays > 0 ? 5 + (m.plays / max) * 44 : 1.6;
    const bx = x + (9 + i * 7.1) * u;
    const by = y + (78 - h) * u;
    const fill = ctx.createLinearGradient(0, by + h * u, 0, by);
    fill.addColorStop(0, m.plays > 0 ? m.foot : "rgba(255, 255, 255, 0.18)");
    fill.addColorStop(1, m.plays > 0 ? m.tip : "rgba(255, 255, 255, 0.18)");
    ctx.fillStyle = fill;
    roundRect(ctx, bx, by, 4.6 * u, h * u, 2.3 * u);
    ctx.fill();
  });
  setFont(ctx, 3 * u, 600, family);
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
  content.monthLetters.forEach((letter, i) => ctx.fillText(letter, x + (11.3 + i * 7.1) * u, y + 86 * u));
}

function paintOp(ctx: CanvasRenderingContext2D, op: Op, content: ExportContent, look: Look, art: PaintArt): void {
  switch (op.op) {
    case "tile":
      ctx.save();
      shadow(ctx, look.tileShadow, 36, 12);
      ctx.fillStyle = look.tile;
      roundRect(ctx, op.x, op.y, op.w, op.h, op.r);
      ctx.fill();
      ctx.restore();
      return;
    case "cover": {
      const image = op.albumId != null ? art.covers.get(op.albumId) : null;
      ctx.save();
      roundRect(ctx, op.x, op.y, op.size, op.size, op.r);
      ctx.clip();
      if (image) ctx.drawImage(image, op.x, op.y, op.size, op.size);
      else {
        ctx.fillStyle = look.faint;
        ctx.fillRect(op.x, op.y, op.size, op.size);
      }
      ctx.restore();
      return;
    }
    case "sleeve":
      paintSleeve(ctx, op.x, op.y, op.size, content, art.fontFamily);
      return;
    case "chart":
      paintChart(ctx, op.item, op.box, content, look, art.fontFamily);
      return;
    case "logo":
      if (art.logo) ctx.drawImage(art.logo, op.x, op.y, op.h * LOGO_ASPECT, op.h);
      return;
    case "text":
      return;
  }
}

/** Paints `composition` in `look`. Text that follows another reads the end of the one before it. */
export function paintExport(
  ctx: CanvasRenderingContext2D,
  composition: Composition,
  content: ExportContent,
  look: ExportLook,
  art: PaintArt,
): void {
  const palette = LOOKS[look];
  paintGround(ctx, composition.width, composition.height, palette);
  let after = 0;
  for (const op of composition.ops) {
    if (op.op === "text") after = paintText(ctx, op, palette, art.fontFamily, after);
    else paintOp(ctx, op, content, palette, art);
  }
}
