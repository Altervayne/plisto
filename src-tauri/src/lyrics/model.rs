/*
 * The lyrics document: every line of an LRC or plain-text file in file order, each holding its raw text
 * beside the parsed stamps, words and tag, so an untouched line is written back byte for byte. Meta and
 * kind are derived on parse and ignored on save. Shaped for IPC: the front end edits the structure and
 * hands the same document back to save.
 */

// -- Library Imports --
use serde::{Deserialize, Serialize};

/// A parsed lyrics file. `line_ending` is the file's first line ending (LF for a new document) and is
/// what an edited or added line ends with; a line that ended differently keeps its own in `Line::ending`.
/// `final_newline` is whether the last line carries an ending. `offset_ms` is the `[offset:]` value and
/// applies to every line of the file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LyricsDoc {
    pub lines: Vec<Line>,
    pub meta: Meta,
    pub offset_ms: i64,
    pub line_ending: LineEnding,
    pub final_newline: bool,
    pub bom: bool,
    /// The encoding_rs name of the source encoding ("UTF-8", "windows-1252", "GBK", ...).
    pub encoding: String,
    pub encoding_origin: EncodingOrigin,
    /// True when the decode replaced malformed bytes, so a save would not give the same text back.
    pub malformed: bool,
    pub kind: LyricsKind,
}

/// One line of the file. `raw` is the line as read, without its ending, and is what an untouched line is
/// written as. When `edited` is set the line is rendered from `stamps`, `words`, `text` and `tag` instead.
/// A tag line (`[ti:...]`, `[offset:...]`) has a `tag` and no stamps; a lyric line has no `tag`. `text`
/// is the lyric without stamps or word markers; when `words` is not empty it is their text joined.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Line {
    pub raw: String,
    pub stamps: Vec<i64>,
    pub words: Vec<Word>,
    pub text: String,
    pub tag: Option<Tag>,
    pub edited: bool,
    /// None when the line ends like the file (`LyricsDoc::line_ending`).
    #[serde(default)]
    pub ending: Option<LineEnding>,
}

/// One segment of an enhanced line: the text after a `<mm:ss.xx>` marker. A segment before the first
/// marker has no time; a closing marker with nothing after it is a segment with empty text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Word {
    pub time_ms: Option<i64>,
    pub text: String,
}

/// An ID tag line, `[key:value]`. A `[#...]` comment has the key `#`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Tag {
    pub key: String,
    pub value: String,
}

/// The ID tags read from the file, the first of each key. `other` keeps every tag that is neither one of
/// these nor `offset`, in file order and verbatim.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Meta {
    pub ar: Option<String>,
    pub ti: Option<String>,
    pub al: Option<String>,
    pub by: Option<String>,
    pub length: Option<String>,
    pub other: Vec<Tag>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LineEnding {
    Lf,
    CrLf,
    Cr,
}

impl LineEnding {
    pub fn as_str(self) -> &'static str {
        match self {
            LineEnding::Lf => "\n",
            LineEnding::CrLf => "\r\n",
            LineEnding::Cr => "\r",
        }
    }
}

/// How the source encoding was settled: a byte order mark, valid UTF-8, a statistical guess, or the
/// caller's pick.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EncodingOrigin {
    Bom,
    Utf8,
    Guess,
    Forced,
}

/// What the file holds: nothing to show, untimed text, timed lines, or timed lines with word stamps.
/// Ordered from least to most, so the best of several sources is their max.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LyricsKind {
    None,
    Plain,
    Synced,
    Words,
}

impl LyricsKind {
    /// The value the `tracks.lyrics_*` columns store, the same as the serialized name.
    pub fn as_str(self) -> &'static str {
        match self {
            LyricsKind::None => "none",
            LyricsKind::Plain => "plain",
            LyricsKind::Synced => "synced",
            LyricsKind::Words => "words",
        }
    }

    /// A stored column value back as a kind; None for anything else.
    pub fn from_column(value: &str) -> Option<Self> {
        [Self::None, Self::Plain, Self::Synced, Self::Words]
            .into_iter()
            .find(|k| k.as_str() == value)
    }

    /// What a track row shows from its two stored columns: the sidecar when it holds lyrics, else the
    /// tags, with word timing shown as synced. None while the tags are not yet examined.
    pub fn listed(tags: Option<&str>, sidecar: Option<&str>) -> Option<Self> {
        let kind = sidecar
            .and_then(Self::from_column)
            .filter(|k| *k != Self::None)
            .or_else(|| tags.and_then(Self::from_column))?;
        Some(if kind == Self::Words {
            Self::Synced
        } else {
            kind
        })
    }
}

/// One entry of the display-ordered view: a line index and the time it shows at, offset applied. A line
/// with several stamps gives one entry per stamp.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct TimedLine {
    pub time_ms: i64,
    pub line: usize,
}

impl Line {
    /// A lyric line with no stamps, as a plain-text file or an unstamped line of a synced file holds it.
    pub fn plain(text: &str) -> Self {
        Line {
            raw: text.to_string(),
            stamps: Vec::new(),
            words: Vec::new(),
            text: text.to_string(),
            tag: None,
            edited: false,
            ending: None,
        }
    }
}

impl LyricsDoc {
    /// An empty document for a file that does not exist yet: UTF-8, LF, no BOM.
    pub fn new() -> Self {
        LyricsDoc {
            lines: Vec::new(),
            meta: Meta::default(),
            offset_ms: 0,
            line_ending: LineEnding::Lf,
            final_newline: true,
            bom: false,
            encoding: encoding_rs::UTF_8.name().to_string(),
            encoding_origin: EncodingOrigin::Utf8,
            malformed: false,
            kind: LyricsKind::None,
        }
    }

    /// The timed lines sorted by display time (stamp - offset). Ties keep file order.
    pub fn timeline(&self) -> Vec<TimedLine> {
        let mut out: Vec<TimedLine> = self
            .lines
            .iter()
            .enumerate()
            .flat_map(|(i, l)| {
                l.stamps.iter().map(move |&s| TimedLine {
                    time_ms: display_ms(s, self.offset_ms),
                    line: i,
                })
            })
            .collect();
        out.sort_by_key(|t| t.time_ms);
        out
    }
}

impl Default for LyricsDoc {
    fn default() -> Self {
        Self::new()
    }
}

/// The time a stamp shows at. A positive offset shows lines earlier.
pub fn display_ms(stamp_ms: i64, offset_ms: i64) -> i64 {
    stamp_ms.saturating_sub(offset_ms)
}

/// The kind a set of lines makes: any word stamp is `Words`, any line stamp `Synced`, any non-blank lyric
/// text `Plain`, else `None`. Tag lines alone are `None`.
pub fn detect_kind(lines: &[Line]) -> LyricsKind {
    let lyrics = lines.iter().filter(|l| l.tag.is_none());
    let mut kind = LyricsKind::None;
    for l in lyrics {
        if l.words.iter().any(|w| w.time_ms.is_some()) {
            return LyricsKind::Words;
        }
        if !l.stamps.is_empty() {
            kind = LyricsKind::Synced;
        } else if kind == LyricsKind::None && !l.text.trim().is_empty() {
            kind = LyricsKind::Plain;
        }
    }
    kind
}
