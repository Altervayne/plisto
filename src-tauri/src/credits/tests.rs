// The credit read over tagged temp copies of a minimal FLAC.

use std::path::{Path, PathBuf};

use lofty::config::WriteOptions;
use lofty::tag::{Tag, TagExt, TagType};

use super::*;

struct TempDir(PathBuf);

impl TempDir {
    fn new(tag: &str) -> Self {
        let path =
            std::env::temp_dir().join(format!("plisto_credits_{tag}_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&path);
        std::fs::create_dir_all(&path).unwrap();
        Self(path)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

// A FLAC with the stream marker and a lone STREAMINFO block, tagged with `items`.
fn flac(dir: &Path, name: &str, items: &[(ItemKey, &str)]) -> PathBuf {
    let path = dir.join(name);
    let mut bytes = b"fLaC".to_vec();
    bytes.push(0x80);
    bytes.extend_from_slice(&[0x00, 0x00, 0x22]);
    bytes.extend_from_slice(&[0u8; 34]);
    std::fs::write(&path, bytes).unwrap();
    if !items.is_empty() {
        let mut tag = Tag::new(TagType::VorbisComments);
        for (key, value) in items {
            tag.push(lofty::tag::TagItem::new(
                key.clone(),
                lofty::tag::ItemValue::Text((*value).to_string()),
            ));
        }
        tag.save_to_path(&path, WriteOptions::default()).unwrap();
    }
    path
}

#[test]
fn composers_and_labels_fold_across_tracks_in_first_seen_order() {
    let dir = TempDir::new("fold");
    let a = flac(
        &dir.0,
        "a.flac",
        &[
            (ItemKey::Composer, "Erik Satie"),
            (ItemKey::Label, "Sub Pop"),
        ],
    );
    let b = flac(
        &dir.0,
        "b.flac",
        &[
            (ItemKey::Composer, "erik satie"),
            (ItemKey::Composer, "Debussy"),
            (ItemKey::Label, "SUB POP"),
        ],
    );
    let credits = read_credits(&[a, b]);
    assert_eq!(credits.composers, vec!["Erik Satie", "Debussy"]);
    assert_eq!(credits.labels, vec!["Sub Pop"]);
    assert_eq!(credits.unread, 0);
}

#[test]
fn publisher_stands_in_when_a_file_has_no_label() {
    let dir = TempDir::new("publisher");
    let a = flac(&dir.0, "a.flac", &[(ItemKey::Publisher, "Warp")]);
    let b = flac(
        &dir.0,
        "b.flac",
        &[
            (ItemKey::Label, "Ninja Tune"),
            (ItemKey::Publisher, "Ignored"),
        ],
    );
    assert_eq!(read_credits(&[a, b]).labels, vec!["Warp", "Ninja Tune"]);
}

#[test]
fn a_missing_file_counts_as_unread_and_the_rest_still_read() {
    let dir = TempDir::new("missing");
    let a = flac(&dir.0, "a.flac", &[(ItemKey::Composer, "Bach")]);
    let gone = dir.0.join("gone.flac");
    let credits = read_credits(&[gone, a]);
    assert_eq!(credits.composers, vec!["Bach"]);
    assert_eq!(credits.unread, 1);
}

#[test]
fn a_file_with_no_credit_tags_gives_empty_lists() {
    let dir = TempDir::new("bare");
    let bare = flac(&dir.0, "bare.flac", &[]);
    let titled = flac(&dir.0, "titled.flac", &[(ItemKey::TrackTitle, "Song")]);
    let credits = read_credits(&[bare, titled]);
    assert_eq!(credits, AlbumCredits::default());
}
