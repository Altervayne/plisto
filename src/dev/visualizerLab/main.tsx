/*
 * The visualizer render lab. A dev-only page that draws the GL kinds through the real renderer from a
 * fixed scene. Query params: mode=view|hash|port|examples|port-nets|thumb|still|bench|flash|steps|level|calm,
 * kind (one GL kind; absent means all of them, except view, which takes glass), scene=<id> (a scene module
 * the registry does not hold, drawn in place of kind; dark=1 marks it dark-only), theme=light|dark and
 * layout=player|player-corner|ambient|ambient-side|ambient-corner|ambient-anchor (absent means player and
 * ambient for hash, and player and ambient-side for the measures; view takes player). player-corner is the
 * Player with a corner tile and the scenes framed on an anchor in the middle. ambient-side is the app's ambient
 * stage with the cover left and the words right; ambient-corner and ambient-anchor put a small tile and the
 * words top-left, with the scenes framed on the tile or on an invisible anchor at the side layout's cover
 * size. tile=drawn marks a scene= module as painting its own cover tile: the real art is never laid over it and
 * the stage reports the art as not shown, as the app does for a drawn tile. A registered kind follows its own
 * declaration. Still mode returns one composed rest still per kind and layout (absent: ambient-side, ambient-corner
 * and ambient-anchor) as a data URL. Every non-view mode writes its result as JSON into <pre id="out"> and sets
 * body[data-done]. Thumb mode also takes
 * kind=ridge: the Canvas 2D ridge, drawn by its real component. Port mode returns hash's rows for the plugin
 * fixtures (plugin-kit/visualizers/fixtures) drawn through the runtime bundle; kind=ridge there is the
 * hand-written raw port, which hash has no row for. Examples mode returns the same rows for the kinds of the
 * plugin kit examples (plugin-kit/visualizers/examples), example=<folder> narrowing it to one, each kind
 * named <folder>/<kind id>. port-nets plays each fixture through the runtime over
 * the steps/flash window (from, for, track, react) and reports the cell meter's reading, the step cost and
 * the first-frame time; it takes the dark theme and the player layout unless theme= or layout= says otherwise.
 *
 * Measures read the composited picture (the layout's ground, then the layer in the kind's blend): steps
 * (brightness steps over a window of the song), flash (with kind or scene: WCAG flashes over the same
 * window, red=0|1 to force the red check; with neither: Fireflies' worst case), level (level=0..1, the
 * brightness a motion signal at its cap adds; holdBands=1 holds the bands in every run, for the beat's share alone) and calm (the Calm rule, on the raw framebuffer). steps and
 * flash take from=<s> and for=<s>, the song seconds read (default: the drop from 34 s, for 10 s), and
 * react=calm|balanced|lively (default lively). track=<name> plays a dumped real track
 * (.atlas/lab-tracks/<name>.json) in place of the song: from and for then read track seconds, and the animated
 * view (anim=1) plays it from its start. fine=1 marks a scene= module as drawing from the 128-band spectrum,
 * which the registry cannot say for it. bench takes ref=<kind> to time the kinds under the song's drop with
 * the track playing, as a ratio to that kind. In the animated view, the n key bumps the frame's trackSeq, as a
 * track change does.
 */

// -- Local Imports --
import {
  LAB_LAYOUTS,
  LAB_T,
  applyTheme,
  coverPixels,
  labFrame,
  paintCover,
  reseed,
  sceneTheme,
  setDpr,
  tileOf,
  withSeededRandom,
  type LabLayoutId,
  type LabTheme,
} from "./labScene";
import { runBench } from "./labBench";
import { runLevel, runCalm } from "./labHold";
import { DEFAULT_WINDOW, runDropFlash, runFireflyFlash, runSteps, type Probe } from "./labMeasure";
import { parseReadWindow, pickLayoutIds, pickReactivity, pickTileMode, type ReadWindow } from "./labParams";
import { rgbCss } from "./labCompose";
import { SONG_SECONDS, createLabSong } from "./labSong";
import { createLabReplay, loadTrack, type LoadedTrack } from "./labReplay";
import { blendOf, darkOnlyOf, loadScene, openLab, tileModeOf, type LabScene } from "./labSceneModule";
import { runThumb } from "./labThumbs";
import { STILL_LAYOUTS, runStills } from "./labStills";
import { readPixels, sha256 } from "./labPixels";
import { runExamples } from "./labExamples";
import { runPort } from "./labPort";
import { runPortNets } from "./labPortNets";

// -- State Imports --
import {
  VISUALIZER_KINDS,
  isGlKind,
  needsFineSpectrum,
  type VisualizerKind,
} from "../../state/player/visualizerKind";

// -- Style Imports --
import "../../styles/tokens.css";
import "../../styles/base.css";

const THEMES: LabTheme[] = ["light", "dark"];
const GL_KINDS = VISUALIZER_KINDS.filter(isGlKind);
// The layouts a run covers when layout= is absent: hash keeps the two it always had; the measures take the
// Player and the app's real ambient stage.
const HASH_LAYOUTS: LabLayoutId[] = ["player", "ambient"];
const MEASURE_LAYOUTS: LabLayoutId[] = ["player", "ambient-side"];
const VIEW_LAYOUT: LabLayoutId[] = ["player"];

const params = new URLSearchParams(location.search);

// The unregistered scene a run draws in place of a registered kind, when scene= names one.
let scene: LabScene | null = null;

function pickKinds(fallback: readonly string[]): string[] {
  if (scene) return [scene.id];
  const raw = params.get("kind");
  if (!raw) return [...fallback];
  if (!(GL_KINDS as readonly string[]).includes(raw)) throw new Error(`unknown GL kind: ${raw}`);
  return [raw];
}

/** The kinds a port run draws: the GL kinds, or the raw Ridge port when kind=ridge. */
function pickPortKinds(): string[] {
  return params.get("kind") === "ridge" ? ["ridge"] : pickKinds(GL_KINDS);
}

function pickThumbKinds(): string[] {
  if (scene) return [scene.id];
  return params.get("kind") === "ridge" ? ["ridge"] : params.get("kind") ? pickKinds(GL_KINDS) : ["ridge", ...GL_KINDS];
}

function pickThemes(): LabTheme[] {
  const raw = params.get("theme");
  return raw === "light" || raw === "dark" ? [raw] : THEMES;
}

function open(kind: string, layoutId: LabLayoutId) {
  return openLab(scene, kind, layoutId);
}

async function runHash() {
  const cover = await coverPixels();
  const rows: { kind: string; theme: string; layout: string; sha256: string }[] = [];
  setDpr(1);
  for (const kind of pickKinds(GL_KINDS)) {
    for (const theme of pickThemes()) {
      const drawn = sceneTheme(darkOnlyOf(scene, kind), theme);
      applyTheme(drawn);
      for (const layout of pickLayoutIds(params.get("layout"), HASH_LAYOUTS)) {
        const { canvas, renderer } = open(kind, layout);
        reseed();
        renderer.still(kind, labFrame(drawn, layout, cover));
        rows.push({ kind, theme, layout, sha256: await sha256(readPixels(canvas)) });
        renderer.dispose();
      }
    }
  }
  return rows;
}

/** Shows one kind on its ground in the page, blended the way the app blends it. */
async function runView() {
  const kind = pickKinds(["glass"])[0];
  const theme = pickThemes()[0];
  const layoutId = pickLayoutIds(params.get("layout"), VIEW_LAYOUT)[0];
  const layout = LAB_LAYOUTS[layoutId];
  const drawn = sceneTheme(darkOnlyOf(scene, kind), theme);
  applyTheme(drawn);
  setDpr(1);
  const cover = await coverPixels();
  const frame = labFrame(drawn, layoutId, cover);

  const stage = document.createElement("div");
  stage.style.cssText = `position:relative;width:${layout.width}px;height:${layout.height}px;background:${rgbCss(frame.ground)};overflow:hidden`;
  const { canvas, renderer } = open(kind, layoutId);
  canvas.style.cssText = `position:absolute;inset:0;width:100%;height:100%;mix-blend-mode:${blendOf(scene, kind, frame.light)}`;
  stage.append(canvas);
  // A drawn or hidden tile is the kind's own: the real art is never laid over it.
  if (tileModeOf(scene, kind, layoutId) === "show") {
    const tile = paintCover(512);
    const { rect, radius } = tileOf(layoutId);
    const [cx, cy, cw, ch] = rect;
    tile.style.cssText = `position:absolute;left:${cx}px;top:${cy}px;width:${cw}px;height:${ch}px;border-radius:${radius}px`;
    stage.append(tile);
  }
  document.body.appendChild(stage);

  reseed();
  if (params.get("anim") === "1") {
    // song=1 plays the song, or track= the real track, from its start at the reactivity in react=; otherwise
    // the frame holds the rest signal.
    const reactivity = pickReactivity(params.get("react"), "balanced");
    const track = await pickTrack();
    const song = track ? createLabReplay(track.dump, reactivity) : params.get("song") === "1" ? createLabSong(0, reactivity) : null;
    let trackSeq = frame.trackSeq;
    window.addEventListener("keydown", (e) => {
      if (e.key === "n") trackSeq += 1;
    });
    let last = 0;
    const loop = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      const m = song ? song.step(dt) : null;
      const fine = m && needsFineOf(kind) ? m.fine : null;
      const progress = m ? (track ? Math.min(1, m.position / track.dump.durationSecs) : (m.position % SONG_SECONDS) / SONG_SECONDS) : frame.progress;
      renderer.render(kind, { ...frame, sig: m ? m.sig : frame.sig, fine, t: now / 1000, dt, still: false, trackSeq, position: m ? m.position : frame.position, progress });
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  } else {
    renderer.still(kind, { ...frame, t: LAB_T });
  }
  return { kind, theme, layout: layoutId };
}

// The kinds whose flash measure also checks saturated-red changes: a colour split, or a family that ships
// without a "Can flash" mark (Liminal, Clockwork).
const RED_CHECKED = [
  "neon-highway",
  "hologram",
  "pixel-sort",
  "three-gravities",
  "endless-stair",
  "doorway",
  "metamorphosis",
  "perpetual-aqueduct",
  "droste-cover",
  "gear-train",
  "tourbillon",
  "music-box",
  "orrery",
  "rattrapante",
  "spill",
  "vu-meter",
  "desk",
  "nixie",
  "spring-reverb",
  "chart-recorder",
  "lathe",
  "piano-roll",
];

/** Whether a kind draws from the fine spectrum: the registry says for a kind; fine=1 says for an unregistered scene. */
function needsFineOf(kind: string): boolean {
  return scene && kind === scene.id ? params.get("fine") === "1" : needsFineSpectrum(kind as VisualizerKind);
}

/** The real track track= names, or null when it is absent. */
async function pickTrack(): Promise<LoadedTrack | null> {
  const name = params.get("track");
  return name ? loadTrack(name) : null;
}

// The window a track run reads when from= and for= are absent: its first ten seconds.
const TRACK_WINDOW = { from: 0, length: 10 };

/** The real track and the song or track window a run reads: from= and for=, else the defaults. */
async function readWindowOf(windowed = true): Promise<{ track: LoadedTrack | null; window: ReadWindow }> {
  const track = await pickTrack();
  const defaults = track ? TRACK_WINDOW : DEFAULT_WINDOW;
  const end = track ? track.dump.durationSecs : SONG_SECONDS;
  const read = windowed ? parseReadWindow(params.get("from"), params.get("for"), defaults, end) : defaults;
  return { track, window: read };
}

/** The scene a measure runs on, with the themes, layouts and song window the query asks for. */
async function probeOf(kind: string, windowed = true): Promise<Probe> {
  setDpr(1);
  const { track, window: read } = await readWindowOf(windowed);
  return {
    kind,
    darkOnly: darkOnlyOf(scene, kind),
    needsFine: needsFineOf(kind),
    window: read,
    reactivity: pickReactivity(params.get("react"), "lively"),
    track,
    blend: (light) => blendOf(scene, kind, light),
    cover: await coverPixels(),
    themes: pickThemes(),
    layouts: pickLayoutIds(params.get("layout"), MEASURE_LAYOUTS),
    open: (layout) => open(kind, layout),
  };
}

async function measureProbe(): Promise<Probe> {
  const kind = pickKinds([])[0];
  if (!kind) throw new Error("this mode needs kind= or scene=");
  return probeOf(kind);
}

async function runFlash() {
  if (!scene && !params.get("kind")) {
    const theme: LabTheme = params.get("theme") === "light" ? "light" : "dark";
    if (params.has("from") || params.has("for")) throw new Error("from= and for= do not apply to Fireflies' worst case");
    return runFireflyFlash(await probeOf("fireflies", false), theme);
  }
  const probe = await measureProbe();
  const red = params.get("red");
  return runDropFlash(probe, red ? red === "1" : RED_CHECKED.includes(probe.kind));
}

/** The kind a bench is timed against, or null for Glass at rest. */
function pickRef(): string | null {
  const ref = params.get("ref");
  if (ref && !(GL_KINDS as readonly string[]).includes(ref)) throw new Error(`unknown GL kind: ${ref}`);
  return ref;
}

async function main() {
  const mode = params.get("mode") ?? "view";
  document.body.style.margin = "0";
  const sceneId = params.get("scene");
  if (sceneId) scene = await loadScene(sceneId, params.get("dark") === "1", pickTileMode(params.get("tile")));
  const result = await withSeededRandom(async () => {
    switch (mode) {
      case "hash":
        return runHash();
      case "port":
        setDpr(1);
        return runPort({
          kinds: pickPortKinds(),
          themes: pickThemes(),
          layouts: pickLayoutIds(params.get("layout"), HASH_LAYOUTS),
          cover: await coverPixels(),
        });
      case "examples":
        setDpr(1);
        return runExamples({
          example: params.get("example"),
          themes: pickThemes(),
          layouts: pickLayoutIds(params.get("layout"), HASH_LAYOUTS),
          cover: await coverPixels(),
        });
      case "port-nets":
        setDpr(1);
        return runPortNets({
          kinds: pickPortKinds(),
          themes: params.get("theme") === "light" ? ["light"] : ["dark"],
          layouts: pickLayoutIds(params.get("layout"), VIEW_LAYOUT),
          cover: await coverPixels(),
          reactivity: pickReactivity(params.get("react"), "lively"),
          ...(await readWindowOf()),
        });
      case "thumb":
        return runThumb(scene, pickThumbKinds(), pickThemes());
      case "still":
        return runStills(scene, pickKinds(GL_KINDS), pickThemes(), pickLayoutIds(params.get("layout"), STILL_LAYOUTS));
      case "bench":
        return runBench({
          scene,
          kinds: pickKinds(GL_KINDS),
          theme: params.get("theme") === "light" ? "light" : "dark",
          layouts: pickLayoutIds(params.get("layout"), MEASURE_LAYOUTS),
          ref: pickRef(),
          needsFine: needsFineOf,
        });
      case "flash":
        return runFlash();
      case "steps":
        return runSteps(await measureProbe());
      case "level":
        return runLevel(await measureProbe(), Number(params.get("level") ?? 0.4), params.get("holdBands") === "1");
      case "calm":
        return runCalm(await measureProbe());
      case "view":
        return runView();
      default:
        throw new Error(`unknown mode: ${mode}`);
    }
  });
  const out = document.createElement("pre");
  out.id = "out";
  out.hidden = mode === "view";
  out.textContent = JSON.stringify(result);
  document.body.appendChild(out);
}

main()
  .catch((e) => {
    const out = document.createElement("pre");
    out.id = "out";
    out.textContent = JSON.stringify({ error: String(e instanceof Error ? e.message : e) });
    document.body.appendChild(out);
  })
  .finally(() => {
    document.body.dataset.done = "1";
  });
