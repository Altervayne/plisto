/*
 * The M4A tag writer: a plan that rebuilds the `ilst` item list and copies every other box as
 * stored. The boxes on the way to the list get their sizes recomputed. A change in the list's
 * length is absorbed by the first all-zero `free` box in `meta`, else by one right after `moov`,
 * when what is left of it is empty or still a box; otherwise the boxes after the list move, and
 * every chunk offset that points past it is shifted to follow its media. A file with no `ilst`
 * gets the `udta`, `meta` and `ilst` boxes it lacks only when it has no tag anywhere else in
 * `moov`. A signed content credential (C2PA), stored as a top-level `uuid` box, is dropped on every
 * write and named as a removal.
 */

// -- Library Imports --
use std::collections::{BTreeMap, BTreeSet};
use std::io::{Read, Seek, SeekFrom};

// -- Local Imports --
use super::ilst::{atom, rebuild, ItemChange, Items};
use super::offsets::{fill, Slot, Table};
use super::CHUNK_TABLE_FIELD;
use super::{key, read_at, walk_mp4, Form, Kind, Mp4File, Node, BOX_HEADER_FIELD};
use crate::file_writes::container::id3v2::rebuild::push;
use crate::file_writes::container::pace::Pace;
use crate::file_writes::container::riff::tags::TagsError;
use crate::file_writes::container::{Derived, Edit, EditOp, Expect, Layout, Piece, WritePlan};

/// The `hdlr` box of a new `meta`: the iTunes metadata handler.
const META_HANDLER: &[u8] =
    b"\x00\x00\x00\x00\x00\x00\x00\x00mdirappl\x00\x00\x00\x00\x00\x00\x00\x00\x00";

/// A planned tag write and the source walk it was planned against.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TagPlan {
    pub layout: Layout,
    pub plan: WritePlan,
    /// Whether any chunk offset moves, because no `free` box absorbed the change.
    pub moved: bool,
}

/// Walks the M4A file `reader` holds and plans `changes` against it. Nothing is written; a file
/// outside the walker's grammar is refused as `Layout` here, before any temp exists.
pub fn plan_tags<R: Read + Seek>(
    reader: &mut R,
    changes: &[ItemChange],
    pace: &mut Pace,
) -> Result<TagPlan, TagsError> {
    let len = reader.seek(SeekFrom::End(0))?;
    let mp4 = walk_mp4(reader, len, pace)?;
    let mut rewrite = Rewrite {
        mp4: &mp4,
        removed: BTreeSet::new(),
        resized: BTreeMap::new(),
        items: None,
        created: None,
    };
    let mut edits = Vec::new();
    for credential in mp4.credentials() {
        rewrite.removed.insert(credential.range.start);
        let unit = credential.unit().expect("a credential is a unit");
        edits.push(Edit {
            key: unit.key.clone(),
            op: EditOp::Remove,
        });
    }
    if !changes.is_empty() {
        rewrite.list(reader, changes)?;
        rewrite.absorb();
    }

    let mut out = Out {
        slots: Vec::new(),
        edits,
        derived: Vec::new(),
        at: 0,
    };
    for node in &mp4.boxes {
        rewrite.emit(reader, node, &mut out)?;
    }
    let (filled, tables) = fill(out.slots)?;
    let mut pieces = Vec::new();
    for piece in filled {
        push(&mut pieces, piece);
    }
    out.derived.extend(tables.iter().map(|range| Derived {
        field: CHUNK_TABLE_FIELD,
        range: range.clone(),
    }));
    Ok(TagPlan {
        layout: mp4.layout(),
        plan: WritePlan {
            pieces,
            edits: out.edits,
            derived: out.derived,
            expect: Expect::Tags,
        },
        moved: !tables.is_empty(),
    })
}

/// Where a new tag goes: the box that lacks its next level.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Level {
    /// `moov` gets `udta`, `meta` and `ilst`.
    Moov,
    /// `udta` gets `meta` and `ilst`.
    Udta,
    /// `meta` gets `ilst`.
    Meta,
}

/// A new tag and the box it is added to, by its source start.
struct Created {
    level: Level,
    parent: u64,
    items: Items,
}

impl Created {
    fn ilst_len(&self) -> u64 {
        8 + self.items.len
    }

    fn meta_len(&self) -> u64 {
        12 + 8 + META_HANDLER.len() as u64 + self.ilst_len()
    }

    fn len(&self) -> u64 {
        match self.level {
            Level::Moov => 8 + self.meta_len(),
            Level::Udta => self.meta_len(),
            Level::Meta => self.ilst_len(),
        }
    }
}

/// What the write changes, with boxes named by their source start.
struct Rewrite<'a> {
    mp4: &'a Mp4File,
    removed: BTreeSet<u64>,
    /// `free` boxes and their new length; 0 drops the box.
    resized: BTreeMap<u64, u64>,
    /// The new body of the existing `ilst`.
    items: Option<(u64, Items)>,
    created: Option<Created>,
}

impl Rewrite<'_> {
    // Plans the item list: the existing one rebuilt, or a new one where the file has no tag.
    fn list<R: Read + Seek>(
        &mut self,
        reader: &mut R,
        changes: &[ItemChange],
    ) -> Result<(), TagsError> {
        let moov = self.mp4.moov();
        let [udta, meta, ilst] = self.mp4.tag_path();
        if let Some(meta) = meta {
            check_handler(reader, meta)?;
        }
        if let Some(ilst) = ilst {
            let items = rebuild(reader, ilst.children(), changes)?;
            self.items = Some((ilst.range.start, items));
            return Ok(());
        }
        if moov.child(b"meta").is_some() {
            return Err(layout("a meta box directly in moov"));
        }
        let (level, parent) = match (udta, meta) {
            (_, Some(meta)) => (Level::Meta, meta),
            (Some(udta), None) => (Level::Udta, udta),
            (None, None) => (Level::Moov, moov),
        };
        self.created = Some(Created {
            level,
            parent: parent.range.start,
            items: rebuild(reader, &[], changes)?,
        });
        Ok(())
    }

    // Lets the first all-zero `free` in `meta`, or the one right after `moov`, take up the list's
    // change in length.
    fn absorb(&mut self) {
        let grown: i128 = match (&self.items, &self.created) {
            (Some((_, items)), _) => {
                let ilst = self.mp4.tag_path()[2].expect("the list exists");
                (8 + items.len) as i128 - ilst.len() as i128
            }
            (None, Some(created)) => created.len() as i128,
            (None, None) => 0,
        };
        if grown == 0 {
            return;
        }
        let in_meta = self.mp4.tag_path()[1]
            .and_then(|meta| meta.children().iter().find(|n| n.kind == Kind::Slack));
        let boxes = &self.mp4.boxes;
        let after_moov = boxes
            .iter()
            .position(|n| &n.fourcc == b"moov")
            .and_then(|i| boxes.get(i + 1))
            .filter(|n| n.kind == Kind::Slack);
        for free in [in_meta, after_moov].into_iter().flatten() {
            let left = free.len() as i128 - grown;
            if left == 0 || left >= 8 {
                self.resized.insert(free.range.start, left as u64);
                return;
            }
        }
    }

    // The length of `node` in the output.
    fn len_of(&self, node: &Node) -> u64 {
        let start = node.range.start;
        if self.removed.contains(&start) {
            return 0;
        }
        if let Some(&len) = self.resized.get(&start) {
            return len;
        }
        let Kind::Container(children) = &node.kind else {
            return node.len();
        };
        let body = match &self.items {
            Some((at, items)) if *at == start => items.len,
            _ => children.iter().map(|c| self.len_of(c)).sum(),
        };
        let created = match &self.created {
            Some(created) if created.parent == start => created.len(),
            _ => 0,
        };
        node.header + body + created
    }

    fn emit<R: Read + Seek>(
        &self,
        reader: &mut R,
        node: &Node,
        out: &mut Out,
    ) -> Result<(), TagsError> {
        let start = node.range.start;
        if self.removed.contains(&start) {
            return Ok(());
        }
        if let Some(&len) = self.resized.get(&start) {
            out.free(node, len);
            return Ok(());
        }
        match &node.kind {
            Kind::Container(children) => {
                let len = self.len_of(node);
                match len == node.len() || node.form == Form::ToEnd {
                    true => out.copy(start..start + node.header),
                    false => out.header(&header(node, len)?),
                }
                match &self.items {
                    Some((at, items)) if *at == start => {
                        out.edits.extend(items.edits.iter().cloned());
                        for piece in &items.pieces {
                            out.piece(piece.clone());
                        }
                    }
                    _ => {
                        for child in children {
                            self.emit(reader, child, out)?;
                        }
                    }
                }
                if let Some(created) = self.created.as_ref().filter(|c| c.parent == start) {
                    out.create(created)?;
                }
            }
            Kind::Table { wide, first, count } => {
                let mut head = vec![0u8; (node.header + 8) as usize];
                read_at(reader, start, &mut head)?;
                out.table(Table {
                    range: node.range.clone(),
                    head,
                    entries: self.mp4.chunk_offsets[*first..first + count].to_vec(),
                    wide: *wide,
                });
            }
            Kind::Unit(_) | Kind::Slack | Kind::Media => out.copy(node.range.clone()),
        }
        Ok(())
    }
}

// Refuses an item list that is not an iTunes one: a `meta` of another handler, or one keyed
// through a `keys` box.
fn check_handler<R: Read + Seek>(reader: &mut R, meta: &Node) -> Result<(), TagsError> {
    let hdlr = meta.child(b"hdlr").filter(|h| h.len() >= h.header + 12);
    let Some(hdlr) = hdlr else {
        return Err(layout("a meta box with no handler"));
    };
    let mut handler = [0u8; 4];
    read_at(reader, hdlr.range.start + hdlr.header + 8, &mut handler)?;
    if &handler != b"mdir" || meta.child(b"keys").is_some() {
        return Err(layout("a meta box of another handler"));
    }
    Ok(())
}

// The header of `node` with the new length `len`, in the form the source used.
pub(super) fn header(node: &Node, len: u64) -> Result<Vec<u8>, TagsError> {
    let mut out = match node.form {
        Form::Large => {
            let mut out = 1u32.to_be_bytes().to_vec();
            out.extend_from_slice(&node.fourcc);
            out.extend_from_slice(&len.to_be_bytes());
            out
        }
        _ => {
            let size = u32::try_from(len).map_err(|_| layout("a box outgrows a 32-bit size"))?;
            let mut out = size.to_be_bytes().to_vec();
            out.extend_from_slice(&node.fourcc);
            out
        }
    };
    // The version and flags of a full-box meta, which the walk proved are zero.
    out.resize(node.header as usize, 0);
    Ok(out)
}

/// An MP4 plan as it is built, and the output offset its next slot lands at.
struct Out {
    slots: Vec<Slot>,
    edits: Vec<Edit>,
    derived: Vec<Derived>,
    at: u64,
}

impl Out {
    fn piece(&mut self, piece: Piece) {
        self.at += piece.output_len();
        if let (Some(Slot::Piece(Piece::Copy(last))), Piece::Copy(next)) =
            (self.slots.last_mut(), &piece)
        {
            if last.end == next.start {
                last.end = next.end;
                return;
            }
        }
        self.slots.push(Slot::Piece(piece));
    }

    fn copy(&mut self, range: std::ops::Range<u64>) {
        self.piece(Piece::Copy(range));
    }

    fn header(&mut self, bytes: &[u8]) {
        self.derived.push(Derived {
            field: BOX_HEADER_FIELD,
            range: self.at..self.at + bytes.len() as u64,
        });
        self.piece(Piece::Bytes(bytes.to_vec()));
    }

    fn table(&mut self, table: Table) {
        self.at += table.range.end - table.range.start;
        self.slots.push(Slot::Table(table));
    }

    // Writes `node`, an all-zero free box, at `len` bytes, its body copied from the source as far
    // as it reaches; 0 drops it.
    fn free(&mut self, node: &Node, len: u64) {
        if len == 0 {
            return;
        }
        let mut head = (len as u32).to_be_bytes().to_vec();
        head.extend_from_slice(&node.fourcc);
        self.piece(Piece::Bytes(head));
        let body = node.body();
        let kept = (len - 8).min(body.end - body.start);
        self.copy(body.start..body.start + kept);
        if len - 8 > kept {
            self.piece(Piece::Bytes(vec![0; (len - 8 - kept) as usize]));
        }
    }

    // Writes the boxes a file without a tag lacks, down to the new item list.
    fn create(&mut self, created: &Created) -> Result<(), TagsError> {
        let size = |n: u64, fourcc: &[u8; 4]| -> Result<Vec<u8>, TagsError> {
            let mut out = u32::try_from(n)
                .map_err(|_| layout("a tag too large"))?
                .to_be_bytes()
                .to_vec();
            out.extend_from_slice(fourcc);
            Ok(out)
        };
        if created.level == Level::Moov {
            self.header(&size(8 + created.meta_len(), b"udta")?);
        }
        if created.level != Level::Meta {
            let mut meta = size(created.meta_len(), b"meta")?;
            meta.extend_from_slice(&[0; 4]);
            self.header(&meta);
            let hdlr = atom(b"hdlr", META_HANDLER)?;
            self.edits.push(Edit {
                key: key("moov/udta/meta", b"hdlr"),
                op: EditOp::Insert(blake3::hash(&hdlr)),
            });
            self.piece(Piece::Bytes(hdlr));
        }
        self.header(&size(created.ilst_len(), b"ilst")?);
        self.edits.extend(created.items.edits.iter().cloned());
        for piece in &created.items.pieces {
            self.piece(piece.clone());
        }
        Ok(())
    }
}

fn layout(detail: &str) -> TagsError {
    TagsError::Layout(detail.to_string())
}
