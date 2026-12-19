/*
 * The signed content credential (C2PA) an ID3v2 tag can carry: a GEOB frame whose MIME type is the
 * manifest store's. Any edit to the file breaks its signature, so every write that rebuilds the tag
 * removes it as a named edit.
 */

// -- Library Imports --
use std::io::{Read, Seek, SeekFrom};

// -- Local Imports --
use super::rebuild::{Change, FrameEdit};
use super::{Tag, HEADER_LEN};
use crate::file_writes::verify::WalkError;

/// The MIME type of the GEOB frame that carries a C2PA manifest store.
pub const CREDENTIAL_MIME: &[u8] = b"application/x-c2pa-manifest-store";

/// The removals of every GEOB frame of `tag` that holds a content credential. They must be the last
/// GEOB frames, since removing an earlier one renumbers the ones after it; otherwise the tag is
/// `Unparsed`.
pub fn removals<R: Read + Seek>(reader: &mut R, tag: &Tag) -> Result<Vec<Change>, WalkError> {
    let geob: Vec<_> = tag.frames.iter().filter(|f| &f.id() == b"GEOB").collect();
    let mut found = Vec::new();
    for frame in &geob {
        // A frame with format flags may be compressed or encrypted, so its MIME type is not read.
        if frame.flags[1] != 0 {
            continue;
        }
        let body = frame.unit.range.start + HEADER_LEN..frame.unit.range.end;
        let want = 1 + CREDENTIAL_MIME.len() as u64 + 1;
        if body.end - body.start < want {
            continue;
        }
        let mut head = vec![0u8; want as usize];
        reader.seek(SeekFrom::Start(body.start))?;
        reader.read_exact(&mut head)?;
        let mime = &head[1..head.len() - 1];
        if mime.eq_ignore_ascii_case(CREDENTIAL_MIME) && head[head.len() - 1] == 0 {
            found.push(frame.unit.key.occurrence);
        }
    }
    let first_kept = geob.len() - found.len();
    if found.iter().any(|&n| (n as usize) < first_kept) {
        let detail = "a content credential before another GEOB frame".to_string();
        return Err(WalkError::Unparsed(detail));
    }
    Ok(found
        .into_iter()
        .map(|occurrence| Change {
            id: *b"GEOB",
            occurrence,
            edit: FrameEdit::Remove,
        })
        .collect())
}
