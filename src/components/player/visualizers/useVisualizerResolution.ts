// -- Framework Imports --
import { useEffect, useMemo, useRef } from "react";

// -- State Imports --
import { useAlbumIndex, useOrgReady } from "../../../state/organize/store";
import { useWindDownPhase } from "../../../state/player/windDown";
import { windDownDrifts } from "../../../state/player/windDownModel";
import { useVisualizersAllowed } from "../../../state/player/visualizerWarning";
import { usePlayerVisualizer, useVisualizerCatalog } from "../../../state/preferences/store";
import { usePluginsListed } from "../../../state/plugins/store";
import {
  useStoredDefaults,
  useVisualizerDefaults,
  useVisualizerOverride,
} from "../../../state/player/visualizerDefaults";
import {
  keyOfPlace,
  placeOf,
  resolveVisualizer,
  type Resolution,
  type ResolveInput,
  type TrackPlace,
} from "../../../state/player/visualizerResolve";

// -- Local Imports --
import { calmKind } from "../windDown/calmKind";

export interface VisualizerResolution {
  place: TrackPlace;
  input: ResolveInput;
  resolution: Resolution;
}

/**
 * What track `trackId` resolves to: the global pick, then its album and track defaults, then the session
 * override, each held to the kinds the catalog offers. The override ends as soon as the album key it was
 * picked on is no longer the playing one. Until the plugins list has arrived, a stored plugin kind is
 * pending rather than gone. Until the organization is ready a library track is pending too: the previous
 * resolution holds, and the override is neither shown nor cleared. From the start of a wind-down ease until
 * the next play, the calm scene stands in for every tier but a global Off.
 */
export function useVisualizerResolution(trackId: number): VisualizerResolution {
  const global = usePlayerVisualizer();
  const catalog = useVisualizerCatalog();
  const albumIndex = useAlbumIndex();
  const orgReady = useOrgReady();
  const place = useMemo(() => placeOf(trackId, albumIndex, orgReady), [trackId, albumIndex, orgReady]);
  const { trackDefault, albumDefault } = useStoredDefaults(place);
  const override = useVisualizerOverride();
  const albumKey = keyOfPlace(place);
  const pluginsPending = !usePluginsListed();
  const drifts = windDownDrifts(useWindDownPhase());
  const allowed = useVisualizersAllowed();

  useEffect(() => {
    if (place.kind === "pending") return;
    const held = useVisualizerDefaults.getState().override;
    if (held && held.albumKey !== albumKey) useVisualizerDefaults.getState().clearOverride();
  }, [albumKey, place.kind]);

  const resolved = useMemo(() => {
    const input: ResolveInput = {
      global,
      trackDefault,
      albumDefault,
      override,
      albumKey,
      catalog,
      pluginsPending,
    };
    const base = resolveVisualizer(input);
    const calm = drifts ? calmKind(catalog, base.picked, allowed) : null;
    if (!calm) return { place, input, resolution: base };
    const calmed: ResolveInput = { ...input, calm };
    return { place, input: calmed, resolution: resolveVisualizer(calmed) };
  }, [global, trackDefault, albumDefault, override, albumKey, catalog, pluginsPending, place, drifts, allowed]);

  const previous = useRef<VisualizerResolution | null>(null);
  const held = place.kind === "pending" ? previous.current : null;
  if (place.kind !== "pending") previous.current = resolved;
  return useMemo(() => (held ? { ...held, place } : resolved), [held, place, resolved]);
}
