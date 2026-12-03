// A native start against the consent hash: changed code is refused and needs consent again, and a run
// holds its code files until it ends.

// -- Library Imports --
use std::fs;
use std::path::Path;
use std::sync::Arc;

// -- Local Imports --
use super::link::RecordingLink;
use super::status::{FailReason, HostState};
use super::tests::{eventually, native_kit_asking, Supervised};
use super::{NativeHost, StartError};
use crate::plugins::paths::plugin_dir;
use crate::plugins::registry::EntryState;
use crate::plugins::revalidate::{check_folder, check_folder_held};
use crate::plugins::test_kit::{consent_hash, native, ID};
use crate::plugins::update::update;

fn writable(path: &Path) -> bool {
    fs::OpenOptions::new().write(true).open(path).is_ok()
}

#[test]
fn a_swapped_exe_or_a_swapped_or_added_library_is_refused_and_needs_consent() {
    for rel in ["bin/tool.exe", "bin/helper.dll", "bin/added.dll"] {
        let k = native_kit_asking("echo", &[]);
        let dir = plugin_dir(&k.data, ID);
        if rel == "bin/helper.dll" {
            fs::write(dir.join(rel), b"MZ helper").unwrap();
            k.restamp();
        }
        k.enable(&[]);
        let link = Arc::new(RecordingLink::default());
        let host = NativeHost::new(k.data.clone(), link.clone());
        fs::write(dir.join(rel), b"MZ swapped").unwrap();

        assert!(
            matches!(host.start(&k.plugins, ID), Err(StartError::Changed)),
            "{rel}"
        );
        assert!(!host.is_running(ID));
        assert_eq!(
            host.status(ID).unwrap().host,
            HostState::Failed {
                reason: FailReason::Changed
            }
        );
        let saved = k.saved_entry();
        assert_eq!(saved.state, EntryState::NeedsConsent, "{rel}");
        assert!(!saved.enabled && saved.granted.is_empty());
        assert_eq!(saved.manifest_hash, consent_hash(&dir));
        assert!(!k.plugins.is_enabled(ID));
        assert_eq!(link.changes(), 1);
    }
}

#[test]
fn files_a_plugin_writes_into_its_own_folder_change_nothing() {
    let s = Supervised::new("echo");
    s.start();
    assert!(s.reaches(HostState::Running));
    let dir = plugin_dir(&s.k.data, ID);
    fs::write(dir.join("settings.ini"), b"a=1").unwrap();
    fs::create_dir_all(dir.join("logs")).unwrap();
    fs::write(dir.join("logs/run.log"), b"started").unwrap();

    s.host.stop_plugin(ID);
    s.start();
    assert!(s.reaches(HostState::Running));
    let e = s.plugins.snapshot().entry(ID).unwrap().clone();
    assert_eq!(e.state, EntryState::Ready);
    assert!(e.enabled);
}

#[test]
fn a_run_holds_its_code_until_it_stops_and_an_update_then_moves_the_folder() {
    let s = Supervised::new("echo");
    s.start();
    assert!(s.reaches(HostState::Running));
    let dir = plugin_dir(&s.k.data, ID);
    let exe = dir.join("bin/tool.exe");
    assert!(!writable(&exe));
    assert!(fs::rename(&exe, dir.join("bin/moved.exe")).is_err());
    assert!(fs::remove_file(&exe).is_err());
    assert!(!writable(&dir.join("plugin.json")));
    // Reading the folder meanwhile, as an enable or an update does, still works.
    assert!(check_folder(&dir, Some(ID)).is_ok());
    // Windows refuses to move the plugin folder while the run holds files inside it.
    assert!(fs::rename(&dir, s.k.data.join("moved-plugin")).is_err());

    s.host.stop_plugin(ID);
    assert!(writable(&exe));
    let token = s.k.inspect_into(&s.plugins, &native("1.1.0", &[]));
    let done = update(&s.k.data, &s.plugins, &token).unwrap();
    assert_eq!(done.row.entry.version, "1.1.0");
    assert_eq!(done.row.entry.state, EntryState::NeedsConsent);
    assert_eq!(done.row.entry.manifest_hash, consent_hash(&dir));
}

#[test]
fn a_plugins_folder_reached_through_a_junction_starts_from_the_resolved_path() {
    let k = native_kit_asking("echo", &[]);
    k.enable(&[]);
    let linked = k.data.with_file_name("linked-appdata");
    let made = std::process::Command::new("cmd")
        .args(["/c", "mklink", "/J"])
        .arg(&linked)
        .arg(&k.data)
        .output()
        .is_ok_and(|o| o.status.success());
    assert!(made);
    let host = NativeHost::new(linked.clone(), Arc::new(RecordingLink::default()));
    let (spec, hold) = host.prepare(&k.plugins, ID).unwrap();
    assert!(!spec.exe.starts_with(&linked), "{}", spec.exe.display());
    assert!(!spec.plugin_dir.starts_with(&linked));
    let real = fs::canonicalize(plugin_dir(&k.data, ID)).unwrap();
    assert_eq!(fs::canonicalize(&spec.plugin_dir).unwrap(), real);
    assert_eq!(
        fs::canonicalize(&spec.exe).unwrap(),
        real.join("bin").join("tool.exe")
    );
    drop(hold);

    host.start(&k.plugins, ID).unwrap();
    assert!(host.is_running(ID));
    host.shutdown_all();
    let _ = fs::remove_dir(&linked);
}

#[test]
fn a_stop_before_the_launch_leaves_the_hold_to_the_start() {
    let k = native_kit_asking("echo", &[]);
    let host = NativeHost::new(k.data.clone(), Arc::new(RecordingLink::default()));
    let dir = plugin_dir(&k.data, ID);
    let exe = dir.join("bin/tool.exe");
    let run = host.reserve(ID).unwrap();
    let (_, _, hold) = check_folder_held(&dir, Some(ID)).unwrap();
    assert!(host.hold_code(ID, &run, hold));
    host.stop_plugin(ID);
    assert!(
        !writable(&exe),
        "the start still holds the files it may launch"
    );
    run.release_code();
    assert!(writable(&exe));
}

#[test]
fn a_crashed_run_lets_go_of_its_code() {
    let s = Supervised::new("crash");
    s.start();
    assert!(s.reaches(HostState::Restarting { retry_in_ms: 1000 }));
    let exe = plugin_dir(&s.k.data, ID).join("bin/tool.exe");
    assert!(eventually(|| writable(&exe)));
}
