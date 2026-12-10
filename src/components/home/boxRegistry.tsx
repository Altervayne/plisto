/*
 * The Home box registry: each box type wired to the component that reads its own query and renders a
 * stat or preview shape. The catalog holds the sizes and mode membership; this holds the components, so
 * a new box type is one catalog entry plus one entry here - the grid places whatever the seed names and
 * never learns a box's data. Every box takes the shared nav callback and routes to its own destination.
 */

// -- Framework Imports --
import { useMemo } from "react";

// -- Icon Imports --
import { Heart } from "lucide-react";

// -- Component Imports --
import { StatBox } from "./StatBox";
import { ItemsBox } from "./items/ItemsBox";
import { SuggestionBox } from "./SuggestionBox";
import { FavouritesBox as FavouritesBoxView } from "./FavouritesBox";
import { PinnedBox } from "./pinned/PinnedBox";
import { SpinBox } from "./spin/SpinBox";
import { SpotlightBox } from "./spotlight/SpotlightBox";
import { OnThisDayBox } from "./onThisDay/OnThisDayBox";
import { YearBox } from "./year/YearBox";
import { TagAlbumsLead } from "../organize/albumsFromTags/TagAlbumsLead";
import { useLibraryTagReview } from "../organize/albumsFromTags/useLibraryTagReview";

// -- Unit Imports --
import {
  countMissingMetadata,
  dominantArtist,
  pickPlayNext,
  recentlyAddedTracks,
  tracksByArtist,
} from "./homeSuggestions";
import { resolveFacet } from "../tracks/trackFacets";
import { noLyricsCount } from "../../state/lyrics/listModel";
import { DOT, trackItem } from "./items/homeItem";
import { drawnLayout } from "./items/itemFit";
import { playedAgoLine, playsLine, rediscoverLine } from "./items/playLines";
import { addedText } from "../../i18n/playedText";
import { applySort } from "../tracks/trackSort";

// -- Hook Imports --
import { useDelayedFlag } from "../../hooks/useDelayedFlag";
import { useItemActions } from "./items/useItemActions";

// -- State Imports --
import { useNeedsCoverCount } from "../../state/covers/store";
import { useAlbumIndex, useAlbumTracks, useMembership, useUnsortedCount, useUnsortedTracks } from "../../state/organize/store";
import { useTagEntry } from "../../state/organize/tagProposals";
import {
  useMostPlayed,
  usePlayStats,
  useRecentlyPlayed,
  useRediscover,
} from "../../state/player/playHistory";
import { useOrgStatus } from "../../state/projectionStatus";
import { openLyrics, useSetFavouritesOpen, useSetHistoryLens } from "../../state/shell/store";
import { useFavourites } from "../../state/ratings/favourites";
import {
  useSetLibraryFacets,
  useSetLibraryMissingMetadata,
  useSetLibrarySort,
  useTracks,
} from "../../state/store";

// -- Type Imports --
import type { BoxConfig, BoxSeed, BoxType } from "./boxCatalog";
import type { HomeItem } from "./items/homeItem";
import type { NavTarget } from "../shell/navVisibility";
import type { TrackRow } from "../../types";
import type { ReactNode } from "react";

// -- i18n Imports --
import { useLocale, useT } from "../../i18n";

/** How many rows a list box asks for: what the largest footprint fits on a wide window. The box shows
 *  only as many as its measured body fits. */
const PREVIEW_LIMIT = 32;

/** How many recent plays Play next skips when it picks a continuation. */
const PLAY_NEXT_WINDOW = 12;

/** How deep into the recent plays the more-from-artist signal reads, so an album's worth of one artist
 *  wins it over a scattering of others. */
const RECENT_ARTIST_WINDOW = 24;

/** How long the albums may stay unloaded before the Unsorted preview says so; a normal launch never shows it. */
const NOTE_DELAY_MS = 400;

/** The props every box takes: the one nav path the whole landing shares, the placed box it draws (its
 *  instance id, size, layout and config), the writer for that box's config, and its removal from the
 *  layout. configure and remove answer user actions only, never an effect: the drag and Arrange copies
 *  get a no-op. */
export interface HomeBoxProps {
  onNavigate: (target: NavTarget) => void;
  box: BoxSeed;
  configure: (config: BoxConfig) => void;
  remove: () => void;
  /** The picker's inert copy: it draws as the box would but keeps nothing it draws. */
  preview?: boolean;
}

/** Library tracks as Home items, their albums resolved the way the walls read them. */
function useTrackItems(rows: TrackRow[]): HomeItem[] {
  const albumIndex = useAlbumIndex();
  return useMemo(() => rows.map((row) => trackItem(row, albumIndex)), [rows, albumIndex]);
}

/** The layout a list box draws: its saved one, else Feature. */
function listLayout(box: BoxSeed) {
  return drawnLayout(box.type, box.layout) ?? "feature";
}

function MissingCoversBox({ onNavigate }: HomeBoxProps) {
  const t = useT();
  const count = useNeedsCoverCount();
  return (
    <StatBox
      label={t((d) => d.home.missingCoversLabel)}
      count={count}
      verb={t((d) => d.home.missingCoversVerb)}
      settled={t((d) => d.home.missingCoversSettled)}
      onClick={() => onNavigate("covers")}
    />
  );
}

function UnsortedStatBox({ onNavigate }: HomeBoxProps) {
  const t = useT();
  const ready = useOrgStatus() === "ready";
  const count = useUnsortedCount();
  return (
    <StatBox
      label={t((d) => d.home.unsortedLabel)}
      count={ready ? count : null}
      verb={t((d) => d.home.unsortedVerb)}
      settled={t((d) => d.home.unsortedSettled)}
      onClick={() => onNavigate("unsorted")}
    />
  );
}

function UnsortedPreviewBox({ onNavigate, box }: HomeBoxProps) {
  const t = useT();
  const ready = useOrgStatus() === "ready";
  const unsorted = useUnsortedTracks();
  // Not ready, every track reads as loose: show no false pile and no all-clear. A wait long enough to
  // notice says the albums are still loading.
  const rows = useMemo(() => (ready ? unsorted.slice(0, PREVIEW_LIMIT) : []), [ready, unsorted]);
  const items = useTrackItems(rows);
  const waiting = useDelayedFlag(!ready, NOTE_DELAY_MS);
  const pendingNote = waiting ? t((d) => d.projections.finderNote) : "";
  const entry = useTagEntry();
  // The box owns the review sheet, so its receipt outlasts the lead line once the proposals are filed.
  const review = useLibraryTagReview(() => onNavigate({ segment: "albums" }));
  return (
    <>
      <ItemsBox
        label={t((d) => d.home.unsortedLabel)}
        items={items}
        layout={listLayout(box)}
        size={box.size}
        invite={ready ? t((d) => d.home.unsortedInvite) : pendingNote}
        seeAllLabel={t((d) => d.home.seeAll)}
        onSeeAll={() => onNavigate("unsorted")}
        onNavigate={onNavigate}
        lead={
          entry ? (
            <TagAlbumsLead albumCount={entry.summary.albumCount} onReview={review.open} />
          ) : undefined
        }
      />
      {review.sheet}
    </>
  );
}

function RecentlyPlayedBox({ onNavigate, box }: HomeBoxProps) {
  const t = useT();
  const items = useTrackItems(useRecentlyPlayed(PREVIEW_LIMIT));
  const stats = usePlayStats();
  const setHistoryLens = useSetHistoryLens();
  const now = Date.now();
  const ago = (item: HomeItem) => {
    const stat = stats.get(item.id);
    return stat ? playedAgoLine(stat, t, now) : null;
  };
  return (
    <ItemsBox
      label={t((d) => d.home.recentlyPlayedLabel)}
      items={items}
      layout={listLayout(box)}
      size={box.size}
      onNavigate={onNavigate}
      context={(item) => ago(item) ?? undefined}
      extra={ago}
      invite={t((d) => d.home.playInvite)}
      seeAllLabel={t((d) => d.home.seeAll)}
      // See-all lands on History under the matching lens; set it before the nav so the destination
      // seeds onto it.
      onSeeAll={() => {
        setHistoryLens("recent");
        onNavigate("history");
      }}
    />
  );
}

function MostPlayedBox({ onNavigate, box }: HomeBoxProps) {
  const t = useT();
  const items = useTrackItems(useMostPlayed(PREVIEW_LIMIT));
  const stats = usePlayStats();
  const setHistoryLens = useSetHistoryLens();
  const plays = (item: HomeItem) => {
    const stat = stats.get(item.id);
    return stat ? playsLine(stat, t) : null;
  };
  return (
    <ItemsBox
      label={t((d) => d.home.mostPlayedLabel)}
      items={items}
      layout={listLayout(box)}
      size={box.size}
      onNavigate={onNavigate}
      context={(item) => plays(item) ?? undefined}
      extra={plays}
      invite={t((d) => d.home.playInvite)}
      seeAllLabel={t((d) => d.home.seeAll)}
      onSeeAll={() => {
        setHistoryLens("most");
        onNavigate("history");
      }}
    />
  );
}

function RediscoverBox({ onNavigate, box }: HomeBoxProps) {
  const t = useT();
  const locale = useLocale();
  const read = useRediscover(PREVIEW_LIMIT);
  const items = useTrackItems(read.rows);
  const setHistoryLens = useSetHistoryLens();
  const now = Date.now();
  const line = (item: HomeItem) => {
    const stat = read.stats.get(item.id);
    return stat ? rediscoverLine(stat, t, locale, now) : null;
  };
  return (
    <ItemsBox
      label={t((d) => d.home.rediscoverLabel)}
      items={items}
      layout={listLayout(box)}
      size={box.size}
      onNavigate={onNavigate}
      context={(item) => line(item) ?? undefined}
      extra={line}
      badge={(item) => {
        const stat = read.stats.get(item.id);
        return stat ? playsLine(stat, t) : null;
      }}
      note={line}
      // A read still pending says nothing: the invite is for an answered, empty history.
      invite={read.resolved ? t((d) => d.home.rediscover.invite) : ""}
      seeAllLabel={t((d) => d.home.seeAll)}
      onSeeAll={() => {
        setHistoryLens("most");
        onNavigate("history");
      }}
    />
  );
}

function RecentlyAddedBox({ onNavigate, box }: HomeBoxProps) {
  const t = useT();
  const locale = useLocale();
  const tracks = useTracks();
  const rows = useMemo(() => recentlyAddedTracks(tracks, PREVIEW_LIMIT), [tracks]);
  const items = useTrackItems(rows);
  const setSort = useSetLibrarySort();
  const added = new Map(rows.map((row) => [row.id, row.added_at] as const));
  const now = Date.now();
  const line = (item: HomeItem) => {
    const at = added.get(item.id);
    return at == null ? null : addedText(t, locale, at, now);
  };
  return (
    <ItemsBox
      label={t((d) => d.home.recentlyAddedLabel)}
      items={items}
      layout={listLayout(box)}
      size={box.size}
      onNavigate={onNavigate}
      context={(item) => [line(item), item.album].filter(Boolean).join(DOT) || undefined}
      extra={line}
      note={line}
      invite={t((d) => d.home.recentlyAdded.invite)}
      seeAllLabel={t((d) => d.home.seeAll)}
      // See all lands on All Tracks, newest additions first.
      onSeeAll={() => {
        setSort(applySort("added", true));
        onNavigate({ segment: "tracks" });
      }}
    />
  );
}

function MissingMetadataBox({ onNavigate }: HomeBoxProps) {
  const t = useT();
  const ready = useOrgStatus() === "ready";
  const count = countMissingMetadata(useTracks(), useAlbumIndex());
  const setMissingMetadata = useSetLibraryMissingMetadata();
  return (
    <StatBox
      label={t((d) => d.home.missingMetaLabel)}
      count={ready ? count : null}
      verb={t((d) => d.home.missingMetaVerb)}
      settled={t((d) => d.home.missingMetaSettled)}
      // Land on All Tracks already narrowed to these tracks, the chip naming why.
      onClick={() => {
        setMissingMetadata(true);
        onNavigate({ segment: "tracks" });
      }}
    />
  );
}

function LyricsMissingBox(_: HomeBoxProps) {
  const t = useT();
  const tracks = useTracks();
  // The same count the workspace's No lyrics chip shows; null until the index has read every track.
  const count = useMemo(() => noLyricsCount(tracks.map((row) => row.lyrics ?? null)), [tracks]);
  return (
    <StatBox
      label={t((d) => d.home.lyricsMissingLabel)}
      count={count}
      verb={t((d) => d.home.lyricsMissingVerb)}
      settled={t((d) => d.home.lyricsMissingSettled)}
      calm
      // The door lands on Lyrics with the chip on, and asks first when a draft holds unsaved edits.
      onClick={() => openLyrics(null, "none")}
    />
  );
}

function PlayNextBox({ onNavigate }: HomeBoxProps) {
  const t = useT();
  const tracks = useTracks();
  const recent = useRecentlyPlayed(PLAY_NEXT_WINDOW);
  const seed = recent[0] ?? null;
  // Locate the seed's album so the album-next branch can walk it; -1 stands in when the seed is loose,
  // which yields no membership rows.
  const membership = useMembership();
  const albumId = seed ? membership.find((r) => r.track_id === seed.id)?.album_id : undefined;
  const albumTracks = useAlbumTracks(albumId ?? -1);
  const albumIndex = useAlbumIndex();
  const actions = useItemActions(onNavigate);

  const suggestion = useMemo(() => {
    if (!seed) return null;
    const byId = new Map(tracks.map((row) => [row.id, row] as const));
    const seedAlbumTracks = albumTracks
      .map((r) => byId.get(r.track_id))
      .filter((row): row is TrackRow => row != null);
    const artist = resolveFacet(seed, "artist");
    const artistTracks = artist ? tracksByArtist(tracks, artist, tracks.length, [seed.id]) : [];
    return pickPlayNext(seed, seedAlbumTracks, artistTracks, recent.map((r) => r.id), albumIndex);
  }, [seed, tracks, albumTracks, recent, albumIndex]);

  // The why-line: the album continuation or the artist fallback, each named. An empty name yields no
  // line rather than a bare "Next in".
  const reason = suggestion?.reason;
  const context =
    reason?.kind === "album" && reason.album
      ? t((d) => d.home.playNextInAlbum, { album: reason.album })
      : reason?.kind === "artist" && reason.artist
        ? t((d) => d.home.playNextFromArtist, { artist: reason.artist })
        : undefined;

  return (
    <SuggestionBox
      label={t((d) => d.home.playNextLabel)}
      item={suggestion ? trackItem(suggestion.track, albumIndex) : null}
      context={context}
      invite={t((d) => d.home.playNextInvite)}
      // Play next only plays: with the player off its cover rests static.
      onActivate={actions.plays ? actions.activate : undefined}
    />
  );
}

function MoreFromArtistBox({ onNavigate, box }: HomeBoxProps) {
  const t = useT();
  const tracks = useTracks();
  // The artist the user has been playing, not the one holding the single most-played track - so a full
  // album of a new artist actually moves this box off an old favorite.
  const artist = dominantArtist(useRecentlyPlayed(RECENT_ARTIST_WINDOW));
  const setFacets = useSetLibraryFacets();

  const rows = useMemo(
    () => (artist ? tracksByArtist(tracks, artist, PREVIEW_LIMIT) : []),
    [tracks, artist],
  );
  const items = useTrackItems(rows);

  return (
    <ItemsBox
      label={artist ? t((d) => d.home.moreFromArtistNamed, { artist }) : t((d) => d.home.moreFromArtistLabel)}
      items={items}
      layout={listLayout(box)}
      size={box.size}
      onNavigate={onNavigate}
      invite={t((d) => d.home.moreFromArtistInvite)}
      seeAllLabel={artist ? t((d) => d.home.seeAll) : undefined}
      onSeeAll={
        artist
          ? () => {
              setFacets([{ facet: "artist", value: artist }]);
              onNavigate({ segment: "tracks" });
            }
          : undefined
      }
    />
  );
}

function FavouritesBox({ onNavigate, box }: HomeBoxProps) {
  const t = useT();
  const favourites = useFavourites();
  const setFavouritesOpen = useSetFavouritesOpen();
  const latest = useMemo(() => favourites.slice(0, PREVIEW_LIMIT), [favourites]);
  const items = useTrackItems(latest);
  const layout = drawnLayout(box.type, box.layout);
  // See all lands on Playlists with the Favourites list open; set it before the nav so the list shows.
  const onSeeAll = () => {
    setFavouritesOpen(true);
    onNavigate("playlists");
  };
  // Until a layout is picked the box keeps its own mosaic look.
  if (!layout) return <FavouritesBoxView favourites={favourites} onSeeAll={onSeeAll} />;
  return (
    <ItemsBox
      label={t((d) => d.home.favouritesLabel)}
      icon={<Heart size={12} strokeWidth={2} aria-hidden="true" />}
      items={items}
      layout={layout}
      size={box.size}
      onNavigate={onNavigate}
      invite={t((d) => d.home.favouritesInvite)}
      seeAllLabel={t((d) => d.home.seeAll)}
      onSeeAll={onSeeAll}
    />
  );
}

/** Each box type's component. The single point to extend alongside its catalog entry. */
export const BOX_COMPONENTS: Record<BoxType, (props: HomeBoxProps) => ReactNode> = {
  missingCovers: MissingCoversBox,
  unsortedStat: UnsortedStatBox,
  unsortedPreview: UnsortedPreviewBox,
  recentlyPlayed: RecentlyPlayedBox,
  mostPlayed: MostPlayedBox,
  rediscover: RediscoverBox,
  recentlyAdded: RecentlyAddedBox,
  missingMetadata: MissingMetadataBox,
  lyricsMissing: LyricsMissingBox,
  playNext: PlayNextBox,
  moreFromArtist: MoreFromArtistBox,
  favourites: FavouritesBox,
  pinned: PinnedBox,
  spin: SpinBox,
  spotlight: SpotlightBox,
  yearReview: YearBox,
  onThisDay: OnThisDayBox,
};
