/*
 * The lab's still mode: one rest still per GL kind and ambient layout, composed as a viewer sees the stage:
 * the ground, the kind's layer in its blend, the visible cover tile and the title block on top. It compares
 * how the scenes frame themselves on today's stage, on the corner tile and on the invisible anchor.
 */

// -- Local Imports --
import { COMPOSITE_OP, rgbCss } from "./labCompose";
import { blendOf, darkOnlyOf, openLab, tileModeOf, type LabScene } from "./labSceneModule";
import {
  LAB_LAYOUTS,
  LAB_WORDS,
  applyTheme,
  coverPixels,
  labFrame,
  paintCover,
  reseed,
  sceneTheme,
  setDpr,
  tileOf,
  type LabLayout,
  type LabLayoutId,
  type LabTheme,
} from "./labScene";

/** The layouts a still run covers when layout= is absent: today's stage, then the corner tile and the anchor. */
export const STILL_LAYOUTS: readonly LabLayoutId[] = ["ambient-side", "ambient-corner", "ambient-anchor"];

const STILL_QUALITY = 0.9;

/** Reads a color token as a CSS color under the current theme. */
function tokenCss(token: string): string {
  const el = document.createElement("div");
  el.style.color = `var(${token})`;
  document.body.appendChild(el);
  const color = getComputedStyle(el).color;
  el.remove();
  return color;
}

type WordLine = [string, number, number, string];

/** Lays lines top to bottom, centred in the height of a hush rect. */
function paintLines(x: CanvasRenderingContext2D, rect: LabLayout["hush"][number], lines: WordLine[]): void {
  const [left, top, , height] = rect;
  const gap = 6;
  const total = lines.reduce((s, [, size]) => s + size * 1.1, 0) + gap * (lines.length - 1);
  let y = top + Math.max(0, (height - total) / 2);
  x.textBaseline = "top";
  for (const [text, size, weight, token] of lines) {
    x.font = `${weight} ${size}px system-ui, sans-serif`;
    x.fillStyle = tokenCss(token);
    x.fillText(text, left, y);
    y += size * 1.1 + gap;
  }
}

/**
 * The words in the layout's hush rects, as the app measures them. One rect holds the whole block. Two rects are
 * the Player's: a short first rect is the source line over a title-and-artist block, a taller one is the title over
 * the artist.
 */
function paintWords(x: CanvasRenderingContext2D, layoutId: LabLayoutId): void {
  const hush = LAB_LAYOUTS[layoutId].hush;
  const label: WordLine = ["PLAYING FROM ALBUM", 10.5, 600, "--ink-2"];
  const title: WordLine = [LAB_WORDS.title ?? "", layoutId === "ambient-side" ? 46 : 26, 680, "--ink"];
  const artist: WordLine = [LAB_WORDS.artist ?? "", 16, 400, "--ink-2"];
  const album: WordLine = [LAB_WORDS.album ?? "", 13, 400, "--ink-3"];
  if (hush.length < 2) paintLines(x, hush[0], [label, title, artist, album]);
  else if (hush[0][3] < 20) {
    paintLines(x, hush[0], [label]);
    paintLines(x, hush[1], [title, artist]);
  } else {
    paintLines(x, hush[0], [title]);
    paintLines(x, hush[1], [artist]);
  }
}

/** One kind's rest still on one layout, composed and encoded. */
function still(scene: LabScene | null, kind: string, theme: LabTheme, layoutId: LabLayoutId, cover: ImageBitmap): string {
  const layout = LAB_LAYOUTS[layoutId];
  const frame = labFrame(theme, layoutId, cover);
  const { canvas, renderer } = openLab(scene, kind, layoutId);
  reseed();
  renderer.still(kind, frame);

  const out = document.createElement("canvas");
  out.width = layout.width;
  out.height = layout.height;
  const x = out.getContext("2d");
  if (!x) throw new Error("2d context unavailable");
  x.fillStyle = rgbCss(frame.ground);
  x.fillRect(0, 0, out.width, out.height);
  x.globalCompositeOperation = COMPOSITE_OP[blendOf(scene, kind, frame.light)];
  x.drawImage(canvas, 0, 0);
  renderer.dispose();

  x.globalCompositeOperation = "source-over";
  // A drawn or hidden tile is the kind's own: the real art is never laid over it.
  if (tileModeOf(scene, kind, layoutId) === "show") {
    const { rect, radius } = tileOf(layoutId);
    const [cx, cy, cw, ch] = rect;
    x.save();
    x.beginPath();
    x.roundRect(cx, cy, cw, ch, radius);
    x.clip();
    x.drawImage(paintCover(512), cx, cy, cw, ch);
    x.restore();
  }
  paintWords(x, layoutId);
  return out.toDataURL("image/webp", STILL_QUALITY);
}

/** The stills of `kinds` on `layouts` in each of `themes`; a dark-only kind is drawn once, dark. */
export async function runStills(
  scene: LabScene | null,
  kinds: string[],
  themes: LabTheme[],
  layouts: LabLayoutId[],
) {
  const cover = await coverPixels();
  const rows: { kind: string; theme: string; layout: string; dataUrl: string }[] = [];
  setDpr(1);
  for (const kind of kinds) {
    const drawnThemes = [...new Set(themes.map((t) => sceneTheme(darkOnlyOf(scene, kind), t)))];
    for (const theme of drawnThemes) {
      applyTheme(theme);
      for (const layout of layouts) rows.push({ kind, theme, layout, dataUrl: still(scene, kind, theme, layout, cover) });
    }
  }
  return rows;
}
