// The native consent hash: what it covers, what it ignores, and what its hold refuses.

// -- Library Imports --
use std::io::Read;
use std::time::Instant;

// -- Local Imports --
use super::*;
use crate::plugins::stage::Temp;

/// A native plugin folder: a manifest, an exe, a library beside it and a data file.
fn plugin(t: &Temp) -> PathBuf {
    let dir = t.0.join("plugin");
    fs::create_dir_all(dir.join("bin")).unwrap();
    fs::write(dir.join("plugin.json"), b"{\"id\":\"demo\"}").unwrap();
    fs::write(dir.join("bin/tool.exe"), b"MZ tool").unwrap();
    fs::write(dir.join("bin/Helper.DLL"), b"MZ helper").unwrap();
    fs::write(dir.join("settings.ini"), b"a=1").unwrap();
    dir
}

fn held(dir: &Path) -> (String, CodeHold) {
    let manifest = open_held(&dir.join("plugin.json")).unwrap();
    let mut bytes = Vec::new();
    (&manifest).read_to_end(&mut bytes).unwrap();
    consent_hash(dir, manifest, &bytes).unwrap()
}

fn hash(dir: &Path) -> String {
    held(dir).0
}

#[test]
fn code_is_matched_by_its_name_ending_without_case() {
    for rel in [
        "tool.exe",
        "bin/Helper.DLL",
        "a/b/c.Dll",
        "x.EXE",
        "bin/tool.exe.manifest",
        "tool.exe.config",
        "lib.DLL.Config",
    ] {
        assert!(is_code(rel), "{rel}");
    }
    for rel in [
        "plugin.json",
        "exe",
        "bin/tool.exe.txt",
        "lib.dl",
        "notes.log",
        ".dll/readme",
        "nlog.config",
        "app.config",
        "settings.local",
    ] {
        assert!(!is_code(rel), "{rel}");
    }
}

#[test]
fn the_hash_follows_the_manifest_and_the_code_and_nothing_else() {
    let t = Temp::new("code-digest");
    let dir = plugin(&t);
    let first = hash(&dir);
    assert_eq!(first, hash(&dir));

    // Data and logs a plugin keeps in its own folder change nothing.
    fs::write(dir.join("settings.ini"), b"a=2").unwrap();
    fs::create_dir_all(dir.join("logs")).unwrap();
    fs::write(dir.join("logs/run.log"), b"started").unwrap();
    assert_eq!(first, hash(&dir));

    for (rel, changed) in [
        ("bin/tool.exe", &b"MZ swapped"[..]),
        ("bin/Helper.DLL", b"MZ evil"),
        ("plugin.json", b"{\"id\":\"other\"}"),
    ] {
        let before = fs::read(dir.join(rel)).unwrap();
        fs::write(dir.join(rel), changed).unwrap();
        assert_ne!(first, hash(&dir), "{rel}");
        fs::write(dir.join(rel), before).unwrap();
        assert_eq!(first, hash(&dir), "{rel}");
    }

    // A library added anywhere in the tree, or a renamed one, counts.
    fs::create_dir_all(dir.join("plugins")).unwrap();
    fs::write(dir.join("plugins/extra.dll"), b"MZ").unwrap();
    assert_ne!(first, hash(&dir));
    fs::remove_file(dir.join("plugins/extra.dll")).unwrap();
    fs::rename(dir.join("bin/Helper.DLL"), dir.join("bin/helper2.dll")).unwrap();
    assert_ne!(first, hash(&dir));
}

#[test]
fn the_native_hash_is_never_the_manifest_hash() {
    let t = Temp::new("code-digest");
    let dir = t.0.join("bare");
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("plugin.json"), b"{}").unwrap();
    assert_ne!(hash(&dir), blake3::hash(b"{}").to_hex().to_string());
}

/// A directory junction at `link`, which needs no privilege.
#[cfg(windows)]
fn junction(link: &Path, target: &Path) {
    let made = std::process::Command::new("cmd")
        .args(["/c", "mklink", "/J"])
        .arg(link)
        .arg(target)
        .output()
        .is_ok_and(|o| o.status.success());
    assert!(made);
}

#[cfg(windows)]
#[test]
fn a_link_in_the_tree_is_refused() {
    let t = Temp::new("code-digest");
    let dir = plugin(&t);
    let outside = t.0.join("outside");
    fs::create_dir_all(&outside).unwrap();
    junction(&dir.join("bin").join("more"), &outside);
    let manifest = open_held(&dir.join("plugin.json")).unwrap();
    let err = consent_hash(&dir, manifest, b"{}").unwrap_err();
    assert!(err.to_string().contains("bin/more"), "{err}");
}

#[cfg(windows)]
#[test]
fn held_files_can_be_read_but_not_written_renamed_or_deleted() {
    let t = Temp::new("code-digest");
    let dir = plugin(&t);
    let (_, hold) = held(&dir);
    assert_eq!(hold.len(), 3);
    for rel in ["plugin.json", "bin/tool.exe", "bin/Helper.DLL"] {
        let path = dir.join(rel);
        assert!(fs::read(&path).is_ok(), "{rel}");
        assert!(
            fs::OpenOptions::new().write(true).open(&path).is_err(),
            "{rel}"
        );
        assert!(fs::rename(&path, dir.join("moved")).is_err(), "{rel}");
        assert!(fs::remove_file(&path).is_err(), "{rel}");
    }
    // Files outside the hash stay the plugin's to write.
    fs::write(dir.join("settings.ini"), b"a=3").unwrap();
    // Windows refuses to move a folder while a file inside it is open.
    let moved = t.0.join("moved-plugin");
    assert!(fs::rename(&dir, &moved).is_err());

    drop(hold);
    fs::write(dir.join("bin/tool.exe"), b"MZ next").unwrap();
    fs::rename(&dir, &moved).unwrap();
}

#[cfg(windows)]
#[test]
fn a_folder_swapped_for_a_junction_after_the_walk_is_refused() {
    let t = Temp::new("code-digest");
    let dir = plugin(&t);
    let files = walk(&dir, &mut |_, _| Ok(())).unwrap();
    // An outside copy of `bin` with other bytes takes its place between the walk and the hold.
    let outside = t.0.join("outside");
    fs::create_dir_all(&outside).unwrap();
    fs::write(outside.join("tool.exe"), b"MZ evil").unwrap();
    fs::write(outside.join("Helper.DLL"), b"MZ evil").unwrap();
    fs::rename(dir.join("bin"), t.0.join("real-bin")).unwrap();
    junction(&dir.join("bin"), &outside);
    let manifest = open_held(&dir.join("plugin.json")).unwrap();
    let err = hash_held(&dir, manifest, b"{}", &files).unwrap_err();
    assert!(err.to_string().contains("'bin'"), "{err}");
}

#[cfg(windows)]
#[test]
fn a_plugin_root_that_is_a_junction_is_refused() {
    let t = Temp::new("code-digest");
    let dir = plugin(&t);
    let link = t.0.join("linked");
    junction(&link, &dir);
    let manifest = open_held(&link.join("plugin.json")).unwrap();
    assert!(consent_hash(&link, manifest, b"{}").is_err());
}

#[test]
fn a_swapped_side_by_side_manifest_or_config_changes_the_hash() {
    let t = Temp::new("code-digest");
    let dir = plugin(&t);
    fs::write(dir.join("bin/tool.exe.manifest"), b"<assembly/>").unwrap();
    fs::write(dir.join("bin/tool.exe.Config"), b"<configuration/>").unwrap();
    let first = hash(&dir);
    assert_eq!(held(&dir).1.len(), 5);
    for rel in ["bin/tool.exe.manifest", "bin/tool.exe.Config"] {
        let before = fs::read(dir.join(rel)).unwrap();
        fs::write(dir.join(rel), b"<evil/>").unwrap();
        assert_ne!(first, hash(&dir), "{rel}");
        fs::write(dir.join(rel), before).unwrap();
    }
    assert_eq!(first, hash(&dir));
}

#[test]
fn a_plugin_s_own_config_and_local_files_change_nothing() {
    let t = Temp::new("code-digest");
    let dir = plugin(&t);
    let first = hash(&dir);
    fs::write(dir.join("nlog.config"), b"<nlog/>").unwrap();
    fs::write(dir.join("bin/settings.local"), b"a=1").unwrap();
    fs::create_dir_all(dir.join("cache.local")).unwrap();
    assert_eq!(first, hash(&dir));
    fs::write(dir.join("nlog.config"), b"<nlog level=\"debug\"/>").unwrap();
    assert_eq!(first, hash(&dir));
}

#[test]
fn a_dot_local_file_or_folder_is_refused() {
    for (rel, folder) in [("bin/tool.exe.local", false), ("bin/tool.exe.LOCAL", true)] {
        let t = Temp::new("code-digest");
        let dir = plugin(&t);
        if folder {
            fs::create_dir_all(dir.join(rel)).unwrap();
        } else {
            fs::write(dir.join(rel), b"").unwrap();
        }
        let manifest = open_held(&dir.join("plugin.json")).unwrap();
        let err = consent_hash(&dir, manifest, b"{}").unwrap_err();
        assert!(err.to_string().contains("redirect"), "{rel}: {err}");
    }
}

/// The build key's walk: every plain file, sorted by its relative path.
#[test]
fn the_walk_lists_every_file_in_sorted_path_order() {
    let t = Temp::new("code-digest");
    let dir = plugin(&t);
    fs::create_dir_all(dir.join("a/b")).unwrap();
    fs::write(dir.join("a/b/z.txt"), b"z").unwrap();
    let rels: Vec<String> = walk(&dir, &mut |_, _| Ok(()))
        .unwrap()
        .into_iter()
        .map(|(rel, _)| rel)
        .collect();
    assert_eq!(
        rels,
        [
            "a/b/z.txt",
            "bin/Helper.DLL",
            "bin/tool.exe",
            "plugin.json",
            "settings.ini"
        ]
    );
}

/// Hashes a 50 MB executable through the hold and prints the time. Run on its own with
/// `cargo test code_digest -- --ignored --nocapture`.
#[test]
#[ignore]
fn time_one_hash_of_a_typical_executable() {
    let t = Temp::new("code-digest");
    let dir = plugin(&t);
    let big: Vec<u8> = (0..50u32 * 1024 * 1024).map(|n| (n % 251) as u8).collect();
    fs::write(dir.join("bin/tool.exe"), &big).unwrap();
    let started = Instant::now();
    let (_, hold) = held(&dir);
    eprintln!("consent hash of 50 MiB: {:?}", started.elapsed());
    assert_eq!(hold.len(), 3);
}
