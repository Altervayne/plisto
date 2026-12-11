/*
 * The content-addressed cover cache. A generated thumb lives at
 * <covers_dir>/<content_hash>_<edge>.jpg, so a warm hit is a Path::exists with no decode and no
 * DB touch. The original full-resolution art lives beside it at <content_hash>.orig, kept verbatim
 * so export can embed real art even after the user moves or deletes the file they picked. The
 * in-flight guard collapses a burst of identical requests to a single decode: concurrent callers
 * for the same key wait on the first instead of each re-decoding the same art. Every write goes
 * through a temp file then renames, so a reader never sees a half-written file.
 */

// -- Library Imports --
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Condvar, Mutex};

use image::{DynamicImage, ImageError, RgbImage};

// -- Local Imports --
use super::thumbnail::{encode_rgb, encode_thumb, thumbnail};

/// Serializes generation of identical thumbnails. A key is held while its thumbnail decodes and
/// writes; other callers for the same key wait until it is released and then find a warm file.
/// Keyed by `<content_hash>_<edge>`.
#[derive(Default)]
pub struct InFlightGuard {
    active: Mutex<HashSet<String>>,
    freed: Condvar,
}

impl InFlightGuard {
    /// Claims `key`, blocking while another caller holds it. The returned claim releases the key
    /// and wakes waiters when dropped.
    fn claim(&self, key: &str) -> Claim<'_> {
        let mut active = self.active.lock().unwrap();
        while active.contains(key) {
            active = self.freed.wait(active).unwrap();
        }
        active.insert(key.to_string());
        Claim {
            guard: self,
            key: key.to_string(),
        }
    }
}

/// The RAII release for one claimed key.
struct Claim<'a> {
    guard: &'a InFlightGuard,
    key: String,
}

impl Drop for Claim<'_> {
    fn drop(&mut self) {
        self.guard.active.lock().unwrap().remove(&self.key);
        self.guard.freed.notify_all();
    }
}

/// The cache path for a thumbnail of the given content hash at the given longest edge.
pub fn thumb_cache_path(covers_dir: &Path, content_hash: &str, max_edge: u32) -> PathBuf {
    covers_dir.join(format!("{content_hash}_{max_edge}.jpg"))
}

/// The cache path for the verbatim full-resolution blob of the given content hash. It sits beside
/// the thumbnails, keyed by the same hash, and keeps the original bytes and format for embedding.
pub fn full_res_cache_path(covers_dir: &Path, content_hash: &str) -> PathBuf {
    covers_dir.join(format!("{content_hash}.orig"))
}

/// Reads the verbatim full-resolution blob for `content_hash`, integrity-checked against the
/// recorded byte length then the content hash, so a truncated or swapped file reads as absent
/// rather than corrupt art. None when the blob is missing or fails either check.
pub fn read_full_res_blob(covers_dir: &Path, content_hash: &str, byte_len: i64) -> Option<Vec<u8>> {
    let bytes = std::fs::read(full_res_cache_path(covers_dir, content_hash)).ok()?;
    if bytes.len() as i64 != byte_len {
        return None;
    }
    if blake3::hash(&bytes).to_hex().to_string() != content_hash {
        return None;
    }
    Some(bytes)
}

/// Stores `raw_bytes` verbatim as the full-resolution blob for `content_hash`, returning its path.
/// Content-addressed and idempotent: a blob already present is left untouched, never rewritten, so
/// the original bytes and format are preserved for embedding. The guard serializes an identical
/// concurrent store. Errors only when the cache cannot be written.
pub fn ensure_full_res(
    covers_dir: &Path,
    content_hash: &str,
    raw_bytes: &[u8],
    guard: &InFlightGuard,
) -> Result<PathBuf, String> {
    let path = full_res_cache_path(covers_dir, content_hash);
    if path.exists() {
        return Ok(path);
    }

    let key = format!("{content_hash}_orig");
    let _claim = guard.claim(&key);

    // The winner of the race may have written it while this caller waited on the guard.
    if path.exists() {
        return Ok(path);
    }

    write_atomic(&path, raw_bytes)?;
    Ok(path)
}

/// Ensures a thumbnail of `raw_bytes` at `max_edge` exists in the cache and returns its path. A
/// warm file is returned untouched, without decoding or rewriting. On a miss, one caller decodes
/// and writes while identical concurrent callers wait through the guard. Errors when the source
/// cannot be decoded or the cache cannot be written.
pub fn ensure_thumb(
    covers_dir: &Path,
    content_hash: &str,
    raw_bytes: &[u8],
    max_edge: u32,
    guard: &InFlightGuard,
) -> Result<PathBuf, String> {
    let path = thumb_cache_path(covers_dir, content_hash, max_edge);
    if path.exists() {
        return Ok(path);
    }

    let key = format!("{content_hash}_{max_edge}");
    let _claim = guard.claim(&key);

    // The winner of the race may have written it while this caller waited on the guard.
    if path.exists() {
        return Ok(path);
    }

    let encoded = thumbnail(raw_bytes, max_edge).map_err(|e| e.to_string())?;
    write_atomic(&path, &encoded)?;
    Ok(path)
}

/// `ensure_thumb` at each of `edges`, from an image the caller already decoded from the bytes
/// `content_hash` names, so several sizes cost one decode. Warm sizes are left untouched.
pub fn ensure_thumbs_from(
    covers_dir: &Path,
    content_hash: &str,
    decoded: &DynamicImage,
    edges: &[u32],
    guard: &InFlightGuard,
) -> Result<(), String> {
    ensure_each(covers_dir, content_hash, edges, guard, |max_edge| {
        encode_thumb(decoded, max_edge)
    })
}

/// Stores `encoded`, a JPEG already drawn at `max_edge`, as the thumbnail of `content_hash` at that edge.
/// A warm file is left untouched.
pub fn store_thumb(
    covers_dir: &Path,
    content_hash: &str,
    max_edge: u32,
    encoded: &[u8],
    guard: &InFlightGuard,
) -> Result<PathBuf, String> {
    ensure_each(covers_dir, content_hash, &[max_edge], guard, |_| {
        Ok(encoded.to_vec())
    })?;
    Ok(thumb_cache_path(covers_dir, content_hash, max_edge))
}

/// The folder automatic cover renders live in, apart from content-hashed art, so pruning renders never
/// touches real art.
pub fn auto_dir(covers_dir: &Path) -> PathBuf {
    covers_dir.join("auto")
}

/// The cache path for an automatic cover render of `key` at `edge`.
pub fn auto_cover_path(covers_dir: &Path, key: &str, edge: u32) -> PathBuf {
    auto_dir(covers_dir).join(format!("{key}_{edge}.jpg"))
}

/// Stores `encoded`, a JPEG already drawn at `edge`, as the automatic cover render of `key`.
pub fn store_auto_render(
    covers_dir: &Path,
    key: &str,
    edge: u32,
    encoded: &[u8],
) -> Result<PathBuf, String> {
    std::fs::create_dir_all(auto_dir(covers_dir)).map_err(|e| e.to_string())?;
    let path = auto_cover_path(covers_dir, key, edge);
    write_atomic(&path, encoded)?;
    Ok(path)
}

/// `ensure_thumbs_from` for pixels already scaled to each edge, given as `(edge, pixels)`.
pub fn ensure_scaled_thumbs(
    covers_dir: &Path,
    content_hash: &str,
    scaled: &[(u32, RgbImage)],
    guard: &InFlightGuard,
) -> Result<(), String> {
    for (max_edge, rgb) in scaled {
        ensure_each(covers_dir, content_hash, &[*max_edge], guard, |_| {
            encode_rgb(rgb)
        })?;
    }
    Ok(())
}

// Writes the thumbnail `encode` makes for each of `edges` that is not warm yet.
fn ensure_each(
    covers_dir: &Path,
    content_hash: &str,
    edges: &[u32],
    guard: &InFlightGuard,
    encode: impl Fn(u32) -> Result<Vec<u8>, ImageError>,
) -> Result<(), String> {
    for &max_edge in edges {
        let path = thumb_cache_path(covers_dir, content_hash, max_edge);
        if path.exists() {
            continue;
        }
        let key = format!("{content_hash}_{max_edge}");
        let _claim = guard.claim(&key);
        if path.exists() {
            continue;
        }
        let encoded = encode(max_edge).map_err(|e| e.to_string())?;
        write_atomic(&path, &encoded)?;
    }
    Ok(())
}

/// Writes `bytes` to `path` by staging a temp file beside it and renaming into place, so a
/// concurrent reader sees either the old file or the whole new one, never a partial write. The
/// temp name extends the target's own extension so the caller's suffix is preserved.
fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let tmp_ext = match path.extension().and_then(|e| e.to_str()) {
        Some(ext) => format!("{ext}.tmp"),
        None => "tmp".to_string(),
    };
    let tmp = path.with_extension(tmp_ext);
    std::fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{DynamicImage, ImageFormat, Rgb, RgbImage};
    use std::io::Cursor;
    use std::sync::atomic::{AtomicU32, Ordering};

    // A unique throwaway directory under the system temp dir, removed on drop.
    struct TempDir {
        path: PathBuf,
    }

    impl TempDir {
        fn new() -> Self {
            static COUNTER: AtomicU32 = AtomicU32::new(0);
            let n = COUNTER.fetch_add(1, Ordering::Relaxed);
            let nanos = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let path = std::env::temp_dir()
                .join(format!("plisto_cache_{}_{n}_{nanos}", std::process::id()));
            std::fs::create_dir_all(&path).unwrap();
            Self { path }
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.path);
        }
    }

    // A solid-colour PNG of the given size, in memory.
    fn png_bytes(width: u32, height: u32) -> Vec<u8> {
        let img = RgbImage::from_pixel(width, height, Rgb([10, 120, 200]));
        let mut buf = Cursor::new(Vec::new());
        DynamicImage::ImageRgb8(img)
            .write_to(&mut buf, ImageFormat::Png)
            .unwrap();
        buf.into_inner()
    }

    fn hash(bytes: &[u8]) -> String {
        blake3::hash(bytes).to_hex().to_string()
    }

    #[test]
    fn same_bytes_and_size_yield_the_same_path() {
        let dir = TempDir::new();
        let guard = InFlightGuard::default();
        let bytes = png_bytes(40, 40);
        let h = hash(&bytes);

        let a = ensure_thumb(&dir.path, &h, &bytes, 16, &guard).unwrap();
        let b = ensure_thumb(&dir.path, &h, &bytes, 16, &guard).unwrap();
        assert_eq!(a, b);
    }

    #[test]
    fn a_warm_file_is_not_regenerated() {
        let dir = TempDir::new();
        let guard = InFlightGuard::default();
        let bytes = png_bytes(40, 40);
        let h = hash(&bytes);

        let path = ensure_thumb(&dir.path, &h, &bytes, 16, &guard).unwrap();
        let first_mtime = std::fs::metadata(&path).unwrap().modified().unwrap();

        // Feeding garbage on the warm path must be a no-op: the existing file is returned without
        // any decode, so undecodable bytes never surface as an error and the file is untouched.
        let again = ensure_thumb(&dir.path, &h, b"not an image", 16, &guard).unwrap();
        assert_eq!(again, path);
        let second_mtime = std::fs::metadata(&path).unwrap().modified().unwrap();
        assert_eq!(first_mtime, second_mtime, "the warm file is not rewritten");
    }

    #[test]
    fn a_different_size_is_a_different_path() {
        let dir = TempDir::new();
        let guard = InFlightGuard::default();
        let bytes = png_bytes(40, 40);
        let h = hash(&bytes);

        let small = ensure_thumb(&dir.path, &h, &bytes, 16, &guard).unwrap();
        let large = ensure_thumb(&dir.path, &h, &bytes, 32, &guard).unwrap();
        assert_ne!(small, large);
    }

    #[test]
    fn undecodable_source_errors_on_a_cold_miss() {
        let dir = TempDir::new();
        let guard = InFlightGuard::default();
        assert!(ensure_thumb(&dir.path, "deadbeef", b"not an image", 16, &guard).is_err());
    }

    #[test]
    fn full_res_stores_the_original_bytes_verbatim() {
        let dir = TempDir::new();
        let guard = InFlightGuard::default();
        // Arbitrary bytes, not an image: the full-res store never decodes, it keeps them as-is.
        let bytes = b"\x89PNG\r\n\x1a\n and then some raw original bytes".to_vec();
        let h = hash(&bytes);

        let path = ensure_full_res(&dir.path, &h, &bytes, &guard).unwrap();
        assert_eq!(path, full_res_cache_path(&dir.path, &h));
        assert_eq!(
            std::fs::read(&path).unwrap(),
            bytes,
            "the blob is byte-for-byte"
        );
    }

    #[test]
    fn full_res_is_content_addressed_and_not_rewritten() {
        let dir = TempDir::new();
        let guard = InFlightGuard::default();
        let bytes = png_bytes(40, 40);
        let h = hash(&bytes);

        let path = ensure_full_res(&dir.path, &h, &bytes, &guard).unwrap();
        let first_mtime = std::fs::metadata(&path).unwrap().modified().unwrap();

        // A second store under the same hash is a no-op, even fed different bytes: the blob is
        // keyed by hash and never overwritten.
        let again = ensure_full_res(&dir.path, &h, b"different bytes", &guard).unwrap();
        assert_eq!(again, path);
        let second_mtime = std::fs::metadata(&path).unwrap().modified().unwrap();
        assert_eq!(
            first_mtime, second_mtime,
            "the stored blob is not rewritten"
        );
        assert_eq!(
            std::fs::read(&path).unwrap(),
            bytes,
            "the original bytes stand"
        );
    }
}
