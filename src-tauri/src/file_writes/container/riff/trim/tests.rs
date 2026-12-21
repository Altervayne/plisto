use super::*;
use crate::file_writes::container::emit::emit;
use crate::file_writes::container::riff::tests::{chunk, list, riff_of};
use crate::file_writes::container::riff::Wav;
use crate::file_writes::corpus::scenarios::{Ctx, Outcome};
use crate::file_writes::corpus::TempDir;
use crate::file_writes::verify::read_back::{Field, ReadBack};
use crate::file_writes::verify::{verify, Source, Walk};
use crate::scan::{file_stats_checked, read_tags_detailed};
use crate::splice::Format;
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

const RATE: u32 = 8000;
const NEVER: &dyn Fn() -> bool = &|| false;

// ---- Building files ----

/// A sample format a test WAV is written in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Sample {
    I16,
    I24,
    /// 32-bit float in an extensible fmt chunk.
    F32,
}

impl Sample {
    fn bytes(self) -> u16 {
        match self {
            Sample::I16 => 2,
            Sample::I24 => 3,
            Sample::F32 => 4,
        }
    }
}

pub(crate) fn fmt(sample: Sample, channels: u16) -> Vec<u8> {
    let align = sample.bytes() * channels;
    let tag: u16 = match sample {
        Sample::F32 => 0xFFFE,
        _ => 1,
    };
    let mut body = tag.to_le_bytes().to_vec();
    body.extend_from_slice(&channels.to_le_bytes());
    body.extend_from_slice(&RATE.to_le_bytes());
    body.extend_from_slice(&(RATE * u32::from(align)).to_le_bytes());
    body.extend_from_slice(&align.to_le_bytes());
    body.extend_from_slice(&(sample.bytes() * 8).to_le_bytes());
    if sample == Sample::F32 {
        body.extend_from_slice(&22u16.to_le_bytes());
        body.extend_from_slice(&32u16.to_le_bytes());
        body.extend_from_slice(&3u32.to_le_bytes());
        body.extend_from_slice(&[
            3, 0, 0, 0, 0, 0, 0x10, 0, 0x80, 0, 0, 0xAA, 0, 0x38, 0x9B, 0x71,
        ]);
    }
    chunk(b"fmt ", &body)
}

/// The body of `frames` frames of `align` bytes, each byte telling its place apart.
pub(crate) fn samples(align: u16, frames: u32) -> Vec<u8> {
    let n = frames as usize * align as usize;
    (0..n).map(|i| (i * 7 + i / 251) as u8).collect()
}

fn fact(frames: u32) -> Vec<u8> {
    chunk(b"fact", &frames.to_le_bytes())
}

fn cue(points: &[(u32, u32)]) -> Vec<u8> {
    let mut body = (points.len() as u32).to_le_bytes().to_vec();
    for &(id, at) in points {
        body.extend_from_slice(&id.to_le_bytes());
        body.extend_from_slice(&at.to_le_bytes());
        body.extend_from_slice(b"data");
        body.extend_from_slice(&[0; 8]);
        body.extend_from_slice(&at.to_le_bytes());
    }
    chunk(b"cue ", &body)
}

fn smpl(loops: &[(u32, u32)]) -> Vec<u8> {
    let mut body = vec![0u8; SMPL_HEADER_LEN];
    body[28..32].copy_from_slice(&(loops.len() as u32).to_le_bytes());
    for (i, &(start, end)) in loops.iter().enumerate() {
        body.extend_from_slice(&(i as u32 + 1).to_le_bytes());
        body.extend_from_slice(&[0; 4]);
        body.extend_from_slice(&start.to_le_bytes());
        body.extend_from_slice(&end.to_le_bytes());
        body.extend_from_slice(&[0; 8]);
    }
    chunk(b"smpl", &body)
}

fn bext(time_reference: u64) -> Vec<u8> {
    let mut body = vec![0u8; 602];
    body[..4].copy_from_slice(b"Desc");
    body[TIME_REFERENCE_AT..TIME_REFERENCE_AT + 8].copy_from_slice(&time_reference.to_le_bytes());
    body[346] = 1;
    chunk(b"bext", &body)
}

fn adtl(id: u32, region: u32) -> Vec<u8> {
    let mut ltxt = id.to_le_bytes().to_vec();
    ltxt.extend_from_slice(&region.to_le_bytes());
    ltxt.extend_from_slice(b"rgn ");
    ltxt.extend_from_slice(&[0; 8]);
    let labl = [&id.to_le_bytes()[..], b"Mark\0"].concat();
    list(b"adtl", &[chunk(b"labl", &labl), chunk(b"ltxt", &ltxt)])
}

fn frame(id: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let mut out = id.to_vec();
    out.extend_from_slice(&(body.len() as u32).to_be_bytes());
    out.extend_from_slice(&[0, 0]);
    out.extend_from_slice(body);
    out
}

fn txxx(description: &str, value: &str) -> Vec<u8> {
    let body = [&[0u8][..], description.as_bytes(), b"\0", value.as_bytes()].concat();
    frame(b"TXXX", &body)
}

fn text(id: &[u8; 4], value: &str) -> Vec<u8> {
    frame(id, &[&[0u8][..], value.as_bytes()].concat())
}

// An ID3v2.3 tag of `frames` and some padding, as an `id3 ` chunk.
fn id3(frames: &[Vec<u8>]) -> Vec<u8> {
    let mut body = frames.concat();
    body.resize(body.len() + 64, 0);
    let n = body.len();
    let size = [
        (n >> 21) as u8 & 0x7F,
        (n >> 14) as u8 & 0x7F,
        (n >> 7) as u8 & 0x7F,
        n as u8 & 0x7F,
    ];
    chunk(b"id3 ", &[&b"ID3\x03\x00\x00"[..], &size, &body].concat())
}

/// A WAV of `frames` frames with `before` between fmt and data and `after` past the data.
pub(crate) fn wav_with(
    sample: Sample,
    channels: u16,
    frames: u32,
    before: &[Vec<u8>],
    after: &[Vec<u8>],
) -> Vec<u8> {
    let align = sample.bytes() * channels;
    let mut chunks = vec![fmt(sample, channels)];
    chunks.extend_from_slice(before);
    chunks.push(chunk(b"data", &samples(align, frames)));
    chunks.extend_from_slice(after);
    riff_of(b"RIFF", &chunks)
}

// The broadcast WAV the marker tests cut: fact, bext, cue points at 300 and 500, a loop over
// 400..=450, a region of 100 from the cue at 500, and ReplayGain beside other TXXX frames.
fn marked(sample: Sample, channels: u16) -> Vec<u8> {
    let before = [
        fact(1000),
        bext(5_000),
        cue(&[(1, 300), (2, 500)]),
        smpl(&[(400, 450)]),
        adtl(2, 100),
    ];
    let after = [id3(&[
        text(b"TIT2", "Song"),
        txxx("REPLAYGAIN_TRACK_GAIN", "-6.52 dB"),
        txxx("MusicBrainz Album Id", "abc"),
        txxx("replaygain_track_peak", "0.98"),
        text(b"TLEN", "125000"),
        txxx("Script", "Latn"),
    ])];
    wav_with(sample, channels, 1000, &before, &after)
}

// ---- Running a trim ----

fn paced<T>(work: impl FnOnce(&mut Pace) -> T) -> T {
    let flag = AtomicBool::new(false);
    let mut pace = Pace::new(&flag, NEVER);
    work(&mut pace)
}

fn plan_path(path: &Path, frames: Range<u64>) -> Result<TrimWav, TrimError> {
    let mut file = File::open(path)?;
    paced(|pace| plan_trim(&mut file, frames, pace))
}

/// Plans keeping `frames` of the WAV at `source`, writes the temp at `temp` and runs the whole
/// verifier, with the duration and, when removed, the ReplayGain read back as the trim leaves them.
pub(crate) fn trim_verified(
    source: &Path,
    frames: Range<u64>,
    temp: &Path,
) -> Result<TrimWav, String> {
    let planned = plan_path(source, frames).map_err(|e| format!("plan: {e}"))?;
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
    let kept = planned.kept.end - planned.kept.start;
    intended.duration_secs = Some(kept as f64 / f64::from(planned.sample_rate));
    let mut named = vec![Field::Duration];
    if planned.loudness_removed {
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
        &Wav,
        &mut pace,
    )
    .map_err(|e| format!("refused: {e}"))?;
    Ok(planned)
}

struct Rig {
    dir: TempDir,
    source: PathBuf,
}

impl Rig {
    fn new(bytes: &[u8]) -> Self {
        let dir = TempDir::new("riff_trim");
        let source = dir.path.join("song.wav");
        fs::write(&source, bytes).unwrap();
        Rig { dir, source }
    }

    fn plan(&self, frames: Range<u64>) -> Result<TrimWav, TrimError> {
        plan_path(&self.source, frames)
    }

    // Trims through the verifier; returns the plan and the written file.
    fn trim(&self, frames: Range<u64>) -> (TrimWav, Vec<u8>) {
        let temp = self.dir.path.join("temp.wav");
        let planned = trim_verified(&self.source, frames, &temp).unwrap();
        (planned, fs::read(&temp).unwrap())
    }
}

// The body of the first chunk `id` of a RIFF file.
fn find_chunk<'a>(bytes: &'a [u8], id: &[u8; 4]) -> Option<&'a [u8]> {
    let mut at = 12;
    while at + 8 <= bytes.len() {
        let size = u32::from_le_bytes(bytes[at + 4..at + 8].try_into().unwrap()) as usize;
        if &bytes[at..at + 4] == id {
            return Some(&bytes[at + 8..at + 8 + size]);
        }
        at += 8 + size + size % 2;
    }
    None
}

fn body_of<'a>(bytes: &'a [u8], id: &[u8; 4]) -> &'a [u8] {
    find_chunk(bytes, id).unwrap_or_else(|| panic!("no {} chunk", String::from_utf8_lossy(id)))
}

fn u32_at(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap())
}

// ---- Cuts ----

#[test]
fn head_tail_and_both_cuts_keep_the_exact_frames_in_every_sample_format() {
    for (sample, channels) in [(Sample::I16, 2), (Sample::I24, 1), (Sample::F32, 2)] {
        let align = u64::from(sample.bytes() * channels);
        let rig = Rig::new(&wav_with(sample, channels, 1001, &[fact(1001)], &[]));
        let data = samples(align as u16, 1001);
        for frames in [250..1001, 0..777, 101..900] {
            let (planned, out) = rig.trim(frames.clone());
            let what = format!("{sample:?} {frames:?}");
            assert_eq!(planned.kept, frames, "{what}");
            let bytes = &data[(frames.start * align) as usize..(frames.end * align) as usize];
            assert_eq!(body_of(&out, b"data"), bytes, "{what}");
            let fact = u32_at(body_of(&out, b"fact"), 0);
            assert_eq!(u64::from(fact), frames.end - frames.start, "{what}");
            assert_eq!(planned.markers, 0, "{what}");
            assert!(!planned.loudness_removed, "{what}");
        }
    }
}

#[test]
fn an_end_past_the_data_is_clamped_and_an_empty_cut_is_refused() {
    let rig = Rig::new(&wav_with(Sample::I16, 2, 400, &[], &[]));
    let (planned, _) = rig.trim(100..9_000);
    assert_eq!(planned.kept, 100..400);
    assert!(matches!(rig.plan(400..900), Err(TrimError::Layout(_))));
    assert!(matches!(rig.plan(50..50), Err(TrimError::Layout(_))));
}

#[test]
fn cue_points_and_loops_move_back_by_the_head_cut_and_bext_moves_forward() {
    let rig = Rig::new(&marked(Sample::I16, 2));
    let (planned, out) = rig.trim(200..900);
    assert_eq!(planned.markers, 3);

    let cue = body_of(&out, b"cue ");
    assert_eq!(u32_at(cue, 0), 2);
    for (i, at) in [(0, 100), (1, 300)] {
        let point = &cue[4 + i * 24..4 + (i + 1) * 24];
        assert_eq!(u32_at(point, 4), at);
        assert_eq!(u32_at(point, 20), at);
    }
    let smpl = body_of(&out, b"smpl");
    assert_eq!((u32_at(smpl, 44), u32_at(smpl, 48)), (200, 250));
    let bext = body_of(&out, b"bext");
    let at = &bext[TIME_REFERENCE_AT..TIME_REFERENCE_AT + 8];
    assert_eq!(u64::from_le_bytes(at.try_into().unwrap()), 5_200);
    // Labels follow their cue by id, so the list is as stored.
    let source = fs::read(&rig.source).unwrap();
    assert_eq!(body_of(&out, b"LIST"), body_of(&source, b"LIST"));
}

#[test]
fn a_tail_cut_moves_no_marker() {
    let rig = Rig::new(&marked(Sample::I24, 2));
    let source = fs::read(&rig.source).unwrap();
    let (_, out) = rig.trim(0..700);
    for id in [b"cue ", b"smpl", b"bext"] {
        assert_eq!(body_of(&out, id), body_of(&source, id));
    }
}

#[test]
fn a_point_loop_or_region_inside_the_cut_is_refused() {
    let rig = Rig::new(&marked(Sample::I16, 2));
    for frames in [301..900, 0..499, 410..1000, 0..440] {
        let result = rig.plan(frames.clone());
        assert!(
            matches!(result, Err(TrimError::PointInCut(_))),
            "{frames:?}: {result:?}"
        );
    }
    // The region from the cue at 500 runs 100 samples, so it needs the frames up to 600.
    assert!(rig.plan(0..600).is_ok());
    assert!(matches!(rig.plan(0..599), Err(TrimError::PointInCut(_))));
}

#[test]
fn replaygain_frames_are_removed_and_the_other_txxx_frames_kept() {
    let rig = Rig::new(&marked(Sample::F32, 2));
    let before = read_tags_detailed(&rig.source).0;
    assert!(before.rg_track_gain.is_some() && before.rg_track_peak.is_some());

    let (planned, out) = rig.trim(0..800);
    assert!(planned.loudness_removed);
    let tag = body_of(&out, b"id3 ");
    let has = |needle: &[u8]| tag.windows(needle.len()).any(|w| w == needle);
    assert!(!has(b"REPLAYGAIN_TRACK_GAIN") && !has(b"replaygain_track_peak"));
    assert!(has(b"MusicBrainz Album Id") && has(b"Script"));
    assert!(has(&text(b"TLEN", "100")));
    let after = read_tags_detailed(&rig.dir.path.join("temp.wav")).0;
    assert_eq!(after.rg_track_gain, None);
    assert_eq!(after.title.as_deref(), Some("Song"));
}

#[test]
fn a_credential_geob_frame_in_the_id3_chunk_is_dropped() {
    let mime = crate::file_writes::container::id3v2::credential::CREDENTIAL_MIME;
    let geob = frame(
        b"GEOB",
        &[&[0u8][..], mime, b"\0c2pa\0store\0\x01\x02"].concat(),
    );
    let tag = id3(&[text(b"TIT2", "Song"), geob]);
    let rig = Rig::new(&wav_with(Sample::I16, 2, 400, &[], &[tag]));
    let (planned, out) = rig.trim(0..200);
    let removed = crate::file_writes::container::id3v2::key(b"GEOB", 0);
    assert!(planned
        .plan
        .edits
        .iter()
        .any(|e| e.key == removed && e.op == crate::file_writes::container::EditOp::Remove));
    let tag = body_of(&out, b"id3 ");
    assert!(!tag.windows(mime.len()).any(|w| w == mime));
}

#[test]
fn chunks_frames_and_formats_the_writer_does_not_trim_are_refused() {
    let peak = chunk(b"PEAK", &[0; 16]);
    let sylt = id3(&[frame(b"SYLT", &[0; 12])]);
    for file in [
        wav_with(Sample::I16, 2, 100, &[peak], &[]),
        wav_with(Sample::I16, 2, 100, &[], &[sylt]),
    ] {
        let result = Rig::new(&file).plan(10..90);
        assert!(matches!(result, Err(TrimError::Layout(_))), "{result:?}");
    }
    let mut adpcm = wav_with(Sample::I16, 2, 100, &[], &[]);
    adpcm[20] = 2;
    let result = Rig::new(&adpcm).plan(10..90);
    assert!(matches!(result, Err(TrimError::Layout(_))), "{result:?}");
}

#[test]
fn an_odd_kept_length_gets_its_pad_byte() {
    let rig = Rig::new(&wav_with(Sample::I24, 1, 300, &[], &[chunk(b"note", b"x")]));
    let (_, out) = rig.trim(0..101);
    assert_eq!(body_of(&out, b"data").len(), 303);
    assert_eq!(body_of(&out, b"note"), b"x");
}

#[test]
fn every_cut_drops_the_credential_and_keeps_the_tags_as_stored() {
    let info = list(b"INFO", &[chunk(b"INAM", b"Song\0")]);
    let tag = id3(&[text(b"TIT2", "Song")]);
    let after = [chunk(&CREDENTIAL, &[0xC2; 301]), info, tag];
    let source = wav_with(Sample::I16, 2, 1000, &[fact(1000)], &after);
    let rig = Rig::new(&source);
    for frames in [100..1000, 0..900, 100..900] {
        let (planned, out) = rig.trim(frames.clone());
        let what = format!("{frames:?}");
        let removed = planned
            .plan
            .edits
            .iter()
            .filter(|e| e.op == EditOp::Remove)
            .map(|e| e.key.id.clone())
            .collect::<Vec<_>>();
        assert_eq!(removed, vec![CREDENTIAL.to_vec()], "{what}");
        assert!(find_chunk(&out, &CREDENTIAL).is_none(), "{what}");
        assert_eq!(body_of(&out, b"LIST"), body_of(&source, b"LIST"), "{what}");
        assert_eq!(body_of(&out, b"id3 "), body_of(&source, b"id3 "), "{what}");
        assert_eq!(u32_at(&out, 4) as usize + 8, out.len(), "{what}");
    }
}

// ---- Corpus scenario ----

/// Trims a tenth off the head, off the tail, and off both, through the verifier. A file whose
/// markers fall in a cut skips that cut.
pub(crate) fn trims(ctx: &Ctx) -> Outcome {
    if Format::from_source(ctx.path) != Some(Format::Wav) {
        return Outcome::Skipped("not a wav file".to_string());
    }
    let total = match plan_path(ctx.path, 0..u64::MAX) {
        Ok(planned) => planned.kept.end,
        Err(TrimError::PointInCut(d)) => return Outcome::Skipped(d),
        Err(e) => return Outcome::Failed(format!("does not plan: {e}")),
    };
    let tenth = total / 10;
    let mut skipped = Vec::new();
    for (name, frames) in [
        ("head", tenth..total),
        ("tail", 0..total - tenth),
        ("both", tenth..total - tenth),
    ] {
        let temp = ctx.out_path(&format!("trim-{name}.wav"));
        match trim_verified(ctx.path, frames, &temp) {
            Ok(_) => {}
            Err(e) if e.starts_with("plan: pointInCut") => skipped.push(name),
            Err(e) => return Outcome::Failed(format!("{name}: {e}")),
        }
    }
    match skipped.is_empty() {
        true => Outcome::Passed,
        false => Outcome::Skipped(format!("a marker falls in the {} cut", skipped.join(", "))),
    }
}

#[test]
fn the_trim_scenario_passes_on_a_synthetic_wav() {
    let root = TempDir::new("riff_trim_corpus");
    let out = TempDir::new("riff_trim_corpus_out");
    let path = root.path.join("a.wav");
    fs::write(&path, wav_with(Sample::I16, 2, 1000, &[fact(1000)], &[])).unwrap();
    let golden = crate::file_writes::corpus::golden::Golden::none();
    let walker: &dyn Walk = &Wav;
    let ctx = Ctx {
        path: &path,
        folder: "wav",
        walker: Some(walker),
        refuses: None,
        out: &out.path,
        golden: &golden,
    };
    assert_eq!(trims(&ctx), Outcome::Passed);
    assert!(ctx.out_path("trim-both.wav").exists());
}

// ---- Loudness and timestamps ----

fn bext_v2(time_reference: u64) -> Vec<u8> {
    let mut body = vec![0u8; 602];
    body[..4].copy_from_slice(b"Desc");
    body[TIME_REFERENCE_AT..TIME_REFERENCE_AT + 8].copy_from_slice(&time_reference.to_le_bytes());
    body[BEXT_VERSION_AT] = 2;
    for (i, at) in LOUDNESS.step_by(2).enumerate() {
        body[at..at + 2].copy_from_slice(&(-2300i16 + i as i16).to_le_bytes());
    }
    chunk(b"bext", &body)
}

fn ixml(low: &str, high: &str) -> Vec<u8> {
    chunk(b"iXML", ixml_text(low, high).as_bytes())
}

fn ixml_text(low: &str, high: &str) -> String {
    format!(
        "<?xml version=\"1.0\"?><BWFXML><SPEED><TIMESTAMP_SAMPLE_RATE>8000</TIMESTAMP_SAMPLE_RATE>\
         <TIMESTAMP_SAMPLES_SINCE_MIDNIGHT_HI>{high}</TIMESTAMP_SAMPLES_SINCE_MIDNIGHT_HI>\
         <TIMESTAMP_SAMPLES_SINCE_MIDNIGHT_LO> {low} </TIMESTAMP_SAMPLES_SINCE_MIDNIGHT_LO></SPEED>\
         <BEXT><BWF_TIME_REFERENCE_LOW>{low}</BWF_TIME_REFERENCE_LOW>\
         <BWF_TIME_REFERENCE_HIGH>{high}</BWF_TIME_REFERENCE_HIGH></BEXT>\
         <NOTE>kept</NOTE></BWFXML>"
    )
}

#[test]
fn a_version_2_bext_loses_its_loudness_on_any_cut_and_keeps_every_other_byte() {
    let rig = Rig::new(&wav_with(Sample::I16, 2, 1000, &[bext_v2(7)], &[]));
    let source = body_of(&fs::read(&rig.source).unwrap(), b"bext").to_vec();
    for (frames, moved) in [(100..1000, 107u64), (0..900, 7)] {
        let (planned, out) = rig.trim(frames.clone());
        assert!(planned.loudness_removed, "{frames:?}");
        let bext = body_of(&out, b"bext");
        for (i, (a, b)) in bext.iter().zip(&source).enumerate() {
            let tied =
                LOUDNESS.contains(&i) || (TIME_REFERENCE_AT..TIME_REFERENCE_AT + 8).contains(&i);
            if !tied {
                assert_eq!(a, b, "{frames:?} byte {i}");
            }
        }
        assert!(
            bext[LOUDNESS].chunks(2).all(|f| f == [0xFF, 0x7F]),
            "{frames:?}"
        );
        let at = &bext[TIME_REFERENCE_AT..TIME_REFERENCE_AT + 8];
        assert_eq!(u64::from_le_bytes(at.try_into().unwrap()), moved);
    }
}

#[test]
fn a_version_1_bext_keeps_its_bytes_on_a_tail_cut() {
    let mut v1 = bext(7);
    v1[8 + LOUDNESS.start] = 9;
    let rig = Rig::new(&wav_with(Sample::I16, 2, 1000, &[v1.clone()], &[]));
    let (planned, out) = rig.trim(0..900);
    assert!(!planned.loudness_removed);
    assert_eq!(body_of(&out, b"bext"), &v1[8..]);
}

#[test]
fn a_head_cut_moves_the_ixml_timestamps_and_keeps_the_rest_of_the_text() {
    let rig = Rig::new(&wav_with(
        Sample::I16,
        2,
        1000,
        &[ixml("4294967000", "0")],
        &[],
    ));
    let (_, out) = rig.trim(1000 - 600..1000);
    let want = ixml_text("104", "1");
    assert_eq!(body_of(&out, b"iXML"), want.as_bytes());

    let (_, out) = rig.trim(0..500);
    let source = fs::read(&rig.source).unwrap();
    assert_eq!(body_of(&out, b"iXML"), body_of(&source, b"iXML"));
}

#[test]
fn an_ixml_timestamp_that_cannot_be_read_refuses_a_head_cut_only() {
    let odd_rate = chunk(
        b"iXML",
        b"<TIMESTAMP_SAMPLE_RATE>48000</TIMESTAMP_SAMPLE_RATE>",
    );
    let half = chunk(
        b"iXML",
        b"<BWF_TIME_REFERENCE_LOW>5</BWF_TIME_REFERENCE_LOW>",
    );
    let attrs = chunk(
        b"iXML",
        b"<BWF_TIME_REFERENCE_LOW n=\"1\">5</BWF_TIME_REFERENCE_LOW><BWF_TIME_REFERENCE_HIGH>0</BWF_TIME_REFERENCE_HIGH>",
    );
    for text in [ixml("12a", "0"), ixml("5", ""), odd_rate, half, attrs] {
        let rig = Rig::new(&wav_with(Sample::I16, 2, 1000, &[text], &[]));
        let result = rig.plan(10..1000);
        assert!(matches!(result, Err(TrimError::Layout(_))), "{result:?}");
        assert!(rig.plan(0..900).is_ok());
    }
}
