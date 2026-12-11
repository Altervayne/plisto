/*
 * Sprite Sheet: pixel art, one sprite per cover, every cover on the same 24 cell grid.
 */

// -- Local Imports --
import * as K from "../kit";

// -- Type Imports --
import type { CoverContext, CoverDef, Ctx } from "../kit";

const N = 24, WALL = 17, INK = "#15121f", CREAM = "#f7eed6";

// One palette for the whole sheet: ramps of dark, mid, light. A cover takes one ramp for its ground,
// one for its sprite and at most one more for a second part; ink and cream are shared by all.
const RAMP = {
  red: ["#8a1f3f", "#dc3f4e", "#f98f76"], fire: ["#c5352d", "#f0862a", "#fbdc5a"], gold: ["#a9651a", "#f0b62c", "#fdea8e"],
  green: ["#1d5244", "#44a355", "#aede6c"], teal: ["#164558", "#2c96a0", "#92e0cb"], blue: ["#1d2b63", "#3a6cd0", "#8cbcf4"],
  violet: ["#35235f", "#7c52c4", "#c9a6f0"], pink: ["#6e2058", "#d4549c", "#f8abc8"], grey: ["#3c3c4e", "#8c8ca0", "#d2d2dc"],
  wood: ["#4a2a1c", "#93603a", "#d6a670"], sand: ["#8f6c4a", "#dcbc8c", "#f4e4c0"],
};

type Ramp = keyof typeof RAMP;

interface SpriteSpec {
  rows: string[];
  ground: Ramp;
  sub: Ramp;
  acc?: Ramp;
  hover?: boolean;
  /** Light ground: the wall takes the mid tone and the floor the dark one. */
  flip?: boolean;
}

function disc(r: number, tone: (x: number, y: number) => string): string[] {
  const rows: string[] = [];
  for (let y = -r; y <= r; y++) {
    let s = "";
    for (let x = -r; x <= r; x++) s += x * x + y * y <= r * r + r * 0.6 ? tone(x, y) : ".";
    rows.push(s);
  }
  return rows;
}

/** Rows for a stack of 4 cell blocks; each block has the same bevel: lit top and left, dark bottom and right. */
function blocks(layout: string[]): string[] {
  const bevel: Record<string, string[]> = { s: ["lllm", "lmmd", "lmmd", "mddd"], a: ["LLLM", "LMMD", "LMMD", "MDDD"] }, rows: string[] = [];
  layout.forEach((line) => {
    for (let j = 0; j < 4; j++) {
      let s = "";
      for (let i = 0; i < line.length; i++) s += bevel[line.charAt(i)] ? bevel[line.charAt(i)][j] : "....";
      rows.push(s);
    }
  });
  return rows;
}

/**
 * Paints one cover of the sheet. Every cover follows the same rules: a wall and a floor from one ramp
 * with one dithered row between them, a sprite of at most 18 cells lit from the top left, a one cell
 * ink outline, and a dithered shadow on the floor.
 */
function sprite(c: Ctx, k: CoverContext, o: SpriteSpec): void {
  const S = k.size, g = k.p(RAMP[o.ground]), sub = k.p(RAMP[o.sub]), acc = k.p(RAMP[o.acc || o.sub]);
  const cols: Record<string, string> = { l: sub[2], m: sub[1], d: sub[0], L: acc[2], M: acc[1], D: acc[0], W: CREAM, K: INK };
  const wall = o.flip ? g[1] : g[0], floor = o.flip ? g[0] : g[1];
  // Cell edges snap to device pixels, so a cell is never blurred across two of them.
  function at(i: number): number {
    return (Math.round((i * S) / N) * 100) / S;
  }
  function px(i: number, j: number, col: string, w?: number): void {
    if (i < 0 || j < 0 || i >= N || j >= N) return;
    const x = at(i), y = at(j);
    c.fillStyle = col;
    c.fillRect(x, y, at(i + (w || 1)) - x, at(j + 1) - y);
  }

  c.fillStyle = wall;
  c.fillRect(0, 0, 100, 100);
  for (let j = WALL + 1; j < N; j++) px(0, j, floor, N);
  for (let i = 0; i < N; i++) if (i % 2) px(i, WALL, floor);

  const rows = o.rows, h = rows.length;
  let w = 0;
  rows.forEach((r) => {
    w = Math.max(w, r.length);
  });
  // A hovering sprite is caught on one of two frames of its bob.
  const ox = Math.floor((N - w) / 2), oy = (o.hover ? 16 - (k.seeded && k.v() < 0.5 ? 1 : 0) : 19) - h + 1;
  const map: Record<string, string> = {};
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < rows[j].length; i++) {
      const ch = rows[j].charAt(i);
      if (cols[ch]) map[ox + i + "," + (oy + j)] = cols[ch];
    }
  }

  // A few loose cells on the wall, kept clear of the sprite.
  const r = k.seeded ? k.v : k.r;
  for (let s = 0; s < 7; s++) {
    const sx = Math.floor(r() * N), sy = Math.floor(r() * (WALL - 1));
    if (sx >= ox - 2 && sx < ox + w + 2 && sy >= oy - 2) continue;
    px(sx, sy, g[o.flip ? 2 : 1]);
  }

  // The shadow is ink dithered onto the floor: tight under a standing sprite, smaller under a hovering one.
  const sw = o.hover ? w - 4 : w, sx0 = Math.floor((N - sw) / 2) + (o.hover ? 0 : 1), sy0 = o.hover ? 20 : 21;
  for (let i = 0; i < sw; i++) {
    if ((i + sy0) % 2 === 0) px(sx0 + i, sy0, INK);
    if (i > 1 && i < sw - 2 && (i + sy0) % 2) px(sx0 + i, sy0 + 1, INK);
  }

  for (const key in map) {
    const q = key.split(","), x = +q[0], y = +q[1];
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach((d) => {
      if (!map[x + d[0] + "," + (y + d[1])]) px(x + d[0], y + d[1], INK);
    });
  }
  for (const key in map) {
    const q = key.split(",");
    px(+q[0], +q[1], map[key]);
  }
}

function cover(id: string, name: string, o: SpriteSpec): CoverDef {
  return [id, name, (c, k) => sprite(c, k, o)];
}

export const sprites = K.defineType("sprites", [
  cover("heart", "Last Heart", { ground: "violet", sub: "red", hover: true, rows: [
    "..lll.....mmm..",
    ".lllmm...mmmmm.",
    "llWWmmm.mmmmmmd",
    "llWmmmmmmmmmmmd",
    "llmmmmmmmmmmmmd",
    "lmmmmmmmmmmmmdd",
    "lmmmmmmmmmmmmdd",
    ".mmmmmmmmmmmdd.",
    "..mmmmmmmmmdd..",
    "...mmmmmmmdd...",
    "....mmmmmdd....",
    ".....mmmdd.....",
    "......mdd......",
    ".......d......."] }),
  cover("invader", "Third Wave", { ground: "grey", sub: "green", hover: true, rows: [
    "...l........m...",
    "....l......m....",
    "...llmmmmmmmm...",
    "..llmmmmmmmmmd..",
    ".llmmmmmmmmmmmd.",
    ".lmWWKmmmmWWKmd.",
    "lmmWWKmmmmWWKmmd",
    "lmmmmmmmmmmmmmmd",
    "lmmmmmmmmmmmmmdd",
    "l.mmmmmmmmmmmd.d",
    "l.md........dd.d",
    "...mmm....ddd..."] }),
  cover("house", "Overworld", { ground: "green", sub: "sand", acc: "red", rows: [
    ".......LM.......",
    "......LMMM..mm..",
    ".....LMMMMM.md..",
    "....LMMMMMMMmd..",
    "...LMMMMMMMMMD..",
    "..LMMMMMMMMMMMD.",
    ".LMMMMMMMMMMMMMD",
    "DDDDDDDDDDDDDDDD",
    ".llllllllllllmd.",
    ".lWKllllllWKlmd.",
    ".lKKllDDDlKKlmd.",
    ".lllllDMDllllmd.",
    ".lllllDMDllllmd."] }),
  cover("handheld", "Pocket Hills", { ground: "teal", sub: "grey", acc: "green", rows: [
    "llllllllllll",
    "lmmmmmmmmmmd",
    "lmKKKKKKKKmd",
    "lmKLLLLLWKmd",
    "lmKLLLLLLKmd",
    "lmKLLMMLLKmd",
    "lmKMMMMMDKmd",
    "lmKMDDDDDKmd",
    "lmKKKKKKKKmd",
    "lmmmmmmmmmmd",
    "lmmKmmmmmmmd",
    "lmKKKmmmmKmd",
    "lmmKmmmKmmmd",
    "lmmmmmmmmmmd",
    "ldddddddddd."] }),
  cover("ship", "Sector Nine", { ground: "pink", sub: "blue", acc: "fire", hover: true, rows: [
    ".......l.......",
    "......lmd......",
    "......lmd......",
    ".....lmmmd.....",
    ".....lWWmd.....",
    ".....lWKmd.....",
    "....llmmmdd....",
    "...llmmmmmdd...",
    "..llmmmmmmmdd..",
    ".llmmmmmmmmmdd.",
    "llmmdmmmmmdmmdd",
    "lmmd.dmmmd.dmmd",
    "lmd...LML...dmd",
    ".......M......."] }),
  cover("sun", "Coast Road", { ground: "violet", sub: "fire", hover: true, rows: disc(7, (x, y) => {
    // The sun sets in slats: the bands of light thin out towards the bottom.
    return y === 1 || y === 4 || y === 6 ? "K" : y < -3 ? "l" : y < 1 ? (x + y < -6 ? "l" : "m") : "d";
  }) }),
  cover("castle", "Keep", { ground: "red", sub: "grey", acc: "fire", rows: [
    ".......KLL......",
    ".......KLM......",
    ".......K........",
    ".....l.mm.d.....",
    ".....lmmmmd.....",
    ".....lmKKmd.....",
    "l.m.dlmKKmdl.m.d",
    "lmmmdlmmmmdlmmmd",
    "lmLmdlmmmmdlmKmd",
    "lmLmdlmmmmdlmKmd",
    "lmmmmmmmmmmmmmmd",
    "lmmmmmmKKmmmmmmd",
    "lmmmmmKKKKmmmmmd",
    "lmmmmmKKKKmmmmmd",
    "ldddddKKKKdddddd"] }),
  cover("blocks", "Line Clear", { ground: "grey", sub: "teal", acc: "pink", rows: blocks(["..a.", "saaa", "sss."]) }),
  cover("ghost", "Dot Maze", { ground: "blue", sub: "pink", hover: true, rows: [
    "....llmmmm....",
    "..llmmmmmmmm..",
    ".llmmmmmmmmmd.",
    ".lmmmmmmmmmmd.",
    "lmWWWmmmWWWmmd",
    "lmWWKmmmWWKmmd",
    "lmWWKmmmWWKmmd",
    "lmmmmmmmmmmmmd",
    "lmmmmmmmmmmmmd",
    "lmmmmmmmmmmmdd",
    "lmmmmmmmmmmmdd",
    "lmmmmmmmmmmddd",
    "lmmd.mmmd.mmdd",
    "lm....md....dd"] }),
  cover("sword", "Starter Sword", { ground: "wood", sub: "grey", acc: "gold", rows: [
    "..............ll",
    "............lWmd",
    "...........lWmd.",
    "..........lWmd..",
    ".........lWmd...",
    "........lWmd....",
    ".......lWmd.....",
    "..M...lWmd......",
    "..LM.lWmd.......",
    "...LMlmd........",
    "....LMd.........",
    "...DMLM.........",
    "..DMD.LM........",
    ".DMD...M........",
    "LMD.............",
    "ML.............."] }),
  cover("floppy", "Save File", { ground: "sand", sub: "blue", acc: "grey", flip: true, rows: [
    "lllllllllllll..",
    "lmmLLLLLLLMmmd.",
    "lmmLLLLKKLMmmmd",
    "lmmLLLLKKLMmmmd",
    "lmmLLLLLLLMmmmd",
    "lmmmmmmmmmmmmmd",
    "lmmmmmmmmmmmmmd",
    "lmWWWWWWWWWWWmd",
    "lmWWWWWWWWWWWmd",
    "lmWMMMMMMMMMWmd",
    "lmWWWWWWWWWWWmd",
    "lmWMMMMMMWWWWmd",
    "lmWWWWWWWWWWWmd",
    "lmWWWWWWWWWWWmd",
    "ldddddddddddddd"] }),
  cover("campfire", "Save Point", { ground: "blue", sub: "fire", acc: "wood", rows: [
    "......m.......",
    ".....mm.......",
    ".....mmm...m..",
    "....mmlm..mm..",
    "...dmllmm.m...",
    "...mllllmm....",
    "..dmlWWlmmd...",
    "..dmlWWllmd...",
    "..dmmllllmd...",
    "...ddmllmd....",
    ".LLMMMMMMMMMD.",
    "LMMMDMMMMDMMMD",
    ".DDDDDDDDDDDD."] }),
  cover("planet", "World Three", { ground: "blue", sub: "teal", acc: "gold", hover: true, rows: (() => {
    const rows = disc(5, (x, y) => (x + y < -4 ? "l" : x + y > 3 ? "d" : (y === -2 || y === 3) && x > -3 ? "d" : "m"));
    // The ring passes behind the planet above its middle and in front of it below.
    return rows.map((row, j) => {
      const y = j - 5;
      let s = "";
      for (let x = -8; x <= 8; x++) {
        const a = Math.abs(x), on = (y === -1 && a >= 6 && a <= 7) || (y === 0 && a === 8) || (y === 1 && a >= 6 && a <= 7) || (y === 2 && a <= 5);
        s += on ? (x < 0 ? "L" : "M") : a <= 5 ? row.charAt(x + 5) : ".";
      }
      return s;
    });
  })() }),
  cover("mushroom", "One Up", { ground: "green", sub: "red", acc: "sand", rows: [
    ".....llmmmm.....",
    "...llWWmmmmmm...",
    "..llWWWmmmmWWd..",
    ".lmmWWWmmmmWWmd.",
    ".lmmmWmmmmmmWmd.",
    "lmmmmmmmWWmmmmmd",
    "lmWWmmmWWWWmmmmd",
    "lmWWmmmWWWWmmmdd",
    "lmmmmmmmWWmmmddd",
    ".dddLLLLLLLLddd.",
    "...LLLKLLKLLM...",
    "...LLLKLLKLLM...",
    "...LLLLLLLLMM...",
    "....LLLLLLMM...."] }),
  cover("potion", "Elixir", { ground: "teal", sub: "violet", acc: "wood", rows: [
    "....MMMM....",
    "....LMMD....",
    "...WWWWWW...",
    "....WWWW....",
    "....WWWW....",
    "...WWWWWW...",
    "..WWWWWWWW..",
    ".lllmmmmmmd.",
    "lllWmmmmmmdd",
    "llWmmmmmmmdd",
    "llmmmmmmmmdd",
    "lmmmmmmWmmdd",
    "lmmmmmmmmddd",
    ".mmmmmmmddd.",
    "..mddddddd.."] }),
  cover("cherry", "Fruit Bonus", { ground: "gold", sub: "red", acc: "green", flip: true, rows: [
    ".........MMLL..",
    "........MLLLLM.",
    ".......DMMMMM..",
    "......D..D.....",
    ".....D...D.....",
    "....D.....D....",
    "...D......D....",
    "..lmmm...lmmm..",
    ".lWmmmm.lWmmmm.",
    "lWmmmmmdlmmmmmd",
    "lmmmmmmdlmmmmmd",
    "lmmmmmddlmmmmdd",
    ".mmmddd.mmmddd.",
    "..ddd....ddd..."] }),
  cover("gem", "Rare Drop", { ground: "wood", sub: "teal", hover: true, rows: [
    "...lllllllll...",
    "..lWWlmmmmmmd..",
    ".lWWlmmmmmmmmd.",
    "lllllmmmmmddddd",
    ".lmmmlmmmmdmmd.",
    "..lmmlmmmdmmd..",
    "...lmmlmmdmd...",
    "....lmlmdmd....",
    ".....lmmdd.....",
    "......lmd......",
    ".......d......."] }),
  cover("star", "Bonus Stage", { ground: "red", sub: "gold", hover: true, rows: [
    ".......l.......",
    "......lml......",
    "......lmd......",
    ".....lmmmd.....",
    "lllllmmmmmddddd",
    ".lmmmmmmmmmmmd.",
    "..lmmKmmmKmmd..",
    "...lmKmmmKmd...",
    "...lmmmmmmmd...",
    "..lmmmmmmmmmd..",
    "..lmmmmdmmmmd..",
    ".lmmmdd.ddmmmd.",
    ".lmdd.....ddmd.",
    ".ld.........dd."] }),
]);
