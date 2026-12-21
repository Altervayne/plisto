// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { VISUALIZER_VIEWS, thumbFor } from "./visualizerViews";
import { createAllaPrima } from "./gl/allaPrima";
import { createBloom } from "./gl/bloom";
import { createCantilever } from "./gl/cantilever";
import { createCircuitBoard } from "./gl/circuitBoard";
import { createCutouts } from "./gl/cutouts";
import { createCymatics } from "./gl/cymatics";
import { createDeadLoad } from "./gl/deadLoad";
import { createDoorway } from "./gl/doorway";
import { createDotCover } from "./gl/dotCover";
import { createDotSpectrum } from "./gl/dotSpectrum";
import { createDrip } from "./gl/drip";
import { createEndlessStair } from "./gl/endlessStair";
import { createEventHorizon } from "./gl/eventHorizon";
import { createFallingSand } from "./gl/fallingSand";
import { createFaultLine } from "./gl/faultLine";
import { createFireflies } from "./gl/fireflies";
import { createGearTrain } from "./gl/gearTrain";
import { createGlass } from "./gl/glass";
import { createGravitationalWaves } from "./gl/gravitationalWaves";
import { createHalftone } from "./gl/halftone";
import { createHeartbeat } from "./gl/heartbeat";
import { createHologram } from "./gl/hologram";
import { createInk } from "./gl/ink";
import { createInterchange } from "./gl/interchange";
import { createLake } from "./gl/lake";
import { createLatte } from "./gl/latte";
import { createLife } from "./gl/life";
import { createMarquee } from "./gl/marquee";
import { createLightCannons } from "./gl/lightCannons";
import { createLiquid } from "./gl/liquid";
import { createLissajous } from "./gl/lissajous";
import { createMandala } from "./gl/mandala";
import { createMercury } from "./gl/mercury";
import { createMetamorphosis } from "./gl/metamorphosis";
import { createMonoliths } from "./gl/monoliths";
import { createMonument } from "./gl/monument";
import { createMusicBox } from "./gl/musicBox";
import { createNebula } from "./gl/nebula";
import { createNeonHighway } from "./gl/neonHighway";
import { createOculus } from "./gl/oculus";
import { createPixelSort } from "./gl/pixelSort";
import { createDrosteCover } from "./gl/drosteCover";
import { createCoverKaleidoscope } from "./gl/coverKaleidoscope";
import { createCoverRelief } from "./gl/coverRelief";
import { createMosaic } from "./gl/mosaic";
import { createSlitScan } from "./gl/slitScan";
import { createShatter } from "./gl/shatter";
import { createWoven } from "./gl/woven";
import { createSpill } from "./gl/spill";
import { createVuMeter } from "./gl/vuMeter";
import { createDesk } from "./gl/desk";
import { createNixie } from "./gl/nixie";
import { createSpringReverb } from "./gl/springReverb";
import { createChartRecorder } from "./gl/chartRecorder";
import { createLathe } from "./gl/lathe";
import { createPianoRoll } from "./gl/pianoRoll";
import { createOrbital } from "./gl/orbital";
import { createOrrery } from "./gl/orrery";
import { createOscilloscope } from "./gl/oscilloscope";
import { createPalette } from "./gl/palette";
import { createPendulumWave } from "./gl/pendulumWave";
import { createPerpetualAqueduct } from "./gl/perpetualAqueduct";
import { createPhyllotaxis } from "./gl/phyllotaxis";
import { createPond } from "./gl/pond";
import { createRattrapante } from "./gl/rattrapante";
import { createRecord } from "./gl/record";
import { createRingedPlanet } from "./gl/ringedPlanet";
import { createRippleTank } from "./gl/rippleTank";
import { createServerRoom } from "./gl/serverRoom";
import { createShadowPlan } from "./gl/shadowPlan";
import { createSilk } from "./gl/silk";
import { createSnowfall } from "./gl/snowfall";
import { createSolarFlare } from "./gl/solarFlare";
import { createSpectrogramWaterfall } from "./gl/spectrogramWaterfall";
import { createSpirograph } from "./gl/spirograph";
import { createSqueegee } from "./gl/squeegee";
import { createStation } from "./gl/station";
import { createStencil } from "./gl/stencil";
import { createTerrain } from "./gl/terrain";
import { createThreeGravities } from "./gl/threeGravities";
import { createTopographic } from "./gl/topographic";
import { createTourbillon } from "./gl/tourbillon";
import { createTrain } from "./gl/train";
import { createVoxelDrop } from "./gl/voxelDrop";
import { createWarp } from "./gl/warp";
import { createWindow } from "./gl/window";

// -- State Imports --
import { VISUALIZER_DESCRIPTORS, type GlVisualizerId } from "../../../state/player/visualizerRegistry";
import { VISUALIZER_KINDS } from "../../../state/player/visualizerKind";

describe("VISUALIZER_VIEWS", () => {
  it("builds each GL kind with its own module's factory", () => {
    const factories: Record<GlVisualizerId, unknown> = {
      terrain: createTerrain,
      warp: createWarp,
      nebula: createNebula,
      bloom: createBloom,
      heartbeat: createHeartbeat,
      lissajous: createLissajous,
      spirograph: createSpirograph,
      "pendulum-wave": createPendulumWave,
      "ripple-tank": createRippleTank,
      mandala: createMandala,
      topographic: createTopographic,
      monoliths: createMonoliths,
      orbital: createOrbital,
      "spectrogram-waterfall": createSpectrogramWaterfall,
      halftone: createHalftone,
      "dot-spectrum": createDotSpectrum,
      "dot-cover": createDotCover,
      "voxel-drop": createVoxelDrop,
      cymatics: createCymatics,
      phyllotaxis: createPhyllotaxis,
      "falling-sand": createFallingSand,
      life: createLife,
      marquee: createMarquee,
      liquid: createLiquid,
      ink: createInk,
      mercury: createMercury,
      glass: createGlass,
      silk: createSilk,
      pond: createPond,
      train: createTrain,
      record: createRecord,
      snowfall: createSnowfall,
      latte: createLatte,
      fireflies: createFireflies,
      window: createWindow,
      lake: createLake,
      "neon-highway": createNeonHighway,
      "server-room": createServerRoom,
      "circuit-board": createCircuitBoard,
      oscilloscope: createOscilloscope,
      hologram: createHologram,
      "gravitational-waves": createGravitationalWaves,
      "ringed-planet": createRingedPlanet,
      station: createStation,
      "solar-flare": createSolarFlare,
      "event-horizon": createEventHorizon,
      "endless-stair": createEndlessStair,
      "three-gravities": createThreeGravities,
      doorway: createDoorway,
      metamorphosis: createMetamorphosis,
      "perpetual-aqueduct": createPerpetualAqueduct,
      "gear-train": createGearTrain,
      tourbillon: createTourbillon,
      "music-box": createMusicBox,
      orrery: createOrrery,
      rattrapante: createRattrapante,
      spill: createSpill,
      "vu-meter": createVuMeter,
      desk: createDesk,
      nixie: createNixie,
      "spring-reverb": createSpringReverb,
      "chart-recorder": createChartRecorder,
      lathe: createLathe,
      "piano-roll": createPianoRoll,
      "shadow-plan": createShadowPlan,
      "dead-load": createDeadLoad,
      "light-cannons": createLightCannons,
      "fault-line": createFaultLine,
      cantilever: createCantilever,
      monument: createMonument,
      interchange: createInterchange,
      oculus: createOculus,
      "alla-prima": createAllaPrima,
      stencil: createStencil,
      drip: createDrip,
      palette: createPalette,
      cutouts: createCutouts,
      squeegee: createSqueegee,
      "pixel-sort": createPixelSort,
      "droste-cover": createDrosteCover,
      "cover-kaleidoscope": createCoverKaleidoscope,
      "cover-relief": createCoverRelief,
      mosaic: createMosaic,
      "slit-scan": createSlitScan,
      shatter: createShatter,
      woven: createWoven,
    };
    for (const [kind, create] of Object.entries(factories) as [GlVisualizerId, unknown][]) {
      expect(VISUALIZER_VIEWS[kind].factory).toBe(create);
    }
  });

  it("carries a factory exactly for the GL engine", () => {
    for (const d of VISUALIZER_DESCRIPTORS) {
      expect(VISUALIZER_VIEWS[d.id].factory !== undefined).toBe(d.engine === "gl");
    }
    expect(VISUALIZER_VIEWS.off.factory).toBeUndefined();
  });

  it("covers every kind, Off included, and nothing else", () => {
    expect(Object.keys(VISUALIZER_VIEWS).sort()).toEqual([...VISUALIZER_KINDS].sort());
  });
});

describe("thumbFor", () => {
  it("returns null where no still was captured", () => {
    expect(thumbFor("off", "light")).toBeNull();
    expect(thumbFor("off", "dark")).toBeNull();
  });
});
