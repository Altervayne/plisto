/*
 * The plan check, run before the temp exists and again inside the verify. Every source byte must be
 * copied, or lie in a unit the plan edits, a derived field or slack; on a trim, payload bytes may
 * also be cut. A byte that is none of these would be lost, and the file is refused. Only a trim may
 * write new payload bytes.
 */

// -- Library Imports --
use std::collections::BTreeSet;
use std::ops::Range;

// -- Local Imports --
use super::{key_name, mismatch, Class, Refusal};
use crate::file_writes::container::{EditOp, Expect, Layout, Piece, PlanError, WritePlan};

/// Checks `plan` against the walk of its source.
pub fn check_plan(source: &Layout, plan: &WritePlan) -> Result<(), Refusal> {
    plan.check_copies(source.len).map_err(|e| {
        let class = match e {
            PlanError::OutOfOrder { .. } => Class::Reorder,
            PlanError::Reversed { .. } | PlanError::PastEnd { .. } => Class::Loss,
        };
        mismatch(class, e.to_string())
    })?;
    let trim = matches!(plan.expect, Expect::Trim { .. });
    if !trim && plan.pieces.iter().any(|p| matches!(p, Piece::Payload(_))) {
        let detail = "a tag write writes new payload bytes".to_string();
        return Err(mismatch(Class::PayloadChange, detail));
    }

    let mut named = BTreeSet::new();
    let mut accounted: Vec<Range<u64>> = plan.copies().map(|(_, r)| r.clone()).collect();
    for edit in &plan.edits {
        let name = key_name(&edit.key);
        if !named.insert(&edit.key) {
            return Err(mismatch(Class::Loss, format!("two edits name {name}")));
        }
        let unit = source.units.iter().find(|u| u.key == edit.key);
        match (edit.op, unit) {
            (EditOp::Insert(_), Some(_)) => {
                return Err(mismatch(
                    Class::Loss,
                    format!("insert of {name}, already in the source"),
                ));
            }
            (EditOp::Replace(_) | EditOp::Remove, None) => {
                return Err(mismatch(
                    Class::Loss,
                    format!("edit of {name}, not in the source"),
                ));
            }
            (_, Some(unit)) => accounted.push(unit.range.clone()),
            (EditOp::Insert(_), None) => {}
        }
    }
    accounted.extend(source.derived.iter().map(|d| d.range.clone()));
    accounted.extend(source.slack.iter().cloned());
    if trim {
        accounted.extend(source.payload.iter().cloned());
    }

    accounted.sort_by_key(|r| r.start);
    let mut covered = 0;
    for range in accounted {
        if range.start > covered {
            return Err(dropped(covered..range.start));
        }
        covered = covered.max(range.end);
    }
    if covered < source.len {
        return Err(dropped(covered..source.len));
    }
    Ok(())
}

fn dropped(gap: Range<u64>) -> Refusal {
    mismatch(Class::Loss, format!("source bytes {gap:?} are dropped"))
}
