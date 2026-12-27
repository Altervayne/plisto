use std::collections::HashMap;
use std::io::Cursor;

use image::{DynamicImage, Rgb, RgbImage};
use rusqlite::params;

use super::*;
use crate::model::CoverRecord;

fn jpeg(width: u32, height: u32) -> Vec<u8> {
    let img = RgbImage::from_pixel(width, height, Rgb([40, 90, 160]));
    let mut buf = Cursor::new(Vec::new());
    DynamicImage::ImageRgb8(img)
        .write_to(&mut buf, ImageFormat::Jpeg)
        .unwrap();
    buf.into_inner()
}

fn b64(text: &str) -> String {
    base64::engine::general_purpose::STANDARD.encode(text)
}

fn headers(parts: &str) -> HashMap<&'static str, String> {
    HashMap::from([
        (ID_HEADER, "session-pipes".to_string()),
        (SEED_HEADER, b64("album:7")),
        (TITLE_HEADER, b64("Nuit blanche")),
        (VERSION_HEADER, "2".to_string()),
        (PARTS_HEADER, parts.to_string()),
    ])
}

#[test]
fn headers_carry_the_render_meta_and_part_lengths() {
    let map = headers("10, 20,30,40");
    let (meta, lengths) = parse_headers(|name| map.get(name).map(String::as_str)).unwrap();
    assert_eq!(meta.library_id, "session-pipes");
    assert_eq!(meta.seed, "album:7");
    assert_eq!(meta.title, "Nuit blanche");
    assert_eq!(meta.draw_version, 2);
    assert_eq!(lengths, vec![10, 20, 30, 40]);
}

#[test]
fn bad_headers_are_refused() {
    let cases: [(&str, String); 7] = [
        (ID_HEADER, "Session Pipes".to_string()),
        (ID_HEADER, String::new()),
        (SEED_HEADER, b64("")),
        (SEED_HEADER, "not base64!".to_string()),
        (VERSION_HEADER, "0".to_string()),
        (PARTS_HEADER, "1,2,3".to_string()),
        (PARTS_HEADER, "1,2,x,4".to_string()),
    ];
    for (name, value) in cases {
        let mut map = headers("1,2,3,4");
        map.insert(name, value.clone());
        assert!(
            parse_headers(|n| map.get(n).map(String::as_str)).is_err(),
            "{name}: {value:?}"
        );
    }
    let mut map = headers("1,2,3,4");
    map.insert(TITLE_HEADER, b64(""));
    assert!(
        parse_headers(|n| map.get(n).map(String::as_str)).is_ok(),
        "a cover that draws no title sends an empty one"
    );
    map.remove(TITLE_HEADER);
    let (meta, _) = parse_headers(|n| map.get(n).map(String::as_str)).unwrap();
    assert_eq!(meta.title, "");
}

#[test]
fn the_body_splits_only_on_lengths_that_add_up() {
    let body = [1u8, 2, 3, 4, 5, 6];
    let parts = split_body(&body, &[1, 2, 3, 0]).unwrap();
    assert_eq!(parts, vec![&[1u8][..], &[2, 3], &[4, 5, 6], &[]]);
    assert!(split_body(&body, &[1, 2, 3, 1]).is_err());
    assert!(split_body(&body, &[1, 2, 2, 0]).is_err());
    assert!(split_body(&body, &[usize::MAX, 7, 0, 0]).is_err());
}

#[test]
fn every_part_must_be_a_jpeg_of_its_edge() {
    let good: Vec<Vec<u8>> = BODY_EDGES.iter().map(|&e| jpeg(e, e)).collect();
    assert!(check_parts(&refs(&good)).is_ok());

    let mut wrong_size = good.clone();
    wrong_size[2] = jpeg(GRID_EDGE, GRID_EDGE - 1);
    assert!(check_parts(&refs(&wrong_size)).is_err());

    let mut png = good.clone();
    let mut buf = Cursor::new(Vec::new());
    DynamicImage::ImageRgb8(RgbImage::new(THUMB_EDGE, THUMB_EDGE))
        .write_to(&mut buf, ImageFormat::Png)
        .unwrap();
    png[3] = buf.into_inner();
    assert!(check_parts(&refs(&png)).is_err());

    let mut cut = good;
    let half = cut[0].len() / 2;
    cut[0].truncate(half);
    assert!(
        check_parts(&refs(&cut)).is_err(),
        "a cut JPEG does not decode"
    );
}

fn refs(set: &[Vec<u8>]) -> Vec<&[u8]> {
    set.iter().map(Vec::as_slice).collect()
}

fn add_cover(conn: &Connection, hash: &str, kind: &str) -> i64 {
    db::upsert_cover(
        conn,
        &CoverRecord {
            content_hash: hash.to_string(),
            source_kind: kind.to_string(),
            origin_path: None,
            width: 1200,
            height: 1200,
            byte_len: 10,
            created_at: 1,
        },
    )
    .unwrap()
}

fn add_track(conn: &Connection, path: &str, embedded: bool) -> i64 {
    conn.execute(
        "INSERT INTO tracks (source_path, filename, ext, size_bytes, mtime, scanned_at, has_embedded_cover)
         VALUES (?1, 'x.mp3', 'mp3', 1, 1, 1, ?2)",
        params![normalize_path_key(path), embedded],
    )
    .unwrap();
    conn.last_insert_rowid()
}

#[test]
fn state_reads_the_library_binding_its_kept_art_and_own_art() {
    let mut conn = db::open_in_memory().unwrap();
    let dir = std::env::temp_dir();
    conn.execute(
        "INSERT INTO albums (id, title, created_at, updated_at) VALUES (7, 'A', 1, 1)",
        [],
    )
    .unwrap();
    let track = add_track(&conn, "/music/a/1.mp3", true);
    conn.execute(
        "INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (7, ?1, 1)",
        params![track],
    )
    .unwrap();
    let own = add_cover(&conn, "own", "imported");
    let library = add_cover(&conn, "lib", "library");
    let meta = LibraryCoverMeta {
        library_id: "riso-dots".to_string(),
        seed: "album:7".to_string(),
        title: "A".to_string(),
        draw_version: 1,
    };
    db::insert_library_cover(&conn, library, &meta, 1).unwrap();
    let target = CoverTarget::Album { id: 7 };
    db::set_cover_binding(&mut conn, &target, Some(library), Some(own), 2).unwrap();

    let (bound, kept, art) = read_state(&conn, &dir, &target).unwrap();
    let (id, cover) = bound.unwrap();
    assert_eq!(id, library);
    assert_eq!(cover.source, CoverSource::Library);
    assert_eq!(cover.library_id.as_deref(), Some("riso-dots"));
    let (kept_id, kept_cover) = kept.unwrap();
    assert_eq!(kept_id, own);
    assert_eq!(kept_cover.source, CoverSource::Imported);
    assert!(art.found, "the first member's embedded art");

    let (bound, kept, art) = read_state(&conn, &dir, &CoverTarget::Playlist { id: 99 }).unwrap();
    assert!(bound.is_none() && kept.is_none() && !art.found && art.paths.is_empty());
}

#[test]
fn a_folder_has_own_art_from_an_embedded_track_directly_in_it() {
    let conn = db::open_in_memory().unwrap();
    add_track(&conn, "/music/a/sub/1.mp3", true);
    add_track(&conn, "/music/a/2.mp3", false);
    let folder = normalize_path_key("/music/a");

    let mut own = OwnArt::default();
    folder_own_art(&conn, &folder, &mut own).unwrap();
    assert!(!own.found, "a track in a subfolder is not the folder's");
    assert_eq!(
        own.paths.len(),
        1,
        "the folder is left to the adjacent check"
    );

    add_track(&conn, "/music/a/3.mp3", true);
    let mut own = OwnArt::default();
    folder_own_art(&conn, &folder, &mut own).unwrap();
    assert!(own.found);
}
