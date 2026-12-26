use super::fields::{genre_names, renumber};
use super::*;
use crate::audio::stream::test_containers::{atom, m4a, M4a};
use crate::audio::stream::test_media::{flac_bytes, mp3_silence, wav_bytes};
use crate::db::stamp_diff::{differ_count, stamp_target, stamp_targets, StampTarget};
use crate::db::{
    create_album, get_or_create_genre, get_or_create_root, open_in_memory, set_track_edit,
    set_track_genres, upsert_track, SINGLE_KIND,
};
use crate::dto::StampScope;
use crate::file_writes::container::id3v2::rebuild::FrameEdit;
use crate::file_writes::container::id3v2::synchsafe;
use crate::file_writes::container::mp3::id3v1::V1Field;
use crate::file_writes::container::mp4::ilst::ItemEdit;
use crate::file_writes::container::riff::info::InfoEdit;
use crate::file_writes::container::vorbis::CommentEdit;
use rusqlite::{params, Connection};
use std::io::Cursor;
use std::sync::atomic::AtomicBool;

const NEVER: &dyn Fn() -> bool = &|| false;

fn diff(bytes: Vec<u8>, format: Format, values: &StampValues) -> Result<FileDiff, FileSkip> {
    let flag = AtomicBool::new(false);
    let mut pace = Pace::new(&flag, NEVER);
    diff_reader(&mut Cursor::new(bytes), format, values, &mut pace)
}

fn strings(values: &[&str]) -> Vec<String> {
    values.iter().map(|v| v.to_string()).collect()
}

fn fields(diff: &FileDiff) -> Vec<StampField> {
    diff.changes.iter().map(|c| c.field).collect()
}

// ---- Building files ----

fn frame(major: u8, id: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let size = match major {
        3 => (body.len() as u32).to_be_bytes(),
        _ => synchsafe(body.len() as u64).unwrap(),
    };
    [&id[..], &size, &[0, 0], body].concat()
}

// A Latin-1 text frame; several values are split by nulls.
pub(crate) fn text(major: u8, id: &[u8; 4], values: &[&str]) -> Vec<u8> {
    frame(
        major,
        id,
        &[&[0u8][..], values.join("\0").as_bytes()].concat(),
    )
}

fn txxx(major: u8, description: &str, value: &str) -> Vec<u8> {
    frame(
        major,
        b"TXXX",
        format!("\0{description}\0{value}").as_bytes(),
    )
}

pub(crate) fn id3(major: u8, frames: &[Vec<u8>]) -> Vec<u8> {
    let inner = frames.concat();
    let padding = 64;
    let mut out = vec![b'I', b'D', b'3', major, 0, 0];
    out.extend_from_slice(&synchsafe((inner.len() + padding) as u64).unwrap());
    out.extend_from_slice(&inner);
    out.resize(out.len() + padding, 0);
    out
}

pub(crate) fn mp3(major: u8, frames: &[Vec<u8>]) -> Vec<u8> {
    [id3(major, frames), mp3_silence(20)].concat()
}

fn v1(title: &str, track: u8, genre: u8) -> Vec<u8> {
    let mut out = vec![0u8; 128];
    out[..3].copy_from_slice(b"TAG");
    out[3..3 + title.len()].copy_from_slice(title.as_bytes());
    out[93..97].copy_from_slice(b"2001");
    out[126] = track;
    out[127] = genre;
    out
}

fn ape() -> Vec<u8> {
    let mut item = 4u32.to_le_bytes().to_vec();
    item.extend_from_slice(&0u32.to_le_bytes());
    item.extend_from_slice(b"Title\x00Apes");
    let size = (item.len() + 32) as u32;
    let edge = |flags: u32| {
        let mut out = b"APETAGEX".to_vec();
        for n in [2000, size, 1, flags] {
            out.extend_from_slice(&n.to_le_bytes());
        }
        out.extend_from_slice(&[0; 8]);
        out
    };
    [edge(0xA000_0000), item, edge(0x8000_0000)].concat()
}

// A FLAC file with a comment block of `entries` ("KEY=value") after STREAMINFO.
pub(crate) fn flac(entries: &[&str]) -> Vec<u8> {
    let bytes = flac_bytes(4, 4096);
    let mut body = 6u32.to_le_bytes().to_vec();
    body.extend_from_slice(b"vendor");
    body.extend_from_slice(&(entries.len() as u32).to_le_bytes());
    for entry in entries {
        body.extend_from_slice(&(entry.len() as u32).to_le_bytes());
        body.extend_from_slice(entry.as_bytes());
    }
    let streaminfo_end = 4 + 4 + 34;
    let mut out = bytes[..streaminfo_end].to_vec();
    let last = out[4] & 0x80;
    out[4] &= 0x7F;
    out.push(last | 4);
    out.extend_from_slice(&(body.len() as u32).to_be_bytes()[1..]);
    out.extend(body);
    out.extend_from_slice(&bytes[streaminfo_end..]);
    out
}

// A WAV file with `chunks` appended after its data, the RIFF size fixed.
pub(crate) fn wav(chunks: &[Vec<u8>]) -> Vec<u8> {
    let mut out = wav_bytes(8000, 1, 64);
    for chunk in chunks {
        out.extend_from_slice(chunk);
    }
    let size = (out.len() - 8) as u32;
    out[4..8].copy_from_slice(&size.to_le_bytes());
    out
}

pub(crate) fn chunk(id: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let mut out = id.to_vec();
    out.extend_from_slice(&(body.len() as u32).to_le_bytes());
    out.extend_from_slice(body);
    if body.len() % 2 == 1 {
        out.push(0);
    }
    out
}

pub(crate) fn info(subs: &[(&[u8; 4], &str)]) -> Vec<u8> {
    let mut body = b"INFO".to_vec();
    for (id, value) in subs {
        body.extend(chunk(id, format!("{value}\0").as_bytes()));
    }
    chunk(b"LIST", &body)
}

fn data(kind: u32, value: &[u8]) -> Vec<u8> {
    let mut body = kind.to_be_bytes().to_vec();
    body.extend_from_slice(&[0; 4]);
    body.extend_from_slice(value);
    atom(b"data", &body)
}

pub(crate) fn item(fourcc: &[u8; 4], values: &[&str]) -> Vec<u8> {
    let datas: Vec<u8> = values.iter().flat_map(|v| data(1, v.as_bytes())).collect();
    atom(fourcc, &datas)
}

// An M4A file with its moov last and an iTunes tag of `items` in it.
pub(crate) fn m4a_tagged(items: &[Vec<u8>]) -> Vec<u8> {
    let spec = M4a {
        moov_last: true,
        ..M4a::default()
    };
    let bytes = m4a(&spec, &|_, payload| payload);
    let mut at = 0;
    let moov_at = loop {
        let size = u32::from_be_bytes(bytes[at..at + 4].try_into().unwrap()) as usize;
        if &bytes[at + 4..at + 8] == b"moov" {
            break at;
        }
        at += size;
    };
    let hdlr = atom(
        b"hdlr",
        b"\x00\x00\x00\x00\x00\x00\x00\x00mdirappl\x00\x00\x00\x00\x00\x00\x00\x00\x00",
    );
    let meta = [vec![0u8; 4], hdlr, atom(b"ilst", &items.concat())].concat();
    let moov = [
        bytes[moov_at + 8..].to_vec(),
        atom(b"udta", &atom(b"meta", &meta)),
    ]
    .concat();
    [bytes[..moov_at].to_vec(), atom(b"moov", &moov)].concat()
}

// ---- Normalized compare ----

#[test]
fn padded_numbers_full_dates_and_trailing_spaces_read_equal() {
    let file = mp3(
        4,
        &[
            text(4, b"TIT2", &["Song  "]),
            text(4, b"TRCK", &["03"]),
            text(4, b"TPOS", &["1/2"]),
            text(4, b"TDRC", &["2001-05-12"]),
            text(4, b"TCON", &["Pop", "Rock"]),
        ],
    );
    let values = StampValues {
        title: Some("Song".to_string()),
        track: Some(3),
        disc: Some(1),
        year: Some(2001),
        genres: strings(&["Rock", "Pop", "Rock"]),
        ..StampValues::default()
    };
    assert_eq!(diff(file, Format::Mp3, &values), Err(FileSkip::Unchanged));
}

#[test]
fn differing_compares_the_normalized_index_values() {
    let file = FileValues {
        title: Some("Song".to_string()),
        year: Some(2001),
        track: Some(3),
        genres: strings(&["Pop", "Rock"]),
        ..FileValues::default()
    };
    let same = StampValues {
        title: Some(" Song ".to_string()),
        year: Some(2001),
        track: Some(3),
        genres: strings(&["Rock", "Pop"]),
        ..StampValues::default()
    };
    assert!(differing(&same, &file).is_empty());
    let other = StampValues {
        album: Some("New".to_string()),
        track: Some(4),
        ..same
    };
    assert_eq!(
        differing(&other, &file),
        vec![StampField::Album, StampField::Track]
    );
}

#[test]
fn renumbering_keeps_the_total_and_the_padding() {
    let s = |v: &str| Some(v.to_string());
    assert_eq!(renumber(s("3/12").as_ref(), 4), "4/12");
    assert_eq!(renumber(s("03").as_ref(), 4), "04");
    assert_eq!(renumber(s("03/12").as_ref(), 11), "11/12");
    assert_eq!(renumber(s("7").as_ref(), 12), "12");
    assert_eq!(renumber(None, 5), "5");
}

// ---- ID3v2 ----

#[test]
fn a_track_of_three_of_twelve_becomes_four_of_twelve() {
    let file = mp3(4, &[text(4, b"TRCK", &["3/12"]), text(4, b"TPOS", &["01"])]);
    let values = StampValues {
        track: Some(4),
        disc: Some(2),
        ..StampValues::default()
    };
    let d = diff(file, Format::Mp3, &values).unwrap();
    let StampEdits::Mp3(changes) = &d.edits else {
        panic!("an mp3 edit");
    };
    let edits: Vec<(&[u8; 4], &FrameEdit)> = changes.id3.iter().map(|c| (&c.id, &c.edit)).collect();
    assert!(edits.contains(&(b"TRCK", &FrameEdit::Text(strings(&["4/12"])))));
    assert!(edits.contains(&(b"TPOS", &FrameEdit::Text(strings(&["02"])))));
    assert_eq!(d.changes[0].from.as_deref(), Some("3/12"));
    assert_eq!(d.changes[0].to, "4");
}

#[test]
fn only_the_first_of_several_artists_is_replaced() {
    let file = mp3(4, &[text(4, b"TPE1", &["Old", "Guest"])]);
    let values = StampValues {
        artist: Some("New".to_string()),
        ..StampValues::default()
    };
    let d = diff(file, Format::Mp3, &values).unwrap();
    let StampEdits::Mp3(changes) = &d.edits else {
        panic!("an mp3 edit");
    };
    assert_eq!(changes.id3.len(), 1);
    assert_eq!(
        changes.id3[0].edit,
        FrameEdit::Text(strings(&["New", "Guest"]))
    );

    let guest_first = mp3(4, &[text(4, b"TPE1", &["New", "Guest"])]);
    assert_eq!(
        diff(guest_first, Format::Mp3, &values),
        Err(FileSkip::Unchanged)
    );
}

#[test]
fn every_album_artist_key_the_tag_holds_is_set_and_txxx_keeps_its_description() {
    let file = mp3(
        4,
        &[
            text(4, b"TPE2", &["Old"]),
            txxx(4, "albumartist", "Old"),
            txxx(4, "MusicBrainz Album Id", "abc"),
        ],
    );
    let values = StampValues {
        album_artist: Some("New".to_string()),
        ..StampValues::default()
    };
    let d = diff(file, Format::Mp3, &values).unwrap();
    let StampEdits::Mp3(changes) = &d.edits else {
        panic!("an mp3 edit");
    };
    assert_eq!(changes.id3.len(), 2);
    assert_eq!(changes.id3[0].edit, FrameEdit::Text(strings(&["New"])));
    let raw = match &changes.id3[1].edit {
        FrameEdit::Raw(raw) => raw.clone(),
        other => panic!("a whole TXXX frame, got {other:?}"),
    };
    assert_eq!(
        (&changes.id3[1].id, changes.id3[1].occurrence),
        (b"TXXX", 0)
    );
    assert_eq!(&raw[10..], b"\x00albumartist\x00New");
}

#[test]
fn a_missing_field_gets_its_default_frame_by_tag_version() {
    let values = StampValues {
        year: Some(1999),
        ..StampValues::default()
    };
    for (major, id) in [(3, b"TYER"), (4, b"TDRC")] {
        let file = mp3(major, &[text(major, b"TIT2", &["Song"])]);
        let d = diff(file, Format::Mp3, &values).unwrap();
        let StampEdits::Mp3(changes) = &d.edits else {
            panic!("an mp3 edit");
        };
        assert_eq!(changes.id3[0].id, *id, "v2.{major}");
        assert_eq!(changes.id3[0].edit, FrameEdit::Text(strings(&["1999"])));
        assert_eq!(d.changes[0].from, None);
    }
}

#[test]
fn id3_genre_codes_read_as_their_names() {
    let names = |v: &str| genre_names(v);
    assert_eq!(names("(17)"), strings(&["Rock"]));
    assert_eq!(names("17"), strings(&["Rock"]));
    assert_eq!(names("(17)Rock"), strings(&["Rock"]));
    assert_eq!(names("(17)Hard Rock"), strings(&["Hard Rock"]));
    assert_eq!(names("(17)(18)"), strings(&["Rock", "Techno"]));
    assert_eq!(names("(RX)"), strings(&["Remix"]));
    assert_eq!(names("(CR)"), strings(&["Cover"]));
    assert_eq!(names("((Live)"), strings(&["(Live)"]));
    assert_eq!(names("Synthwave"), strings(&["Synthwave"]));
    assert_eq!(names("(999)"), strings(&["(999)"]));
}

#[test]
fn a_genre_stored_as_a_code_is_not_rewritten() {
    let values = StampValues {
        genres: strings(&["Rock"]),
        ..StampValues::default()
    };
    for code in ["(17)", "17", "(17)Rock"] {
        let file = mp3(3, &[text(3, b"TCON", &[code])]);
        assert_eq!(
            diff(file, Format::Mp3, &values),
            Err(FileSkip::Unchanged),
            "{code}"
        );
    }
    let cover = StampValues {
        genres: strings(&["Cover"]),
        ..StampValues::default()
    };
    let file = mp3(4, &[text(4, b"TCON", &["(CR)"])]);
    assert_eq!(diff(file, Format::Mp3, &cover), Err(FileSkip::Unchanged));
    let file = mp3(4, &[text(4, b"TCON", &["(18)"])]);
    let d = diff(file, Format::Mp3, &values).unwrap();
    assert_eq!(d.changes[0].from.as_deref(), Some("Techno"));
}

#[test]
fn a_v23_tag_keeps_its_genre_when_the_library_has_several() {
    let values = StampValues {
        title: Some("New".to_string()),
        genres: strings(&["Rock", "Pop"]),
        ..StampValues::default()
    };
    let file = mp3(
        3,
        &[text(3, b"TIT2", &["Old"]), text(3, b"TCON", &["Rock"])],
    );
    let d = diff(file, Format::Mp3, &values).unwrap();
    assert!(d.genres_kept);
    assert_eq!(fields(&d), vec![StampField::Title]);
    let StampEdits::Mp3(changes) = &d.edits else {
        panic!("an mp3 edit");
    };
    assert!(changes.id3.iter().all(|c| &c.id != b"TCON"));

    let genres_only = mp3(
        3,
        &[text(3, b"TIT2", &["New"]), text(3, b"TCON", &["Rock"])],
    );
    assert_eq!(
        diff(genres_only, Format::Mp3, &values),
        Err(FileSkip::V23Genres)
    );

    let v24 = mp3(
        4,
        &[text(4, b"TIT2", &["New"]), text(4, b"TCON", &["Rock"])],
    );
    let d = diff(v24, Format::Mp3, &values).unwrap();
    assert!(!d.genres_kept);
    assert_eq!(fields(&d), vec![StampField::Genres]);
}

#[test]
fn the_id3v1_mirror_follows_the_changed_fields() {
    let file = [
        id3(
            3,
            &[text(3, b"TIT2", &["Old"]), text(3, b"TALB", &["Same"])],
        ),
        mp3_silence(20),
        v1("Old", 3, 17),
    ]
    .concat();
    let values = StampValues {
        title: Some("New".to_string()),
        album: Some("Same".to_string()),
        ..StampValues::default()
    };
    let d = diff(file, Format::Mp3, &values).unwrap();
    let StampEdits::Mp3(changes) = &d.edits else {
        panic!("an mp3 edit");
    };
    assert_eq!(changes.v1.len(), 1);
    assert_eq!(changes.v1[0].field, V1Field::Title);
    assert_eq!(changes.v1[0].value, "New");
}

#[test]
fn an_id3v1_only_file_gets_a_v23_tag_seeded_from_it() {
    let file = [mp3_silence(20), v1("Song", 3, 17)].concat();
    let values = StampValues {
        album: Some("Album".to_string()),
        ..StampValues::default()
    };
    let d = diff(file, Format::Mp3, &values).unwrap();
    let StampEdits::Mp3(changes) = &d.edits else {
        panic!("an mp3 edit");
    };
    let frames: Vec<(&[u8; 4], &FrameEdit)> =
        changes.id3.iter().map(|c| (&c.id, &c.edit)).collect();
    for (id, value) in [
        (b"TIT2", "Song"),
        (b"TYER", "2001"),
        (b"TRCK", "3"),
        (b"TCON", "Rock"),
        (b"TALB", "Album"),
    ] {
        assert!(
            frames.contains(&(id, &FrameEdit::Text(strings(&[value])))),
            "{}",
            String::from_utf8_lossy(id)
        );
    }
    assert_eq!(fields(&d), vec![StampField::Album]);
}

#[test]
fn an_ape_only_mp3_and_an_unreadable_file_are_layout() {
    let values = StampValues {
        title: Some("New".to_string()),
        ..StampValues::default()
    };
    let apes = [mp3_silence(20), ape()].concat();
    assert!(matches!(
        diff(apes, Format::Mp3, &values),
        Err(FileSkip::Layout(_))
    ));
    assert!(matches!(
        diff(b"RIFF\x04\x00\x00\x00WAVE".to_vec(), Format::Wav, &values),
        Err(FileSkip::Layout(_))
    ));
    assert_eq!(FileSkip::Layout(String::new()).reason(), SkipReason::Layout);
}

// ---- Vorbis comments ----

#[test]
fn flac_genres_compare_as_a_set_and_grow_or_shrink_at_the_end() {
    let values = |genres: &[&str]| StampValues {
        genres: strings(genres),
        ..StampValues::default()
    };
    let file = flac(&["TITLE=Song", "GENRE=Pop", "GENRE=Rock"]);
    assert_eq!(
        diff(file.clone(), Format::Flac, &values(&["Rock", "Pop"])),
        Err(FileSkip::Unchanged)
    );

    let d = diff(
        file.clone(),
        Format::Flac,
        &values(&["Pop", "Rock", "Jazz"]),
    )
    .unwrap();
    let StampEdits::Flac(changes) = &d.edits else {
        panic!("a flac edit");
    };
    assert_eq!(changes.len(), 1);
    assert_eq!(
        (changes[0].key.as_slice(), changes[0].occurrence),
        (&b"GENRE"[..], 2)
    );
    assert_eq!(changes[0].edit, CommentEdit::Text("Jazz".to_string()));

    let d = diff(file, Format::Flac, &values(&["Jazz"])).unwrap();
    let StampEdits::Flac(changes) = &d.edits else {
        panic!("a flac edit");
    };
    assert_eq!(changes[0].edit, CommentEdit::Text("Jazz".to_string()));
    assert_eq!(
        (changes[1].occurrence, &changes[1].edit),
        (1, &CommentEdit::Remove)
    );
}

#[test]
fn flac_keeps_the_stored_key_spelling_and_a_second_artist() {
    let file = flac(&["artist=Old", "artist=Guest", "date=2001-05-12"]);
    let values = StampValues {
        artist: Some("New".to_string()),
        year: Some(2001),
        ..StampValues::default()
    };
    let d = diff(file, Format::Flac, &values).unwrap();
    let StampEdits::Flac(changes) = &d.edits else {
        panic!("a flac edit");
    };
    assert_eq!(changes.len(), 1);
    assert_eq!(
        (changes[0].key.as_slice(), changes[0].occurrence),
        (&b"artist"[..], 0)
    );
    assert_eq!(changes[0].edit, CommentEdit::Text("New".to_string()));
}

// ---- WAV ----

#[test]
fn a_wav_edits_its_id3_chunk_and_mirrors_into_info() {
    let tag = id3(3, &[text(3, b"TIT2", &["Old"])]);
    let file = wav(&[info(&[(b"INAM", "Old")]), chunk(b"id3 ", &tag)]);
    let values = StampValues {
        title: Some("New".to_string()),
        ..StampValues::default()
    };
    let d = diff(file, Format::Wav, &values).unwrap();
    let StampEdits::Wav(changes) = &d.edits else {
        panic!("a wav edit");
    };
    assert_eq!(changes.id3[0].edit, FrameEdit::Text(strings(&["New"])));
    assert_eq!(changes.info[0].edit, InfoEdit::Text("New".to_string()));
}

#[test]
fn an_info_only_wav_gets_an_id3_tag_seeded_from_info() {
    let file = wav(&[info(&[(b"INAM", "Song"), (b"IART", "Artist")])]);
    let values = StampValues {
        album: Some("Album".to_string()),
        ..StampValues::default()
    };
    let d = diff(file, Format::Wav, &values).unwrap();
    let StampEdits::Wav(changes) = &d.edits else {
        panic!("a wav edit");
    };
    let ids: Vec<&[u8; 4]> = changes.id3.iter().map(|c| &c.id).collect();
    assert_eq!(ids, vec![b"TIT2", b"TPE1", b"TALB"]);
    let ids: Vec<&[u8; 4]> = changes.info.iter().map(|c| &c.id).collect();
    assert_eq!(ids, vec![b"IPRD"], "INFO gets the album it lacks");
}

#[test]
fn a_wav_whose_id3_matches_is_unchanged_though_info_lacks_the_fields() {
    let tag = id3(3, &[text(3, b"TIT2", &["Song"])]);
    let file = wav(&[chunk(b"id3 ", &tag)]);
    let values = StampValues {
        title: Some("Song".to_string()),
        ..StampValues::default()
    };
    assert_eq!(diff(file, Format::Wav, &values), Err(FileSkip::Unchanged));
}

#[test]
fn an_info_track_under_iprt_is_set_there_and_no_itrk_is_added() {
    let file = wav(&[info(&[(b"IPRT", "3/12")])]);
    let values = StampValues {
        track: Some(4),
        ..StampValues::default()
    };
    let d = diff(file, Format::Wav, &values).unwrap();
    let StampEdits::Wav(changes) = &d.edits else {
        panic!("a wav edit");
    };
    assert_eq!(changes.info.len(), 1);
    assert_eq!(&changes.info[0].id, b"IPRT");
    assert_eq!(changes.info[0].edit, InfoEdit::Text("4/12".to_string()));
}

// ---- M4A ----

#[test]
fn m4a_track_keeps_its_total_and_a_numeric_genre_gives_way_to_text() {
    let file = m4a_tagged(&[
        item(b"\xA9nam", &["Song"]),
        atom(b"trkn", &data(0, &[0, 0, 0, 3, 0, 12, 0, 0])),
        atom(b"gnre", &data(0, &[0, 18])),
    ]);
    let values = StampValues {
        title: Some("Song".to_string()),
        track: Some(4),
        genres: strings(&["Jazz"]),
        ..StampValues::default()
    };
    let d = diff(file, Format::M4a, &values).unwrap();
    assert_eq!(fields(&d), vec![StampField::Track, StampField::Genres]);
    assert_eq!(d.changes[1].from.as_deref(), Some("Rock"));
    let StampEdits::M4a(changes) = &d.edits else {
        panic!("an m4a edit");
    };
    let edits: Vec<(&[u8; 4], &ItemEdit)> = changes.iter().map(|c| (&c.id, &c.edit)).collect();
    assert!(edits.contains(&(
        b"trkn",
        &ItemEdit::Pair {
            number: 4,
            total: 12
        }
    )));
    assert!(edits.contains(&(b"\xA9gen", &ItemEdit::Text(strings(&["Jazz"])))));
    assert!(edits.contains(&(b"gnre", &ItemEdit::Remove)));
}

// ---- Formats ----

#[test]
fn opus_and_ogg_files_are_unsupported() {
    let values = StampValues {
        title: Some("New".to_string()),
        ..StampValues::default()
    };
    let flag = AtomicBool::new(false);
    for path in [
        "C:/music/song.opus",
        "C:/music/song.ogg",
        "C:/music/song.wma",
    ] {
        let mut pace = Pace::new(&flag, NEVER);
        let skip = diff_file(Path::new(path), &values, &mut pace).unwrap_err();
        assert_eq!(skip, FileSkip::Unsupported, "{path}");
        assert_eq!(skip.reason(), SkipReason::Unsupported);
    }
}

// ---- Scope and values from the index ----

struct Library {
    conn: Connection,
    root: i64,
}

impl Library {
    fn new() -> Self {
        let conn = open_in_memory().unwrap();
        let (root, _) = get_or_create_root(&conn, "C:/music", 1).unwrap();
        Library { conn, root }
    }

    fn track(&self, name: &str, raw: RawTags) -> i64 {
        let path = format!("C:/music/{name}");
        let rec = normalize_track(&path, 10, 20, 1, &raw);
        upsert_track(&self.conn, &rec, Some(self.root)).unwrap()
    }

    fn album(&mut self, kind: &str, title: &str, artist: Option<&str>, tracks: &[i64]) -> i64 {
        create_album(
            &mut self.conn,
            Some(title.to_string()),
            artist.map(str::to_string),
            Some(2020),
            None,
            None,
            tracks,
            kind,
            1,
        )
        .unwrap()
        .id
    }

    fn genres(&self, track: i64, names: &[&str]) {
        let ids: Vec<i64> = names
            .iter()
            .map(|n| get_or_create_genre(&self.conn, n, 1).unwrap())
            .collect();
        set_track_genres(&self.conn, track, &ids).unwrap();
    }

    fn targets(&self, scope: StampScope) -> Vec<StampTarget> {
        stamp_targets(&self.conn, &scope).unwrap()
    }
}

fn raw(title: &str) -> RawTags {
    RawTags {
        title: Some(title.to_string()),
        artist: Some("Artist".to_string()),
        genres: Some(Vec::new()),
        ..RawTags::default()
    }
}

fn ids(targets: &[StampTarget]) -> Vec<i64> {
    targets.iter().map(|t| t.track_id).collect()
}

#[test]
fn scopes_resolve_albums_singles_and_loose_tracks_with_edits() {
    let mut lib = Library::new();
    let a1 = lib.track("a1.mp3", raw("One"));
    let a2 = lib.track("a2.mp3", raw("Two"));
    let single = lib.track("single.mp3", raw("Solo"));
    let edited = lib.track("edited.mp3", raw("Loose"));
    let plain = lib.track("plain.mp3", raw("Plain"));
    let album = lib.album("album", "Record", Some("Band"), &[a1, a2]);
    lib.album(SINGLE_KIND, "Solo", Some("Artist"), &[single]);
    set_track_edit(
        &lib.conn,
        edited,
        Some("Fixed".to_string()),
        None,
        None,
        None,
        None,
        None,
    )
    .unwrap();

    let in_album = lib.targets(StampScope::Albums {
        album_ids: vec![album],
    });
    assert_eq!(ids(&in_album), vec![a1, a2]);
    assert_eq!(in_album[0].values.album.as_deref(), Some("Record"));
    assert_eq!(in_album[0].values.album_artist.as_deref(), Some("Band"));
    assert_eq!(in_album[0].values.year, Some(2020));
    assert_eq!(in_album[1].values.track, Some(2));
    assert_eq!(in_album[0].values.title.as_deref(), Some("One"));

    let library = lib.targets(StampScope::Library);
    assert_eq!(ids(&library), vec![a1, a2, single, edited]);
    let solo = &library[2];
    assert_eq!(
        solo.values.album.as_deref(),
        Some("Solo"),
        "a single's album is its title"
    );

    let loose = &library[3];
    assert_eq!(
        loose.values,
        StampValues {
            title: Some("Fixed".to_string()),
            ..StampValues::default()
        },
        "a loose track carries its edits only"
    );

    let picked = lib.targets(StampScope::Tracks {
        track_ids: vec![plain, edited],
    });
    assert_eq!(
        ids(&picked),
        vec![edited],
        "a loose track without edits is out of scope"
    );
    assert!(stamp_target(&lib.conn, plain).unwrap().is_none());
    assert_eq!(
        stamp_target(&lib.conn, a2).unwrap().unwrap().values.track,
        Some(2)
    );
}

#[test]
fn a_member_takes_the_albums_fields_over_its_own_edits() {
    let mut lib = Library::new();
    let t = lib.track("t.mp3", raw("One"));
    lib.album("album", "Record", Some("Band"), &[t]);
    set_track_edit(
        &lib.conn,
        t,
        Some("Renamed".to_string()),
        None,
        Some("Stale".to_string()),
        Some("Stale".to_string()),
        Some(1990),
        None,
    )
    .unwrap();
    let target = &lib.targets(StampScope::Library)[0];
    assert_eq!(target.values.title.as_deref(), Some("Renamed"));
    assert_eq!(target.values.album.as_deref(), Some("Record"));
    assert_eq!(target.values.year, Some(2020));
}

#[test]
fn several_genres_in_another_order_are_unchanged_and_raw_genre_stands_in() {
    let mut lib = Library::new();
    let t = lib.track(
        "t.mp3",
        RawTags {
            genres: Some(strings(&["Pop", "Rock"])),
            genre: Some("Pop".to_string()),
            ..raw("One")
        },
    );
    let album = lib.album("album", "Record", Some("Band"), &[t]);
    lib.conn
        .execute(
            "UPDATE tracks SET raw_album = 'Record', raw_album_artist = 'Band', raw_year = 2020,
             raw_track_no = 1 WHERE id = ?1",
            params![t],
        )
        .unwrap();
    lib.genres(t, &["Rock", "Pop"]);
    let scope = StampScope::Albums {
        album_ids: vec![album],
    };
    assert!(lib.targets(scope.clone())[0].differing().is_empty());
    assert_eq!(differ_count(&lib.conn, &scope).unwrap(), 0);

    // A track not read since the list was kept compares on its first genre alone.
    lib.conn
        .execute(
            "UPDATE tracks SET raw_genres = NULL WHERE id = ?1",
            params![t],
        )
        .unwrap();
    let target = &lib.targets(scope.clone())[0];
    assert_eq!(target.raw.genres, strings(&["Pop"]));
    assert_eq!(target.differing(), vec![StampField::Genres]);
    assert_eq!(differ_count(&lib.conn, &scope).unwrap(), 1);
}

#[test]
fn index_skips_name_missing_offline_and_unsupported_files() {
    let mut lib = Library::new();
    let gone = lib.track("gone.mp3", raw("Gone"));
    let wma = lib.track("old.wma", raw("Old"));
    let opus = lib.track("voice.opus", raw("Voice"));
    let here = lib.track("here.flac", raw("Here"));
    lib.album("album", "Record", None, &[gone, wma, opus, here]);
    lib.conn
        .execute(
            "UPDATE tracks SET missing_at = 5 WHERE id = ?1",
            params![gone],
        )
        .unwrap();
    let targets = lib.targets(StampScope::Library);
    let of = |id: i64| targets.iter().find(|t| t.track_id == id).unwrap();
    let online = |_: &Path| true;
    assert_eq!(of(gone).index_skip(&online), Some(SkipReason::Missing));
    assert_eq!(of(wma).index_skip(&online), Some(SkipReason::Unsupported));
    assert_eq!(of(opus).index_skip(&online), Some(SkipReason::Unsupported));
    assert_eq!(of(here).index_skip(&online), None);
    let offline = |_: &Path| false;
    assert_eq!(of(here).index_skip(&offline), Some(SkipReason::Offline));
    assert_eq!(
        differ_count(&lib.conn, &StampScope::Library).unwrap(),
        1,
        "only the flac counts"
    );
}

#[test]
fn skip_reasons_serialize_as_the_front_end_names_them() {
    let json = serde_json::to_value([SkipReason::Layout, SkipReason::V23Genres]).unwrap();
    assert_eq!(json, serde_json::json!(["layout", "v23Genres"]));
    let scope: StampScope =
        serde_json::from_value(serde_json::json!({ "kind": "albums", "albumIds": [3] })).unwrap();
    assert_eq!(scope, StampScope::Albums { album_ids: vec![3] });
    let plan = crate::dto::StampFilePlan {
        track_id: 1,
        title: "t".to_string(),
        rel_path: "t.mp3".to_string(),
        changes: Vec::new(),
        genres_kept: true,
    };
    let json = serde_json::to_value(plan).unwrap();
    assert_eq!(json["genresKept"], true);
    assert_eq!(json["relPath"], "t.mp3");
}
