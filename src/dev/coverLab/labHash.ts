/*
 * The cover lab's hash mode: a pixel fingerprint of every drawn cover in six variants on an OffscreenCanvas,
 * whether the drawing reads the title, and whether the worker's JPEG equals the main thread's byte for byte.
 * Given a reference build of the covers (the plain-script library that sets window.PlistoCovers), it also
 * counts the pixels that differ from the reference drawing: on a page canvas, where both draw alike, and on
 * the OffscreenCanvas the app renders on.
 */

// -- Local Imports --
import { renderLibraryCover, TIER_QUALITY } from "../../components/covers/library/coverRenderer";
import { blobDigest, digest, drawCanvas, drawnCovers, jpegOf, pixelDiff, pixelsOf, type DrawFn } from "./labDraw";

// -- Type Imports --
import type { DrawOptions } from "../../components/covers/library/kit";

const TITLE = "Concrete Orchard";

/** The variants every cover is fingerprinted in: name, size, options. */
const VARIANTS: [string, number, DrawOptions][] = [
  ["t128", 128, { title: TITLE }],
  ["t256", 256, { title: TITLE }],
  ["t512", 512, { title: TITLE }],
  ["seed", 128, { title: TITLE, seed: "lab:1" }],
  ["alt", 128, { title: "Low Season" }],
  ["none", 128, {}],
];

interface Diff {
  pixels: number;
  maxDelta: number;
}

export interface HashRow {
  id: string;
  type: string;
  v: number;
  usesTitle: boolean;
  readsTitle: boolean;
  hashes: Record<string, string>;
  worker: boolean;
  /** Against the reference over all variants: page canvas to page canvas, then OffscreenCanvas to page canvas. */
  ref?: { page: Diff; offscreen: Diff } | null;
}

interface RefCover {
  id: string;
  draw: DrawFn;
}

declare global {
  interface Window {
    PlistoCovers?: { types: { covers: RefCover[] }[] };
  }
}

async function loadRef(url: string): Promise<Map<string, DrawFn>> {
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = url;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`could not load the reference ${url}`));
    document.head.appendChild(script);
  });
  const types = window.PlistoCovers?.types ?? [];
  return new Map(types.flatMap((t) => t.covers.map((c) => [c.id, c.draw] as const)));
}

function addDiff(total: Diff, d: Diff): void {
  total.pixels += d.pixels;
  total.maxDelta = Math.max(total.maxDelta, d.maxDelta);
}

export async function runHash(typeId: string | null, refUrl: string | null): Promise<HashRow[]> {
  const ref = refUrl ? await loadRef(refUrl) : null;
  const rows: HashRow[] = [];
  for (const cover of drawnCovers(typeId)) {
    const draw = cover.draw as DrawFn;
    const refDraw = ref?.get(cover.id);
    const hashes: Record<string, string> = {};
    const page: Diff = { pixels: 0, maxDelta: 0 }, offscreen: Diff = { pixels: 0, maxDelta: 0 };
    for (const [name, size, opts] of VARIANTS) {
      const pixels = pixelsOf(drawCanvas(draw, size, opts));
      hashes[name] = await digest(pixels);
      if (refDraw) {
        const refPixels = pixelsOf(drawCanvas(refDraw, size, opts, true));
        addDiff(page, pixelDiff(pixelsOf(drawCanvas(draw, size, opts, true)), refPixels));
        addDiff(offscreen, pixelDiff(pixels, refPixels));
      }
    }
    const main = await jpegOf(drawCanvas(draw, 128, { title: TITLE }) as OffscreenCanvas, TIER_QUALITY);
    const worker = await renderLibraryCover({ coverId: cover.id, size: 128, opts: { title: TITLE } }, "interactive");
    rows.push({
      id: cover.id,
      type: cover.typeId,
      v: cover.v,
      usesTitle: cover.usesTitle,
      readsTitle: hashes.alt !== hashes.t128 || hashes.none !== hashes.t128,
      hashes,
      worker: (await blobDigest(main)) === (await blobDigest(worker)),
      ref: ref ? (refDraw ? { page, offscreen } : null) : undefined,
    });
  }
  return rows;
}
