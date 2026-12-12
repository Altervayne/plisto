// -- Component Imports --
import { CoverPicker } from "./CoverPicker";

// -- State Imports --
import { usePickerStore } from "../../../state/covers/pickerStore";

/**
 * Mounts the cover picker while the store holds a target. A new target remounts it. `onBulk` opens the
 * Covers screen for work across many folders.
 */
export function CoverPickerHost({ onBulk }: { onBulk?: () => void }) {
  const target = usePickerStore((s) => s.target);
  const close = usePickerStore((s) => s.close);
  if (!target) return null;
  return <CoverPicker key={`${target.kind}:${target.id}`} target={target} onClose={close} onBulk={onBulk} />;
}
