/*
 * What an album merge would do at each remembered export destination. The library is copied into
 * memory first and every trial merge runs on that copy, so the real database only ever sees one
 * short read and is never written or locked against the app. On the copy, each destination's job is
 * laid out before and after the merge and the two layouts are read against the destination's record.
 * Nothing at a destination is ever deleted, so the note names the folders a merge leaves behind
 * rather than removing them.
 */

// -- Library Imports --
use std::collections::{HashMap, HashSet};
use std::time::Duration;

use rusqlite::backup::Backup;
use rusqlite::Connection;

// -- Local Imports --
use super::changes::{is_dated_snapshot, prepare_job, read_job_inputs};
use super::container_name;
use super::derive::folded_name;
use super::job::ExportJob;
use super::ledger::{dest_key, track_fingerprint};
use super::plan::{Bucket, ContainerKind};
use crate::db;
use crate::db::album_merge::{apply_merge_plans, MergeCover, MergePlan};
use crate::dto::{
    AlbumMergeExportLine, AlbumMergeExportNote, AlbumMergeKeeperReason, AlbumMergeRequest,
    AlbumMergeShift, ExportConfig, MergeExportTarget,
};

// Pages copied per backup step: the whole library in one, so the source is read once.
const BACKUP_PAGES: i32 = 1 << 24;

// The pause between backup steps when the source is briefly busy.
const BACKUP_PAUSE: Duration = Duration::from_millis(20);

// The album tracks of a laid-out job: each file by track id, each album's folder and members, and
// the fingerprints of the files of the albums asked for.
struct Layout {
    files: HashMap<i64, String>,
    dirs: HashMap<i64, String>,
    members: HashMap<i64, Vec<i64>>,
    prints: HashMap<i64, String>,
}

impl Layout {
    // Plain album containers only: a single or a playlist copy is never part of a merge. The files
    // are the ones `export_files` lists, and `print` names the albums whose files get a fingerprint.
    fn of(job: &ExportJob, print: &HashSet<i64>) -> Self {
        let mut layout = Layout {
            files: HashMap::new(),
            dirs: HashMap::new(),
            members: HashMap::new(),
            prints: HashMap::new(),
        };
        for (ci, (c, clayout)) in job.plan.containers.iter().zip(&job.layout).enumerate() {
            if !job.in_scope(ci)
                || c.kind != ContainerKind::Album
                || matches!(c.bucket, Bucket::Playlist(_))
            {
                continue;
            }
            for (track, tlayout) in c.tracks.iter().zip(&clayout.tracks) {
                let rel_path = clayout
                    .rel_dir
                    .join(&tlayout.filename)
                    .to_string_lossy()
                    .replace('\\', "/");
                if print.contains(&c.album_id) {
                    layout
                        .prints
                        .insert(track.track_id, track_fingerprint(&rel_path, c, track));
                }
                layout
                    .dirs
                    .entry(c.album_id)
                    .or_insert_with(|| container_name(&clayout.rel_dir));
                layout
                    .members
                    .entry(c.album_id)
                    .or_default()
                    .push(track.track_id);
                layout.files.insert(track.track_id, rel_path);
            }
        }
        layout
    }
}

// One destination with a record: its label, config, record and the layout before the merge.
struct Destination<'a> {
    label: &'a str,
    config: &'a ExportConfig,
    recorded: HashMap<String, String>,
    before: Layout,
}

impl<'a> Destination<'a> {
    // None for a dated device snapshot, a destination that never received a file, and a config that
    // no longer lays out: none of them has a record the merge could change.
    fn open(
        conn: &Connection,
        target: &'a MergeExportTarget,
        keepers: &HashSet<i64>,
    ) -> rusqlite::Result<Option<Self>> {
        let config = &target.config;
        if is_dated_snapshot(config) {
            return Ok(None);
        }
        let key = dest_key(config);
        if db::export_ledger_last(conn, &key)?.is_none() {
            return Ok(None);
        }
        let Ok(job) = prepare_job(conn, config) else {
            return Ok(None);
        };
        Ok(Some(Destination {
            label: &target.label,
            config,
            recorded: db::export_ledger(conn, &key)?,
            before: Layout::of(&job, keepers),
        }))
    }

    fn exported(&self, track_id: i64) -> bool {
        self.before
            .files
            .get(&track_id)
            .is_some_and(|rel_path| self.recorded.contains_key(rel_path))
    }

    fn album_exported(&self, album_id: i64) -> bool {
        self.before
            .members
            .get(&album_id)
            .is_some_and(|ids| ids.iter().any(|&id| self.exported(id)))
    }

    // The folder stems of a merge's albums as they lie before it.
    fn stems(&self, plan: &MergePlan) -> HashSet<String> {
        group_ids(plan)
            .iter()
            .filter_map(|id| self.before.dirs.get(id))
            .map(|dir| folder_stem(dir))
            .collect()
    }

    // Exported albums outside the trial whose folder changes, each with the folder stem that ties it
    // to the merge that frees its name.
    fn shifts(&self, after: &Layout, merged: &HashSet<i64>) -> Vec<(String, AlbumMergeShift)> {
        let mut shifts: Vec<(String, AlbumMergeShift)> = self
            .before
            .dirs
            .iter()
            .filter(|(id, _)| !merged.contains(id) && self.album_exported(**id))
            .filter_map(|(&album_id, from)| {
                let to = after.dirs.get(&album_id).filter(|to| *to != from)?;
                Some((
                    folder_stem(from),
                    AlbumMergeShift {
                        album_id,
                        from_dir: from.clone(),
                        to_dir: to.clone(),
                    },
                ))
            })
            .collect();
        shifts.sort_by_key(|(_, shift)| shift.album_id);
        shifts
    }

    // The line for one merge, or None when it changes nothing at this destination.
    fn line(
        &self,
        plan: &MergePlan,
        after: &Layout,
        shifts: &[(String, AlbumMergeShift)],
    ) -> Option<AlbumMergeExportLine> {
        let moved_exported = plan.members.iter().any(|m| self.exported(m.track_id));

        // Every folder of the merge that held exported files and is not where the merged album now lies.
        let kept_dir = after.dirs.get(&plan.keeper_id);
        let leftover_dirs: Vec<String> = group_ids(plan)
            .iter()
            .filter(|&&id| self.album_exported(id))
            .filter_map(|id| self.before.dirs.get(id))
            .filter(|dir| Some(*dir) != kept_dir)
            .cloned()
            .collect();

        // An exported keeper file whose fingerprint the merge changes.
        let keeper_reexports = self.before.members.get(&plan.keeper_id).is_some_and(|ids| {
            ids.iter()
                .filter(|&&id| self.exported(id))
                .any(|id| self.before.prints.get(id) != after.prints.get(id))
        });

        let stems = self.stems(plan);
        let shifted: Vec<AlbumMergeShift> = shifts
            .iter()
            .filter(|(stem, _)| stems.contains(stem))
            .map(|(_, shift)| shift.clone())
            .collect();

        if !moved_exported && !keeper_reexports && shifted.is_empty() {
            return None;
        }
        Some(AlbumMergeExportLine {
            destination: self.label.to_string(),
            moved_exported,
            moved: plan.members.len(),
            leftover_dirs,
            keeper_reexports,
            keeper_reason: keeper_reexports.then(|| self.keeper_reason(plan, after)),
            shifted,
        })
    }

    // Why the keeper's files change, the first cause that holds.
    fn keeper_reason(&self, plan: &MergePlan, after: &Layout) -> AlbumMergeKeeperReason {
        let fills = |names: &[&str]| {
            plan.fields
                .iter()
                .any(|f| names.contains(&f.field) && f.filled.is_some())
        };
        if matches!(plan.cover, MergeCover::Filled { .. }) {
            AlbumMergeKeeperReason::Cover
        } else if fills(&["album_artist", "year"]) {
            AlbumMergeKeeperReason::ArtistOrYear
        } else if fills(&["title"]) {
            AlbumMergeKeeperReason::Title
        } else if self.before.dirs.get(&plan.keeper_id) != after.dirs.get(&plan.keeper_id) {
            AlbumMergeKeeperReason::Folder
        } else {
            AlbumMergeKeeperReason::Other
        }
    }
}

// The albums of one merge: the keeper and its twins, by id.
fn group_ids(plan: &MergePlan) -> Vec<i64> {
    let mut ids: Vec<i64> = std::iter::once(plan.keeper_id)
        .chain(plan.twin_ids.iter().copied())
        .collect();
    ids.sort_unstable();
    ids
}

// A folder with its trailing ` (n)` collision suffix dropped, folded: albums that share it share a name.
fn folder_stem(dir: &str) -> String {
    let (parent, last) = dir.rsplit_once('/').unwrap_or(("", dir));
    let base = match last.rsplit_once(" (") {
        Some((base, tail))
            if tail
                .strip_suffix(')')
                .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit())) =>
        {
            base
        }
        _ => last,
    };
    folded_name(&format!("{parent}/{base}"))
}

/// A private in-memory copy of the library, with the foreign keys a merge relies on.
fn snapshot(source: &Connection) -> rusqlite::Result<Connection> {
    let mut copy = Connection::open_in_memory()?;
    Backup::new(source, &mut copy)?.run_to_completion(BACKUP_PAGES, BACKUP_PAUSE, None)?;
    copy.execute_batch("PRAGMA foreign_keys = ON;")?;
    Ok(copy)
}

/// The export note of each request, in request order, against every target that has an export
/// record. A request that is refused or changes nothing at any destination has no lines. The merge
/// runs only on an in-memory copy of the library, so `source` is only ever read, never written. Merges
/// whose folder names collide with another merge of the batch each get their own trial, so one never
/// moves the other's folders; the rest share one, so a call costs about the same for one request or
/// many.
pub fn export_notes(
    source: &Connection,
    requests: &[AlbumMergeRequest],
    targets: &[MergeExportTarget],
    now: i64,
) -> Result<Vec<AlbumMergeExportNote>, String> {
    let mut notes: Vec<AlbumMergeExportNote> = requests
        .iter()
        .map(|r| AlbumMergeExportNote {
            keeper_id: r.keeper_id,
            lines: Vec::new(),
        })
        .collect();
    let mut recorded = false;
    for target in targets {
        recorded |= !is_dated_snapshot(&target.config)
            && db::export_ledger_last(source, &dest_key(&target.config))
                .map_err(|e| e.to_string())?
                .is_some();
    }
    if !recorded {
        return Ok(notes);
    }

    let mut copy = snapshot(source).map_err(|e| e.to_string())?;
    let (plans, _) = db::check_album_merges(&copy, requests).map_err(|e| e.to_string())?;
    if plans.is_empty() {
        return Ok(notes);
    }
    let keepers: HashSet<i64> = plans.iter().map(|p| p.keeper_id).collect();
    let slot: HashMap<i64, usize> = requests
        .iter()
        .enumerate()
        .map(|(i, r)| (r.keeper_id, i))
        .collect();

    for target in targets {
        let Some(destination) =
            Destination::open(&copy, target, &keepers).map_err(|e| e.to_string())?
        else {
            continue;
        };
        for cluster in clusters(&destination, &plans) {
            let merging: Vec<MergePlan> = cluster.iter().map(|&i| plans[i].clone()).collect();
            let merged: HashSet<i64> = merging.iter().flat_map(group_ids).collect();
            let tx = copy.transaction().map_err(|e| e.to_string())?;
            apply_merge_plans(&tx, &merging, now).map_err(|e| e.to_string())?;
            let inputs = read_job_inputs(&tx, destination.config);
            tx.rollback().map_err(|e| e.to_string())?;
            let Ok(inputs) = inputs else {
                continue;
            };
            let after = Layout::of(&inputs.lay_out(destination.config), &keepers);
            let shifts = destination.shifts(&after, &merged);
            for plan in &merging {
                if let Some(line) = destination.line(plan, &after, &shifts) {
                    notes[slot[&plan.keeper_id]].lines.push(line);
                }
            }
        }
    }
    Ok(notes)
}

// The plans of one destination split into trials: each merge whose folder stem another merge shares
// alone, the rest together.
fn clusters(destination: &Destination, plans: &[MergePlan]) -> Vec<Vec<usize>> {
    let stems: Vec<HashSet<String>> = plans.iter().map(|p| destination.stems(p)).collect();
    let mut count: HashMap<&String, usize> = HashMap::new();
    for stem in stems.iter().flatten() {
        *count.entry(stem).or_default() += 1;
    }
    let (solo, together): (Vec<usize>, Vec<usize>) =
        (0..plans.len()).partition(|&i| stems[i].iter().any(|stem| count[stem] > 1));
    let mut clusters: Vec<Vec<usize>> = solo.into_iter().map(|i| vec![i]).collect();
    if !together.is_empty() {
        clusters.push(together);
    }
    clusters
}

#[cfg(test)]
mod tests {
    use std::time::Instant;

    use rusqlite::params;
    use rusqlite::types::Value;

    use super::*;
    use crate::dto::DeviceTarget;
    use crate::export::adopt_destination;
    use crate::export::ledger::dest_key;

    fn track(conn: &Connection, name: &str) -> i64 {
        conn.execute(
            "INSERT INTO tracks (source_path, display_path, filename, ext, size_bytes, mtime,
                                 raw_title, raw_artist, has_embedded_cover, scanned_at)
             VALUES (?1, ?1, ?2, 'flac', 10, 20, ?2, 'Raw Artist', 0, 30)",
            params![format!("/music/{name}.flac"), name],
        )
        .unwrap();
        conn.last_insert_rowid()
    }

    // An album of `count` tracks; `year` and `cover` are what a merge may later fill.
    fn album(
        conn: &mut Connection,
        title: &str,
        year: Option<i64>,
        cover: Option<i64>,
        count: usize,
    ) -> i64 {
        let tag: i64 = conn
            .query_row("SELECT COUNT(*) FROM tracks", [], |r| r.get(0))
            .unwrap();
        let ids: Vec<i64> = (0..count)
            .map(|n| track(conn, &format!("{title}-{tag}-{n}")))
            .collect();
        db::create_album(
            conn,
            Some(title.into()),
            Some("Artist".into()),
            year,
            None,
            cover,
            &ids,
            "album",
            1,
        )
        .unwrap()
        .id
    }

    fn cover(conn: &Connection) -> i64 {
        let record = crate::model::CoverRecord {
            content_hash: "ab".repeat(32),
            source_kind: "imported".into(),
            origin_path: None,
            width: 10,
            height: 10,
            byte_len: 42,
            created_at: 1,
        };
        db::upsert_cover(conn, &record).unwrap()
    }

    fn config(dest: &str) -> ExportConfig {
        ExportConfig {
            destination: dest.into(),
            folder_pattern: String::new(),
            file_pattern: String::new(),
            include_albums: true,
            include_singles: true,
            include_playlists: false,
            playlist_shape: String::new(),
            album_ids: None,
            device: None,
            device_in_place: false,
            changed_only: false,
            lyrics: true,
            nomedia: true,
        }
    }

    fn target(label: &str, config: ExportConfig) -> MergeExportTarget {
        MergeExportTarget {
            label: label.into(),
            config,
        }
    }

    // Records the destination as holding exactly these albums, as a run scoped to them would.
    fn export(conn: &mut Connection, dest: &str, albums: &[i64]) {
        let mut cfg = config(dest);
        cfg.album_ids = Some(albums.to_vec());
        adopt_destination(conn, &cfg, 10).unwrap();
    }

    fn request(keeper_id: i64, twin_ids: &[i64]) -> AlbumMergeRequest {
        AlbumMergeRequest {
            keeper_id,
            twin_ids: twin_ids.to_vec(),
        }
    }

    // Every row of every table, so a rolled-back trial must leave the whole file as it found it.
    fn dump(conn: &Connection) -> Vec<(String, Vec<Vec<Value>>)> {
        let tables: Vec<String> = conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        tables
            .into_iter()
            .map(|table| {
                let mut stmt = conn.prepare(&format!("SELECT * FROM \"{table}\"")).unwrap();
                let columns = stmt.column_count();
                let rows = stmt
                    .query_map([], |r| (0..columns).map(|i| r.get::<_, Value>(i)).collect())
                    .unwrap()
                    .collect::<rusqlite::Result<Vec<Vec<Value>>>>()
                    .unwrap();
                (table, rows)
            })
            .collect()
    }

    const DEST: &str = "/phone";

    fn notes(
        conn: &Connection,
        requests: &[AlbumMergeRequest],
        targets: &[MergeExportTarget],
    ) -> Vec<AlbumMergeExportNote> {
        export_notes(conn, requests, targets, 50).unwrap()
    }

    #[test]
    fn a_twin_exported_before_leaves_its_folder_and_never_touches_the_database() {
        let mut conn = db::open_in_memory().unwrap();
        let keeper = album(&mut conn, "Discovery", Some(2001), None, 2);
        let twin = album(&mut conn, "Discovery", Some(2001), None, 5);
        export(&mut conn, DEST, &[keeper, twin]);
        export(&mut conn, "/sd", &[keeper, twin]);
        let before = dump(&conn);

        let result = notes(
            &conn,
            &[request(keeper, &[twin])],
            &[target("Phone", config(DEST)), target("Card", config("/sd"))],
        );

        assert_eq!(dump(&conn), before);
        assert_eq!(result.len(), 1);
        assert_eq!(result[0].keeper_id, keeper);
        let labels: Vec<&str> = result[0]
            .lines
            .iter()
            .map(|l| l.destination.as_str())
            .collect();
        assert_eq!(labels, ["Phone", "Card"]);
        let line = &result[0].lines[0];
        assert!(line.moved_exported);
        assert_eq!(line.moved, 5);
        assert_eq!(line.leftover_dirs, vec!["Albums/Artist/Discovery (2)"]);
        assert!(!line.keeper_reexports);
        assert_eq!(line.keeper_reason, None);
        assert!(line.shifted.is_empty());
    }

    #[test]
    fn a_keeper_exported_and_filled_exports_again_for_its_cover_or_its_year() {
        let mut conn = db::open_in_memory().unwrap();
        let art = cover(&conn);
        let keeper = album(&mut conn, "Salt Meridian", None, None, 2);
        let twin = album(&mut conn, "Salt Meridian", Some(2019), Some(art), 3);
        export(&mut conn, DEST, &[keeper]);
        let phone = [target("Phone", config(DEST))];

        let result = notes(&conn, &[request(keeper, &[twin])], &phone);
        let line = &result[0].lines[0];
        assert!(!line.moved_exported);
        assert!(line.leftover_dirs.is_empty());
        assert!(line.keeper_reexports);
        assert_eq!(line.keeper_reason, Some(AlbumMergeKeeperReason::Cover));

        // With no cover to take, the filled year is what changes the keeper's files.
        conn.execute(
            "UPDATE albums SET cover_id = NULL WHERE id = ?1",
            params![twin],
        )
        .unwrap();
        let result = notes(&conn, &[request(keeper, &[twin])], &phone);
        let line = &result[0].lines[0];
        assert!(line.keeper_reexports);
        assert_eq!(
            line.keeper_reason,
            Some(AlbumMergeKeeperReason::ArtistOrYear)
        );
    }

    #[test]
    fn a_merge_nothing_exported_has_no_line_and_a_destination_without_a_record_is_skipped() {
        let mut conn = db::open_in_memory().unwrap();
        let other = album(&mut conn, "Other", Some(2000), None, 1);
        let keeper = album(&mut conn, "Rumours", Some(1977), None, 2);
        let twin = album(&mut conn, "Rumours", Some(2004), None, 2);
        export(&mut conn, DEST, &[other]);

        let result = notes(
            &conn,
            &[request(keeper, &[twin])],
            &[
                target("Phone", config(DEST)),
                target("Never", config("/never")),
            ],
        );
        assert_eq!(result.len(), 1);
        assert!(result[0].lines.is_empty());
    }

    #[test]
    fn an_outsider_in_the_same_folder_run_shifts_down_when_two_folders_free_up() {
        let mut conn = db::open_in_memory().unwrap();
        let ids: Vec<i64> = (0..4)
            .map(|_| album(&mut conn, "Night Ferry", Some(2021), None, 2))
            .collect();
        export(&mut conn, DEST, &ids);

        let result = notes(
            &conn,
            &[request(ids[0], &[ids[1], ids[2]])],
            &[target("Phone", config(DEST))],
        );
        let line = &result[0].lines[0];
        assert_eq!(
            line.leftover_dirs,
            vec![
                "Albums/Artist/Night Ferry (2)",
                "Albums/Artist/Night Ferry (3)"
            ]
        );
        assert_eq!(
            line.shifted,
            vec![AlbumMergeShift {
                album_id: ids[3],
                from_dir: "Albums/Artist/Night Ferry (4)".into(),
                to_dir: "Albums/Artist/Night Ferry (2)".into(),
            }]
        );
    }

    #[test]
    fn a_dated_device_snapshot_is_skipped_even_with_rows_under_its_key() {
        let mut conn = db::open_in_memory().unwrap();
        let keeper = album(&mut conn, "Discovery", Some(2001), None, 2);
        let twin = album(&mut conn, "Discovery", Some(2001), None, 2);
        let mut snapshot = config("");
        snapshot.device = Some(DeviceTarget {
            device_name: "Phone".into(),
            display: "Phone > Music".into(),
            pidl: "00".into(),
        });
        db::record_export_files(
            &mut conn,
            &dest_key(&snapshot),
            &[("Albums/Artist/Discovery/a.flac".into(), "x".into())],
            10,
        )
        .unwrap();

        let skipped = notes(
            &conn,
            &[request(keeper, &[twin])],
            &[target("Phone", snapshot.clone())],
        );
        assert!(skipped[0].lines.is_empty());

        // The same device exported in place keeps a record, so it is read like a folder.
        snapshot.device_in_place = true;
        let in_place = target("Phone", snapshot);
        assert!(Destination::open(&conn, &in_place, &HashSet::new())
            .unwrap()
            .is_some());
    }

    #[test]
    fn a_refused_request_has_an_empty_note() {
        let mut conn = db::open_in_memory().unwrap();
        let keeper = album(&mut conn, "Solo", Some(2001), None, 1);
        export(&mut conn, DEST, &[keeper]);
        let result = notes(
            &conn,
            &[request(keeper, &[]), request(998, &[999])],
            &[target("Phone", config(DEST))],
        );
        assert_eq!(result.len(), 2);
        assert!(result.iter().all(|n| n.lines.is_empty()));
    }

    #[test]
    fn the_note_wire_shape_matches_the_front_end_types() {
        let line = AlbumMergeExportLine {
            destination: "Phone".into(),
            moved_exported: true,
            moved: 3,
            leftover_dirs: vec!["A (2)".into()],
            keeper_reexports: true,
            keeper_reason: Some(AlbumMergeKeeperReason::ArtistOrYear),
            shifted: vec![AlbumMergeShift {
                album_id: 4,
                from_dir: "A (4)".into(),
                to_dir: "A (2)".into(),
            }],
        };
        let value = serde_json::to_value(AlbumMergeExportNote {
            keeper_id: 1,
            lines: vec![line],
        })
        .unwrap();
        assert_eq!(
            value,
            serde_json::json!({
                "keeper_id": 1,
                "lines": [{
                    "destination": "Phone",
                    "moved_exported": true,
                    "moved": 3,
                    "leftover_dirs": ["A (2)"],
                    "keeper_reexports": true,
                    "keeper_reason": "artistOrYear",
                    "shifted": [{ "album_id": 4, "from_dir": "A (4)", "to_dir": "A (2)" }],
                }],
            })
        );
        let target: MergeExportTarget = serde_json::from_value(serde_json::json!({
            "label": "Phone",
            "config": { "destination": "/p", "changed_only": true },
        }))
        .unwrap();
        assert_eq!(target.label, "Phone");
    }

    #[test]
    fn the_keeper_reason_strings_are_pinned() {
        use AlbumMergeKeeperReason::*;
        let names: Vec<String> = [Cover, ArtistOrYear, Title, Folder, Other]
            .iter()
            .map(|r| {
                serde_json::to_value(r)
                    .unwrap()
                    .as_str()
                    .unwrap()
                    .to_string()
            })
            .collect();
        assert_eq!(names, ["cover", "artistOrYear", "title", "folder", "other"]);
    }

    #[test]
    fn a_note_on_a_50k_library_is_timed() {
        let mut conn = db::open_in_memory().unwrap();
        crate::db::restore_points::seed_50k(&mut conn);
        conn.execute(
            "UPDATE albums
             SET title = (SELECT a.title FROM albums a WHERE a.id = albums.id - 1),
                 album_artist = (SELECT a.album_artist FROM albums a WHERE a.id = albums.id - 1)
             WHERE id <= 1000 AND id % 2 = 0",
            [],
        )
        .unwrap();
        adopt_destination(&mut conn, &config(DEST), 10).unwrap();
        let targets = [target("Phone", config(DEST))];
        let before = dump(&conn);

        let pages: i64 = conn
            .query_row("PRAGMA page_count", [], |r| r.get(0))
            .unwrap();
        let page_size: i64 = conn
            .query_row("PRAGMA page_size", [], |r| r.get(0))
            .unwrap();
        let started = Instant::now();
        let copy = snapshot(&conn).unwrap();
        let copy_ms = started.elapsed().as_millis();
        drop(copy);

        let started = Instant::now();
        let one = export_notes(&conn, &[request(1, &[2])], &targets, 50).unwrap();
        let one_ms = started.elapsed().as_millis();
        assert!(one[0].lines[0].moved_exported);

        let requests: Vec<AlbumMergeRequest> = (1..=1000)
            .step_by(2)
            .map(|odd| request(odd, &[odd + 1]))
            .collect();
        let started = Instant::now();
        let all = export_notes(&conn, &requests, &targets, 50).unwrap();
        let all_ms = started.elapsed().as_millis();
        assert_eq!(all.iter().filter(|n| !n.lines.is_empty()).count(), 500);

        eprintln!(
            "export note on a 50k-track library, one destination: copy {copy_ms} ms of {} MB, \
             one group {one_ms} ms, 500 groups {all_ms} ms",
            pages * page_size / 1_000_000
        );
        assert_eq!(dump(&conn), before);
    }

    // An album of `count` tracks under `artist`.
    fn album_by(conn: &mut Connection, title: &str, artist: &str, count: usize) -> i64 {
        let id = album(conn, title, Some(2001), None, count);
        conn.execute(
            "UPDATE albums SET album_artist = ?1 WHERE id = ?2",
            params![artist, id],
        )
        .unwrap();
        id
    }

    #[test]
    fn a_switched_keeper_leaves_its_own_folder_not_the_plain_one() {
        let mut conn = db::open_in_memory().unwrap();
        let first = album(&mut conn, "Discovery", Some(2001), None, 2);
        let second = album(&mut conn, "Discovery", Some(2001), None, 3);
        export(&mut conn, DEST, &[first, second]);

        let result = notes(
            &conn,
            &[request(second, &[first])],
            &[target("Phone", config(DEST))],
        );
        let line = &result[0].lines[0];
        assert!(line.moved_exported);
        assert_eq!(line.leftover_dirs, vec!["Albums/Artist/Discovery (2)"]);
        assert!(line.keeper_reexports);
        assert_eq!(line.keeper_reason, Some(AlbumMergeKeeperReason::Folder));
    }

    #[test]
    fn a_keeper_file_stale_or_never_exported_is_not_flagged_by_a_merge_that_leaves_it_alone() {
        let mut conn = db::open_in_memory().unwrap();
        let keeper = album(&mut conn, "Discovery", Some(2001), None, 2);
        let twin = album(&mut conn, "Discovery", Some(2001), None, 2);
        export(&mut conn, DEST, &[keeper, twin]);
        // The keeper's files changed on disk after their export: stale in the record already.
        conn.execute(
            "UPDATE tracks SET mtime = 99
             WHERE id IN (SELECT track_id FROM album_tracks WHERE album_id = ?1)",
            params![keeper],
        )
        .unwrap();
        let phone = [target("Phone", config(DEST))];

        let line = &notes(&conn, &[request(keeper, &[twin])], &phone)[0].lines[0];
        assert!(line.moved_exported);
        assert!(!line.keeper_reexports);
        assert_eq!(line.keeper_reason, None);

        // A keeper that was never exported has nothing to export again, whatever the merge fills.
        let lone = album(&mut conn, "Salt", None, None, 2);
        let other = album(&mut conn, "Salt", Some(2019), None, 2);
        export(&mut conn, DEST, &[other]);
        let line = &notes(&conn, &[request(lone, &[other])], &phone)[0].lines[0];
        assert!(line.moved_exported);
        assert!(!line.keeper_reexports);
    }

    #[test]
    fn a_filled_title_is_the_reason_an_untitled_keeper_exports_again() {
        let mut conn = db::open_in_memory().unwrap();
        let keeper = album(&mut conn, "Discovery", Some(2001), None, 2);
        let twin = album(&mut conn, "Discovery", Some(2001), None, 2);
        conn.execute(
            "UPDATE albums SET title = NULL WHERE id = ?1",
            params![keeper],
        )
        .unwrap();
        export(&mut conn, DEST, &[keeper, twin]);

        let result = notes(
            &conn,
            &[request(keeper, &[twin])],
            &[target("Phone", config(DEST))],
        );
        let line = &result[0].lines[0];
        assert!(line.keeper_reexports);
        assert_eq!(line.keeper_reason, Some(AlbumMergeKeeperReason::Title));
    }

    #[test]
    fn two_same_named_merges_in_one_batch_each_see_only_their_own_shifts() {
        let mut conn = db::open_in_memory().unwrap();
        let a1 = album_by(&mut conn, "Same", "X", 2);
        let a2 = album_by(&mut conn, "Same", "X", 2);
        let b1 = album_by(&mut conn, "Same", "Y", 2);
        let b2 = album_by(&mut conn, "Same", "Y", 2);
        // No artist in the folder, so the four albums share one name and number their folders.
        let mut cfg = config(DEST);
        cfg.folder_pattern = "{album}".into();
        let mut scoped = cfg.clone();
        scoped.album_ids = Some(vec![a1, a2, b1, b2]);
        adopt_destination(&mut conn, &scoped, 10).unwrap();

        let result = notes(
            &conn,
            &[request(a1, &[a2]), request(b1, &[b2])],
            &[target("Phone", cfg)],
        );
        let first = &result[0].lines[0];
        assert_eq!(first.leftover_dirs, vec!["Albums/Same (2)"]);
        let moved: Vec<(i64, &str, &str)> = first
            .shifted
            .iter()
            .map(|s| (s.album_id, s.from_dir.as_str(), s.to_dir.as_str()))
            .collect();
        assert_eq!(
            moved,
            vec![
                (b1, "Albums/Same (3)", "Albums/Same (2)"),
                (b2, "Albums/Same (4)", "Albums/Same (3)"),
            ]
        );
        let second = &result[1].lines[0];
        assert_eq!(second.leftover_dirs, vec!["Albums/Same (4)"]);
        assert!(second.shifted.is_empty());
    }

    // A file-backed library with an export record and two merge candidates, and a second
    // connection to it, as the command has.
    struct Library {
        dir: std::path::PathBuf,
        app: Connection,
        note: Connection,
        pairs: Vec<(i64, i64)>,
    }

    impl Drop for Library {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    fn library(tag: &str) -> Library {
        let dir = std::env::temp_dir().join(format!("plisto_note_{tag}_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("plisto.sqlite");
        let mut app = db::open_db(&path).unwrap();
        let mut pairs = Vec::new();
        for title in ["Discovery", "Rumours"] {
            let keeper = album(&mut app, title, Some(2001), None, 3);
            let twin = album(&mut app, title, Some(2001), None, 3);
            export(&mut app, DEST, &[keeper, twin]);
            pairs.push((keeper, twin));
        }
        let note = db::open_db(&path).unwrap();
        Library {
            dir,
            app,
            note,
            pairs,
        }
    }

    #[test]
    fn the_note_succeeds_while_the_app_holds_an_open_write() {
        let lib = library("held");
        lib.app
            .execute_batch("BEGIN IMMEDIATE; UPDATE albums SET updated_at = updated_at + 1;")
            .unwrap();
        let (keeper, twin) = lib.pairs[0];

        let result = export_notes(
            &lib.note,
            &[request(keeper, &[twin])],
            &[target("Phone", config(DEST))],
            50,
        )
        .unwrap();

        assert!(result[0].lines[0].moved_exported);
        lib.app.execute_batch("COMMIT").unwrap();
    }

    #[test]
    fn the_app_keeps_writing_and_merging_while_notes_run() {
        let mut lib = library("writes");
        let (keeper, twin) = lib.pairs[0];
        let (spare_keeper, spare_twin) = lib.pairs[1];
        let note = std::mem::replace(&mut lib.note, Connection::open_in_memory().unwrap());
        let worker = std::thread::spawn(move || {
            for _ in 0..4 {
                export_notes(
                    &note,
                    &[request(keeper, &[twin])],
                    &[target("Phone", config(DEST))],
                    50,
                )
                .unwrap();
            }
        });

        // Read-then-write transactions, the pattern a writer upgrade would fail on, plus a real merge.
        let mut merged = false;
        loop {
            lib.app
                .execute_batch(
                    "BEGIN; SELECT COUNT(*) FROM albums;
                     UPDATE albums SET updated_at = updated_at + 1 WHERE id = 1; COMMIT;",
                )
                .unwrap();
            if !merged {
                let (plans, refused) =
                    db::check_album_merges(&lib.app, &[request(spare_keeper, &[spare_twin])])
                        .unwrap();
                assert!(refused.is_empty());
                db::merge_albums(&mut lib.app, &plans, 60).unwrap();
                merged = true;
            }
            if worker.is_finished() {
                break;
            }
        }
        worker.join().unwrap();
        assert!(merged);
    }
}
