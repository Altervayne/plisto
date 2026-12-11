/*
 * The cover library's registry: every cover of the catalog, with its draw function once its type is drawn
 * in code. catalog.json is the list the Rust side picks from, so the two must agree cover for cover; a type
 * listed there without a module here has covers whose draw is null.
 */

// -- Local Imports --
import catalog from "./catalog.json";
import { exposure } from "./types/exposure";
import { session } from "./types/session";
import { quiet } from "./types/quiet";
import { twelveinch } from "./types/twelveinch";
import { gatefold } from "./types/gatefold";
import { mixtape } from "./types/mixtape";
import { headline } from "./types/headline";
import { sprites } from "./types/sprites";
import { standins } from "./types/standins";
import { riso } from "./types/riso";
import { workshop } from "./types/workshop";
import { ink } from "./types/ink";
import { notebook } from "./types/notebook";
import { horizon } from "./types/horizon";
import { afterhours } from "./types/afterhours";
import { surface } from "./types/surface";
import { tile } from "./types/tile";

// -- Type Imports --
import type { CoverEntry, CoverType, Ctx, DrawOptions } from "./kit";

export interface CatalogCover {
  id: string;
  name: string;
  /** The drawing reads the title (or the untitled word), so the title is part of its render key. */
  usesTitle: boolean;
}

export interface CatalogType {
  id: string;
  /** The drawing version: bumped whenever a cover of the type changes its pixels. */
  v: number;
  covers: CatalogCover[];
}

export interface LibraryCover extends CatalogCover {
  typeId: string;
  v: number;
  draw: CoverEntry["draw"] | null;
}

export const CATALOG: CatalogType[] = catalog.types;

/** The types drawn in code, in catalog order. */
export const DRAWN_TYPES: CoverType[] = [session, quiet, twelveinch, gatefold, mixtape, headline, riso, workshop, ink, notebook, horizon, afterhours, exposure, tile, surface, sprites, standins];

const drawsById = new Map<string, CoverEntry>();
for (const type of DRAWN_TYPES) for (const cover of type.covers) drawsById.set(cover.id, cover);

/** Every cover of the catalog, in catalog order. */
export const LIBRARY_COVERS: LibraryCover[] = CATALOG.flatMap((type) =>
  type.covers.map((cover) => ({
    ...cover,
    typeId: type.id,
    v: type.v,
    draw: drawsById.get(cover.id)?.draw ?? null,
  })),
);

const byId = new Map(LIBRARY_COVERS.map((cover) => [cover.id, cover]));

export function libraryCover(id: string): LibraryCover | undefined {
  return byId.get(id);
}

/** Draws a cover onto ctx at size px. Returns false when the id is unknown or its type is not drawn yet. */
export function drawLibraryCover(ctx: Ctx, id: string, size: number, opts?: DrawOptions): boolean {
  const draw = byId.get(id)?.draw;
  if (!draw) return false;
  draw(ctx, size, opts);
  return true;
}
