/*
 * The cover render worker: draws one library cover on an OffscreenCanvas and answers with a JPEG blob.
 * One job at a time; the pool in coverRenderer.ts hands out the next when this one answers.
 */

// -- Local Imports --
import { drawLibraryCover } from "./registry";

// -- Type Imports --
import type { RenderJob, RenderReply } from "./coverRenderer";

// The project compiles against the DOM lib only, so the worker scope is typed by hand.
interface WorkerScope {
  onmessage: ((e: MessageEvent<RenderJob>) => void) | null;
  postMessage(reply: RenderReply): void;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = (e) => {
  void render(e.data).then(scope.postMessage.bind(scope));
};

async function render(job: RenderJob): Promise<RenderReply> {
  try {
    const canvas = new OffscreenCanvas(job.size, job.size);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");
    if (!drawLibraryCover(ctx, job.coverId, job.size, job.opts)) throw new Error(`cover not drawn: ${job.coverId}`);
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: job.quality });
    return { id: job.id, blob };
  } catch (err) {
    return { id: job.id, error: err instanceof Error ? err.message : String(err) };
  }
}
