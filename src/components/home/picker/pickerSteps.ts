/*
 * The picker's second steps: a box type that needs setting up before it lands names the step the sheet
 * swaps to. A type with no step is added the moment it is picked.
 */

// -- Component Imports --
import { PinnedStep } from "./steps/PinnedStep";
import { SpotlightStep } from "./steps/SpotlightStep";

// -- Type Imports --
import type { ComponentType } from "react";
import type { BoxType } from "../boxCatalog";
import type { BoxInit } from "../homeLayout";

/** What a second step reads: a way back to the list and the add that lands the set-up box. */
export interface PickerStepProps {
  onBack: () => void;
  onAdd: (init?: BoxInit) => void;
}

/** Each type's second step, when it has one. */
export const PICKER_STEPS: Partial<Record<BoxType, ComponentType<PickerStepProps>>> = {
  pinned: PinnedStep,
  spotlight: SpotlightStep,
};
