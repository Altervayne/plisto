/**
 * Runs an undo and reports which way it went: `onUndone` once the step is undone, `onKept` when the gate,
 * a replay in flight or a failed replay kept it, so a receipt is never dropped while its change stands.
 */
export async function undoThen(
  undo: () => Promise<boolean>,
  onUndone: () => void,
  onKept: () => void,
): Promise<void> {
  if (await undo()) onUndone();
  else onKept();
}
