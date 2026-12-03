// -- Component Imports --
import { Cover } from "../../common/Cover/Cover";

// -- Hook Imports --
import { usePlaylistCover } from "../../playlists/usePlaylistCover";

// -- Style Imports --
import styles from "./PinList.module.css";

/** A playlist's bound cover at the list-row size; the sunken placeholder when it has none. */
export function PlaylistThumb({ playlistId }: { playlistId: number }) {
  const { src } = usePlaylistCover(playlistId, "thumb");
  return (
    <span className={styles.thumb}>
      <Cover src={src} alt="" />
    </span>
  );
}
