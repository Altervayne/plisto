/*
 * The UI half of the visualizer registry: each kind's label, glyph and, for a GL kind, the factory the
 * renderer builds it with, plus the pre-rendered thumbnails. Keyed by kind, so a kind missing here fails
 * the typecheck.
 */

// -- Framework Imports --
import type { ReactNode } from "react";

// -- Local Imports --
import { createPixelSort, PIXEL_SORT_PROGRAMS } from "./gl/pixelSort";
import { createDrosteCover, DROSTE_COVER_PROGRAMS } from "./gl/drosteCover";
import { createCoverKaleidoscope, COVER_KALEIDOSCOPE_PROGRAMS } from "./gl/coverKaleidoscope";
import { createCoverRelief, COVER_RELIEF_PROGRAMS } from "./gl/coverRelief";
import { createMosaic, MOSAIC_PROGRAMS } from "./gl/mosaic";
import { createSlitScan, SLIT_SCAN_PROGRAMS } from "./gl/slitScan";
import { createShatter, SHATTER_PROGRAMS } from "./gl/shatter";
import { createWoven, WOVEN_PROGRAMS } from "./gl/woven";
import { createSpill, SPILL_PROGRAMS } from "./gl/spill";
import { createVuMeter, VU_METER_PROGRAMS } from "./gl/vuMeter";
import { createDesk, DESK_PROGRAMS } from "./gl/desk";
import { createNixie, NIXIE_PROGRAMS } from "./gl/nixie";
import { createSpringReverb, SPRING_REVERB_PROGRAMS } from "./gl/springReverb";
import { createChartRecorder, CHART_RECORDER_PROGRAMS } from "./gl/chartRecorder";
import { createLathe, LATHE_PROGRAMS } from "./gl/lathe";
import { createPianoRoll, PIANO_ROLL_PROGRAMS } from "./gl/pianoRoll";
import { createAllaPrima, ALLA_PRIMA_PROGRAMS } from "./gl/allaPrima";
import { createStencil, STENCIL_PROGRAMS } from "./gl/stencil";
import { createDrip, DRIP_PROGRAMS } from "./gl/drip";
import { createBloom, BLOOM_PROGRAMS } from "./gl/bloom";
import { createCantilever, CANTILEVER_PROGRAMS } from "./gl/cantilever";
import { createCircuitBoard, CIRCUIT_BOARD_PROGRAMS } from "./gl/circuitBoard";
import { createCutouts, CUTOUTS_PROGRAMS } from "./gl/cutouts";
import { createCymatics, CYMATICS_PROGRAMS } from "./gl/cymatics";
import { createDeadLoad, DEAD_LOAD_PROGRAMS } from "./gl/deadLoad";
import { createDoorway, DOORWAY_PROGRAMS } from "./gl/doorway";
import { createDotCover, DOT_COVER_PROGRAMS } from "./gl/dotCover";
import { createDotSpectrum, DOT_SPECTRUM_PROGRAMS } from "./gl/dotSpectrum";
import { createEndlessStair, ENDLESS_STAIR_PROGRAMS } from "./gl/endlessStair";
import { createEventHorizon, EVENT_HORIZON_PROGRAMS } from "./gl/eventHorizon";
import { createFallingSand, FALLING_SAND_PROGRAMS } from "./gl/fallingSand";
import { createFaultLine, FAULT_LINE_PROGRAMS } from "./gl/faultLine";
import { createFireflies, FIREFLIES_PROGRAMS } from "./gl/fireflies";
import { createGearTrain, GEAR_TRAIN_PROGRAMS } from "./gl/gearTrain";
import { createGlass, GLASS_PROGRAMS } from "./gl/glass";
import { createGravitationalWaves, GRAVITATIONAL_WAVES_PROGRAMS } from "./gl/gravitationalWaves";
import { createHalftone, HALFTONE_PROGRAMS } from "./gl/halftone";
import { createHeartbeat, HEARTBEAT_PROGRAMS } from "./gl/heartbeat";
import { createLissajous, LISSAJOUS_PROGRAMS } from "./gl/lissajous";
import { createHologram, HOLOGRAM_PROGRAMS } from "./gl/hologram";
import { createInk, INK_PROGRAMS } from "./gl/ink";
import { createLake, LAKE_PROGRAMS } from "./gl/lake";
import { createLatte, LATTE_PROGRAMS } from "./gl/latte";
import { createLife, LIFE_PROGRAMS } from "./gl/life";
import { createMarquee, MARQUEE_PROGRAMS } from "./gl/marquee";
import { createLightCannons, LIGHT_CANNONS_PROGRAMS } from "./gl/lightCannons";
import { createLiquid, LIQUID_PROGRAMS } from "./gl/liquid";
import { createMandala, MANDALA_PROGRAMS } from "./gl/mandala";
import { createMonoliths, MONOLITHS_PROGRAMS } from "./gl/monoliths";
import { createOrbital, ORBITAL_PROGRAMS } from "./gl/orbital";
import { createTopographic, TOPOGRAPHIC_PROGRAMS } from "./gl/topographic";
import { createSpectrogramWaterfall, SPECTROGRAM_WATERFALL_PROGRAMS } from "./gl/spectrogramWaterfall";
import { createMercury, MERCURY_PROGRAMS } from "./gl/mercury";
import { createMetamorphosis, METAMORPHOSIS_PROGRAMS } from "./gl/metamorphosis";
import { createInterchange, INTERCHANGE_PROGRAMS } from "./gl/interchange";
import { createOculus, OCULUS_PROGRAMS } from "./gl/oculus";
import { createMonument, MONUMENT_PROGRAMS } from "./gl/monument";
import { createSpirograph, SPIROGRAPH_PROGRAMS } from "./gl/spirograph";
import { createPendulumWave, PENDULUM_WAVE_PROGRAMS } from "./gl/pendulumWave";
import { createRippleTank, RIPPLE_TANK_PROGRAMS } from "./gl/rippleTank";
import { createMusicBox, MUSIC_BOX_PROGRAMS } from "./gl/musicBox";
import { createNebula, NEBULA_PROGRAMS } from "./gl/nebula";
import { createNeonHighway, NEON_HIGHWAY_PROGRAMS } from "./gl/neonHighway";
import { createOrrery, ORRERY_PROGRAMS } from "./gl/orrery";
import { createOscilloscope, OSCILLOSCOPE_PROGRAMS } from "./gl/oscilloscope";
import { createPalette, PALETTE_PROGRAMS } from "./gl/palette";
import { createPerpetualAqueduct, PERPETUAL_AQUEDUCT_PROGRAMS } from "./gl/perpetualAqueduct";
import { createPhyllotaxis, PHYLLOTAXIS_PROGRAMS } from "./gl/phyllotaxis";
import { createPond, POND_PROGRAMS } from "./gl/pond";
import { createRattrapante, RATTRAPANTE_PROGRAMS } from "./gl/rattrapante";
import { createRecord, RECORD_PROGRAMS } from "./gl/record";
import { createRingedPlanet, RINGED_PLANET_PROGRAMS } from "./gl/ringedPlanet";
import { createServerRoom, SERVER_ROOM_PROGRAMS } from "./gl/serverRoom";
import { createShadowPlan, SHADOW_PLAN_PROGRAMS } from "./gl/shadowPlan";
import { createSilk, SILK_PROGRAMS } from "./gl/silk";
import { createSnowfall, SNOWFALL_PROGRAMS } from "./gl/snowfall";
import { createSolarFlare, SOLAR_FLARE_PROGRAMS } from "./gl/solarFlare";
import { createSqueegee, SQUEEGEE_PROGRAMS } from "./gl/squeegee";
import { createStation, STATION_PROGRAMS } from "./gl/station";
import { createTerrain, TERRAIN_PROGRAMS } from "./gl/terrain";
import { createThreeGravities, THREE_GRAVITIES_PROGRAMS } from "./gl/threeGravities";
import { createTourbillon, TOURBILLON_PROGRAMS } from "./gl/tourbillon";
import { createTrain, TRAIN_PROGRAMS } from "./gl/train";
import { createVoxelDrop, VOXEL_DROP_PROGRAMS } from "./gl/voxelDrop";
import { createWarp, WARP_PROGRAMS } from "./gl/warp";
import { createWindow, WINDOW_PROGRAMS } from "./gl/window";

// -- Type Imports --
import type { Candidate, Kit, ProgramSource } from "./gl/kit";
import type { Dict } from "../../../i18n/en";
import type { BuiltinKind, VisualizerKind } from "../../../state/player/visualizerKind";

export interface VisualizerView {
  // The localized name, as an accessor for `t`.
  label: (d: Dict) => string;
  // The mark, drawn on the 24-unit stroke grid the app's icon set uses.
  glyph: ReactNode;
  factory?: (kit: Kit) => Candidate;
  // Every program the factory's candidate compiles, for warming the shader cache.
  programs?: readonly ProgramSource[];
}

export const VISUALIZER_VIEWS: Record<BuiltinKind, VisualizerView> = {
  ridge: {
    label: (d) => d.player.visualizerRidge,
    glyph: <path d="M2 20c3-1 4-9 8-9s4 6 7 6 3-5 5-6v9z" fill="currentColor" fillOpacity={0.3} />,
  },
  terrain: {
    label: (d) => d.player.visualizerTerrain,
    glyph: (
      <>
        <path d="M2 8c3 0 4-3 6-3s3 3 5 3 3-2 5-2 3 2 4 2" />
        <path d="M2 13c3 0 4-4 6-4s3 4 5 4 3-3 5-3 3 3 4 3" />
        <path d="M2 19c3 0 4-5 6-5s3 5 5 5 3-4 5-4 3 4 4 4" />
      </>
    ),
    factory: createTerrain,
    programs: TERRAIN_PROGRAMS,
  },
  liquid: {
    label: (d) => d.player.visualizerLiquid,
    glyph: (
      <>
        <path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z" />
        <path d="M9 15.5a3 3 0 0 0 3 3" opacity={0.6} />
      </>
    ),
    factory: createLiquid,
    programs: LIQUID_PROGRAMS,
  },
  warp: {
    label: (d) => d.player.visualizerWarp,
    glyph: (
      <>
        <circle cx="12" cy="12" r="10" />
        <circle cx="12" cy="12" r="5.5" />
        <circle cx="12" cy="12" r="2" />
        <path d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22" opacity={0.6} />
      </>
    ),
    factory: createWarp,
    programs: WARP_PROGRAMS,
  },
  nebula: {
    label: (d) => d.player.visualizerNebula,
    glyph: (
      <>
        <circle cx="12" cy="12" r="2.2" />
        <ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(-24 12 12)" />
        <circle cx="19.5" cy="7.2" r="1.2" />
        <circle cx="5" cy="16.5" r=".8" />
      </>
    ),
    factory: createNebula,
    programs: NEBULA_PROGRAMS,
  },
  bloom: {
    label: (d) => d.player.visualizerBloom,
    glyph: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M12 16.5A4.5 4.5 0 1 1 7.5 12 4.5 4.5 0 1 1 12 7.5a4.5 4.5 0 1 1 4.5 4.5 4.5 4.5 0 1 1-4.5 4.5" />
      </>
    ),
    factory: createBloom,
    programs: BLOOM_PROGRAMS,
  },
  heartbeat: {
    label: (d) => d.player.visualizerHeartbeat,
    glyph: <path d="M2 12h5l1.5 1.5L11 3l2.5 15 1.5-6h7" />,
    factory: createHeartbeat,
    programs: HEARTBEAT_PROGRAMS,
  },
  lissajous: {
    label: (d) => d.player.visualizerLissajous,
    glyph: <path d="M12 12C12 5 6 3 4.5 7S7 21 12 12s7.5-9 7.5-5S12 19 12 12" />,
    factory: createLissajous,
    programs: LISSAJOUS_PROGRAMS,
  },
  spirograph: {
    label: (d) => d.player.visualizerSpirograph,
    glyph: (
      <>
        <circle cx="12" cy="12" r="9" strokeDasharray="1 2.4" />
        <circle cx="9.5" cy="12" r="4.5" />
        <path d="M9.5 12l4.5-3" />
      </>
    ),
    factory: createSpirograph,
    programs: SPIROGRAPH_PROGRAMS,
  },
  "pendulum-wave": {
    label: (d) => d.player.visualizerPendulumWave,
    glyph: (
      <>
        <path d="M3 3h18" />
        <path d="M8 3l-3.5 12M12 3v13M16 3l3.5 12" />
        <circle cx="4.2" cy="17" r="1.8" fill="currentColor" stroke="none" />
        <circle cx="12" cy="18" r="1.8" fill="currentColor" stroke="none" />
        <circle cx="19.8" cy="17" r="1.8" fill="currentColor" stroke="none" />
      </>
    ),
    factory: createPendulumWave,
    programs: PENDULUM_WAVE_PROGRAMS,
  },
  "ripple-tank": {
    label: (d) => d.player.visualizerRippleTank,
    glyph: (
      <>
        <circle cx="7" cy="12" r="1.6" fill="currentColor" stroke="none" />
        <circle cx="17" cy="12" r="1.6" fill="currentColor" stroke="none" />
        <circle cx="7" cy="12" r="4" />
        <circle cx="17" cy="12" r="4" />
        <circle cx="7" cy="12" r="7.5" opacity="0.5" />
        <circle cx="17" cy="12" r="7.5" opacity="0.5" />
      </>
    ),
    factory: createRippleTank,
    programs: RIPPLE_TANK_PROGRAMS,
  },
  mandala: {
    label: (d) => d.player.visualizerMandala,
    glyph: (
      <>
        <rect x="9" y="9" width="6" height="6" rx="1" />
        <circle cx="12" cy="12" r="6.5" />
        <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1" />
      </>
    ),
    factory: createMandala,
    programs: MANDALA_PROGRAMS,
  },
  topographic: {
    label: (d) => d.player.visualizerTopographic,
    glyph: (
      <>
        <path d="M3 17c0-5 4-10 9-10s9 4 9 8c0 3-3 5-6 5H8c-3 0-5-1-5-3z" />
        <path d="M7.5 15.5c0-3 2-6 5-6s5 2 5 4.5c0 1.5-1.5 2.5-3 2.5H10c-1.5 0-2.5-.5-2.5-1z" opacity="0.65" />
        <circle cx="12" cy="13" r="1.3" opacity="0.35" />
      </>
    ),
    factory: createTopographic,
    programs: TOPOGRAPHIC_PROGRAMS,
  },
  monoliths: {
    label: (d) => d.player.visualizerMonoliths,
    glyph: (
      <>
        <rect x="4" y="9" width="3.5" height="12" rx="1.75" />
        <rect x="10.25" y="3" width="3.5" height="18" rx="1.75" />
        <rect x="16.5" y="7" width="3.5" height="14" rx="1.75" />
        <path d="M3 22.5h18" opacity="0.4" />
      </>
    ),
    factory: createMonoliths,
    programs: MONOLITHS_PROGRAMS,
  },
  orbital: {
    label: (d) => d.player.visualizerOrbital,
    glyph: (
      <>
        <ellipse cx="11" cy="12" rx="9.5" ry="5.5" transform="rotate(-28 12 12)" opacity="0.6" />
        <circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" />
        <path d="M18.4 6.2l2.2 1.6" />
        <path d="M3.4 16.4l1.9 1.9" />
      </>
    ),
    factory: createOrbital,
    programs: ORBITAL_PROGRAMS,
  },
  "spectrogram-waterfall": {
    label: (d) => d.player.visualizerSpectrogramWaterfall,
    glyph: (
      <>
        <path d="M2.5 15c4-1 6.5-5 9.5-5s5.5 4 9.5 5" />
        <path d="M2.5 18.5c4-1 6.5-5 9.5-5s5.5 4 9.5 5" opacity="0.65" />
        <path d="M2.5 22c4-1 6.5-5 9.5-5s5.5 4 9.5 5" opacity="0.35" />
        <path d="M2.5 11.5c4-1 6.5-5 9.5-5s5.5 4 9.5 5" />
      </>
    ),
    factory: createSpectrogramWaterfall,
    programs: SPECTROGRAM_WATERFALL_PROGRAMS,
  },
  halftone: {
    label: (d) => d.player.visualizerHalftone,
    glyph: (
      <g fill="currentColor" stroke="none">
        <circle cx="4.5" cy="19.5" r="2.5" />
        <circle cx="12" cy="19.5" r="2.5" />
        <circle cx="19.5" cy="19.5" r="2.5" />
        <circle cx="8.25" cy="13" r="1.8" />
        <circle cx="15.75" cy="13" r="1.8" />
        <circle cx="4.5" cy="6.5" r="1.1" />
        <circle cx="12" cy="6.5" r="1.1" />
        <circle cx="19.5" cy="6.5" r="1.1" />
      </g>
    ),
    factory: createHalftone,
    programs: HALFTONE_PROGRAMS,
  },
  "dot-spectrum": {
    label: (d) => d.player.visualizerDotSpectrum,
    glyph: (
      <g fill="currentColor">
        <circle cx="5" cy="19" r="1.6" />
        <circle cx="12" cy="19" r="1.6" />
        <circle cx="19" cy="19" r="1.6" />
        <circle cx="12" cy="12" r="1.6" />
        <circle cx="19" cy="12" r="1.6" />
        <circle cx="12" cy="5" r="1.6" />
      </g>
    ),
    factory: createDotSpectrum,
    programs: DOT_SPECTRUM_PROGRAMS,
  },
  "dot-cover": {
    label: (d) => d.player.visualizerDotCover,
    glyph: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="4" />
        <g fill="currentColor" stroke="none">
          <circle cx="8" cy="8" r="1.3" />
          <circle cx="12" cy="8" r="1.3" />
          <circle cx="16" cy="8" r="1.3" />
          <circle cx="8" cy="12" r="1.3" />
          <circle cx="12" cy="12" r="1.3" />
          <circle cx="16" cy="12" r="1.3" />
          <circle cx="8" cy="16" r="1.3" />
          <circle cx="12" cy="16" r="1.3" />
          <circle cx="16" cy="16" r="1.3" />
        </g>
      </>
    ),
    factory: createDotCover,
    programs: DOT_COVER_PROGRAMS,
  },
  "voxel-drop": {
    label: (d) => d.player.visualizerVoxelDrop,
    glyph: (
      <>
        <path d="M3 16 12 11.5 21 16 12 20.5Z" />
        <path d="M12 2.5 16 4.5 12 6.5 8 4.5Z" />
        <path d="M8 4.5v4l4 2 4-2v-4M12 6.5v4" />
      </>
    ),
    factory: createVoxelDrop,
    programs: VOXEL_DROP_PROGRAMS,
  },
  cymatics: {
    label: (d) => d.player.visualizerCymatics,
    glyph: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="4" />
        <path d="M12 5.5 Q12.8 11.2 18.5 12 Q12.8 12.8 12 18.5 Q11.2 12.8 5.5 12 Q11.2 11.2 12 5.5 Z" />
        <g fill="currentColor" stroke="none">
          <circle cx="6.8" cy="6.8" r="0.9" />
          <circle cx="17.2" cy="6.8" r="0.9" />
          <circle cx="6.8" cy="17.2" r="0.9" />
          <circle cx="17.2" cy="17.2" r="0.9" />
        </g>
      </>
    ),
    factory: createCymatics,
    programs: CYMATICS_PROGRAMS,
  },
  phyllotaxis: {
    label: (d) => d.player.visualizerPhyllotaxis,
    glyph: (
      <g fill="currentColor" stroke="none">
        <circle cx="10.1" cy="13.7" r="0.7" />
        <circle cx="12.3" cy="8.4" r="0.8" />
        <circle cx="14.7" cy="15.5" r="0.8" />
        <circle cx="7" cy="11.1" r="0.9" />
        <circle cx="16.8" cy="8.9" r="0.9" />
        <circle cx="10.4" cy="18" r="1" />
        <circle cx="8.9" cy="6" r="1" />
        <circle cx="18.8" cy="14.5" r="1.1" />
        <circle cx="4.9" cy="14.9" r="1.1" />
        <circle cx="15.4" cy="4.7" r="1.1" />
        <circle cx="14.5" cy="20.1" r="1.2" />
        <circle cx="4.4" cy="7.6" r="1.2" />
        <circle cx="21" cy="10" r="1.3" />
      </g>
    ),
    factory: createPhyllotaxis,
    programs: PHYLLOTAXIS_PROGRAMS,
  },
  "falling-sand": {
    label: (d) => d.player.visualizerFallingSand,
    glyph: (
      <>
        <path d="M8 7h8" />
        <path d="M3 20c3-4 6-5.5 9-5.5s6 1.5 9 5.5" />
        <g fill="currentColor" stroke="none">
          <circle cx="12" cy="3.5" r="1" />
          <circle cx="6.6" cy="9.4" r="1" />
          <circle cx="5.9" cy="12.6" r="1" />
          <circle cx="17.4" cy="9.4" r="1" />
          <circle cx="18.1" cy="12.6" r="1" />
        </g>
      </>
    ),
    factory: createFallingSand,
    programs: FALLING_SAND_PROGRAMS,
  },
  life: {
    label: (d) => d.player.visualizerLife,
    glyph: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="4" />
        <g fill="currentColor" stroke="none">
          <circle cx="12" cy="6.5" r="1.5" />
          <circle cx="17.5" cy="12" r="1.5" />
          <circle cx="6.5" cy="17.5" r="1.5" />
          <circle cx="12" cy="17.5" r="1.5" />
          <circle cx="17.5" cy="17.5" r="1.5" />
        </g>
      </>
    ),
    factory: createLife,
    programs: LIFE_PROGRAMS,
  },
  marquee: {
    label: (d) => d.player.visualizerMarquee,
    glyph: (
      <>
        <path d="M4 20V5h16v15" />
        <g fill="currentColor" stroke="none">
          <circle cx="8" cy="9" r="1.2" />
          <circle cx="12" cy="9" r="1.2" />
          <circle cx="16" cy="9" r="1.2" />
          <circle cx="8" cy="13" r="1.2" />
          <circle cx="16" cy="13" r="1.2" />
        </g>
      </>
    ),
    factory: createMarquee,
    programs: MARQUEE_PROGRAMS,
  },
  ink: {
    label: (d) => d.player.visualizerInk,
    glyph: (
      <>
        <path d="M12 3c-1.2 2.2-3 3.4-3 5.5a3 3 0 0 0 6 0c0-2.1-1.8-3.3-3-5.5z" />
        <path d="M10 14.5c-2 1-4 2.5-4 5.5M14 14.5c2 1 4 2.5 4 5.5M12 15v6" opacity={0.6} />
      </>
    ),
    factory: createInk,
    programs: INK_PROGRAMS,
  },
  mercury: {
    label: (d) => d.player.visualizerMercury,
    glyph: (
      <>
        <ellipse cx="12" cy="15" rx="9" ry="5" />
        <path d="M7 14.5c1.5-1.3 3.5-2 6-2" opacity={0.6} />
        <circle cx="17" cy="5.5" r="2" />
      </>
    ),
    factory: createMercury,
    programs: MERCURY_PROGRAMS,
  },
  glass: {
    label: (d) => d.player.visualizerGlass,
    glyph: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <path d="M15 6.5v4" opacity={0.6} />
        <path d="M15 12c-1.2 1.7-2 2.8-2 3.8a2 2 0 0 0 4 0c0-1-.8-2.1-2-3.8z" fill="currentColor" />
        <g fill="currentColor" stroke="none">
          <circle cx="8" cy="9" r="0.8" />
          <circle cx="9" cy="15" r="0.8" />
        </g>
      </>
    ),
    factory: createGlass,
    programs: GLASS_PROGRAMS,
  },
  silk: {
    label: (d) => d.player.visualizerSilk,
    glyph: (
      <>
        <path d="M3 6c3-2 6-2 9 0s6 2 9 0v12c-3 2-6 2-9 0s-6-2-9 0z" />
        <path d="M9 5.2c1 4.3 1 9.3 0 13.6" opacity={0.6} />
      </>
    ),
    factory: createSilk,
    programs: SILK_PROGRAMS,
  },
  pond: {
    label: (d) => d.player.visualizerPond,
    glyph: (
      <>
        <ellipse cx="12" cy="16.5" rx="10" ry="5" opacity={0.6} />
        <ellipse cx="12" cy="16.5" rx="4.5" ry="2" />
        <path d="M12 2.5c-1 1.7-2 2.8-2 4a2 2 0 0 0 4 0c0-1.2-1-2.3-2-4z" fill="currentColor" />
      </>
    ),
    factory: createPond,
    programs: POND_PROGRAMS,
  },
  train: {
    label: (d) => d.player.visualizerTrain,
    glyph: (
      <>
        <rect x="2" y="5" width="20" height="14" rx="4" />
        <path d="M2 15.5c3 0 4.5-2.5 7.5-2.5s4.5 2.5 12.5 2.5" opacity={0.6} />
        <path d="M9.5 8 6.5 10.5M15.5 8l-3 2.5" />
      </>
    ),
    factory: createTrain,
    programs: TRAIN_PROGRAMS,
  },
  record: {
    label: (d) => d.player.visualizerRecord,
    glyph: (
      <>
        <circle cx="9.5" cy="13" r="8" />
        <circle cx="9.5" cy="13" r="2.4" />
        <path d="M20.5 3.5V12l-4.5 4" />
      </>
    ),
    factory: createRecord,
    programs: RECORD_PROGRAMS,
  },
  snowfall: {
    label: (d) => d.player.visualizerSnowfall,
    glyph: (
      <>
        <path d="M9 4v12M3.8 7l10.4 6M3.8 13l10.4-6" />
        <g fill="currentColor" stroke="none">
          <circle cx="18.5" cy="5.5" r="1.3" />
          <circle cx="19.5" cy="13.5" r="1.3" />
          <circle cx="6" cy="20.5" r="1.3" />
          <circle cx="14.5" cy="20" r="1.3" />
        </g>
      </>
    ),
    factory: createSnowfall,
    programs: SNOWFALL_PROGRAMS,
  },
  latte: {
    label: (d) => d.player.visualizerLatte,
    glyph: (
      <>
        <circle cx="10.5" cy="12" r="8" />
        <path d="M18.5 9.5h1.5a2.5 2.5 0 0 1 0 5h-1.5" />
        <path
          d="M10.5 15.5c-2.5-1.5-3.9-2.9-3.9-4.5a1.95 1.95 0 0 1 3.9-.4 1.95 1.95 0 0 1 3.9.4c0 1.6-1.4 3-3.9 4.5z"
          fill="currentColor"
        />
      </>
    ),
    factory: createLatte,
    programs: LATTE_PROGRAMS,
  },
  fireflies: {
    label: (d) => d.player.visualizerFireflies,
    glyph: (
      <>
        <path d="M2 21h20" />
        <g opacity={0.6}>
          <path d="M6 21c-.3-2.4-1-3.9-2.2-5M6 21c.3-2.8 1-4.3 2.4-5.6" />
          <path d="M17 21c-.3-2.4-1-3.9-2.2-5M17 21c.3-2.8 1-4.3 2.4-5.6" />
        </g>
        <g fill="currentColor" stroke="none">
          <circle cx="7.5" cy="8" r="3.4" fillOpacity={0.25} />
          <circle cx="7.5" cy="8" r="1.5" />
          <circle cx="14" cy="4.5" r="1.2" />
          <circle cx="18.5" cy="9.5" r="1.4" />
          <circle cx="12.5" cy="12.5" r="1" />
        </g>
      </>
    ),
    factory: createFireflies,
    programs: FIREFLIES_PROGRAMS,
  },
  window: {
    label: (d) => d.player.visualizerWindow,
    glyph: (
      <>
        <rect x="4" y="3" width="16" height="15.5" rx="1.5" />
        <path d="M12 3v15.5M4 10.75h16" />
        <path d="M2 21.5h20" />
      </>
    ),
    factory: createWindow,
    programs: WINDOW_PROGRAMS,
  },
  lake: {
    label: (d) => d.player.visualizerLake,
    glyph: (
      <>
        <path d="M17 3.5a4 4 0 1 0 0 7 4.5 4.5 0 0 1 0-7z" fill="currentColor" />
        <path d="M2 13.5h20" />
        <path d="M12 17h5.5M13 20.5h3.5M4 17h3.5" opacity={0.6} />
      </>
    ),
    factory: createLake,
    programs: LAKE_PROGRAMS,
  },
  "neon-highway": {
    label: (d) => d.player.visualizerNeonHighway,
    glyph: (
      <>
        <path d="M2 11h20" />
        <path d="M10 11 3 21M14 11l7 10" />
        <path d="M12 14v1.5M12 18v3" opacity={0.6} />
      </>
    ),
    factory: createNeonHighway,
    programs: NEON_HIGHWAY_PROGRAMS,
  },
  "server-room": {
    label: (d) => d.player.visualizerServerRoom,
    glyph: (
      <>
        <rect x="5" y="2.5" width="14" height="19" rx="1.5" />
        <path d="M5 8.8h14M5 15.2h14" />
        <g fill="currentColor" stroke="none">
          <circle cx="8.5" cy="5.7" r="0.9" />
          <circle cx="8.5" cy="12" r="0.9" />
          <circle cx="8.5" cy="18.4" r="0.9" />
        </g>
      </>
    ),
    factory: createServerRoom,
    programs: SERVER_ROOM_PROGRAMS,
  },
  "circuit-board": {
    label: (d) => d.player.visualizerCircuitBoard,
    glyph: (
      <>
        <rect x="7" y="7" width="10" height="10" rx="1.5" />
        <path d="M10 7V3M14 7V3M10 21v-4M14 21v-4M3 10h4M3 14h4M17 10h4M17 14h4" opacity={0.6} />
      </>
    ),
    factory: createCircuitBoard,
    programs: CIRCUIT_BOARD_PROGRAMS,
  },
  oscilloscope: {
    label: (d) => d.player.visualizerOscilloscope,
    glyph: (
      <>
        <rect x="2" y="4" width="20" height="16" rx="3" opacity={0.6} />
        <path d="M5 13c1.8-6 3.2-6 4.5 0s2.7 6 4.5 0 2.5-4 5-2" />
      </>
    ),
    factory: createOscilloscope,
    programs: OSCILLOSCOPE_PROGRAMS,
  },
  hologram: {
    label: (d) => d.player.visualizerHologram,
    glyph: (
      <>
        <path d="M12 2.5 18 5.5v6L12 14.5 6 11.5v-6z" />
        <path d="M6 5.5l6 3 6-3M12 8.5v6" opacity={0.6} />
        <path d="M4 18.5c0-1.2 3.6-2 8-2s8 .8 8 2-3.6 2-8 2-8-.8-8-2z" />
      </>
    ),
    factory: createHologram,
    programs: HOLOGRAM_PROGRAMS,
  },
  "gravitational-waves": {
    label: (d) => d.player.visualizerGravitationalWaves,
    glyph: (
      <>
        <g fill="currentColor" stroke="none">
          <circle cx="10" cy="12" r="1.5" />
          <circle cx="14" cy="12" r="1.5" />
        </g>
        <path d="M17.5 8.5a5 5 0 0 1 0 7M6.5 8.5a5 5 0 0 0 0 7" />
        <path d="M19.8 6a8.5 8.5 0 0 1 0 12M4.2 6a8.5 8.5 0 0 0 0 12" opacity={0.6} />
      </>
    ),
    factory: createGravitationalWaves,
    programs: GRAVITATIONAL_WAVES_PROGRAMS,
  },
  "ringed-planet": {
    label: (d) => d.player.visualizerRingedPlanet,
    glyph: (
      <>
        <circle cx="12" cy="12" r="5.5" />
        <ellipse cx="12" cy="12" rx="10" ry="3.2" transform="rotate(-20 12 12)" opacity={0.6} />
      </>
    ),
    factory: createRingedPlanet,
    programs: RINGED_PLANET_PROGRAMS,
  },
  station: {
    label: (d) => d.player.visualizerStation,
    glyph: (
      <>
        <circle cx="12" cy="12" r="2.2" />
        <path d="M7 12h2.8M14.2 12H17" />
        <rect x="2" y="7.5" width="5" height="9" rx="0.6" />
        <rect x="17" y="7.5" width="5" height="9" rx="0.6" />
      </>
    ),
    factory: createStation,
    programs: STATION_PROGRAMS,
  },
  "solar-flare": {
    label: (d) => d.player.visualizerSolarFlare,
    glyph: (
      <>
        <path d="M1.5 8.1A13 13 0 0 1 15.9 22.5" />
        <path d="M7.45 8.8A6.2 6.2 0 1 1 15.2 16.55" />
      </>
    ),
    factory: createSolarFlare,
    programs: SOLAR_FLARE_PROGRAMS,
  },
  "event-horizon": {
    label: (d) => d.player.visualizerEventHorizon,
    glyph: (
      <>
        <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />
        <path d="M6 12A6 6 0 0 1 18 12" opacity={0.6} />
        <ellipse cx="12" cy="12.6" rx="10.5" ry="2.4" />
      </>
    ),
    factory: createEventHorizon,
    programs: EVENT_HORIZON_PROGRAMS,
  },
  "endless-stair": {
    label: (d) => d.player.visualizerEndlessStair,
    glyph: (
      <>
        <path d="M3 20h4v-4h4v-4h4V8h5" />
        <path d="M20 8v12H7" opacity={0.6} />
      </>
    ),
    factory: createEndlessStair,
    programs: ENDLESS_STAIR_PROGRAMS,
  },
  "three-gravities": {
    label: (d) => d.player.visualizerThreeGravities,
    glyph: (
      <>
        <path d="M4 20V9h5v5h5" />
        <path d="M4 9l5-4h8l3 3v8" opacity={0.6} />
        <path d="M14 20h6" opacity={0.6} />
      </>
    ),
    factory: createThreeGravities,
    programs: THREE_GRAVITIES_PROGRAMS,
  },
  doorway: {
    label: (d) => d.player.visualizerDoorway,
    glyph: (
      <>
        <path d="M4 21V3h16v18" />
        <path d="M8.5 21V8h7v13" opacity={0.6} />
        <path d="M11 21v-5h2v5" opacity={0.35} />
      </>
    ),
    factory: createDoorway,
    programs: DOORWAY_PROGRAMS,
  },
  metamorphosis: {
    label: (d) => d.player.visualizerMetamorphosis,
    glyph: (
      <>
        <path d="M4 4h4v4H4z" opacity={0.35} />
        <path d="M12 3l4.5 2.6v5.2L12 13.4 7.5 10.8V5.6z" opacity={0.6} />
        <path d="M12 10.6l4.5 2.6v5.2L12 21l-4.5-2.6v-5.2zM12 10.6v5.4M7.5 13.2L12 16l4.5-2.8" />
      </>
    ),
    factory: createMetamorphosis,
    programs: METAMORPHOSIS_PROGRAMS,
  },
  "perpetual-aqueduct": {
    label: (d) => d.player.visualizerPerpetualAqueduct,
    glyph: (
      <>
        <path d="M3 9h12M3 12h12M5 21v-5a2 2 0 0 1 4 0v5M11 21v-5a2 2 0 0 1 4 0v5" />
        <path d="M15 9V4h3M18 4v17" opacity={0.6} />
      </>
    ),
    factory: createPerpetualAqueduct,
    programs: PERPETUAL_AQUEDUCT_PROGRAMS,
  },
  "gear-train": {
    label: (d) => d.player.visualizerGearTrain,
    glyph: (
      <>
        <circle cx="9" cy="14" r="4.6" />
        <circle cx="9" cy="14" r="6.3" strokeWidth={2.4} strokeDasharray="1.9 1.9" opacity={0.6} />
        <circle cx="17.4" cy="6.6" r="2.4" />
        <circle cx="17.4" cy="6.6" r="3.9" strokeWidth={2.2} strokeDasharray="1.5 1.5" opacity={0.6} />
        <circle cx="9" cy="14" r="1.3" fill="currentColor" />
      </>
    ),
    factory: createGearTrain,
    programs: GEAR_TRAIN_PROGRAMS,
  },
  tourbillon: {
    label: (d) => d.player.visualizerTourbillon,
    glyph: (
      <>
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="9" strokeWidth={2.2} strokeDasharray="0.8 2.3" opacity={0.6} />
        <path d="M12 12 L12 5.6 M12 12 L17.5 15.2 M12 12 L6.5 15.2" />
        <circle cx="12" cy="12" r="4.2" opacity={0.7} />
        <circle cx="12" cy="12" r="1.3" fill="currentColor" />
      </>
    ),
    factory: createTourbillon,
    programs: TOURBILLON_PROGRAMS,
  },
  "music-box": {
    label: (d) => d.player.visualizerMusicBox,
    glyph: (
      <>
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="2.8" opacity={0.7} />
        <path d="M14.8 12 H21" strokeWidth={2.4} />
        <path d="M15.6 12.6 V16.6 M17.6 12.6 V17.4 M19.6 12.6 V18.2" opacity={0.6} />
        <circle cx="7.4" cy="7.6" r="0.9" fill="currentColor" />
        <circle cx="6.2" cy="14.6" r="0.9" fill="currentColor" />
        <circle cx="11.2" cy="5.4" r="0.9" fill="currentColor" />
      </>
    ),
    factory: createMusicBox,
    programs: MUSIC_BOX_PROGRAMS,
  },
  orrery: {
    label: (d) => d.player.visualizerOrrery,
    glyph: (
      <>
        <circle cx="12" cy="12" r="3.5" />
        <circle cx="12" cy="12" r="8.5" opacity={0.6} />
        <circle cx="18.9" cy="7" r="1.8" fill="currentColor" />
      </>
    ),
    factory: createOrrery,
    programs: ORRERY_PROGRAMS,
  },
  rattrapante: {
    label: (d) => d.player.visualizerRattrapante,
    glyph: (
      <>
        <path d="M12 13 L4.2 7.6 A9.5 9.5 0 0 1 12 3.5 Z" opacity={0.6} />
        <path d="M12 13 L6.4 6.2" />
        <path d="M12 13 L9.6 4.4" />
        <circle cx="12" cy="13" r="1.4" fill="currentColor" />
      </>
    ),
    factory: createRattrapante,
    programs: RATTRAPANTE_PROGRAMS,
  },
  spill: {
    label: (d) => d.player.visualizerSpill,
    glyph: (
      <>
        <circle cx="7" cy="8" r="3.2" />
        <circle cx="17" cy="8" r="3.2" />
        <path d="M7 11.2 C7 17 12 13 12 18 C12 21 16 20 21 20" opacity={0.6} />
      </>
    ),
    factory: createSpill,
    programs: SPILL_PROGRAMS,
  },
  "vu-meter": {
    label: (d) => d.player.visualizerVuMeter,
    glyph: (
      <>
        <path d="M3.5 18 A9.5 9.5 0 0 1 20.5 18" opacity={0.6} />
        <path d="M12 18 L16.5 8.5" />
        <circle cx="12" cy="18" r="1.4" fill="currentColor" />
      </>
    ),
    factory: createVuMeter,
    programs: VU_METER_PROGRAMS,
  },
  desk: {
    label: (d) => d.player.visualizerDesk,
    glyph: (
      <>
        <path d="M6 4 V20" opacity={0.6} />
        <path d="M12 4 V20" opacity={0.6} />
        <path d="M18 4 V20" opacity={0.6} />
        <path d="M4 15 H8" />
        <path d="M10 8 H14" />
        <path d="M16 12 H20" />
      </>
    ),
    factory: createDesk,
    programs: DESK_PROGRAMS,
  },
  nixie: {
    label: (d) => d.player.visualizerNixie,
    glyph: (
      <>
        <rect x="7" y="3" width="10" height="18" rx="5" opacity={0.6} />
        <path d="M10.5 9.5 L12.5 8 V16" />
      </>
    ),
    factory: createNixie,
    programs: NIXIE_PROGRAMS,
  },
  "spring-reverb": {
    label: (d) => d.player.visualizerSpringReverb,
    glyph: (
      <>
        <path d="M2.5 12 C4.5 4 6.5 4 7.5 12 C8.5 20 10.5 20 11.5 12 C12.5 4 14.5 4 15.5 12 C16.5 20 18.5 20 21.5 12" />
      </>
    ),
    factory: createSpringReverb,
    programs: SPRING_REVERB_PROGRAMS,
  },
  "chart-recorder": {
    label: (d) => d.player.visualizerChartRecorder,
    glyph: (
      <>
        <path d="M3 4 V20" opacity={0.35} />
        <path d="M3 8 H21" opacity={0.35} />
        <path d="M3 14 H21" opacity={0.35} />
        <path d="M3 17 L8 9 L12 15 L16 6 L21 12" />
      </>
    ),
    factory: createChartRecorder,
    programs: CHART_RECORDER_PROGRAMS,
  },
  lathe: {
    label: (d) => d.player.visualizerLathe,
    glyph: (
      <>
        <circle cx="12" cy="13" r="8" opacity={0.6} />
        <circle cx="12" cy="13" r="4" opacity={0.35} />
        <circle cx="12" cy="13" r="1.2" fill="currentColor" />
        <path d="M21 3 L14.5 9.5" />
      </>
    ),
    factory: createLathe,
    programs: LATHE_PROGRAMS,
  },
  "piano-roll": {
    label: (d) => d.player.visualizerPianoRoll,
    glyph: (
      <>
        <path d="M3 6 H10" />
        <path d="M7 11 H16" />
        <path d="M12 16 H21" />
        <path d="M3 20 H8" opacity={0.6} />
        <path d="M14 20 H19" opacity={0.6} />
      </>
    ),
    factory: createPianoRoll,
    programs: PIANO_ROLL_PROGRAMS,
  },
  "shadow-plan": {
    label: (d) => d.player.visualizerShadowPlan,
    glyph: (
      <>
        <rect x="4" y="4" width="6.5" height="6.5" />
        <path d="M10.5 4 L15 8.5 V15 H8.5 L4 10.5" opacity={0.6} />
        <rect x="14.5" y="13.5" width="6" height="6.5" />
        <path d="M20.5 13.5 L21.5 14.5 M14.5 20 L15.5 21" opacity={0.6} />
      </>
    ),
    factory: createShadowPlan,
    programs: SHADOW_PLAN_PROGRAMS,
  },
  "dead-load": {
    label: (d) => d.player.visualizerDeadLoad,
    glyph: (
      <>
        <path d="M5 3 V21 M19 3 V21 M5 5 H19" />
        <path d="M9 5 V8 M15 5 V8" opacity={0.6} />
        <rect x="8" y="9" width="8" height="6" />
        <path d="M7 20 H17 M9 17.5 H15" />
      </>
    ),
    factory: createDeadLoad,
    programs: DEAD_LOAD_PROGRAMS,
  },
  "light-cannons": {
    label: (d) => d.player.visualizerLightCannons,
    glyph: (
      <>
        <path d="M3 4 H21 V8 H3 Z" />
        <path d="M7 8 L5 20 M12 8 L10 20 M17 8 L15 20" opacity={0.6} />
        <path d="M3 20 H21" />
      </>
    ),
    factory: createLightCannons,
    programs: LIGHT_CANNONS_PROGRAMS,
  },
  "fault-line": {
    label: (d) => d.player.visualizerFaultLine,
    glyph: (
      <>
        <path d="M3 4.5 H10 V9.5 H3 Z M12 4.5 H21 V9.5 H12 Z" />
        <path d="M3 11.5 H12.5 V16.5 H3 Z M15 11.5 H21 V16.5 H15 Z" />
        <path d="M3 19.5 H21" opacity={0.6} />
      </>
    ),
    factory: createFaultLine,
    programs: FAULT_LINE_PROGRAMS,
  },
  cantilever: {
    label: (d) => d.player.visualizerCantilever,
    glyph: (
      <>
        <path d="M10 3 H14 V21 H10 Z" />
        <path d="M3 6.5 H12 V10 H3 Z" opacity={0.6} />
        <path d="M12 12.5 H21 V16 H12 Z" opacity={0.6} />
      </>
    ),
    factory: createCantilever,
    programs: CANTILEVER_PROGRAMS,
  },
  monument: {
    label: (d) => d.player.visualizerMonument,
    glyph: (
      <>
        <path d="M3 21 L7 5 L10 5 L9 21 Z" />
        <path d="M21 21 L17 5 L14 5 L15 21 Z" />
        <path d="M5 21 L5 12 L8 12 L8 21 Z" opacity={0.6} />
        <path d="M19 21 L19 12 L16 12 L16 21 Z" opacity={0.6} />
      </>
    ),
    factory: createMonument,
    programs: MONUMENT_PROGRAMS,
  },
  interchange: {
    label: (d) => d.player.visualizerInterchange,
    glyph: (
      <>
        <path d="M2 6 L22 4 L22 8 L2 10 Z" opacity={0.6} />
        <path d="M2 13 L22 11 L22 15 L2 17 Z" />
        <path d="M6 17 L6 21 L10 21 L10 17 Z" />
        <path d="M14 15 L14 21 L18 21 L18 15 Z" />
      </>
    ),
    factory: createInterchange,
    programs: INTERCHANGE_PROGRAMS,
  },
  oculus: {
    label: (d) => d.player.visualizerOculus,
    glyph: (
      <>
        <circle cx={12} cy={12} r={10} opacity={0.35} />
        <circle cx={12} cy={12} r={6.5} opacity={0.6} />
        <circle cx={12} cy={12} r={3} />
      </>
    ),
    factory: createOculus,
    programs: OCULUS_PROGRAMS,
  },
  "alla-prima": {
    label: (d) => d.player.visualizerAllaPrima,
    glyph: (
      <>
        <path d="M4 19 C6 13 10 17 13 11 S18 6 20 4" />
        <path d="M4 14 C6 9.5 9 12 11 7.5" opacity={0.6} />
        <circle cx={17} cy={17} r={2.5} opacity={0.6} />
      </>
    ),
    factory: createAllaPrima,
    programs: ALLA_PRIMA_PROGRAMS,
  },
  stencil: {
    label: (d) => d.player.visualizerStencil,
    glyph: (
      <>
        <rect x={4} y={4} width={16} height={16} rx={1.5} opacity={0.35} />
        <path d="M4 14 L9 9 L13 13 L20 6 V20 H4 Z" />
        <circle cx={16} cy={8} r={1.5} opacity={0.6} />
      </>
    ),
    factory: createStencil,
    programs: STENCIL_PROGRAMS,
  },
  drip: {
    label: (d) => d.player.visualizerDrip,
    glyph: (
      <>
        <path d="M5 4 C9 8 11 6 15 11 S17 16 19 20" />
        <circle cx={8} cy={17} r={2} opacity={0.6} />
        <circle cx={18} cy={6} r={1.5} opacity={0.6} />
        <circle cx={14} cy={19} r={1} />
      </>
    ),
    factory: createDrip,
    programs: DRIP_PROGRAMS,
  },
  palette: {
    label: (d) => d.player.visualizerPalette,
    glyph: (
      <>
        <path d="M12 3 C6 3 3 7.5 3 12 C3 17 7 21 12 21 C14.5 21 15 19 13.5 17.5 C12 16 13 14 15.5 14 H18 C20 14 21 12.5 21 11 C21 6.5 17 3 12 3 Z" />
        <circle cx={8} cy={10} r={1.5} opacity={0.6} />
        <circle cx={12} cy={7.5} r={1.5} opacity={0.6} />
        <circle cx={16.5} cy={9.5} r={1.5} opacity={0.6} />
        <circle cx={7.5} cy={15} r={1.5} opacity={0.6} />
      </>
    ),
    factory: createPalette,
    programs: PALETTE_PROGRAMS,
  },
  cutouts: {
    label: (d) => d.player.visualizerCutouts,
    glyph: (
      <>
        <path d="M5 15 C5 8 11 4 19 5 C19 12 14 18 5 15 Z" />
        <path d="M7 17 L15 9" opacity={0.6} />
        <circle cx={17} cy={18} r={2} opacity={0.6} />
      </>
    ),
    factory: createCutouts,
    programs: CUTOUTS_PROGRAMS,
  },
  squeegee: {
    label: (d) => d.player.visualizerSqueegee,
    glyph: (
      <>
        <path d="M4 7 H16" />
        <path d="M16 4 V10" />
        <path d="M4 12 H20" opacity={0.6} />
        <path d="M4 17 H14" opacity={0.6} />
        <path d="M17 17 H20" opacity={0.35} />
      </>
    ),
    factory: createSqueegee,
    programs: SQUEEGEE_PROGRAMS,
  },
  "pixel-sort": {
    label: (d) => d.player.visualizerPixelSort,
    glyph: (
      <>
        <path d="M6 4 V20" opacity={0.35} />
        <path d="M12 4 V20" opacity={0.35} />
        <path d="M18 4 V20" opacity={0.35} />
        <path d="M6 5 V9 M6 13 V19" />
        <path d="M12 4 V12 M12 15 V18" />
        <path d="M18 8 V17" />
      </>
    ),
    factory: createPixelSort,
    programs: PIXEL_SORT_PROGRAMS,
  },
  "droste-cover": {
    label: (d) => d.player.visualizerDrosteCover,
    glyph: (
      <>
        <rect x="3.5" y="3.5" width="17" height="17" rx="2" />
        <rect x="7.5" y="7.5" width="9" height="9" rx="1" opacity={0.7} />
        <rect x="10.2" y="10.2" width="3.6" height="3.6" rx="0.5" opacity={0.5} />
      </>
    ),
    factory: createDrosteCover,
    programs: DROSTE_COVER_PROGRAMS,
  },
  "cover-kaleidoscope": {
    label: (d) => d.player.visualizerCoverKaleidoscope,
    glyph: (
      <>
        <circle cx="12" cy="12" r="9" opacity={0.6} />
        <path d="M12 12 L12 3 M12 12 L19.8 7.5 M12 12 L19.8 16.5 M12 12 L12 21 M12 12 L4.2 16.5 M12 12 L4.2 7.5" />
      </>
    ),
    factory: createCoverKaleidoscope,
    programs: COVER_KALEIDOSCOPE_PROGRAMS,
  },
  "cover-relief": {
    label: (d) => d.player.visualizerCoverRelief,
    glyph: (
      <>
        <path d="M3 18 C7 18 8 12 12 12 C16 12 17 18 21 18" opacity={0.6} />
        <path d="M3 13 C7 13 8 7 12 7 C16 7 17 13 21 13" />
        <path d="M3 8.5 C7 8.5 8 4 12 4 C16 4 17 8.5 21 8.5" opacity={0.4} />
      </>
    ),
    factory: createCoverRelief,
    programs: COVER_RELIEF_PROGRAMS,
  },
  mosaic: {
    label: (d) => d.player.visualizerMosaic,
    glyph: (
      <>
        <rect x="3.5" y="3.5" width="7" height="7" rx="1" />
        <rect x="13.5" y="3.5" width="7" height="7" rx="1" opacity={0.6} />
        <rect x="3.5" y="13.5" width="7" height="7" rx="1" opacity={0.6} />
        <rect x="13.5" y="13.5" width="7" height="7" rx="1" />
      </>
    ),
    factory: createMosaic,
    programs: MOSAIC_PROGRAMS,
  },
  "slit-scan": {
    label: (d) => d.player.visualizerSlitScan,
    glyph: (
      <>
        <path d="M4 6 H20" />
        <path d="M5 10 H21" opacity={0.7} />
        <path d="M7 14 H19" opacity={0.5} />
        <path d="M9 18 H17" opacity={0.35} />
      </>
    ),
    factory: createSlitScan,
    programs: SLIT_SCAN_PROGRAMS,
  },
  shatter: {
    label: (d) => d.player.visualizerShatter,
    glyph: (
      <>
        <rect x="3.5" y="3.5" width="17" height="17" rx="1.5" />
        <path d="M3.5 10 L12 8 L20.5 12 M12 8 L9 20.5 M12 8 L14 3.5" />
      </>
    ),
    factory: createShatter,
    programs: SHATTER_PROGRAMS,
  },
  woven: {
    label: (d) => d.player.visualizerWoven,
    glyph: (
      <>
        <path d="M5 4 V20 M10 4 V20 M15 4 V20 M20 4 V20" opacity={0.4} />
        <path d="M3 7 H7 M12 7 H17" />
        <path d="M8 12 H13 M18 12 H21" />
        <path d="M3 17 H7 M12 17 H17" />
      </>
    ),
    factory: createWoven,
    programs: WOVEN_PROGRAMS,
  },
  off: {
    label: (d) => d.player.visualizerOff,
    glyph: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="m5.6 5.6 12.8 12.8" />
      </>
    ),
  },
};

/** The programs a kind compiles, or an empty list for a kind that draws without WebGL. */
export function programsOf(kind: BuiltinKind): readonly ProgramSource[] {
  return VISUALIZER_VIEWS[kind].programs ?? [];
}

// The stills ship as files and resolve to URLs, so none of them lands in a JS chunk.
const THUMBS = import.meta.glob<string>("../../../assets/visualizer-thumbs/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});

/** The URL of a kind's pre-rendered still in a theme, or null when none was captured. */
export function thumbFor(kind: VisualizerKind, theme: "light" | "dark"): string | null {
  return THUMBS[`../../../assets/visualizer-thumbs/${kind}-${theme}.webp`] ?? null;
}
