// -- Framework Imports --
import { useEffect, useSyncExternalStore } from "react";

// -- Type Imports --
import type { PickerImages } from "./pickerImages";

/** The rendered image of a cover at a size, once it has landed. Asking is what starts the render, so a
 *  tile that never mounts never renders. `wanted` holds the render back until the tile is near the view. */
export function useImageUrl(images: PickerImages, coverId: string | null, size: number, wanted = true): string | undefined {
  useEffect(() => {
    if (coverId != null && wanted) images.request(coverId, size);
  }, [images, coverId, size, wanted]);
  return useSyncExternalStore(
    (fn) => (coverId == null ? () => {} : images.subscribe(coverId, size, fn)),
    () => (coverId == null ? undefined : images.get(coverId, size)),
  );
}
