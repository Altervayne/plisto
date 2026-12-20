// A payload of one range is a list of one range here, not a misspelled range of values.
#![allow(clippy::single_range_in_vec_init)]

use super::emit::{emit, stream, EmitError, Emitted, BLOCK_BYTES};
use super::pace::{Pace, Paused, CHUNK_BYTES, CHUNK_MS};
use super::*;
use std::cell::Cell;
use std::fs;
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};

struct TempDir {
    path: PathBuf,
}

impl TempDir {
    fn new(tag: &str) -> Self {
        static COUNTER: AtomicU32 = AtomicU32::new(0);
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path =
            std::env::temp_dir().join(format!("plisto_emit_{tag}_{}_{n}", std::process::id()));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path).unwrap();
        Self { path }
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

const NEVER: &dyn Fn() -> bool = &|| false;

// A pacer whose clock never moves, so only the byte count closes a chunk.
fn still_pace<'a>(flag: &'a AtomicBool, cancelled: &'a dyn Fn() -> bool) -> Pace<'a> {
    Pace::new(flag, cancelled).with_clock(|| 0)
}

// A toy container: magic, a little-endian size of everything after it, two units of id, length and
// body, then the payload.
fn unit(id: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let mut out = id.to_vec();
    out.extend_from_slice(&(body.len() as u32).to_le_bytes());
    out.extend_from_slice(body);
    out
}

fn toy(a: &[u8], b: &[u8], payload: &[u8]) -> Vec<u8> {
    let rest = [unit(b"AAAA", a), unit(b"BBBB", b), payload.to_vec()].concat();
    let mut out = b"TOYC".to_vec();
    out.extend_from_slice(&(rest.len() as u32).to_le_bytes());
    out.extend_from_slice(&rest);
    out
}

fn payload_bytes(n: usize) -> Vec<u8> {
    (0..n).map(|i| (i * 7 + 3) as u8).collect()
}

fn tags_plan(pieces: Vec<Piece>) -> WritePlan {
    WritePlan {
        pieces,
        edits: Vec::new(),
        derived: Vec::new(),
        expect: Expect::Tags,
    }
}

fn layout_with_payload(len: u64, payload: Vec<Range<u64>>) -> Layout {
    Layout {
        len,
        units: Vec::new(),
        payload,
        slack: Vec::new(),
        derived: Vec::new(),
        chunk_offsets: Vec::new(),
    }
}

fn write_source(dir: &TempDir, bytes: &[u8]) -> PathBuf {
    let path = dir.path.join("source.bin");
    fs::write(&path, bytes).unwrap();
    path
}

fn run_emit(
    source: &Path,
    layout: &Layout,
    plan: &WritePlan,
    temp: &Path,
) -> Result<Emitted, EmitError> {
    let flag = AtomicBool::new(false);
    let mut pace = still_pace(&flag, NEVER);
    emit(source, layout, plan, temp, &mut pace)
}

#[test]
fn an_edit_with_its_size_fixup_gives_the_expected_file() {
    let dir = TempDir::new("edit");
    let payload = payload_bytes(5000);
    let before = toy(b"first", b"old", &payload);
    let after = toy(b"first", b"a longer body", &payload);
    let source = write_source(&dir, &before);

    let a_end = 8 + 8 + 5;
    let b_end = a_end + 8 + 3;
    let len = before.len() as u64;
    let size = (after.len() as u32 - 8).to_le_bytes().to_vec();
    let plan = tags_plan(vec![
        Piece::Copy(0..4),
        Piece::Bytes(size),
        Piece::Copy(8..a_end),
        Piece::Bytes(unit(b"BBBB", b"a longer body")),
        Piece::Copy(b_end..len),
    ]);
    assert_eq!(plan.output_len(), after.len() as u64);

    let temp = dir.path.join("temp.bin");
    let layout = layout_with_payload(len, vec![b_end..len]);
    let emitted = run_emit(&source, &layout, &plan, &temp).unwrap();
    assert_eq!(fs::read(&temp).unwrap(), after);
    assert_eq!(emitted.len, after.len() as u64);
    assert_eq!(emitted.payload_blake3, blake3::hash(&payload));
    assert_eq!(
        fs::read(&source).unwrap(),
        before,
        "the source is only read"
    );
}

#[test]
fn an_offset_fixup_lands_at_its_exact_place() {
    let dir = TempDir::new("offset");
    // A header holding the payload's offset, a unit, then the payload.
    let payload = payload_bytes(300);
    let mut before = 20u32.to_le_bytes().to_vec();
    before.extend_from_slice(&unit(b"TAGS", b"12345678"));
    before.extend_from_slice(&payload);
    let source = write_source(&dir, &before);

    let grown = unit(b"TAGS", b"1234567890ab");
    let mut after = 24u32.to_le_bytes().to_vec();
    after.extend_from_slice(&grown);
    after.extend_from_slice(&payload);

    let len = before.len() as u64;
    let plan = WritePlan {
        pieces: vec![
            Piece::Bytes(24u32.to_le_bytes().to_vec()),
            Piece::Bytes(grown.clone()),
            Piece::Copy(20..len),
        ],
        edits: vec![Edit {
            key: UnitKey {
                path: "toy".to_string(),
                id: b"TAGS".to_vec(),
                occurrence: 0,
            },
            op: EditOp::Replace(blake3::hash(&grown)),
        }],
        derived: vec![Derived {
            field: "payload offset",
            range: 0..4,
        }],
        expect: Expect::Tags,
    };
    let temp = dir.path.join("temp.bin");
    run_emit(
        &source,
        &layout_with_payload(len, vec![20..len]),
        &plan,
        &temp,
    )
    .unwrap();
    let written = fs::read(&temp).unwrap();
    assert_eq!(written, after);
    let offset = u32::from_le_bytes(written[..4].try_into().unwrap()) as usize;
    assert_eq!(&written[offset..], &payload[..]);
}

#[test]
fn an_all_copy_plan_gives_a_byte_identical_file() {
    let dir = TempDir::new("copy");
    let before = toy(b"first", b"second", &payload_bytes(70_000));
    let source = write_source(&dir, &before);
    let len = before.len() as u64;
    let layout = layout_with_payload(len, vec![35..len]);

    let whole = tags_plan(vec![Piece::Copy(0..len)]);
    let whole_temp = dir.path.join("whole.bin");
    let one = run_emit(&source, &layout, &whole, &whole_temp).unwrap();
    assert_eq!(fs::read(&whole_temp).unwrap(), before);

    // The same file in uneven copies, with an empty one between them.
    let split = tags_plan(vec![
        Piece::Copy(0..1),
        Piece::Copy(1..35),
        Piece::Copy(35..35),
        Piece::Copy(35..40_001),
        Piece::Copy(40_001..len),
    ]);
    let split_temp = dir.path.join("split.bin");
    let two = run_emit(&source, &layout, &split, &split_temp).unwrap();
    assert_eq!(fs::read(&split_temp).unwrap(), before);
    assert_eq!(one, two);
    assert_eq!(one.payload_blake3, blake3::hash(&before[35..]));
}

#[test]
fn a_bad_copy_is_refused_before_the_temp_exists() {
    let dir = TempDir::new("bad");
    let before = toy(b"a", b"b", &payload_bytes(100));
    let source = write_source(&dir, &before);
    let len = before.len() as u64;
    let layout = layout_with_payload(len, Vec::new());
    let temp = dir.path.join("temp.bin");

    let cases = [
        (
            vec![Piece::Copy(0..len + 1)],
            PlanError::PastEnd { piece: 0, len },
        ),
        (
            vec![
                Piece::Bytes(vec![1]),
                Piece::Copy(Range { start: 10, end: 5 }),
            ],
            PlanError::Reversed { piece: 1 },
        ),
        (
            vec![Piece::Copy(0..20), Piece::Copy(19..len)],
            PlanError::OutOfOrder { piece: 1 },
        ),
        (
            vec![Piece::Copy(20..len), Piece::Copy(0..20)],
            PlanError::OutOfOrder { piece: 1 },
        ),
    ];
    for (pieces, expected) in cases {
        match run_emit(&source, &layout, &tags_plan(pieces), &temp) {
            Err(EmitError::Plan(e)) => assert_eq!(e, expected),
            other => panic!("expected {expected:?}, got {other:?}"),
        }
        assert!(!temp.exists());
    }
}

#[test]
fn an_existing_temp_is_never_overwritten() {
    let dir = TempDir::new("exists");
    let source = write_source(&dir, b"source bytes");
    let temp = dir.path.join("temp.bin");
    fs::write(&temp, b"someone else").unwrap();
    let plan = tags_plan(vec![Piece::Copy(0..12)]);
    let got = run_emit(&source, &layout_with_payload(12, Vec::new()), &plan, &temp);
    assert!(matches!(got, Err(EmitError::Io(e)) if e.kind() == io::ErrorKind::AlreadyExists));
    assert_eq!(fs::read(&temp).unwrap(), b"someone else");
}

#[test]
fn a_cancel_before_the_write_creates_no_temp() {
    let dir = TempDir::new("early");
    let source = write_source(&dir, b"source bytes");
    let temp = dir.path.join("temp.bin");
    let flag = AtomicBool::new(false);
    let cancelled: &dyn Fn() -> bool = &|| true;
    let mut pace = still_pace(&flag, cancelled);
    let plan = tags_plan(vec![Piece::Copy(0..12)]);
    let got = emit(
        &source,
        &layout_with_payload(12, Vec::new()),
        &plan,
        &temp,
        &mut pace,
    );
    assert!(matches!(got, Err(EmitError::Paused(Paused::Cancelled))));
    assert!(!temp.exists());
}

#[test]
fn trim_copies_hash_only_the_kept_payload() {
    let header = b"HEAD".to_vec();
    let audio = payload_bytes(10_000);
    let tail = b"TAILTAG".to_vec();
    let source = [header.clone(), audio.clone(), tail.clone()].concat();
    let end = source.len() as u64;
    // Two payload ranges, as a container with the audio split around a frame of its own.
    let payload = vec![4..2004, 2010..10_004];
    let plan = WritePlan {
        pieces: vec![
            Piece::Copy(0..1004),
            Piece::Copy(3000..9000),
            Piece::Copy(10_004..end),
        ],
        edits: Vec::new(),
        derived: Vec::new(),
        expect: Expect::Trim {
            samples: 1,
            md5: None,
        },
    };
    let mut reader = io::Cursor::new(source.clone());
    let mut out = Vec::new();
    let flag = AtomicBool::new(false);
    let mut pace = still_pace(&flag, NEVER);
    let emitted = stream(&mut reader, &payload, &plan, &mut out, &mut pace).unwrap();

    let kept = [&source[4..1004], &source[3000..9000]].concat();
    assert_eq!(emitted.payload_blake3, blake3::hash(&kept));
    let expected = [&source[..1004], &source[3000..9000], &tail[..]].concat();
    assert_eq!(out, expected);
    assert_eq!(emitted.len, expected.len() as u64);
}

// A source of `len` bytes made on the fly, recording the largest read asked of it.
struct Pattern {
    len: u64,
    pos: u64,
    largest_read: usize,
}

fn pattern_byte(i: u64) -> u8 {
    (i ^ (i >> 9) ^ (i >> 17)) as u8
}

impl Read for Pattern {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.largest_read = self.largest_read.max(buf.len());
        let n = (self.len.saturating_sub(self.pos)).min(buf.len() as u64) as usize;
        for (k, byte) in buf[..n].iter_mut().enumerate() {
            *byte = pattern_byte(self.pos + k as u64);
        }
        self.pos += n as u64;
        Ok(n)
    }
}

impl Seek for Pattern {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        self.pos = match to {
            SeekFrom::Start(at) => at,
            SeekFrom::End(_) | SeekFrom::Current(_) => {
                unreachable!("the executor seeks from the start")
            }
        };
        Ok(self.pos)
    }
}

// An output that keeps nothing: it hashes and counts what it is given, and records the largest
// write. `on_write` runs before each write.
struct Sink<'a> {
    hasher: blake3::Hasher,
    len: u64,
    largest_write: usize,
    on_write: &'a dyn Fn(u64),
}

impl<'a> Sink<'a> {
    fn new(on_write: &'a dyn Fn(u64)) -> Self {
        Sink {
            hasher: blake3::Hasher::new(),
            len: 0,
            largest_write: 0,
            on_write,
        }
    }
}

impl Write for Sink<'_> {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        (self.on_write)(self.len);
        self.largest_write = self.largest_write.max(buf.len());
        self.hasher.update(buf);
        self.len += buf.len() as u64;
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

#[test]
fn a_large_source_streams_through_one_block_buffer() {
    const LEN: u64 = 64 << 20;
    let mut source = Pattern {
        len: LEN,
        pos: 0,
        largest_read: 0,
    };
    let quiet: &dyn Fn(u64) = &|_| {};
    let mut out = Sink::new(quiet);
    let flag = AtomicBool::new(false);
    let mut pace = still_pace(&flag, NEVER);
    let plan = tags_plan(vec![Piece::Copy(0..LEN)]);
    let emitted = stream(&mut source, &[0..LEN], &plan, &mut out, &mut pace).unwrap();

    assert!(
        source.largest_read <= BLOCK_BYTES,
        "read {} at once",
        source.largest_read
    );
    assert!(
        out.largest_write <= BLOCK_BYTES,
        "wrote {} at once",
        out.largest_write
    );
    assert_eq!(out.len, LEN);
    assert_eq!(pace.done(), LEN);

    let mut expected = blake3::Hasher::new();
    let mut block = vec![0u8; BLOCK_BYTES];
    for start in (0..LEN).step_by(BLOCK_BYTES) {
        for (k, byte) in block.iter_mut().enumerate() {
            *byte = pattern_byte(start + k as u64);
        }
        expected.update(&block);
    }
    let expected = expected.finalize();
    assert_eq!(out.hasher.finalize(), expected);
    assert_eq!(emitted.payload_blake3, expected);
}

// Streams 16 MiB with the flag raised (or the cancel set) on the first write, and returns the stop
// and the bytes written by then.
fn stop_mid_write(raise_yield: bool, raise_cancel: bool) -> (Result<Emitted, EmitError>, u64) {
    const LEN: u64 = 16 << 20;
    let flag = AtomicBool::new(false);
    let cancel = AtomicBool::new(false);
    let cancelled = || cancel.load(Ordering::SeqCst);
    let raise = |_: u64| {
        if raise_yield {
            flag.store(true, Ordering::SeqCst);
        }
        if raise_cancel {
            cancel.store(true, Ordering::SeqCst);
        }
    };
    let mut source = Pattern {
        len: LEN,
        pos: 0,
        largest_read: 0,
    };
    let mut out = Sink::new(&raise);
    let mut pace = still_pace(&flag, &cancelled);
    let plan = tags_plan(vec![Piece::Copy(0..LEN)]);
    let got = stream(&mut source, &[0..LEN], &plan, &mut out, &mut pace);
    (got, out.len)
}

#[test]
fn a_yield_stops_the_write_at_the_next_chunk_boundary() {
    let (got, written) = stop_mid_write(true, false);
    assert!(matches!(got, Err(EmitError::Paused(Paused::Yielded))));
    assert_eq!(written, CHUNK_BYTES);
}

#[test]
fn a_cancel_stops_the_write_at_the_next_chunk_boundary() {
    let (got, written) = stop_mid_write(false, true);
    assert!(matches!(got, Err(EmitError::Paused(Paused::Cancelled))));
    assert_eq!(written, CHUNK_BYTES);
}

#[test]
fn a_cancel_wins_over_a_yield() {
    let (got, _) = stop_mid_write(true, true);
    assert!(matches!(got, Err(EmitError::Paused(Paused::Cancelled))));
}

#[test]
fn a_slow_block_closes_the_chunk_by_time() {
    let flag = AtomicBool::new(true);
    let now = Cell::new(0u64);
    // Each block takes longer than a chunk's time.
    let clock = || {
        now.set(now.get() + CHUNK_MS);
        now.get()
    };
    let mut pace = Pace::new(&flag, NEVER).with_clock(clock);
    assert_eq!(pace.advance(BLOCK_BYTES as u64), Err(Paused::Yielded));
}

#[test]
fn checks_wait_for_a_full_chunk_on_a_fast_volume() {
    let flag = AtomicBool::new(true);
    let mut pace = still_pace(&flag, NEVER);
    let blocks = CHUNK_BYTES / BLOCK_BYTES as u64;
    for _ in 1..blocks {
        assert_eq!(pace.advance(BLOCK_BYTES as u64), Ok(()));
    }
    assert_eq!(pace.advance(BLOCK_BYTES as u64), Err(Paused::Yielded));
}

#[test]
fn progress_is_throttled_and_ends_with_the_total() {
    let reports = std::cell::RefCell::new(Vec::new());
    let now = Cell::new(0u64);
    let flag = AtomicBool::new(false);
    {
        let mut pace = Pace::new(&flag, NEVER)
            .with_clock(|| now.get())
            .with_progress(1000, |done| reports.borrow_mut().push(done));
        // Four chunks in the first second, then one more after it.
        for _ in 0..4 {
            pace.advance(CHUNK_BYTES).unwrap();
        }
        now.set(1000);
        pace.advance(CHUNK_BYTES).unwrap();
        pace.advance(10).unwrap();
        pace.finish();
    }
    assert_eq!(
        *reports.borrow(),
        vec![CHUNK_BYTES, 5 * CHUNK_BYTES, 5 * CHUNK_BYTES + 10]
    );
}
