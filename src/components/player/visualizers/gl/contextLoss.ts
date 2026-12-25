/*
 * What happens after a WebGL context is lost, as when another app takes the screen or the driver resets. A
 * lost context usually comes back within moments, so the surface waits for it, and a stage that gave up
 * asks now and then whether a context opens again. A kind that keeps losing its context may be the cause,
 * so past a few losses in a row it rests on the fallback for a while first.
 */

/** Why a surface gave up: its context went away, went away too often in a row, or the kind itself cannot draw. */
export type GlFailure = "lost" | "worn" | "error";

/** How long a surface waits for a lost context before the stage falls back. */
export const RESTORE_MS = 3000;
export const LOSS_LIMIT = 3;
export const LOSS_WINDOW_MS = 120_000;
// The waits between two checks for a working context, the last one repeating.
const RETRY_MS = [2000, 5000, 10_000, 30_000];

/**
 * Counts losses per kind. `note` returns whether the kind may come back at once, and `recent`
 * whether it lost a context lately.
 */
export function createLossBudget() {
  const losses = new Map<string, number[]>();
  return {
    recent(kind: string, now: number): boolean {
      return (losses.get(kind) ?? []).some((at) => now - at < LOSS_WINDOW_MS);
    },
    note(kind: string, now: number): boolean {
      const recent = (losses.get(kind) ?? []).filter((at) => now - at < LOSS_WINDOW_MS);
      recent.push(now);
      losses.set(kind, recent);
      return recent.length <= LOSS_LIMIT;
    },
  };
}

export const lossBudget = createLossBudget();

/** Whether a WebGL2 context opens and holds right now. */
export function contextOpens(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return false;
    const alive = !gl.isContextLost();
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return alive;
  } catch {
    return false;
  }
}

/** Calls `back` once a context opens again, asking after `rest` ms at the earliest; the returned function stops asking. */
export function whenContextOpens(back: () => void, rest = 0, opens: () => boolean = contextOpens): () => void {
  let tries = 0;
  let timer: ReturnType<typeof setTimeout>;
  const arm = (extra = 0) => {
    timer = setTimeout(() => {
      if (opens()) back();
      else arm();
    }, extra + RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]);
  };
  arm(rest);
  return () => clearTimeout(timer);
}
