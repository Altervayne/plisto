/*
 * The automatic cover render line. Each take of requests goes ahead of the ones still waiting, in its own
 * order, so what the screen asked for last draws first after a fast scroll. A render waiting or drawing
 * is never queued twice, and one that failed to draw is not tried again.
 */

// -- Type Imports --
import type { AutoCoverRequest } from "../../../types";

const slotOf = (request: AutoCoverRequest) => `${request.key}:${request.edge}`;

export class AutoCoverQueue {
  private waiting: AutoCoverRequest[] = [];
  private held = new Set<string>();
  private failed = new Set<string>();

  /** Queues a take ahead of what still waits; returns how many were new. */
  add(requests: AutoCoverRequest[]): number {
    const fresh: AutoCoverRequest[] = [];
    for (const request of requests) {
      const slot = slotOf(request);
      if (this.held.has(slot) || this.failed.has(slot)) continue;
      this.held.add(slot);
      fresh.push(request);
    }
    this.waiting = fresh.concat(this.waiting);
    return fresh.length;
  }

  /** The next render to draw; it stays held until `finish`. */
  next(): AutoCoverRequest | undefined {
    return this.waiting.shift();
  }

  /** Releases a render once stored or refused; `drawFailed` keeps it from being queued again. */
  finish(request: AutoCoverRequest, drawFailed = false): void {
    const slot = slotOf(request);
    this.held.delete(slot);
    if (drawFailed) this.failed.add(slot);
  }

  /** Drops everything waiting; renders already drawing stay held until they finish. */
  clear(): void {
    for (const request of this.waiting) this.held.delete(slotOf(request));
    this.waiting = [];
  }

  get size(): number {
    return this.waiting.length;
  }
}
