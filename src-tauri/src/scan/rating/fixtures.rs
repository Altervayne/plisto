// Byte builders for files that carry a rating: ID3v2 POPM frames (hand-assembled so the email and byte
// are exactly what a tagger wrote), Vorbis comments, an MP4 `rate` atom and a RIFF `IRTD` entry.

use crate::covers::test_support::minimal_mp4;
use crate::lyrics::probe_p2::{minimal_mp3, raw_frame, synchsafe};
use lofty::config::WriteOptions;
use lofty::mp4::{Atom, AtomData, AtomIdent, Ilst};
use lofty::tag::TagExt;
use std::fs;
use std::sync::atomic::{AtomicUsize, Ordering};

static NEXT: AtomicUsize = AtomicUsize::new(0);

/// One POPM frame: owner email, rating byte and play counter.
#[derive(Clone, Copy)]
pub(in crate::scan) struct Popm {
    pub email: &'static str,
    pub byte: u8,
    pub counter: u32,
}

pub(in crate::scan) const fn popm(email: &'static str, byte: u8, counter: u32) -> Popm {
    Popm {
        email,
        byte,
        counter,
    }
}

pub(in crate::scan) const WMP: &str = "Windows Media Player 9 Series";
pub(in crate::scan) const MUSICBEE: &str = "MusicBee";
pub(in crate::scan) const PICARD: &str = "users@musicbrainz.org";
pub(in crate::scan) const OTHER: &str = "someone@example.com";

fn popm_frame(version: u8, p: &Popm) -> Vec<u8> {
    let mut body = p.email.as_bytes().to_vec();
    body.push(0);
    body.push(p.byte);
    body.extend_from_slice(&p.counter.to_be_bytes());
    raw_frame(version, b"POPM", &body)
}

/// A `TXXX` frame (Latin-1) with the given description and value.
pub(in crate::scan) fn txxx_frame(version: u8, description: &str, value: &str) -> Vec<u8> {
    let mut body = vec![0u8];
    body.extend_from_slice(description.as_bytes());
    body.push(0);
    body.extend_from_slice(value.as_bytes());
    raw_frame(version, b"TXXX", &body)
}

/// An ID3v2 tag (`version` 3 or 4) holding the frames in order.
pub(in crate::scan) fn id3_tag(version: u8, frames: &[Popm]) -> Vec<u8> {
    let body: Vec<u8> = frames.iter().flat_map(|p| popm_frame(version, p)).collect();
    id3_wrap(version, body)
}

/// An ID3v2 tag holding the POPM frames, then the raw frames given, in order.
pub(in crate::scan) fn id3_tag_with(version: u8, frames: &[Popm], raw: &[Vec<u8>]) -> Vec<u8> {
    let mut body: Vec<u8> = frames.iter().flat_map(|p| popm_frame(version, p)).collect();
    body.extend(raw.concat());
    id3_wrap(version, body)
}

fn id3_wrap(version: u8, body: Vec<u8>) -> Vec<u8> {
    let mut tag = b"ID3".to_vec();
    tag.extend_from_slice(&[version, 0, 0]);
    tag.extend_from_slice(&synchsafe(body.len()));
    tag.extend(body);
    tag
}

pub(in crate::scan) fn mp3_with_popm(version: u8, frames: &[Popm]) -> Vec<u8> {
    let mut file = id3_tag(version, frames);
    file.extend(minimal_mp3());
    file
}

/// An ADTS AAC stream (LC, 44.1 kHz, stereo, a few empty frames) behind an ID3v2 tag.
pub(in crate::scan) fn aac_with_id3(tag: Vec<u8>) -> Vec<u8> {
    let len: usize = 7 + 16;
    let header = [
        0xFF,
        0xF1,
        0x50,
        0x80 | (len >> 11) as u8,
        (len >> 3) as u8,
        ((len & 7) << 5) as u8 | 0x1F,
        0xFC,
    ];
    let mut file = tag;
    for _ in 0..4 {
        file.extend_from_slice(&header);
        file.extend_from_slice(&[0u8; 16]);
    }
    file
}

fn aiff_chunk(id: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let mut c = id.to_vec();
    c.extend_from_slice(&(body.len() as u32).to_be_bytes());
    c.extend_from_slice(body);
    if body.len() % 2 == 1 {
        c.push(0);
    }
    c
}

/// An AIFF (mono, 16-bit, 44.1 kHz, four silent samples) whose `ID3 ` chunk carries the POPM frames.
pub(in crate::scan) fn aiff_with_id3(version: u8, frames: &[Popm]) -> Vec<u8> {
    let mut comm = Vec::new();
    comm.extend_from_slice(&1u16.to_be_bytes());
    comm.extend_from_slice(&4u32.to_be_bytes());
    comm.extend_from_slice(&16u16.to_be_bytes());
    comm.extend_from_slice(&[0x40, 0x0E, 0xAC, 0x44, 0, 0, 0, 0, 0, 0]);
    let mut ssnd = vec![0u8; 8];
    ssnd.extend_from_slice(&[0u8; 8]);
    let mut chunks = aiff_chunk(b"COMM", &comm);
    chunks.extend(aiff_chunk(b"SSND", &ssnd));
    chunks.extend(aiff_chunk(b"ID3 ", &id3_tag(version, frames)));
    let mut file = b"FORM".to_vec();
    file.extend_from_slice(&((chunks.len() + 4) as u32).to_be_bytes());
    file.extend_from_slice(b"AIFF");
    file.extend(chunks);
    file
}

fn riff_chunk(id: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let mut c = id.to_vec();
    c.extend_from_slice(&(body.len() as u32).to_le_bytes());
    c.extend_from_slice(body);
    if body.len() % 2 == 1 {
        c.push(0);
    }
    c
}

/// A PCM WAV (mono, 16-bit, four silent samples) followed by `extra` chunks.
fn wav_with(extra: &[Vec<u8>]) -> Vec<u8> {
    let mut fmt = Vec::new();
    fmt.extend_from_slice(&1u16.to_le_bytes());
    fmt.extend_from_slice(&1u16.to_le_bytes());
    fmt.extend_from_slice(&44_100u32.to_le_bytes());
    fmt.extend_from_slice(&88_200u32.to_le_bytes());
    fmt.extend_from_slice(&2u16.to_le_bytes());
    fmt.extend_from_slice(&16u16.to_le_bytes());
    let mut chunks = riff_chunk(b"fmt ", &fmt);
    chunks.extend(riff_chunk(b"data", &[0u8; 8]));
    for c in extra {
        chunks.extend_from_slice(c);
    }
    let mut file = b"RIFF".to_vec();
    file.extend_from_slice(&((chunks.len() + 4) as u32).to_le_bytes());
    file.extend_from_slice(b"WAVE");
    file.extend(chunks);
    file
}

/// A WAV whose `id3 ` chunk carries the POPM frames.
pub(in crate::scan) fn wav_with_id3(version: u8, frames: &[Popm]) -> Vec<u8> {
    wav_with(&[riff_chunk(b"id3 ", &id3_tag(version, frames))])
}

/// A WAV whose `LIST/INFO` chunk holds an `IRTD` entry with `text`.
pub(in crate::scan) fn wav_with_irtd(text: &str) -> Vec<u8> {
    let mut entry = text.as_bytes().to_vec();
    entry.push(0);
    let mut list = b"INFO".to_vec();
    list.extend(riff_chunk(b"IRTD", &entry));
    wav_with(&[riff_chunk(b"LIST", &list)])
}

/// A FLAC (STREAMINFO only) whose Vorbis comment block holds the `KEY=value` pairs as given.
pub(in crate::scan) fn flac_with_comments(pairs: &[(&str, &str)]) -> Vec<u8> {
    let vendor = b"fixture";
    let mut body = (vendor.len() as u32).to_le_bytes().to_vec();
    body.extend_from_slice(vendor);
    body.extend_from_slice(&(pairs.len() as u32).to_le_bytes());
    for (k, v) in pairs {
        let line = format!("{k}={v}");
        body.extend_from_slice(&(line.len() as u32).to_le_bytes());
        body.extend_from_slice(line.as_bytes());
    }
    let mut file = b"fLaC".to_vec();
    file.push(0x00);
    file.extend_from_slice(&[0x00, 0x00, 0x22]);
    file.extend_from_slice(&[0u8; 34]);
    file.push(0x84);
    file.extend_from_slice(&(body.len() as u32).to_be_bytes()[1..]);
    file.extend(body);
    file
}

/// A minimal M4A whose `ilst` holds a `rate` atom with `data`.
pub(in crate::scan) fn m4a_with_rate(data: AtomData) -> Vec<u8> {
    let n = NEXT.fetch_add(1, Ordering::Relaxed);
    let path = std::env::temp_dir().join(format!("plisto_rating_{}_{n}.m4a", std::process::id()));
    fs::write(&path, minimal_mp4()).unwrap();
    let mut ilst = Ilst::new();
    ilst.insert(Atom::new(AtomIdent::Fourcc(*b"rate"), data));
    ilst.save_to_path(&path, WriteOptions::default()).unwrap();
    let bytes = fs::read(&path).unwrap();
    let _ = fs::remove_file(&path);
    bytes
}
