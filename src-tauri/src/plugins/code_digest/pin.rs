/*
 * The handles behind a code hold, and the check that each one is where its name says. A handle opened
 * by path can still land outside the plugin folder when a folder on that path was swapped for a link
 * before the open, so each handle's final path is read back from Windows and compared with the held
 * root's own path joined with the expected relative path.
 */

// -- Library Imports --
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

/// Opens `path` for reading, sharing read access only, without following a final link. The handle
/// itself is checked, so the file read is the file held.
#[cfg(windows)]
pub fn open_held(path: &Path) -> io::Result<fs::File> {
    use std::os::windows::fs::OpenOptionsExt;
    use windows::Win32::Storage::FileSystem::{FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_READ};
    let file = fs::OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ.0)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT.0)
        .open(path)?;
    let meta = file.metadata()?;
    if crate::plugins::frame_host::is_reparse_point(&meta) || !meta.is_file() {
        return Err(io::Error::other("not a plain file"));
    }
    Ok(file)
}

/// Opens the folder `path` without following a link and without delete sharing, so it cannot be
/// renamed, deleted or swapped while held. Files inside it can still be written, created and renamed.
#[cfg(windows)]
pub fn open_dir_held(path: &Path) -> io::Result<fs::File> {
    use std::os::windows::fs::OpenOptionsExt;
    use windows::Win32::Storage::FileSystem::{
        FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_READ, FILE_SHARE_WRITE,
    };
    let dir = fs::OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ.0 | FILE_SHARE_WRITE.0)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT.0 | FILE_FLAG_BACKUP_SEMANTICS.0)
        .open(path)?;
    let meta = dir.metadata()?;
    if crate::plugins::frame_host::is_reparse_point(&meta) || !meta.is_dir() {
        return Err(io::Error::other("not a plain folder"));
    }
    Ok(dir)
}

/// The final path Windows resolves the handle to, normalized, as a DOS path.
#[cfg(windows)]
fn final_path(handle: &fs::File) -> io::Result<String> {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{
        GetFinalPathNameByHandleW, FILE_NAME_NORMALIZED, GETFINALPATHNAMEBYHANDLE_FLAGS,
        VOLUME_NAME_DOS,
    };
    let mut buf = vec![0u16; 512];
    loop {
        // Safety: the handle stays open for the call, and the buffer is a live slice it writes into.
        let len = unsafe {
            GetFinalPathNameByHandleW(
                HANDLE(handle.as_raw_handle()),
                &mut buf,
                GETFINALPATHNAMEBYHANDLE_FLAGS(FILE_NAME_NORMALIZED.0 | VOLUME_NAME_DOS.0),
            )
        } as usize;
        if len == 0 {
            return Err(io::Error::last_os_error());
        }
        if len < buf.len() {
            return Ok(String::from_utf16_lossy(&buf[..len]));
        }
        buf.resize(len + 1, 0);
    }
}

/// The final path of the held root `root`, opened from `dir`. Refused unless it is where `dir` sits in
/// its parent folder, so a root swapped for a link between its check and its open is caught.
#[cfg(windows)]
pub fn root_path(dir: &Path, root: &fs::File) -> io::Result<String> {
    let parent = dir
        .parent()
        .ok_or_else(|| io::Error::other("the plugin folder has no parent"))?;
    let name = dir
        .file_name()
        .ok_or_else(|| io::Error::other("the plugin folder has no name"))?;
    let expected = fs::canonicalize(parent)?.join(name);
    let found = final_path(root)?;
    if !found.eq_ignore_ascii_case(&expected.to_string_lossy()) {
        return Err(io::Error::other("the plugin folder resolves elsewhere"));
    }
    Ok(found)
}

/// A final path without its verbatim prefix, as a program path and a working folder take it.
pub fn plain_path(found: &str) -> PathBuf {
    if let Some(share) = found.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{share}"));
    }
    PathBuf::from(found.strip_prefix(r"\\?\").unwrap_or(found))
}

/// Refuses `handle` unless its final path is `base` joined with the `/`-separated `rel`.
#[cfg(windows)]
pub fn same_path(handle: &fs::File, base: &str, rel: &str) -> io::Result<()> {
    let expected = format!("{base}\\{}", rel.replace('/', "\\"));
    if !final_path(handle)?.eq_ignore_ascii_case(&expected) {
        return Err(io::Error::other(format!(
            "'{rel}' resolves outside the plugin folder"
        )));
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn open_held(path: &Path) -> io::Result<fs::File> {
    fs::File::open(path)
}

#[cfg(not(windows))]
pub fn open_dir_held(path: &Path) -> io::Result<fs::File> {
    fs::File::open(path)
}

#[cfg(not(windows))]
pub fn root_path(dir: &Path, _root: &fs::File) -> io::Result<String> {
    Ok(dir.to_string_lossy().into_owned())
}

#[cfg(not(windows))]
pub fn same_path(_handle: &fs::File, _base: &str, _rel: &str) -> io::Result<()> {
    Ok(())
}
