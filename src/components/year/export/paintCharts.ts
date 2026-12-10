/*
 * The charts on the year image, painted from the story's chart geometry in chart units through each
 * chart's placement: month bars in their albums' colours, the hour clock, decade bars and the library
 * grid. Type sizes follow the story's charts; weights stay a step heavier, for an image seen small.
 */

// -- Utils Imports --
import { formatCount } from "../../../lib/format";

// -- Local Imports --
import { roundRect, setFont } from "./canvasKit";
import { placeClock, placeDecades, placeLibrary, placeMonths } from "./exportCharts";

// -- Type Imports --
import type { Box, Placement } from "./exportCharts";
import type { ExportContent } from "./exportContent";
import type { ChartItem } from "./exportLayout";
import type { Look } from "./exportLooks";

/** Runs `draw` in chart units at `at`, leaving the context as it was. */
function inChartUnits(ctx: CanvasRenderingContext2D, at: Placement, draw: () => void): void {
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.scale(at.scale, at.scale);
  draw();
  ctx.restore();
}

function paintMonths(ctx: CanvasRenderingContext2D, box: Box, content: ExportContent, look: Look, family: string): void {
  const { layout, at } = placeMonths(
    content.months.map((m) => m.plays),
    box,
  );
  inChartUnits(ctx, at, () => {
    ctx.textAlign = "center";
    layout.bars.forEach((bar, i) => {
      const month = content.months[i];
      if (bar.stub || !month) {
        ctx.fillStyle = look.faint;
      } else {
        const fill = ctx.createLinearGradient(0, bar.y + bar.h, 0, bar.y);
        fill.addColorStop(0, month.foot);
        fill.addColorStop(1, month.tip);
        ctx.fillStyle = fill;
      }
      roundRect(ctx, bar.x, bar.y, bar.w, bar.h, bar.rx);
      ctx.fill();
      if (bar.peak && month) {
        setFont(ctx, layout.fontSize + 1, 650, family);
        ctx.fillStyle = look.inks.ink2;
        ctx.fillText(formatCount(month.plays), bar.cx, bar.y - layout.fontSize * 0.5);
      }
    });
    setFont(ctx, layout.fontSize, 600, family);
    ctx.fillStyle = look.inks.ink3;
    layout.bars.forEach((bar, i) => ctx.fillText(content.monthLetters[i] ?? "", bar.cx, layout.labelY));
  });
}

function paintClock(ctx: CanvasRenderingContext2D, box: Box, content: ExportContent, look: Look, family: string): void {
  const { layout, at } = placeClock(content.hours, box);
  const { c } = layout;
  const size = c * 2;
  inChartUnits(ctx, at, () => {
    ctx.strokeStyle = look.faint;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(c, c, layout.ring, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = look.inks.accent;
    for (const seg of layout.segments) {
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate((seg.angle * Math.PI) / 180);
      ctx.translate(-c, -c);
      ctx.globalAlpha = seg.hot ? 1 : 0.45;
      roundRect(ctx, seg.x, seg.y, seg.w, seg.h, seg.rx);
      ctx.fill();
      ctx.restore();
    }
    ctx.textAlign = "center";
    if (content.peakHour) {
      setFont(ctx, size * 0.06, 650, family);
      ctx.fillStyle = look.inks.ink;
      ctx.fillText(content.peakHour, c, c + size * 0.02);
    }
    setFont(ctx, layout.fontSize, 600, family);
    ctx.fillStyle = look.inks.ink3;
    for (const label of layout.labels) ctx.fillText(label.text, label.x, label.y);
  });
}

function paintDecades(ctx: CanvasRenderingContext2D, box: Box, content: ExportContent, look: Look, family: string): void {
  const { marks, at } = placeDecades(
    content.decades.map((d) => d.plays),
    box,
  );
  inChartUnits(ctx, at, () => {
    ctx.textAlign = "left";
    marks.forEach((bar, i) => {
      const decade = content.decades[i];
      if (!decade) return;
      ctx.fillStyle = look.inks.accent;
      ctx.globalAlpha = bar.lead ? 1 : 0.4;
      roundRect(ctx, bar.x, bar.y, bar.w, bar.h, bar.rx);
      ctx.fill();
      ctx.globalAlpha = 1;
      setFont(ctx, 13, 600, family);
      ctx.fillStyle = look.inks.ink2;
      ctx.fillText(decade.label, 0, bar.textY);
      setFont(ctx, 12, 600, family);
      ctx.fillStyle = look.inks.ink3;
      ctx.fillText(decade.share, bar.valueX, bar.textY);
    });
  });
}

function paintLibrary(ctx: CanvasRenderingContext2D, box: Box, content: ExportContent, look: Look): void {
  const { layout, at } = placeLibrary(content.library.total, content.library.played, box);
  inChartUnits(ctx, at, () => {
    for (const cell of layout.cells) {
      ctx.fillStyle = cell.lit ? look.inks.accent : look.faint;
      roundRect(ctx, cell.x, cell.y, cell.w, cell.h, cell.rx);
      ctx.fill();
    }
  });
}

/** Paints one chart item into `box`. */
export function paintChart(ctx: CanvasRenderingContext2D, item: ChartItem, box: Box, content: ExportContent, look: Look, family: string): void {
  if (item === "months") paintMonths(ctx, box, content, look, family);
  else if (item === "clock") paintClock(ctx, box, content, look, family);
  else if (item === "decades") paintDecades(ctx, box, content, look, family);
  else paintLibrary(ctx, box, content, look);
}
