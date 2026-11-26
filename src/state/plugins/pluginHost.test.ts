// -- Test Imports --
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import {
  attachFrame,
  detachFrame,
  frameLoaded,
  isFrameLoaded,
  onPong,
  sendInit,
  hasLiveFrame,
  sendPing,
  sendPlaybackStreamEvent,
  sendPluginEvent,
  sendRoute,
  sendSidebar,
  sendSocket,
  sendStream,
  sendTopicEvent,
  sendVisibility,
  startPluginHost,
} from "./pluginHost";

// -- Type Imports --
import type { FrameTheme, FrameWindow, HostMessage } from "./pluginHost";
import type { PluginCallReply } from "../../types";

class FakeWindow implements FrameWindow {
  posted: { msg: Record<string, unknown>; origin: string; transfer?: Transferable[] }[] = [];
  postMessage(message: unknown, targetOrigin: string, transfer?: Transferable[]): void {
    this.posted.push({
      msg: message as Record<string, unknown>,
      origin: targetOrigin,
      ...(transfer ? { transfer } : {}),
    });
  }
  types(): unknown[] {
    return this.posted.map((p) => p.msg.type);
  }
}

interface Pending {
  id: string;
  method: string;
  args: string;
  frame?: string;
  seq?: number;
  resolve: (reply: PluginCallReply) => void;
  reject: (err: unknown) => void;
}

interface PendingFetch {
  payload: Uint8Array;
  resolve: (raw: ArrayBuffer) => void;
  reject: (err: unknown) => void;
}

const INFO = {
  api_version: 1,
  plisto_version: "2.7.0",
  plugin_id: "plug-a",
  plugin_version: "1.0.0",
  locale: "en",
  theme: "light",
  app_mode: "both",
  tier: "ui",
  granted: ["storage"],
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

let stop: (() => void) | null = null;

afterEach(() => {
  stop?.();
  stop = null;
});

function setup(
  sleep?: (ms: number) => Promise<void>,
  frameGone?: (pluginId: string) => void,
  now?: () => number,
  frameClosed?: (pluginId: string, frame: string) => void,
) {
  let listener: ((event: HostMessage) => void) | null = null;
  let themeListener: (() => void) | null = null;
  let theme: FrameTheme = "light";
  const calls: Pending[] = [];
  const invoke = vi.fn(
    (id: string, method: string, args: string, frame?: string, seq?: number) =>
      new Promise<PluginCallReply>((resolve, reject) =>
        calls.push({ id, method, args, frame, seq, resolve, reject }),
      ),
  );
  const fetches: PendingFetch[] = [];
  const fetch = vi.fn(
    (payload: Uint8Array) =>
      new Promise<ArrayBuffer>((resolve, reject) => fetches.push({ payload, resolve, reject })),
  );
  stop = startPluginHost({
    addListener: (fn) => {
      listener = fn;
      return () => {
        listener = null;
      };
    },
    invoke,
    fetch,
    sleep,
    frameGone,
    frameClosed,
    now,
    theme: () => theme,
    subscribeTheme: (fn) => {
      themeListener = fn;
      return () => {
        themeListener = null;
      };
    },
  });
  const emit = (source: unknown, data: unknown, origin = "null") => listener?.({ origin, source, data });
  const call = (source: unknown, id: number, extra: Record<string, unknown> = {}) =>
    emit(source, { plisto: 1, type: "plisto:call", id, method: "storage.get", args: "{}", ...extra });
  const frame = (name: string) => {
    const win = new FakeWindow();
    attachFrame(`k-${name}`, `plug-${name}`, win);
    return win;
  };
  const setTheme = (next: FrameTheme) => {
    theme = next;
    themeListener?.();
  };
  return { calls, invoke, fetches, fetch, emit, call, frame, setTheme, hasListener: () => listener !== null };
}

/** Answers the host's init calls in order. */
function answerInit(calls: Pending[], from = 0) {
  calls[from].resolve({ ok: true, result: INFO });
  calls[from + 1].resolve({ ok: true, result: { api_version: 1, methods: ["app.info", "app.methods"] } });
}

describe("calls", () => {
  it("posts a result only to the calling record, with target origin *", async () => {
    const { calls, invoke, call, frame } = setup();
    const a = frame("a");
    const b = frame("b");
    call(a, 1);
    expect(invoke).toHaveBeenCalledWith("plug-a", "storage.get", "{}");
    calls[0].resolve({ ok: true, result: { found: false, value: null } });
    await flush();
    expect(a.posted).toEqual([
      { msg: { plisto: 1, type: "plisto:result", id: 1, ok: true, result: { found: false, value: null } }, origin: "*" },
    ]);
    expect(b.posted).toEqual([]);
  });

  it("invokes with the record's plugin id whatever the message carries", () => {
    const { invoke, call, frame } = setup();
    const a = frame("a");
    call(a, 1, { pluginId: "plug-b", plugin_id: "plug-b", plugin: "plug-b" });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke.mock.calls[0][0]).toBe("plug-a");
  });

  it("ignores a source that is not mapped: no invoke, no post", async () => {
    const { invoke, call, frame } = setup();
    const a = frame("a");
    const forger = new FakeWindow();
    call(forger, 1);
    call(forger, 2, { pluginId: "plug-a" });
    await flush();
    expect(invoke).not.toHaveBeenCalled();
    expect(forger.posted).toEqual([]);
    expect(a.posted).toEqual([]);
  });

  it("answers a duplicate pending id invalid_args without a second invoke", async () => {
    const { calls, invoke, call, frame } = setup();
    const a = frame("a");
    call(a, 7);
    call(a, 7);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(a.posted[0].msg).toMatchObject({ id: 7, ok: false, error: { code: "invalid_args" } });
    calls[0].resolve({ ok: true, result: 1 });
    await flush();
    expect(a.posted[1].msg).toMatchObject({ id: 7, ok: true, result: 1 });
    // Once answered, the id may be used again.
    call(a, 7);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("answers an invoke rejection unavailable", async () => {
    const { calls, call, frame } = setup();
    const a = frame("a");
    call(a, 1);
    calls[0].reject(new Error("ipc down"));
    await flush();
    expect(a.posted[0].msg).toEqual({
      plisto: 1,
      type: "plisto:result",
      id: 1,
      ok: false,
      error: { code: "unavailable", message: "The call could not reach Plisto." },
    });
  });

  it("returns pending to 0 after answers and rejections", async () => {
    const { calls, call, frame, emit } = setup();
    const a = frame("a");
    for (let id = 1; id <= 32; id += 1) call(a, id);
    // The 33rd waiting call is refused busy, which proves 32 are pending.
    call(a, 33);
    expect(a.posted[a.posted.length - 1].msg).toMatchObject({ id: 33, error: { code: "busy" } });
    calls.forEach((c, i) => (i % 2 ? c.reject(new Error("x")) : c.resolve({ ok: true, result: null })));
    await flush();
    // With pending back to 0, 32 fresh calls are all forwarded.
    for (let id = 100; id < 132; id += 1) call(a, id);
    expect(calls.length).toBe(64);
    emit(a, { plisto: 1, type: "plisto:call", id: 200, method: "storage.get", args: "{}" });
    expect(a.posted[a.posted.length - 1].msg).toMatchObject({ id: 200, error: { code: "busy" } });
  });

  it("posts nothing after detach and still settles the pending count", async () => {
    const { calls, call, frame } = setup();
    const a = frame("a");
    call(a, 1);
    detachFrame("k-a");
    calls[0].resolve({ ok: true, result: 1 });
    await flush();
    expect(a.posted).toEqual([]);
    // Reattached under a new key, the same window starts clean.
    attachFrame("k-a2", "plug-a", a);
    call(a, 1);
    expect(calls.length).toBe(2);
  });
});

describe("loads", () => {
  it("returns first, then again, and a second load kills the record", async () => {
    const { calls, invoke, call, frame } = setup();
    const a = frame("a");
    expect(frameLoaded("k-a")).toBe("first");
    call(a, 1);
    expect(frameLoaded("k-a")).toBe("again");
    expect(isFrameLoaded("k-a")).toBe(false);
    call(a, 2);
    expect(invoke).toHaveBeenCalledTimes(1);
    calls[0].resolve({ ok: true, result: 1 });
    await flush();
    expect(a.posted).toEqual([]);
    expect(sendPing("k-a", 1)).toBe(false);
  });

  it("reads again for an unknown key", () => {
    setup();
    expect(frameLoaded("missing")).toBe("again");
  });
});

describe("init", () => {
  it("posts init after the first load with app.info and app.methods", async () => {
    const { calls, frame } = setup();
    const a = frame("a");
    expect(await sendInit("k-a")).toBe(false);
    frameLoaded("k-a");
    sendVisibility("k-a", true);
    const done = sendInit("k-a", "/x");
    expect(calls.map((c) => [c.id, c.method, c.args])).toEqual([
      ["plug-a", "app.info", "{}"],
      ["plug-a", "app.methods", "{}"],
    ]);
    answerInit(calls);
    expect(await done).toBe(true);
    expect(a.posted).toEqual([
      {
        msg: {
          plisto: 1,
          type: "plisto:init",
          info: INFO,
          methods: ["app.info", "app.methods", "channel.send"],
          page_open: true,
          route: "/x",
        },
        origin: "*",
      },
    ]);
    expect(await sendInit("k-a")).toBe(false);
  });

  it("posts no init when a host call fails", async () => {
    const { calls, frame } = setup();
    const a = frame("a");
    frameLoaded("k-a");
    const done = sendInit("k-a");
    calls[0].resolve({ ok: true, result: INFO });
    calls[1].resolve({ ok: false, error: { code: "unavailable", message: "x" } });
    expect(await done).toBe(false);
    expect(a.posted).toEqual([]);
  });

  it("posts no init to a frame detached while it waited", async () => {
    const { calls, frame } = setup();
    const a = frame("a");
    frameLoaded("k-a");
    const done = sendInit("k-a");
    detachFrame("k-a");
    answerInit(calls);
    expect(await done).toBe(false);
    expect(a.posted).toEqual([]);
  });

  describe("rate limit", () => {
    const limited = (retry?: number): PluginCallReply => ({
      ok: false,
      error: { code: "rate_limited", message: "slow", ...(retry === undefined ? {} : { retry_after_ms: retry }) },
    });
    const sleeps = () => {
      const sleep = vi.fn((_ms: number) => Promise.resolve());
      return sleep;
    };

    it("retries a rate-limited app.info after the clamped hint, then posts init", async () => {
      const sleep = sleeps();
      const { calls, frame } = setup(sleep);
      const a = frame("a");
      frameLoaded("k-a");
      const done = sendInit("k-a");
      calls[0].resolve(limited(10));
      calls[1].resolve({ ok: true, result: { api_version: 1, methods: ["app.info"] } });
      await flush();
      expect(sleep).toHaveBeenCalledWith(50);
      expect(calls[2].method).toBe("app.info");
      calls[2].resolve({ ok: true, result: INFO });
      expect(await done).toBe(true);
      expect(a.types()).toEqual(["plisto:init"]);
    });

    it("clamps a long hint and defaults an absent one", async () => {
      const sleep = sleeps();
      const { calls, frame } = setup(sleep);
      frame("a");
      frameLoaded("k-a");
      void sendInit("k-a");
      calls[0].resolve(limited(9000));
      calls[1].resolve(limited());
      await flush();
      expect(sleep.mock.calls.map((c) => c[0]).sort((x, y) => x - y)).toEqual([500, 2000]);
    });

    it("gives up after five rate-limited answers and posts nothing", async () => {
      const sleep = sleeps();
      const { calls, frame } = setup(sleep);
      const a = frame("a");
      frameLoaded("k-a");
      const done = sendInit("k-a");
      calls[1].resolve({ ok: true, result: { api_version: 1, methods: [] } });
      for (let i = 0; i < 5; i += 1) {
        await flush();
        const info = calls.filter((c) => c.method === "app.info")[i];
        info.resolve(limited(100));
      }
      expect(await done).toBe(false);
      expect(calls.filter((c) => c.method === "app.info")).toHaveLength(5);
      expect(sleep).toHaveBeenCalledTimes(4);
      expect(a.posted).toEqual([]);
    });

    it("does not retry any other refusal", async () => {
      const sleep = sleeps();
      const { calls, frame } = setup(sleep);
      frame("a");
      frameLoaded("k-a");
      const done = sendInit("k-a");
      calls[0].resolve({ ok: false, error: { code: "unavailable", message: "x" } });
      calls[1].resolve({ ok: true, result: { api_version: 1, methods: [] } });
      expect(await done).toBe(false);
      expect(sleep).not.toHaveBeenCalled();
      expect(calls).toHaveLength(2);
    });

    it("sends nothing to a record detached during the wait", async () => {
      let wake: () => void = () => {};
      const sleep = vi.fn(() => new Promise<void>((resolve) => (wake = resolve)));
      const { calls, frame } = setup(sleep);
      const a = frame("a");
      frameLoaded("k-a");
      const done = sendInit("k-a");
      calls[0].resolve(limited(100));
      calls[1].resolve({ ok: true, result: { api_version: 1, methods: [] } });
      await flush();
      detachFrame("k-a");
      wake();
      expect(await done).toBe(false);
      expect(calls).toHaveLength(2);
      expect(a.posted).toEqual([]);
    });
  });

  it("holds visibility until init, then posts only changes", async () => {
    const { calls, frame } = setup();
    const a = frame("a");
    frameLoaded("k-a");
    sendVisibility("k-a", true);
    const done = sendInit("k-a");
    sendVisibility("k-a", false);
    answerInit(calls);
    await done;
    expect(a.posted[0].msg).toMatchObject({ type: "plisto:init", page_open: false });
    sendVisibility("k-a", false);
    sendVisibility("k-a", true);
    expect(a.types()).toEqual(["plisto:init", "plisto:visibility"]);
    expect(a.posted[1].msg).toEqual({ plisto: 1, type: "plisto:visibility", page_open: true });
  });
});

describe("theme", () => {
  it("pushes only to live, initialized records, once per value", async () => {
    const { calls, frame, setTheme } = setup();
    const a = frame("a");
    const b = frame("b");
    const c = frame("c");
    frameLoaded("k-a");
    const done = sendInit("k-a");
    answerInit(calls);
    await done;
    frameLoaded("k-c");
    detachFrame("k-c");

    setTheme("light");
    expect(a.types()).toEqual(["plisto:init"]);
    setTheme("dark");
    setTheme("dark");
    expect(a.types()).toEqual(["plisto:init", "plisto:theme"]);
    expect(a.posted[1].msg).toEqual({ plisto: 1, type: "plisto:theme", theme: "dark" });
    expect(b.posted).toEqual([]);
    expect(c.posted).toEqual([]);
  });

  it("follows up an init whose theme is already stale", async () => {
    const { calls, frame, setTheme } = setup();
    const a = frame("a");
    frameLoaded("k-a");
    const done = sendInit("k-a");
    setTheme("dark");
    answerInit(calls);
    await done;
    expect(a.types()).toEqual(["plisto:init", "plisto:theme"]);
  });
});

describe("heartbeat traffic", () => {
  it("pings only a loaded, live frame", () => {
    const { frame } = setup();
    const a = frame("a");
    expect(sendPing("k-a", 1)).toBe(false);
    frameLoaded("k-a");
    expect(isFrameLoaded("k-a")).toBe(true);
    expect(sendPing("k-a", 1)).toBe(true);
    expect(a.posted).toEqual([{ msg: { plisto: 1, type: "plisto:ping", seq: 1 }, origin: "*" }]);
  });

  it("routes a pong to listeners with the record's mount key", () => {
    const { emit, frame } = setup();
    const a = frame("a");
    const seen: [string, number][] = [];
    const off = onPong((key, seq) => seen.push([key, seq]));
    emit(a, { plisto: 1, type: "plisto:pong", seq: 3 });
    emit(new FakeWindow(), { plisto: 1, type: "plisto:pong", seq: 4 });
    off();
    emit(a, { plisto: 1, type: "plisto:pong", seq: 5 });
    expect(seen).toEqual([["k-a", 3]]);
  });
});

/** Attaches, loads and initialises one frame; resolves once its init is posted. */
async function liveFrame(calls: Pending[], mountKey: string, pluginId: string, routePath: string | null = null) {
  const win = new FakeWindow();
  attachFrame(mountKey, pluginId, win);
  frameLoaded(mountKey);
  const from = calls.length;
  const done = sendInit(mountKey, routePath);
  answerInit(calls, from);
  expect(await done).toBe(true);
  return win;
}

const DELIVERY = { item_id: "auto", value: true, gesture: "g1.00000000000000000000000000000000" };

describe("sidebar delivery", () => {
  it("reaches only the newest live, initialised record of the plugin", async () => {
    const { calls } = setup();
    const older = await liveFrame(calls, "k-a1", "plug-a");
    const newer = await liveFrame(calls, "k-a2", "plug-a");
    const other = await liveFrame(calls, "k-b", "plug-b");
    // A newer frame of the plugin that has not finished init is skipped.
    const loading = new FakeWindow();
    attachFrame("k-a3", "plug-a", loading);
    frameLoaded("k-a3");

    expect(sendSidebar("plug-a", DELIVERY)).toBe(true);
    expect(newer.posted[newer.posted.length - 1]).toEqual({
      msg: { plisto: 1, type: "plisto:sidebar", item_id: "auto", value: true, gesture: DELIVERY.gesture },
      origin: "*",
    });
    expect(older.types()).toEqual(["plisto:init"]);
    expect(other.types()).toEqual(["plisto:init"]);
    expect(loading.posted).toEqual([]);
  });

  it("never falls back to another plugin's frame", async () => {
    const { calls } = setup();
    const other = await liveFrame(calls, "k-b", "plug-b");
    const own = new FakeWindow();
    attachFrame("k-a", "plug-a", own);
    frameLoaded("k-a");
    expect(sendSidebar("plug-a", DELIVERY)).toBe(false);
    expect(hasLiveFrame("plug-a")).toBe(false);
    expect(other.types()).toEqual(["plisto:init"]);
    expect(own.posted).toEqual([]);
  });

  it("returns false with no frame, after detach and for a navigated frame", async () => {
    const { calls } = setup();
    expect(sendSidebar("plug-a", DELIVERY)).toBe(false);
    const a = await liveFrame(calls, "k-a", "plug-a");
    expect(hasLiveFrame("plug-a")).toBe(true);
    frameLoaded("k-a");
    expect(sendSidebar("plug-a", DELIVERY)).toBe(false);
    detachFrame("k-a");
    expect(sendSidebar("plug-a", DELIVERY)).toBe(false);
    expect(hasLiveFrame("plug-a")).toBe(false);
    expect(a.types()).toEqual(["plisto:init"]);
  });

  it("falls back to the older record once the newer one is gone", async () => {
    const { calls } = setup();
    const older = await liveFrame(calls, "k-a1", "plug-a");
    await liveFrame(calls, "k-a2", "plug-a");
    detachFrame("k-a2");
    expect(sendSidebar("plug-a", DELIVERY)).toBe(true);
    expect(older.types()).toEqual(["plisto:init", "plisto:sidebar"]);
  });
});

describe("plugin events", () => {
  it("reach only the newest live, initialised record of the plugin", async () => {
    const { calls } = setup();
    const older = await liveFrame(calls, "k-a1", "plug-a");
    const newer = await liveFrame(calls, "k-a2", "plug-a");
    const other = await liveFrame(calls, "k-b", "plug-b");
    const loading = new FakeWindow();
    attachFrame("k-a3", "plug-a", loading);
    frameLoaded("k-a3");

    expect(sendPluginEvent("plug-a", "level", { db: -3 })).toBe(true);
    expect(newer.posted[newer.posted.length - 1]).toEqual({
      msg: { plisto: 1, type: "plisto:plugin-event", topic: "level", data: { db: -3 } },
      origin: "*",
    });
    expect(older.types()).toEqual(["plisto:init"]);
    expect(other.types()).toEqual(["plisto:init"]);
    expect(loading.posted).toEqual([]);
  });

  it("are dropped with no live frame, after detach and for a navigated frame", async () => {
    const { calls } = setup();
    expect(sendPluginEvent("plug-a", "level", 1)).toBe(false);
    const a = await liveFrame(calls, "k-a", "plug-a");
    frameLoaded("k-a");
    expect(sendPluginEvent("plug-a", "level", 1)).toBe(false);
    detachFrame("k-a");
    expect(sendPluginEvent("plug-a", "level", 1)).toBe(false);
    expect(a.types()).toEqual(["plisto:init"]);
  });

  it("never fall back to another plugin's frame", async () => {
    const { calls } = setup();
    const other = await liveFrame(calls, "k-b", "plug-b");
    expect(sendPluginEvent("plug-a", "level", 1)).toBe(false);
    expect(other.types()).toEqual(["plisto:init"]);
  });
});

describe("playback stream events", () => {
  const ENDED = { item: -41, kind: "ended", reason: "network", detail: "closed" } as const;

  it("reach only the owner's newest live, initialised frame", async () => {
    const { calls } = setup();
    const older = await liveFrame(calls, "k-a1", "plug-a");
    const newer = await liveFrame(calls, "k-a2", "plug-a");
    const other = await liveFrame(calls, "k-b", "plug-b");
    const loading = new FakeWindow();
    attachFrame("k-a3", "plug-a", loading);
    frameLoaded("k-a3");

    expect(sendPlaybackStreamEvent("plug-a", ENDED)).toBe(true);
    expect(newer.posted[newer.posted.length - 1]).toEqual({
      msg: { plisto: 1, type: "plisto:plugin-event", topic: "stream", data: ENDED },
      origin: "*",
    });
    expect(older.types()).toEqual(["plisto:init"]);
    expect(other.types()).toEqual(["plisto:init"]);
    expect(loading.posted).toEqual([]);
  });

  it("post nothing to the frame of a plugin that was disabled and detached", async () => {
    const { calls } = setup();
    const a = await liveFrame(calls, "k-a", "plug-a");
    detachFrame("k-a");
    expect(sendPlaybackStreamEvent("plug-a", ENDED)).toBe(false);
    expect(a.types()).toEqual(["plisto:init"]);
  });

  it("post nothing to a frame that never finished init, as after a crash", () => {
    setup();
    const crashed = new FakeWindow();
    attachFrame("k-a", "plug-a", crashed);
    frameLoaded("k-a");
    expect(sendPlaybackStreamEvent("plug-a", ENDED)).toBe(false);
    expect(crashed.posted).toEqual([]);
  });

  it("are dropped when the owner has no live frame, never falling back to another plugin", async () => {
    const { calls } = setup();
    const other = await liveFrame(calls, "k-b", "plug-b");
    expect(sendPlaybackStreamEvent("plug-a", ENDED)).toBe(false);
    expect(other.types()).toEqual(["plisto:init"]);
  });
});

describe("route", () => {
  it("holds a route until init, which carries the latest one", async () => {
    const { calls, frame } = setup();
    const a = frame("a");
    frameLoaded("k-a");
    sendVisibility("k-a", true);
    sendRoute("k-a", "one");
    const done = sendInit("k-a", "one");
    sendRoute("k-a", "two");
    answerInit(calls);
    await done;
    expect(a.types()).toEqual(["plisto:init"]);
    expect(a.posted[0].msg).toMatchObject({ route: "two" });
  });

  it("posts only a changed route, only while the page is open", async () => {
    const { calls } = setup();
    const a = new FakeWindow();
    attachFrame("k-a", "plug-a", a);
    sendVisibility("k-a", true);
    frameLoaded("k-a");
    const done = sendInit("k-a", "x");
    answerInit(calls);
    await done;

    sendRoute("k-a", "x");
    expect(a.types()).toEqual(["plisto:init"]);
    sendRoute("k-a", "y");
    sendRoute("k-a", "y");
    expect(a.types()).toEqual(["plisto:init", "plisto:route"]);
    expect(a.posted[1].msg).toEqual({ plisto: 1, type: "plisto:route", route: "y" });

    sendVisibility("k-a", false);
    sendRoute("k-a", null);
    expect(a.types()).toEqual(["plisto:init", "plisto:route", "plisto:visibility"]);
    sendVisibility("k-a", true);
    sendRoute("k-a", null);
    expect(a.posted[a.posted.length - 1].msg).toEqual({ plisto: 1, type: "plisto:route", route: null });
  });
});

describe("frame gone", () => {
  it("reports a plugin once its last frame detaches", async () => {
    const gone = vi.fn();
    const { calls } = setup(undefined, gone);
    await liveFrame(calls, "k-a1", "plug-a");
    await liveFrame(calls, "k-a2", "plug-a");
    detachFrame("k-a1");
    expect(gone).not.toHaveBeenCalled();
    detachFrame("k-a2");
    detachFrame("k-a2");
    expect(gone.mock.calls).toEqual([["plug-a"]]);
  });

  it("does not report a frame replaced by a new attach, and reports every plugin on stop", () => {
    const gone = vi.fn();
    const { frame } = setup(undefined, gone);
    const a = frame("a");
    attachFrame("k-a", "plug-a", a);
    frame("b");
    expect(gone).not.toHaveBeenCalled();
    stop?.();
    stop = null;
    expect(gone.mock.calls.map((c) => c[0]).sort()).toEqual(["plug-a", "plug-b"]);
  });
});

/** A framed `plugin_fetch` reply: length prefix, meta JSON, then raw bytes. */
function framedReply(meta: unknown, body: number[] = []): ArrayBuffer {
  const json = new TextEncoder().encode(JSON.stringify(meta));
  const out = new Uint8Array(4 + json.length + body.length);
  new DataView(out.buffer).setUint32(0, json.length, true);
  out.set(json, 4);
  out.set(body, 4 + json.length);
  return out.buffer;
}

const HEAD = { status: 200, url: "https://api.example.com/x", redirected: false, headers: [], set_cookies: [] };

describe("net.fetch", () => {
  const fetchCall = (id: number, body?: ArrayBuffer) => ({
    plisto: 1,
    type: "plisto:call",
    id,
    method: "net.fetch",
    args: '{"url":"https://api.example.com/x"}',
    ...(body ? { body } : {}),
  });

  it("frames the request with the record's plugin id and the body, never through plugin_call", () => {
    const { invoke, fetches, emit, frame } = setup();
    const a = frame("a");
    emit(a, { ...fetchCall(1, new Uint8Array([7, 8, 9]).buffer), pluginId: "plug-b" });
    expect(invoke).not.toHaveBeenCalled();
    expect(fetches).toHaveLength(1);
    const bytes = fetches[0].payload;
    const n = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
    const meta = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + n)));
    expect(meta).toEqual({ id: "plug-a", args: '{"url":"https://api.example.com/x"}' });
    expect([...bytes.subarray(4 + n)]).toEqual([7, 8, 9]);
  });

  it("posts a buffered result with its body in the transfer list", async () => {
    const { fetches, emit, frame } = setup();
    const a = frame("a");
    emit(a, fetchCall(4));
    fetches[0].resolve(framedReply({ ok: true, result: HEAD }, [104, 105]));
    await flush();
    const { msg, transfer } = a.posted[0];
    expect(msg).toMatchObject({ type: "plisto:result", id: 4, ok: true, result: { ...HEAD } });
    const body = (msg.result as { body: ArrayBuffer }).body;
    expect(new TextDecoder().decode(body)).toBe("hi");
    expect(transfer).toEqual([body]);
    expect(transfer?.[0]).toBe(body);
  });

  it("posts a streamed head and a refusal with nothing to transfer", async () => {
    const { fetches, emit, frame } = setup();
    const a = frame("a");
    emit(a, fetchCall(1));
    emit(a, fetchCall(2));
    fetches[0].resolve(framedReply({ ok: true, result: { ...HEAD, stream: "t1" } }));
    fetches[1].resolve(framedReply({ ok: false, error: { code: "denied", message: "no", reason: "origin_not_listed" } }));
    await flush();
    expect(a.posted[0].transfer).toBeUndefined();
    expect(a.posted[0].msg).toMatchObject({ id: 1, ok: true, result: { stream: "t1" } });
    expect(a.posted[0].msg.result).not.toHaveProperty("body");
    expect(a.posted[1].transfer).toBeUndefined();
    expect(a.posted[1].msg).toMatchObject({ id: 2, ok: false, error: { code: "denied", reason: "origin_not_listed" } });
  });

  it("answers a rejected or malformed plugin_fetch unavailable and frees the call", async () => {
    const { fetches, emit, frame } = setup();
    const a = frame("a");
    emit(a, fetchCall(1));
    emit(a, fetchCall(2));
    fetches[0].reject(new Error("command plugin_fetch not found"));
    fetches[1].resolve(new Uint8Array([200, 0, 0, 0, 1]).buffer);
    await flush();
    expect(a.posted.map((p) => p.msg)).toEqual([
      { plisto: 1, type: "plisto:result", id: 1, ok: false, error: { code: "unavailable", message: expect.any(String) } },
      { plisto: 1, type: "plisto:result", id: 2, ok: false, error: { code: "unavailable", message: expect.any(String) } },
    ]);
    emit(a, fetchCall(1));
    expect(fetches).toHaveLength(3);
  });

  it("drops a reply for a dead record, even with a newer frame of the plugin and another plugin live", async () => {
    const { calls, fetches, emit } = setup();
    const old = await liveFrame(calls, "k-a1", "plug-a");
    emit(old, fetchCall(1));
    detachFrame("k-a1");
    const newer = await liveFrame(calls, "k-a2", "plug-a");
    const other = await liveFrame(calls, "k-b", "plug-b");
    fetches[0].resolve(framedReply({ ok: true, result: HEAD }, [1]));
    await flush();
    expect(old.types()).toEqual(["plisto:init"]);
    expect(newer.types()).toEqual(["plisto:init"]);
    expect(other.types()).toEqual(["plisto:init"]);
  });
});

describe("stream and socket delivery", () => {
  it("reaches only the newest live, initialised record of the plugin, with the buffer transferred", async () => {
    const { calls } = setup();
    const older = await liveFrame(calls, "k-a1", "plug-a");
    const newer = await liveFrame(calls, "k-a2", "plug-a");
    const other = await liveFrame(calls, "k-b", "plug-b");
    const loading = new FakeWindow();
    attachFrame("k-a3", "plug-a", loading);
    frameLoaded("k-a3");

    const chunk = new Uint8Array([1, 2]).buffer;
    expect(sendStream("plug-a", { stream: "t1", kind: "chunk", seq: 1, data: chunk })).toBe(true);
    expect(sendStream("plug-a", { stream: "t1", kind: "end" })).toBe(true);
    const binary = new Uint8Array([3]).buffer;
    expect(sendSocket("plug-a", { socket: "s1", kind: "binary", data: binary })).toBe(true);
    expect(sendSocket("plug-a", { socket: "s1", kind: "close", code: 1000, reason: "", clean: true })).toBe(true);

    expect(newer.posted.slice(1)).toEqual([
      { msg: { plisto: 1, type: "plisto:stream", stream: "t1", kind: "chunk", seq: 1, data: chunk }, origin: "*", transfer: [chunk] },
      { msg: { plisto: 1, type: "plisto:stream", stream: "t1", kind: "end" }, origin: "*" },
      { msg: { plisto: 1, type: "plisto:socket", socket: "s1", kind: "binary", data: binary }, origin: "*", transfer: [binary] },
      {
        msg: { plisto: 1, type: "plisto:socket", socket: "s1", kind: "close", code: 1000, reason: "", clean: true },
        origin: "*",
      },
    ]);
    expect(older.types()).toEqual(["plisto:init"]);
    expect(other.types()).toEqual(["plisto:init"]);
    expect(loading.posted).toEqual([]);
  });

  it("is dropped with no live frame and never falls back to another plugin", async () => {
    const { calls } = setup();
    expect(sendStream("plug-a", { stream: "t1", kind: "end" })).toBe(false);
    const other = await liveFrame(calls, "k-b", "plug-b");
    expect(sendSocket("plug-a", { socket: "s1", kind: "text", data: "x" })).toBe(false);
    const a = await liveFrame(calls, "k-a", "plug-a");
    detachFrame("k-a");
    expect(sendStream("plug-a", { stream: "t1", kind: "error", code: "network", reason: "closed" })).toBe(false);
    expect(other.types()).toEqual(["plisto:init"]);
    expect(a.types()).toEqual(["plisto:init"]);
  });
});

describe("teardown", () => {
  it("removes the listener and drops answers in flight", async () => {
    const { calls, call, frame, hasListener } = setup();
    const a = frame("a");
    call(a, 1);
    stop?.();
    stop = null;
    expect(hasListener()).toBe(false);
    calls[0].resolve({ ok: true, result: 1 });
    await flush();
    expect(a.posted).toEqual([]);
  });
});

describe("topic events", () => {
  const SUBSCRIBE = { method: "events.subscribe", args: '{"topics":["theme"]}' };
  const LOCALE = { method: "events.subscribe", args: '{"topics":["locale"]}' };
  const denied: PluginCallReply = { ok: false, error: { code: "denied", message: "no" } };

  /** Has the frame call events.subscribe and answers it. */
  async function subscribe(h: ReturnType<typeof setup>, win: FakeWindow, id: number, reply: PluginCallReply) {
    const at = h.calls.length;
    h.call(win, id, SUBSCRIBE);
    h.calls[at].resolve(reply);
    await flush();
  }
  const ok = (topics: string[], mark = 0): PluginCallReply => ({ ok: true, result: { topics, current: {}, mark } });

  // Events carry a rising seq with gaps, as Rust produces them.
  let seq = 0;
  beforeEach(() => {
    seq = 0;
  });
  const emit = (id: string, topic: string, data: unknown) => sendTopicEvent(id, topic, data, (seq += 2));

  it("reach only the newest initialised frame that accepted the topic", async () => {
    const h = setup();
    const older = await liveFrame(h.calls, "k-a1", "plug-a");
    const newer = await liveFrame(h.calls, "k-a2", "plug-a");
    await subscribe(h, older, 1, ok(["theme"]));
    expect(emit("plug-a", "theme", { theme: "dark" })).toBe(false);
    await subscribe(h, newer, 1, ok(["theme"]));
    expect(emit("plug-a", "theme", { theme: "dark" })).toBe(true);
    expect(newer.posted[newer.posted.length - 1]).toEqual({
      msg: { plisto: 1, type: "plisto:event", topic: "theme", data: { theme: "dark" } },
      origin: "*",
    });
    expect(older.types()).toEqual(["plisto:init", "plisto:result"]);
  });

  it("send nothing for a topic the frame did not accept", async () => {
    const h = setup();
    const win = await liveFrame(h.calls, "k-a", "plug-a");
    await subscribe(h, win, 1, ok(["theme"]));
    expect(emit("plug-a", "locale", { locale: "fr" })).toBe(false);
    expect(win.types()).toEqual(["plisto:init", "plisto:result"]);
  });

  it("keep the previous set when a subscribe is refused", async () => {
    const h = setup();
    const win = await liveFrame(h.calls, "k-a", "plug-a");
    await subscribe(h, win, 1, ok(["theme"]));
    await subscribe(h, win, 2, denied);
    expect(emit("plug-a", "theme", 1)).toBe(true);
  });

  it("give a remounted frame nothing before its own subscribe", async () => {
    const h = setup();
    const first = await liveFrame(h.calls, "k-a1", "plug-a");
    await subscribe(h, first, 1, ok(["theme"]));
    detachFrame("k-a1");
    const second = await liveFrame(h.calls, "k-a2", "plug-a");
    expect(emit("plug-a", "theme", 1)).toBe(false);
    expect(second.types()).toEqual(["plisto:init"]);
  });

  it("leave the stream topic unfiltered on its own path", async () => {
    const h = setup();
    const win = await liveFrame(h.calls, "k-a", "plug-a");
    const ended = { item: -41, kind: "ended", reason: "network", detail: null } as const;
    expect(sendPlaybackStreamEvent("plug-a", ended)).toBe(true);
    expect(emit("plug-a", "stream", ended)).toBe(false);
    expect(win.types()).toEqual(["plisto:init", "plisto:plugin-event"]);
  });

  it("drop an event without a numeric seq", async () => {
    const h = setup();
    const win = await liveFrame(h.calls, "k-a", "plug-a");
    await subscribe(h, win, 1, ok(["theme"]));
    expect(sendTopicEvent("plug-a", "theme", 1, undefined)).toBe(false);
    expect(sendTopicEvent("plug-a", "theme", 1, "3")).toBe(false);
    expect(win.types()).toEqual(["plisto:init", "plisto:result"]);
  });

  it("hold events that beat the reply and post those above the mark after it", async () => {
    const h = setup();
    const win = await liveFrame(h.calls, "k-a", "plug-a");
    const at = h.calls.length;
    h.call(win, 1, { method: "events.subscribe", args: "{\"topics\":[\"theme\",\"locale\"]}" });
    expect(emit("plug-a", "theme", { theme: "old" })).toBe(true);
    expect(emit("plug-a", "locale", { locale: "fr" })).toBe(true);
    expect(win.types()).toEqual(["plisto:init"]);
    h.calls[at].resolve(ok(["theme", "locale"], 2));
    await flush();
    expect(win.types()).toEqual(["plisto:init", "plisto:result", "plisto:event"]);
    expect(win.posted[2].msg).toMatchObject({ topic: "locale", data: { locale: "fr" } });
  });

  it("drop a held event at or under the mark", async () => {
    const h = setup();
    const win = await liveFrame(h.calls, "k-a", "plug-a");
    const at = h.calls.length;
    h.call(win, 1, SUBSCRIBE);
    emit("plug-a", "theme", 1);
    h.calls[at].resolve(ok(["theme"], 2));
    await flush();
    expect(win.types()).toEqual(["plisto:init", "plisto:result"]);
  });

  it("never post the mark or a seq to the page", async () => {
    const h = setup();
    const win = await liveFrame(h.calls, "k-a", "plug-a");
    const at = h.calls.length;
    h.call(win, 1, SUBSCRIBE);
    emit("plug-a", "theme", 1);
    emit("plug-a", "theme", 2);
    h.calls[at].resolve(ok(["theme"], 2));
    await flush();
    expect(win.posted[1].msg).toMatchObject({ type: "plisto:result", ok: true });
    expect(JSON.stringify(win.posted[1].msg)).not.toContain("mark");
    expect(win.posted[2].msg).toEqual({ plisto: 1, type: "plisto:event", topic: "theme", data: 2 });
  });

  it("deliver held events of a kept topic when the re-subscribe is refused", async () => {
    const h = setup();
    const win = await liveFrame(h.calls, "k-a", "plug-a");
    await subscribe(h, win, 1, ok(["theme"]));
    const at = h.calls.length;
    h.call(win, 2, SUBSCRIBE);
    emit("plug-a", "theme", "kept");
    h.calls[at].resolve(denied);
    await flush();
    expect(win.posted[win.posted.length - 1].msg).toMatchObject({ type: "plisto:event", data: "kept" });
  });

  it("forward a frame's subscribes one at a time and hold events until the last settles", async () => {
    const h = setup();
    const win = await liveFrame(h.calls, "k-a", "plug-a");
    const at = h.calls.length;
    h.call(win, 1, SUBSCRIBE);
    h.call(win, 2, LOCALE);
    await flush();
    // The second waits for the first's answer before it reaches Rust.
    expect(h.calls.length).toBe(at + 1);
    emit("plug-a", "theme", "t");
    emit("plug-a", "locale", "l");
    h.calls[at].resolve(ok(["theme"], 0));
    await flush();
    expect(h.calls.length).toBe(at + 2);
    expect(h.calls[at + 1].args).toBe('{"topics":["locale"]}');
    expect(win.types()).toEqual(["plisto:init", "plisto:result"]);
    h.calls[at + 1].resolve(ok(["locale"], 0));
    await flush();
    expect(win.types()).toEqual(["plisto:init", "plisto:result", "plisto:result", "plisto:event"]);
    expect(win.posted[3].msg).toMatchObject({ topic: "locale", data: "l" });
    expect(emit("plug-a", "theme", 1)).toBe(false);
    expect(emit("plug-a", "locale", 1)).toBe(true);
  });

  it("leave the first set in force when a second subscribe is refused", async () => {
    const h = setup();
    const win = await liveFrame(h.calls, "k-a", "plug-a");
    const at = h.calls.length;
    h.call(win, 1, SUBSCRIBE);
    h.call(win, 2, LOCALE);
    emit("plug-a", "theme", "t");
    h.calls[at].resolve(ok(["theme"], 0));
    await flush();
    h.calls[at + 1].resolve(denied);
    await flush();
    expect(win.posted[win.posted.length - 1].msg).toMatchObject({ type: "plisto:event", data: "t" });
    expect(emit("plug-a", "theme", 1)).toBe(true);
    expect(emit("plug-a", "locale", 1)).toBe(false);
  });

  it("forward the next subscribe after a failed one", async () => {
    const h = setup();
    const win = await liveFrame(h.calls, "k-a", "plug-a");
    const at = h.calls.length;
    h.call(win, 1, SUBSCRIBE);
    h.call(win, 2, LOCALE);
    h.calls[at].reject(new Error("gone"));
    await flush();
    expect(h.calls.length).toBe(at + 2);
    h.calls[at + 1].resolve(ok(["locale"]));
    await flush();
    expect(emit("plug-a", "locale", 1)).toBe(true);
    // Other methods never wait on a subscribe.
    h.call(win, 3, SUBSCRIBE);
    h.call(win, 4);
    expect(h.calls.map((c) => c.method).slice(at + 2)).toEqual(["events.subscribe", "storage.get"]);
  });

  it("fail closed on a malformed ok reply", async () => {
    const h = setup();
    const win = await liveFrame(h.calls, "k-a", "plug-a");
    await subscribe(h, win, 1, ok(["theme"]));
    await subscribe(h, win, 2, { ok: true, result: { topics: "theme" } });
    expect(emit("plug-a", "theme", 1)).toBe(false);
  });

  it("follow an empty or smaller accepted set", async () => {
    const h = setup();
    const win = await liveFrame(h.calls, "k-a", "plug-a");
    await subscribe(h, win, 1, ok(["theme", "locale"]));
    await subscribe(h, win, 2, ok(["locale"]));
    expect(emit("plug-a", "theme", 1)).toBe(false);
    expect(emit("plug-a", "locale", 1)).toBe(true);
    await subscribe(h, win, 3, ok([]));
    expect(emit("plug-a", "locale", 1)).toBe(false);
  });

  it("keep two plugins' subscriptions apart", async () => {
    const h = setup();
    const a = await liveFrame(h.calls, "k-a", "plug-a");
    const b = await liveFrame(h.calls, "k-b", "plug-b");
    await subscribe(h, a, 1, ok(["theme"]));
    expect(emit("plug-b", "theme", 1)).toBe(false);
    expect(emit("plug-a", "theme", 1)).toBe(true);
    expect(b.types()).toEqual(["plisto:init"]);
  });

  it("give a replaced frame's late reply no effect on its successor", async () => {
    const h = setup();
    const first = await liveFrame(h.calls, "k-a1", "plug-a");
    const at = h.calls.length;
    h.call(first, 1, SUBSCRIBE);
    detachFrame("k-a1");
    const second = await liveFrame(h.calls, "k-a2", "plug-a");
    h.calls[at].resolve(ok(["theme"]));
    await flush();
    expect(emit("plug-a", "theme", 1)).toBe(false);
    expect(second.types()).toEqual(["plisto:init"]);
  });
});

describe("per-frame subscriptions", () => {
  const SUBSCRIBE = { method: "events.subscribe", args: '{"topics":["theme"]}' };
  const ok = (topics: string[]): PluginCallReply => ({ ok: true, result: { topics, current: {}, mark: 0 } });

  it("name each frame to Rust on its subscribe, never on another call", async () => {
    const h = setup();
    const older = await liveFrame(h.calls, "k-a1", "plug-a");
    const newer = await liveFrame(h.calls, "k-a2", "plug-a");
    const at = h.calls.length;
    h.call(older, 1, SUBSCRIBE);
    h.call(newer, 1, SUBSCRIBE);
    h.call(newer, 2);
    await flush();
    const [first, second, other] = h.calls.slice(at);
    expect(first.frame).toBeTruthy();
    expect(second.frame).toBeTruthy();
    expect(first.frame).not.toBe(second.frame);
    expect(other.frame).toBeUndefined();
  });

  it("give a remounted frame of the same key a token of its own", async () => {
    const h = setup();
    const first = await liveFrame(h.calls, "k-a", "plug-a");
    const at = h.calls.length;
    h.call(first, 1, SUBSCRIBE);
    const second = await liveFrame(h.calls, "k-a", "plug-a");
    h.call(second, 1, SUBSCRIBE);
    await flush();
    const tokens = h.calls.filter((c) => c.method === "events.subscribe").map((c) => c.frame);
    expect(h.calls.length).toBeGreaterThan(at);
    expect(new Set(tokens).size).toBe(2);
  });

  it("number a frame's subscribes so Rust can refuse a late older one", async () => {
    const h = setup();
    const win = await liveFrame(h.calls, "k-a", "plug-a");
    const at = h.calls.length;
    h.call(win, 1, SUBSCRIBE);
    h.calls[at].resolve(ok(["theme"]));
    await flush();
    h.call(win, 2, SUBSCRIBE);
    await flush();
    expect([h.calls[at].seq, h.calls[at + 1].seq]).toEqual([1, 2]);
    const other = await liveFrame(h.calls, "k-b", "plug-a");
    const from = h.calls.length;
    h.call(other, 1, SUBSCRIBE);
    expect(h.calls[from].seq).toBe(1);
  });

  it("post an event only to the frame its token names", async () => {
    const h = setup();
    const older = await liveFrame(h.calls, "k-a1", "plug-a");
    const newer = await liveFrame(h.calls, "k-a2", "plug-a");
    const at = h.calls.length;
    h.call(older, 1, SUBSCRIBE);
    h.call(newer, 1, SUBSCRIBE);
    const [first, second] = h.calls.slice(at);
    first.resolve(ok(["theme"]));
    second.resolve(ok(["locale"]));
    await flush();
    // The older frame keeps its own set although the newer one subscribed last.
    expect(sendTopicEvent("plug-a", "theme", 1, 2, first.frame)).toBe(true);
    expect(sendTopicEvent("plug-a", "theme", 1, 4, second.frame)).toBe(false);
    expect(sendTopicEvent("plug-a", "locale", 1, 6, second.frame)).toBe(true);
    expect(sendTopicEvent("plug-a", "locale", 1, 8, first.frame)).toBe(false);
    expect(older.types()).toEqual(["plisto:init", "plisto:result", "plisto:event"]);
    expect(newer.types()).toEqual(["plisto:init", "plisto:result", "plisto:event"]);
    // A token no frame holds reaches nobody.
    expect(sendTopicEvent("plug-a", "theme", 1, 10, "gone#9")).toBe(false);
  });

  it("report each unmapped frame with its token, and a late subscribe of a gone one again", async () => {
    const closed = vi.fn();
    const h = setup(undefined, undefined, undefined, closed);
    const older = await liveFrame(h.calls, "k-a1", "plug-a");
    await liveFrame(h.calls, "k-a2", "plug-a");
    const at = h.calls.length;
    h.call(older, 1, SUBSCRIBE);
    const token = h.calls[at].frame;
    detachFrame("k-a1");
    expect(closed).toHaveBeenCalledTimes(1);
    expect(closed).toHaveBeenCalledWith("plug-a", token);
    h.calls[at].resolve(ok(["theme"]));
    await flush();
    expect(closed).toHaveBeenCalledTimes(2);
    expect(closed).toHaveBeenLastCalledWith("plug-a", token);
  });

  it("settle a subscribe that never answers as unreachable, release held events and keep the set", async () => {
    let wake: () => void = () => {};
    const sleep = vi.fn((_ms: number) => new Promise<void>((resolve) => (wake = resolve)));
    const h = setup(sleep);
    const win = await liveFrame(h.calls, "k-a", "plug-a");
    const at = h.calls.length;
    h.call(win, 1, SUBSCRIBE);
    h.calls[at].resolve(ok(["theme"]));
    await flush();
    h.call(win, 2, { method: "events.subscribe", args: '{"topics":["locale"]}' });
    await flush();
    // Held while the second subscribe is open.
    expect(sendTopicEvent("plug-a", "theme", "held", 2)).toBe(true);
    expect(win.types()).toEqual(["plisto:init", "plisto:result"]);
    wake();
    await flush();
    expect(win.posted[2].msg).toMatchObject({ type: "plisto:result", ok: false, error: { code: "unavailable" } });
    expect(win.posted[3].msg).toMatchObject({ type: "plisto:event", topic: "theme", data: "held" });
    // The refusal changed no set.
    expect(sendTopicEvent("plug-a", "theme", 1, 4)).toBe(true);
    expect(sendTopicEvent("plug-a", "locale", 1, 6)).toBe(false);
    // A subscribe queued behind the stuck one goes ahead.
    h.call(win, 3, SUBSCRIBE);
    await flush();
    expect(h.calls.filter((c) => c.method === "events.subscribe")).toHaveLength(3);
  });
});

describe("frame message budget", () => {
  const pong = (seq: number) => ({ plisto: 1, type: "plisto:pong", seq });
  const clock = () => {
    let t = 0;
    return { now: () => t, advance: (ms: number) => (t += ms) };
  };

  it("admits a burst of 200 and drops the rest without a reply", () => {
    const c = clock();
    const { invoke, call, frame } = setup(undefined, undefined, c.now);
    const a = frame("a");
    for (let id = 1; id <= 200; id += 1) call(a, id);
    // 32 reach Rust; the 168 beyond the pending cap are refused, which proves all 200 were admitted.
    expect(invoke).toHaveBeenCalledTimes(32);
    expect(a.posted.length).toBe(168);
    for (let id = 201; id <= 300; id += 1) call(a, id);
    expect(invoke).toHaveBeenCalledTimes(32);
    expect(a.posted.length).toBe(168);
  });

  it("refills 100 a second from the injected clock", () => {
    const c = clock();
    const { call, frame } = setup(undefined, undefined, c.now);
    const a = frame("a");
    for (let i = 0; i < 200; i += 1) call(a, 1, { method: "NOPE" });
    expect(a.posted.length).toBe(200);
    call(a, 1, { method: "NOPE" });
    expect(a.posted.length).toBe(200);
    c.advance(50);
    for (let i = 0; i < 8; i += 1) call(a, 1, { method: "NOPE" });
    expect(a.posted.length).toBe(205);
    c.advance(60000);
    for (let i = 0; i < 300; i += 1) call(a, 1, { method: "NOPE" });
    expect(a.posted.length).toBe(405);
  });

  it("stops refusing a malformed flood once over budget", () => {
    const c = clock();
    const { call, frame } = setup(undefined, undefined, c.now);
    const a = frame("a");
    for (let i = 0; i < 1000; i += 1) call(a, 1, { method: "NOPE" });
    expect(a.posted.length).toBe(200);
  });

  it("lets pongs through while a call flood has emptied the main bucket", () => {
    const c = clock();
    const { emit, call, frame } = setup(undefined, undefined, c.now);
    const a = frame("a");
    const heard: number[] = [];
    const stopPong = onPong((_k, seq) => heard.push(seq));
    for (let i = 0; i < 500; i += 1) call(a, 1, { method: "NOPE" });
    emit(a, pong(1));
    expect(heard).toEqual([1]);
    stopPong();
  });

  it("cuts a pong flood to its own budget and leaves the main bucket whole", () => {
    const c = clock();
    const { emit, call, frame } = setup(undefined, undefined, c.now);
    const a = frame("a");
    const heard: number[] = [];
    const stopPong = onPong((_k, seq) => heard.push(seq));
    for (let seq = 1; seq <= 500; seq += 1) emit(a, pong(seq));
    expect(heard.length).toBe(5);
    for (let i = 0; i < 300; i += 1) call(a, 1, { method: "NOPE" });
    expect(a.posted.length).toBe(200);
    stopPong();
  });

  it("refills the pong budget at 2 a second from the injected clock", () => {
    const c = clock();
    const { emit, frame } = setup(undefined, undefined, c.now);
    const a = frame("a");
    const heard: number[] = [];
    const stopPong = onPong((_k, seq) => heard.push(seq));
    for (let seq = 1; seq <= 10; seq += 1) emit(a, pong(seq));
    expect(heard.length).toBe(5);
    c.advance(1000);
    for (let seq = 11; seq <= 20; seq += 1) emit(a, pong(seq));
    expect(heard.length).toBe(7);
    stopPong();
  });

  it("keeps one frame's flood from another frame's calls and pongs", () => {
    const c = clock();
    const { emit, call, frame } = setup(undefined, undefined, c.now);
    const a = frame("a");
    const b = frame("b");
    const heard: string[] = [];
    const stopPong = onPong((key) => heard.push(key));
    for (let i = 0; i < 500; i += 1) {
      call(a, 1, { method: "NOPE" });
      emit(a, pong(i + 1));
    }
    emit(b, pong(1));
    call(b, 1, { method: "NOPE" });
    expect(heard.filter((k) => k === "k-b")).toEqual(["k-b"]);
    expect(b.posted.length).toBe(1);
    stopPong();
  });
});
