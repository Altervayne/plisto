/*
 * Loads a scene module the registry does not hold, so a scene can be drawn and measured before it is
 * wired in. A scene id `neon-highway` resolves to `gl/neonHighway.ts`, which exports `createNeonHighway`. The
 * scene draws the way the whole-stage kinds do: an opaque image with a normal blend in both themes. It also
 * holds the lab's renderer opening and the per-kind blend and dark-only answers, which cover a scene and a
 * registered kind alike.
 */

// -- Local Imports --
import {
  createRenderer,
  type Renderer,
  type SceneResolver,
  type SceneSource,
} from "../../components/player/visualizers/gl/renderer";
import { blendModeFor, registryScene } from "../../components/player/visualizers/gl/registryScene";
import { LAB_LAYOUTS, withTileMode, type LabLayoutId } from "./labScene";

// -- State Imports --
import { coverTileMode, isDarkOnly, type GlKind, type VisualizerKind } from "../../state/player/visualizerKind";

// -- Type Imports --
import type { Candidate, Kit } from "../../components/player/visualizers/gl/kit";
import type { CoverTileMode, GlBlendMode } from "../../state/player/visualizerRegistry";

const MODULES = import.meta.glob<Record<string, unknown>>(
  ["../../components/player/visualizers/gl/*.ts", "!../../components/player/visualizers/gl/*.test.ts"],
);

/** A loaded scene: its source for the renderer, whether it has no light look, and what it does with the cover tile. */
export interface LabScene {
  id: string;
  source: SceneSource;
  darkOnly: boolean;
  tile: CoverTileMode;
}

function camel(id: string): string {
  return id.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

/** Imports the module for `id` and reads its factory. Throws when the convention is not met. */
export async function loadScene(id: string, darkOnly: boolean, tile: CoverTileMode = "show"): Promise<LabScene> {
  const name = camel(id);
  const load = MODULES[`../../components/player/visualizers/gl/${name}.ts`];
  if (!load) throw new Error(`no scene module gl/${name}.ts`);
  const mod = await load();
  const pascal = name[0].toUpperCase() + name.slice(1);
  const create = mod[`create${pascal}`];
  if (typeof create !== "function") throw new Error(`gl/${name}.ts does not export create${pascal}`);
  return {
    id,
    darkOnly,
    tile,
    source: {
      factory: create as (kit: Kit) => Candidate,
      descriptor: {
        fillsStage: true,
        blend: { light: "normal", dark: "normal" },
        composite: { light: "image", dark: "image" },
      },
    },
  };
}

/** A renderer resolver that answers `scene` for its id and the registry for every other kind. */
export function resolverWith(scene: LabScene | null): SceneResolver<string> {
  return (kind) => (scene && kind === scene.id ? scene.source : registryScene(kind as GlKind));
}

/** What the stage does with the cover art for `kind` on a layout: a scene says so itself, a registered kind by its declaration. */
export function tileModeOf(scene: LabScene | null, kind: string, layoutId: LabLayoutId): CoverTileMode {
  if (scene && kind === scene.id) return scene.tile;
  return coverTileMode(kind as VisualizerKind, LAB_LAYOUTS[layoutId].place, true);
}

/** A renderer on its own canvas, fitted to a layout as the app reports it for `kind`: a fresh one per render, so no state leaks between kinds. */
export function openLab(
  scene: LabScene | null,
  kind: string,
  layoutId: LabLayoutId,
): { canvas: HTMLCanvasElement; renderer: Renderer<string> } {
  const canvas = document.createElement("canvas");
  const renderer = createRenderer(canvas, resolverWith(scene));
  if (!renderer) throw new Error("WebGL2 unavailable");
  renderer.fit(withTileMode(LAB_LAYOUTS[layoutId], tileModeOf(scene, kind, layoutId)));
  return { canvas, renderer };
}

/** The blend a kind's layer takes over the stage: the scene's own, or the registry's. */
export function blendOf(scene: LabScene | null, kind: string, light: boolean): GlBlendMode {
  if (scene && kind === scene.id) return light ? scene.source.descriptor.blend.light : scene.source.descriptor.blend.dark;
  return blendModeFor(kind as GlKind, light);
}

/** Whether a kind has no light look, so the lab draws it in the dark theme. */
export function darkOnlyOf(scene: LabScene | null, kind: string): boolean {
  return scene && kind === scene.id ? scene.darkOnly : isDarkOnly(kind as VisualizerKind);
}
