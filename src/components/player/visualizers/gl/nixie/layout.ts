/*
 * Where Nixie's parts sit on the stage: the TIME and BEATS digit modules in the largest free spots (or one shared
 * module when only one fits), then the bargraph tubes in banks of four across the stage. A tube stops short of the
 * modules and the words, and one left with only a stub is dropped, as are the stubs behind a centered Player cover.
 * Found once per stage geometry.
 */

// -- Local Imports --
import { analogFrame, spots } from "../shared/analog";
import { quietRects } from "../shared/rings";

// -- Type Imports --
import type { MockStage } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** The printed dB scale beside each bank, top first. */
export const DB_MARKS: readonly string[] = ["+3", "0", "-3", "-6", "-10", "-20"];

// The tube's glass width.
export const TUBE_W = 18;

/** A tube's centre frequency on a log scale from 32 Hz to 16 kHz, rounded the way a panel prints it. */
export function hzLabel(u: number): string {
  const v = 32 * Math.pow(500, u);
  const r = (x: number) => Number(x.toPrecision(2));
  return v >= 1000 ? `${r(v / 1000)}k` : String(r(v));
}

export type ModuleRole = "time" | "beats" | "both";

export interface NixieModule {
  role: ModuleRole;
  label: string;
  // The first tube's left edge, the tubes' top, one tube's pitch and height, and the row's width.
  x0: number;
  y0: number;
  dw: number;
  dh: number;
  tot: number;
  // A colon's width as a share of the pitch.
  colon: number;
  // What the tubes keep off: the window with its label.
  box: VisRect;
}

export interface NixieTube {
  i: number;
  bank: number;
  x: number;
  cx: number;
  top: number;
  bot: number;
}

export interface NixieLayout {
  mods: NixieModule[];
  tubes: NixieTube[];
  // Every tube position across the stage, drawn or not, so the band spread does not depend on the drops.
  n: number;
}

// Digit counts with colon slots: TIME is m:ss, BEATS three digits, the shared module both behind one more colon.
const SLOTS: Record<ModuleRole, { count: number; colon: boolean }> = {
  time: { count: 4, colon: true },
  beats: { count: 3, colon: false },
  both: { count: 8, colon: true },
};

const LABELS: Record<ModuleRole, string> = { time: "TIME", beats: "BEATS", both: "TIME  :  BEATS" };

/** A module fitted to a free rect, or null when its tubes would be too small to read. */
function moduleIn(r: VisRect, role: ModuleRole): NixieModule | null {
  const { count, colon: hasColon } = SLOTS[role];
  const colon = hasColon ? 0.45 : 0;
  const units = count - (colon ? 1 : 0) + colon;
  const dw = Math.min(r[2] / (units + 0.5), (r[3] - 26) / 1.75, 96);
  if (dw < 22) return null;
  const dh = dw * 1.7;
  const tot = dw * units;
  const x0 = r[0] + (r[2] - tot) / 2;
  const y0 = r[1] + (r[3] - dh - 22) / 2 + 4;
  return { role, label: LABELS[role], x0, y0, dw, dh, tot, colon, box: [x0 - 14, y0 - 14, tot + 28, dh + 40] };
}

const fit = (u: number) => (r: VisRect) => Math.min(r[2] / u, (r[3] - 26) / 1.75);

const apart = (p: VisRect, q: VisRect) => p[0] >= q[0] + q[2] || q[0] >= p[0] + p[2] || p[1] >= q[1] + q[3] || q[1] >= p[1] + p[3];

function layModules(st: MockStage): NixieModule[] {
  const F = analogFrame(st);
  const g = st.geo;
  const m = g.mask;
  // Clear of the top edge and of the feather at the mask edges.
  const edges: VisRect[] = [[F.x0, 0, F.w, 14]];
  if (m) edges.push([m[0], 0, 22, st.h], [m[0] + m[2] - 22, 0, 22, st.h]);
  // The tall columns beside a centered cover win on area but give narrow tubes; the squarer spots found without
  // them often hold larger digits, so both sets compete on digit size.
  const sp = spots(st, 6, { extra: edges }).concat(spots(st, 6, { extra: edges, minAspect: 0.4 }));
  // Above a centered cover: the band over it, either side of the source label.
  if (g.place !== "corner") {
    const cy = g.cover[1];
    const over = g.hush.filter((r) => r[1] < cy).map((r): VisRect => [r[0], 0, r[2], r[1] + r[3]]);
    sp.push(...spots(st, 2, { extra: edges.concat([[F.x0, cy - 4, F.w, st.h]], over) }));
  }
  const a = sp.slice().sort((p, q) => fit(3.9)(q) - fit(3.9)(p))[0];
  if (!a) return [];
  const rest = sp.filter((r) => r !== a && apart(r, a)).sort((p, q) => fit(3.5)(q) - fit(3.5)(p))[0];
  const mods = rest && fit(3.5)(rest) >= 24 ? [moduleIn(a, "time"), moduleIn(rest, "beats")] : [moduleIn(a, "both")];
  return mods.filter((x): x is NixieModule => x !== null);
}

/**
 * True when a centered cover has its words right beside it, as a small tile in the stage's corner does. The tile
 * then joins its words as one stop, the way the corner place joins them.
 */
function tileBesideWords(g: MockStage["geo"]): boolean {
  const t = g.tile;
  return g.place !== "corner" && g.hush.some((r) => r[0] > t[0] && r[0] - (t[0] + t[2]) < 48 && r[1] < t[1] + t[3] && r[1] + r[3] > t[1]);
}

export function layNixie(st: MockStage): NixieLayout {
  const F = analogFrame(st);
  const mods = layModules(st);
  const pitch = st.layout === "player" ? 34 : 40;
  const banks = Math.max(2, Math.floor((F.w - 40) / (pitch * 4 + pitch * 0.9)));
  const n = banks * 4;
  const bankW = pitch * 4;
  const gapW = (F.w - banks * bankW) / banks;
  const top = 30;
  const bot = F.floor - 30;
  const covered = st.layout === "player" && st.geo.place !== "corner" ? [st.geo.cover] : [];
  const quiet = quietRects(tileBesideWords(st.geo) ? { ...st.geo, place: "corner" } : st.geo);
  const stops = mods.map((md) => md.box).concat(quiet.concat(covered).map((r): VisRect => [r[0] - 6, r[1] - 6, r[2] + 12, r[3] + 12]));
  const tubes: NixieTube[] = [];
  for (let i = 0; i < n; i++) {
    const bank = Math.floor(i / 4);
    const cx = F.x0 + gapW / 2 + bank * (bankW + gapW) + ((i % 4) + 0.5) * pitch;
    const x = cx - TUBE_W / 2;
    let t0 = top;
    let t1 = bot;
    for (const s of stops) {
      if (x + TUBE_W + 14 < s[0] || x - 14 > s[0] + s[2]) continue;
      if (s[1] + s[3] / 2 < (top + bot) / 2) t0 = Math.max(t0, s[1] + s[3] + 12);
      else t1 = Math.min(t1, s[1] - 12);
    }
    if (t1 - t0 < Math.max(110, (bot - top) * 0.36)) continue;
    tubes.push({ i, bank, x, cx, top: t0, bot: t1 });
  }
  return { mods, tubes, n };
}
