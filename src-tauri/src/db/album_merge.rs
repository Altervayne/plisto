/*
 * The album merge: folds same-named albums into one keeper, with its exact undo. A merge moves the
 * twins' members, their playlist album entries and their pinned album items onto the keeper, fills the
 * keeper's blank fields from the twins, and deletes the twins. The keeper's note wins; a keeper without
 * one takes the first twin's, and every other twin note is listed as dropped. `album_tracks`, `playlist_tracks`,
 * `home_pin_items`, `album_notes` and `album_twin_dismissals` all cascade on an album delete, so every member, entry
 * and item moves first and a twin row goes only once nothing names it; the dismissals it takes with
 * it are recorded for the undo. A moved member keeps its number when that slot is free on its disc
 * in the keeper, else it goes after the disc's top, and the keeper's own members are never
 * renumbered. One planner feeds the preview and the writer, and every check runs before the first
 * write, so a refused merge or undo leaves the database untouched.
 */

// -- Library Imports --
use std::collections::{HashMap, HashSet};

use rusqlite::{params, Connection, OptionalExtension, ToSql, Transaction};

// -- Local Imports --
use super::album_notes::{album_note, clear_album_note};
use super::album_numbering::next_on_disc;
use super::album_twin_dismissals::{dismissal_rows_touching, reinsert_dismissals};
use super::duplicates::membership_row;
use super::playlist_albums::ALBUM_MEMBER_KEY;
use super::tag_albums::{album_updated_at, set_updated_at};
use super::{album_kind, membership_album, ALBUM_KIND};
use crate::dto::{
    AlbumMergeCover, AlbumMergeCoverKind, AlbumMergeDiscNumber, AlbumMergeEntryMove,
    AlbumMergeFieldOutcome, AlbumMergeFields, AlbumMergeKeeperPreview, AlbumMergeMovedEntry,
    AlbumMergeMovedMember, AlbumMergeMovedPinItem, AlbumMergePlanView, AlbumMergePreview,
    AlbumMergeReceipt, AlbumMergeRefusal, AlbumMergeRefusalReason, AlbumMergeRemovedAlbum,
    AlbumMergeRenumber, AlbumMergeRequest, AlbumNote,
};
use crate::normalize::normalize_genre_key;

/// Why a whole batch of album merges, or its undo, was refused. Nothing is written in any case.
#[derive(Debug)]
pub enum AlbumMergeError {
    Sql(rusqlite::Error),
    // One album is named in two requests of the batch.
    AlbumInTwoGroups,
    // The receipt's rows moved since the merge, or something still names a twin about to go.
    Stale,
}

impl std::fmt::Display for AlbumMergeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            AlbumMergeError::Sql(e) => write!(f, "{e}"),
            AlbumMergeError::AlbumInTwoGroups => {
                write!(f, "an album was named in two merges at once")
            }
            AlbumMergeError::Stale => write!(f, "the library changed since the merge"),
        }
    }
}

impl From<rusqlite::Error> for AlbumMergeError {
    fn from(e: rusqlite::Error) -> Self {
        AlbumMergeError::Sql(e)
    }
}

/// One member a merge moves, with the number it has and the number it takes in the keeper.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PlannedMember {
    pub track_id: i64,
    pub from_album_id: i64,
    pub disc: i64,
    pub track_no_before: Option<i64>,
    pub track_no_after: i64,
    pub keep_own_cover: bool,
}

/// One playlist album entry that names a twin.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PlannedEntry {
    pub slot_id: i64,
    pub playlist_id: i64,
    pub from_album_id: i64,
}

/// How one shown keeper field comes out: the keeper's own value kept, or a blank one filled from a
/// twin, and every other twin value it drops. A year reads as its digits.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FieldOutcome {
    pub field: &'static str,
    pub kept: Option<String>,
    pub filled: Option<String>,
    pub dropped: Vec<String>,
}

/// Where the merged album's cover comes from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MergeCover {
    // The keeper's bound cover; no twin binds one.
    Keeper,
    // The keeper's bound cover, over one a twin binds.
    KeeperOverOther,
    // The keeper binds none and takes this twin's.
    Filled { from_album_id: i64 },
    // None is bound, so the album shows its lowest-numbered member's art.
    Members,
}

/// One merge worked out against the database as it stands: twins in id order, their members in
/// album order with their new numbers, the keeper fields before and after, the shown field and cover
/// outcomes, the entries that re-point, and how many moved members share a title with a keeper
/// member. `keeper_after` carries the keeper's current stamp; the writer stamps the merge time.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MergePlan {
    pub keeper_id: i64,
    pub twin_ids: Vec<i64>,
    pub members: Vec<PlannedMember>,
    pub keeper_before: AlbumMergeFields,
    pub keeper_after: AlbumMergeFields,
    pub fields: Vec<FieldOutcome>,
    pub cover: MergeCover,
    pub entries: Vec<PlannedEntry>,
    pub shared_titles: usize,
}

// One member as the planner reads it: disc resolved (unset reads as disc 1), title resolved.
struct MemberRow {
    track_id: i64,
    track_no: Option<i64>,
    keep_own_cover: bool,
    disc: i64,
    title: Option<String>,
}

/// Works out one merge without writing. Refused when the keeper is gone or a single, no twin is
/// named, or a twin is the keeper, named twice, gone, or a single. A SQL failure is the outer error.
pub fn plan_album_merge(
    conn: &Connection,
    request: &AlbumMergeRequest,
) -> rusqlite::Result<Result<MergePlan, AlbumMergeRefusal>> {
    let keeper_id = request.keeper_id;
    let refusal = |reason, album_id, album_title| {
        Ok(Err(AlbumMergeRefusal {
            keeper_id,
            reason,
            album_id,
            album_title,
        }))
    };
    let Some(keeper) = album_row(conn, keeper_id)? else {
        return refusal(AlbumMergeRefusalReason::KeeperGone, keeper_id, None);
    };
    if keeper.kind != ALBUM_KIND {
        return refusal(
            AlbumMergeRefusalReason::KeeperSingle,
            keeper_id,
            keeper.title,
        );
    }
    if request.twin_ids.is_empty() {
        return refusal(AlbumMergeRefusalReason::NoTwins, keeper_id, keeper.title);
    }
    let mut twins: Vec<AlbumMergeRemovedAlbum> = Vec::with_capacity(request.twin_ids.len());
    let mut seen: HashSet<i64> = HashSet::new();
    for &id in &request.twin_ids {
        if id == keeper_id {
            return refusal(AlbumMergeRefusalReason::KeeperInTwins, id, keeper.title);
        }
        if !seen.insert(id) {
            let title = twins
                .iter()
                .find(|t| t.id == id)
                .and_then(|t| t.title.clone());
            return refusal(AlbumMergeRefusalReason::RepeatedTwin, id, title);
        }
        let Some(twin) = album_row(conn, id)? else {
            return refusal(AlbumMergeRefusalReason::TwinGone, id, None);
        };
        if twin.kind != ALBUM_KIND {
            return refusal(AlbumMergeRefusalReason::TwinSingle, id, twin.title);
        }
        twins.push(twin);
    }
    twins.sort_by_key(|t| t.id);

    let keeper_members = members_of(conn, keeper_id)?;
    let mut taken: HashSet<(i64, i64)> = keeper_members
        .iter()
        .filter_map(|m| m.track_no.map(|n| (m.disc, n)))
        .collect();
    let keeper_titles: HashSet<String> = keeper_members
        .iter()
        .filter_map(|m| folded_title(&m.title))
        .collect();
    let mut moving: Vec<(i64, MemberRow)> = Vec::new();
    for twin in &twins {
        moving.extend(members_of(conn, twin.id)?.into_iter().map(|m| (twin.id, m)));
    }

    // Every free slot is claimed before any collision is placed, so a later member's free number is
    // never taken by an earlier member's overflow.
    let mut kept: Vec<Option<i64>> = Vec::with_capacity(moving.len());
    for (_, m) in &moving {
        kept.push(m.track_no.filter(|&n| taken.insert((m.disc, n))));
    }
    let mut highest: HashMap<i64, i64> = HashMap::new();
    for &(disc, n) in &taken {
        let top = highest.entry(disc).or_insert(0);
        *top = (*top).max(n);
    }
    let mut members = Vec::with_capacity(moving.len());
    let mut shared_titles = 0;
    for ((from_album_id, m), kept) in moving.iter().zip(kept) {
        if folded_title(&m.title).is_some_and(|t| keeper_titles.contains(&t)) {
            shared_titles += 1;
        }
        members.push(PlannedMember {
            track_id: m.track_id,
            from_album_id: *from_album_id,
            disc: m.disc,
            track_no_before: m.track_no,
            track_no_after: kept.unwrap_or_else(|| next_on_disc(&mut highest, m.disc)),
            keep_own_cover: m.keep_own_cover,
        });
    }

    let keeper_before = fields_of(&keeper);
    let keeper_after = merged_fields(&keeper, &twins, keeper.updated_at);
    let text = |v: &Option<i64>| v.map(|n| n.to_string());
    let fields = [
        field_outcome(
            "title",
            &keeper.title,
            &keeper_after.title,
            twins.iter().map(|t| t.title.clone()),
        ),
        field_outcome(
            "album_artist",
            &keeper.album_artist,
            &keeper_after.album_artist,
            twins.iter().map(|t| t.album_artist.clone()),
        ),
        field_outcome(
            "year",
            &text(&keeper.year),
            &text(&keeper_after.year),
            twins.iter().map(|t| text(&t.year)),
        ),
        field_outcome(
            "genre",
            &keeper.genre,
            &keeper_after.genre,
            twins.iter().map(|t| t.genre.clone()),
        ),
    ]
    .into_iter()
    .flatten()
    .collect();
    let keeper_note = album_note(conn, keeper_id)?;
    let mut twin_notes = Vec::new();
    for twin in &twins {
        twin_notes.push(album_note(conn, twin.id)?);
    }
    let merged_note = merged_note(keeper_id, &keeper_note, &twin_notes);
    let body = |n: &Option<AlbumNote>| n.as_ref().map(|n| n.body.clone());
    let mut fields: Vec<FieldOutcome> = fields;
    fields.extend(field_outcome(
        "note",
        &body(&keeper_note),
        &body(&merged_note),
        twin_notes.iter().map(&body),
    ));
    let cover = match (keeper.cover_id, twins.iter().find(|t| t.cover_id.is_some())) {
        (Some(_), None) => MergeCover::Keeper,
        (Some(_), Some(_)) => MergeCover::KeeperOverOther,
        (None, Some(t)) => MergeCover::Filled {
            from_album_id: t.id,
        },
        (None, None) => MergeCover::Members,
    };
    let mut entries = Vec::new();
    for twin in &twins {
        entries.extend(entries_of(conn, twin.id)?);
    }

    Ok(Ok(MergePlan {
        keeper_id,
        twin_ids: twins.iter().map(|t| t.id).collect(),
        members,
        keeper_before,
        keeper_after,
        fields,
        cover,
        entries,
        shared_titles,
    }))
}

/// Plans every request of a batch. A request refused on its own is reported and skipped; an album
/// named in two requests refuses the whole batch.
pub fn check_album_merges(
    conn: &Connection,
    requests: &[AlbumMergeRequest],
) -> Result<(Vec<MergePlan>, Vec<AlbumMergeRefusal>), AlbumMergeError> {
    let mut owner: HashMap<i64, usize> = HashMap::new();
    for (i, request) in requests.iter().enumerate() {
        for &id in std::iter::once(&request.keeper_id).chain(&request.twin_ids) {
            if *owner.entry(id).or_insert(i) != i {
                return Err(AlbumMergeError::AlbumInTwoGroups);
            }
        }
    }
    let mut plans = Vec::new();
    let mut refused = Vec::new();
    for request in requests {
        match plan_album_merge(conn, request)? {
            Ok(plan) => plans.push(plan),
            Err(refusal) => refused.push(refusal),
        }
    }
    Ok((plans, refused))
}

/// The plan as the preview lists it: numbers kept and renumbered per disc, the field and cover
/// outcomes, the entries that re-point per playlist, and the playlists that already hold the keeper.
pub fn album_merge_view(
    conn: &Connection,
    plan: &MergePlan,
) -> rusqlite::Result<AlbumMergePlanView> {
    let keeper_members: i64 = conn.query_row(
        "SELECT COUNT(*) FROM album_tracks WHERE album_id = ?1",
        params![plan.keeper_id],
        |r| r.get(0),
    )?;
    let mut kept_numbers = Vec::new();
    let mut renumbered = Vec::new();
    for m in &plan.members {
        if m.track_no_before == Some(m.track_no_after) {
            kept_numbers.push(AlbumMergeDiscNumber {
                disc: m.disc,
                no: m.track_no_after,
            });
        } else {
            renumbered.push(AlbumMergeRenumber {
                disc: m.disc,
                from: m.track_no_before,
                to: m.track_no_after,
            });
        }
    }
    let mut entries: Vec<AlbumMergeEntryMove> = Vec::new();
    for e in &plan.entries {
        match entries.iter_mut().find(|m| m.playlist_id == e.playlist_id) {
            Some(m) => m.slots += 1,
            None => entries.push(AlbumMergeEntryMove {
                playlist_id: e.playlist_id,
                slots: 1,
            }),
        }
    }
    entries.sort_by_key(|m| m.playlist_id);
    let mut stmt = conn.prepare_cached(
        "SELECT DISTINCT playlist_id FROM playlist_tracks WHERE album_id = ?1 ORDER BY playlist_id",
    )?;
    let keeper_playlists = stmt
        .query_map(params![plan.keeper_id], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<i64>>>()?;
    let (kind, from_album_id) = match plan.cover {
        MergeCover::Keeper => (AlbumMergeCoverKind::Keeper, None),
        MergeCover::KeeperOverOther => (AlbumMergeCoverKind::KeeperOverOther, None),
        MergeCover::Filled { from_album_id } => (AlbumMergeCoverKind::Filled, Some(from_album_id)),
        MergeCover::Members => (AlbumMergeCoverKind::Members, None),
    };
    Ok(AlbumMergePlanView {
        keeper_id: plan.keeper_id,
        moved: plan.members.len() as i64,
        total_tracks: keeper_members + plan.members.len() as i64,
        kept_numbers,
        renumbered,
        shared_titles: plan.shared_titles as i64,
        fields: plan
            .fields
            .iter()
            .map(|f| AlbumMergeFieldOutcome {
                field: f.field.to_string(),
                kept: f.kept.clone(),
                dropped: f.dropped.clone(),
                filled: f.filled.clone(),
            })
            .collect(),
        cover: AlbumMergeCover {
            kind,
            from_album_id,
        },
        entries,
        keeper_playlists,
    })
}

/// Previews a request with each of its albums taken as the keeper and the rest as twins, so a keeper
/// switch needs no second read. Nothing is written.
pub fn preview_album_merge(
    conn: &Connection,
    request: &AlbumMergeRequest,
) -> rusqlite::Result<AlbumMergePreview> {
    let group: Vec<i64> = std::iter::once(request.keeper_id)
        .chain(request.twin_ids.iter().copied())
        .collect();
    let mut by_keeper = Vec::with_capacity(group.len());
    for (i, &candidate) in group.iter().enumerate() {
        let others = group
            .iter()
            .enumerate()
            .filter(|&(j, _)| j != i)
            .map(|(_, &id)| id)
            .collect();
        let as_keeper = AlbumMergeRequest {
            keeper_id: candidate,
            twin_ids: others,
        };
        by_keeper.push(match plan_album_merge(conn, &as_keeper)? {
            Ok(plan) => AlbumMergeKeeperPreview {
                plan: Some(album_merge_view(conn, &plan)?),
                refusal: None,
            },
            Err(refusal) => AlbumMergeKeeperPreview {
                plan: None,
                refusal: Some(refusal),
            },
        });
    }
    Ok(AlbumMergePreview {
        keeper_id: request.keeper_id,
        twin_ids: request.twin_ids.clone(),
        by_keeper,
    })
}

/// Writes each plan inside the caller's transaction and returns what was written, one receipt per
/// plan. Members, keeper fields and twin rows are read again here, so a receipt holds what the
/// database held at the write; a member that left its twin since the plan stays where it is. Stale
/// when the keeper or a twin is gone, or a twin is still named after its members and entries moved.
pub(crate) fn apply_merge_plans(
    tx: &Transaction,
    plans: &[MergePlan],
    now: i64,
) -> Result<Vec<AlbumMergeReceipt>, AlbumMergeError> {
    plans.iter().map(|plan| apply_plan(tx, plan, now)).collect()
}

/// Merges every plan in one transaction. Nothing is written when any plan fails.
pub fn merge_albums(
    conn: &mut Connection,
    plans: &[MergePlan],
    now: i64,
) -> Result<Vec<AlbumMergeReceipt>, AlbumMergeError> {
    let tx = conn.transaction()?;
    let receipts = apply_merge_plans(&tx, plans, now)?;
    tx.commit()?;
    Ok(receipts)
}

/// Undoes merges from their receipts in one transaction, the last receipt first: re-creates each
/// twin under its id, moves its members back with their old numbers, points its entries and pinned
/// items back, and puts back the dismissals whose albums both exist. A keeper field or stamp is
/// restored only while it still holds what the merge wrote. Refused with Stale, nothing changed, when
/// the keeper is gone, a twin id is taken, a moved member left the keeper, or a moved entry or pinned
/// item is no longer the keeper entry or item it became in its playlist or box.
pub fn undo_merge_albums(
    conn: &mut Connection,
    receipts: &[AlbumMergeReceipt],
) -> Result<(), AlbumMergeError> {
    let tx = conn.transaction()?;
    for receipt in receipts {
        check_undo(&tx, receipt)?;
    }
    for receipt in receipts.iter().rev() {
        undo_one(&tx, receipt)?;
    }
    tx.commit()?;
    Ok(())
}

fn apply_plan(
    conn: &Connection,
    plan: &MergePlan,
    now: i64,
) -> Result<AlbumMergeReceipt, AlbumMergeError> {
    let keeper_id = plan.keeper_id;
    let keeper = album_row(conn, keeper_id)?.ok_or(AlbumMergeError::Stale)?;
    let mut twins = Vec::with_capacity(plan.twin_ids.len());
    for &id in &plan.twin_ids {
        twins.push(album_row(conn, id)?.ok_or(AlbumMergeError::Stale)?);
    }

    let mut moved_entries = Vec::new();
    let mut moved_pin_items = Vec::new();
    for &twin in &plan.twin_ids {
        moved_entries.extend(
            entries_of(conn, twin)?
                .into_iter()
                .map(|e| AlbumMergeMovedEntry {
                    slot_id: e.slot_id,
                    playlist_id: e.playlist_id,
                    from_album_id: twin,
                }),
        );
        conn.execute(
            "UPDATE playlist_tracks SET album_id = ?1 WHERE album_id = ?2",
            params![keeper_id, twin],
        )?;
        moved_pin_items.extend(pin_items_of(conn, twin)?);
        conn.execute(
            "UPDATE home_pin_items SET album_id = ?1 WHERE album_id = ?2",
            params![keeper_id, twin],
        )?;
    }

    let mut moved_members = Vec::with_capacity(plan.members.len());
    for m in &plan.members {
        let Some(row) = membership_row(conn, m.track_id)? else {
            continue;
        };
        if row.album_id != m.from_album_id {
            continue;
        }
        conn.execute(
            "UPDATE album_tracks SET album_id = ?1, track_no = ?2 WHERE track_id = ?3",
            params![keeper_id, m.track_no_after, m.track_id],
        )?;
        moved_members.push(AlbumMergeMovedMember {
            track_id: m.track_id,
            from_album_id: m.from_album_id,
            track_no_before: row.track_no,
            track_no_after: m.track_no_after,
            keep_own_cover: row.keep_own_cover,
        });
    }

    let keeper_before = fields_of(&keeper);
    let keeper_after = merged_fields(&keeper, &twins, now);
    conn.execute(
        "UPDATE albums SET title = ?1, album_artist = ?2, year = ?3, genre = ?4, cover_id = ?5,
                           visualizer = ?6
         WHERE id = ?7",
        params![
            keeper_after.title,
            keeper_after.album_artist,
            keeper_after.year,
            keeper_after.genre,
            keeper_after.cover_id,
            keeper_after.visualizer,
            keeper_id,
        ],
    )?;
    set_updated_at(conn, keeper_id, now)?;

    let removed_dismissals = dismissal_rows_touching(conn, &plan.twin_ids)?;

    let keeper_note_before = album_note(conn, keeper_id)?;
    let mut removed_notes = Vec::new();
    for &twin in &plan.twin_ids {
        removed_notes.extend(album_note(conn, twin)?);
    }
    let twin_notes: Vec<Option<AlbumNote>> = removed_notes.iter().cloned().map(Some).collect();
    let keeper_note_after = merged_note(keeper_id, &keeper_note_before, &twin_notes);
    if keeper_note_before.is_none() {
        if let Some(n) = &keeper_note_after {
            insert_note(conn, keeper_id, n)?;
        }
    }

    // The delete below cascades; a row still naming a twin here would be lost with it.
    for &twin in &plan.twin_ids {
        let naming: i64 = conn.query_row(
            "SELECT (SELECT COUNT(*) FROM playlist_tracks WHERE album_id = ?1)
                  + (SELECT COUNT(*) FROM home_pin_items WHERE album_id = ?1)
                  + (SELECT COUNT(*) FROM album_tracks WHERE album_id = ?1)",
            params![twin],
            |r| r.get(0),
        )?;
        if naming != 0 {
            return Err(AlbumMergeError::Stale);
        }
    }
    for &twin in &plan.twin_ids {
        conn.execute("DELETE FROM albums WHERE id = ?1", params![twin])?;
    }

    Ok(AlbumMergeReceipt {
        keeper_id,
        keeper_before,
        keeper_after,
        removed_albums: twins,
        moved_members,
        moved_entries,
        removed_dismissals,
        moved_pin_items,
        keeper_note_before,
        keeper_note_after,
        removed_notes,
    })
}

fn check_undo(conn: &Connection, receipt: &AlbumMergeReceipt) -> Result<(), AlbumMergeError> {
    if album_kind(conn, receipt.keeper_id)?.is_none() {
        return Err(AlbumMergeError::Stale);
    }
    for album in &receipt.removed_albums {
        if album_kind(conn, album.id)?.is_some() {
            return Err(AlbumMergeError::Stale);
        }
    }
    for m in &receipt.moved_members {
        if membership_album(conn, m.track_id)? != Some(receipt.keeper_id) {
            return Err(AlbumMergeError::Stale);
        }
    }
    // Slot ids are reused, so an entry is the same one only in its own playlist.
    for e in &receipt.moved_entries {
        let names: Option<(i64, i64)> = conn
            .query_row(
                "SELECT playlist_id, album_id FROM playlist_tracks WHERE id = ?1 AND track_id IS NULL",
                params![e.slot_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if names != Some((e.playlist_id, receipt.keeper_id)) {
            return Err(AlbumMergeError::Stale);
        }
    }
    for item in &receipt.moved_pin_items {
        let names: Option<(i64, i64)> = conn
            .query_row(
                "SELECT pin_id, album_id FROM home_pin_items WHERE id = ?1 AND album_id IS NOT NULL",
                params![item.item_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if names != Some((item.pin_id, receipt.keeper_id)) {
            return Err(AlbumMergeError::Stale);
        }
    }
    Ok(())
}

fn undo_one(conn: &Connection, receipt: &AlbumMergeReceipt) -> rusqlite::Result<()> {
    let keeper_id = receipt.keeper_id;
    for a in &receipt.removed_albums {
        conn.execute(
            "INSERT INTO albums (id, title, album_artist, year, genre, cover_id, created_at,
                                 updated_at, kind, visualizer)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                a.id,
                a.title,
                a.album_artist,
                a.year,
                a.genre,
                a.cover_id,
                a.created_at,
                a.updated_at,
                a.kind,
                a.visualizer,
            ],
        )?;
    }
    for m in &receipt.moved_members {
        conn.execute(
            "UPDATE album_tracks SET album_id = ?1, track_no = ?2, keep_own_cover = ?3
             WHERE track_id = ?4",
            params![
                m.from_album_id,
                m.track_no_before,
                m.keep_own_cover,
                m.track_id
            ],
        )?;
    }
    for e in &receipt.moved_entries {
        conn.execute(
            "UPDATE playlist_tracks SET album_id = ?1 WHERE id = ?2",
            params![e.from_album_id, e.slot_id],
        )?;
    }
    for item in &receipt.moved_pin_items {
        conn.execute(
            "UPDATE home_pin_items SET album_id = ?1 WHERE id = ?2",
            params![item.from_album_id, item.item_id],
        )?;
    }

    let (before, after) = (&receipt.keeper_before, &receipt.keeper_after);
    let columns: [(&str, &dyn ToSql, &dyn ToSql, bool); 6] = [
        (
            "title",
            &before.title,
            &after.title,
            before.title != after.title,
        ),
        (
            "album_artist",
            &before.album_artist,
            &after.album_artist,
            before.album_artist != after.album_artist,
        ),
        ("year", &before.year, &after.year, before.year != after.year),
        (
            "genre",
            &before.genre,
            &after.genre,
            before.genre != after.genre,
        ),
        (
            "cover_id",
            &before.cover_id,
            &after.cover_id,
            before.cover_id != after.cover_id,
        ),
        (
            "visualizer",
            &before.visualizer,
            &after.visualizer,
            before.visualizer != after.visualizer,
        ),
    ];
    // A field the user set since the merge keeps the user's value.
    for (column, prior, merged, changed) in columns {
        if changed {
            conn.execute(
                &format!("UPDATE albums SET {column} = ?1 WHERE id = ?2 AND {column} IS ?3"),
                params![prior, keeper_id, merged],
            )?;
        }
    }
    if album_updated_at(conn, keeper_id)? == after.updated_at {
        set_updated_at(conn, keeper_id, before.updated_at)?;
    }

    for n in &receipt.removed_notes {
        insert_note(conn, n.album_id, n)?;
    }
    // A note the keeper took, or one the user wrote or edited since, stays unless it is still the merged one.
    if receipt.keeper_note_before.is_none()
        && receipt.keeper_note_after.is_some()
        && album_note(conn, keeper_id)? == receipt.keeper_note_after
    {
        clear_album_note(conn, keeper_id)?;
    }

    reinsert_dismissals(conn, &receipt.removed_dismissals)
}

/// The keeper's note after the merge: its own, else the first twin's in twin order, re-homed.
fn merged_note(
    keeper_id: i64,
    keeper: &Option<AlbumNote>,
    twins: &[Option<AlbumNote>],
) -> Option<AlbumNote> {
    keeper.clone().or_else(|| {
        twins.iter().flatten().next().map(|n| AlbumNote {
            album_id: keeper_id,
            ..n.clone()
        })
    })
}

fn insert_note(conn: &Connection, album_id: i64, note: &AlbumNote) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO album_notes (album_id, body, updated_at) VALUES (?1, ?2, ?3)",
        params![album_id, note.body, note.updated_at],
    )?;
    Ok(())
}

/// The whole album row, or None when the id is absent.
fn album_row(conn: &Connection, album_id: i64) -> rusqlite::Result<Option<AlbumMergeRemovedAlbum>> {
    conn.query_row(
        "SELECT id, title, album_artist, year, genre, cover_id, created_at, updated_at, kind,
                visualizer
         FROM albums WHERE id = ?1",
        params![album_id],
        |r| {
            Ok(AlbumMergeRemovedAlbum {
                id: r.get(0)?,
                title: r.get(1)?,
                album_artist: r.get(2)?,
                year: r.get(3)?,
                genre: r.get(4)?,
                cover_id: r.get(5)?,
                created_at: r.get(6)?,
                updated_at: r.get(7)?,
                kind: r.get(8)?,
                visualizer: r.get(9)?,
            })
        },
    )
    .optional()
}

/// An album's members in album order, ties broken by track id.
fn members_of(conn: &Connection, album_id: i64) -> rusqlite::Result<Vec<MemberRow>> {
    let mut stmt = conn.prepare_cached(&format!(
        "SELECT at.track_id, at.track_no, at.keep_own_cover, COALESCE(te.disc_no, t.raw_disc_no, 1),
                COALESCE(te.title, t.raw_title)
         FROM album_tracks at
         JOIN tracks t ON t.id = at.track_id
         LEFT JOIN track_edits te ON te.track_id = at.track_id
         WHERE at.album_id = ?1
         ORDER BY {ALBUM_MEMBER_KEY}, at.track_id"
    ))?;
    let rows = stmt
        .query_map(params![album_id], |r| {
            Ok(MemberRow {
                track_id: r.get(0)?,
                track_no: r.get(1)?,
                keep_own_cover: r.get(2)?,
                disc: r.get(3)?,
                title: r.get(4)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Every playlist album entry naming the album, by slot id.
fn entries_of(conn: &Connection, album_id: i64) -> rusqlite::Result<Vec<PlannedEntry>> {
    let mut stmt = conn.prepare_cached(
        "SELECT id, playlist_id FROM playlist_tracks WHERE album_id = ?1 ORDER BY id",
    )?;
    let rows = stmt
        .query_map(params![album_id], |r| {
            Ok(PlannedEntry {
                slot_id: r.get(0)?,
                playlist_id: r.get(1)?,
                from_album_id: album_id,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

fn pin_items_of(conn: &Connection, album_id: i64) -> rusqlite::Result<Vec<AlbumMergeMovedPinItem>> {
    let mut stmt = conn
        .prepare_cached("SELECT id, pin_id FROM home_pin_items WHERE album_id = ?1 ORDER BY id")?;
    let rows = stmt
        .query_map(params![album_id], |r| {
            Ok(AlbumMergeMovedPinItem {
                item_id: r.get(0)?,
                pin_id: r.get(1)?,
                from_album_id: album_id,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

fn fields_of(album: &AlbumMergeRemovedAlbum) -> AlbumMergeFields {
    AlbumMergeFields {
        title: album.title.clone(),
        album_artist: album.album_artist.clone(),
        year: album.year,
        genre: album.genre.clone(),
        cover_id: album.cover_id,
        visualizer: album.visualizer.clone(),
        updated_at: album.updated_at,
    }
}

/// The keeper's fields after the merge: each keeper value wins, and a blank one takes the first
/// non-blank twin value in twin order.
fn merged_fields(
    keeper: &AlbumMergeRemovedAlbum,
    twins: &[AlbumMergeRemovedAlbum],
    updated_at: i64,
) -> AlbumMergeFields {
    AlbumMergeFields {
        title: fill_text(&keeper.title, twins, |t| &t.title),
        album_artist: fill_text(&keeper.album_artist, twins, |t| &t.album_artist),
        year: keeper.year.or_else(|| twins.iter().find_map(|t| t.year)),
        genre: fill_text(&keeper.genre, twins, |t| &t.genre),
        cover_id: keeper
            .cover_id
            .or_else(|| twins.iter().find_map(|t| t.cover_id)),
        visualizer: fill_text(&keeper.visualizer, twins, |t| &t.visualizer),
        updated_at,
    }
}

fn fill_text(
    own: &Option<String>,
    twins: &[AlbumMergeRemovedAlbum],
    pick: impl Fn(&AlbumMergeRemovedAlbum) -> &Option<String>,
) -> Option<String> {
    if !is_blank(own) {
        return own.clone();
    }
    twins
        .iter()
        .map(pick)
        .find(|v| !is_blank(v))
        .cloned()
        .unwrap_or_else(|| own.clone())
}

fn is_blank(value: &Option<String>) -> bool {
    value.as_deref().is_none_or(|s| s.trim().is_empty())
}

/// The field's outcome, or None when no twin holds a value the keeper does not end up with.
fn field_outcome(
    field: &'static str,
    own: &Option<String>,
    merged: &Option<String>,
    twin_values: impl Iterator<Item = Option<String>>,
) -> Option<FieldOutcome> {
    let mut dropped: Vec<String> = Vec::new();
    for value in twin_values.flatten() {
        if value.trim().is_empty() || merged.as_ref() == Some(&value) || dropped.contains(&value) {
            continue;
        }
        dropped.push(value);
    }
    let filled = if merged != own { merged.clone() } else { None };
    if filled.is_none() && dropped.is_empty() {
        return None;
    }
    Some(FieldOutcome {
        field,
        kept: if filled.is_some() { None } else { own.clone() },
        filled,
        dropped,
    })
}

/// A title in its comparison form, or None when it is blank.
fn folded_title(title: &Option<String>) -> Option<String> {
    title
        .as_deref()
        .map(normalize_genre_key)
        .filter(|t| !t.is_empty())
}
