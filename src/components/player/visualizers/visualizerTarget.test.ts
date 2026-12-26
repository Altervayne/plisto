// -- Test Imports --
import { beforeEach, describe, expect, it } from "vitest";

// -- Unit Imports --
import { loadingKind, boundaryKey, composePixels, dipReason, dipTarget, fallbackOf, mountedKind, shouldRetryDefaults, type DipLatch } from "./visualizerTarget";
import type { CoverPixels, CoverPixelState } from "./useCoverPixels";
import type { VisualizerKind } from "../../../state/player/visualizerKind";
import { applyPluginRows, type PluginKindId } from "../../../state/player/pluginVisualizers";
import { visualizerDecl as decl, visualizerRow as visRow } from "../../../state/plugins/fixtures";

describe("dipTarget", () => {
  const cases: [string, VisualizerKind, boolean, CoverPixelState, VisualizerKind, boolean][] = [
    ["a cover kind with its pixels", "glass", false, "ready", "glass", true],
    ["a cover kind holds, not Ridge, while its pixels load", "glass", false, "pending", "glass", false],
    ["a cover kind falls back to Ridge without pixels", "glass", false, "absent", "ridge", true],
    ["a cover kind whose WebGL failed", "glass", true, "pending", "ridge", true],
    ["Liquid holds while its pixels load", "liquid", false, "pending", "liquid", false],
    ["a kind that draws no cover ignores the pixels", "warp", false, "pending", "warp", true],
    ["a WebGL kind that failed", "warp", true, "absent", "ridge", true],
    ["Ridge", "ridge", false, "absent", "ridge", true],
    ["Off", "off", false, "pending", "off", true],
  ];

  it.each(cases)("%s", (_, picked, glFailed, pixels, target, ready) => {
    expect(dipTarget(picked, glFailed, pixels)).toEqual({ target, ready });
  });
});

describe("dipTarget for a plugin kind", () => {
  const RINGS = "com.example.rings/aurora-rings" as PluginKindId;

  beforeEach(() => {
    const needs = { fine: false, cover: true, pointer: false, waveform: false, words: false };
    applyPluginRows([visRow("com.example.rings", "Rings", [decl({ needs })])]);
  });

  it("falls to Ridge with the gl line when its frame failed", () => {
    const { target } = dipTarget(RINGS, true, "ready");
    expect(target).toBe("ridge");
    expect(fallbackOf(RINGS, target, true)).toBe("gl");
  });

  it("falls to Ridge with the cover line when it draws the cover and there is none", () => {
    const { target } = dipTarget(RINGS, false, "absent");
    expect(target).toBe("ridge");
    expect(fallbackOf(RINGS, target, false)).toBe("cover");
  });

  it("aims at the kind while its cover is on hand", () => {
    expect(dipTarget(RINGS, false, "ready")).toEqual({ target: RINGS, ready: true });
  });
});

describe("dipTarget with programs", () => {
  const cold = () => false;
  const warm = () => true;

  it("holds a WebGL kind until its programs are cached", () => {
    expect(dipTarget("warp", false, "absent", cold)).toEqual({ target: "warp", ready: false });
    expect(dipTarget("warp", false, "absent", warm)).toEqual({ target: "warp", ready: true });
  });

  it("holds a cover kind for either its pixels or its programs", () => {
    expect(dipTarget("glass", false, "ready", cold).ready).toBe(false);
    expect(dipTarget("glass", false, "pending", warm).ready).toBe(false);
    expect(dipTarget("glass", false, "ready", warm).ready).toBe(true);
  });

  it("never holds a kind without WebGL, nor a failed one that fell to Ridge", () => {
    expect(dipTarget("ridge", false, "absent", cold).ready).toBe(true);
    expect(dipTarget("off", false, "absent", cold).ready).toBe(true);
    expect(dipTarget("warp", true, "absent", cold)).toEqual({ target: "ridge", ready: true });
  });

  it("starts a cold WebGL kind from Off on mount", () => {
    expect(mountedKind("warp", cold)).toBe("off");
    expect(mountedKind("warp", warm)).toBe("warp");
  });
});

describe("mountedKind", () => {
  it("starts a cover kind from Off while its pixels load", () => {
    expect(mountedKind("glass")).toBe("off");
  });

  it("starts a cover kind with no cover from Off too, for the seed to land", () => {
    expect(mountedKind("liquid")).toBe("off");
  });

  it("starts any other kind on itself", () => {
    expect(mountedKind("warp")).toBe("warp");
    expect(mountedKind("ridge")).toBe("ridge");
    expect(mountedKind("off")).toBe("off");
  });
});

describe("composePixels", () => {
  const bitmap = (name: string) => name as unknown as ImageBitmap;
  const cover = (state: CoverPixelState): CoverPixels => ({ pixels: state === "absent" ? null : bitmap("cover"), state });
  const seed = (state: CoverPixelState): CoverPixels => ({ pixels: state === "absent" ? null : bitmap("seed"), state });

  it("draws the seed for a coverless track, whatever the seed's state", () => {
    expect(composePixels(cover("absent"), seed("ready"), "coverless")).toEqual(seed("ready"));
    expect(composePixels(cover("absent"), seed("pending"), "coverless")).toEqual(seed("pending"));
    expect(composePixels(cover("absent"), seed("absent"), "coverless")).toEqual(seed("absent"));
  });

  it("keeps the cover while it loads or is ready", () => {
    expect(composePixels(cover("ready"), seed("ready"), "present")).toEqual(cover("ready"));
    expect(composePixels(cover("pending"), seed("ready"), "present")).toEqual(cover("pending"));
  });

  it("falls to the seed when a cover that exists fails to read", () => {
    expect(composePixels(cover("absent"), seed("ready"), "present")).toEqual(seed("ready"));
  });

  it("reads as pending, never absent, while the cover is unsettled with no src", () => {
    expect(composePixels(cover("absent"), seed("ready"), "pending")).toEqual({ pixels: bitmap("seed"), state: "pending" });
    expect(composePixels(cover("absent"), seed("absent"), "pending")).toEqual({ pixels: null, state: "pending" });
  });

  it("keeps a stale cover's pixels while the next track settles", () => {
    expect(composePixels(cover("ready"), seed("absent"), "pending")).toEqual(cover("ready"));
  });
});

describe("fallbackOf", () => {
  it("names no fallback while the stage draws the pick", () => {
    expect(fallbackOf("glass", "glass", false)).toBeNull();
  });

  it("names the missing cover, or the failed renderer", () => {
    expect(fallbackOf("glass", "ridge", false)).toBe("cover");
    expect(fallbackOf("glass", "ridge", true)).toBe("gl");
  });
});

describe("shouldRetryDefaults", () => {
  it("retries only a failed read on a track change", () => {
    expect(shouldRetryDefaults("failed", 1, 2)).toBe(true);
    expect(shouldRetryDefaults("failed", 2, 2)).toBe(false);
    expect(shouldRetryDefaults("ready", 1, 2)).toBe(false);
    expect(shouldRetryDefaults("loading", 1, 2)).toBe(false);
  });
});

describe("boundaryKey", () => {
  it("differs per track, between loading and ready defaults, and with the wind-down drift", () => {
    const keys = [-3, -1, 0, 1, 2].flatMap((id) =>
      [false, true].flatMap((drifts) => [boundaryKey(id, false, drifts), boundaryKey(id, true, drifts)]),
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("reads the drift to the calm scene and back as a boundary", () => {
    const playing: DipLatch = { trackId: boundaryKey(5, true), target: "ridge", reason: "manual" };
    expect(dipReason(playing, boundaryKey(5, true, true), "lake")).toBe("boundary");
    const drifting: DipLatch = { trackId: boundaryKey(5, true, true), target: "lake", reason: "boundary" };
    expect(dipReason(drifting, boundaryKey(5, true), "ridge")).toBe("boundary");
  });

  it("reads the defaults landing as a boundary and an album key flip as manual", () => {
    const loading: DipLatch = { trackId: boundaryKey(5, false), target: "ridge", reason: "manual" };
    expect(dipReason(loading, boundaryKey(5, true), "glass")).toBe("boundary");
    const ready: DipLatch = { trackId: boundaryKey(5, true), target: "ridge", reason: "manual" };
    expect(dipReason(ready, boundaryKey(5, true), "glass")).toBe("manual");
  });
});

describe("dipReason", () => {
  const latch: DipLatch = { trackId: 1, target: "ridge", reason: "manual" };

  it("reads a target that changes with the track as a boundary", () => {
    expect(dipReason(latch, 2, "glass")).toBe("boundary");
  });

  it("reads a target that changes on the same track as manual", () => {
    expect(dipReason(latch, 1, "glass")).toBe("manual");
    expect(dipReason({ ...latch, reason: "boundary" }, 1, "glass")).toBe("manual");
  });

  it("keeps the latched reason while the target holds", () => {
    expect(dipReason({ ...latch, reason: "boundary" }, 1, "ridge")).toBe("boundary");
    expect(dipReason(latch, 2, "ridge")).toBe("manual");
  });
});

describe("loadingKind", () => {
  const still = { ready: true, frameLoading: false, building: null, failed: false } as const;

  it("names the aimed kind for every kind of wait", () => {
    expect(loadingKind("train", { ...still, ready: false })).toBe("train");
    expect(loadingKind("train", { ...still, frameLoading: true })).toBe("train");
    expect(loadingKind("squeegee", { ...still, building: "squeegee" })).toBe("squeegee");
  });

  it("names nothing for a drawn, failed or off kind, or while another kind builds", () => {
    expect(loadingKind("train", still)).toBeNull();
    expect(loadingKind("train", { ...still, ready: false, failed: true })).toBeNull();
    expect(loadingKind("off", { ...still, ready: false })).toBeNull();
    expect(loadingKind("train", { ...still, building: "squeegee" })).toBeNull();
  });
});
