// -- Framework Imports --
import { useCallback, useMemo, useState } from "react";

// -- Library Imports --
import { convertFileSrc } from "@tauri-apps/api/core";

// -- Hook Imports --
import { useFileDrop } from "../../../hooks/useFileDrop";
import { usePickerBinding } from "./usePickerBinding";

// -- IPC Imports --
import { imageThumb } from "../../../lib/ipc";

// -- State Imports --
import { usePickerStore } from "../../../state/covers/pickerStore";
import { applyClear, applyFile, applyLibrary, applyOwnArt } from "../../../state/covers/coverApply";
import { logged, reportCoverFailure } from "../../../state/covers/coverFailure";

// -- Utils Imports --
import { pickImageFile } from "../../../lib/dialog";
import { keepImageFiles } from "../../../lib/imageFiles";
import { hasOwnArt } from "../../../state/covers/coverBinding";

// -- Type Imports --
import type { DrawOptions } from "../library/kit";
import type { CoverState, CoverTarget } from "../../../types";
import type { OwnArtView } from "./usePickerBinding";
import type { OwnId } from "./PickerOwnRow";

/** An image file chosen or dropped, previewed before it is used. */
export interface ChosenFile {
  path: string;
  src: string;
  width: number;
  height: number;
}

export interface PickerApply {
  state: CoverState | null;
  art: OwnArtView | null;
  file: ChosenFile | null;
  /** Whether the item shows its own art now, so its tile is the current one. */
  artCurrent: boolean;
  /** The Plisto cover bound now, for its tile's check. */
  currentCover: string | null;
  /** Whether a Plisto cover would cover the item's own art. */
  coversArt: boolean;
  dragging: boolean;
  busy: boolean;
  failed: boolean;
  chooseFile: () => void;
  apply: (id: string) => void;
  /** Show my art or Clear cover, offered while a Plisto cover is bound. */
  secondary: { kind: "showArt" | "clear"; run: () => void } | null;
}

/** Wraps a cache path for the webview, degrading to the raw path outside the desktop shell. */
function toSrc(path: string): string {
  try {
    return convertFileSrc(path);
  } catch {
    return path;
  }
}

/**
 * The picker's side of the user's own images and every apply: reads the binding, takes a chosen or
 * dropped image into a preview, and runs the apply flows, closing the picker once one has landed. While
 * the picker is open it holds the window's file drop. `onFile` focuses a newly previewed image.
 */
export function usePickerApply(
  target: CoverTarget,
  draw: DrawOptions,
  onFile: (id: OwnId) => void,
  close: () => void,
): PickerApply {
  const { state, art } = usePickerBinding(target);
  const rememberRecent = usePickerStore((s) => s.rememberRecent);
  const [file, setFile] = useState<ChosenFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const preview = useCallback(
    async (path: string) => {
      const ref = await imageThumb(path, "detail").catch((e) => {
        reportCoverFailure(target, "preview", e);
        return null;
      });
      if (!ref) {
        setFailed(true);
        return;
      }
      setFailed(false);
      setFile({ path, src: toSrc(ref.path), width: ref.width, height: ref.height });
      onFile("own-file");
    },
    [onFile, target],
  );

  const chooseFile = useCallback(() => {
    void pickImageFile().then((path) => {
      if (path) void preview(path);
    });
  }, [preview]);

  const onDrop = useCallback((paths: string[]) => void preview(paths[0]), [preview]);
  const dragging = useFileDrop(true, onDrop, keepImageFiles);

  const run = useCallback(
    (write: () => Promise<unknown>) => {
      if (busy) return;
      setBusy(true);
      setFailed(false);
      write().then(close, () => {
        setBusy(false);
        setFailed(true);
      });
    },
    [busy, close],
  );

  const artCurrent = state != null && (state.cover_id == null ? state.own_art : state.source !== "library");
  const currentCover = state?.source === "library" ? state.library_id : null;

  const apply = useCallback(
    (id: string) => {
      if (id === "own-art") {
        if (artCurrent) close();
        else run(() => logged(target, "ownArt", () => applyOwnArt(target)));
      } else if (id === "own-file") {
        if (file) run(() => logged(target, "file", () => applyFile(target, file.path)));
      } else {
        run(async () => {
          await logged(target, "library", () => applyLibrary(target, id, draw));
          rememberRecent(id);
        });
      }
    },
    [artCurrent, close, run, target, file, draw, rememberRecent],
  );

  const secondary = useMemo<PickerApply["secondary"]>(() => {
    if (state?.source !== "library") return null;
    return hasOwnArt(state)
      ? { kind: "showArt", run: () => run(() => logged(target, "ownArt", () => applyOwnArt(target))) }
      : { kind: "clear", run: () => run(() => logged(target, "clear", () => applyClear(target))) };
  }, [state, run, target]);

  return {
    state,
    art,
    file,
    artCurrent,
    currentCover,
    coversArt: state != null && hasOwnArt(state),
    dragging,
    busy,
    failed,
    chooseFile,
    apply,
    secondary,
  };
}
