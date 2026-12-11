/*
 * The layout-change dissolve of a Canvas 2D scene: the last frame of the old layout, kept on a scratch canvas,
 * fades out over the new one. Nothing glides, since a new layout moves every part to a new spot.
 */

// -- Type Imports --
import type { CanvasLayer } from "../canvasLayer";

/** Seconds a new layout takes to dissolve in. */
export const DISSOLVE_SECS = 0.35;

export interface Dissolve {
  // Keeps what the layer holds now, to fade out over what is drawn next.
  capture: () => void;
  // Draws the kept frame over the layer at its remaining strength, then steps the fade on by `dt`.
  draw: (dt: number) => void;
  dispose: () => void;
}

export function createDissolve(layer: CanvasLayer, secs: number = DISSOLVE_SECS): Dissolve {
  let ghost: OffscreenCanvas | null = null;
  let ghostA = 0;

  return {
    capture() {
      const { canvas } = layer;
      ghost ??= layer.scratch(canvas.width, canvas.height);
      if (ghost.width !== canvas.width || ghost.height !== canvas.height) {
        ghost.width = canvas.width;
        ghost.height = canvas.height;
      }
      const gx = ghost.getContext("2d");
      if (!gx) return;
      gx.globalCompositeOperation = "copy";
      gx.drawImage(canvas, 0, 0);
      ghostA = 1;
    },
    draw(dt) {
      if (!ghost || ghostA <= 0) return;
      const { ctx } = layer;
      const e = ghostA * ghostA * (3 - 2 * ghostA);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = e;
      ctx.globalCompositeOperation = "source-over";
      ctx.drawImage(ghost, 0, 0);
      ctx.restore();
      ghostA = Math.max(0, ghostA - dt / secs);
      if (ghostA === 0) ghost = null;
    },
    dispose() {
      ghost = null;
      ghostA = 0;
    },
  };
}
