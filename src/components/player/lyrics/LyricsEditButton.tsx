// -- Icon Imports --
import { Pencil } from "lucide-react";

// -- Component Imports --
import { IconButton } from "../../common/IconButton";
import { Tooltip } from "../../common/Tooltip";

// -- State Imports --
import { openLyrics } from "../../../state/shell/store";

// -- i18n Imports --
import { useT } from "../../../i18n";

/** The column header's door to the Lyrics workspace, landing on the playing track. */
export function LyricsEditButton({ trackId }: { trackId: number }) {
  const t = useT();
  const label = t((d) => d.lyricsWorkspace.editLyricsLabel);
  return (
    <Tooltip label={label}>
      <IconButton aria-label={label} onClick={() => openLyrics(trackId)}>
        <Pencil size={16} strokeWidth={1.8} />
      </IconButton>
    </Tooltip>
  );
}
