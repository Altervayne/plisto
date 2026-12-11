// -- Component Imports --
import { CoverPicker } from "./CoverPicker";

// -- State Imports --
import { usePickerStore } from "../../../state/covers/pickerStore";

/** Mounts the cover picker while the store holds a target. A new target remounts it. */
export function CoverPickerHost() {
  const target = usePickerStore((s) => s.target);
  const close = usePickerStore((s) => s.close);
  if (!target) return null;
  return <CoverPicker key={`${target.kind}:${target.id}`} target={target} onClose={close} />;
}
