// -- Framework Imports --
import type { ReactNode } from "react";

// -- Style Imports --
import styles from "./Kbd.module.css";

/** A key name as the timing hints print it. */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className={styles.kbd}>{children}</kbd>;
}
