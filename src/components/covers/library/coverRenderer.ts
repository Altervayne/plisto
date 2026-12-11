/*
 * Renders library covers to JPEG blobs off the main thread, in a pool of two module workers created on first
 * use. Interactive requests jump the background ones still waiting; a request already drawing is never
 * interrupted. A worker that crashes fails its job and is replaced.
 */

// -- Local Imports --
import { RenderQueue, type RenderPriority } from "./renderQueue";

// -- Type Imports --
import type { DrawOptions } from "./kit";

export type { RenderPriority } from "./renderQueue";

/** JPEG quality of the cache tiers, the same as the thumbnails the cache makes from real art. */
export const TIER_QUALITY = 0.82;
/** JPEG quality of the full-size render kept for export. */
export const FULL_QUALITY = 0.92;

const POOL_SIZE = 2;

export interface CoverRenderRequest {
  coverId: string;
  size: number;
  opts?: DrawOptions;
  /** Defaults to TIER_QUALITY. */
  quality?: number;
}

export interface RenderJob {
  id: number;
  coverId: string;
  size: number;
  opts?: DrawOptions;
  quality: number;
}

export type RenderReply = { id: number; blob: Blob } | { id: number; error: string };

interface Pending {
  job: RenderJob;
  resolve: (blob: Blob) => void;
  reject: (err: Error) => void;
}

interface Slot {
  worker: Worker;
  busy: Pending | null;
}

const queue = new RenderQueue<Pending>();
const slots: Slot[] = [];
let nextId = 1;

function spawn(): Slot {
  const slot: Slot = { worker: new Worker(new URL("./coverWorker.ts", import.meta.url), { type: "module" }), busy: null };
  slot.worker.onmessage = (e: MessageEvent<RenderReply>) => {
    const done = slot.busy;
    slot.busy = null;
    if (done && done.job.id === e.data.id) {
      if ("blob" in e.data) done.resolve(e.data.blob);
      else done.reject(new Error(e.data.error));
    }
    pump();
  };
  slot.worker.onerror = (e) => {
    e.preventDefault();
    slot.busy?.reject(new Error(e.message || "cover worker failed"));
    slot.worker.terminate();
    slots.splice(slots.indexOf(slot), 1);
    pump();
  };
  return slot;
}

function pump(): void {
  while (queue.size > 0) {
    let slot = slots.find((s) => s.busy === null);
    if (!slot && slots.length < POOL_SIZE) {
      slot = spawn();
      slots.push(slot);
    }
    if (!slot) return;
    const next = queue.shift()!;
    slot.busy = next;
    slot.worker.postMessage(next.job);
  }
}

/** Renders one cover to a JPEG blob. Rejects when the cover is unknown or not drawn yet. */
export function renderLibraryCover(req: CoverRenderRequest, priority: RenderPriority = "background"): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const job: RenderJob = { id: nextId++, coverId: req.coverId, size: req.size, opts: req.opts, quality: req.quality ?? TIER_QUALITY };
    queue.push({ job, resolve, reject }, priority);
    pump();
  });
}
