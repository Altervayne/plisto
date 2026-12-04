// -- Framework Imports --
import { useEffect, useRef } from "react";

// -- Local Imports --
import { heldWhileLoading } from "./ambientPlace";

/** `value` once the lyrics have loaded; while they load, the value they last settled on. */
export function useHeldWhileLoading(value: boolean, loading: boolean): boolean {
  const settled = useRef<boolean | null>(null);
  useEffect(() => {
    if (!loading) settled.current = value;
  }, [loading, value]);
  return heldWhileLoading(loading, value, settled.current);
}
