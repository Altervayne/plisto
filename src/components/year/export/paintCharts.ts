/*
 * The charts on the year image, painted from their geometry: month bars in their albums' colours, the hour
 * clock, decade bars and the library dots.
 */

// -- Utils Imports --
import { formatCount } from "../../../lib/format";

// -- Local Imports --
import { roundRect, setFont } from "./canvasKit";
import { clockSpokes, decadeRows, libraryDots, monthBars } from "./exportCharts";

// -- Type Imports --
import type { Box } from "./exportCharts";
import type { ExportContent } from "./exportContent";
import type { ChartItem } from "./exportLayout";
import type { Look } from "./exportLooks";

function paintMonths(ctx: CanvasRenderingContext2D, box: Box, content: ExportContent, look: Look, family: string): void {
  const geo = monthBars(content.months.map((m) => m.plays), box);
  geo.bars.forEach((bar, i) => {
    const month = content.months[i];
    if (bar.stub || !month) {
      ctx.fillStyle = look.faint;
    } else {
      const fill = ctx.createLinearGradient(0, bar.y + bar.h, 0, bar.y);
      fill.addColorStop(0, month.foot);
      fill.addColorStop(1, month.tip);
      ctx.fillStyle = fill;
    }
    roundRect(ctx, bar.x, bar.y, bar.w, bar.h, bar.r);
    ctx.fill();
    if (bar.peak && month) {
      setFont(ctx, geo.labelSize, 650, family);
      ctx.textAlign = "center";
      ctx.fillStyle = look.inks.ink2;
      ctx.fillText(formatCount(month.plays), bar.cx, bar.y - geo.labelSize * 0.5);
    }
  });
  setFont(ctx, geo.labelSize * 0.85, 600, family);
  ctx.textAlign = "center";
  ctx.fillStyle = look.inks.ink3;
  geo.bars.forEach((bar, i) => ctx.fillText(content.monthLetters[i] ?? "", bar.cx, geo.labelY));
}

function paintClock(ctx: CanvasRenderingContext2D, box: Box, content: ExportContent, look: Look, family: string): void {
  const geo = clockSpokes(content.hours, box);
  ctx.strokeStyle = look.faint;
  ctx.lineWidth = Math.max(1, geo.width * 0.3);
  ctx.setLineDash([geo.width * 0.3, geo.width * 0.9]);
  ctx.beginPath();
  ctx.arc(geo.cx, geo.cy, geo.ring - geo.width, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineCap = "round";
  ctx.lineWidth = geo.width;
  for (const spoke of geo.spokes) {
    ctx.strokeStyle = look.inks.accent;
    ctx.globalAlpha = spoke.peak ? 1 : 0.45;
    ctx.beginPath();
    ctx.moveTo(spoke.x1, spoke.y1);
    ctx.lineTo(spoke.x2, spoke.y2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.lineCap = "butt";
  if (content.peakHour) {
    setFont(ctx, geo.ring * 0.4, 650, family);
    ctx.textAlign = "center";
    ctx.fillStyle = look.inks.ink;
    ctx.fillText(content.peakHour, geo.cx, geo.cy + geo.ring * 0.14);
  }
  setFont(ctx, geo.labelSize, 600, family);
  ctx.fillStyle = look.inks.ink3;
  for (const label of geo.labels) ctx.fillText(label.text, label.x, label.y);
}

function paintDecades(ctx: CanvasRenderingContext2D, box: Box, content: ExportContent, look: Look, family: string): void {
  const labelW = Math.min(170, box.w * 0.24);
  const geo = decadeRows(content.decades.map((d) => d.plays), box, labelW);
  geo.forEach((bar, i) => {
    const decade = content.decades[i];
    if (!decade) return;
    ctx.fillStyle = look.inks.accent;
    ctx.globalAlpha = bar.lead ? 1 : 0.4;
    roundRect(ctx, bar.x, bar.y, bar.w, bar.h, bar.r);
    ctx.fill();
    ctx.globalAlpha = 1;
    setFont(ctx, bar.h * 0.62, 600, family);
    ctx.textAlign = "left";
    ctx.fillStyle = look.inks.ink2;
    ctx.fillText(decade.label, bar.labelX, bar.textY);
    ctx.fillStyle = look.inks.ink3;
    ctx.fillText(decade.share, bar.valueX, bar.textY);
  });
}

function paintLibrary(ctx: CanvasRenderingContext2D, box: Box, content: ExportContent, look: Look): void {
  const geo = libraryDots(content.library.total, content.library.played, box);
  geo.dots.forEach((dot, i) => {
    ctx.fillStyle = i < geo.played ? look.inks.accent : look.faint;
    ctx.beginPath();
    ctx.arc(dot.x, dot.y, geo.radius, 0, Math.PI * 2);
    ctx.fill();
  });
}

/** Paints one chart item into `box`. */
export function paintChart(ctx: CanvasRenderingContext2D, item: ChartItem, box: Box, content: ExportContent, look: Look, family: string): void {
  if (item === "months") paintMonths(ctx, box, content, look, family);
  else if (item === "clock") paintClock(ctx, box, content, look, family);
  else if (item === "decades") paintDecades(ctx, box, content, look, family);
  else paintLibrary(ctx, box, content, look);
}
