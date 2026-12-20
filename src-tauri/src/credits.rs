/*
 * The credits an album's files carry that the library does not store: composers and labels. Each
 * member file is opened read-only for its tags (no audio, no cover art), through lofty on its own, so
 * the scan's tag reader and the file-write verifier never see this read. A file that cannot be
 * opened counts as unread and never fails the call.
 */

// -- Library Imports --
use std::collections::HashSet;
use std::path::PathBuf;

use lofty::config::ParseOptions;
use lofty::file::TaggedFileExt;
use lofty::probe::Probe;
use lofty::tag::ItemKey;

// -- Local Imports --
use crate::dto::AlbumCredits;

#[cfg(test)]
mod tests;

/// The distinct composers and labels across `paths`, each in first-seen order, and the number of
/// files that could not be read.
pub fn read_credits(paths: &[PathBuf]) -> AlbumCredits {
    let mut credits = AlbumCredits::default();
    let mut composers = Seen::default();
    let mut labels = Seen::default();
    for path in paths {
        let Some(found) = read_file(path) else {
            credits.unread += 1;
            continue;
        };
        found.composers.into_iter().for_each(|c| composers.add(c));
        found.labels.into_iter().for_each(|l| labels.add(l));
    }
    credits.composers = composers.list;
    credits.labels = labels.list;
    credits
}

struct FileCredits {
    composers: Vec<String>,
    labels: Vec<String>,
}

// Label when the file has one, else Publisher.
fn read_file(path: &PathBuf) -> Option<FileCredits> {
    let options = ParseOptions::new()
        .read_properties(false)
        .read_cover_art(false);
    let tagged = Probe::open(path)
        .ok()?
        .options(options)
        .guess_file_type()
        .ok()?
        .read()
        .ok()?;
    let values = |key: &ItemKey| -> Vec<String> {
        tagged
            .tags()
            .iter()
            .flat_map(|tag| tag.get_strings(*key))
            .map(str::to_string)
            .collect()
    };
    let mut labels = values(&ItemKey::Label);
    if labels.is_empty() {
        labels = values(&ItemKey::Publisher);
    }
    Some(FileCredits {
        composers: values(&ItemKey::Composer),
        labels,
    })
}

// A list that keeps the first spelling of each value, folded case-insensitively.
#[derive(Default)]
struct Seen {
    keys: HashSet<String>,
    list: Vec<String>,
}

impl Seen {
    fn add(&mut self, value: String) {
        let value = value.trim();
        if !value.is_empty() && self.keys.insert(value.to_lowercase()) {
            self.list.push(value.to_string());
        }
    }
}
