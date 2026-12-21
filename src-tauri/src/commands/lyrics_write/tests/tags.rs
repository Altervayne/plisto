use super::*;
use crate::file_writes::lyrics_tag::tests::{sylt, uslt};
use crate::file_writes::stamp::tests::mp3;
use crate::file_writes::trim::tests::{segment, Fixture};
use crate::lyrics::source::{read_embedded, read_sources};
use std::os::windows::fs::OpenOptionsExt;

const IN_TAG: &str = "[00:01.00]From the tag\n";

// A library MP3 whose tag holds `frames`, with `prior` as its lyrics file, and the target set.
fn lib(tag: &str, frames: &[Vec<u8>], prior: Option<&[u8]>, target: &str) -> Lib {
    let f = Fixture::with_file(tag, "song.mp3", mp3(3, frames), segment());
    let l = Lyrics { f };
    if let Some(bytes) = prior {
        fs::write(l.path(), bytes).unwrap();
    }
    let lib = Lib::of(l);
    db::set_setting(&lib.l.f.conn, SETTING_LYRICS_TARGET, target).unwrap();
    lib
}

// What the editor sends after reading the view: its hashes, and the shown doc with a line added.
fn read_view(lib: &Lib) -> (LyricsDoc, LyricsSaveExpect) {
    let sources = read_sources(&lib.l.f.source(), "en", None).unwrap();
    let shown = sources.found.first();
    let mut doc = shown.map_or_else(LyricsDoc::new, |f| f.doc.clone());
    doc.lines.push(Line {
        edited: true,
        ..Line::plain("[00:09.00]Added")
    });
    let tag_hash = match shown {
        Some(f) if f.info.kind == crate::dto::LyricsSourceKind::Tags => f.tag_hash.clone(),
        _ => sources.field_hash.clone(),
    };
    let expect = LyricsSaveExpect {
        sidecar_hash: sources.sidecar_hash.clone(),
        tag_hash,
    };
    (doc, expect)
}

fn tag_texts(lib: &Lib) -> Vec<String> {
    read_embedded(&lib.l.f.source())
        .iter()
        .map(|f| String::from_utf8(serialize(&f.doc).bytes).unwrap())
        .collect()
}

#[test]
fn the_route_follows_the_lrc_then_the_field_then_the_target() {
    use LyricsTarget::*;
    assert_eq!(route(Sidecar, false, true, true), Some(Route::Tags));
    assert_eq!(route(Both, false, true, true), Some(Route::Tags));
    assert_eq!(route(Tags, true, false, true), Some(Route::Sidecar));
    assert_eq!(route(Both, true, false, true), Some(Route::Both));
    assert_eq!(route(Tags, false, false, true), Some(Route::Tags));
    assert_eq!(route(Tags, false, false, false), None);
    assert_eq!(route(Both, false, false, false), Some(Route::Sidecar));
    assert_eq!(route(Sidecar, false, true, false), Some(Route::Sidecar));
    assert_eq!(LyricsTarget::parse(None), Sidecar);
    assert_eq!(LyricsTarget::parse(Some("both")), Both);
}

#[test]
fn lyrics_read_from_a_tag_field_go_back_to_it_and_undo_puts_it_back() {
    let lib = lib(
        "cmd_tag_field",
        &[uslt(3, b"eng", "", IN_TAG)],
        None,
        "sidecar",
    );
    let (doc, expect) = read_view(&lib);
    assert!(expect.tag_hash.is_some());

    let done = lib.save_expecting(lib.l.f.track_id, &doc, &expect).unwrap();

    assert_eq!(done.wrote, vec![LyricsWritten::Tags]);
    assert!(!lib.l.path().exists(), "no lyrics file is created");
    let texts = tag_texts(&lib);
    assert!(texts[0].contains("Added"), "{texts:?}");
    let column: String = lib
        .l
        .f
        .conn
        .query_row(
            "SELECT lyrics_tags FROM tracks WHERE id = ?1",
            [lib.l.f.track_id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(column, "synced");

    lib.undo(&done.undo_handle).unwrap();
    assert_eq!(tag_texts(&lib), vec![IN_TAG.to_string()]);
}

#[test]
fn both_writes_the_lrc_and_the_tag_and_the_lrc_still_wins_on_read() {
    let lib = lib(
        "cmd_tag_both",
        &[uslt(3, b"eng", "", IN_TAG)],
        Some(PRIOR),
        "both",
    );
    let (doc, expect) = read_view(&lib);

    let done = lib.save_expecting(lib.l.f.track_id, &doc, &expect).unwrap();

    assert_eq!(
        done.wrote,
        vec![LyricsWritten::Sidecar, LyricsWritten::Tags]
    );
    assert!(tag_texts(&lib)[0].contains("Added"));
    let sources = read_sources(&lib.l.f.source(), "en", None).unwrap();
    assert_eq!(
        sources.found[0].info.kind,
        crate::dto::LyricsSourceKind::Sidecar
    );

    lib.undo(&done.undo_handle).unwrap();
    assert_eq!(fs::read(lib.l.path()).unwrap(), PRIOR);
    assert_eq!(tag_texts(&lib), vec![IN_TAG.to_string()]);
}

#[test]
fn both_with_a_failing_tag_write_leaves_the_lrc_as_it_was() {
    let lib = lib(
        "cmd_tag_both_fail",
        &[uslt(3, b"eng", "", IN_TAG)],
        Some(PRIOR),
        "both",
    );
    let (doc, expect) = read_view(&lib);
    let audio = fs::read(lib.l.f.source()).unwrap();
    // Another app holds the music file open without letting it be replaced.
    let held = fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(lib.l.f.source())
        .unwrap();

    let done = lib.save_expecting(lib.l.f.track_id, &doc, &expect);

    drop(held);
    assert_eq!(done.unwrap_err(), "locked");
    assert_eq!(fs::read(lib.l.path()).unwrap(), PRIOR);
    assert_eq!(fs::read(lib.l.f.source()).unwrap(), audio);
    assert_eq!(lib.l.f.staged(), Vec::<String>::new());
}

#[test]
fn both_with_a_new_lrc_and_a_failing_tag_write_leaves_no_lrc() {
    let lib = lib("cmd_tag_both_fail_new", &[], None, "both");
    let (doc, expect) = read_view(&lib);
    let held = fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(lib.l.f.source())
        .unwrap();

    let done = lib.save_expecting(lib.l.f.track_id, &doc, &expect);

    drop(held);
    assert!(done.is_err());
    assert!(!lib.l.path().exists());
}

#[test]
fn a_changed_tag_field_is_refused_before_either_write() {
    let lib = lib(
        "cmd_tag_changed",
        &[uslt(3, b"eng", "", IN_TAG)],
        Some(PRIOR),
        "both",
    );
    let (doc, mut expect) = read_view(&lib);
    expect.tag_hash = Some("0".repeat(64));

    let done = lib.save_expecting(lib.l.f.track_id, &doc, &expect);

    assert_eq!(done.unwrap_err(), "changed");
    assert_eq!(fs::read(lib.l.path()).unwrap(), PRIOR);
}

#[test]
fn a_sylt_source_refuses_a_tag_save_and_saves_to_the_lrc_by_default() {
    let frames = [sylt(&[(1000, "Timed")])];
    let lib = lib("cmd_tag_sylt", &frames, None, "tags");
    let sources = read_sources(&lib.l.f.source(), "en", None).unwrap();
    let shown = &sources.found[0];
    assert_eq!(
        shown.info.field.as_ref().map(|f| f.key.as_str()),
        Some("SYLT")
    );
    let (doc, expect) = read_view(&lib);
    assert!(lib
        .save_expecting(lib.l.f.track_id, &doc, &expect)
        .unwrap_err()
        .starts_with("layout"));

    db::set_setting(&lib.l.f.conn, SETTING_LYRICS_TARGET, "sidecar").unwrap();
    let done = lib.save_expecting(lib.l.f.track_id, &doc, &expect).unwrap();
    assert_eq!(done.wrote, vec![LyricsWritten::Sidecar]);
}

#[test]
fn a_format_that_cannot_hold_lyrics_refuses_tags_and_both_saves_the_lrc() {
    let lib = Lib::new("cmd_tag_format", None);
    db::set_setting(&lib.l.f.conn, SETTING_LYRICS_TARGET, "tags").unwrap();
    let read = lib.edited();
    assert_eq!(
        lib.save(lib.l.f.track_id, &read).unwrap_err(),
        LYRICS_FORMAT
    );

    db::set_setting(&lib.l.f.conn, SETTING_LYRICS_TARGET, "both").unwrap();
    let done = lib.save(lib.l.f.track_id, &read).unwrap();
    assert_eq!(done.wrote, vec![LyricsWritten::Sidecar]);
}

#[test]
fn lyrics_over_the_size_cap_are_refused() {
    let lib = lib("cmd_tag_cap", &[], None, "tags");
    let (mut doc, expect) = read_view(&lib);
    let long = "x".repeat(MAX_LYRICS_BYTES + 1);
    doc.lines.push(Line {
        edited: true,
        ..Line::plain(&long)
    });
    let before = fs::read(lib.l.f.source()).unwrap();

    assert!(lib.save_expecting(lib.l.f.track_id, &doc, &expect).is_err());
    assert_eq!(fs::read(lib.l.f.source()).unwrap(), before);
}
