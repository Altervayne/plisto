/*
 * Draws the automatic covers the backend asks for, in the main window only. A nudge, or the start, takes
 * the waiting requests; two runners draw them through the renderer at background priority, so a picker
 * tile always goes first, and store each render as it lands. One take runs at a time and a nudge during
 * it takes once more after. A change of the automatic cover settings drops what waits, waits for the
 * backend to hold the new value, then rereads every cover.
 */

// -- Library Imports --
import { listen } from "@tauri-apps/api/event";

// -- IPC Imports --
import {
  AUTO_COVERS_WANTED_EVENT,
  getSetting,
  storeAutoCoverRender,
  takeAutoCoverRequests,
} from "../../../lib/ipc";

// -- State Imports --
import { PREF_KEYS, usePreferencesStore } from "../../../state/preferences/store";

// -- i18n Imports --
import { createT } from "../../../i18n";

// -- Local Imports --
import { listenAutoCoversReady, resetAutoCovers } from "./autoCoverEpoch";
import { AutoCoverQueue } from "./autoCoverQueue";
import { renderLibraryCover } from "./coverRenderer";

// -- Type Imports --
import type { AutoCoverRequest } from "../../../types";

/** As many runners as the renderer has workers, so background renders never pile up in its line. */
const RUNNERS = 2;
// The kv keys the backend picks automatic covers from; the locale names an untitled item.
const SETTING_KEYS: string[] = [PREF_KEYS.coverAuto, PREF_KEYS.coverAutoStyles, PREF_KEYS.locale];
const SETTLE_TRIES = 20;
const SETTLE_STEP_MS = 50;

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// The word an untitled item draws, in the locale the backend keyed it under.
function untitledWord(): string {
  const locale = usePreferencesStore.getState().values[PREF_KEYS.locale] === "fr" ? "fr" : "en";
  return createT(locale)((d) => d.albums.untitled);
}

/** Starts the service and returns the teardown. */
export function startAutoCoverService(): () => void {
  const queue = new AutoCoverQueue();
  let live = true;
  // Bumped by a settings change; a render begun before it is not stored.
  let generation = 0;
  let taking = false;
  let takeAgain = false;
  let runners = 0;

  async function take(): Promise<void> {
    if (taking) {
      takeAgain = true;
      return;
    }
    taking = true;
    try {
      do {
        takeAgain = false;
        const at = generation;
        const requests = await takeAutoCoverRequests().catch(() => [] as AutoCoverRequest[]);
        if (!live) return;
        if (at !== generation) continue;
        queue.add(requests);
        pump();
      } while (takeAgain && live);
    } finally {
      taking = false;
    }
  }

  function pump(): void {
    while (runners < RUNNERS && queue.size > 0) {
      runners++;
      void run().finally(() => runners--);
    }
  }

  async function run(): Promise<void> {
    let request = queue.next();
    while (live && request) {
      const at = generation;
      try {
        const blob = await renderLibraryCover(
          {
            coverId: request.library_id,
            size: request.edge,
            opts: { seed: request.seed, title: request.title ?? undefined, untitled: untitledWord() },
          },
          "background",
        );
        if (live && at === generation) {
          // A refusal means the render is no longer asked for; the backend asks again on a later read.
          await storeAutoCoverRender(request.key, request.edge, new Uint8Array(await blob.arrayBuffer())).catch(
            () => {},
          );
        }
        queue.finish(request);
      } catch {
        queue.finish(request, true);
      }
      request = queue.next();
    }
  }

  // Waits until the backend reads the written value back, so the reread sees the new answers.
  async function settle(key: string, value: string): Promise<void> {
    generation++;
    queue.clear();
    for (let i = 0; i < SETTLE_TRIES && live; i++) {
      const stored = await getSetting(key).catch(() => undefined);
      if (stored === value) break;
      await delay(SETTLE_STEP_MS);
    }
    if (!live) return;
    resetAutoCovers();
    void take();
  }

  const stopReady = listenAutoCoversReady();

  let stopWanted: (() => void) | null = null;
  void listen(AUTO_COVERS_WANTED_EVENT, () => void take())
    .then((fn) => {
      if (live) stopWanted = fn;
      else fn();
    })
    .catch(() => {});

  const stopSettings = usePreferencesStore.subscribe((state, prev) => {
    if (!prev.loaded) return;
    for (const key of SETTING_KEYS) {
      const value = state.values[key];
      // A key gone from the values is a reload that does not read it, not a write.
      if (value !== undefined && value !== prev.values[key]) void settle(key, value);
    }
  });

  // The first take waits for the locale, so an untitled item draws the word it is keyed under.
  let stopBoot: (() => void) | null = null;
  if (usePreferencesStore.getState().loaded) void take();
  else {
    stopBoot = usePreferencesStore.subscribe((state) => {
      if (!state.loaded) return;
      stopBoot?.();
      stopBoot = null;
      void take();
    });
  }

  return () => {
    live = false;
    queue.clear();
    stopReady();
    stopWanted?.();
    stopSettings();
    stopBoot?.();
  };
}
