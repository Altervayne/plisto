// The time a large folder locate takes, and how long it holds the database mutex.

use super::*;

// 5,000 gone tracks under Old, each found under New; every other one was already added again by a
// scan, filed into an album of its own, so it folds.
fn big_lib() -> Lib {
    let lib = Lib::new();
    for disc in 0..10 {
        fs::create_dir_all(lib.music.join("New").join(format!("Disc {disc}"))).unwrap();
    }
    let mut conn = lib.state.db.lock().unwrap();
    let tx = conn.transaction().unwrap();
    let insert = "INSERT INTO tracks (source_path, display_path, filename, ext, size_bytes, mtime,
                                      has_embedded_cover, scanned_at, root_id, missing_at)
                  VALUES (?1, ?2, 'x.mp3', 'mp3', 3, 20, 0, 30, ?3, ?4)";
    for i in 0..5000 {
        let rel = PathBuf::from(format!("Disc {}", i % 10)).join(format!("{i}.mp3"));
        let old = lib
            .music
            .join("Old")
            .join(&rel)
            .to_string_lossy()
            .into_owned();
        tx.execute(
            insert,
            params![normalize_path_key(&old), old, lib.root_id, 40],
        )
        .unwrap();
        tx.execute(
            "INSERT INTO plays (track_id, played_at, completed) VALUES (?1, 1, 1)",
            params![tx.last_insert_rowid()],
        )
        .unwrap();
        let new = lib.music.join("New").join(&rel);
        fs::write(&new, b"xxx").unwrap();
        if i % 2 == 0 {
            let new = new.to_string_lossy().into_owned();
            tx.execute(
                insert,
                params![normalize_path_key(&new), new, lib.root_id, None::<i64>],
            )
            .unwrap();
            let n = tx.last_insert_rowid();
            tx.execute(
                "INSERT INTO albums (title, kind, created_at, updated_at) VALUES ('Since', 'album', 1, 1)",
                [],
            )
            .unwrap();
            tx.execute(
                "INSERT INTO album_tracks (album_id, track_id, track_no) VALUES (?1, ?2, 1)",
                params![tx.last_insert_rowid(), n],
            )
            .unwrap();
        }
    }
    tx.commit().unwrap();
    drop(conn);
    lib
}

#[test]
#[ignore = "timing record; run with --release"]
fn a_locate_of_5k_gone_tracks_is_timed_end_to_end() {
    let lib = big_lib();
    let (old, new_path) = (lib.old(), lib.new_path());

    let started = Instant::now();
    let targets = read_targets(&lib.state, lib.root_id, &old, &new_path)
        .unwrap()
        .unwrap();
    let found = block_on(stat_blocking(targets, &new_path, None, None))
        .unwrap()
        .unwrap();
    let stat_ms = started.elapsed().as_millis();

    let held = Instant::now();
    let preview = plan_preview(&lib.state, lib.root_id, &old, &new_path, &found).unwrap();
    let plan_ms = held.elapsed().as_millis();
    assert!(
        matches!(preview, LocateFolderPreview::Ready { .. }),
        "{preview:?}"
    );

    let held = Instant::now();
    let outcome = write(&lib.state, lib.root_id, &old, &new_path, &found, || true).unwrap();
    let held_ms = held.elapsed().as_millis();
    let total_ms = started.elapsed().as_millis() - plan_ms;
    eprintln!(
        "folder locate of 5000 gone tracks, 2500 folds: stat {stat_ms} ms, one plan {plan_ms} ms, \
         mutex held by the write {held_ms} ms, apply end to end {total_ms} ms"
    );

    assert_eq!(
        outcome,
        LocateFolderOutcome::Done {
            relinked: 2500,
            merged: 2500,
            stays: 0,
            albums_replaced: 0
        }
    );
}
