use super::super::frames::{coded_number, crc16 as frame_crc16, crc8};
use super::super::seektable::{PLACEHOLDER, POINT_LEN};
use super::super::{block_header, Flac, MARKER, PADDING, VORBIS_COMMENT};
use super::*;
use crate::audio::stream::test_media::{flac_bytes, ramp};
use crate::dto::Segment;
use crate::file_writes::container::emit::emit;
use crate::file_writes::corpus::scenarios::{Ctx, Outcome};
use crate::file_writes::corpus::TempDir;
use crate::file_writes::trim::flac_duration_secs;
use crate::file_writes::trim_plan;
use crate::file_writes::verify::read_back::{Field, ReadBack};
use crate::file_writes::verify::{verify, Source, Walk};
use crate::scan::{file_stats_checked, read_tags_detailed};
use crate::splice::Format;
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use symphonia::core::checksum::Md5;
use symphonia::core::io::Monitor;

const BLOCK: usize = 16;
const FRAMES: usize = 200;
const TOTAL: u64 = (BLOCK * FRAMES) as u64;
const NEVER: &dyn Fn() -> bool = &|| false;

// ---- Building files ----

fn block(kind: u8, last: bool, body: &[u8]) -> Vec<u8> {
    let mut out = block_header(kind, last, body.len() as u64)
        .unwrap()
        .to_vec();
    out.extend_from_slice(body);
    out
}

// The STREAMINFO body and the frames of `flac_bytes`: mono 16-bit ramp frames numbered from 0,
// whose numbers take two bytes from frame 128 on.
fn stream() -> (Vec<u8>, Vec<u8>) {
    let plain = flac_bytes(FRAMES, BLOCK);
    (plain[8..42].to_vec(), plain[42..].to_vec())
}

// The length of frame `n` of `stream`: header, verbatim subframe, CRC-16.
fn frame_len(n: usize) -> u64 {
    (4 + coded_number(n as u64).len() + 2 + 1 + 1 + 2 * BLOCK + 2) as u64
}

/// A FLAC of `stream`'s frames with `blocks` after STREAMINFO, then `trailing` after the frames.
pub(crate) fn flac_file(blocks: &[(u8, Vec<u8>)], trailing: &[u8]) -> Vec<u8> {
    flac_of(stream(), blocks, trailing)
}

fn flac_of(stream: (Vec<u8>, Vec<u8>), blocks: &[(u8, Vec<u8>)], trailing: &[u8]) -> Vec<u8> {
    let (info, frames) = stream;
    let mut all = vec![(STREAMINFO, info)];
    all.extend(blocks.iter().cloned());
    let mut out = MARKER.to_vec();
    let n = all.len();
    for (i, (kind, body)) in all.into_iter().enumerate() {
        out.extend(block(kind, i + 1 == n, &body));
    }
    out.extend(frames);
    out.extend_from_slice(trailing);
    out
}

// A seek point at every tenth frame, then two placeholders.
fn seektable() -> Vec<u8> {
    let mut body = Vec::new();
    let mut offset = 0u64;
    for n in 0..FRAMES {
        if n % 10 == 0 {
            body.extend_from_slice(&((n * BLOCK) as u64).to_be_bytes());
            body.extend_from_slice(&offset.to_be_bytes());
            body.extend_from_slice(&(BLOCK as u16).to_be_bytes());
        }
        offset += frame_len(n);
    }
    for _ in 0..2 {
        body.extend_from_slice(&PLACEHOLDER.to_be_bytes());
        body.extend_from_slice(&[0; POINT_LEN - 8]);
    }
    body
}

fn entry(text: &[u8]) -> Vec<u8> {
    [&(text.len() as u32).to_le_bytes()[..], text].concat()
}

fn comment(entries: &[&[u8]]) -> Vec<u8> {
    let mut out = entry(b"reference libFLAC 1.4.3 20230623");
    out.extend_from_slice(&(entries.len() as u32).to_le_bytes());
    for e in entries {
        out.extend(entry(e));
    }
    out
}

// A non-CD cue sheet: each track at its offset with one index point at `index` after it, then the
// lead-out at the end of the stream.
fn cuesheet(tracks: &[u64], index: u64, cd: bool) -> Vec<u8> {
    let mut out = vec![0u8; 128];
    out.extend_from_slice(&0u64.to_be_bytes());
    out.push(if cd { 0x80 } else { 0 });
    out.extend_from_slice(&[0; 258]);
    out.push(tracks.len() as u8 + 1);
    for (i, &offset) in tracks.iter().enumerate() {
        out.extend_from_slice(&offset.to_be_bytes());
        out.push(i as u8 + 1);
        out.extend_from_slice(&[0; 12 + 14]);
        out.push(1);
        out.extend_from_slice(&index.to_be_bytes());
        out.extend_from_slice(&[1, 0, 0, 0]);
    }
    out.extend_from_slice(&TOTAL.to_be_bytes());
    out.push(if cd { 170 } else { 255 });
    out.extend_from_slice(&[0; 12 + 14]);
    out.push(0);
    out
}

// ---- Running a trim ----

fn paced<T>(work: impl FnOnce(&mut Pace) -> T) -> T {
    let flag = AtomicBool::new(false);
    let mut pace = Pace::new(&flag, NEVER);
    work(&mut pace)
}

fn plan_path(path: &Path, samples: Range<u64>) -> Result<TrimFlac, TrimError> {
    let mut file = File::open(path)?;
    paced(|pace| plan_trim(&mut file, samples, pace))
}

/// Plans keeping `samples` of the FLAC at `source`, writes the temp at `temp` and runs the whole
/// verifier, decode and MD5 included, with the duration and, when removed, the ReplayGain read
/// back as the trim leaves them.
pub(crate) fn trim_verified(
    source: &Path,
    samples: Range<u64>,
    temp: &Path,
) -> Result<TrimFlac, String> {
    let planned = plan_path(source, samples).map_err(|e| format!("plan: {e}"))?;
    let _ = fs::remove_file(temp);
    let flag = AtomicBool::new(false);
    let mut pace = Pace::new(&flag, NEVER);
    let emitted = emit(source, &planned.layout, &planned.plan, temp, &mut pace)
        .map_err(|e| format!("emit: {e}"))?;
    let (pre_size, pre_mtime) = file_stats_checked(source).map_err(|e| e.to_string())?;
    let from = Source {
        path: source,
        layout: &planned.layout,
        pre_size,
        pre_mtime,
    };
    let before = read_tags_detailed(source).0;
    let mut intended = before.clone();
    let preview = &planned.preview;
    let kept = preview.kept.end - preview.kept.start;
    intended.duration_secs = Some(flac_duration_secs(kept, preview.sample_rate));
    let mut named = vec![Field::Duration];
    if preview.loudness_removed {
        named.push(Field::ReplayGain);
        intended.rg_track_gain = None;
        intended.rg_track_peak = None;
        intended.rg_album_gain = None;
        intended.rg_album_peak = None;
    }
    let expect = ReadBack {
        before,
        named,
        intended,
    };
    verify(
        &from,
        &planned.plan,
        &emitted,
        temp,
        &expect,
        &Flac,
        &mut pace,
    )
    .map_err(|e| format!("verify: {e}"))?;
    Ok(planned)
}

struct Rig {
    dir: TempDir,
    source: PathBuf,
}

impl Rig {
    fn new(bytes: &[u8]) -> Self {
        let dir = TempDir::new("flac_trim");
        let source = dir.path.join("song.flac");
        fs::write(&source, bytes).unwrap();
        Rig { dir, source }
    }

    fn plan(&self, samples: Range<u64>) -> Result<TrimFlac, TrimError> {
        plan_path(&self.source, samples)
    }

    fn trim(&self, samples: Range<u64>) -> (TrimFlac, Vec<u8>) {
        let temp = self.dir.path.join("temp.flac");
        let planned = trim_verified(&self.source, samples, &temp).unwrap();
        (planned, fs::read(&temp).unwrap())
    }
}

fn walk_bytes(bytes: &[u8]) -> FlacFile {
    let mut cursor = std::io::Cursor::new(bytes);
    paced(|pace| walk_flac(&mut cursor, bytes.len() as u64, pace)).unwrap()
}

// The body of the first block of type `kind`.
fn body_of(bytes: &[u8], kind: u8) -> Vec<u8> {
    let flac = walk_bytes(bytes);
    let block = flac.blocks.iter().find(|b| b.kind == kind).unwrap();
    let range = block.body_range();
    bytes[range.start as usize..range.end as usize].to_vec()
}

// The MD5 of the ramp samples `kept`, as FLAC takes it.
fn ramp_md5(kept: Range<u64>) -> [u8; 16] {
    let mut md5 = Md5::default();
    for i in kept {
        md5.process_buf_bytes(&ramp(i as usize).to_le_bytes());
    }
    md5.md5()
}

// The frame numbers of every frame header in `bytes`, walked from the first frame.
fn frame_numbers(bytes: &[u8]) -> Vec<u64> {
    let flac = walk_bytes(bytes);
    let mut cursor = std::io::Cursor::new(bytes);
    let mut numbers = Vec::new();
    paced(|pace| {
        walk_frames(
            &mut cursor,
            flac.frames(),
            BLOCK as u32,
            pace,
            |frame, _| -> Result<(), TrimError> {
                numbers.push(frame.header.number);
                Ok(())
            },
        )
    })
    .unwrap();
    numbers
}

// ---- Cuts ----

#[test]
fn head_tail_and_both_cuts_keep_whole_frames_with_the_md5_of_the_kept_audio() {
    let rig = Rig::new(&flac_file(&[(PADDING, vec![0; 32])], &[]));
    // Frame 150 starts at 2400; 2405 snaps down, 2410 up to 2416; 3195 snaps to the end.
    for (asked, kept) in [
        (2405..TOTAL, 2400..TOTAL),
        (0..1003, 0..1008),
        (2410..3195, 2416..TOTAL),
    ] {
        let (planned, written) = rig.trim(asked.clone());
        assert_eq!(planned.preview.kept, kept, "{asked:?}");
        let info = streaminfo::parse(&body_of(&written, STREAMINFO));
        assert_eq!(info.total, kept.end - kept.start, "{asked:?}");
        assert_eq!(
            body_of(&written, STREAMINFO)[18..34],
            ramp_md5(kept.clone()),
            "{asked:?}"
        );
        let n = (kept.end - kept.start).div_ceil(BLOCK as u64);
        assert_eq!(frame_numbers(&written), (0..n).collect::<Vec<_>>());
    }
}

#[test]
fn a_head_cut_renumbers_every_header_and_a_tail_cut_copies_its_frames_verbatim() {
    let source = flac_file(&[], &[]);
    let rig = Rig::new(&source);

    let (_, head) = rig.trim(2400..TOTAL);
    let frames = walk_bytes(&head).frames();
    let first = &head[frames.start as usize..];
    // Frame 150 held a two-byte number; frame 0 holds one.
    let header = parse_header(first).unwrap();
    assert_eq!((header.number, header.number_len), (0, 1));
    let len = frame_len(0) as usize;
    assert_eq!(
        frame_crc16(&first[..len - 2], &[]),
        u16::from_be_bytes([first[len - 2], first[len - 1]])
    );

    let (planned, tail) = rig.trim(0..1600);
    let source_frames = walk_bytes(&source).frames();
    let kept: u64 = (0..100).map(frame_len).sum();
    let start = source_frames.start as usize;
    let frames = walk_bytes(&tail).frames();
    assert_eq!(
        &tail[frames.start as usize..],
        &source[start..start + kept as usize]
    );
    assert!(!planned
        .plan
        .pieces
        .iter()
        .any(|p| matches!(p, crate::file_writes::container::Piece::Payload(_))));
}

#[test]
fn every_seek_point_lands_on_the_header_of_its_frame() {
    let rig = Rig::new(&flac_file(&[(3, seektable())], &[]));
    let (_, written) = rig.trim(1205..TOTAL);
    let table = body_of(&written, 3);
    assert_eq!(table.len(), seektable().len());
    let frames = walk_bytes(&written).frames();
    let points: Vec<[u8; POINT_LEN]> = table.as_chunks::<POINT_LEN>().0.to_vec();
    // The cut starts at frame 75: points at frames 80, 90, ... 190 stay, 0 to 70 become placeholders.
    let real: Vec<_> = points
        .iter()
        .filter(|p| u64::from_be_bytes(p[..8].try_into().unwrap()) != PLACEHOLDER)
        .collect();
    assert_eq!(real.len(), 12);
    assert_eq!(points.len() - real.len(), 10);
    for point in real {
        let sample = u64::from_be_bytes(point[..8].try_into().unwrap());
        let offset = u64::from_be_bytes(point[8..16].try_into().unwrap());
        let at = (frames.start + offset) as usize;
        let header = parse_header(&written[at..]).unwrap();
        assert_eq!(header.number * BLOCK as u64, sample);
    }
}

#[test]
fn a_variable_blocksize_stream_is_refused_as_layout() {
    let (info, mut frames) = stream();
    // The first frame, numbered by its sample in a variable-blocksize stream, with its CRCs.
    frames[1] = 0xF9;
    frames[7] = crc8(&frames[..7]);
    let len = frame_len(0) as usize;
    let crc = frame_crc16(&frames[..len - 2], &[]);
    frames[len - 2..len].copy_from_slice(&crc.to_be_bytes());
    let rig = Rig::new(&flac_of((info, frames), &[], &[]));
    match rig.plan(160..TOTAL) {
        Err(TrimError::Layout(d)) => assert_eq!(d, "a variable-blocksize stream"),
        other => panic!("{other:?}"),
    }
}

#[test]
fn the_trim_plan_reports_the_snapped_samples_and_the_cue_tracks_it_moves() {
    let rig = Rig::new(&flac_file(&[(5, cuesheet(&[1600], 160, false))], &[]));
    let segment = |start_frame, end_frame| Segment {
        start_frame,
        end_frame,
        title: None,
        artist: None,
        track_no: None,
    };
    let plan = trim_plan::plan_trim(&rig.source, &segment(1205, 3002)).unwrap();
    assert_eq!(
        (plan.start_frame, plan.end_frame, plan.snapped),
        (1200, 3008, true)
    );
    assert_eq!(plan.moved.map(|m| m.n), Some(1));
    assert_eq!(plan.refusal, None);

    let exact = trim_plan::plan_trim(&rig.source, &segment(1200, 3008)).unwrap();
    assert!(!exact.snapped);
}

// ---- Time data and loudness ----

#[test]
fn a_head_cut_moves_the_cue_tracks_and_the_lead_out_follows_the_end() {
    let rig = Rig::new(&flac_file(&[(5, cuesheet(&[800, 1600], 160, false))], &[]));
    let (planned, written) = rig.trim(800..2400);
    assert_eq!(planned.preview.markers, 2);
    let sheet = body_of(&written, 5);
    let offset = |track: usize| {
        let at = 396 + track * (36 + 12);
        u64::from_be_bytes(sheet[at..at + 8].try_into().unwrap())
    };
    assert_eq!((offset(0), offset(1)), (0, 800));
    let lead_out = 396 + 2 * 48;
    assert_eq!(
        u64::from_be_bytes(sheet[lead_out..lead_out + 8].try_into().unwrap()),
        1600
    );
}

#[test]
fn a_cue_track_or_index_in_the_cut_is_refused() {
    for (tracks, index, samples, what) in [
        (vec![0u64, 1600], 0, 160..TOTAL, "track 1 at 0"),
        (vec![800], 1000, 0..1600, "track 1 index 1 at 1800"),
    ] {
        let rig = Rig::new(&flac_file(&[(5, cuesheet(&tracks, index, false))], &[]));
        match rig.plan(samples) {
            Err(TrimError::PointInCut(d)) => assert_eq!(d, what),
            other => panic!("{other:?}"),
        }
    }
}

#[test]
fn a_cd_cuesheet_cut_off_the_cd_frame_grid_is_refused() {
    let rig = Rig::new(&flac_file(&[(5, cuesheet(&[1176], 0, true))], &[]));
    assert!(matches!(rig.plan(0..TOTAL), Err(TrimError::Layout(d)) if d.contains("CD frame grid")));
}

#[test]
fn replaygain_entries_are_removed_and_every_other_entry_is_kept() {
    let entries: [&[u8]; 4] = [
        b"TITLE=Song",
        b"REPLAYGAIN_TRACK_GAIN=-6.52 dB",
        b"replaygain_track_peak=0.98",
        b"ARTIST=One",
    ];
    let rig = Rig::new(&flac_file(
        &[(VORBIS_COMMENT, comment(&entries)), (PADDING, vec![0; 64])],
        &[],
    ));
    let (planned, written) = rig.trim(0..1600);
    assert!(planned.preview.loudness_removed);
    let kept = comment(&[b"TITLE=Song", b"ARTIST=One"]);
    assert_eq!(body_of(&written, VORBIS_COMMENT), kept);
    let raw = read_tags_detailed(&rig.dir.path.join("temp.flac")).0;
    assert_eq!(raw.rg_track_gain, None);
    assert_eq!(raw.title.as_deref(), Some("Song"));

    let plain = Rig::new(&flac_file(&[(VORBIS_COMMENT, comment(&entries[..1]))], &[]));
    assert!(!plain.plan(0..1600).unwrap().preview.loudness_removed);
}

// ---- Bytes after the frames ----

#[test]
fn an_id3v1_tag_after_the_frames_is_refused() {
    let mut tag = b"TAG".to_vec();
    tag.extend_from_slice(b"Song");
    tag.resize(128, 0);
    let rig = Rig::new(&flac_file(&[], &tag));
    match rig.plan(1600..TOTAL) {
        Err(TrimError::Layout(d)) => assert_eq!(d, "an ID3v1 tag after the frames"),
        other => panic!("{other:?}"),
    }
}

#[test]
fn other_bytes_after_the_frames_are_refused() {
    let rig = Rig::new(&flac_file(&[], b"APETAGEX stray bytes"));
    match rig.plan(0..1600) {
        Err(TrimError::Layout(d)) => assert!(d.contains("CRC-16"), "{d}"),
        other => panic!("{other:?}"),
    }
}

// ---- Corpus scenario ----

/// Head, tail and both cuts of a tenth each, through the verifier with its decode and MD5 check;
/// the outputs are kept for a player or `flac -t` to open.
pub(crate) fn trims(ctx: &Ctx) -> Outcome {
    if Format::from_source(ctx.path) != Some(Format::Flac) {
        return Outcome::Skipped("not a flac file".to_string());
    }
    let total = match File::open(ctx.path)
        .map_err(TrimError::from)
        .and_then(|mut f| paced(|pace| preview_trim(&mut f, 0..u64::MAX, pace)))
    {
        Ok(preview) => preview.kept.end,
        Err(TrimError::PointInCut(d)) => return Outcome::Skipped(d),
        Err(e) => return Outcome::Failed(format!("does not plan: {e}")),
    };
    let tenth = total / 10;
    let mut skipped = Vec::new();
    for (name, samples) in [
        ("head", tenth..total),
        ("tail", 0..total - tenth),
        ("both", tenth..total - tenth),
    ] {
        let temp = ctx.out_path(&format!("trim-{name}.flac"));
        match trim_verified(ctx.path, samples, &temp) {
            Ok(_) => {}
            Err(e) if e.starts_with("plan: pointInCut") => skipped.push(name),
            Err(e) => return Outcome::Failed(format!("{name}: {e}")),
        }
    }
    match skipped.is_empty() {
        true => Outcome::Passed,
        false => Outcome::Skipped(format!(
            "a cue point falls in the {} cut",
            skipped.join(", ")
        )),
    }
}

#[test]
fn the_trim_scenario_passes_on_a_synthetic_flac() {
    let root = TempDir::new("flac_trim_corpus");
    let out = TempDir::new("flac_trim_corpus_out");
    let path = root.path.join("a.flac");
    fs::write(&path, flac_file(&[(3, seektable())], &[])).unwrap();
    let golden = crate::file_writes::corpus::golden::Golden::none();
    let walker: &dyn Walk = &Flac;
    let ctx = Ctx {
        path: &path,
        folder: "flac",
        walker: Some(walker),
        refuses: None,
        out: &out.path,
        golden: &golden,
    };
    assert_eq!(trims(&ctx), Outcome::Passed);
    assert!(ctx.out_path("trim-both.flac").exists());
}

// ---- Fuzz ----

#[test]
fn the_planner_refuses_or_plans_every_mutated_file_without_a_panic() {
    use crate::file_writes::fuzz::{mutate, Rng, MUTATIONS, SEED};
    let source = flac_file(
        &[
            (3, seektable()),
            (VORBIS_COMMENT, comment(&[b"REPLAYGAIN_TRACK_GAIN=-1 dB"])),
            (5, cuesheet(&[1600], 16, false)),
        ],
        &[],
    );
    let mut rng = Rng::new(SEED);
    for _ in 0..MUTATIONS {
        let bytes = mutate(&source, &mut rng);
        let mut cursor = std::io::Cursor::new(&bytes);
        let _ = paced(|pace| plan_trim(&mut cursor, 1600..TOTAL, pace));
    }
}

#[test]
fn a_tag_write_with_new_payload_bytes_is_refused_before_any_temp() {
    use crate::file_writes::container::Piece;
    use crate::file_writes::verify::{check_plan, Class, Refusal};
    let rig = Rig::new(&flac_file(&[], &[]));
    let mut file = File::open(&rig.source).unwrap();
    let mut planned = paced(|pace| super::super::tags::plan_tags(&mut file, &[], pace)).unwrap();
    planned.plan.pieces.push(Piece::Payload(vec![0xFF]));
    match check_plan(&planned.layout, &planned.plan) {
        Err(Refusal::Mismatch(m)) => assert_eq!(m.class, Class::PayloadChange),
        other => panic!("{other:?}"),
    }
}
