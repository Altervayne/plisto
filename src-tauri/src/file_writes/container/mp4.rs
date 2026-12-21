/*
 * The MP4 box walker, for M4A files. The file is read as a tree of boxes: `moov` and the boxes on
 * the way to the chunk offset tables (`trak`, `mdia`, `minf`, `stbl`) and to the iTunes tag (`udta`,
 * `meta`, `ilst`) are walked into, and their headers are derived sizes. Every other box is a unit
 * kept whole, an `ilst` item atom included, keyed by its fourcc or, for a freeform `----` atom, by
 * its mean and name. Each `mdat` body is payload, an all-zero `free` or `skip` box is slack, and a
 * `stco` or `co64` table is a derived field whose entries must each point into an `mdat` body.
 * A fragmented file (`moof`, `mvex`) is `Unparsed`, as is a second `moov`, `udta`, `meta` or `ilst`
 * where the writer would have to pick one. A 64-bit size is read, and a size of 0 is accepted on the
 * last top-level box only, where it runs to the end of the file.
 */

// -- Module Declarations --
pub mod ilst;
pub mod offsets;
pub mod tags;
pub mod trim;

// -- Library Imports --
use std::collections::BTreeMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::ops::Range;

// -- Local Imports --
use super::hash::{all_zero, hash_range, read_blocks};
use super::pace::Pace;
use super::{Derived, Layout, Unit, UnitKey};
use crate::file_writes::verify::{Walk, WalkError};

/// The container path of the top-level units.
pub const TOP: &str = "mp4";

/// The container path of the iTunes tag's item atoms.
pub const ILST_PATH: &str = "moov/udta/meta/ilst";

/// The derived field of a walked box's header, with the version and flags of a full-box `meta`.
pub const BOX_HEADER_FIELD: &str = "mp4 box header";

/// The derived field of a whole `stco` or `co64` box.
pub const CHUNK_TABLE_FIELD: &str = "mp4 chunk offsets";

/// The user type of the `uuid` box that holds a C2PA manifest store.
pub const CREDENTIAL_UUID: [u8; 16] = [
    0xD8, 0xFE, 0xC3, 0xD6, 0x1B, 0x0E, 0x48, 0x3C, 0x92, 0x97, 0x58, 0x28, 0x87, 0x7E, 0xC4, 0x81,
];

const STBL_PATH: &str = "moov/trak/mdia/minf/stbl";

/// The largest chunk offset table walked: far beyond any real file, and a bound on what is read.
const MAX_TABLE: u64 = 16 << 20;

/// The longest freeform mean or name read for a unit id.
const MAX_NAME: u64 = 1024;

/// How a box's header gives its size.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Form {
    /// A 32-bit size.
    Short,
    /// A 64-bit size after the type.
    Large,
    /// A size of 0: the box runs to the end of the file.
    ToEnd,
}

/// What a box is to a write.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Kind {
    /// A box walked into.
    Container(Vec<Node>),
    Unit(Unit),
    /// An all-zero `free` or `skip` box.
    Slack,
    /// An `mdat` box.
    Media,
    /// A `stco` (or, when `wide`, `co64`) box, whose `count` entries start at `first` in
    /// `Mp4File::chunk_offsets`.
    Table {
        wide: bool,
        first: usize,
        count: usize,
    },
}

/// One box of the tree.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Node {
    pub fourcc: [u8; 4],
    /// The whole box.
    pub range: Range<u64>,
    /// The header length: size, type, a 64-bit size, and the version and flags of a full-box
    /// `meta`.
    pub header: u64,
    pub form: Form,
    pub kind: Kind,
}

impl Node {
    pub fn len(&self) -> u64 {
        self.range.end - self.range.start
    }

    /// The bytes after the header.
    pub fn body(&self) -> Range<u64> {
        self.range.start + self.header..self.range.end
    }

    /// The boxes inside a container; none for any other box.
    pub fn children(&self) -> &[Node] {
        match &self.kind {
            Kind::Container(children) => children,
            _ => &[],
        }
    }

    /// The first child of type `fourcc`.
    pub fn child(&self, fourcc: &[u8; 4]) -> Option<&Node> {
        self.children().iter().find(|n| &n.fourcc == fourcc)
    }

    pub fn unit(&self) -> Option<&Unit> {
        match &self.kind {
            Kind::Unit(unit) => Some(unit),
            _ => None,
        }
    }
}

/// A walked MP4 file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mp4File {
    pub len: u64,
    /// The top-level boxes.
    pub boxes: Vec<Node>,
    /// Every chunk offset of every table, in file order.
    pub chunk_offsets: Vec<u64>,
}

impl Mp4File {
    /// The `moov` box, which the walk proved is there once.
    pub fn moov(&self) -> &Node {
        self.boxes
            .iter()
            .find(|n| &n.fourcc == b"moov")
            .expect("a walked file has a moov box")
    }

    /// The `udta`, `meta` and `ilst` boxes of the tag, as far as they exist.
    pub fn tag_path(&self) -> [Option<&Node>; 3] {
        let udta = self.moov().child(b"udta");
        let meta = udta.and_then(|n| n.child(b"meta"));
        let ilst = meta.and_then(|n| n.child(b"ilst"));
        [udta, meta, ilst]
    }

    /// The top-level `uuid` boxes holding a content credential.
    pub fn credentials(&self) -> impl Iterator<Item = &Node> {
        self.boxes.iter().filter(|n| {
            n.unit()
                .is_some_and(|u| u.key.id[..] == [&b"uuid"[..], &CREDENTIAL_UUID[..]].concat())
        })
    }

    /// The units, payload, slack and derived fields, in file order.
    pub fn layout(&self) -> Layout {
        let mut layout = Layout {
            len: self.len,
            units: Vec::new(),
            payload: Vec::new(),
            slack: Vec::new(),
            derived: Vec::new(),
            chunk_offsets: self.chunk_offsets.clone(),
        };
        for node in &self.boxes {
            add(node, &mut layout);
        }
        layout
    }
}

fn add(node: &Node, layout: &mut Layout) {
    let header = node.range.start..node.range.start + node.header;
    match &node.kind {
        Kind::Container(children) => {
            layout.derived.push(derived(BOX_HEADER_FIELD, header));
            for child in children {
                add(child, layout);
            }
        }
        Kind::Unit(unit) => layout.units.push(unit.clone()),
        Kind::Slack => layout.slack.push(node.range.clone()),
        Kind::Media => {
            layout.derived.push(derived(BOX_HEADER_FIELD, header));
            if !node.body().is_empty() {
                layout.payload.push(node.body());
            }
        }
        Kind::Table { .. } => layout
            .derived
            .push(derived(CHUNK_TABLE_FIELD, node.range.clone())),
    }
}

fn derived(field: &'static str, range: Range<u64>) -> Derived {
    Derived { field, range }
}

/// The walker of MP4 files.
pub struct Mp4;

impl Walk for Mp4 {
    fn walk(&self, file: &mut File, pace: &mut Pace) -> Result<Layout, WalkError> {
        let len = file.metadata()?.len();
        walk_mp4(file, len, pace).map(|mp4| mp4.layout())
    }
}

/// Walks the MP4 file of `len` bytes that `reader` holds.
pub fn walk_mp4<R: Read + Seek>(
    reader: &mut R,
    len: u64,
    pace: &mut Pace,
) -> Result<Mp4File, WalkError> {
    let mut walker = Walker {
        reader,
        pace,
        seen: BTreeMap::new(),
        offsets: Vec::new(),
    };
    let boxes = walker.boxes(0..len, "")?;
    let offsets = walker.offsets;
    match boxes.iter().filter(|n| &n.fourcc == b"moov").count() {
        0 => return Err(unparsed("no moov box")),
        1 => {}
        _ => return Err(unparsed("two moov boxes")),
    }
    let media: Vec<Range<u64>> = boxes
        .iter()
        .filter(|n| n.kind == Kind::Media)
        .map(Node::body)
        .collect();
    if media.is_empty() {
        return Err(unparsed("no mdat box"));
    }
    if offsets
        .iter()
        .any(|x| !media.iter().any(|body| body.contains(x)))
    {
        return Err(unparsed("a chunk offset outside the media data"));
    }
    Ok(Mp4File {
        len,
        boxes,
        chunk_offsets: offsets,
    })
}

/// The unit key of a box at `path` with `id`, the first of its kind.
pub fn key(path: &str, id: &[u8]) -> UnitKey {
    UnitKey {
        path: path.to_string(),
        id: id.to_vec(),
        occurrence: 0,
    }
}

/// Reads `buf.len()` bytes at `at`.
pub(super) fn read_at<R: Read + Seek>(
    reader: &mut R,
    at: u64,
    buf: &mut [u8],
) -> std::io::Result<()> {
    reader.seek(SeekFrom::Start(at))?;
    reader.read_exact(buf)
}

fn unparsed(detail: impl Into<String>) -> WalkError {
    WalkError::Unparsed(detail.into())
}

fn name(fourcc: &[u8; 4]) -> String {
    String::from_utf8_lossy(fourcc).into_owned()
}

fn join(path: &str, fourcc: &[u8; 4]) -> String {
    match path.is_empty() {
        true => name(fourcc),
        false => format!("{path}/{}", name(fourcc)),
    }
}

struct Walker<'a, 'p, R> {
    reader: &'a mut R,
    pace: &'a mut Pace<'p>,
    /// Units seen per path and id, for their occurrence.
    seen: BTreeMap<(String, Vec<u8>), u32>,
    offsets: Vec<u64>,
}

impl<R: Read + Seek> Walker<'_, '_, R> {
    // The boxes that tile `range` exactly, inside the container at `path` ("" for the file).
    fn boxes(&mut self, range: Range<u64>, path: &str) -> Result<Vec<Node>, WalkError> {
        let top = path.is_empty();
        let mut nodes: Vec<Node> = Vec::new();
        let mut at = range.start;
        while at < range.end {
            let left = range.end - at;
            if left < 8 {
                return Err(unparsed(format!(
                    "stray bytes at the end of {}",
                    place(path)
                )));
            }
            let mut head = [0u8; 8];
            read_at(self.reader, at, &mut head)?;
            let fourcc: [u8; 4] = head[4..].try_into().expect("four bytes");
            let (header, size, form) = match u32::from_be_bytes(head[..4].try_into().unwrap()) {
                0 if top => (8, left, Form::ToEnd),
                0 => return Err(unparsed(format!("a box of size 0 in {}", place(path)))),
                1 => {
                    if left < 16 {
                        return Err(unparsed(format!("box {} size", name(&fourcc))));
                    }
                    let mut large = [0u8; 8];
                    read_at(self.reader, at + 8, &mut large)?;
                    (16, u64::from_be_bytes(large), Form::Large)
                }
                n => (8, u64::from(n), Form::Short),
            };
            if size < header || size > left {
                return Err(unparsed(format!("box {} size", name(&fourcc))));
            }
            let node = self.node(path, fourcc, at..at + size, header, form)?;
            nodes.push(node);
            at += size;
        }
        let single: Option<&[u8; 4]> = match path {
            "moov" => Some(b"udta"),
            "moov/udta" => Some(b"meta"),
            "moov/udta/meta" => Some(b"ilst"),
            _ => None,
        };
        if let Some(single) = single {
            if nodes.iter().filter(|n| &n.fourcc == single).count() > 1 {
                return Err(unparsed(format!("two {} boxes", name(single))));
            }
        }
        Ok(nodes)
    }

    fn node(
        &mut self,
        path: &str,
        fourcc: [u8; 4],
        range: Range<u64>,
        header: u64,
        form: Form,
    ) -> Result<Node, WalkError> {
        let at = |kind| Node {
            fourcc,
            range: range.clone(),
            header,
            form,
            kind,
        };
        let container = matches!(
            (path, &fourcc),
            ("", b"moov")
                | ("moov", b"trak" | b"udta")
                | ("moov/trak", b"mdia")
                | ("moov/trak/mdia", b"minf")
                | ("moov/trak/mdia/minf", b"stbl")
                | ("moov/udta", b"meta")
                | ("moov/udta/meta", b"ilst")
        );
        if matches!((path, &fourcc), ("", b"moof") | ("moov", b"mvex")) {
            return Err(unparsed("a fragmented file"));
        }
        if container {
            let header = match &fourcc {
                b"meta" => header + self.meta_extra(&range, header)?,
                _ => header,
            };
            let children = self.boxes(range.start + header..range.end, &join(path, &fourcc))?;
            return Ok(Node {
                header,
                ..at(Kind::Container(children))
            });
        }
        if path.is_empty() && &fourcc == b"mdat" {
            return Ok(at(Kind::Media));
        }
        if path == STBL_PATH && matches!(&fourcc, b"stco" | b"co64") {
            let kind = self.table(&fourcc, range.start + header..range.end)?;
            return Ok(at(kind));
        }
        let slack = path != ILST_PATH
            && matches!(&fourcc, b"free" | b"skip")
            && all_zero::<_, WalkError>(self.reader, range.start + header..range.end, self.pace)?;
        if slack {
            return Ok(at(Kind::Slack));
        }
        let id = self.unit_id(path, &fourcc, &range, header)?;
        let unit_path = match path.is_empty() {
            true => TOP.to_string(),
            false => path.to_string(),
        };
        let seen = self
            .seen
            .entry((unit_path.clone(), id.clone()))
            .or_insert(0);
        let occurrence = *seen;
        *seen += 1;
        let blake3 = hash_range::<_, WalkError>(self.reader, range.clone(), self.pace)?;
        Ok(at(Kind::Unit(Unit {
            key: UnitKey {
                path: unit_path,
                id,
                occurrence,
            },
            range: range.clone(),
            blake3,
        })))
    }

    // The version and flags of a full-box `meta`, which an iTunes file writes, or none for the
    // QuickTime form, whose first child follows the header.
    fn meta_extra(&mut self, range: &Range<u64>, header: u64) -> Result<u64, WalkError> {
        if range.end - range.start < header + 8 {
            return Err(unparsed("meta box size"));
        }
        let mut head = [0u8; 8];
        read_at(self.reader, range.start + header, &mut head)?;
        match (&head[..4], &head[4..]) {
            ([0, 0, 0, 0], _) => Ok(4),
            (_, b"hdlr") => Ok(0),
            _ => Err(unparsed("meta box")),
        }
    }

    // A chunk offset table: version and flags, the entry count, then the entries, which fill the
    // body exactly.
    fn table(&mut self, fourcc: &[u8; 4], body: Range<u64>) -> Result<Kind, WalkError> {
        let len = body.end - body.start;
        if !(8..=MAX_TABLE).contains(&len) {
            return Err(unparsed(format!("{} size", name(fourcc))));
        }
        let mut head = [0u8; 8];
        read_at(self.reader, body.start, &mut head)?;
        let wide = fourcc == b"co64";
        let width: u64 = if wide { 8 } else { 4 };
        let count = u64::from(u32::from_be_bytes(head[4..].try_into().unwrap()));
        if count * width != len - 8 {
            return Err(unparsed(format!("{} entry count", name(fourcc))));
        }
        let first = self.offsets.len();
        let mut buf = vec![0u8; (len - 8).clamp(8, 1 << 16) as usize];
        buf.truncate(buf.len() / 8 * 8);
        let offsets = &mut self.offsets;
        read_blocks::<_, WalkError>(
            self.reader,
            body.start + 8..body.end,
            &mut buf,
            self.pace,
            |_, block| {
                for entry in block.chunks_exact(width as usize) {
                    offsets.push(match wide {
                        true => u64::from_be_bytes(entry.try_into().unwrap()),
                        false => u64::from(u32::from_be_bytes(entry.try_into().unwrap())),
                    });
                }
                Ok(())
            },
        )?;
        Ok(Kind::Table {
            wide,
            first,
            count: count as usize,
        })
    }

    // The id a unit is keyed by: its fourcc, a `uuid` box's fourcc and user type, or a freeform
    // item's mean and name joined by a colon when both read.
    fn unit_id(
        &mut self,
        path: &str,
        fourcc: &[u8; 4],
        range: &Range<u64>,
        header: u64,
    ) -> Result<Vec<u8>, WalkError> {
        match fourcc {
            b"uuid" => {
                if range.end - range.start < header + 16 {
                    return Err(unparsed("uuid box size"));
                }
                let mut user = [0u8; 16];
                read_at(self.reader, range.start + header, &mut user)?;
                Ok([&fourcc[..], &user[..]].concat())
            }
            b"----" if path == ILST_PATH => {
                let names = self.freeform(range.start + header..range.end)?;
                Ok(names.unwrap_or_else(|| fourcc.to_vec()))
            }
            _ => Ok(fourcc.to_vec()),
        }
    }

    // The "mean:name" of a freeform item from its leading `mean` and `name` boxes, or None when
    // they are not there as expected.
    fn freeform(&mut self, body: Range<u64>) -> Result<Option<Vec<u8>>, WalkError> {
        let mut at = body.start;
        let mut parts = Vec::new();
        for want in [b"mean", b"name"] {
            if body.end - at < 12 {
                return Ok(None);
            }
            let mut head = [0u8; 8];
            read_at(self.reader, at, &mut head)?;
            let size = u64::from(u32::from_be_bytes(head[..4].try_into().unwrap()));
            if &head[4..] != want || size < 12 || size - 12 > MAX_NAME || size > body.end - at {
                return Ok(None);
            }
            let mut text = vec![0u8; (size - 12) as usize];
            read_at(self.reader, at + 12, &mut text)?;
            parts.push(text);
            at += size;
        }
        Ok(Some(parts.join(&b':')))
    }
}

fn place(path: &str) -> String {
    match path.is_empty() {
        true => "the file".to_string(),
        false => path.to_string(),
    }
}

#[cfg(test)]
pub(crate) mod tests;
