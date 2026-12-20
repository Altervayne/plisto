/*
 * The duration the scan will read from a planned MP3, before any byte is written. The scan's tag
 * reader takes it from the Xing frame count when there is one and estimates it from the bitrate and
 * the last frame header otherwise, so the planned output is read by the same reader through a view
 * of the plan's pieces: copies read from the source, new bytes from memory.
 */

// -- Library Imports --
use std::io::{self, BufReader, Read, Seek, SeekFrom};

use lofty::config::ParseOptions;
use lofty::mpeg::MpegFile;
use lofty::prelude::AudioFile;

// -- Local Imports --
use crate::file_writes::container::Piece;

/// The duration in seconds the scan reads from the output of `pieces` over `source`; None when it
/// reads none.
pub fn reported_duration<R: Read + Seek>(source: &mut R, pieces: &[Piece]) -> Option<f64> {
    let mut starts = Vec::with_capacity(pieces.len());
    let mut len = 0;
    for piece in pieces {
        starts.push(len);
        len += piece.output_len();
    }
    let view = PlanView {
        source,
        pieces,
        starts,
        len,
        pos: 0,
    };
    let file = MpegFile::read_from(&mut BufReader::new(view), ParseOptions::new()).ok()?;
    Some(file.properties().duration().as_secs_f64())
}

// The output of a plan as a reader.
struct PlanView<'a, R> {
    source: &'a mut R,
    pieces: &'a [Piece],
    /// Where each piece starts in the output.
    starts: Vec<u64>,
    len: u64,
    pos: u64,
}

impl<R: Read + Seek> Read for PlanView<'_, R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.pos >= self.len || buf.is_empty() {
            return Ok(0);
        }
        let i = self.starts.partition_point(|&s| s <= self.pos) - 1;
        let within = self.pos - self.starts[i];
        let piece = &self.pieces[i];
        let n = (piece.output_len() - within).min(buf.len() as u64) as usize;
        match piece {
            Piece::Copy(range) => {
                self.source.seek(SeekFrom::Start(range.start + within))?;
                self.source.read_exact(&mut buf[..n])?;
            }
            Piece::Bytes(bytes) | Piece::Payload(bytes) => {
                let at = within as usize;
                buf[..n].copy_from_slice(&bytes[at..at + n]);
            }
        }
        self.pos += n as u64;
        Ok(n)
    }
}

impl<R> Seek for PlanView<'_, R> {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        let pos = match to {
            SeekFrom::Start(n) => Some(n),
            SeekFrom::End(n) => self.len.checked_add_signed(n),
            SeekFrom::Current(n) => self.pos.checked_add_signed(n),
        };
        self.pos = pos.ok_or_else(|| io::Error::from(io::ErrorKind::InvalidInput))?;
        Ok(self.pos)
    }
}
