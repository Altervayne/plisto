// -- Icon Imports --
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";

// -- Style Imports --
import styles from "./ListToggleIcon.module.css";

/** The glyph of the control that hides the track list, or shows it again when `open` is set. */
export function ListToggleIcon({ open }: { open: boolean }) {
  const Icon = open ? PanelLeftOpen : PanelLeftClose;
  return <Icon className={styles.icon} size={18} strokeWidth={1.8} aria-hidden="true" />;
}
