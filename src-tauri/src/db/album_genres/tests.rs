use super::*;
use crate::db::{self, open_in_memory};

fn track(conn: &Connection, path: &str) -> i64 {
    conn.execute(
        "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, has_embedded_cover, scanned_at)
         VALUES (?1, 'f.mp3', 'mp3', 1, 2, 0, 3)",
        params![path],
    )
    .unwrap();
    conn.last_insert_rowid()
}

struct Library {
    conn: Connection,
    album: i64,
    tracks: [i64; 3],
    house: i64,
    dub: i64,
}

fn library() -> Library {
    let mut conn = open_in_memory().unwrap();
    let tracks = [track(&conn, "/m/1.mp3"), track(&conn, "/m/2.mp3"), track(&conn, "/m/3.mp3")];
    let album = db::create_album(&mut conn, None, None, None, None, None, &tracks, "album", 1)
        .unwrap()
        .id;
    let house = db::create_genre(&conn, "House", 1).unwrap().id;
    let dub = db::create_genre(&conn, "Dub", 1).unwrap().id;
    db::set_track_genres(&conn, tracks[0], &[house]).unwrap();
    db::set_track_genres(&conn, tracks[1], &[dub]).unwrap();
    Library { conn, album, tracks, house, dub }
}

impl Library {
    fn lists(&self) -> Vec<Vec<i64>> {
        self.tracks.iter().map(|&t| current_genres(&self.conn, t).unwrap()).collect()
    }

    fn save(&self, lists: &[(usize, &[i64])], new: &[(i64, &str)]) -> Result<Vec<TrackGenreChange>, WriteError> {
        let tracks: Vec<TrackGenreList> = lists
            .iter()
            .map(|&(i, ids)| TrackGenreList { track_id: self.tracks[i], genre_ids: ids.to_vec() })
            .collect();
        let new: Vec<NewGenre> =
            new.iter().map(|&(key, name)| NewGenre { key, name: name.into() }).collect();
        save_album_genres(&self.conn, self.album, &tracks, &new, 9)
    }

    fn genre_count(&self) -> i64 {
        self.conn.query_row("SELECT COUNT(*) FROM genres", [], |r| r.get(0)).unwrap()
    }
}

#[test]
fn save_writes_only_the_listed_tracks_and_adds_last() {
    let lib = library();
    let (house, dub) = (lib.house, lib.dub);
    let changes = lib.save(&[(1, &[house, dub])], &[]).unwrap();

    assert_eq!(lib.lists(), vec![vec![house], vec![dub, house], vec![]]);
    assert_eq!(
        changes,
        vec![TrackGenreChange { track_id: lib.tracks[1], before: vec![dub], after: vec![dub, house] }],
    );
}

#[test]
fn save_creates_a_ticked_name_once_through_the_folded_key() {
    let lib = library();
    let house = lib.house;
    lib.save(&[(0, &[-1, house]), (2, &[-1, -2])], &[(-1, " Techno "), (-2, "HOUSE"), (-3, "Unused")])
        .unwrap();

    assert_eq!(lib.genre_count(), 3, "only Techno is new");
    let lists = lib.lists();
    let techno = lists[0][1];
    assert_eq!(lists[0], vec![house, techno]);
    assert_eq!(lists[2], vec![techno, house]);
}

#[test]
fn save_refuses_a_blank_name_and_writes_nothing() {
    let lib = library();
    let before = lib.lists();
    let err = lib.save(&[(0, &[]), (1, &[-1])], &[(-1, "  ")]).unwrap_err();

    assert!(matches!(err, WriteError::BlankGenre));
    assert_eq!(lib.lists(), before);
    assert_eq!(lib.genre_count(), 2);
}

#[test]
fn save_writes_nothing_when_a_track_left_or_a_genre_is_gone() {
    let lib = library();
    let house = lib.house;
    let before = lib.lists();
    let gone = lib.save(&[(2, &[-1]), (0, &[9_999])], &[(-1, "Techno")]).unwrap_err();
    assert!(matches!(gone, WriteError::StaleProposal));

    lib.conn
        .execute("DELETE FROM album_tracks WHERE track_id = ?1", params![lib.tracks[1]])
        .unwrap();
    let left = lib.save(&[(0, &[]), (1, &[house])], &[]).unwrap_err();
    assert!(matches!(left, WriteError::StaleProposal));

    assert_eq!(lib.lists(), before);
    assert_eq!(lib.genre_count(), 2, "the refused save creates nothing");
}

#[test]
fn replay_puts_each_exact_list_back_and_forth() {
    let lib = library();
    let (house, dub) = (lib.house, lib.dub);
    db::set_track_genres(&lib.conn, lib.tracks[2], &[dub, house]).unwrap();
    let before = lib.lists();
    let changes = lib.save(&[(0, &[]), (2, &[house, -1])], &[(-1, "Techno")]).unwrap();
    let after = lib.lists();

    replay_album_genres(&lib.conn, &changes, false).unwrap();
    assert_eq!(lib.lists(), before);
    replay_album_genres(&lib.conn, &changes, true).unwrap();
    assert_eq!(lib.lists(), after);
}

#[test]
fn replay_leaves_a_newer_list_alone() {
    let lib = library();
    let (house, dub) = (lib.house, lib.dub);
    let changes = lib.save(&[(0, &[]), (1, &[dub, house])], &[]).unwrap();
    db::set_track_genres(&lib.conn, lib.tracks[1], &[house]).unwrap();
    let held = lib.lists();

    let err = replay_album_genres(&lib.conn, &changes, false).unwrap_err();
    assert!(matches!(err, WriteError::StaleProposal));
    assert_eq!(lib.lists(), held);
}
