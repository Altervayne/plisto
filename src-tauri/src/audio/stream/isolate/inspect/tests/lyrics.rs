/*
 * The lyrics an opened file's tag step answers with: what comes back of a file's embedded lyrics
 * through the helper, MP4 atoms and native ID3v2 frames alike, read as the library read finds them.
 */

use super::*;
use crate::lyrics::model::LyricsKind;
use crate::lyrics::probe_p2::{minimal_mp3, raw_sylt, raw_uslt, synchsafe};
use crate::lyrics::source::{embedded_order, read_embedded};

pub(crate) const SYNCED: &str = "[00:01.00]First line\n[00:02.50]Second line\n";

// An M4A at `path` titled `title`, with `lyrics` in its lyrics atom and `picture` as its cover.
pub(crate) fn lyrical_m4a(path: &Path, title: &str, lyrics: &str, picture: Option<Vec<u8>>) {
    std::fs::write(path, minimal_mp4()).unwrap();
    let mut ilst = Ilst::new();
    ilst.set_title(title.to_string());
    ilst.insert(Atom::new(
        AtomIdent::Fourcc(*b"\xa9lyr"),
        AtomData::UTF8(lyrics.to_string()),
    ));
    if let Some(picture) = picture {
        ilst.insert_picture(png_picture(picture));
    }
    ilst.save_to_path(path, WriteOptions::default()).unwrap();
}

// An MP3 at `path` whose ID3v2.4 tag holds `frames`.
fn id3_mp3(path: &Path, frames: Vec<Vec<u8>>) {
    let body: Vec<u8> = frames.concat();
    let mut mp3 = b"ID3".to_vec();
    mp3.extend_from_slice(&[4, 0, 0]);
    mp3.extend_from_slice(&synchsafe(body.len()));
    mp3.extend(body);
    mp3.extend(minimal_mp3());
    std::fs::write(path, mp3).unwrap();
}

// What the library read shows first for the file at `path`.
fn in_process(path: &Path) -> LyricsKind {
    embedded_order(read_embedded(path), None)
        .first()
        .map_or(LyricsKind::None, |f| f.doc.kind)
}

#[test]
fn an_mp4_lyrics_atom_comes_back_with_the_tags() {
    use_test_session(WAIT);
    let dir = TempDir::new("lyrics_mp4");
    let sung = dir.path.join("sung.m4a");
    lyrical_m4a(&sung, "Sung", SYNCED, None);
    let bare = dir.path.join("bare.m4a");
    tagged_m4a(&bare, "Bare", "B", None);

    let mut burst = InspectBurst::new(EDGES);
    let file = read(burst.read_tags(&sung));
    assert_eq!(file.title.as_deref(), Some("Sung"));
    let lyrics = file.lyrics.expect("the embedded lyrics");
    assert_eq!(
        (lyrics.kind, lyrics.text.as_str()),
        (LyricsKind::Synced, SYNCED)
    );
    assert_eq!(lyrics.kind, in_process(&sung));
    assert!(read(burst.read_tags(&bare)).lyrics.is_none());
}

#[test]
fn id3v2_lyrics_frames_come_back_through_the_native_reader() {
    use_test_session(WAIT);
    let dir = TempDir::new("lyrics_id3");
    let mut burst = InspectBurst::new(EDGES);

    // A SYLT in milliseconds comes ahead of a plain USLT, as the library orders them.
    let both = dir.path.join("both.mp3");
    id3_mp3(
        &both,
        vec![
            raw_uslt(4, b"fra", "", "ligne un\nligne deux"),
            raw_sylt(4, 2, "ms", &[(1000, "one"), (2500, "two")]),
        ],
    );
    let lyrics = read(burst.read_tags(&both)).lyrics.expect("the SYLT frame");
    assert_eq!(lyrics.kind, LyricsKind::Synced);
    assert_eq!(lyrics.lang.as_deref(), Some("eng"));
    assert!(lyrics.text.contains("[00:02.500]two"), "{}", lyrics.text);
    assert_eq!(lyrics.kind, in_process(&both));

    let plain = dir.path.join("plain.mp3");
    id3_mp3(
        &plain,
        vec![raw_uslt(4, b"fra", "", "ligne un\nligne deux")],
    );
    let lyrics = read(burst.read_tags(&plain))
        .lyrics
        .expect("the USLT frame");
    assert_eq!(lyrics.kind, LyricsKind::Plain);
    assert_eq!(lyrics.lang.as_deref(), Some("fra"));
    assert_eq!(lyrics.text, "ligne un\nligne deux");

    let bare = dir.path.join("bare.mp3");
    id3_mp3(&bare, Vec::new());
    assert!(read(burst.read_tags(&bare)).lyrics.is_none());
}
