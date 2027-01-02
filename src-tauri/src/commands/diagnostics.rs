/*
 * The evidence commands: the front end reports a startup read that failed, timed out, arrived late or
 * recovered, or a cover change that failed, and it lands in `boot.log`. Async and off the database state, so it answers while the
 * index is busy and never blocks the main thread. A log I/O error is dropped, never returned.
 */

// -- Library Imports --
use tauri::State;

// -- Local Imports --
use crate::bootlog::BootLog;

const READS: [&str; 5] = ["roots", "tracks", "organization", "playlists", "pins"];
const OUTCOMES: [&str; 4] = ["failed", "timeout", "late", "recovered"];

/// Refuses a `read` or `outcome` outside the known sets.
fn validate(read: &str, outcome: &str) -> Result<(), String> {
    if !READS.contains(&read) {
        return Err(format!("unknown read: {read}"));
    }
    if !OUTCOMES.contains(&outcome) {
        return Err(format!("unknown outcome: {outcome}"));
    }
    Ok(())
}

#[tauri::command]
pub async fn log_boot_read(
    log: State<'_, BootLog>,
    read: String,
    outcome: String,
    attempt: u32,
    elapsed_ms: u64,
    error: Option<String>,
) -> Result<(), String> {
    validate(&read, &outcome)?;
    log.log_read(
        &read,
        &outcome,
        attempt,
        elapsed_ms,
        error.as_deref().unwrap_or(""),
    );
    Ok(())
}

const COVER_TARGETS: [&str; 4] = ["album", "playlist", "tracks", "folder"];
const COVER_ACTIONS: [&str; 5] = ["preview", "file", "library", "ownArt", "clear"];

/// Refuses a `target` or `action` outside the known sets.
fn validate_cover(target: &str, action: &str) -> Result<(), String> {
    if !COVER_TARGETS.contains(&target) {
        return Err(format!("unknown target: {target}"));
    }
    if !COVER_ACTIONS.contains(&action) {
        return Err(format!("unknown action: {action}"));
    }
    Ok(())
}

#[tauri::command]
pub async fn log_cover_failure(
    log: State<'_, BootLog>,
    target: String,
    action: String,
    error: String,
) -> Result<(), String> {
    validate_cover(&target, &action)?;
    log.log_cover_failure(&target, &action, &error);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_cover_values_pass() {
        for target in COVER_TARGETS {
            for action in COVER_ACTIONS {
                assert!(validate_cover(target, action).is_ok());
            }
        }
        assert!(validate_cover("artist", "file").is_err());
        assert!(validate_cover("album", "own-art").is_err());
    }

    #[test]
    fn known_values_pass() {
        for read in READS {
            for outcome in OUTCOMES {
                assert!(validate(read, outcome).is_ok());
            }
        }
    }

    #[test]
    fn unknown_values_are_refused() {
        assert!(validate("library", "failed").is_err());
        assert!(validate("roots", "ok").is_err());
        assert!(validate("", "").is_err());
        assert!(validate("Roots", "failed").is_err());
    }
}
