/*
 * The "Set cover..." row the album, single, playlist, track and Browse menus share: it opens the cover
 * picker for the item. A track inside an album words it "Set album cover..." and targets the album.
 */

// -- Icon Imports --
import { Image } from "lucide-react";

// -- State Imports --
import { openCoverPicker } from "../../state/covers/pickerStore";

// -- Type Imports --
import type { MenuItem } from "../common/ContextMenu";
import type { Translate } from "../../i18n";
import type { PickerTarget } from "../../state/covers/pickerStore";

export function coverMenuItem(target: PickerTarget, t: Translate, ofAlbum = false): MenuItem {
  return {
    icon: <Image size={16} strokeWidth={1.8} />,
    label: ofAlbum ? t((d) => d.coverLibrary.menu.setAlbumCover) : t((d) => d.coverLibrary.menu.setCover),
    onSelect: () => openCoverPicker(target),
  };
}
