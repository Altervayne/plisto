/*
 * The two looks of the year image. The image is a file that leaves the app, so it owns its palette: fixed
 * values taken from the light and dark tokens, never following the app theme.
 */

// -- Type Imports --
import type { ExportLook } from "./exportChoices";
import type { Ink } from "./exportLayout";

export interface Look {
  ground: [string, string];
  bloom: string;
  tile: string;
  tileShadow: string;
  faint: string;
  inks: Record<Ink, string>;
}

export const LOOKS: Record<ExportLook, Look> = {
  light: {
    ground: ["#f7f7fa", "#ebebf2"],
    bloom: "rgba(30, 156, 192, 0.10)",
    tile: "#ffffff",
    tileShadow: "rgba(20, 20, 45, 0.10)",
    faint: "rgba(28, 26, 64, 0.10)",
    inks: { ink: "#17171c", ink2: "#4c4c57", ink3: "#62626e", accent: "#1e9cc0" },
  },
  dark: {
    ground: ["#15151b", "#0b0b0f"],
    bloom: "rgba(79, 184, 212, 0.12)",
    tile: "rgba(255, 255, 255, 0.05)",
    tileShadow: "rgba(0, 0, 0, 0.35)",
    faint: "rgba(255, 255, 255, 0.10)",
    inks: { ink: "#f1f1f6", ink2: "#b4b4c2", ink3: "#9696a3", accent: "#4fb8d4" },
  },
};
