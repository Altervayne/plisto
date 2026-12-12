// -- Framework Imports --
import { useMemo } from "react";

// -- Hook Imports --
import { useTrackDisplay } from "../useTrackDisplay";

// -- State Imports --
import { useSeatedStream } from "../../../state/player/store";
import { streamLines } from "../../../state/player/streamView";
import { useAlbumIndex } from "../../../state/organize/store";
import { useTrack } from "../../../state/store";

// -- Utils Imports --
import { resolveTrackAlbum } from "../../tracks/trackAlbum";

// -- Type Imports --
import type { VisWords } from "../../../visRuntime/protocol";

/**
 * The words of what plays on a stage: the title and artist lines the Player shows, and the track's displayed
 * album. A stream gives its own two lines and album. The object keeps its identity until a word changes.
 */
export function useStageWords(trackId: number): VisWords {
  const stream = useSeatedStream();
  const display = useTrackDisplay(stream ? null : trackId);
  const track = useTrack(trackId);
  const albumIndex = useAlbumIndex();
  const lines = stream ? streamLines(stream) : null;
  const title = (lines ? lines.first : display.title) || null;
  const artist = (lines ? lines.second : display.artist) || null;
  const album = (stream ? stream.album : track ? resolveTrackAlbum(track, albumIndex) : null) || null;
  return useMemo(() => ({ title, artist, album }), [title, artist, album]);
}
