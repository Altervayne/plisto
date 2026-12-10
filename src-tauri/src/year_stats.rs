/*
 * The year review's figures, computed from the rows the year read hands in. Pure: every local-time
 * figure works on local wall-clock seconds the SQL already converted, so nothing here reads a clock or a
 * time zone. A play's heard time is its recorded `listened_secs` clamped to the track's length and to
 * its own start-to-end span, or, for a play logged before heard time was recorded, the whole track when
 * it completed and half of it when not.
 */

// -- Library Imports --
use std::collections::{BTreeMap, HashMap, HashSet};

// -- Local Imports --
use crate::dto::{
    LocalDay, YearAlbumPlays, YearDecade, YearFirstAdded, YearFirstPlay, YearKaraoke, YearMonth,
    YearNight, YearRediscovered, YearRepeat, YearReview, YearSession, YearSince, YearSinceKind,
    YearTopAlbum, YearTrackPlays, YearVisualizer, YearWeek,
};

#[cfg(test)]
mod tests;

const DAY_SECS: i64 = 86_400;
/// A silence this long or longer ends a listening session.
pub const SESSION_GAP_SECS: i64 = 30 * 60;
/// A night's window: from 18:00 to 06:00 the next morning, local time.
const NIGHT_FROM_SECS: i64 = 18 * 3600;
const NIGHT_TO_SECS: i64 = 30 * 3600;
/// The shortest session that counts as a marathon.
pub const MARATHON_SECS: i64 = 4 * 3600;
/// The silence an album must break to count as rediscovered, and the plays it needs from then on.
pub const REDISCOVER_GAP_SECS: i64 = 182 * DAY_SECS;
pub const REDISCOVER_MIN_PLAYS: i64 = 5;
/// The longest list of top tracks returned, enough to queue the year.
const TOP_TRACKS: usize = 100;
/// The cap on a recorded heard time when neither the track's length nor the listen's start is known.
const MAX_PLAY_SECS: i64 = 6 * 3600;

/// One play of the year as the read returns it. `local_played` and `local_started` are the same
/// instants as wall-clock seconds in the local time they were recorded under.
#[derive(Debug, Clone, Default)]
pub struct YearPlay {
    pub track_id: i64,
    pub album_id: Option<i64>,
    pub played_at: i64,
    pub local_played: i64,
    pub started_at: Option<i64>,
    pub local_started: Option<i64>,
    pub listened_secs: Option<i64>,
    pub completed: bool,
    pub visualizer_kind: Option<String>,
    pub karaoke_secs: Option<i64>,
}

/// What the review needs of a played track: its length and resolved year.
#[derive(Debug, Clone, Copy, Default)]
pub struct TrackFacts {
    pub duration_secs: Option<f64>,
    pub year: Option<i64>,
}

/// An album filed in the year, with its filing time as local wall-clock seconds.
#[derive(Debug, Clone, Copy)]
pub struct AddedAlbum {
    pub album_id: i64,
    pub created_at: i64,
    pub local_created: i64,
}

/// Everything the figures are computed from. The year runs over `[year_start, year_end)`; `plays` are
/// the year's plays in `played_at` order; `last_before` maps each album played in the year to its
/// latest play before the year; `resets` are the whole-log resets inside the year; `added` are the
/// albums filed in the year.
#[derive(Debug, Clone, Default)]
pub struct YearInput {
    pub year: i32,
    pub year_start: i64,
    pub year_end: i64,
    pub plays: Vec<YearPlay>,
    pub tracks: HashMap<i64, TrackFacts>,
    pub album_members: HashMap<i64, i64>,
    pub last_before: HashMap<i64, i64>,
    pub log_start: Option<i64>,
    pub resets: Vec<i64>,
    pub hearts: i64,
    pub stars: [i64; 5],
    pub albums_total: i64,
    pub added: Vec<AddedAlbum>,
}

/// Computes every figure of the year.
pub fn year_review(input: &YearInput) -> YearReview {
    let plays = &input.plays;
    let heard: Vec<(i64, bool)> = plays
        .iter()
        .map(|p| heard_secs(p, input.tracks.get(&p.track_id)))
        .collect();

    let (months, album_months) = months(input);
    let hours = hours(plays);
    let (decades, untagged_plays) = decades(input);
    let albums = album_plays(&album_months);
    let spans = spans(input, &heard);
    let sessions = sessions(&spans);

    YearReview {
        year: input.year,
        plays: plays.len() as i64,
        since: since(input),
        log_start: input.log_start,
        resets: input.resets.clone(),
        first_play: plays.first().map(|p| YearFirstPlay {
            track_id: p.track_id,
            at: p.started_at.unwrap_or(p.played_at),
        }),
        listened_secs: heard.iter().map(|h| h.0).sum(),
        listened_exact: !heard.is_empty() && heard.iter().all(|h| h.1),
        months,
        busiest_week: busiest_week(plays),
        peak_hour: pick_hour(&hours, |a, b| a > b),
        quiet_hour: pick_hour(&hours, |a, b| a < b),
        hours,
        decades,
        untagged_plays,
        top_album: top_album(input),
        on_repeat: on_repeat(plays),
        longest_night: longest_night(&sessions),
        marathon: marathon(&sessions),
        hearts: input.hearts,
        stars: input.stars.to_vec(),
        first_added: first_added(&input.added),
        albums_added: input.added.len() as i64,
        rediscovered: rediscovered(input),
        albums_total: input.albums_total,
        albums_played: albums.len() as i64,
        visualizers: visualizers(plays, &heard),
        karaoke: karaoke(plays, &heard),
        albums,
        top_tracks: top_tracks(plays),
    }
}

/// A play's heard seconds and whether they were recorded rather than estimated.
pub fn heard_secs(play: &YearPlay, facts: Option<&TrackFacts>) -> (i64, bool) {
    let length = facts
        .and_then(|f| f.duration_secs)
        .filter(|d| d.is_finite() && *d > 0.0)
        .map(|d| d.ceil() as i64);
    match play.listened_secs {
        Some(listened) => {
            let span = play.started_at.map(|s| (play.played_at - s).max(0));
            let cap = match (length, span) {
                (Some(l), Some(s)) => l.min(s),
                (Some(l), None) => l,
                (None, Some(s)) => s,
                (None, None) => MAX_PLAY_SECS,
            };
            (listened.clamp(0, cap), true)
        }
        None => {
            let full = length.unwrap_or(0);
            (if play.completed { full } else { full / 2 }, false)
        }
    }
}

/// The local calendar day of local wall-clock seconds.
pub fn local_day(local_secs: i64) -> LocalDay {
    civil(local_secs.div_euclid(DAY_SECS))
}

// The calendar date of a day count from 1970-01-01, proleptic Gregorian.
fn civil(days: i64) -> LocalDay {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let month = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let year = (yoe + era * 400 + i64::from(month <= 2)) as i32;
    LocalDay { year, month, day }
}

fn since(input: &YearInput) -> YearSince {
    if let Some(&at) = input.resets.last() {
        return YearSince {
            kind: YearSinceKind::Reset,
            at,
        };
    }
    match input.log_start {
        Some(at) if at > input.year_start && at < input.year_end => YearSince {
            kind: YearSinceKind::First,
            at,
        },
        _ => YearSince {
            kind: YearSinceKind::Year,
            at: input.year_start,
        },
    }
}

// The month of the year (0 to 11) a play counts in, held to the year when its local time lands
// across the boundary.
fn month_index(year: i32, local_secs: i64) -> usize {
    let day = local_day(local_secs);
    match day.year.cmp(&year) {
        std::cmp::Ordering::Less => 0,
        std::cmp::Ordering::Greater => 11,
        std::cmp::Ordering::Equal => (day.month - 1) as usize,
    }
}

// Twelve months with each one's top album, and per album its plays per month.
fn months(input: &YearInput) -> (Vec<YearMonth>, BTreeMap<i64, [i64; 12]>) {
    let mut counts = [0i64; 12];
    let mut per_month: Vec<HashMap<i64, i64>> = vec![HashMap::new(); 12];
    let mut album_months: BTreeMap<i64, [i64; 12]> = BTreeMap::new();
    for play in &input.plays {
        let m = month_index(input.year, play.local_played);
        counts[m] += 1;
        if let Some(album) = play.album_id {
            *per_month[m].entry(album).or_default() += 1;
            album_months.entry(album).or_insert([0; 12])[m] += 1;
        }
    }
    let months = counts
        .iter()
        .zip(&per_month)
        .map(|(&plays, albums)| YearMonth {
            plays,
            album_id: top_count(albums).map(|(id, _)| id),
        })
        .collect();
    (months, album_months)
}

// The key with the highest count, the lowest key on a tie.
fn top_count(counts: &HashMap<i64, i64>) -> Option<(i64, i64)> {
    counts
        .iter()
        .map(|(&k, &n)| (k, n))
        .max_by(|a, b| a.1.cmp(&b.1).then(b.0.cmp(&a.0)))
}

fn busiest_week(plays: &[YearPlay]) -> Option<YearWeek> {
    let mut weeks: BTreeMap<i64, i64> = BTreeMap::new();
    for play in plays {
        let day = play.local_played.div_euclid(DAY_SECS);
        // 1970-01-01 was a Thursday: day 0 sits three days past a Monday.
        let monday = day - (day + 3).rem_euclid(7);
        *weeks.entry(monday).or_default() += 1;
    }
    let (&monday, &plays) = weeks
        .iter()
        .max_by(|a, b| a.1.cmp(b.1).then(b.0.cmp(a.0)))?;
    Some(YearWeek {
        start: civil(monday),
        plays,
    })
}

// Plays per local hour, by the hour a listen began when that is recorded, else when it counted.
fn hours(plays: &[YearPlay]) -> Vec<i64> {
    let mut hours = vec![0i64; 24];
    for play in plays {
        let at = play.local_started.unwrap_or(play.local_played);
        hours[(at.rem_euclid(DAY_SECS) / 3600) as usize] += 1;
    }
    hours
}

// The first hour that beats every other under `better`, None when no hour has a play.
fn pick_hour(hours: &[i64], better: impl Fn(i64, i64) -> bool) -> Option<u32> {
    if hours.iter().all(|&n| n == 0) {
        return None;
    }
    let mut best = 0;
    for (h, &n) in hours.iter().enumerate() {
        if better(n, hours[best]) {
            best = h;
        }
    }
    Some(best as u32)
}

fn decades(input: &YearInput) -> (Vec<YearDecade>, i64) {
    let mut decades: BTreeMap<i32, i64> = BTreeMap::new();
    let mut untagged = 0;
    for play in &input.plays {
        match input
            .tracks
            .get(&play.track_id)
            .and_then(|f| f.year)
            .filter(|y| *y > 0)
        {
            Some(year) => *decades.entry((year / 10 * 10) as i32).or_default() += 1,
            None => untagged += 1,
        }
    }
    let mut list: Vec<YearDecade> = decades
        .into_iter()
        .map(|(decade, plays)| YearDecade { decade, plays })
        .collect();
    list.sort_by(|a, b| b.plays.cmp(&a.plays).then(b.decade.cmp(&a.decade)));
    (list, untagged)
}

fn top_album(input: &YearInput) -> Option<YearTopAlbum> {
    let mut counts: HashMap<i64, i64> = HashMap::new();
    for play in &input.plays {
        if let Some(album) = play.album_id {
            *counts.entry(album).or_default() += 1;
        }
    }
    let (album_id, plays) = top_count(&counts)?;
    let mut per_track: HashMap<i64, i64> = HashMap::new();
    for play in input.plays.iter().filter(|p| p.album_id == Some(album_id)) {
        *per_track.entry(play.track_id).or_default() += 1;
    }
    let members = input
        .album_members
        .get(&album_id)
        .copied()
        .unwrap_or(per_track.len() as i64);
    let members_played = per_track.len() as i64;
    let min_member_plays = if members_played >= members {
        per_track.values().copied().min().unwrap_or(0)
    } else {
        0
    };
    Some(YearTopAlbum {
        album_id,
        plays,
        members,
        members_played,
        min_member_plays,
    })
}

fn on_repeat(plays: &[YearPlay]) -> Option<YearRepeat> {
    let mut counts: HashMap<i64, i64> = HashMap::new();
    for play in plays {
        *counts.entry(play.track_id).or_default() += 1;
    }
    let (track_id, count) = top_count(&counts)?;
    let mut days: BTreeMap<i64, i64> = BTreeMap::new();
    let mut album_id = None;
    for play in plays.iter().filter(|p| p.track_id == track_id) {
        *days
            .entry(play.local_played.div_euclid(DAY_SECS))
            .or_default() += 1;
        album_id = play.album_id;
    }
    let (&day, &best_day_plays) = days.iter().max_by(|a, b| a.1.cmp(b.1).then(b.0.cmp(a.0)))?;
    Some(YearRepeat {
        track_id,
        album_id,
        plays: count,
        best_day: civil(day),
        best_day_plays,
    })
}

// One play placed on the timeline: when it began and ended (unix seconds) and its local offset.
struct Span<'a> {
    play: &'a YearPlay,
    start: i64,
    end: i64,
    offset: i64,
    exact: bool,
}

// Every play placed on the timeline, in start order. A play with no recorded start is placed its
// estimated heard time before it counted.
fn spans<'a>(input: &'a YearInput, heard: &[(i64, bool)]) -> Vec<Span<'a>> {
    let mut spans: Vec<Span> = input
        .plays
        .iter()
        .zip(heard)
        .map(|(play, &(secs, exact))| Span {
            play,
            start: play.started_at.unwrap_or(play.played_at - secs),
            end: play.played_at,
            offset: play.local_played - play.played_at,
            exact: exact && play.started_at.is_some(),
        })
        .collect();
    spans.sort_by_key(|s| (s.start, s.end));
    spans
}

/// The listening sessions: a session runs from its first listen's start to its last listen's end, and a
/// silence of `SESSION_GAP_SECS` or more between two listens starts a new one.
fn sessions<'s, 'a>(spans: &'s [Span<'a>]) -> Vec<&'s [Span<'a>]> {
    let mut sessions = Vec::new();
    let mut i = 0;
    while i < spans.len() {
        let mut end = spans[i].end;
        let mut j = i + 1;
        while j < spans.len() && spans[j].start - end < SESSION_GAP_SECS {
            end = end.max(spans[j].end);
            j += 1;
        }
        sessions.push(&spans[i..j]);
        i = j;
    }
    sessions
}

// A session's start and end; its spans are in start order.
fn bounds(session: &[Span]) -> (i64, i64) {
    let end = session
        .iter()
        .map(|s| s.end)
        .max()
        .unwrap_or(session[0].start);
    (session[0].start, end)
}

// The album played most across some spans.
fn top_album_of<'a>(spans: impl Iterator<Item = &'a Span<'a>>) -> Option<i64> {
    let mut albums: HashMap<i64, i64> = HashMap::new();
    for s in spans {
        if let Some(album) = s.play.album_id {
            *albums.entry(album).or_default() += 1;
        }
    }
    top_count(&albums).map(|(id, _)| id)
}

/// The longest session of the year at any hour, when it lasts `MARATHON_SECS` or more; the earliest wins
/// a tie.
fn marathon(sessions: &[&[Span]]) -> Option<YearSession> {
    let session = sessions.iter().max_by(|a, b| {
        let (a_start, a_end) = bounds(a);
        let (b_start, b_end) = bounds(b);
        (a_end - a_start)
            .cmp(&(b_end - b_start))
            .then(b_start.cmp(&a_start))
    })?;
    let (start_at, end_at) = bounds(session);
    if end_at - start_at < MARATHON_SECS {
        return None;
    }
    Some(YearSession {
        start_at,
        end_at,
        tracks: session.len() as i64,
        album_id: top_album_of(session.iter()),
        estimated: session.iter().any(|s| !s.exact),
    })
}

/// The longest stretch of listening inside one night, 18:00 to 06:00. Each session is clipped to every
/// night it overlaps, and each clip is a candidate.
fn longest_night(sessions: &[&[Span]]) -> Option<YearNight> {
    let mut best: Option<YearNight> = None;
    for night in sessions.iter().flat_map(|session| night_clips(session)) {
        let longer = best
            .as_ref()
            .is_none_or(|b| night.end_at - night.start_at > b.end_at - b.start_at);
        if longer {
            best = Some(night);
        }
    }
    best
}

// The session clipped to each evening-to-morning window it overlaps: the plays inside the window, from
// the first one's start to the last one's end, held to the window's edges. An edge is local wall-clock
// time, turned back into unix seconds with the offset of the play that crosses it.
fn night_clips(session: &[Span]) -> Vec<YearNight> {
    let local = |s: &Span| (s.start + s.offset, s.end + s.offset);
    let (Some(first), Some(last)) = (
        session.iter().map(|s| local(s).0).min(),
        session.iter().map(|s| local(s).1).max(),
    ) else {
        return Vec::new();
    };
    let (session_start_at, session_end_at) = bounds(session);
    (first.div_euclid(DAY_SECS) - 1..=last.div_euclid(DAY_SECS))
        .filter_map(|day| {
            let from = day * DAY_SECS + NIGHT_FROM_SECS;
            let to = day * DAY_SECS + NIGHT_TO_SECS;
            let inside: Vec<&Span> = session
                .iter()
                .filter(|s| {
                    let (ls, le) = local(s);
                    ls < to && (le > from || (ls == le && ls >= from))
                })
                .collect();
            let head = inside.iter().min_by_key(|s| local(s).0)?;
            let tail = inside.iter().max_by_key(|s| local(s).1)?;
            let start_at = if local(head).0 < from {
                from - head.offset
            } else {
                head.start
            };
            let end_at = if local(tail).1 > to {
                to - tail.offset
            } else {
                tail.end
            };
            Some(YearNight {
                start_at,
                end_at,
                tracks: inside.len() as i64,
                album_id: top_album_of(inside.iter().copied()),
                estimated: inside.iter().any(|s| !s.exact),
                session_start_at,
                session_end_at,
                clipped: start_at > session_start_at || end_at < session_end_at,
            })
        })
        .collect()
}

fn first_added(added: &[AddedAlbum]) -> Option<YearFirstAdded> {
    let first = added.iter().min_by_key(|a| (a.created_at, a.album_id))?;
    let day = first.local_created.div_euclid(DAY_SECS);
    Some(YearFirstAdded {
        album_id: first.album_id,
        created_at: first.created_at,
        same_day: added
            .iter()
            .filter(|a| a.local_created.div_euclid(DAY_SECS) == day)
            .count() as i64,
    })
}

/// The album that broke the longest silence inside the year: a gap of `REDISCOVER_GAP_SECS` or more
/// since its previous play, the year's or the last one before it, followed by at least
/// `REDISCOVER_MIN_PLAYS` plays counting the one that ended it. A longer gap wins, then more plays.
fn rediscovered(input: &YearInput) -> Option<YearRediscovered> {
    let mut by_album: BTreeMap<i64, Vec<&YearPlay>> = BTreeMap::new();
    for play in &input.plays {
        if let Some(album) = play.album_id {
            by_album.entry(album).or_default().push(play);
        }
    }
    let mut best: Option<(i64, YearRediscovered)> = None;
    for (&album_id, plays) in &by_album {
        let mut previous = input.last_before.get(&album_id).copied();
        for (i, play) in plays.iter().enumerate() {
            let after = (plays.len() - i) as i64;
            if let Some(prev) = previous {
                let gap = play.played_at - prev;
                let better = best
                    .as_ref()
                    .is_none_or(|(g, r)| gap > *g || (gap == *g && after > r.plays_after));
                if gap >= REDISCOVER_GAP_SECS && after >= REDISCOVER_MIN_PLAYS && better {
                    let month = month_index(input.year, play.local_played);
                    let month_plays = plays
                        .iter()
                        .filter(|p| month_index(input.year, p.local_played) == month)
                        .count() as i64;
                    best = Some((
                        gap,
                        YearRediscovered {
                            album_id,
                            last_before: prev,
                            back_at: play.played_at,
                            plays_after: after,
                            month_plays,
                        },
                    ));
                }
            }
            previous = Some(play.played_at);
        }
    }
    best.map(|(_, r)| r)
}

fn visualizers(plays: &[YearPlay], heard: &[(i64, bool)]) -> Vec<YearVisualizer> {
    let mut kinds: HashMap<&str, (i64, i64)> = HashMap::new();
    for (play, &(secs, _)) in plays.iter().zip(heard) {
        if let Some(kind) = play.visualizer_kind.as_deref().filter(|k| !k.is_empty()) {
            let entry = kinds.entry(kind).or_default();
            entry.0 += 1;
            entry.1 += secs;
        }
    }
    let mut list: Vec<YearVisualizer> = kinds
        .into_iter()
        .map(|(kind, (plays, secs))| YearVisualizer {
            kind: kind.to_string(),
            plays,
            secs,
        })
        .collect();
    list.sort_by(|a, b| {
        b.secs
            .cmp(&a.secs)
            .then(b.plays.cmp(&a.plays))
            .then(a.kind.cmp(&b.kind))
    });
    list
}

// A play counts as sung along when the karaoke view showed for at least half of what was heard.
fn karaoke(plays: &[YearPlay], heard: &[(i64, bool)]) -> Option<YearKaraoke> {
    let mut count = 0;
    let mut secs = 0;
    let mut tracks = HashSet::new();
    for (play, &(heard, _)) in plays.iter().zip(heard) {
        let shown = play.karaoke_secs.unwrap_or(0).clamp(0, heard);
        if shown > 0 && shown * 2 >= heard {
            count += 1;
            secs += shown;
            tracks.insert(play.track_id);
        }
    }
    (count > 0).then(|| YearKaraoke {
        plays: count,
        tracks: tracks.len() as i64,
        secs,
    })
}

fn album_plays(album_months: &BTreeMap<i64, [i64; 12]>) -> Vec<YearAlbumPlays> {
    let mut list: Vec<YearAlbumPlays> = album_months
        .iter()
        .map(|(&album_id, months)| {
            let mut peak = 0;
            for m in 1..12 {
                if months[m] > months[peak] {
                    peak = m;
                }
            }
            YearAlbumPlays {
                album_id,
                plays: months.iter().sum(),
                peak_month: peak as u32 + 1,
                peak_month_plays: months[peak],
            }
        })
        .collect();
    list.sort_by(|a, b| b.plays.cmp(&a.plays).then(a.album_id.cmp(&b.album_id)));
    list
}

fn top_tracks(plays: &[YearPlay]) -> Vec<YearTrackPlays> {
    let mut counts: HashMap<i64, i64> = HashMap::new();
    for play in plays {
        *counts.entry(play.track_id).or_default() += 1;
    }
    let mut list: Vec<YearTrackPlays> = counts
        .into_iter()
        .map(|(track_id, plays)| YearTrackPlays { track_id, plays })
        .collect();
    list.sort_by(|a, b| b.plays.cmp(&a.plays).then(a.track_id.cmp(&b.track_id)));
    list.truncate(TOP_TRACKS);
    list
}
