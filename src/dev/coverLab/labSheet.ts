/*
 * The cover lab's sheet mode: one contact sheet per drawn type and theme, laid out as the mockup's sheets
 * (20 px margin, the type's name and blurb, 16 px gaps, the cover name under each cover), returned as PNG
 * data URLs. Cover i draws title i of the sheet titles, and seed=<s> draws the seeded variant "<s>:<i>".
 */

// -- Local Imports --
import { coverLibraryEn } from "../../i18n/coverLibraryEn";
import { CATALOG } from "../../components/covers/library/registry";
import { SHEET_TITLES, drawCanvas, drawnCovers, type DrawFn } from "./labDraw";

const THEMES = {
  dark: { ground: "#17171c", head: "#e6e6ea", blurb: "#9a9aa6", name: "#b4b4c0" },
  light: { ground: "#f4f4f6", head: "#1c1c22", blurb: "#6a6a76", name: "#55555f" },
};

export type SheetTheme = keyof typeof THEMES;

const UI = '"Segoe UI", sans-serif';

function sheet(typeId: string, theme: SheetTheme, px: number, seed: string | null): string {
  const covers = drawnCovers(typeId);
  const colors = THEMES[theme];
  const cols = Math.min(covers.length, px >= 400 ? 3 : 5), rows = Math.ceil(covers.length / cols);
  const head = 54, cell = px + 22;
  const canvas = document.createElement("canvas");
  canvas.width = 40 + cols * px + (cols - 1) * 16;
  canvas.height = 40 + head + rows * cell + (rows - 1) * 16;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = colors.ground;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const style = coverLibraryEn.styles[typeId as keyof typeof coverLibraryEn.styles];
  ctx.fillStyle = colors.head;
  ctx.font = `600 20px ${UI}`;
  ctx.fillText(style?.name ?? typeId, 20, 42);
  ctx.fillStyle = colors.blurb;
  ctx.font = `13px ${UI}`;
  const v = CATALOG.find((t) => t.id === typeId)?.v;
  ctx.fillText(`${style?.blurb ?? ""} - ${covers.length} covers - v${v}${seed ? ` - seed ${seed}` : ""}`, 20, 62);
  covers.forEach((cover, i) => {
    const x = 20 + (i % cols) * (px + 16), y = 20 + head + Math.floor(i / cols) * (cell + 16);
    const opts = { title: SHEET_TITLES[i % SHEET_TITLES.length], seed: seed ? `${seed}:${i}` : undefined };
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, px, px, 6);
    ctx.clip();
    ctx.drawImage(drawCanvas(cover.draw as DrawFn, px, opts), x, y);
    ctx.restore();
    ctx.fillStyle = colors.name;
    ctx.font = `11px ${UI}`;
    ctx.fillText(cover.name, x, y + px + 16);
  });
  return canvas.toDataURL("image/png");
}

export function runSheet(typeId: string | null, theme: string | null, px: number, seed: string | null) {
  const types = typeId ? [typeId] : [...new Set(drawnCovers(null).map((c) => c.typeId))];
  const themes = theme ? [theme as SheetTheme] : (Object.keys(THEMES) as SheetTheme[]);
  return types.flatMap((type) => themes.map((t) => ({ type, theme: t, dataUrl: sheet(type, t, px, seed) })));
}
