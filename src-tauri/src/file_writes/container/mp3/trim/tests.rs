use super::super::frames::Frame;
use super::super::lame::crc16_arc;
use super::super::reservoir::{frames_needed, Head};
use super::super::tests::{frame, tag, text};
use super::super::{walk_mp3, Mp3};
use super::*;
use crate::dto::Segment;
use crate::file_writes::container::emit::emit;
use crate::file_writes::corpus::scenarios::{Ctx, Outcome};
use crate::file_writes::corpus::TempDir;
use crate::file_writes::trim_plan;
use crate::file_writes::verify::read_back::{Field, ReadBack};
use crate::file_writes::verify::{verify, Source, Walk};
use crate::scan::{file_stats_checked, read_tags_detailed};
use crate::splice::Format;
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

const NEVER: &dyn Fn() -> bool = &|| false;
const SPF: u64 = 1152;
pub(crate) const FRAMES: usize = 40;
const DELAY: u64 = 576;
const PADDING: u64 = 1000;
/// The decoded samples of a gapless test stream.
const TOTAL: u64 = FRAMES as u64 * SPF - DELAY - PADDING;

// MPEG-1 Layer III mono 44.1 kHz headers at 128, 160, 96 and 32 kbps, and their frame lengths.
const CBR: ([u8; 4], usize) = ([0xFF, 0xFB, 0x90, 0xC0], 417);
const HIGH: ([u8; 4], usize) = ([0xFF, 0xFB, 0xA0, 0xC0], 522);
const LOW: ([u8; 4], usize) = ([0xFF, 0xFB, 0x70, 0xC0], 313);
const TINY: ([u8; 4], usize) = ([0xFF, 0xFB, 0x10, 0xC0], 104);

// ---- Building files ----

// A silent frame whose side information reads `mdb` bytes of main data from the frames before it.
fn audio_frame(kind: ([u8; 4], usize), mdb: u16) -> Vec<u8> {
    let mut out = kind.0.to_vec();
    out.resize(kind.1, 0);
    out[4..6].copy_from_slice(&(mdb << 7).to_be_bytes());
    out
}

pub(crate) fn cbr(n: usize) -> Vec<Vec<u8>> {
    (0..n).map(|_| audio_frame(CBR, 0)).collect()
}

fn vbr(n: usize) -> Vec<Vec<u8>> {
    let kinds = [CBR, HIGH, LOW];
    (0..n).map(|i| audio_frame(kinds[i % 3], 0)).collect()
}

struct InfoSpec {
    magic: &'static [u8; 4],
    encoder: Option<&'static [u8; 9]>,
    replaygain: bool,
}

const LAME: InfoSpec = InfoSpec {
    magic: b"Info",
    encoder: Some(b"LAME3.100"),
    replaygain: false,
};

// An info frame stating `audio`, with every Xing field and, when `spec` names an encoder, a LAME tag
// with the test delay and padding and valid CRCs.
fn info_frame(spec: &InfoSpec, audio: &[Vec<u8>]) -> Vec<u8> {
    let mut out = CBR.0.to_vec();
    out.resize(4 + 17, 0);
    out.extend_from_slice(spec.magic);
    out.extend_from_slice(&0x0Fu32.to_be_bytes());
    out.extend_from_slice(&(audio.len() as u32).to_be_bytes());
    let bytes = CBR.1 + audio.iter().map(Vec::len).sum::<usize>();
    out.extend_from_slice(&(bytes as u32).to_be_bytes());
    out.extend((0..100u32).map(|i| (i * 255 / 100) as u8));
    out.extend_from_slice(&50u32.to_be_bytes());
    if let Some(name) = spec.encoder {
        let q = out.len();
        out.extend_from_slice(name);
        out.extend_from_slice(&[0x24, 0x61]);
        match spec.replaygain {
            true => out.extend_from_slice(&[0, 0x80, 0, 0, 0x2C, 0x41, 0x4C, 0x41]),
            false => out.extend_from_slice(&[0; 8]),
        }
        out.extend_from_slice(&[0, 0]);
        let packed = ((DELAY as u32) << 12) | PADDING as u32;
        out.extend_from_slice(&packed.to_be_bytes()[1..]);
        out.extend_from_slice(&[0, 0, 0, 0]);
        out.extend_from_slice(&(bytes as u32).to_be_bytes());
        out.extend_from_slice(&crc16_arc(&audio.concat()).to_be_bytes());
        let crc = crc16_arc(&out[..q + 34]);
        out.extend_from_slice(&crc.to_be_bytes());
    }
    out.resize(CBR.1, 0);
    out
}

fn chap(at: u32, end: u32) -> Vec<u8> {
    let mut body = b"ch1\x00".to_vec();
    for n in [at, end, u32::MAX, u32::MAX] {
        body.extend_from_slice(&n.to_be_bytes());
    }
    body.extend(text(4, b"TIT2", "Intro"));
    frame(4, b"CHAP", &body)
}

fn txxx(description: &str, value: &str) -> Vec<u8> {
    let body = [&[3u8][..], description.as_bytes(), &[0], value.as_bytes()].concat();
    frame(4, b"TXXX", &body)
}

fn mp3_file(tag_frames: &[Vec<u8>], info: Option<&[u8]>, audio: &[Vec<u8>]) -> Vec<u8> {
    let mut out = tag(4, tag_frames, 256);
    out.extend(info.iter().copied().flatten());
    out.extend(audio.concat());
    out
}

pub(crate) fn lame_file(tag_frames: &[Vec<u8>], audio: &[Vec<u8>]) -> Vec<u8> {
    mp3_file(tag_frames, Some(&info_frame(&LAME, audio)), audio)
}

pub(crate) fn plain_tag() -> Vec<Vec<u8>> {
    vec![text(4, b"TIT2", "Song"), text(4, b"TLEN", "1045")]
}

// ---- Running a trim ----

fn paced<T>(work: impl FnOnce(&mut Pace) -> T) -> T {
    let flag = AtomicBool::new(false);
    let mut pace = Pace::new(&flag, NEVER);
    work(&mut pace)
}

fn plan_path(path: &Path, samples: Range<u64>) -> Result<TrimMp3, TrimError> {
    let mut file = File::open(path)?;
    paced(|pace| plan_trim(&mut file, samples, pace))
}

/// Plans keeping `samples` of the MP3 at `source`, writes the temp at `temp` and runs the whole
/// verifier, the gapless decode included, with the duration and, when removed, the ReplayGain read
/// back as the trim leaves them.
pub(crate) fn trim_verified(
    source: &Path,
    samples: Range<u64>,
    temp: &Path,
) -> Result<TrimMp3, String> {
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
    intended.duration_secs = planned.duration_secs;
    let mut named = vec![Field::Duration];
    if planned.preview.loudness_removed {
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
        &Mp3,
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
        let dir = TempDir::new("mp3_trim");
        let source = dir.path.join("song.mp3");
        fs::write(&source, bytes).unwrap();
        Rig { dir, source }
    }

    fn plan(&self, samples: Range<u64>) -> Result<TrimMp3, TrimError> {
        plan_path(&self.source, samples)
    }

    fn trim(&self, samples: Range<u64>) -> (TrimMp3, Vec<u8>) {
        let temp = self.dir.path.join("temp.mp3");
        let planned = trim_verified(&self.source, samples, &temp).unwrap();
        (planned, fs::read(&temp).unwrap())
    }
}

fn walk_bytes(bytes: &[u8]) -> Mp3File {
    let mut cursor = std::io::Cursor::new(bytes);
    paced(|pace| walk_mp3(&mut cursor, bytes.len() as u64, pace)).unwrap()
}

// The info frame of `bytes`, with its fields.
fn info_of(bytes: &[u8]) -> (Vec<u8>, Fields) {
    let mp3 = walk_bytes(bytes);
    let info = mp3.info.unwrap();
    let start = info.unit.range.start;
    let frame = bytes[start as usize..info.unit.range.end as usize].to_vec();
    let fields = Fields::read(
        &frame,
        (info.tag_at - start) as usize,
        info.encoder_at.map(|at| (at - start) as usize),
    )
    .unwrap();
    (frame, fields)
}

fn layout_detail(result: Result<TrimMp3, TrimError>) -> String {
    match result {
        Err(TrimError::Layout(d)) => d,
        other => panic!("expected a layout refusal, got {other:?}"),
    }
}

// ---- Gapless cuts ----

#[test]
fn a_gapless_cbr_cut_keeps_the_exact_samples_and_moves_the_delay_and_padding() {
    let audio = cbr(FRAMES);
    let rig = Rig::new(&lame_file(&plain_tag(), &audio));
    let (planned, bytes) = rig.trim(5000..40000);
    assert_eq!(planned.preview.kept, 5000..40000);
    assert_eq!(
        planned.plan.expect,
        Expect::Trim {
            samples: 35000,
            md5: None
        }
    );
    // The first kept sample sits in frame 5; frame 4 decodes before it, and needs no reservoir.
    let (frame, fields) = info_of(&bytes);
    assert_eq!(fields.gapless(&frame), Some((968, 896)));
    assert_eq!(fields.frame_count(&frame), Some(32));
    assert!(fields.tag_crc_holds(&frame));
    let kept = audio[4..36].concat();
    assert_eq!(fields.byte_count(&frame), Some((CBR.1 + kept.len()) as u32));
    let mp3 = walk_bytes(&bytes);
    assert_eq!(&bytes[mp3.audio.start as usize..], &kept[..]);
    let q = fields.lame.unwrap();
    assert_eq!(&frame[q + 32..q + 34], &crc16_arc(&kept).to_be_bytes());
}

#[test]
fn a_gapless_vbr_cut_decodes_to_the_asked_samples() {
    let audio = vbr(FRAMES);
    let spec = InfoSpec {
        magic: b"Xing",
        ..LAME
    };
    let bytes = mp3_file(&plain_tag(), Some(&info_frame(&spec, &audio)), &audio);
    let rig = Rig::new(&bytes);
    for samples in [3000..TOTAL, 0..20000, 12345..23456] {
        let (planned, _) = rig.trim(samples.clone());
        assert_eq!(planned.preview.kept, samples);
    }
}

#[test]
fn a_tail_cut_keeps_the_head_frames_and_delay() {
    let audio = cbr(FRAMES);
    let rig = Rig::new(&lame_file(&plain_tag(), &audio));
    let (_, bytes) = rig.trim(0..20000);
    let (frame, fields) = info_of(&bytes);
    assert_eq!(fields.gapless(&frame).map(|g| g.0), Some(DELAY));
    let mp3 = walk_bytes(&bytes);
    assert_eq!(
        &bytes[mp3.audio.start as usize..mp3.audio.start as usize + CBR.1],
        &audio[0][..]
    );
}

#[test]
fn tlen_reads_the_kept_length() {
    let rig = Rig::new(&lame_file(&plain_tag(), &cbr(FRAMES)));
    let (_, bytes) = rig.trim(4410..26460);
    let tag = walk_bytes(&bytes).tag.unwrap();
    let tlen = tag.frames.iter().find(|f| &f.id() == b"TLEN").unwrap();
    let range = tlen.unit.range.clone();
    assert_eq!(
        &bytes[range.start as usize + 10..range.end as usize],
        b"\x00500"
    );
}

// ---- The bit reservoir and the delay cap ----

fn table_of(main_data_begins: &[u16], main_len: u32) -> Vec<Frame> {
    main_data_begins
        .iter()
        .enumerate()
        .map(|(i, &mdb)| Frame {
            at: i as u64 * 100,
            len: 100,
            main_data_begin: mdb,
            main_len,
        })
        .collect()
}

#[test]
fn the_reservoir_reaches_back_as_many_frames_as_main_data_begin_needs() {
    let frames = table_of(&[0, 0, 0, 300, 0, 0], 200);
    assert_eq!(frames_needed(&frames, 3), 2);
    assert_eq!(frames_needed(&frames, 2), 0);
    assert_eq!(frames_needed(&table_of(&[0, 500], 200), 1), 1);
}

#[test]
fn the_head_keeps_the_frame_before_the_cut_and_its_reservoir() {
    let frames = table_of(&[0, 0, 0, 0, 300, 0, 0, 0], 200);
    // Sample 3000 decodes at 4105, in frame 3; frame 3 is preceded by frame 2, which needs none.
    assert_eq!(
        head(&frames, 3000, 576, SPF),
        Ok(Head {
            first: 2,
            delay: 1272
        })
    );
    // A cut whose first sample decodes in frame 5 keeps frame 4 and the two frames its 300 bytes
    // of main data reach into.
    let at = 5 * SPF - 576 - 529;
    assert_eq!(head(&frames, at, 576, SPF).map(|h| h.first), Ok(2));
}

#[test]
fn a_cut_needing_a_delay_over_4095_is_refused() {
    let mut audio: Vec<Vec<u8>> = (0..FRAMES).map(|_| audio_frame(TINY, 0)).collect();
    audio[20] = audio_frame(TINY, 511);
    let info = info_frame(&LAME, &audio);
    let rig = Rig::new(&mp3_file(&plain_tag(), Some(&info), &audio));
    let at = 21 * SPF - DELAY - 529;
    let detail = layout_detail(rig.plan(at..at + 4000));
    assert!(detail.contains("encoder delay"), "{detail}");
}

// ---- Frames tied to positions ----

#[test]
fn a_chapter_after_the_head_cut_moves_back_with_it() {
    let rig = Rig::new(&lame_file(
        &[text(4, b"TIT2", "Song"), chap(500, 900)],
        &cbr(FRAMES),
    ));
    let (planned, bytes) = rig.trim(4410..TOTAL);
    assert_eq!(planned.preview.markers, 1);
    let mp3 = walk_bytes(&bytes);
    let chap = mp3.tag.unwrap().frames[1].unit.range.clone();
    let body = &bytes[chap.start as usize + 10..chap.end as usize];
    assert_eq!(&body[4..8], &400u32.to_be_bytes());
    assert_eq!(&body[8..12], &800u32.to_be_bytes());
}

#[test]
fn synced_lyrics_and_timing_events_move_back_with_the_head_cut() {
    let mut sylt = vec![1u8];
    sylt.extend_from_slice(b"eng");
    sylt.extend_from_slice(&[2, 1]);
    sylt.extend_from_slice(&[0xFF, 0xFE, 0, 0]);
    for (line, at) in [("a", 150u32), ("b", 600)] {
        sylt.extend_from_slice(&[0xFF, 0xFE, line.as_bytes()[0], 0, 0, 0]);
        sylt.extend_from_slice(&at.to_be_bytes());
    }
    let mut etco = vec![2u8];
    for at in [120u32, 700] {
        etco.push(3);
        etco.extend_from_slice(&at.to_be_bytes());
    }
    let rig = Rig::new(&lame_file(
        &[frame(4, b"SYLT", &sylt), frame(4, b"ETCO", &etco)],
        &cbr(FRAMES),
    ));
    let (planned, bytes) = rig.trim(4410..TOTAL);
    assert_eq!(planned.preview.markers, 2);
    let tag = walk_bytes(&bytes).tag.unwrap();
    let body = |i: usize| {
        let range = tag.frames[i].unit.range.clone();
        bytes[range.start as usize + 10..range.end as usize].to_vec()
    };
    let lyrics = body(0);
    assert_eq!(&lyrics[16..20], &50u32.to_be_bytes());
    assert_eq!(&lyrics[26..30], &500u32.to_be_bytes());
    let events = body(1);
    assert_eq!(&events[2..6], &20u32.to_be_bytes());
    assert_eq!(&events[7..11], &600u32.to_be_bytes());
}

#[test]
fn a_chapter_wholly_inside_the_cut_refuses_the_trim() {
    let rig = Rig::new(&lame_file(&[chap(20, 80), chap(80, 900)], &cbr(FRAMES)));
    match rig.plan(4410..TOTAL) {
        Err(TrimError::PointInCut(d)) => assert_eq!(d, "a chapter at 20 ms"),
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_chapter_the_cut_falls_in_is_shortened_to_the_kept_part() {
    let rig = Rig::new(&lame_file(
        &[chap(0, 150), chap(150, 1_000_000)],
        &cbr(FRAMES),
    ));
    let (_, bytes) = rig.trim(4410..TOTAL - 4410);
    let tag = walk_bytes(&bytes).tag.unwrap();
    let times = |i: usize| {
        let range = tag.frames[i].unit.range.clone();
        let body = &bytes[range.start as usize + 10..range.end as usize];
        (be(&body[4..8]), be(&body[8..12]))
    };
    // The head cut is 100 ms: the first chapter keeps its last 50 ms, the second ends with the audio.
    assert_eq!(times(0), (0, 50));
    let (start, end) = times(1);
    assert_eq!(start, 50);
    assert!(end < 1_000_000 && end > start, "{end}");
}

fn be(bytes: &[u8]) -> u32 {
    u32::from_be_bytes(bytes.try_into().unwrap())
}

#[test]
fn an_mllt_frame_refuses_the_trim() {
    let rig = Rig::new(&lame_file(&[frame(4, b"MLLT", &[0; 12])], &cbr(FRAMES)));
    assert_eq!(layout_detail(rig.plan(4410..TOTAL)), "MLLT frame");
}

#[test]
fn replaygain_frames_and_lame_values_are_removed() {
    let audio = cbr(FRAMES);
    let spec = InfoSpec {
        replaygain: true,
        ..LAME
    };
    let tags = [
        text(4, b"TIT2", "Song"),
        txxx("REPLAYGAIN_TRACK_GAIN", "-6.00 dB"),
        txxx("MOOD", "calm"),
    ];
    let rig = Rig::new(&mp3_file(&tags, Some(&info_frame(&spec, &audio)), &audio));
    let (planned, bytes) = rig.trim(4410..TOTAL);
    assert!(planned.preview.loudness_removed);
    let (frame, fields) = info_of(&bytes);
    assert!(!fields.has_replaygain(&frame));
    assert!(fields.tag_crc_holds(&frame));
    let txxx: Vec<_> = walk_bytes(&bytes)
        .tag
        .unwrap()
        .frames
        .iter()
        .filter(|f| &f.id() == b"TXXX")
        .map(|f| f.unit.range.clone())
        .collect();
    assert_eq!(txxx.len(), 1);
    assert!(bytes[txxx[0].start as usize..txxx[0].end as usize]
        .windows(4)
        .any(|w| w == b"MOOD"));
}

// ---- Streams a decoder does not cut gaplessly ----

#[test]
fn a_stream_without_an_info_frame_is_cut_on_frame_boundaries() {
    let rig = Rig::new(&mp3_file(&plain_tag(), None, &cbr(FRAMES)));
    let (planned, _) = rig.trim(1000..20000);
    assert_eq!(planned.preview.kept, SPF..17 * SPF);
}

#[test]
fn an_info_frame_without_a_lame_tag_is_cut_on_frame_boundaries() {
    let audio = cbr(FRAMES);
    let spec = InfoSpec {
        encoder: None,
        ..LAME
    };
    let rig = Rig::new(&mp3_file(
        &plain_tag(),
        Some(&info_frame(&spec, &audio)),
        &audio,
    ));
    let (planned, bytes) = rig.trim(2000..30000);
    assert_eq!(planned.preview.kept, 2 * SPF..26 * SPF);
    let (frame, fields) = info_of(&bytes);
    assert_eq!(fields.frame_count(&frame), Some(24));
}

#[test]
fn a_lame_tag_with_a_broken_crc_is_cut_on_frame_boundaries() {
    let audio = cbr(FRAMES);
    let mut info = info_frame(&LAME, &audio);
    info[141 + 35] ^= 0xFF;
    let rig = Rig::new(&mp3_file(&plain_tag(), Some(&info), &audio));
    let (planned, _) = rig.trim(2000..30000);
    assert_eq!(planned.preview.kept, 2 * SPF..26 * SPF);
}

#[test]
fn another_encoder_name_is_not_gapless() {
    let audio = cbr(FRAMES);
    let spec = InfoSpec {
        encoder: Some(b"GOGO1.0.0"),
        ..LAME
    };
    let rig = Rig::new(&mp3_file(
        &plain_tag(),
        Some(&info_frame(&spec, &audio)),
        &audio,
    ));
    let planned = rig.plan(2000..30000).unwrap();
    assert_eq!(planned.preview.kept, 2 * SPF..26 * SPF);
}

#[test]
fn a_vbri_header_refuses_the_trim() {
    let mut vbri = CBR.0.to_vec();
    vbri.resize(36, 0);
    vbri.extend_from_slice(b"VBRI\x00\x01");
    vbri.resize(CBR.1, 0);
    let rig = Rig::new(&mp3_file(&plain_tag(), Some(&vbri), &cbr(FRAMES)));
    assert_eq!(layout_detail(rig.plan(0..10000)), "a VBRI header");
}

#[test]
fn bytes_after_the_last_frame_are_kept_after_the_cut() {
    let audio = cbr(FRAMES);
    let mut bytes = lame_file(&plain_tag(), &audio);
    bytes.extend_from_slice(b"LYRICSBEGINsome words000021LYRICS200");
    let rig = Rig::new(&bytes);
    let (_, out) = rig.trim(0..20000);
    assert!(out.ends_with(b"LYRICS200"));
}

#[test]
fn the_trim_plan_reports_a_snapped_cut_and_a_moved_chapter() {
    let rig = Rig::new(&mp3_file(
        &[text(4, b"TIT2", "Song"), chap(500, 900)],
        None,
        &cbr(FRAMES),
    ));
    let segment = Segment {
        start_frame: 4000,
        end_frame: 44000,
        title: None,
        artist: None,
        track_no: None,
    };
    let plan = trim_plan::plan_trim(&rig.source, &segment).unwrap();
    assert!(plan.snapped);
    assert_eq!(plan.start_frame, 3 * SPF);
    assert_eq!(plan.moved.map(|m| m.n), Some(1));
}

// ---- Corpus scenario ----

/// Head, tail and both cuts of a tenth each, through the verifier with its gapless decode; the
/// outputs are kept for a player to open.
pub(crate) fn trims(ctx: &Ctx) -> Outcome {
    if Format::from_source(ctx.path) != Some(Format::Mp3) {
        return Outcome::Skipped("not an mp3 file".to_string());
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
        let temp = ctx.out_path(&format!("trim-{name}.mp3"));
        match trim_verified(ctx.path, samples, &temp) {
            Ok(_) => {}
            Err(e) if e.starts_with("plan: pointInCut") => skipped.push(name),
            Err(e) => return Outcome::Failed(format!("{name}: {e}")),
        }
    }
    match skipped.is_empty() {
        true => Outcome::Passed,
        false => Outcome::Skipped(format!(
            "a chapter or timed point falls in the {} cut",
            skipped.join(", ")
        )),
    }
}

#[test]
fn the_trim_scenario_passes_on_synthetic_mp3s() {
    let root = TempDir::new("mp3_trim_corpus");
    let out = TempDir::new("mp3_trim_corpus_out");
    let golden = crate::file_writes::corpus::golden::Golden::none();
    let walker: &dyn Walk = &Mp3;
    for (name, bytes) in [
        ("lame.mp3", lame_file(&plain_tag(), &vbr(FRAMES))),
        ("plain.mp3", mp3_file(&plain_tag(), None, &cbr(FRAMES))),
    ] {
        let path = root.path.join(name);
        fs::write(&path, bytes).unwrap();
        let ctx = Ctx {
            path: &path,
            folder: "mp3",
            walker: Some(walker),
            refuses: None,
            out: &out.path,
            golden: &golden,
        };
        assert_eq!(trims(&ctx), Outcome::Passed, "{name}");
    }
}

// ---- Fuzz ----

#[test]
fn the_planner_refuses_or_plans_every_mutated_file_without_a_panic() {
    use crate::file_writes::fuzz::{mutate, Rng, MUTATIONS, SEED};
    let source = lame_file(
        &[
            text(4, b"TIT2", "Song"),
            chap(500, 900),
            txxx("REPLAYGAIN_TRACK_GAIN", "1"),
        ],
        &vbr(FRAMES),
    );
    let mut rng = Rng::new(SEED);
    for _ in 0..MUTATIONS {
        let bytes = mutate(&source, &mut rng);
        let mut cursor = std::io::Cursor::new(&bytes);
        let _ = paced(|pace| plan_trim(&mut cursor, 4410..TOTAL, pace));
    }
}
