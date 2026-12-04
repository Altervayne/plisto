/*
 * Coalesces a stream of values to the latest one per animation frame. A drag reports at pointer rate; the
 * draft takes one edit per frame. `flush` runs a pending value at once (the drag's last move must land).
 * The scheduler is injected so the gate is testable without a clock.
 */

/** A frame gate over values of type `T`. */
export interface FrameLatest<T> {
  push: (value: T) => void;
  flush: () => void;
  cancel: () => void;
}

/** Makes a gate that calls `run` with the newest pushed value once per `request` frame. */
export function frameLatest<T>(
  run: (value: T) => void,
  request: (cb: () => void) => number = (cb) => requestAnimationFrame(cb),
  cancelFrame: (id: number) => void = (id) => cancelAnimationFrame(id),
): FrameLatest<T> {
  let pending: { value: T } | null = null;
  let frame = 0;
  const fire = () => {
    frame = 0;
    const next = pending;
    pending = null;
    if (next) run(next.value);
  };
  return {
    push(value) {
      pending = { value };
      if (frame === 0) frame = request(fire);
    },
    flush() {
      if (frame !== 0) cancelFrame(frame);
      fire();
    },
    cancel() {
      if (frame !== 0) cancelFrame(frame);
      frame = 0;
      pending = null;
    },
  };
}
