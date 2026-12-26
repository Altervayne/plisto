/*
 * The one question every way off an album's tick view goes through. The draft store registers the answer;
 * this stays free of imports so any store or the shell can ask without loading it.
 */

interface LeaveHold {
  /** Returns true when it keeps `proceed` back to ask about unsaved ticks. */
  hold: (proceed: () => void) => boolean;
  drop: () => void;
}

let registered: LeaveHold | null = null;

export const registerLeaveHold = (hold: LeaveHold): void => {
  registered = hold;
};

/** Runs `proceed` now, or later when unsaved ticks are asked about first. */
export function leaveTicks(proceed: () => void): void {
  if (!registered?.hold(proceed)) proceed();
}

/** Forgets the draft without asking, for when the ids it names are reassigned. */
export const dropTicks = (): void => registered?.drop();
