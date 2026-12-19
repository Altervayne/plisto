/*
 * The SEEKTABLE block a trim rewrites. Each point names a frame by its first sample, its byte
 * offset from the first frame and its sample count, so every point is moved to the frame that now
 * holds its sample. A point whose sample was cut, or that would repeat the point before it, becomes
 * a placeholder; placeholders stay placeholders and sort last, and the table keeps its length.
 */

// -- Local Imports --
use crate::file_writes::container::riff::trim::TrimError;

/// The length of one seek point.
pub const POINT_LEN: usize = 18;

/// The sample number of a placeholder point.
pub const PLACEHOLDER: u64 = u64::MAX;

/// A kept frame as the trimmed stream holds it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OutFrame {
    /// Its first sample in the trimmed stream.
    pub sample: u64,
    /// Its byte offset from the first frame.
    pub offset: u64,
    pub samples: u16,
}

/// The table `body` for a stream cut by `head` samples, whose kept frames of `block_size` samples
/// are `frames`.
pub fn rebuilt(
    body: &[u8],
    head: u64,
    block_size: u64,
    frames: &[OutFrame],
) -> Result<Vec<u8>, TrimError> {
    if !body.len().is_multiple_of(POINT_LEN) {
        return Err(TrimError::Layout("seektable length".to_string()));
    }
    let mut out = Vec::with_capacity(body.len());
    let mut placeholders = 0;
    let mut last = None;
    for point in body.as_chunks::<POINT_LEN>().0 {
        let sample = u64::from_be_bytes(point[..8].try_into().expect("eight bytes"));
        let target = match sample {
            PLACEHOLDER => None,
            s => s
                .checked_sub(head)
                .and_then(|s| frames.get((s / block_size) as usize)),
        };
        match target {
            Some(frame) if last != Some(frame.sample) => {
                out.extend_from_slice(&frame.sample.to_be_bytes());
                out.extend_from_slice(&frame.offset.to_be_bytes());
                out.extend_from_slice(&frame.samples.to_be_bytes());
                last = Some(frame.sample);
            }
            _ => placeholders += 1,
        }
    }
    for _ in 0..placeholders {
        out.extend_from_slice(&PLACEHOLDER.to_be_bytes());
        out.extend_from_slice(&[0; POINT_LEN - 8]);
    }
    Ok(out)
}
