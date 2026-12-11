/*
 * Fault Line's wall, cast once per layout and theme: every panel, the base course under the controls and the plaques
 * behind the words, on one canvas wider than the stage. The frame cuts each panel out of it and sets it where the
 * faults have pushed it.
 */

// -- Local Imports --
import { concrete, guards, offscreen, rng, tones } from "../shared/concrete";
import { PAD, planWall } from "./panels";

// -- Type Imports --
import type { Ctx2D, Guards, Scratch, Tones } from "../shared/concrete";
import type { MockStage } from "../shared/mockStage";
import type { Panel } from "./panels";
import type { VisRect } from "../../../../../visRuntime/protocol";

export interface Wall {
  G: Guards;
  light: boolean;
  T: Tones;
  // The cast wall, PAD wider than the stage on each side.
  cast: OffscreenCanvas;
  panels: Panel[];
  faults: number;
  edges: [number, number, number, number][];
  plaques: VisRect[];
  floor: number;
  // A fifth-size canvas the gaps are drawn into at night, to bloom back over the wall.
  glow: [OffscreenCanvas, Ctx2D];
}

export function buildWall(st: MockStage, scratch: Scratch): Wall {
  const { w: W, h: H, dpr } = st;
  const light = st.light === 1;
  const G = guards(st);
  const plan = planWall(G, W, H, st.layout === "ambient", rng(13));
  const base = light ? [186, 182, 174] : [46, 47, 51];
  const [cast, g] = offscreen(scratch, W + PAD * 2, H, dpr);
  g.translate(PAD, 0);
  const pour = (q: VisRect, seed: number, dir: "h" | "v", tone: number, ties: number, stains = 0.9) => {
    concrete(g, q[0], q[1], q[2], q[3], { base: base.map((v) => v + tone), seed, dir, board: dir === "v" ? 9 : 8, light, ties, stains });
    // A lit arris on the top and left, a shaded one on the bottom and right.
    g.fillStyle = light ? "rgba(255,255,255,0.75)" : "rgba(255,255,255,0.16)";
    g.fillRect(q[0], q[1], q[2], 1.6);
    g.fillRect(q[0], q[1], 1.6, q[3]);
    g.fillStyle = light ? "rgba(30,34,50,0.45)" : "rgba(0,0,0,0.7)";
    g.fillRect(q[0], q[1] + q[3] - 2.2, q[2], 2.2);
    g.fillRect(q[0] + q[2] - 2.2, q[1], 2.2, q[3]);
  };
  plan.panels.forEach((p, i) => {
    if (!p.gone) pour(p.q, 100 + i, p.dir, p.tone, p.ties);
  });
  // The base course under the controls: one long cast, never moves.
  pour([-PAD, plan.floor + 1.5, W + PAD * 2, H - plan.floor], 7, "h", light ? 30 : -6, 0, 0);
  for (const p of plan.plaques) pour(p, 300 + Math.round(p[0]), "h", light ? 22 : -4, 0);
  return { G, light, T: tones(light), cast, ...plan, glow: offscreen(scratch, Math.ceil(W / 5), Math.ceil(H / 5), 1) };
}
