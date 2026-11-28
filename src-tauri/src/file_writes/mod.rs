/*
 * The low-level layer for writing over a file in a library folder: the staging and backup names, the
 * Win32 replace that keeps the original under the backup name, free space, file attributes, the
 * in-use check against the player, the fault seam crash tests stop an operation with, the two
 * writers built on them (the Opus trim in place and a track's `.lrc` lyrics file), and the listing
 * and expiry of the backups the trim keeps.
 */

pub mod attrs;
#[cfg(windows)]
pub mod backups;
pub mod fault;
pub mod in_use;
#[cfg(windows)]
pub mod lyrics;
pub mod names;
#[cfg(windows)]
pub mod recover;
#[cfg(windows)]
pub mod replace;
#[cfg(windows)]
pub mod settle;
#[cfg(windows)]
pub mod space;
#[cfg(windows)]
pub mod trim;
