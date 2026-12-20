// The year review reads against a real schema, in the PC's own time zone: every stamp is built from a
// local wall-clock string by SQLite, the same way the reads convert back.

// -- Library Imports --
use rusqlite::{params, Connection};

// -- Local Imports --
use super::listening::insert_play_reset;
use super::year_review::{
    album_last_played, album_sleeve_history, load_year, on_this_day, year_bounds, year_list,
    ALBUM_BEFORE_SQL, ALBUM_LISTENS_SQL, RECENCY_SQL, YEAR_PLAYS_SQL,
};
use crate::db::open_in_memory;
use crate::dto::YearSinceKind;
use crate::year_stats::year_review;

// Unix seconds of a local wall-clock moment such as "2026-03-03 12:00:00".
fn local(conn: &Connection, wall: &str) -> i64 {
    conn.query_row(
        "SELECT CAST(strftime('%s', ?1, 'utc') AS INTEGER)",
        params![wall],
        |r| r.get(0),
    )
    .unwrap()
}

fn track(conn: &Connection, id: i64, raw_year: Option<i64>) {
    conn.execute(
        "INSERT INTO tracks (id, source_path, filename, ext, size_bytes, mtime, scanned_at,
                             duration_secs, raw_year)
         VALUES (?1, ?2, 'f.mp3', 'mp3', 1, 2, 3, 240.0, ?3)",
        params![id, format!("/music/{id}.mp3"), raw_year],
    )
    .unwrap();
}

fn album(conn: &Connection, id: i64, year: Option<i64>, created_at: i64, members: &[i64]) {
    conn.execute(
        "INSERT INTO albums (id, title, year, created_at, updated_at) VALUES (?1, 'A', ?2, ?3, ?3)",
        params![id, year, created_at],
    )
    .unwrap();
    for (n, track) in members.iter().enumerate() {
        conn.execute(
            "INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (?1, ?2, ?3)",
            params![id, track, n as i64 + 1],
        )
        .unwrap();
    }
}

fn play(conn: &Connection, track_id: i64, played_at: i64) {
    conn.execute(
        "INSERT INTO plays (track_id, played_at, completed) VALUES (?1, ?2, 1)",
        params![track_id, played_at],
    )
    .unwrap();
}

const FAR_FUTURE: i64 = 4_000_000_000;

#[test]
fn the_year_runs_from_local_midnight_to_local_midnight() {
    let conn = open_in_memory().unwrap();
    track(&conn, 1, None);
    let last = local(&conn, "2026-12-31 23:59:30");
    let next = local(&conn, "2027-01-01 00:00:30");
    play(&conn, 1, local(&conn, "2025-12-31 23:59:59"));
    play(&conn, 1, last);
    play(&conn, 1, next);

    let (start, end) = year_bounds(&conn, 2026).unwrap();
    assert_eq!(
        (start, end),
        (local(&conn, "2026-01-01"), local(&conn, "2027-01-01"))
    );
    let review = year_review(&load_year(&conn, 2026, FAR_FUTURE).unwrap());
    assert_eq!(review.plays, 1, "only the 31 December play is 2026's");
    assert_eq!(review.months[11].plays, 1);
    assert_eq!(review.hours[23], 1);
}

#[test]
fn a_stored_offset_places_the_hour_where_it_was_heard() {
    let conn = open_in_memory().unwrap();
    track(&conn, 1, None);
    let utc_noon = 1_780_401_600; // 2026-06-02 12:00:00 UTC
    conn.execute(
        "INSERT INTO plays (track_id, played_at, completed, started_at, listened_secs, tz_offset_min)
         VALUES (1, ?1, 1, ?2, 200, 540)",
        params![utc_noon, utc_noon - 200],
    )
    .unwrap();
    let review = year_review(&load_year(&conn, 2026, FAR_FUTURE).unwrap());
    assert_eq!(review.hours[20], 1, "UTC+9 heard it at 20:56");
}

#[test]
fn a_play_stamped_in_the_future_is_left_out() {
    let conn = open_in_memory().unwrap();
    track(&conn, 1, None);
    let now = local(&conn, "2026-06-01 12:00:00");
    play(&conn, 1, now - 60);
    play(&conn, 1, now + 3600);
    assert_eq!(year_review(&load_year(&conn, 2026, now).unwrap()).plays, 1);
    let years = year_list(&conn, now).unwrap();
    assert_eq!(years.last().map(|y| (y.year, y.plays)), Some((2026, 1)));
}

#[test]
fn only_the_year_s_own_resets_move_its_start() {
    let conn = open_in_memory().unwrap();
    track(&conn, 1, None);
    insert_play_reset(&conn, local(&conn, "2025-06-01 10:00:00")).unwrap();
    play(&conn, 1, local(&conn, "2025-07-01 10:00:00"));
    play(&conn, 1, local(&conn, "2026-02-01 10:00:00"));

    let since = year_review(&load_year(&conn, 2026, FAR_FUTURE).unwrap()).since;
    assert_eq!(
        since.kind,
        YearSinceKind::Year,
        "a 2025 reset leaves 2026 whole"
    );

    let march = local(&conn, "2026-03-03 12:00:00");
    insert_play_reset(&conn, march).unwrap();
    let review = year_review(&load_year(&conn, 2026, FAR_FUTURE).unwrap());
    assert_eq!(
        (review.since.kind, review.since.at),
        (YearSinceKind::Reset, march)
    );
    assert_eq!(review.resets, vec![march]);
}

#[test]
fn the_decade_follows_the_year_the_grids_show() {
    let conn = open_in_memory().unwrap();
    track(&conn, 1, Some(1999));
    track(&conn, 2, Some(1985));
    track(&conn, 3, None);
    album(&conn, 1, Some(2012), 1, &[1]);
    conn.execute(
        "INSERT INTO track_edits (track_id, year, updated_at) VALUES (2, 2021, 1)",
        [],
    )
    .unwrap();
    for t in 1..=3 {
        play(&conn, t, local(&conn, "2026-04-01 10:00:00"));
    }
    let review = year_review(&load_year(&conn, 2026, FAR_FUTURE).unwrap());
    let decades: Vec<(i32, i64)> = review.decades.iter().map(|d| (d.decade, d.plays)).collect();
    assert_eq!(
        decades,
        vec![(2020, 1), (2010, 1)],
        "the album's year, then the edit"
    );
    assert_eq!(review.untagged_plays, 1);
}

#[test]
fn rediscovered_reads_the_album_s_last_play_before_the_year() {
    let conn = open_in_memory().unwrap();
    track(&conn, 1, None);
    track(&conn, 2, None);
    album(&conn, 7, None, 1, &[1, 2]);
    play(&conn, 2, local(&conn, "2025-05-20 10:00:00"));
    for day in 2..8 {
        play(&conn, 1, local(&conn, &format!("2026-08-0{day} 20:00:00")));
    }
    let input = load_year(&conn, 2026, FAR_FUTURE).unwrap();
    assert_eq!(
        input.last_before.get(&7),
        Some(&local(&conn, "2025-05-20 10:00:00"))
    );
    assert_eq!(input.album_members.get(&7), Some(&2));
    let back = year_review(&input).rediscovered.unwrap();
    assert_eq!(
        (back.album_id, back.plays_after, back.month_plays),
        (7, 6, 6)
    );
}

#[test]
fn hearts_stars_and_added_albums_cover_the_whole_year() {
    let conn = open_in_memory().unwrap();
    for id in 1..=4 {
        track(&conn, id, None);
    }
    let jan = local(&conn, "2026-01-10 10:00:00");
    insert_play_reset(&conn, local(&conn, "2026-03-03 12:00:00")).unwrap();
    for (id, stars, fav) in [(1, Some(5), true), (2, Some(4), false), (3, None, true)] {
        conn.execute(
            "INSERT INTO track_ratings (track_id, stars, favourite, favourite_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![id, stars, fav, fav.then_some(jan), jan],
        )
        .unwrap();
    }
    album(&conn, 1, None, local(&conn, "2026-01-04 09:00:00"), &[]);
    album(&conn, 2, None, local(&conn, "2026-01-04 18:00:00"), &[]);
    album(&conn, 3, None, local(&conn, "2025-01-04 18:00:00"), &[]);

    let review = year_review(&load_year(&conn, 2026, FAR_FUTURE).unwrap());
    assert_eq!(review.hearts, 2);
    assert_eq!(review.stars, vec![0, 0, 0, 1, 1]);
    let first = review.first_added.unwrap();
    assert_eq!((first.album_id, first.same_day), (1, 2));
    assert_eq!((review.albums_added, review.albums_total), (2, 3));
}

#[test]
fn the_year_list_holds_played_years_and_the_current_one() {
    let conn = open_in_memory().unwrap();
    track(&conn, 1, None);
    let now = local(&conn, "2027-02-01 10:00:00");
    assert_eq!(
        year_list(&conn, now)
            .unwrap()
            .iter()
            .map(|y| (y.year, y.plays))
            .collect::<Vec<_>>(),
        vec![(2027, 0)],
        "an empty log still lists this year"
    );
    play(&conn, 1, local(&conn, "2024-05-01 10:00:00"));
    play(&conn, 1, local(&conn, "2026-05-01 10:00:00"));
    play(&conn, 1, local(&conn, "2026-06-01 10:00:00"));
    let years: Vec<(i32, i64)> = year_list(&conn, now)
        .unwrap()
        .iter()
        .map(|y| (y.year, y.plays))
        .collect();
    assert_eq!(
        years,
        vec![(2024, 1), (2026, 2), (2027, 0)],
        "a year with no plays is skipped"
    );
}

#[test]
fn album_recency_reads_each_album_s_latest_play_and_the_floors() {
    let conn = open_in_memory().unwrap();
    for id in 1..=3 {
        track(&conn, id, None);
    }
    album(&conn, 1, None, 1, &[1, 2]);
    album(&conn, 2, None, 1, &[3]);
    play(&conn, 1, 500);
    play(&conn, 2, 900);
    play(&conn, 2, 700);
    insert_play_reset(&conn, 100).unwrap();
    let recency = album_last_played(&conn).unwrap();
    let albums: Vec<(i64, i64)> = recency
        .albums
        .iter()
        .map(|a| (a.album_id, a.last_played_at))
        .collect();
    assert_eq!(albums, vec![(1, 900)], "an unplayed album is absent");
    assert_eq!(
        (recency.log_start, recency.last_reset),
        (Some(500), Some(100))
    );
}

// Four-track album 1 and a single, for the listen-counting cases.
fn history_library() -> Connection {
    let conn = open_in_memory().unwrap();
    for id in 1..=5 {
        track(&conn, id, None);
    }
    album(&conn, 1, None, 777, &[1, 2, 3, 4]);
    conn
}

#[test]
fn album_history_of_a_never_played_album_is_zero_with_null_dates() {
    let conn = history_library();
    let history = album_sleeve_history(&conn, 1).unwrap();
    assert_eq!(
        (
            history.first_played_at,
            history.last_played_at,
            history.plays
        ),
        (None, None, 0)
    );
}

#[test]
fn album_history_added_is_the_earliest_member_else_the_album_s_creation() {
    let conn = history_library();
    assert_eq!(album_sleeve_history(&conn, 1).unwrap().added_at, Some(777));
    conn.execute("UPDATE tracks SET added_at = 500 + id WHERE id <= 3", [])
        .unwrap();
    assert_eq!(album_sleeve_history(&conn, 1).unwrap().added_at, Some(501));
}

#[test]
fn album_history_counts_a_full_listen_once() {
    let conn = history_library();
    let day = local(&conn, "2026-03-03 12:00:00");
    for (n, id) in (1..=4).enumerate() {
        play(&conn, id, day + n as i64 * 240);
    }
    let history = album_sleeve_history(&conn, 1).unwrap();
    assert_eq!(history.plays, 1);
    assert_eq!(history.first_played_at, Some(day));
    assert_eq!(history.last_played_at, Some(day + 720));
}

#[test]
fn album_history_two_half_listens_on_one_day_count_one() {
    let conn = history_library();
    let morning = local(&conn, "2026-03-03 09:00:00");
    let evening = local(&conn, "2026-03-03 21:00:00");
    for id in [1, 2] {
        play(&conn, id, morning + id);
    }
    for id in [3, 4] {
        play(&conn, id, evening + id);
    }
    assert_eq!(album_sleeve_history(&conn, 1).unwrap().plays, 1);
}

#[test]
fn album_history_half_on_each_of_two_days_counts_two() {
    let conn = history_library();
    let first = local(&conn, "2026-03-03 12:00:00");
    let second = local(&conn, "2026-03-04 12:00:00");
    for id in [1, 2] {
        play(&conn, id, first + id);
        play(&conn, id + 2, second + id);
    }
    assert_eq!(album_sleeve_history(&conn, 1).unwrap().plays, 2);
}

#[test]
fn album_history_repeats_of_one_track_and_foreign_plays_do_not_make_a_listen() {
    let conn = history_library();
    let day = local(&conn, "2026-03-03 12:00:00");
    for n in 0..5 {
        play(&conn, 1, day + n);
    }
    play(&conn, 5, day + 10);
    assert_eq!(album_sleeve_history(&conn, 1).unwrap().plays, 0);
}

#[test]
fn album_history_counts_a_play_of_a_track_filed_later() {
    let conn = history_library();
    let day = local(&conn, "2026-03-03 12:00:00");
    play(&conn, 1, day);
    play(&conn, 5, day + 1);
    assert_eq!(album_sleeve_history(&conn, 1).unwrap().plays, 0);
    conn.execute(
        "INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (1, 5, 5)",
        [],
    )
    .unwrap();
    let history = album_sleeve_history(&conn, 1).unwrap();
    assert_eq!(history.last_played_at, Some(day + 1));
    assert_eq!(history.plays, 0, "two of five distinct tracks is not half");
    play(&conn, 2, day + 2);
    assert_eq!(album_sleeve_history(&conn, 1).unwrap().plays, 1);
}

#[test]
fn on_this_day_finds_the_album_played_most_else_the_first_filed() {
    let conn = open_in_memory().unwrap();
    for id in 1..=3 {
        track(&conn, id, None);
    }
    album(&conn, 1, None, 50, &[1]);
    album(&conn, 2, None, 1_500, &[2, 3]);
    album(&conn, 3, None, 1_200, &[]);
    for (t, at) in [(1, 1_100), (2, 1_300), (3, 1_400), (1, 2_500)] {
        play(&conn, t, at);
    }
    let day = on_this_day(&conn, 1_000, 2_000).unwrap();
    let played = day.played.unwrap();
    assert_eq!(played.album_id, 2);
    assert_eq!(
        played.plays.iter().map(|p| p.track_id).collect::<Vec<_>>(),
        vec![2, 3]
    );
    let added = day.added.unwrap();
    assert_eq!((added.album_id, added.same_day), (3, 2));

    let empty = on_this_day(&conn, 3_000, 4_000).unwrap();
    assert!(empty.played.is_none() && empty.added.is_none());
    assert_eq!(empty.log_start, Some(1_100));
}

// The plan rows of `sql`, joined for assertions and printing.
fn plan(conn: &Connection, sql: &str) -> String {
    let mut stmt = conn.prepare(&format!("EXPLAIN QUERY PLAN {sql}")).unwrap();
    let count = stmt.parameter_count();
    let args: Vec<i64> = (0..count as i64).collect();
    stmt.query_map(rusqlite::params_from_iter(args), |r| r.get::<_, String>(3))
        .unwrap()
        .map(|d| d.unwrap())
        .collect::<Vec<_>>()
        .join(" | ")
}

#[test]
fn the_reads_use_the_plays_indexes() {
    let conn = open_in_memory().unwrap();
    let year = plan(&conn, YEAR_PLAYS_SQL);
    assert!(year.contains("idx_plays_played_at"), "year plays: {year}");
    let before = plan(&conn, ALBUM_BEFORE_SQL);
    assert!(
        before.contains("idx_plays_track_at"),
        "last before: {before}"
    );
    let recency = plan(&conn, RECENCY_SQL);
    assert!(recency.contains("idx_plays_track_at"), "recency: {recency}");
    let listens = plan(&conn, ALBUM_LISTENS_SQL);
    assert!(listens.contains("idx_plays_track"), "listens: {listens}");
    for read in [&year, &before, &recency, &listens] {
        assert!(
            !read.contains("SCAN p ") && !read.contains("SCAN plays"),
            "{read}"
        );
    }
}

#[test]
#[ignore = "timing run on a 50k-track, 250k-play fixture"]
fn year_reads_timing_on_the_large_fixture() {
    let mut conn = open_in_memory().unwrap();
    let start = local(&conn, "2025-01-01");
    let span = local(&conn, "2027-01-01") - start;
    let tx = conn.transaction().unwrap();
    for id in 1..=50_000i64 {
        tx.execute(
            "INSERT INTO tracks (id, source_path, filename, ext, size_bytes, mtime, scanned_at,
                                 duration_secs, raw_year)
             VALUES (?1, ?2, 'f.mp3', 'mp3', 1, 2, 3, 240.0, ?3)",
            params![id, format!("/music/{id}.mp3"), 1960 + id % 66],
        )
        .unwrap();
    }
    // 5,000 albums of ten tracks each.
    for album in 1..=5_000i64 {
        tx.execute(
            "INSERT INTO albums (id, title, year, created_at, updated_at) VALUES (?1, 'A', 2001, ?2, ?2)",
            params![album, start + album * 3_000],
        )
        .unwrap();
        for n in 0..10 {
            tx.execute(
                "INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (?1, ?2, ?3)",
                params![album, (album - 1) * 10 + n + 1, n + 1],
            )
            .unwrap();
        }
    }
    // Two years of plays; every second play carries the recorded columns.
    for n in 0..250_000i64 {
        let track = 1 + (n * 7919) % 50_000;
        let at = start + n * (span / 250_000);
        if n % 2 == 0 {
            tx.execute(
                "INSERT INTO plays (track_id, played_at, completed) VALUES (?1, ?2, ?3)",
                params![track, at, n % 3 == 0],
            )
            .unwrap();
        } else {
            tx.execute(
                "INSERT INTO plays (track_id, played_at, completed, started_at, listened_secs,
                                    tz_offset_min, visualizer_kind, karaoke_secs)
                 VALUES (?1, ?2, 1, ?3, 200, 60, 'aurora', 20)",
                params![track, at, at - 210],
            )
            .unwrap();
        }
    }
    tx.commit().unwrap();

    let started = std::time::Instant::now();
    let input = load_year(&conn, 2026, FAR_FUTURE).unwrap();
    let read = started.elapsed();
    let review = year_review(&input);
    println!(
        "get_year_review: {} plays, read {:?}, total {:?}",
        review.plays,
        read,
        started.elapsed()
    );
    assert!(review.plays > 100_000);

    let started = std::time::Instant::now();
    let recency = album_last_played(&conn).unwrap();
    println!(
        "get_album_last_played: {} albums in {:?}",
        recency.albums.len(),
        started.elapsed()
    );
    assert_eq!(recency.albums.len(), 5_000);

    let started = std::time::Instant::now();
    let history = album_sleeve_history(&conn, 2_500).unwrap();
    println!(
        "get_album_history: {} listens in {:?}",
        history.plays,
        started.elapsed()
    );
}
