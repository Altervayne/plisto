/*
 * The STREAMINFO block a trim rewrites: the total sample count, the smallest and largest frame and
 * the MD5 of the decoded audio change with the cut; the block sizes and the format stay. The MD5 is
 * taken as FLAC defines it: over the decoded samples, interleaved, each as a signed little-endian
 * integer of its whole bytes. The frames are decoded with symphonia's FLAC decoder, which knows
 * nothing of the file around them.
 */

// -- Library Imports --
use std::ops::RangeInclusive;
use std::panic::{self, AssertUnwindSafe};

use symphonia::core::audio::{AudioBufferRef, Signal};
use symphonia::core::checksum::Md5;
use symphonia::core::codecs::{CodecParameters, Decoder, DecoderOptions, CODEC_TYPE_FLAC};
use symphonia::core::formats::Packet;
use symphonia::core::io::Monitor;

// -- Local Imports --
use crate::file_writes::container::riff::trim::TrimError;

/// The length of a STREAMINFO body.
pub const LEN: usize = 34;

/// The fields of a STREAMINFO body a trim reads.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StreamInfo {
    pub max_block: u32,
    pub sample_rate: u32,
    pub bits: u32,
    /// The total sample count per channel; 0 when the encoder did not know it.
    pub total: u64,
}

/// Reads a STREAMINFO body of `LEN` bytes.
pub fn parse(body: &[u8]) -> StreamInfo {
    let packed = u64::from_be_bytes(body[10..18].try_into().expect("eight bytes"));
    StreamInfo {
        max_block: u32::from(u16::from_be_bytes([body[2], body[3]])),
        sample_rate: (packed >> 44) as u32,
        bits: ((packed >> 36) & 0x1F) as u32 + 1,
        total: packed & ((1 << 36) - 1),
    }
}

/// `body` with the total sample count, the frame sizes and the MD5 of a trimmed stream.
pub fn rewritten(
    body: &[u8],
    total: u64,
    frame_sizes: RangeInclusive<u32>,
    md5: [u8; 16],
) -> Result<Vec<u8>, TrimError> {
    let too_large = |what: &str| TrimError::Layout(format!("{what} does not fit streaminfo"));
    if total >= 1 << 36 {
        return Err(too_large("the sample count"));
    }
    if *frame_sizes.end() >= 1 << 24 {
        return Err(too_large("a frame"));
    }
    let mut out = body.to_vec();
    out[4..7].copy_from_slice(&frame_sizes.start().to_be_bytes()[1..]);
    out[7..10].copy_from_slice(&frame_sizes.end().to_be_bytes()[1..]);
    let packed = u64::from_be_bytes(body[10..18].try_into().expect("eight bytes"));
    let packed = (packed & !((1 << 36) - 1)) | total;
    out[10..18].copy_from_slice(&packed.to_be_bytes());
    out[18..34].copy_from_slice(&md5);
    Ok(out)
}

/// The MD5 of the audio of the frames fed to it, in order.
pub struct AudioMd5 {
    decoder: Box<dyn Decoder>,
    md5: Md5,
    bits: u32,
    samples: Vec<u8>,
}

impl AudioMd5 {
    /// A digest for the frames of the stream that `streaminfo` describes.
    pub fn new(streaminfo: &[u8]) -> Result<Self, TrimError> {
        let mut params = CodecParameters::new();
        params
            .for_codec(CODEC_TYPE_FLAC)
            .with_extra_data(streaminfo.to_vec().into_boxed_slice());
        let decoder = symphonia::default::get_codecs()
            .make(&params, &DecoderOptions::default())
            .map_err(|e| TrimError::Layout(format!("no flac decoder: {e}")))?;
        Ok(AudioMd5 {
            decoder,
            md5: Md5::default(),
            bits: parse(streaminfo).bits,
            samples: Vec::new(),
        })
    }

    /// Decodes the frame `bytes` and adds its samples. A decoder panic on the bytes refuses the
    /// file instead of taking the write down.
    pub fn feed(&mut self, bytes: &[u8]) -> Result<(), TrimError> {
        panic::catch_unwind(AssertUnwindSafe(|| self.decode(bytes))).unwrap_or_else(|_| {
            Err(TrimError::Layout(
                "the decoder failed on a frame".to_string(),
            ))
        })
    }

    fn decode(&mut self, bytes: &[u8]) -> Result<(), TrimError> {
        let packet = Packet::new_from_slice(0, 0, 0, bytes);
        let decoded = self
            .decoder
            .decode(&packet)
            .map_err(|e| TrimError::Layout(format!("a frame does not decode: {e}")))?;
        let AudioBufferRef::S32(buf) = decoded else {
            return Err(TrimError::Layout(
                "a frame decodes to other samples".to_string(),
            ));
        };
        // The decoder widens every sample to 32 bits; the shift takes it back to its own width.
        let shift = 32 - self.bits;
        let width = self.bits.div_ceil(8) as usize;
        let channels = buf.spec().channels.count();
        self.samples.clear();
        for i in 0..buf.frames() {
            for ch in 0..channels {
                let sample = buf.chan(ch)[i] >> shift;
                self.samples
                    .extend_from_slice(&sample.to_le_bytes()[..width]);
            }
        }
        self.md5.process_buf_bytes(&self.samples);
        Ok(())
    }

    pub fn finish(&self) -> [u8; 16] {
        self.md5.md5()
    }
}
