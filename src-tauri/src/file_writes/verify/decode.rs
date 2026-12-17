/*
 * The decode check a trim passes: the temp is decoded in full by symphonia with gapless on, and must
 * give exactly the planned sample count. A format that stores the MD5 of its decoded audio (FLAC)
 * must store the planned one, and the decoded audio must match it. A decoder panic on the temp's
 * bytes refuses the file instead of taking the write down.
 */

// -- Library Imports --
use std::fs::File;
use std::io;
use std::panic::{self, AssertUnwindSafe};
use std::path::Path;

use symphonia::core::codecs::{DecoderOptions, VerificationCheck};
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

// -- Local Imports --
use super::{mismatch, Class, Refusal};
use crate::file_writes::container::pace::Pace;

/// Decodes `temp` and checks its frame count against `samples` and its MD5 against `md5`.
pub(super) fn check(
    temp: &Path,
    samples: u64,
    md5: Option<[u8; 16]>,
    pace: &mut Pace,
) -> Result<(), Refusal> {
    panic::catch_unwind(AssertUnwindSafe(|| decode(temp, samples, md5, pace)))
        .unwrap_or_else(|_| Err(unparsed("the decoder failed on the temp")))
}

fn decode(
    temp: &Path,
    samples: u64,
    md5: Option<[u8; 16]>,
    pace: &mut Pace,
) -> Result<(), Refusal> {
    let file = File::open(temp)?;
    let mut hint = Hint::new();
    if let Some(ext) = temp.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }
    let options = FormatOptions {
        enable_gapless: true,
        ..FormatOptions::default()
    };
    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let mut format = symphonia::default::get_probe()
        .format(&hint, mss, &options, &MetadataOptions::default())
        .map_err(|e| unparsed(&format!("the decoder cannot open the temp: {e}")))?
        .format;
    let track = format
        .default_track()
        .ok_or_else(|| unparsed("the temp has no audio track"))?;
    let track_id = track.id;
    let verify = DecoderOptions {
        verify: md5.is_some(),
    };
    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &verify)
        .map_err(|e| unparsed(&format!("no decoder for the temp: {e}")))?;

    let mut frames = 0u64;
    loop {
        let packet = match format.next_packet() {
            Ok(packet) => packet,
            Err(SymphoniaError::IoError(e)) if e.kind() == io::ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(unparsed(&format!("the temp does not demux: {e}"))),
        };
        if packet.track_id() != track_id {
            continue;
        }
        pace.advance(packet.data.len() as u64)?;
        let decoded = decoder
            .decode(&packet)
            .map_err(|e| unparsed(&format!("the temp does not decode: {e}")))?;
        frames += decoded.frames() as u64;
    }
    if frames != samples {
        let detail = format!("the temp decodes to {frames} samples, not {samples}");
        return Err(mismatch(Class::PayloadChange, detail));
    }
    let Some(md5) = md5 else {
        return Ok(());
    };
    let stored = match decoder.codec_params().verification_check {
        Some(VerificationCheck::Md5(stored)) => Some(stored),
        _ => None,
    };
    if stored != Some(md5) {
        let detail = "the temp does not store the planned MD5".to_string();
        return Err(mismatch(Class::PayloadChange, detail));
    }
    if decoder.finalize().verify_ok != Some(true) {
        let detail = "the decoded audio does not match its MD5".to_string();
        return Err(mismatch(Class::PayloadChange, detail));
    }
    Ok(())
}

fn unparsed(detail: &str) -> Refusal {
    mismatch(Class::Unparsed, detail.to_string())
}
