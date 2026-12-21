/*
 * The stamp preview: every file a scope covers, read and diffed with nothing written, kept as the
 * snapshot a run commits. The values each planned file was diffed with travel with it, so a run can
 * tell a file whose values moved in Plisto since the confirm. A library-wide preview names its first
 * file as the sample a run may write alone before the rest. The space check counts a full copy of
 * each planned file, since the original stays beside it as the kept backup.
 */

// -- Library Imports --
use std::collections::BTreeMap;
use std::io;
use std::path::{Component, Path};
use std::sync::atomic::AtomicBool;

use rusqlite::Connection;

// -- Local Imports --
use super::{diff_file, FileSkip};
use crate::db::stamp_diff::{stamp_targets, StampTarget};
use crate::dto::{
    SkipReason, SpaceShort, StampChange, StampFilePlan, StampPreview, StampScope, StampSkipGroup,
    TrackRef,
};
use crate::file_writes::container::pace::Pace;
use crate::file_writes::names::new_op_id;
use crate::paths::relative_under;

/// Room a volume keeps past the copies themselves, for the file system's own records.
pub const SPACE_SLACK: u64 = 1 << 20;

/// One file a run writes, as the preview diffed it.
#[derive(Debug, Clone, PartialEq)]
pub struct PlannedFile {
    pub target: StampTarget,
    pub rel_path: String,
    pub changes: Vec<StampChange>,
    pub genres_kept: bool,
    /// The file's length when it was read, which its kept copy takes.
    pub size: u64,
}

impl PlannedFile {
    pub fn track_ref(&self) -> TrackRef {
        TrackRef {
            track_id: self.target.track_id,
            title: self.target.title.clone(),
            rel_path: self.rel_path.clone(),
            root_label: None,
        }
    }
}

/// What a run commits: the planned files, the files left alone with their reason, and the sample.
#[derive(Debug, Clone, PartialEq)]
pub struct Snapshot {
    pub id: String,
    /// The batch's name: the album for one album, the title for one track, None for a wider scope.
    pub label: Option<String>,
    pub files: Vec<PlannedFile>,
    pub skips: Vec<(SkipReason, TrackRef)>,
    pub sample: Option<i64>,
}

impl Snapshot {
    /// The skips grouped by reason, in reason order.
    pub fn skip_groups(&self) -> Vec<StampSkipGroup> {
        let mut groups: BTreeMap<SkipReason, Vec<TrackRef>> = BTreeMap::new();
        for (reason, track) in &self.skips {
            groups.entry(*reason).or_default().push(track.clone());
        }
        groups
            .into_iter()
            .map(|(reason, tracks)| StampSkipGroup { reason, tracks })
            .collect()
    }

    /// The preview the confirm shows. `free` reads the free bytes of a folder's volume.
    pub fn to_dto(
        &self,
        export_running: bool,
        free: impl FnMut(&Path) -> io::Result<u64>,
    ) -> StampPreview {
        let files: Vec<&PlannedFile> = self.files.iter().collect();
        StampPreview {
            preview_id: self.id.clone(),
            files: self
                .files
                .iter()
                .map(|f| StampFilePlan {
                    track_id: f.target.track_id,
                    title: f.target.title.clone(),
                    rel_path: f.rel_path.clone(),
                    changes: f.changes.clone(),
                    genres_kept: f.genres_kept,
                })
                .collect(),
            skips: self.skip_groups(),
            export_running,
            exports_affected: 0,
            sample_track_id: self.sample,
            backup_bytes: files.iter().map(|f| f.size).sum(),
            space_short: space_short(&files, free),
        }
    }
}

/// Reads and diffs every file `scope` covers. `reachable` answers whether a library folder is
/// online; nothing is written and nothing is locked.
pub fn build(
    conn: &Connection,
    scope: &StampScope,
    reachable: &dyn Fn(&Path) -> bool,
) -> rusqlite::Result<Snapshot> {
    let targets = stamp_targets(conn, scope)?;
    let label = label_of(scope, &targets);
    let flag = AtomicBool::new(false);
    let never = || false;
    let mut pace = Pace::new(&flag, &never);
    let mut files = Vec::new();
    let mut skips = Vec::new();
    for target in targets {
        let rel_path = rel_path_of(&target);
        let skipped = |reason: SkipReason| {
            let mut track = TrackRef {
                track_id: target.track_id,
                title: target.title.clone(),
                rel_path: rel_path.clone(),
                root_label: None,
            };
            if reason == SkipReason::Offline {
                track.root_label = Some(root_label(&target.root));
            }
            (reason, track)
        };
        if let Some(reason) = target.index_skip(reachable) {
            skips.push(skipped(reason));
            continue;
        }
        let size = match std::fs::metadata(&target.path) {
            Ok(md) => md.len(),
            Err(e) => {
                let reason = match e.kind() {
                    io::ErrorKind::NotFound => SkipReason::Missing,
                    _ => FileSkip::from(e).reason(),
                };
                skips.push(skipped(reason));
                continue;
            }
        };
        match diff_file(&target.path, &target.values, &mut pace) {
            Ok(diff) => files.push(PlannedFile {
                changes: diff.changes,
                genres_kept: diff.genres_kept,
                size,
                rel_path,
                target,
            }),
            Err(skip) => skips.push(skipped(skip.reason())),
        }
    }
    let sample = match scope {
        StampScope::Library if files.len() > 1 => Some(files[0].target.track_id),
        _ => None,
    };
    Ok(Snapshot {
        id: new_op_id().map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?,
        label,
        files,
        skips,
        sample,
    })
}

/// The drives whose free space cannot hold a copy of each of their files.
pub fn space_short(
    files: &[&PlannedFile],
    mut free: impl FnMut(&Path) -> io::Result<u64>,
) -> Vec<SpaceShort> {
    let mut drives: BTreeMap<String, (u64, &Path)> = BTreeMap::new();
    for file in files {
        let entry = drives
            .entry(drive_of(&file.target.root))
            .or_insert((SPACE_SLACK, &file.target.root));
        entry.0 += file.size;
    }
    drives
        .into_iter()
        .filter_map(|(drive, (needed, root))| {
            // A volume that cannot say how much room it has is left to the per-file check.
            let free = free(root).ok()?;
            (free < needed).then_some(SpaceShort {
                drive,
                needed,
                free,
            })
        })
        .collect()
}

// The drive or share a folder sits on, as the confirm names it.
fn drive_of(root: &Path) -> String {
    match root.components().next() {
        Some(Component::Prefix(prefix)) => prefix.as_os_str().to_string_lossy().into_owned(),
        _ => root.to_string_lossy().into_owned(),
    }
}

/// A file's path below its library folder, or its full path when it is not below it.
pub fn rel_path_of(target: &StampTarget) -> String {
    relative_under(&target.path, &target.root)
        .unwrap_or_else(|| target.path.clone())
        .to_string_lossy()
        .into_owned()
}

fn root_label(root: &Path) -> String {
    root.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| root.to_string_lossy().into_owned())
}

fn label_of(scope: &StampScope, targets: &[StampTarget]) -> Option<String> {
    match scope {
        StampScope::Albums { album_ids } if album_ids.len() == 1 => {
            targets.first().and_then(|t| t.values.album.clone())
        }
        StampScope::Tracks { track_ids } if track_ids.len() == 1 => {
            targets.first().map(|t| t.title.clone())
        }
        _ => None,
    }
}
