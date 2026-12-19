/*
 * The CUESHEET block a trim rewrites. Track offsets count samples from the start of the stream and
 * move back by the head cut; index points count from their track and stay. The lead-out, the last
 * track, moves to the new end. A track or index point in the removed part refuses the trim, and so
 * does a CD cue sheet whose offsets would leave the 588-sample grid of CD frames.
 */

// -- Local Imports --
use crate::file_writes::container::riff::trim::TrimError;

/// Where the track count sits, after the catalog number, the lead-in, the CD flag and the reserved
/// bytes.
const TRACKS_AT: usize = 128 + 8 + 1 + 258;

/// Where the CD flag sits.
const CD_AT: usize = 128 + 8;

/// The length of a track before its index points, and of one index point.
const TRACK_LEN: usize = 36;
const INDEX_LEN: usize = 12;

/// The samples of one CD frame, which every offset of a CD cue sheet is a multiple of.
const CD_FRAME: u64 = 588;

/// A rewritten cue sheet and how many tracks it holds before the lead-out.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Shifted {
    pub body: Vec<u8>,
    pub tracks: u32,
}

/// The cue sheet `body` for a stream that keeps the samples `head..end`.
pub fn shifted(body: &[u8], head: u64, end: u64) -> Result<Shifted, TrimError> {
    let short = || TrimError::Layout("short cuesheet".to_string());
    let n = usize::from(*body.get(TRACKS_AT).ok_or_else(short)?);
    if n == 0 {
        return Err(TrimError::Layout("a cuesheet with no track".to_string()));
    }
    let cd = body[CD_AT] & 0x80 != 0;
    let mut out = body.to_vec();
    let mut at = TRACKS_AT + 1;
    for i in 0..n {
        let track = body.get(at..at + TRACK_LEN).ok_or_else(short)?;
        let offset = be64(track, 0);
        let indexes = usize::from(track[35]);
        let points = body
            .get(at + TRACK_LEN..at + TRACK_LEN + indexes * INDEX_LEN)
            .ok_or_else(short)?;
        let moved = match i + 1 == n {
            true => end - head,
            false => {
                let what = format!("track {}", track[8]);
                let start = point(offset, head, end, &what)?;
                for index in points.as_chunks::<INDEX_LEN>().0 {
                    let at = offset.checked_add(be64(index, 0)).ok_or_else(short)?;
                    point(at, head, end, &format!("{what} index {}", index[8]))?;
                }
                start
            }
        };
        if cd && moved % CD_FRAME != 0 {
            return Err(TrimError::Layout(
                "a CD cuesheet off the CD frame grid".to_string(),
            ));
        }
        out[at..at + 8].copy_from_slice(&moved.to_be_bytes());
        at += TRACK_LEN + indexes * INDEX_LEN;
    }
    if at != body.len() {
        return Err(TrimError::Layout("bytes after the cuesheet".to_string()));
    }
    Ok(Shifted {
        body: out,
        tracks: n as u32 - 1,
    })
}

// A position kept by the cut, moved back by the head; `end` itself is the new end and is kept.
fn point(at: u64, head: u64, end: u64, what: &str) -> Result<u64, TrimError> {
    match (head..=end).contains(&at) {
        true => Ok(at - head),
        false => Err(TrimError::PointInCut(format!("{what} at {at}"))),
    }
}

fn be64(bytes: &[u8], at: usize) -> u64 {
    u64::from_be_bytes(bytes[at..at + 8].try_into().expect("eight bytes"))
}
