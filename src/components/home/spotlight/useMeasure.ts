// -- Framework Imports --
import { useCallback, useRef, useState } from "react";

/** An element's inner size. */
export interface Measured {
  width: number;
  height: number;
}

/**
 * An element's inner size, kept current by a resize observer. The ref is a callback, so a node that
 * swaps for another (a box changing shape) is measured afresh.
 */
export function useMeasure<T extends HTMLElement>(): [(node: T | null) => void, Measured] {
  const [size, setSize] = useState<Measured>({ width: 0, height: 0 });
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((node: T | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!node) return;
    const measure = () =>
      setSize((prev) =>
        prev.width === node.clientWidth && prev.height === node.clientHeight
          ? prev
          : { width: node.clientWidth, height: node.clientHeight },
      );
    measure();
    observer.current = new ResizeObserver(measure);
    observer.current.observe(node);
  }, []);
  return [ref, size];
}
