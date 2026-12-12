// -- Framework Imports --
import { useEffect, useRef } from "react";

// -- State Imports --
import { usePickerStore } from "../../state/covers/pickerStore";

/** Calls `onClosed` each time the cover picker closes, so a surface can reread the cover it may have changed. */
export function usePickerClosed(onClosed: () => void): void {
  const open = usePickerStore((s) => s.target !== null);
  const was = useRef(open);
  const latest = useRef(onClosed);
  latest.current = onClosed;
  useEffect(() => {
    if (was.current && !open) latest.current();
    was.current = open;
  }, [open]);
}
