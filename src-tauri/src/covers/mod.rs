/*
 * The cover engine: the pure boundary art crosses on its way to the DB, plus the resolution
 * rule that picks a single source. normalize_cover hashes the raw art bytes once (blake3) and
 * builds the persistable manifest row; resolve_track_cover applies the fixed precedence in one
 * place. The decode/resize work and the disk discovery live in the sibling files, framework-
 * free and deterministic so the same input always yields the same output.
 */

// -- Module Declarations --
mod adjacent;
pub mod auto;
mod cache;
mod embedded;
mod inspected;
pub mod library;
mod thumbnail;

// -- Type Imports --
use crate::model::{ArtKey, CoverRecord};

pub use adjacent::{discover_adjacent_images, is_adjacent_image};
pub use cache::{
    auto_cover_path, auto_dir, ensure_full_res, ensure_thumb, ensure_thumbs_from, full_res_cache_path,
    read_full_res_blob, store_auto_render, store_thumb, thumb_cache_path, InFlightGuard,
};
#[cfg(test)]
pub(crate) use embedded::test_support;
pub use embedded::{read_art_from, read_embedded_cover_bytes, read_with_art, ArtFile};
pub use inspected::cache_scaled_cover;
#[cfg(test)]
pub(crate) use inspected::scaled_cover_key;
pub use thumbnail::{read_image_dimensions, scale_thumb};

/// Where a cover came from, stored as a stable string on the manifest row. Only imported art and
/// rendered library covers are written to the manifest; embedded and adjacent art are cached by hash
/// without a manifest row.
#[allow(dead_code)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CoverSourceKind {
    Embedded,
    Adjacent,
    Imported,
    Library,
}

impl CoverSourceKind {
    fn as_str(self) -> &'static str {
        match self {
            CoverSourceKind::Embedded => "embedded",
            CoverSourceKind::Adjacent => "adjacent",
            CoverSourceKind::Imported => "imported",
            CoverSourceKind::Library => "library",
        }
    }
}

/// The source that wins for a track once precedence is applied.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ResolvedCover {
    Folder,
    Embedded,
    Adjacent,
    None,
}

/// Builds the manifest row for one piece of art. Pure: it hashes the raw source bytes and
/// records their size and dims, and never decodes or resizes - the hash is over the original
/// art, never a generated thumbnail, so the same source always dedups to one row. Dimensions
/// come pre-validated from read_image_dimensions; the assert guards against a zero slipping in.
pub fn normalize_cover(
    raw_bytes: &[u8],
    width: u32,
    height: u32,
    source_kind: CoverSourceKind,
    origin_path: Option<String>,
    created_at: i64,
) -> CoverRecord {
    debug_assert!(width > 0 && height > 0, "cover dimensions must be positive");

    CoverRecord {
        content_hash: blake3::hash(raw_bytes).to_hex().to_string(),
        source_kind: source_kind.as_str().to_string(),
        origin_path,
        width: width as i64,
        height: height as i64,
        byte_len: raw_bytes.len() as i64,
        created_at,
    }
}

/// Keys one piece of art the way the thumbnail cache names it: the blake3 hex of the raw bytes, plus
/// the size from the header alone. The scan and the cover resolver both key embedded art here, so a
/// stored key always finds the thumbnails the resolver wrote. None when the header does not read as
/// an image, which no thumbnail can be made from either.
pub fn art_key(raw_bytes: &[u8]) -> Option<ArtKey> {
    let (width, height) = read_image_dimensions(raw_bytes).ok()?;
    Some(ArtKey {
        hash: blake3::hash(raw_bytes).to_hex().to_string(),
        width: width as i64,
        height: height as i64,
    })
}

/// Picks the single cover source for a track. A folder cover the user set wins; otherwise the
/// track's own embedded art; otherwise an adjacent image on disk; otherwise nothing. The peek
/// still shows every available source - this only chooses the one resolved thumbnail.
pub fn resolve_track_cover(
    folder_set: bool,
    has_embedded: bool,
    has_adjacent: bool,
) -> ResolvedCover {
    if folder_set {
        ResolvedCover::Folder
    } else if has_embedded {
        ResolvedCover::Embedded
    } else if has_adjacent {
        ResolvedCover::Adjacent
    } else {
        ResolvedCover::None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_bytes_hash_the_same() {
        let a = normalize_cover(b"art-bytes", 10, 20, CoverSourceKind::Embedded, None, 1);
        let b = normalize_cover(b"art-bytes", 10, 20, CoverSourceKind::Adjacent, None, 2);
        assert_eq!(
            a.content_hash, b.content_hash,
            "the hash is over bytes only"
        );
    }

    #[test]
    fn different_bytes_hash_differently() {
        let a = normalize_cover(b"one", 1, 1, CoverSourceKind::Embedded, None, 1);
        let b = normalize_cover(b"two", 1, 1, CoverSourceKind::Embedded, None, 1);
        assert_ne!(a.content_hash, b.content_hash);
    }

    #[test]
    fn record_carries_dims_kind_and_len() {
        let rec = normalize_cover(
            b"payload",
            640,
            480,
            CoverSourceKind::Imported,
            Some("/pics/art.png".to_string()),
            77,
        );
        assert_eq!(rec.width, 640);
        assert_eq!(rec.height, 480);
        assert_eq!(rec.byte_len, 7);
        assert_eq!(rec.source_kind, "imported");
        assert_eq!(rec.origin_path.as_deref(), Some("/pics/art.png"));
        assert_eq!(rec.created_at, 77);
    }

    #[test]
    fn art_key_matches_the_manifest_hash_and_reads_the_header_size() {
        let bytes = test_support::png_bytes(40, 20);
        let key = art_key(&bytes).expect("a PNG keys");
        let rec = normalize_cover(&bytes, 40, 20, CoverSourceKind::Embedded, None, 1);
        assert_eq!(key.hash, rec.content_hash);
        assert_eq!((key.width, key.height), (40, 20));
        assert_eq!(art_key(b"not an image"), None);
    }

    #[test]
    fn precedence_folder_over_all() {
        assert_eq!(resolve_track_cover(true, true, true), ResolvedCover::Folder);
        assert_eq!(
            resolve_track_cover(true, false, false),
            ResolvedCover::Folder
        );
    }

    #[test]
    fn precedence_embedded_over_adjacent() {
        assert_eq!(
            resolve_track_cover(false, true, true),
            ResolvedCover::Embedded
        );
    }

    #[test]
    fn precedence_adjacent_then_none() {
        assert_eq!(
            resolve_track_cover(false, false, true),
            ResolvedCover::Adjacent
        );
        assert_eq!(
            resolve_track_cover(false, false, false),
            ResolvedCover::None
        );
    }
}
