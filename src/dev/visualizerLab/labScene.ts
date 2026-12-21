/*
 * The fixed scene the render lab draws every GL kind in: a procedural reference cover, its palette, the
 * Player and ambient layouts, the theme ground read from the tokens, and a seeded Math.random. Nothing
 * here varies between runs, so a render of the same kind is the same bytes every time.
 */

// -- Local Imports --
import { SONG_SECONDS } from "./labSong";
import type { Layout } from "../../components/player/visualizers/gl/renderer";
import type { Frame, Rect } from "../../components/player/visualizers/gl/kit";
import type { VisWords } from "../../visRuntime/protocol";

// -- State Imports --
import { restSignal } from "../../state/player/visualSignal";
import type { CoverTileMode } from "../../state/player/visualizerRegistry";

// -- Utils Imports --
import { paletteFloats } from "../../components/player/visualizers/visualizerPalette";

export type LabTheme = "light" | "dark";
export type LabLayoutId =
  | "player"
  | "player-corner"
  | "ambient"
  | "ambient-side"
  | "ambient-corner"
  | "ambient-anchor";

/** Every layout id, in the order a run lists them. */
export const LAB_LAYOUT_IDS: readonly LabLayoutId[] = [
  "player",
  "player-corner",
  "ambient",
  "ambient-side",
  "ambient-corner",
  "ambient-anchor",
];

/** Whether a layout is an ambient stage, which sits on the base ground and draws the visualizer full-bleed. */
export function isAmbientLayout(id: LabLayoutId): boolean {
  return id !== "player" && id !== "player-corner";
}

/** The stage size of a layout, in CSS pixels. */
export interface LabLayout extends Layout {
  id: LabLayoutId;
}

/** The fixed time of a still frame. */
export const LAB_T = 14;

/** The fixed words every lab frame carries, so a kind that draws the title hashes the same on any track. */
export const LAB_WORDS: VisWords = { title: "Slow Arithmetic", artist: "Harbour Street Trio", album: "Long Division" };

// The cover gradient's three colors, as the palette a real cover would yield.
const COVER_PALETTE: [number, number, number][] = [
  [224, 100, 79],
  [42, 138, 160],
  [246, 201, 138],
];

/** A tiny seeded generator. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SEED = 0x9e3779b9;

/** Runs `body` with Math.random replaced by a fresh seeded stream, and restores it afterwards. */
export async function withSeededRandom<T>(body: () => Promise<T>): Promise<T> {
  const original = Math.random;
  Math.random = mulberry32(SEED);
  try {
    return await body();
  } finally {
    Math.random = original;
  }
}

/** Restarts the seeded stream, so each render starts from the same random state. */
export function reseed(): void {
  Math.random = mulberry32(SEED);
}

/** Pins the pixel ratio the renderer reads from the window. */
export function setDpr(dpr: number): void {
  Object.defineProperty(window, "devicePixelRatio", { value: dpr, configurable: true });
}

/*
 * The Player's controls at the hero column's foot: the seek bar on the floor, then the transport row with
 * the leading group, the centre cluster and the trailing group. Approximation: sized from the CSS, not read.
 */
const PLAYER_CONTROLS: LabLayout["controls"] = [
  { role: "seek", rect: [184, 600, 632, 24], shown: true },
  { role: "transport", rect: [362, 632, 276, 44], shown: true },
  { role: "leading", rect: [184, 636, 112, 36], shown: true },
  { role: "trailing", rect: [676, 636, 140, 36], shown: true },
];

const PLAYER: LabLayout = {
  id: "player",
  width: 1000,
  height: 680,
  cover: [330, 90, 340, 340],
  radius: 16,
  coverShown: true,
  place: "center",
  tile: [330, 90, 340, 340],
  // The hero column the visualizer feathers off outside.
  mask: [160, 40, 680, 480],
  floor: 600,
  hush: [
    [300, 450, 400, 28],
    [320, 484, 360, 20],
  ],
  controls: PLAYER_CONTROLS,
};

/*
 * The Player with the cover in the corner: the 96 px tile at the hero column's top left (inside its 24 px
 * padding), the source line and the title block beside it after a 14 px gap, and an invisible anchor at the
 * centered cover's 320 px cap in the middle of the space left above the controls. The radius is the tile's
 * and the anchor's 12 px. Approximation: the words are sized for a one-line title.
 */
const PLAYER_CORNER_TILE: Rect = [184, 48, 96, 96];
const PLAYER_CORNER: LabLayout = {
  id: "player-corner",
  width: 1000,
  height: 680,
  cover: [340, 180, 320, 320],
  radius: 12,
  coverShown: false,
  place: "corner",
  tile: PLAYER_CORNER_TILE,
  mask: [160, 40, 680, 480],
  floor: 600,
  hush: [
    [294, 62, 220, 16],
    [294, 82, 300, 52],
  ],
  controls: PLAYER_CONTROLS,
};

const AMBIENT: LabLayout = {
  id: "ambient",
  width: 1280,
  height: 800,
  cover: [470, 180, 340, 340],
  radius: 16,
  coverShown: true,
  place: "center",
  tile: [470, 180, 340, 340],
  mask: null,
  floor: 730,
  hush: [
    [440, 560, 400, 32],
    [460, 600, 360, 22],
  ],
  // The chrome squeezed into the 70 px band below this layout's floor.
  controls: [
    { role: "seek", rect: [330, 730, 620, 16], shown: true },
    { role: "transport", rect: [584, 748, 112, 48], shown: true },
    { role: "trailing", rect: [996, 756, 188, 32], shown: true },
    { role: "upNext", rect: [96, 752, 180, 40], shown: true },
  ],
};

/*
 * The app's ambient stage at 1280 x 800, from its CSS. The body is the stage less the 150 px chrome below
 * and 20 px of right padding, a centred row of the cover, an 80 px gap (10vh) and the text column.
 * - Cover: 400 px square (50vh), 20 px radius; row width 400 + 80 + 440 = 920 in a 1260 px box, so it
 *   starts at x 170, and is centred in the 650 px body at y 125.
 * - Hush: the text column starts at x 650, is 440 px wide (55vh) and about 171 px tall (source line, a
 *   two-line 46 px title, artist, album line), centred in the body at y 239.
 * - Floor: the seek bar's top edge, 143 px above the foot (35 px bar, 14 gap, 56 px play row, 38 padding).
 * - Controls: the 620 px seek bar centred on the floor; in the row below, the up-next glance at the 96 px
 *   side padding, the prev, play and next cluster centred, and the five trailing buttons at the right.
 * Approximations: the text column is sized for a two-line title (the real one follows the title's length),
 * and the ground is the flat base ground where the app's stage adds faint colour washes over it.
 */
const AMBIENT_CONTROLS: LabLayout["controls"] = [
  { role: "seek", rect: [330, 657, 620, 35], shown: true },
  { role: "transport", rect: [562, 706, 156, 56], shown: true },
  { role: "trailing", rect: [996, 716, 188, 36], shown: true },
  { role: "upNext", rect: [96, 710, 200, 48], shown: true },
];

const AMBIENT_SIDE: LabLayout = {
  id: "ambient-side",
  width: 1280,
  height: 800,
  cover: [170, 125, 400, 400],
  radius: 20,
  coverShown: true,
  place: "center",
  tile: [170, 125, 400, 400],
  mask: null,
  floor: 657,
  hush: [[650, 239, 440, 171]],
  controls: AMBIENT_CONTROLS,
};

/*
 * The app's ambient stage at 1280 x 800 with the corner tile: the cover (13vh, 12 px radius) and the title
 * block sit top-left at 6vh and 5.6vh, and the chrome along the foot is unchanged.
 * - Tile: 104 px at x 48, y 45.
 * - Hush: the title block beside the tile, after the 17.6 px gap (2.2vh): about 300 x 104 px for a one-line
 *   26 px title with the source label, artist and album lines.
 * - ambient-corner: the scenes frame themselves on the tile.
 * - ambient-anchor: the scenes frame themselves on an invisible anchor at the side layout's cover size, centred
 *   in the space above the chrome, and the tile is drawn over the stage like the chrome.
 */
const CORNER_TILE: Rect = [48, 45, 104, 104];
const CORNER_RADIUS = 12;
const CORNER_HUSH: Rect = [170, 45, 300, 104];

const AMBIENT_CORNER: LabLayout = {
  id: "ambient-corner",
  width: 1280,
  height: 800,
  cover: CORNER_TILE,
  radius: CORNER_RADIUS,
  coverShown: true,
  place: "center",
  tile: CORNER_TILE,
  mask: null,
  floor: 657,
  hush: [CORNER_HUSH],
  controls: AMBIENT_CONTROLS,
};

const AMBIENT_ANCHOR: LabLayout = {
  id: "ambient-anchor",
  width: 1280,
  height: 800,
  cover: [440, 125, 400, 400],
  radius: 20,
  coverShown: false,
  place: "corner",
  tile: CORNER_TILE,
  mask: null,
  floor: 657,
  hush: [CORNER_HUSH],
  controls: AMBIENT_CONTROLS,
};

/** The layout as the stage reports it for a kind's tile mode: the real art counts as shown only when the kind leaves it be. */
export function withTileMode(layout: LabLayout, mode: CoverTileMode): LabLayout {
  return { ...layout, coverShown: layout.coverShown && mode === "show" };
}

/** Where a layout's visible cover tile sits: its cover rect, or the corner tile when the cover rect is an anchor. */
export function tileOf(id: LabLayoutId): { rect: Rect; radius: number } {
  if (id === "ambient-anchor") return { rect: CORNER_TILE, radius: CORNER_RADIUS };
  if (id === "player-corner") return { rect: PLAYER_CORNER_TILE, radius: PLAYER_CORNER.radius };
  const { cover, radius } = LAB_LAYOUTS[id];
  return { rect: cover, radius };
}

// The thumbnail stage: the ambient stage scaled to 680 x 424 (twice the 340 x 212 still), with the cover
// shrunk to 30% of the height around the ambient cover's centre, so the visualizer carries the picture.
const THUMB_SCALE = 680 / 1280;
const THUMB_COVER = 128;
const THUMB_COVER_RECT: Rect = [
  Math.round((AMBIENT.cover[0] + AMBIENT.cover[2] / 2) * THUMB_SCALE - THUMB_COVER / 2),
  Math.round((AMBIENT.cover[1] + AMBIENT.cover[3] / 2) * THUMB_SCALE - THUMB_COVER / 2),
  THUMB_COVER,
  THUMB_COVER,
];
export const THUMB_LAYOUT: LabLayout = {
  id: "ambient",
  width: 680,
  height: 424,
  cover: THUMB_COVER_RECT,
  radius: 10,
  coverShown: true,
  place: "center",
  tile: THUMB_COVER_RECT,
  mask: null,
  floor: AMBIENT.floor === null ? null : Math.round(AMBIENT.floor * THUMB_SCALE),
  hush: AMBIENT.hush.map(([x, y, w, h]): LabLayout["cover"] => [x * THUMB_SCALE, y * THUMB_SCALE, w * THUMB_SCALE, h * THUMB_SCALE]),
  // A tile shows no chrome.
  controls: [],
};

export const LAB_LAYOUTS: Record<LabLayoutId, LabLayout> = {
  player: PLAYER,
  "player-corner": PLAYER_CORNER,
  ambient: AMBIENT,
  "ambient-side": AMBIENT_SIDE,
  "ambient-corner": AMBIENT_CORNER,
  "ambient-anchor": AMBIENT_ANCHOR,
};

/** Paints the reference cover, a sunset gradient with a sun disc, onto a square canvas. */
export function paintCover(size: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const x = c.getContext("2d");
  if (!x) throw new Error("2d context unavailable");
  const s = size;
  const angle = (165 * Math.PI) / 180;
  const dir = [Math.sin(angle), -Math.cos(angle)];
  const half = ((Math.abs(dir[0]) + Math.abs(dir[1])) * s) / 2;
  const lin = x.createLinearGradient(s / 2 - dir[0] * half, s / 2 - dir[1] * half, s / 2 + dir[0] * half, s / 2 + dir[1] * half);
  lin.addColorStop(0, "#2a8aa0");
  lin.addColorStop(0.55, "#1b4560");
  lin.addColorStop(1, "#14283f");
  x.fillStyle = lin;
  x.fillRect(0, 0, s, s);
  const ellipse = (cx: number, cy: number, rx: number, ry: number, stops: [number, string][]) => {
    x.save();
    x.translate(cx * s, cy * s);
    x.scale(rx, ry);
    const g = x.createRadialGradient(0, 0, 0, 0, 0, s);
    for (const [o, col] of stops) g.addColorStop(o, col);
    x.fillStyle = g;
    x.fillRect(-s * 2, -s * 2, s * 4, s * 4);
    x.restore();
  };
  ellipse(0.78, 0.72, 0.7, 0.6, [[0, "rgba(224,100,79,1)"], [0.62, "rgba(224,100,79,0)"]]);
  ellipse(0.3, 0.22, 0.6, 0.5, [[0, "rgba(246,201,138,0.9)"], [0.6, "rgba(246,201,138,0)"]]);
  const sun = x.createRadialGradient(0.5 * s, 0.58 * s, 0, 0.5 * s, 0.58 * s, 0.7525 * s);
  sun.addColorStop(0, "#f9dba8");
  sun.addColorStop(0.11, "#f9dba8");
  sun.addColorStop(0.115, "rgba(249,219,168,0)");
  sun.addColorStop(1, "rgba(249,219,168,0)");
  x.fillStyle = sun;
  x.fillRect(0, 0, s, s);
  return c;
}

/** The reference cover as GL-ready pixels, flipped the way the app's cover reader flips them. */
export function coverPixels(): Promise<ImageBitmap> {
  return createImageBitmap(paintCover(512), { imageOrientation: "flipY" });
}

/** Reads a color token as sRGB in 0..1 under the current theme. */
function tokenRgb(token: string): [number, number, number] {
  const el = document.createElement("div");
  el.style.color = `var(${token})`;
  document.body.appendChild(el);
  const m = getComputedStyle(el).color.match(/[\d.]+/g);
  el.remove();
  return m && m.length >= 3 ? [Number(m[0]) / 255, Number(m[1]) / 255, Number(m[2]) / 255] : [0, 0, 0];
}

/** Stamps the theme on the document, the way the app does. */
export function applyTheme(theme: LabTheme): void {
  document.documentElement.dataset.theme = theme;
}

/** The theme a kind draws in: a dark-only kind takes the dark one whichever was asked for. */
export function sceneTheme(darkOnly: boolean, theme: LabTheme): LabTheme {
  return darkOnly ? "dark" : theme;
}

/** The theme's ground as an sRGB triple, for the layout: the base ground in ambient, the panel in the Player. */
export function groundOf(layout: LabLayoutId): [number, number, number] {
  return tokenRgb(isAmbientLayout(layout) ? "--bg" : "--surface");
}

/** The frame a still render takes: the rest signal, the reference cover and palette, and the theme grounds. */
export function labFrame(theme: LabTheme, layout: LabLayoutId, cover: ImageBitmap): Frame {
  return {
    t: LAB_T,
    dt: 1 / 60,
    sig: restSignal(),
    palette: paletteFloats(COVER_PALETTE),
    light: theme === "light",
    ambient: isAmbientLayout(layout),
    still: true,
    playing: true,
    fine: null,
    cover,
    mirrored: false,
    backing: tokenRgb(theme === "light" ? "--surface-2" : "--sunken"),
    ground: groundOf(layout),
    progress: LAB_T / SONG_SECONDS,
    position: LAB_T,
    trackSeq: 0,
    words: LAB_WORDS,
  };
}
