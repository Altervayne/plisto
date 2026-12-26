// -- Framework Imports --
import { useMemo } from "react";
import type { RefObject } from "react";

// -- Component Imports --
import { GlVisualizer } from "./GlVisualizer";
import { SpectrumRidge } from "../SpectrumRidge";
import { PluginStage } from "./plugin/PluginStage";

// -- Hook Imports --
import { useCoverPalette } from "../../covers/useCoverPalette";
import { useStreamArtRev } from "../../../state/player/store";
import { useStageWords } from "./useStageWords";

// -- Local Imports --
import { seedPalette } from "./coverSeed";
import { paletteFloats } from "./visualizerPalette";
import type { VisualizerChoice } from "./useVisualizerChoice";

// -- State Imports --
import { isGlKind } from "../../../state/player/visualizerKind";
import { pluginVisualizer } from "../../../state/player/pluginVisualizers";
import { isFrameWanted, usePluginFrames } from "../../../state/player/pluginVis/frameCache";

// -- Type Imports --
import type { VisCoverPlace } from "../../../visRuntime/protocol";
import type { ControlRefs } from "./plugin/stageContext";

/**
 * The visualizer layer of a stage, by shown kind: today's Canvas 2D ridge, the WebGL surface for every
 * other built-in kind, or nothing for Off. Every WebGL kind renders the same surface at the same spot, so
 * a switch between them keeps its context. A plugin kind draws in its own frame beside them: the frame of
 * a kind the dip aims at mounts hidden while the outgoing kind still draws, and the last frame to leave is
 * kept a while. Purely ambient and aria-hidden.
 */
export function Visualizer({
  choice,
  trackId,
  ambient = false,
  coverRef,
  tileRef,
  place,
  frameKey,
  maskRef,
  floorRef,
  hushRefs,
  hushBoxRefs,
  controlRefs,
}: {
  choice: VisualizerChoice;
  trackId: number;
  ambient?: boolean;
  coverRef: RefObject<HTMLElement | null>;
  // The visible cover tile; absent, a real cover on `coverRef` is the tile.
  tileRef?: RefObject<HTMLElement | null>;
  place: VisCoverPlace;
  // Changes whenever the stage moves the tile, so the layer follows the move frame by frame.
  frameKey?: string;
  maskRef?: RefObject<HTMLElement | null>;
  floorRef?: RefObject<HTMLElement | null>;
  hushRefs?: readonly RefObject<HTMLElement | null>[];
  hushBoxRefs?: readonly RefObject<HTMLElement | null>[];
  controlRefs?: ControlRefs;
}) {
  const palette = useCoverPalette(trackId, useStreamArtRev());
  const { coverless } = choice;
  const colors = useMemo(
    () => paletteFloats(coverless ? seedPalette(trackId) : palette),
    [coverless, trackId, palette],
  );
  const words = useStageWords(trackId);
  const { shown } = choice;
  const surface = ambient ? "ambient" : "player";
  const frames = usePluginFrames(surface, shown);

  let builtIn = null;
  if (shown === "ridge") builtIn = <SpectrumRidge tall={ambient} />;
  else if (isGlKind(shown)) {
    builtIn = (
      <GlVisualizer
        kind={shown}
        ambient={ambient}
        coverRef={coverRef}
        tileRef={tileRef}
        place={place}
        frameKey={frameKey}
        maskRef={maskRef}
        floorRef={floorRef}
        hushRefs={hushRefs}
        hushBoxRefs={hushBoxRefs}
        controlRefs={controlRefs}
        palette={colors}
        reactivity={choice.reactivity}
        pixels={choice.pixels}
        mirrored={choice.spectrumLayout === "mirrored"}
        words={words}
        onFail={choice.onGlFail}
        onBuilding={choice.onBuilding}
      />
    );
  }

  return (
    <>
      {builtIn}
      {frames.map((kind) => {
        const descriptor = pluginVisualizer(kind);
        if (!descriptor) return null;
        return (
          <PluginStage
            key={kind}
            descriptor={descriptor}
            surface={surface}
            shown={shown === kind}
            holdsOutgoing={shown !== kind && shown !== "off"}
            ambient={ambient}
            coverRef={coverRef}
            tileRef={tileRef}
            place={place}
            frameKey={frameKey}
            maskRef={maskRef}
            floorRef={floorRef}
            hushRefs={hushRefs}
            hushBoxRefs={hushBoxRefs}
            controlRefs={controlRefs}
            palette={colors}
            pixels={choice.pixels}
            words={words}
            reactivity={choice.reactivity}
            // A kept frame failing is not the stage's concern; only a kind still aimed at falls back.
            onFail={() => {
              if (isFrameWanted(surface, kind)) choice.onGlFail();
            }}
          />
        );
      })}
    </>
  );
}
