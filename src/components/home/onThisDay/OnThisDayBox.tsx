// -- Framework Imports --
import { useMemo } from "react";

// -- Icon Imports --
import { Play } from "lucide-react";

// -- Component Imports --
import { ItemCover } from "../items/ItemCover";
import { QuietButton } from "../../common/QuietButton";

// -- Hook Imports --
import { useItemActions } from "../items/useItemActions";
import { useOnThisDay } from "./useOnThisDay";

// -- State Imports --
import { useAlbumIndex, useAlbumTracks } from "../../../state/organize/store";
import { useYearLookups } from "../../../state/year/useYearLookups";
import { dayMonth } from "../../../state/year/yearDates";
import { yearNow } from "../../../state/year/yearClock";

// -- Unit Imports --
import { albumItem, singleItem, trackItem } from "../items/homeItem";
import { dayLabel } from "./dayLabel";
import { dayWindow, localDayOf, onThisDayDate } from "./onThisDayDate";
import { onThisDayView, playStart } from "./onThisDayView";
import { formatClockTime } from "../../../lib/format";

// -- Type Imports --
import type { HomeBoxProps } from "../boxRegistry";
import type { HomeItem } from "../items/homeItem";
import type { OnThisDayView } from "./onThisDayView";

// -- i18n Imports --
import { useLocale, useT } from "../../../i18n";

// -- Style Imports --
import home from "../HomeBox.module.css";
import styles from "./OnThisDay.module.css";

/** The most track rows the 2x2 footprint lists. */
const ROWS_SHOWN = 8;

/** The album or single a view points at as an item, from the live library; null while it is unresolved. */
function useAlbumPlayItem(albumId: number | null): HomeItem | null {
  const t = useT();
  const lookups = useYearLookups();
  const members = useAlbumTracks(albumId ?? -1);
  const untitled = t((d) => d.albums.untitled);
  return useMemo(() => {
    const album = albumId == null ? undefined : lookups.album(albumId);
    if (!album) return null;
    const rows = members.flatMap((member) => lookups.track(member.track_id) ?? []);
    if (album.kind === "single") return rows[0] ? singleItem(album, rows[0]) : null;
    return albumItem(album, rows, untitled);
  }, [albumId, lookups, members, untitled]);
}

/**
 * What was played on this date a year ago, else the first album filed on it, else a line saying when the
 * box starts filling. At 2x2 it also lists that day's plays. Play starts the album from its first track.
 */
export function OnThisDayBox({ box, onNavigate }: HomeBoxProps) {
  const t = useT();
  const locale = useLocale();
  const actions = useItemActions(onNavigate);
  const albumIndex = useAlbumIndex();
  const lookups = useYearLookups();

  const now = yearNow();
  const day = onThisDayDate(now);
  const { from, to } = dayWindow(day);
  const data = useOnThisDay(from, to);
  const view: OnThisDayView | null = data ? onThisDayView(data, localDayOf(now)) : null;
  const item = useAlbumPlayItem(view && view.kind !== "empty" ? view.albumId : null);

  const label = <span className={home.label}>{t((d) => d.year.onThisDay.label)}</span>;
  if (!view) {
    return <div className={styles.box}><div className={styles.head}>{label}</div></div>;
  }

  if (view.kind === "empty") {
    const { since, startsOn } = view;
    const text =
      view.reason === "quiet"
        ? t((d) => d.year.onThisDay.emptyQuiet)
        : since && startsOn
          ? t((d) => d.year.onThisDay.emptyFilling, {
              since: dayLabel(since, locale, true),
              on: dayLabel(startsOn, locale, true),
            })
          : t((d) => d.year.onThisDay.emptyYoung);
    return (
      <div className={styles.box}>
        <div className={styles.head}>
          {label}
          <span className={styles.date}>{dayLabel(localDayOf(now), locale, false)}</span>
        </div>
        <p className={styles.empty}>{text}</p>
      </div>
    );
  }

  const played = view.kind === "played";
  const kicker = played
    ? t((d) => (view.evening ? d.year.onThisDay.tonight : d.year.onThisDay.today))
    : t((d) => d.year.onThisDay.filed);
  const line = played
    ? view.fromAt === view.toAt || view.plays.length === 1
      ? t((d) => d.year.onThisDay.playedOnce, { time: formatClockTime(view.fromAt) })
      : t((d) => d.year.onThisDay.playedMany, {
          n: view.plays.length,
          from: formatClockTime(view.fromAt),
          to: formatClockTime(view.toAt),
        })
    : t((d) => d.year.onThisDay.addedFirst, { n: view.sameDay, date: dayMonth(view.createdAt, locale) });
  const rows = played && box.size === "2x2" ? view.plays.slice(0, ROWS_SHOWN) : [];

  return (
    <div className={styles.box} data-size={box.size}>
      <div className={styles.head}>
        {label}
        <span className={styles.date}>{dayLabel(day, locale, true)}</span>
      </div>
      {item ? (
        <div className={styles.lead}>
          <span className={styles.cover}>
            <ItemCover item={item} variant="feature" disc={false} />
          </span>
          <div className={styles.caption}>
            <span className={styles.kicker}>{kicker}</span>
            <span className={styles.title}>{item.title}</span>
            {item.artist ? <span className={styles.artist}>{item.artist}</span> : null}
            <span className={styles.line}>{line}</span>
            <div className={styles.action}>
              <QuietButton onClick={() => actions.activate(item)} disabled={item.gone}>
                <Play size={12} strokeWidth={2.2} aria-hidden="true" />
                {t((d) => d.year.onThisDay.play)}
              </QuietButton>
            </div>
          </div>
        </div>
      ) : null}
      {rows.length > 0 ? (
        <ul className={styles.rows}>
          {rows.map((play, i) => {
            const track = lookups.track(play.track_id);
            const row = track ? trackItem(track, albumIndex) : null;
            return (
              <li key={`${play.track_id}-${i}`} className={styles.row}>
                <span className={styles.time}>{formatClockTime(playStart(play))}</span>
                <span className={styles.rowTitle}>{row?.title ?? ""}</span>
                <span className={styles.rowAlbum}>{row?.album ?? ""}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
