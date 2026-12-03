// -- Icon Imports --
import { Play } from "lucide-react";

// -- Component Imports --
import { Cover } from "../../common/Cover/Cover";

// -- Hook Imports --
import { useAlbumCover } from "../../albums/useAlbumCover";
import { useCachedCover } from "../../covers/useTrackThumb";
import { usePlaylistCover } from "../../playlists/usePlaylistCover";

// -- Type Imports --
import type { SpotlightArt } from "./spotlightView";
import type { SpinTile } from "../spin/spinPool";

// -- Style Imports --
import cover from "../items/ItemCover.module.css";
import styles from "./Spotlight.module.css";

const MOSAIC_TILES = 4;

// From this edge up the disc and its glyph take the feature size.
const LARGE_EDGE = 140;

function AlbumArt({ id }: { id: number }) {
  return <Cover src={useAlbumCover(id, "detail").src} interactive alt="" />;
}

function PlaylistArt({ id }: { id: number }) {
  return <Cover src={usePlaylistCover(id, "detail").src} interactive alt="" />;
}

function AlbumTile({ id }: { id: number }) {
  return <Cover src={useAlbumCover(id, "thumb").src} alt="" />;
}

function TrackTile({ id }: { id: number }) {
  return <Cover src={useCachedCover(id, "thumb")} alt="" />;
}

function Tile({ tile }: { tile: SpinTile }) {
  return tile.kind === "album" ? <AlbumTile id={tile.id} /> : <TrackTile id={tile.id} />;
}

/** A playlist's tracks as four tiles; fewer covers leave blank tiles. */
function Mosaic({ tiles }: { tiles: SpinTile[] }) {
  return (
    <span className={styles.mosaic}>
      {Array.from({ length: MOSAIC_TILES }, (_, i) =>
        tiles[i] ? (
          <Tile key={`${tiles[i].kind}${tiles[i].id}`} tile={tiles[i]} />
        ) : (
          <Cover key={`blank${i}`} src={null} alt="" />
        ),
      )}
    </span>
  );
}

/**
 * A Spotlight's one object: an album's art with its record edge, a playlist's bound cover, or a mosaic of
 * its tracks. The glass play disc shows on the enclosing button's hover while the player is on.
 */
export function SpotlightCover({ art, edge, disc }: { art: SpotlightArt; edge: number; disc: boolean }) {
  const large = edge > LARGE_EDGE;
  return (
    <span
      className={`${cover.frame} ${large ? cover.feature : cover.tile}`}
      style={{ width: edge, height: edge }}
      data-record={art.kind === "album" ? "" : undefined}
    >
      {art.kind === "album" ? (
        <AlbumArt id={art.id} />
      ) : art.kind === "playlist" ? (
        <PlaylistArt id={art.id} />
      ) : (
        <Mosaic tiles={art.tiles} />
      )}
      {disc ? (
        <span className={cover.disc} aria-hidden="true">
          <Play size={large ? 20 : 16} strokeWidth={2} fill="currentColor" />
        </span>
      ) : null}
    </span>
  );
}
