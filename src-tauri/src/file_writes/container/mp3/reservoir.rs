/*
 * Where a gapless MP3 head cut starts. A Layer III frame may read part of its main data from the
 * frames before it (the bit reservoir), and its first granule overlaps the last granule of the frame
 * before it. So the frame holding the first kept sample needs the frame before it decoded right, and
 * that frame needs the frames its main_data_begin reaches into. The kept stream starts at the first
 * of those; the samples they decode to, wrong or not, sit inside the new encoder delay, which the
 * decoder drops. The delay field holds 12 bits, so a cut that needs more refuses.
 */

// -- Local Imports --
use super::frames::Frame;

/// The samples a Layer III decoder outputs before the first encoded sample, on top of the encoder
/// delay a LAME tag stores.
pub const DECODER_DELAY: u64 = 529;

/// The largest encoder delay or padding a LAME tag holds.
pub const MAX_DELAY: u64 = 4095;

/// The start of a kept stream: its first frame and the encoder delay it stores.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Head {
    pub first: usize,
    pub delay: u64,
}

/// The head of the stream that keeps the decoded samples from `start` of `frames`, whose LAME tag
/// stores `delay` and whose frames hold `spf` samples each. Err carries the delay the cut would need
/// when it is over `MAX_DELAY`.
pub fn head(frames: &[Frame], start: u64, delay: u64, spf: u64) -> Result<Head, u64> {
    let holding = (start + delay + DECODER_DELAY) / spf;
    let first = match holding.checked_sub(1) {
        Some(before) => {
            let before = before as usize;
            before - frames_needed(frames, before)
        }
        None => 0,
    };
    let new_delay = start + delay - first as u64 * spf;
    match new_delay <= MAX_DELAY {
        true => Ok(Head {
            first,
            delay: new_delay,
        }),
        false => Err(new_delay),
    }
}

/// How many frames before `frame` hold the main data bytes its main_data_begin reaches back into.
/// All the frames before it when they hold fewer bytes, as at the start of a stream.
pub fn frames_needed(frames: &[Frame], frame: usize) -> usize {
    let need = u32::from(frames[frame].main_data_begin);
    let mut held = 0u32;
    for (n, before) in frames[..frame].iter().rev().enumerate() {
        if held >= need {
            return n;
        }
        held += before.main_len;
    }
    frame
}
