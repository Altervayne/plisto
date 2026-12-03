/*
 * The consent hash of a native plugin and the hold on what it covers. The hash binds `plugin.json` and
 * every loader input in the plugin folder tree, each read through a handle that shares read access
 * only. The plugin root and every folder on the way to a held file are held too, without delete
 * sharing, and every handle's final path must be the root's own path joined with the file's relative
 * path, so no link or swapped folder can put other bytes under a held name. While the handles stay
 * open nothing can write, rename or delete what was hashed, so the bytes Windows loads are the bytes
 * that were hashed. Other files are neither hashed nor held, so a plugin may keep data or logs in its
 * own folder without losing its consent.
 * The folder walk here is shared with the visualizer build key.
 */

// -- Library Imports --
use std::collections::BTreeSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

// -- Local Imports --
pub use pin::open_held;
use pin::{open_dir_held, plain_path, root_path, same_path};

mod pin;

/// The name endings, matched without case, of the files hashed and held: what the loader maps as code
/// (`.exe`, `.dll`) and what it reads to choose the libraries it loads (side-by-side `.manifest`
/// files, and the `<module>.config` application file of an exe or a library). Any other `.config`
/// is the plugin's own data.
pub const CODE_SUFFIXES: [&str; 5] = [".exe", ".dll", ".manifest", ".exe.config", ".dll.config"];

// A file or folder named `<module>.local` beside an exe or a library makes the loader look for
// libraries in it first, so a tree that holds one is refused outright. Any other `.local` name is
// the plugin's own data.
const DOT_LOCAL_SUFFIXES: [&str; 2] = [".exe.local", ".dll.local"];

// Keeps a native consent hash apart from the manifest-only hash of a UI plugin.
const DOMAIN: &[u8] = b"plisto.native-consent.v1";

const MANIFEST_FILE: &str = "plugin.json";

/// Open handles on a native plugin's hashed files and the folders above them. Dropping it releases
/// them.
#[derive(Debug, Default)]
pub struct CodeHold {
    files: Vec<fs::File>,
    dirs: Vec<fs::File>,
    // The held root as Windows resolves it, with every link above it followed.
    root: PathBuf,
}

impl CodeHold {
    /// How many files are held, folders aside.
    pub fn len(&self) -> usize {
        self.files.len()
    }

    pub fn is_empty(&self) -> bool {
        self.files.is_empty()
    }

    /// The held plugin folder as Windows resolves it. A launch goes through this path, never the one
    /// it was reached by, so no link above the folder can be repointed between the hold and the spawn.
    /// None for a hold that holds nothing.
    pub fn root(&self) -> Option<&Path> {
        (!self.root.as_os_str().is_empty()).then_some(self.root.as_path())
    }
}

/// Every file under `dir` as its `/`-separated relative path and its full path, in sorted path order.
/// Anything that is not a plain file, a folder or a link, goes to `seen` with its relative path first,
/// and an error from `seen` ends the walk; folders are then entered, links are not.
pub fn walk(
    dir: &Path,
    seen: &mut dyn FnMut(&str, &fs::FileType) -> io::Result<()>,
) -> io::Result<Vec<(String, PathBuf)>> {
    let mut files = Vec::new();
    collect(dir, "", seen, &mut files)?;
    files.sort();
    Ok(files)
}

fn collect(
    dir: &Path,
    prefix: &str,
    seen: &mut dyn FnMut(&str, &fs::FileType) -> io::Result<()>,
    out: &mut Vec<(String, PathBuf)>,
) -> io::Result<()> {
    for item in fs::read_dir(dir)? {
        let item = item?;
        let name = item.file_name().to_string_lossy().into_owned();
        let rel = format!("{prefix}{name}");
        let kind = item.file_type()?;
        if kind.is_file() {
            out.push((rel, item.path()));
            continue;
        }
        seen(&rel, &kind)?;
        if kind.is_dir() {
            collect(&item.path(), &format!("{rel}/"), seen, out)?;
        }
    }
    Ok(())
}

/// Whether the last part of `rel` ends with one of `suffixes`, without case.
fn ends_with_any(rel: &str, suffixes: &[&str]) -> bool {
    let name = rel.rsplit('/').next().unwrap_or(rel).to_ascii_lowercase();
    suffixes.iter().any(|suffix| name.ends_with(suffix))
}

/// Whether `rel` names a hashed file.
pub fn is_code(rel: &str) -> bool {
    ends_with_any(rel, &CODE_SUFFIXES)
}

/// `rel` as a path under `dir`, one component at a time.
fn under(dir: &Path, rel: &str) -> PathBuf {
    let mut path = dir.to_path_buf();
    path.extend(rel.split('/'));
    path
}

fn refuse_dot_local(rel: &str) -> io::Result<()> {
    if ends_with_any(rel, &DOT_LOCAL_SUFFIXES) {
        return Err(io::Error::other(format!(
            "'{rel}' would redirect the libraries the plugin loads"
        )));
    }
    Ok(())
}

/// The consent hash of the native plugin in `dir`: blake3 over a domain tag, the manifest bytes, then
/// each hashed file's relative path, size and bytes in sorted path order. `manifest` is the handle
/// `bytes` were read through with `open_held`. Returns the hash with the hold on every hashed file,
/// the manifest's handle among them. A link or a `.local` entry anywhere in the tree is refused.
pub fn consent_hash(
    dir: &Path,
    manifest: fs::File,
    bytes: &[u8],
) -> io::Result<(String, CodeHold)> {
    let mut seen = |rel: &str, kind: &fs::FileType| {
        refuse_dot_local(rel)?;
        if kind.is_dir() {
            Ok(())
        } else {
            Err(io::Error::other(format!("'{rel}' is a link")))
        }
    };
    let files = walk(dir, &mut seen)?;
    for (rel, _) in &files {
        refuse_dot_local(rel)?;
    }
    hash_held(dir, manifest, bytes, &files)
}

/// Holds the root, then each hashed file of the walk and the folders on its way, checking every
/// handle's final path against the root's, and hashes the files through their handles.
fn hash_held(
    dir: &Path,
    manifest: fs::File,
    bytes: &[u8],
    files: &[(String, PathBuf)],
) -> io::Result<(String, CodeHold)> {
    let root = open_dir_held(dir)?;
    let base = root_path(dir, &root)?;
    same_path(&manifest, &base, MANIFEST_FILE)?;
    let mut hasher = blake3::Hasher::new();
    hasher.update(DOMAIN);
    hasher.update(&(bytes.len() as u64).to_le_bytes());
    hasher.update(bytes);
    let mut hold = CodeHold {
        files: vec![manifest],
        dirs: vec![root],
        root: plain_path(&base),
    };
    let mut held_dirs = BTreeSet::new();
    for (rel, _) in files.iter().filter(|(rel, _)| is_code(rel)) {
        let parts: Vec<&str> = rel.split('/').collect();
        for depth in 1..parts.len() {
            let folder = parts[..depth].join("/");
            if held_dirs.insert(folder.clone()) {
                let handle = open_dir_held(&under(dir, &folder)).map_err(|e| {
                    io::Error::new(e.kind(), format!("cannot hold '{folder}': {e}"))
                })?;
                same_path(&handle, &base, &folder)?;
                hold.dirs.push(handle);
            }
        }
        let file = open_held(&under(dir, rel))
            .map_err(|e| io::Error::new(e.kind(), format!("cannot hold '{rel}': {e}")))?;
        same_path(&file, &base, rel)?;
        let size = file.metadata()?.len();
        hasher.update(&(rel.len() as u64).to_le_bytes());
        hasher.update(rel.as_bytes());
        hasher.update(&size.to_le_bytes());
        hasher.update_reader(&file)?;
        hold.files.push(file);
    }
    Ok((hasher.finalize().to_hex().to_string(), hold))
}

#[cfg(test)]
mod tests;
