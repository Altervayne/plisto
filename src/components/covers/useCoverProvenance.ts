// -- Framework Imports --
import { useCallback, useEffect, useRef, useState } from "react";

// -- IPC Imports --
import { coverState } from "../../lib/ipc";

// -- Utils Imports --
import { provenanceView } from "./provenanceModel";

// -- Type Imports --
import type { CoverRef, CoverState, CoverTarget } from "../../types";
import type { ProvenanceView } from "./provenanceModel";

/**
 * The provenance of the cover a target shows: the shown cover from `read` and the binding behind it,
 * read together. It reads again when `shown` changes (the surface's own cover moved) or on `reload`.
 * A null target, or a failed read, gives no line. A stale read is discarded.
 */
export function useCoverProvenance(
  target: CoverTarget | null,
  read: () => Promise<CoverRef | null>,
  shown: string | null,
): { view: ProvenanceView | null; state: CoverState | null; reload: () => void } {
  const [loaded, setLoaded] = useState<{ view: ProvenanceView | null; state: CoverState | null }>({ view: null, state: null });
  const [nonce, setNonce] = useState(0);
  const requestId = useRef(0);
  const latest = useRef({ target, read });
  latest.current = { target, read };
  const key = target ? JSON.stringify(target) : "";

  useEffect(() => {
    const id = ++requestId.current;
    const at = latest.current;
    if (!at.target) {
      setLoaded({ view: null, state: null });
      return;
    }
    void Promise.all([at.read(), coverState(at.target)])
      .then(([ref, state]) => {
        if (id === requestId.current) setLoaded({ view: provenanceView(ref, state), state });
      })
      .catch(() => {
        if (id === requestId.current) setLoaded({ view: null, state: null });
      });
  }, [key, shown, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { view: loaded.view, state: loaded.state, reload };
}
