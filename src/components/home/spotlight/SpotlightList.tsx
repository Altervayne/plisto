// -- Framework Imports --
import { useEffect, useMemo, useRef, useState } from "react";

// -- Library Imports --
import { useShallow } from "zustand/react/shallow";

// -- Icon Imports --
import { Search } from "lucide-react";

// -- Component Imports --
import { Cover } from "../../common/Cover/Cover";
import { SegmentedControl } from "../../common/SegmentedControl";
import { PlaylistThumb } from "../pinned/PlaylistThumb";

// -- Hook Imports --
import { useAlbumCover } from "../../albums/useAlbumCover";

// -- Unit Imports --
import { albumConfig, playlistConfig, recentAlbums, sameTarget, shownAlbums } from "./spotlightTarget";
import { expandPlaylist, expansionSeconds, groupMembers } from "../../playlists/playlistExpand";
import { formatTotalLength } from "../../../lib/format";
import { searchFold } from "../../../lib/fold";

// -- State Imports --
import { useMembership, useOrganizeStore, useOrgReady } from "../../../state/organize/store";
import { usePlaylistsStore } from "../../../state/playlists/store";

// -- Type Imports --
import type { SpotlightConfig, SpotlightKind } from "./spotlightTarget";
import type { PlaylistAlbumEntryRow, PlaylistTrackRow } from "../../../types";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import list from "../pinned/PinList.module.css";
import styles from "./Spotlight.module.css";

const DOT = " \u00b7 ";

function AlbumThumb({ id }: { id: number }) {
  return (
    <span className={list.thumb}>
      <Cover src={useAlbumCover(id, "thumb").src} alt="" />
    </span>
  );
}

/** Rows grouped by their playlist, in the order read. */
function byPlaylist<T extends { playlist_id: number }>(rows: readonly T[]): Map<number, T[]> {
  const groups = new Map<number, T[]>();
  for (const row of rows) {
    const group = groups.get(row.playlist_id);
    if (group) group.push(row);
    else groups.set(row.playlist_id, [row]);
  }
  return groups;
}

/**
 * What a Spotlight can show, for the picker's step and the box's change popover: Playlists or Albums, a
 * filter, and one row each. Empty playlists are listed and can be picked. Albums lists the most recently
 * added until something is typed, then searches them all for a capped list of matches; singles are never offered. The current target
 * reads Showing. A pick hands back the config that points at the row.
 */
export function SpotlightList({
  current,
  onPick,
  bodyClassName,
}: {
  current: SpotlightConfig | null;
  onPick: (config: SpotlightConfig) => void;
  bodyClassName: string;
}) {
  const t = useT();
  const [tab, setTab] = useState<SpotlightKind>(current?.kind ?? "playlist");
  const [filter, setFilter] = useState("");
  const field = useRef<HTMLInputElement | null>(null);
  useEffect(() => field.current?.focus(), []);

  const playlists = usePlaylistsStore(useShallow((s) => s.playlists));
  const slots = usePlaylistsStore(useShallow((s) => s.tracks));
  const entries = usePlaylistsStore(useShallow((s) => s.albumEntries));
  const albums = useOrganizeStore(useShallow((s) => s.org.albums));
  const membership = useMembership();
  const orgReady = useOrgReady();
  const untitledPlaylist = t((d) => d.playlists.untitled);
  const untitledAlbum = t((d) => d.albums.untitled);

  // Each playlist's track count and present length, read the way the Playlists page reads them.
  const sizes = useMemo(() => {
    const members = groupMembers(membership);
    const slotsOf = byPlaylist<PlaylistTrackRow>(slots);
    const entriesOf = byPlaylist<PlaylistAlbumEntryRow>(entries);
    return new Map(
      playlists.map((p) => {
        const expansion = expandPlaylist(slotsOf.get(p.id) ?? [], entriesOf.get(p.id) ?? [], members, { orgReady });
        return [p.id, { count: expansion.count ?? p.track_count, secs: expansionSeconds(expansion) }] as const;
      }),
    );
  }, [playlists, slots, entries, membership, orgReady]);

  const q = searchFold(filter.trim());
  const allAlbums = useMemo(() => recentAlbums(albums), [albums]);
  const shownPlaylists = useMemo(
    () => playlists.filter((p) => !q || searchFold(p.name ?? untitledPlaylist).includes(q)),
    [playlists, q, untitledPlaylist],
  );
  const listedAlbums = useMemo(() => shownAlbums(allAlbums, q, untitledAlbum), [allAlbums, q, untitledAlbum]);

  const showing = <span className={list.tag}>{t((d) => d.home.spotlight.showing)}</span>;
  const playlistRows = shownPlaylists.map((p) => {
    const size = sizes.get(p.id);
    const empty = !size || size.count === 0;
    const config = playlistConfig(p, untitledPlaylist);
    const line = empty
      ? t((d) => d.home.spotlight.noTracks)
      : [t((d) => d.home.item.tracks, { n: size.count }), ...(size.secs ? [formatTotalLength(size.secs, t)] : [])].join(
          DOT,
        );
    return (
      <button key={p.id} type="button" className={`${list.row} ${styles.pick}`} onClick={() => onPick(config)}>
        <PlaylistThumb playlistId={p.id} />
        <span className={list.text}>
          <span className={list.name}>{config.name}</span>
          <span className={list.meta}>{line}</span>
        </span>
        {sameTarget(current, config) ? (
          showing
        ) : empty ? (
          <span className={list.tag}>{t((d) => d.home.spotlight.empty)}</span>
        ) : null}
      </button>
    );
  });
  const albumRows = listedAlbums.map((a) => {
    const config = albumConfig(a, untitledAlbum);
    const line = [a.album_artist, a.year != null ? String(a.year) : null].filter(Boolean).join(DOT);
    return (
      <button key={a.id} type="button" className={`${list.row} ${styles.pick}`} onClick={() => onPick(config)}>
        <AlbumThumb id={a.id} />
        <span className={list.text}>
          <span className={list.name}>{config.name}</span>
          <span className={list.meta}>{line}</span>
        </span>
        {sameTarget(current, config) ? showing : null}
      </button>
    );
  });

  const albumsTab = tab === "album";
  const rows = albumsTab ? albumRows : playlistRows;
  const typed = filter.trim();

  return (
    <>
      <div className={list.scope}>
        <SegmentedControl<SpotlightKind>
          small
          label={t((d) => d.home.spotlightLabel)}
          value={tab}
          onChange={setTab}
          segments={[
            { value: "playlist", label: t((d) => d.home.spotlight.playlists) },
            { value: "album", label: t((d) => d.home.spotlight.albums) },
          ]}
        />
      </div>
      <label className={list.search}>
        <Search size={15} strokeWidth={2} aria-hidden="true" />
        <input
          ref={field}
          type="text"
          value={filter}
          placeholder={t((d) => (albumsTab ? d.home.spotlight.filterAlbums : d.home.spotlight.filterPlaylists))}
          aria-label={t((d) => d.home.spotlight.filter)}
          onChange={(event) => setFilter(event.target.value)}
        />
      </label>
      <div className={bodyClassName}>
        {albumsTab && !typed && allAlbums.length > 0 ? (
          <p className={styles.hint}>
            {t((d) => d.home.spotlight.albumsHint, { n: listedAlbums.length, total: allAlbums.length })}
          </p>
        ) : null}
        {rows.length > 0 ? (
          <div className={list.list}>{rows}</div>
        ) : typed ? (
          <div className={list.none}>
            <b>
              {t((d) => (albumsTab ? d.home.spotlight.noAlbumMatch : d.home.spotlight.noPlaylistMatch), { q: typed })}
            </b>
            <span>{t((d) => (albumsTab ? d.home.spotlight.noAlbumLine : d.home.spotlight.noPlaylistLine))}</span>
          </div>
        ) : null}
      </div>
    </>
  );
}
