/*
 * Keeps the last lyrics read per track. An entry is valid while the audio file and its sidecar have the
 * same size and mtime, and the same encoding pick and app language; any change reads again. Nothing is
 * stored on disk. A lookup costs two stats; the shared-stem check is not cached and lists the folder.
 */

// -- Library Imports --
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};

// -- Local Imports --
use super::encoding::LyricsError;
use super::source::{sidecar_path, Sources};
use crate::scan::file_stats_checked;

/// Tracks kept before the cache starts over. A Player session touches the current and the next track.
const CAPACITY: usize = 64;

/// What an entry was read from. `sidecar` is None while there is no sidecar, so one appearing or
/// vanishing changes the key too.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Key {
    audio: (i64, i64),
    sidecar: Option<(i64, i64)>,
    forced: Option<String>,
    locale: String,
}

impl Key {
    /// The key of `audio` as it is on disk now; None when the audio file cannot be stat'd.
    pub fn of(audio: &Path, locale: &str, forced: Option<&str>) -> Option<Key> {
        Some(Key {
            audio: file_stats_checked(audio).ok()?,
            sidecar: file_stats_checked(&sidecar_path(audio)).ok(),
            forced: forced.map(str::to_string),
            locale: locale.to_string(),
        })
    }
}

type Entry = (Key, Arc<Sources>);

#[derive(Default)]
pub struct LyricsCache {
    entries: Mutex<HashMap<i64, Entry>>,
}

impl LyricsCache {
    /// Drops the entry of `track_id`, so the next read goes to the files. A write calls it, since a
    /// rewrite of the same size in the same second keeps the key.
    pub fn forget(&self, track_id: i64) {
        if let Ok(mut entries) = self.entries.lock() {
            entries.remove(&track_id);
        }
    }

    /// The sources cached for `track_id` under `key`, else `read`'s result, which is cached on success.
    /// The lock is not held while `read` runs.
    pub fn get_or_read(
        &self,
        track_id: i64,
        key: Key,
        read: impl FnOnce() -> Result<Sources, LyricsError>,
    ) -> Result<Arc<Sources>, LyricsError> {
        if let Ok(entries) = self.entries.lock() {
            if let Some((cached, found)) = entries.get(&track_id) {
                if *cached == key {
                    return Ok(found.clone());
                }
            }
        }
        let found = Arc::new(read()?);
        if let Ok(mut entries) = self.entries.lock() {
            if entries.len() >= CAPACITY && !entries.contains_key(&track_id) {
                entries.clear();
            }
            entries.insert(track_id, (key, found.clone()));
        }
        Ok(found)
    }
}
