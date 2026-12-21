/*
 * The low-level layer for writing over a file in a library folder: the staging and backup names, the
 * Win32 replace that keeps the original under the backup name, free space, file attributes, the
 * in-use check against the player, the fault seam crash tests stop an operation with, the journaled
 * frame a write over an audio file runs in, the table of formats each kind of write handles, the
 * writers built on them (the trim in place with its plan, the tag stamp with its diff, preview,
 * batch run and unit undo, a track's `.lrc` lyrics file, and lyrics in a file's tags), the listing
 * and expiry of the backups the trim and the stamp keep and their put back, the format-free write
 * plan with the streaming executor that writes a temp from it, and the verifier that checks the
 * temp against its plan before a swap.
 * Tests also carry the corpus check, the dry run and the fuzz pass the format writers are proven with.
 */

// The test-only tooling: the corpus check, the dry run and the walker fuzz pass.
#[cfg(test)]
mod corpus;
#[cfg(test)]
mod dry_run;
#[cfg(test)]
mod fuzz;
pub mod attrs;
#[cfg(windows)]
pub mod backups;
// Partly used: the tag writers have no caller outside their tests.
#[allow(dead_code)]
pub mod container;
pub mod fault;
pub mod formats;
#[cfg(windows)]
pub mod frame;
pub mod in_use;
#[cfg(windows)]
pub mod lyrics;
pub mod lyrics_tag;
pub mod names;
#[cfg(windows)]
pub mod put_back;
#[cfg(windows)]
pub mod recover;
#[cfg(windows)]
pub mod replace;
#[cfg(windows)]
pub mod settle;
#[cfg(windows)]
pub mod space;
pub mod stamp;
#[cfg(windows)]
pub mod trim;
#[cfg(windows)]
pub mod trim_plan;
// Partly used: only the trim checks a temp through the verifier outside its tests.
#[allow(dead_code)]
pub mod verify;
