/*
 * The unit compare between the source walk and the fresh walk of the temp. Units are matched by key:
 * a unit the plan does not name keeps its hash and its order among the other unnamed units, a named
 * unit holds what the plan says, and the temp holds no unit nobody accounts for. Derived fields may
 * change only where the plan says it set them, and slack only in length.
 */

// -- Library Imports --
use std::collections::BTreeMap;
use std::ops::Range;

// -- Local Imports --
use super::{key_name, mismatch, Class, Refusal};
use crate::file_writes::container::{Derived, Edit, EditOp, Layout, Unit, UnitKey};

/// Refuses a layout that is not of a file of `size` bytes, with a range outside it or two units
/// under one key, which no walker should give.
pub(super) fn within(layout: &Layout, size: u64) -> Result<(), Refusal> {
    if layout.len != size {
        let len = layout.len;
        return Err(mismatch(
            Class::Unparsed,
            format!("walk of {len} bytes, file of {size}"),
        ));
    }
    let ranges = layout
        .units
        .iter()
        .map(|u| &u.range)
        .chain(&layout.payload)
        .chain(&layout.slack)
        .chain(layout.derived.iter().map(|d| &d.range));
    if let Some(r) = ranges
        .into_iter()
        .find(|r| r.start > r.end || r.end > layout.len)
    {
        let len = layout.len;
        return Err(mismatch(
            Class::Unparsed,
            format!("range {r:?} outside the {len} bytes"),
        ));
    }
    by_key(&layout.units).map(|_| ())
}

/// Compares the units and returns how many edits hold.
pub(super) fn compare(source: &[Unit], temp: &[Unit], edits: &[Edit]) -> Result<u32, Refusal> {
    let before = by_key(source)?;
    let after = by_key(temp)?;
    let ops: BTreeMap<&UnitKey, EditOp> = edits.iter().map(|e| (&e.key, e.op)).collect();

    for edit in edits {
        let name = key_name(&edit.key);
        let held = after.get(&edit.key).map(|u| u.blake3);
        let holds = match edit.op {
            EditOp::Replace(hash) | EditOp::Insert(hash) => held == Some(hash),
            EditOp::Remove => held.is_none(),
        };
        if !holds {
            return Err(mismatch(
                Class::Loss,
                format!("{name} does not hold its edit"),
            ));
        }
    }
    for unit in source.iter().filter(|u| !ops.contains_key(&u.key)) {
        let name = key_name(&unit.key);
        match after.get(&unit.key) {
            None => return Err(mismatch(Class::Loss, format!("{name} is gone"))),
            Some(kept) if kept.blake3 != unit.blake3 => {
                return Err(mismatch(Class::Loss, format!("{name} changed")));
            }
            Some(_) => {}
        }
    }
    let unnamed = |u: &&Unit| !ops.contains_key(&u.key);
    if let Some(stray) = temp
        .iter()
        .filter(unnamed)
        .find(|u| !before.contains_key(&u.key))
    {
        let name = key_name(&stray.key);
        return Err(mismatch(
            Class::Loss,
            format!("{name} is not in the source or the plan"),
        ));
    }
    let order_before = source.iter().filter(unnamed).map(|u| &u.key);
    if !order_before.eq(temp.iter().filter(unnamed).map(|u| &u.key)) {
        return Err(mismatch(
            Class::Reorder,
            "untouched units moved".to_string(),
        ));
    }
    Ok(edits.len() as u32)
}

/// Checks that every derived field the plan set is one the temp's walker reads at that place, and
/// returns how many there are. The walker's consistency pass has already checked their values.
pub(super) fn derived(set: &[Derived], temp: &[Derived]) -> Result<u32, Refusal> {
    if let Some(stray) = set.iter().find(|d| !temp.contains(d)) {
        let (field, range) = (stray.field, &stray.range);
        return Err(mismatch(
            Class::Loss,
            format!("{field} at {range:?} is not a derived field"),
        ));
    }
    Ok(set.len() as u32)
}

/// How many slack ranges changed length, appeared or went away, by place in file order.
pub(super) fn slack(source: &[Range<u64>], temp: &[Range<u64>]) -> u32 {
    let len = |r: Option<&Range<u64>>| r.map(|r| r.end - r.start);
    let n = source.len().max(temp.len());
    (0..n)
        .filter(|&i| len(source.get(i)) != len(temp.get(i)))
        .count() as u32
}

fn by_key(units: &[Unit]) -> Result<BTreeMap<&UnitKey, &Unit>, Refusal> {
    let mut map = BTreeMap::new();
    for unit in units {
        if map.insert(&unit.key, unit).is_some() {
            let name = key_name(&unit.key);
            return Err(mismatch(Class::Unparsed, format!("two units are {name}")));
        }
    }
    Ok(map)
}
