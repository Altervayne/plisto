// A payload of one range is a list of one range here, not a misspelled range of values.
#![allow(clippy::single_range_in_vec_init)]

use super::read_back::Field;
use super::*;
use crate::audio::stream::test_media::{flac_bytes, ramp, wav_bytes};
use crate::file_writes::container::emit::emit;
use crate::file_writes::container::hash::{hash_range, read_blocks};
use crate::file_writes::container::{Derived, Edit, EditOp, Piece, Unit};
use crate::model::RawTags;
use crate::scan::read_tags_detailed;
use std::collections::BTreeMap;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::ops::Range;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use symphonia::core::checksum::Md5;
use symphonia::core::io::Monitor;

struct TempDir {
    path: PathBuf,
}

impl TempDir {
    fn new(tag: &str) -> Self {
        static COUNTER: AtomicU32 = AtomicU32::new(0);
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path =
            std::env::temp_dir().join(format!("plisto_verify_{tag}_{}_{n}", std::process::id()));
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
const RATE: u32 = 8000;
const FRAMES: usize = 8000;

// ---- The toy container ----

// A RIFF-shaped toy: "RIFF", the size of everything after it, "WAVE", then chunks of id, length and
// an even-length body. A JUNK chunk is slack and must be all zero, the data chunk is the payload,
// and every other chunk is a unit. Real enough for the tag reader and the decoder to read it.
pub(crate) struct ToyRiff;

impl Walk for ToyRiff {
    fn walk(&self, file: &mut File, pace: &mut Pace) -> Result<Layout, WalkError> {
        let len = file.metadata()?.len();
        let bad = |what: &str| WalkError::Unparsed(what.to_string());
        if len < 12 {
            return Err(bad("short header"));
        }
        let mut head = [0u8; 12];
        file.seek(SeekFrom::Start(0))?;
        file.read_exact(&mut head)?;
        let size = u32::from_le_bytes(head[4..8].try_into().unwrap()) as u64;
        if &head[..4] != b"RIFF" || &head[8..] != b"WAVE" {
            return Err(bad("not a toy"));
        }
        if size != len - 8 {
            return Err(bad("riff size"));
        }
        let mut layout = Layout {
            len,
            units: Vec::new(),
            payload: Vec::new(),
            slack: Vec::new(),
            derived: vec![derived("riff size", 4..8)],
            chunk_offsets: Vec::new(),
        };
        let mut seen: BTreeMap<[u8; 4], u32> = BTreeMap::new();
        let mut at = 12;
        while at < len {
            if len - at < 8 {
                return Err(bad("short chunk header"));
            }
            let mut header = [0u8; 8];
            file.seek(SeekFrom::Start(at))?;
            file.read_exact(&mut header)?;
            let id: [u8; 4] = header[..4].try_into().unwrap();
            let n = u32::from_le_bytes(header[4..].try_into().unwrap()) as u64;
            let end = at + 8 + n;
            if end > len || n % 2 == 1 {
                return Err(bad("chunk length"));
            }
            match &id {
                b"JUNK" => {
                    let mut buf = [0u8; 64];
                    read_blocks(file, at + 8..end, &mut buf, pace, |_, block| {
                        match block.iter().all(|&b| b == 0) {
                            true => Ok(()),
                            false => Err(bad("junk is not zero")),
                        }
                    })?;
                    layout.derived.push(derived("junk header", at..at + 8));
                    layout.slack.push(at + 8..end);
                }
                b"data" => {
                    layout.derived.push(derived("data header", at..at + 8));
                    layout.payload.push(at + 8..end);
                }
                _ => {
                    let occurrence = seen.entry(id).or_default();
                    let blake3 = hash_range::<_, WalkError>(file, at..end, pace)?;
                    layout.units.push(Unit {
                        key: key(&id, *occurrence),
                        range: at..end,
                        blake3,
                    });
                    *occurrence += 1;
                }
            }
            at = end;
        }
        Ok(layout)
    }
}

fn derived(field: &'static str, range: Range<u64>) -> Derived {
    Derived { field, range }
}

fn key(id: &[u8; 4], occurrence: u32) -> UnitKey {
    UnitKey {
        path: "riff".to_string(),
        id: id.to_vec(),
        occurrence,
    }
}

fn chunk(id: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let mut out = id.to_vec();
    out.extend_from_slice(&(body.len() as u32).to_le_bytes());
    out.extend_from_slice(body);
    out
}

// A LIST INFO body holding a title of odd length, so its NUL makes the INAM body even.
fn info(title: &str) -> Vec<u8> {
    assert_eq!(title.len() % 2, 1);
    let mut name = title.as_bytes().to_vec();
    name.push(0);
    [b"INFO".to_vec(), chunk(b"INAM", &name)].concat()
}

fn pcm(frames: usize) -> Vec<u8> {
    (0..frames).flat_map(|i| ramp(i).to_le_bytes()).collect()
}

fn riff(chunks: &[Vec<u8>]) -> Vec<u8> {
    let rest = chunks.concat();
    let mut out = b"RIFF".to_vec();
    out.extend_from_slice(&(rest.len() as u32 + 4).to_le_bytes());
    out.extend_from_slice(b"WAVE");
    out.extend_from_slice(&rest);
    out
}

fn fmt_chunk() -> Vec<u8> {
    wav_bytes(RATE, 1, 0)[12..36].to_vec()
}

// fmt, LIST with a title, 64 bytes of JUNK, then a second of mono audio.
pub(crate) fn source_bytes() -> Vec<u8> {
    riff(&[
        fmt_chunk(),
        chunk(b"LIST", &info("Toy one")),
        chunk(b"JUNK", &[0; 64]),
        chunk(b"data", &pcm(FRAMES)),
    ])
}

// ---- The toy writer ----

/// One chunk of the output.
enum Out {
    /// The source chunk at this index, copied.
    Keep(usize),
    /// A new chunk: an edited or inserted unit.
    Put(&'static [u8; 4], Vec<u8>),
    /// A JUNK chunk with a body of this many zero bytes.
    Junk(u64),
    /// A data chunk holding this source range.
    Data(Range<u64>),
}

// The top-level chunk ranges of a toy file, in order.
fn chunk_ranges(bytes: &[u8]) -> Vec<([u8; 4], Range<u64>)> {
    let mut out = Vec::new();
    let mut at = 12usize;
    while at < bytes.len() {
        let id: [u8; 4] = bytes[at..at + 4].try_into().unwrap();
        let n = u32::from_le_bytes(bytes[at + 4..at + 8].try_into().unwrap()) as usize;
        out.push((id, at as u64..(at + 8 + n) as u64));
        at += 8 + n;
    }
    out
}

// An honest plan: every derived field it sets is claimed, every new unit named, and every source
// unit it leaves out removed.
fn plan_for(source: &[u8], layout: &Layout, outs: &[Out]) -> WritePlan {
    let ranges = chunk_ranges(source);
    let mut body = Vec::new();
    let mut derived_at = Vec::new();
    let mut edits = Vec::new();
    let mut kept = Vec::new();
    let mut seen: BTreeMap<[u8; 4], u32> = BTreeMap::new();
    let mut at = 12u64;
    for out in outs {
        match out {
            Out::Keep(i) => {
                let (id, range) = &ranges[*i];
                let occurrence = seen.entry(*id).or_default();
                kept.push(key(id, *occurrence));
                *occurrence += 1;
                at += range.end - range.start;
                body.push(Piece::Copy(range.clone()));
            }
            Out::Put(id, bytes) => {
                let new = chunk(id, bytes);
                let occurrence = seen.entry(**id).or_default();
                let k = key(id, *occurrence);
                *occurrence += 1;
                let hash = blake3::hash(&new);
                let op = match layout.units.iter().any(|u| u.key == k) {
                    true => EditOp::Replace(hash),
                    false => EditOp::Insert(hash),
                };
                kept.push(k.clone());
                edits.push(Edit { key: k, op });
                at += new.len() as u64;
                body.push(Piece::Bytes(new));
            }
            Out::Junk(n) => {
                derived_at.push(derived("junk header", at..at + 8));
                let mut bytes = b"JUNK".to_vec();
                bytes.extend_from_slice(&(*n as u32).to_le_bytes());
                body.push(Piece::Bytes(bytes));
                body.push(Piece::Bytes(vec![0; *n as usize]));
                at += 8 + n;
            }
            Out::Data(range) => {
                derived_at.push(derived("data header", at..at + 8));
                let n = range.end - range.start;
                let mut header = b"data".to_vec();
                header.extend_from_slice(&(n as u32).to_le_bytes());
                body.push(Piece::Bytes(header));
                body.push(Piece::Copy(range.clone()));
                at += 8 + n;
            }
        }
    }
    for unit in &layout.units {
        if !kept.contains(&unit.key) {
            edits.push(Edit {
                key: unit.key.clone(),
                op: EditOp::Remove,
            });
        }
    }
    let mut pieces = vec![
        Piece::Copy(0..4),
        Piece::Bytes(((at - 8) as u32).to_le_bytes().to_vec()),
        Piece::Copy(8..12),
    ];
    pieces.extend(body);
    let mut derived = vec![derived("riff size", 4..8)];
    derived.extend(derived_at);
    WritePlan {
        pieces,
        edits,
        derived,
        expect: Expect::Tags,
    }
}

// ---- The rig ----

struct Rig {
    dir: TempDir,
    source: PathBuf,
    bytes: Vec<u8>,
    layout: Layout,
    before: RawTags,
}

impl Rig {
    fn new(tag: &str) -> Self {
        let dir = TempDir::new(tag);
        let source = dir.path.join("source.wav");
        let bytes = source_bytes();
        fs::write(&source, &bytes).unwrap();
        let layout = walk(&source);
        let (before, failure) = read_tags_detailed(&source);
        assert!(failure.is_none(), "the tag reader reads the toy");
        Rig {
            dir,
            source,
            bytes,
            layout,
            before,
        }
    }

    // The source data body.
    fn data(&self) -> Range<u64> {
        self.layout.payload[0].clone()
    }

    fn plan(&self, outs: &[Out]) -> WritePlan {
        plan_for(&self.bytes, &self.layout, outs)
    }

    fn read_back(&self) -> ReadBack {
        ReadBack {
            before: self.before.clone(),
            named: Vec::new(),
            intended: RawTags::default(),
        }
    }

    // Emits `plan`, lets `tamper` change the temp, then verifies it.
    fn run(
        &self,
        plan: &WritePlan,
        expect: &ReadBack,
        tamper: impl FnOnce(&mut Vec<u8>),
    ) -> Result<Verified, Refusal> {
        let temp = self.dir.path.join("temp.wav");
        let _ = fs::remove_file(&temp);
        let flag = AtomicBool::new(false);
        let mut pace = Pace::new(&flag, NEVER).with_clock(|| 0);
        let emitted = emit(&self.source, &self.layout, plan, &temp, &mut pace).unwrap();
        let mut written = fs::read(&temp).unwrap();
        tamper(&mut written);
        fs::write(&temp, &written).unwrap();
        let (pre_size, pre_mtime) = file_stats_checked(&self.source).unwrap();
        let source = Source {
            path: &self.source,
            layout: &self.layout,
            pre_size,
            pre_mtime,
        };
        verify(&source, plan, &emitted, &temp, expect, &ToyRiff, &mut pace)
    }
}

fn walk(path: &Path) -> Layout {
    let flag = AtomicBool::new(false);
    let mut pace = Pace::new(&flag, NEVER).with_clock(|| 0);
    ToyRiff
        .walk(&mut File::open(path).unwrap(), &mut pace)
        .unwrap()
}

fn untouched() -> [Out; 4] {
    [Out::Keep(0), Out::Keep(1), Out::Keep(2), Out::Keep(3)]
}

// The plan that renames the title and shrinks the JUNK by what the LIST grows.
fn retitle(rig: &Rig, title: &str) -> WritePlan {
    let grows = (info(title).len() - info("Toy one").len()) as u64;
    rig.plan(&[
        Out::Keep(0),
        Out::Put(b"LIST", info(title)),
        Out::Junk(64 - grows),
        Out::Keep(3),
    ])
}

fn class_of(result: Result<Verified, Refusal>) -> Class {
    match result {
        Err(Refusal::Mismatch(m)) => m.class,
        other => panic!("expected a mismatch, got {other:?}"),
    }
}

fn no_tamper(_: &mut Vec<u8>) {}

// ---- Passing writes ----

#[test]
fn an_all_copy_plan_passes_with_nothing_changed() {
    let rig = Rig::new("copy");
    let plan = rig.plan(&untouched());
    let verified = rig.run(&plan, &rig.read_back(), no_tamper).unwrap();
    assert_eq!(verified.file_blake3, blake3::hash(&rig.bytes));
    assert_eq!(verified.size, rig.bytes.len() as u64);
    let only_size = Classes {
        edited: 0,
        derived: 1,
        slack: 0,
    };
    assert_eq!(verified.classes, only_size);
}

#[test]
fn a_correct_edit_passes_as_edited_derived_and_slack() {
    let rig = Rig::new("edit");
    let plan = retitle(&rig, "Toy two, longer");
    let mut expect = rig.read_back();
    expect.named = vec![Field::Title];
    expect.intended.title = Some("Toy two, longer".to_string());
    let verified = rig.run(&plan, &expect, no_tamper).unwrap();
    let classes = Classes {
        edited: 1,
        derived: 2,
        slack: 1,
    };
    assert_eq!(verified.classes, classes);
    assert_eq!(
        verified.size,
        rig.bytes.len() as u64,
        "the JUNK absorbs the growth"
    );
    assert_eq!(
        classes.log_line("tags"),
        "[file_writes] verified tags: edited 1, derived 2, slack 1"
    );
}

#[test]
fn an_inserted_and_a_removed_unit_pass_as_edited() {
    let rig = Rig::new("insert");
    let plan = rig.plan(&[
        Out::Keep(0),
        Out::Put(b"zzzz", vec![7; 10]),
        Out::Keep(2),
        Out::Keep(3),
    ]);
    let ops: Vec<_> = plan.edits.iter().map(|e| e.op).collect();
    assert!(matches!(ops[..], [EditOp::Insert(_), EditOp::Remove]));
    let mut expect = rig.read_back();
    expect.named = vec![Field::Title];
    let verified = rig.run(&plan, &expect, no_tamper).unwrap();
    assert_eq!(verified.classes.edited, 2);
}

#[test]
fn a_trim_passes_with_its_sample_count() {
    let rig = Rig::new("trim");
    let data = rig.data();
    // Frames 2000 to 6000 of 8000: half a second kept.
    let kept = data.start + 4000..data.start + 12_000;
    let mut plan = rig.plan(&[Out::Keep(0), Out::Keep(1), Out::Keep(2), Out::Data(kept)]);
    plan.expect = Expect::Trim {
        samples: 4000,
        md5: None,
    };
    let mut expect = rig.read_back();
    expect.named = vec![Field::Duration];
    expect.intended.duration_secs = Some(0.5);
    let verified = rig.run(&plan, &expect, no_tamper).unwrap();
    assert_eq!(verified.classes.derived, 2);
}

// ---- Each failing class ----

#[test]
fn a_dropped_unit_is_refused_before_the_write() {
    let rig = Rig::new("dropped");
    let mut plan = rig.plan(&[Out::Keep(0), Out::Keep(2), Out::Keep(3)]);
    plan.edits.clear();
    match check_plan(&rig.layout, &plan) {
        Err(Refusal::Mismatch(m)) => {
            assert_eq!(m.class, Class::Loss);
            assert!(m.detail.contains("dropped"), "{}", m.detail);
        }
        other => panic!("expected loss, got {other:?}"),
    }
}

#[test]
fn a_cut_payload_is_loss_on_a_tag_write() {
    let rig = Rig::new("cut");
    let data = rig.data();
    let plan = rig.plan(&[
        Out::Keep(0),
        Out::Keep(1),
        Out::Keep(2),
        Out::Data(data.start..data.end - 2),
    ]);
    assert_eq!(
        class_of(check_plan(&rig.layout, &plan).map(|_| unreachable!())),
        Class::Loss
    );
}

#[test]
fn an_edit_of_a_unit_the_source_lacks_is_loss() {
    let rig = Rig::new("lacks");
    let mut plan = rig.plan(&untouched());
    plan.edits.push(Edit {
        key: key(b"cue ", 0),
        op: EditOp::Remove,
    });
    assert!(matches!(
        check_plan(&rig.layout, &plan),
        Err(Refusal::Mismatch(Mismatch {
            class: Class::Loss,
            ..
        }))
    ));
}

#[test]
fn an_edit_that_does_not_hold_is_loss() {
    let rig = Rig::new("lie");
    let mut plan = retitle(&rig, "Toy two");
    plan.edits[0].op = EditOp::Replace(blake3::hash(b"something else"));
    let mut expect = rig.read_back();
    expect.named = vec![Field::Title];
    expect.intended.title = Some("Toy two".to_string());
    assert_eq!(class_of(rig.run(&plan, &expect, no_tamper)), Class::Loss);
}

#[test]
fn a_changed_untouched_unit_is_loss() {
    let rig = Rig::new("changed");
    let plan = rig.plan(&untouched());
    let list = chunk_ranges(&rig.bytes)[1].1.clone();
    // One letter of the title, inside a unit the plan copies.
    let at = list.start as usize + 20;
    let result = rig.run(&plan, &rig.read_back(), |t| t[at] ^= 0x20);
    match result {
        Err(Refusal::Mismatch(m)) => {
            assert_eq!(m.class, Class::Loss);
            assert!(m.detail.contains("riff/LIST#0 changed"), "{}", m.detail);
        }
        other => panic!("expected loss, got {other:?}"),
    }
}

#[test]
fn a_unit_from_nowhere_is_loss() {
    let rig = Rig::new("stray");
    let mut plan = rig.plan(&[
        Out::Keep(0),
        Out::Keep(1),
        Out::Put(b"zzzz", vec![1; 4]),
        Out::Keep(2),
        Out::Keep(3),
    ]);
    plan.edits.clear();
    assert_eq!(
        class_of(rig.run(&plan, &rig.read_back(), no_tamper)),
        Class::Loss
    );
}

#[test]
fn copies_out_of_order_are_reorder() {
    let rig = Rig::new("swap");
    let plan = rig.plan(&[Out::Keep(1), Out::Keep(0), Out::Keep(2), Out::Keep(3)]);
    assert!(matches!(
        check_plan(&rig.layout, &plan),
        Err(Refusal::Mismatch(Mismatch {
            class: Class::Reorder,
            ..
        }))
    ));
}

#[test]
fn untouched_units_out_of_order_are_reorder() {
    let unit = |id: &[u8; 4]| Unit {
        key: key(id, 0),
        range: 0..0,
        blake3: blake3::hash(id),
    };
    let source = [unit(b"aaaa"), unit(b"bbbb"), unit(b"cccc")];
    let swapped = [unit(b"bbbb"), unit(b"aaaa"), unit(b"cccc")];
    let result = units::compare(&source, &swapped, &[]);
    assert_eq!(class_of(result.map(|_| unreachable!())), Class::Reorder);
    // A named unit may move.
    let moved = [unit(b"aaaa"), unit(b"cccc"), unit(b"bbbb")];
    let edit = Edit {
        key: key(b"bbbb", 0),
        op: EditOp::Replace(blake3::hash(b"bbbb")),
    };
    assert_eq!(units::compare(&source, &moved, &[edit]).unwrap(), 1);
}

#[test]
fn a_changed_payload_is_payload_change() {
    let rig = Rig::new("payload");
    let plan = rig.plan(&untouched());
    let at = rig.data().start as usize + 100;
    let result = rig.run(&plan, &rig.read_back(), |t| t[at] ^= 1);
    assert_eq!(class_of(result), Class::PayloadChange);
}

#[test]
fn a_wrong_size_field_is_unparsed() {
    let rig = Rig::new("size");
    let mut plan = rig.plan(&untouched());
    plan.pieces[1] = Piece::Bytes((rig.bytes.len() as u32).to_le_bytes().to_vec());
    match rig.run(&plan, &rig.read_back(), no_tamper) {
        Err(Refusal::Mismatch(m)) => {
            assert_eq!(m.class, Class::Unparsed);
            assert_eq!(m.detail, "riff size");
        }
        other => panic!("expected unparsed, got {other:?}"),
    }
}

#[test]
fn a_temp_the_walker_cannot_parse_is_unparsed() {
    let rig = Rig::new("garbled");
    let plan = rig.plan(&untouched());
    let data = rig.data().start as usize - 4;
    let result = rig.run(&plan, &rig.read_back(), |t| {
        t[data..data + 4].copy_from_slice(&u32::MAX.to_le_bytes());
    });
    assert_eq!(class_of(result), Class::Unparsed);
}

#[test]
fn a_derived_field_the_temp_does_not_hold_is_loss() {
    let rig = Rig::new("derived");
    let mut plan = rig.plan(&untouched());
    plan.derived.push(derived("riff size", 12..16));
    assert_eq!(
        class_of(rig.run(&plan, &rig.read_back(), no_tamper)),
        Class::Loss
    );
}

#[test]
fn a_read_back_change_outside_the_edit_is_loss() {
    let rig = Rig::new("readback");
    let plan = retitle(&rig, "Toy two");
    match rig.run(&plan, &rig.read_back(), no_tamper) {
        Err(Refusal::Mismatch(m)) => {
            assert_eq!(m.class, Class::Loss);
            assert!(m.detail.contains("Title"), "{}", m.detail);
        }
        other => panic!("expected loss, got {other:?}"),
    }
}

#[test]
fn a_named_field_must_read_as_intended() {
    let rig = Rig::new("intended");
    let plan = retitle(&rig, "Toy two");
    let mut expect = rig.read_back();
    expect.named = vec![Field::Title];
    expect.intended.title = Some("Toy three".to_string());
    assert_eq!(class_of(rig.run(&plan, &expect, no_tamper)), Class::Loss);
}

#[test]
fn a_decode_count_off_by_one_is_payload_change() {
    let rig = Rig::new("count");
    let data = rig.data();
    let mut plan = rig.plan(&[
        Out::Keep(0),
        Out::Keep(1),
        Out::Keep(2),
        Out::Data(data.start..data.start + 8000),
    ]);
    plan.expect = Expect::Trim {
        samples: 4001,
        md5: None,
    };
    let mut expect = rig.read_back();
    expect.named = vec![Field::Duration];
    expect.intended.duration_secs = Some(0.5);
    match rig.run(&plan, &expect, no_tamper) {
        Err(Refusal::Mismatch(m)) => {
            assert_eq!(m.class, Class::PayloadChange);
            assert!(m.detail.contains("4000 samples, not 4001"), "{}", m.detail);
        }
        other => panic!("expected payload change, got {other:?}"),
    }
}

// ---- Source, pace and decode ----

#[test]
fn the_source_restat_refuses_changed() {
    let rig = Rig::new("restat");
    let plan = rig.plan(&untouched());
    let temp = rig.dir.path.join("temp.wav");
    let flag = AtomicBool::new(false);
    let mut pace = Pace::new(&flag, NEVER).with_clock(|| 0);
    let emitted = emit(&rig.source, &rig.layout, &plan, &temp, &mut pace).unwrap();
    let (pre_size, pre_mtime) = file_stats_checked(&rig.source).unwrap();
    let moved = Source {
        path: &rig.source,
        layout: &rig.layout,
        pre_size: pre_size - 1,
        pre_mtime,
    };
    let result = verify(
        &moved,
        &plan,
        &emitted,
        &temp,
        &rig.read_back(),
        &ToyRiff,
        &mut pace,
    );
    assert!(matches!(result, Err(Refusal::Changed)), "{result:?}");
}

#[test]
fn a_yield_stops_the_verify() {
    let rig = Rig::new("yield");
    let plan = rig.plan(&untouched());
    let temp = rig.dir.path.join("temp.wav");
    let flag = AtomicBool::new(false);
    let mut pace = Pace::new(&flag, NEVER).with_clock(|| 0);
    let emitted = emit(&rig.source, &rig.layout, &plan, &temp, &mut pace).unwrap();
    let (pre_size, pre_mtime) = file_stats_checked(&rig.source).unwrap();
    let source = Source {
        path: &rig.source,
        layout: &rig.layout,
        pre_size,
        pre_mtime,
    };
    flag.store(true, Ordering::SeqCst);
    let result = verify(
        &source,
        &plan,
        &emitted,
        &temp,
        &rig.read_back(),
        &ToyRiff,
        &mut pace,
    );
    assert!(
        matches!(result, Err(Refusal::Paused(Paused::Yielded))),
        "{result:?}"
    );
}

// A FLAC of ramp blocks with `stored` as its STREAMINFO MD5, and the MD5 its audio really has.
fn flac_with_md5(dir: &TempDir, stored: Option<[u8; 16]>) -> (PathBuf, [u8; 16]) {
    let (blocks, block_size) = (4, 1024);
    let mut bytes = flac_bytes(blocks, block_size);
    let mut md5 = Md5::default();
    let audio: Vec<u8> = (0..blocks * block_size)
        .flat_map(|i| ramp(i).to_le_bytes())
        .collect();
    md5.process_buf_bytes(&audio);
    let real = md5.md5();
    bytes[26..42].copy_from_slice(&stored.unwrap_or(real));
    let path = dir.path.join("temp.flac");
    fs::write(&path, bytes).unwrap();
    (path, real)
}

fn decode_check(path: &Path, samples: u64, md5: Option<[u8; 16]>) -> Result<(), Refusal> {
    let flag = AtomicBool::new(false);
    let mut pace = Pace::new(&flag, NEVER).with_clock(|| 0);
    decode::check(path, samples, md5, &mut pace)
}

#[test]
fn a_flac_passes_when_its_audio_matches_the_planned_md5() {
    let dir = TempDir::new("md5");
    let (path, real) = flac_with_md5(&dir, None);
    decode_check(&path, 4096, Some(real)).unwrap();
    assert_eq!(
        class_of(decode_check(&path, 4095, Some(real)).map(|_| unreachable!())),
        Class::PayloadChange
    );
}

#[test]
fn a_flac_storing_another_md5_than_the_plan_is_refused() {
    let dir = TempDir::new("md5_plan");
    let (path, real) = flac_with_md5(&dir, None);
    let mut other = real;
    other[0] ^= 1;
    let result = decode_check(&path, 4096, Some(other));
    assert_eq!(
        class_of(result.map(|_| unreachable!())),
        Class::PayloadChange
    );
}

#[test]
fn a_flac_whose_audio_does_not_match_its_md5_is_refused() {
    let dir = TempDir::new("md5_audio");
    let stale = [9; 16];
    let (path, _) = flac_with_md5(&dir, Some(stale));
    match decode_check(&path, 4096, Some(stale)) {
        Err(Refusal::Mismatch(m)) => {
            assert_eq!(m.class, Class::PayloadChange);
            assert!(m.detail.contains("does not match"), "{}", m.detail);
        }
        other => panic!("expected payload change, got {other:?}"),
    }
}

#[test]
fn a_temp_no_decoder_reads_is_unparsed() {
    let dir = TempDir::new("undecodable");
    let path = dir.path.join("temp.wav");
    fs::write(&path, b"RIFF\x04\0\0\0WAVE").unwrap();
    let result = decode_check(&path, 0, None);
    assert_eq!(class_of(result.map(|_| unreachable!())), Class::Unparsed);
}

#[test]
fn only_edited_derived_and_slack_pass() {
    let passing: Vec<_> = [
        Class::Edited,
        Class::Derived,
        Class::Slack,
        Class::Loss,
        Class::Reorder,
        Class::PayloadChange,
        Class::Unparsed,
    ]
    .into_iter()
    .filter(|c| c.passes())
    .collect();
    assert_eq!(passing, [Class::Edited, Class::Derived, Class::Slack]);
}
