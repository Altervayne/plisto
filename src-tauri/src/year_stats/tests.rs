// The year figures on hand-built rows. Local time equals UTC here (offset 0), so every stamp reads as
// the wall clock it names.

use super::*;
use crate::dto::YearSinceKind;

const YEAR: i32 = 2026;

// Unix seconds of a 2026 wall-clock moment, the inverse of `civil`.
fn at(month: u32, day: u32, hour: i64, min: i64) -> i64 {
    let (y, m) = if month <= 2 {
        (i64::from(YEAR) - 1, i64::from(month) + 9)
    } else {
        (i64::from(YEAR), i64::from(month) - 3)
    };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * m + 2) / 5 + i64::from(day) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    days * DAY_SECS + hour * 3600 + min * 60
}

// A play logged before heard time was recorded: only when it counted.
fn old(track_id: i64, album_id: Option<i64>, played_at: i64) -> YearPlay {
    YearPlay {
        track_id,
        album_id,
        played_at,
        local_played: played_at,
        completed: true,
        ..YearPlay::default()
    }
}

// A play with its start and heard time recorded.
fn heard(track_id: i64, album_id: Option<i64>, started_at: i64, secs: i64) -> YearPlay {
    YearPlay {
        track_id,
        album_id,
        played_at: started_at + secs,
        local_played: started_at + secs,
        started_at: Some(started_at),
        local_started: Some(started_at),
        listened_secs: Some(secs),
        completed: true,
        ..YearPlay::default()
    }
}

fn input(mut plays: Vec<YearPlay>) -> YearInput {
    plays.sort_by_key(|p| p.played_at);
    let tracks = plays
        .iter()
        .map(|p| {
            (
                p.track_id,
                TrackFacts {
                    duration_secs: Some(240.0),
                    year: None,
                },
            )
        })
        .collect();
    YearInput {
        year: YEAR,
        year_start: at(1, 1, 0, 0),
        year_end: at(12, 31, 0, 0) + DAY_SECS,
        log_start: plays.first().map(|p| p.played_at - 400 * DAY_SECS),
        plays,
        tracks,
        ..YearInput::default()
    }
}

#[test]
fn civil_dates_round_trip_through_leap_days_and_year_ends() {
    assert_eq!(
        local_day(0),
        LocalDay {
            year: 1970,
            month: 1,
            day: 1
        }
    );
    let leap = 19_782 * DAY_SECS + 3600; // 2024-02-29 01:00
    assert_eq!(
        local_day(leap),
        LocalDay {
            year: 2024,
            month: 2,
            day: 29
        }
    );
    assert_eq!(
        local_day(at(12, 31, 23, 59)),
        LocalDay {
            year: 2026,
            month: 12,
            day: 31
        }
    );
    assert_eq!(
        local_day(at(12, 31, 23, 59) + 60),
        LocalDay {
            year: 2027,
            month: 1,
            day: 1
        }
    );
}

#[test]
fn a_year_with_no_plays_keeps_its_hearts_and_albums_and_nothing_else() {
    let mut year = input(Vec::new());
    year.log_start = None;
    year.hearts = 3;
    year.stars = [0, 0, 1, 0, 2];
    year.albums_total = 40;
    year.added = vec![AddedAlbum {
        album_id: 9,
        created_at: at(5, 2, 10, 0),
        local_created: at(5, 2, 10, 0),
    }];

    let review = year_review(&year);
    assert_eq!(review.plays, 0);
    assert_eq!(review.since.kind, YearSinceKind::Year);
    assert!(review
        .months
        .iter()
        .all(|m| m.plays == 0 && m.album_id.is_none()));
    assert_eq!(review.months.len(), 12);
    assert_eq!(review.hours, vec![0; 24]);
    assert_eq!((review.peak_hour, review.quiet_hour), (None, None));
    assert!(review.first_play.is_none() && review.top_album.is_none());
    assert!(review.on_repeat.is_none() && review.longest_night.is_none());
    assert!(review.busiest_week.is_none() && review.rediscovered.is_none());
    assert!(review.visualizers.is_empty() && review.karaoke.is_none());
    assert!(!review.listened_exact);
    assert_eq!(
        (review.hearts, review.stars.clone()),
        (3, vec![0, 0, 1, 0, 2])
    );
    assert_eq!(review.first_added.as_ref().map(|a| a.album_id), Some(9));
    assert_eq!((review.albums_total, review.albums_played), (40, 0));
}

#[test]
fn a_first_year_counts_from_the_first_play() {
    let first = at(9, 12, 20, 14);
    let mut year = input(vec![
        heard(1, Some(10), first, 200),
        old(2, Some(11), at(10, 1, 9, 0)),
    ]);
    year.log_start = Some(first + 200);

    let review = year_review(&year);
    assert_eq!(review.since.kind, YearSinceKind::First);
    assert_eq!(review.since.at, first + 200);
    let play = review.first_play.unwrap();
    assert_eq!(
        (play.track_id, play.at),
        (1, first),
        "the first play is dated by its start"
    );
    assert_eq!(review.months[8].plays, 1);
    assert_eq!(review.months[9].plays, 1);
    assert_eq!(
        review.months[..8].iter().map(|m| m.plays).sum::<i64>(),
        0,
        "earlier months are stubs"
    );
}

#[test]
fn a_thin_year_still_has_its_figures() {
    let plays = vec![
        old(1, Some(10), at(11, 18, 20, 0)),
        old(1, Some(10), at(11, 18, 21, 0)),
        old(2, Some(10), at(11, 19, 21, 0)),
        old(3, Some(11), at(12, 2, 21, 0)),
    ];
    let review = year_review(&input(plays));
    assert_eq!(review.plays, 4);
    assert_eq!(
        review.top_album.as_ref().map(|a| (a.album_id, a.plays)),
        Some((10, 3))
    );
    let repeat = review.on_repeat.unwrap();
    assert_eq!(
        (repeat.track_id, repeat.plays, repeat.best_day_plays),
        (1, 2, 2)
    );
    assert_eq!(
        repeat.best_day,
        LocalDay {
            year: 2026,
            month: 11,
            day: 18
        }
    );
    // 18 November 2026 is a Wednesday: its week starts on Monday the 16th.
    let week = review.busiest_week.unwrap();
    assert_eq!(
        (week.start, week.plays),
        (
            LocalDay {
                year: 2026,
                month: 11,
                day: 16
            },
            3
        )
    );
    assert_eq!(review.peak_hour, Some(21));
    assert_eq!(review.quiet_hour, Some(0));
    assert_eq!(review.albums_played, 2);
    assert_eq!(review.months[10].album_id, Some(10));
    assert_eq!(review.months[11].album_id, Some(11));
}

#[test]
fn a_reset_in_march_starts_the_count_there() {
    let reset = at(3, 3, 12, 0);
    let mut year = input(vec![old(1, None, at(3, 5, 10, 0))]);
    year.log_start = Some(at(3, 5, 10, 0));
    year.resets = vec![at(2, 1, 0, 0), reset];

    let since = year_review(&year).since;
    assert_eq!(
        (since.kind, since.at),
        (YearSinceKind::Reset, reset),
        "the last reset wins"
    );
}

#[test]
fn a_reset_in_a_past_year_leaves_the_whole_year() {
    // The read hands in only the year's own resets; an older reset shows only as an older log start.
    let mut year = input(vec![old(1, None, at(3, 5, 10, 0))]);
    year.log_start = Some(at(1, 1, 0, 0) - 200 * DAY_SECS);
    let since = year_review(&year).since;
    assert_eq!(
        (since.kind, since.at),
        (YearSinceKind::Year, at(1, 1, 0, 0))
    );
}

#[test]
fn a_night_across_midnight_runs_from_its_first_start_to_its_last_end() {
    let start = at(3, 13, 21, 40);
    let mut plays = Vec::new();
    let mut t = start;
    for n in 0..20 {
        plays.push(heard(n, Some(if n < 15 { 7 } else { 8 }), t, 900));
        t += 900 + 60;
    }
    let review = year_review(&input(plays));
    let night = review.longest_night.unwrap();
    assert_eq!(night.start_at, start);
    assert_eq!(night.end_at, t - 60);
    assert_eq!(
        local_day(night.end_at),
        LocalDay {
            year: 2026,
            month: 3,
            day: 14
        }
    );
    assert_eq!(
        (night.tracks, night.album_id, night.estimated),
        (20, Some(7), false)
    );
}

#[test]
fn a_gap_of_exactly_thirty_minutes_ends_the_night() {
    let first = heard(1, None, at(5, 1, 21, 0), 1800);
    let apart = heard(2, None, at(5, 1, 21, 30) + SESSION_GAP_SECS, 600);
    let review = year_review(&input(vec![first.clone(), apart]));
    let night = review.longest_night.unwrap();
    assert_eq!(
        night.tracks, 1,
        "thirty minutes of silence splits the session"
    );
    assert_eq!(night.end_at - night.start_at, 1800);

    let close = heard(2, None, at(5, 1, 21, 30) + SESSION_GAP_SECS - 1, 600);
    let joined = year_review(&input(vec![first, close]))
        .longest_night
        .unwrap();
    assert_eq!(joined.tracks, 2, "a second less keeps one session");
}

#[test]
fn only_a_session_touching_the_night_counts() {
    let afternoon: Vec<YearPlay> = (0..12)
        .map(|n| heard(n, None, at(6, 2, 13, 0) + n * 600, 600))
        .collect();
    let review = year_review(&input(afternoon.clone()));
    assert!(
        review.longest_night.is_none(),
        "13:00 to 15:00 is not a night"
    );

    let mut plays = afternoon;
    plays.push(heard(50, None, at(6, 3, 5, 0), 600));
    let night = year_review(&input(plays)).longest_night.unwrap();
    assert_eq!(night.start_at, at(6, 3, 5, 0), "05:00 is still the night");
}

// Back-to-back plays of `len` seconds from `from` until `to`, with no silence between them.
fn nonstop(from: i64, to: i64, len: i64) -> Vec<YearPlay> {
    (0..(to - from) / len)
        .map(|n| heard(n, Some(if n % 3 == 0 { 9 } else { 4 }), from + n * len, len))
        .collect()
}

#[test]
fn a_29_hour_session_counts_one_night_at_most() {
    let plays = nonstop(at(12, 5, 7, 22), at(12, 6, 12, 22), 300);
    let total = plays.len() as i64;
    let night = year_review(&input(plays)).longest_night.unwrap();
    assert_eq!(
        (night.start_at, night.end_at),
        (at(12, 5, 18, 0), at(12, 6, 6, 0)),
        "held to the window"
    );
    assert_eq!(night.tracks, 145, "the plays that overlap 18:00 to 06:00");
    assert!(night.tracks < total);
    assert_eq!(night.album_id, Some(4));
}

#[test]
fn a_daytime_session_is_no_night() {
    let review = year_review(&input(nonstop(at(7, 4, 8, 0), at(7, 4, 17, 0), 600)));
    assert!(review.longest_night.is_none());
}

#[test]
fn a_session_into_the_morning_is_clipped_at_six() {
    let night = year_review(&input(nonstop(at(7, 4, 22, 0), at(7, 5, 9, 0), 600)))
        .longest_night
        .unwrap();
    assert_eq!(
        (night.start_at, night.end_at, night.tracks),
        (at(7, 4, 22, 0), at(7, 5, 6, 0), 48)
    );
}

#[test]
fn a_session_across_two_evenings_keeps_its_longer_night() {
    let night = year_review(&input(nonstop(at(9, 1, 23, 0), at(9, 3, 5, 0), 600)))
        .longest_night
        .unwrap();
    assert_eq!(
        (night.start_at, night.end_at, night.tracks),
        (at(9, 2, 18, 0), at(9, 3, 5, 0), 66),
        "18:00 to 05:00 beats 23:00 to 06:00"
    );
}

// `count` back-to-back plays spread over `from` to `to`, with no silence between them.
fn spread(from: i64, to: i64, count: i64) -> Vec<YearPlay> {
    (0..count)
        .map(|n| {
            let start = from + (to - from) * n / count;
            let end = from + (to - from) * (n + 1) / count;
            heard(n, Some(if n % 4 == 0 { 2 } else { 6 }), start, end - start)
        })
        .collect()
}

#[test]
fn a_day_and_a_night_without_a_break_is_one_marathon() {
    let (from, to) = (at(12, 5, 7, 22), at(12, 6, 12, 13));
    let mut plays = spread(from, to, 531);
    plays.push(heard(900, Some(3), at(12, 1, 20, 0), 3 * 3600));
    let review = year_review(&input(plays));
    let marathon = review.marathon.unwrap();
    assert_eq!((marathon.start_at, marathon.end_at), (from, to));
    assert_eq!(marathon.end_at - marathon.start_at, 28 * 3600 + 51 * 60);
    assert_eq!(
        (marathon.tracks, marathon.album_id, marathon.estimated),
        (531, Some(6), false)
    );

    let night = review.longest_night.unwrap();
    assert_eq!(
        (night.start_at, night.end_at),
        (at(12, 5, 18, 0), at(12, 6, 6, 0))
    );
    assert!(night.clipped, "the night is one stretch of the marathon");
    assert_eq!((night.session_start_at, night.session_end_at), (from, to));
}

#[test]
fn a_normal_evening_is_no_marathon() {
    let review = year_review(&input(nonstop(at(4, 10, 19, 30), at(4, 10, 22, 30), 600)));
    assert!(review.marathon.is_none(), "three hours is an evening");
    let night = review.longest_night.unwrap();
    assert!(!night.clipped);

    let afternoon = nonstop(at(4, 11, 12, 0), at(4, 11, 16, 0), 600);
    let marathon = year_review(&input(afternoon)).marathon.unwrap();
    assert_eq!(
        (marathon.start_at, marathon.end_at, marathon.tracks),
        (at(4, 11, 12, 0), at(4, 11, 16, 0), 24),
        "four hours at any hour is one"
    );
}

#[test]
fn a_night_clipped_from_a_longer_session_says_so() {
    let night = year_review(&input(nonstop(at(7, 4, 22, 0), at(7, 5, 9, 0), 600)))
        .longest_night
        .unwrap();
    assert!(night.clipped);
    assert_eq!(
        (night.session_start_at, night.session_end_at),
        (at(7, 4, 22, 0), at(7, 5, 9, 0))
    );

    let evening = year_review(&input(nonstop(at(7, 6, 16, 30), at(7, 6, 19, 30), 600)))
        .longest_night
        .unwrap();
    assert_eq!(evening.start_at, at(7, 6, 18, 0));
    assert!(evening.clipped, "the listening began before 18:00");
}

#[test]
fn a_session_inside_the_night_is_not_clipped() {
    let review = year_review(&input(nonstop(at(10, 2, 21, 0), at(10, 3, 2, 0), 600)));
    let night = review.longest_night.unwrap();
    assert!(!night.clipped);
    assert_eq!(
        (night.session_start_at, night.session_end_at),
        (night.start_at, night.end_at)
    );
    let marathon = review.marathon.unwrap();
    assert_eq!(
        (marathon.start_at, marathon.end_at),
        (night.start_at, night.end_at),
        "the same session"
    );
}

#[test]
fn a_play_at_23_59_on_31_december_counts_in_december() {
    let review = year_review(&input(vec![old(1, Some(3), at(12, 31, 23, 59))]));
    assert_eq!(review.months[11].plays, 1);
    assert_eq!(review.hours[23], 1);

    // A local time that slips past the year's end stays in its last month.
    let mut slipped = old(1, Some(3), at(12, 31, 23, 59));
    slipped.local_played += 3600;
    let review = year_review(&input(vec![slipped]));
    assert_eq!(review.months[11].plays, 1);
}

#[test]
fn rediscovered_needs_a_play_before_the_gap() {
    let august: Vec<YearPlay> = (0..6)
        .map(|n| old(n, Some(20), at(8, 2 + n as u32, 20, 0)))
        .collect();

    let review = year_review(&input(august.clone()));
    assert!(
        review.rediscovered.is_none(),
        "a first listen is not a comeback"
    );

    let mut year = input(august.clone());
    let before = at(1, 1, 0, 0) - 200 * DAY_SECS;
    year.last_before.insert(20, before);
    let back = year_review(&year).rediscovered.unwrap();
    assert_eq!(
        (back.album_id, back.last_before, back.back_at),
        (20, before, at(8, 2, 20, 0))
    );
    assert_eq!((back.plays_after, back.month_plays), (6, 6));

    let mut short = input(august.clone());
    short
        .last_before
        .insert(20, at(8, 2, 20, 0) - REDISCOVER_GAP_SECS + 1);
    assert!(
        year_review(&short).rediscovered.is_none(),
        "under six months is no gap"
    );

    let mut few = input(august[..4].to_vec());
    few.last_before.insert(20, before);
    assert!(
        year_review(&few).rediscovered.is_none(),
        "four plays after is not a comeback"
    );
}

#[test]
fn a_gap_inside_the_year_counts_and_the_longest_wins() {
    let mut plays = vec![old(1, Some(30), at(1, 5, 10, 0))];
    plays.extend((0..5).map(|n| old(1, Some(30), at(9, 1, 10, 0) + n * 3600)));
    plays.extend((0..5).map(|n| old(2, Some(31), at(10, 1, 10, 0) + n * 3600)));
    let mut year = input(plays);
    year.last_before.insert(31, at(1, 1, 0, 0) - 400 * DAY_SECS);
    let back = year_review(&year).rediscovered.unwrap();
    assert_eq!(back.album_id, 31, "a 14-month silence beats an 8-month one");
}

#[test]
fn plays_without_recorded_time_fall_back_to_estimates() {
    let mut partial = old(2, None, at(4, 1, 10, 0));
    partial.completed = false;
    let plays = vec![old(1, None, at(4, 1, 9, 0)), partial];
    let review = year_review(&input(plays.clone()));
    assert_eq!(
        review.listened_secs,
        240 + 120,
        "a full track, then half of one"
    );
    assert!(!review.listened_exact);
    let night_or_none = review.longest_night;
    assert!(night_or_none.is_none(), "morning plays");
    assert_eq!(
        review.hours[9] + review.hours[10],
        2,
        "the hour falls back to when they counted"
    );

    let mut mixed = plays;
    mixed.push(heard(3, None, at(4, 1, 22, 0), 100));
    let review = year_review(&input(mixed));
    assert_eq!(review.listened_secs, 240 + 120 + 100);
    assert!(
        !review.listened_exact,
        "one old play keeps the total an estimate"
    );

    let review = year_review(&input(vec![heard(3, None, at(4, 1, 22, 0), 100)]));
    assert!(review.listened_exact);
    assert!(!review.longest_night.unwrap().estimated);
}

#[test]
fn heard_time_is_held_to_the_track_and_the_listen() {
    let facts = TrackFacts {
        duration_secs: Some(199.2),
        year: None,
    };
    let mut play = heard(1, None, 1_000, 150);
    play.listened_secs = Some(10_000);
    assert_eq!(
        heard_secs(&play, Some(&facts)),
        (150, true),
        "no more than the start-to-end span"
    );
    play.started_at = None;
    assert_eq!(
        heard_secs(&play, Some(&facts)),
        (200, true),
        "no more than the track"
    );
    play.listened_secs = Some(MAX_PLAY_SECS + 1);
    assert_eq!(
        heard_secs(&play, None),
        (MAX_PLAY_SECS, true),
        "a bound when neither is known"
    );
    play.listened_secs = Some(-4);
    assert_eq!(heard_secs(&play, Some(&facts)).0, 0);
}

#[test]
fn the_most_watched_visualizer_leads_and_karaoke_needs_half_the_listen() {
    let mut plays = Vec::new();
    for (n, kind, secs) in [
        (1, "aurora", 200),
        (2, "aurora", 200),
        (3, "tandem", 230),
        (4, "", 50),
    ] {
        let mut p = heard(n, None, at(7, 1, 10, 0) + n * 1000, secs);
        p.visualizer_kind = (!kind.is_empty()).then(|| kind.to_string());
        plays.push(p);
    }
    plays[0].karaoke_secs = Some(100);
    plays[1].karaoke_secs = Some(99);
    plays[2].karaoke_secs = Some(500);
    let review = year_review(&input(plays));
    let kinds: Vec<(&str, i64, i64)> = review
        .visualizers
        .iter()
        .map(|v| (v.kind.as_str(), v.plays, v.secs))
        .collect();
    assert_eq!(kinds, vec![("aurora", 2, 400), ("tandem", 1, 230)]);
    let sung = review.karaoke.unwrap();
    assert_eq!(
        (sung.plays, sung.tracks),
        (2, 2),
        "half the listen counts, a second under does not"
    );
    assert_eq!(
        sung.secs,
        100 + 230,
        "karaoke time is held to the heard time"
    );

    let none = year_review(&input(vec![old(1, None, at(7, 1, 10, 0))]));
    assert!(
        none.visualizers.is_empty() && none.karaoke.is_none(),
        "old plays recorded neither"
    );
}

#[test]
fn the_top_album_knows_whether_every_member_was_played() {
    let mut plays = Vec::new();
    for (track, times) in [(1, 9), (2, 10), (3, 12)] {
        plays.extend(
            (0..times).map(|n| old(track, Some(5), at(2, 1, 8, 0) + track * 100_000 + n * 600)),
        );
    }
    let mut year = input(plays);
    year.album_members.insert(5, 3);
    let top = year_review(&year).top_album.unwrap();
    assert_eq!(
        (
            top.plays,
            top.members,
            top.members_played,
            top.min_member_plays
        ),
        (31, 3, 3, 9)
    );

    year.album_members.insert(5, 4);
    let top = year_review(&year).top_album.unwrap();
    assert_eq!(
        (top.members_played, top.min_member_plays),
        (3, 0),
        "a member never played"
    );
}

#[test]
fn decades_count_tagged_plays_and_say_how_many_had_no_year() {
    let mut year = input(vec![
        old(1, None, at(1, 2, 0, 0)),
        old(1, None, at(1, 3, 0, 0)),
        old(2, None, at(1, 4, 0, 0)),
        old(3, None, at(1, 5, 0, 0)),
    ]);
    year.tracks.get_mut(&1).unwrap().year = Some(2012);
    year.tracks.get_mut(&2).unwrap().year = Some(1994);
    let review = year_review(&year);
    let decades: Vec<(i32, i64)> = review.decades.iter().map(|d| (d.decade, d.plays)).collect();
    assert_eq!(decades, vec![(2010, 2), (1990, 1)]);
    assert_eq!(review.untagged_plays, 1);
}

#[test]
fn albums_carry_their_peak_month_and_the_first_filed_album_its_day() {
    let mut year = input(vec![
        old(1, Some(5), at(3, 1, 0, 0)),
        old(1, Some(5), at(8, 1, 0, 0)),
        old(1, Some(5), at(8, 2, 0, 0)),
        old(2, Some(6), at(1, 1, 1, 0)),
    ]);
    year.added = vec![
        AddedAlbum {
            album_id: 8,
            created_at: at(1, 4, 15, 0),
            local_created: at(1, 4, 15, 0),
        },
        AddedAlbum {
            album_id: 7,
            created_at: at(1, 4, 9, 0),
            local_created: at(1, 4, 9, 0),
        },
        AddedAlbum {
            album_id: 9,
            created_at: at(2, 4, 9, 0),
            local_created: at(2, 4, 9, 0),
        },
    ];
    let review = year_review(&year);
    let peaks: Vec<(i64, i64, u32, i64)> = review
        .albums
        .iter()
        .map(|a| (a.album_id, a.plays, a.peak_month, a.peak_month_plays))
        .collect();
    assert_eq!(peaks, vec![(5, 3, 8, 2), (6, 1, 1, 1)]);
    let first = review.first_added.unwrap();
    assert_eq!((first.album_id, first.same_day), (7, 2));
    assert_eq!(review.albums_added, 3);
    assert_eq!(review.top_tracks[0].track_id, 1);
}
