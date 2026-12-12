// -- Hook Imports --
import { usePickerClosed } from "./usePickerClosed";

/** Renders nothing; mounted only while a surface waits on the picker it opened, so idle rows never subscribe. */
export function PickerCloseWatch({ onClosed }: { onClosed: () => void }) {
  usePickerClosed(onClosed);
  return null;
}
