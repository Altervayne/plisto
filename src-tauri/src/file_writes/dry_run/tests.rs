use super::*;
use crate::file_writes::container::flac::tests::with_flac;
use crate::file_writes::container::mp3::tests::with_mp3;
use crate::file_writes::container::mp4::tests::with_m4a;
use crate::file_writes::container::riff::tests::with_wav;
use crate::file_writes::corpus::TempDir;
use crate::file_writes::verify::tests::{source_bytes, ToyRiff};

fn toy_registry() -> Registry {
    Registry::new().with_walker(Format::Wav, Box::new(ToyRiff))
}

#[test]
#[ignore = "copies files from PLISTO_DRYRUN_LIBRARY to PLISTO_DRYRUN_SCRATCH and writes the copies"]
fn dry_run() {
    let Some(plan) = Plan::from_env() else {
        println!(
            "dry run skipped: PLISTO_DRYRUN_LIBRARY and PLISTO_DRYRUN_SCRATCH are not both set"
        );
        return;
    };
    // Format phases add their walker and scenarios here.
    let registry = with_m4a(with_mp3(with_flac(with_wav(Registry::new()))));
    let summary = run(&plan, &registry).expect("the dry run starts");
    println!(
        "dry run: {summary:?}; report at {}",
        plan.scratch.join(REPORT).display()
    );
    assert_eq!(summary.failed, 0, "{} copies failed", summary.failed);
}

#[test]
fn folders_inside_each_other_or_the_repo_are_refused() {
    let lib = TempDir::new("dry_lib");
    let inside = lib.path.join("scratch");
    assert!(check_folders(&lib.path, &inside)
        .unwrap_err()
        .contains("inside the library"));
    let outer = TempDir::new("dry_outer");
    let nested_lib = outer.path.join("library");
    fs::create_dir_all(&nested_lib).unwrap();
    assert!(check_folders(&nested_lib, &outer.path)
        .unwrap_err()
        .contains("inside the scratch"));
    let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("scratch-of-the-dry-run");
    assert!(check_folders(&lib.path, &repo)
        .unwrap_err()
        .contains("repository"));
    assert!(!repo.exists());
    let dotted = lib.path.join("..").join("elsewhere");
    assert!(check_folders(&lib.path, &dotted)
        .unwrap_err()
        .contains(".."));
}

#[test]
fn a_non_empty_scratch_needs_the_marker() {
    let lib = TempDir::new("dry_lib2");
    let scratch = TempDir::new("dry_scratch2");
    assert!(check_folders(&lib.path, &scratch.path).is_ok());
    fs::write(scratch.path.join("keep.txt"), b"x").unwrap();
    assert!(check_folders(&lib.path, &scratch.path)
        .unwrap_err()
        .contains("marker"));
    fs::write(scratch.path.join(MARKER), b"").unwrap();
    assert!(check_folders(&lib.path, &scratch.path).is_ok());
}

#[test]
fn the_run_works_on_copies_and_leaves_the_library_alone() {
    let lib = TempDir::new("dry_lib3");
    let scratch = TempDir::new("dry_scratch3");
    fs::create_dir_all(lib.path.join("album")).unwrap();
    for name in ["a.wav", "b.wav", "c.wav"] {
        fs::write(lib.path.join("album").join(name), source_bytes()).unwrap();
    }
    fs::write(lib.path.join("album/cover.jpg"), b"x").unwrap();
    let before: Vec<_> = audio_files(&lib.path, None)
        .iter()
        .map(|p| (p.clone(), fs::read(p).unwrap()))
        .collect();
    let plan = Plan {
        library: lib.path.clone(),
        scratch: scratch.path.clone(),
        limit: None,
        every: 1,
    };
    let summary = run(&plan, &toy_registry()).unwrap();
    assert_eq!((summary.files, summary.failed), (3, 0));
    for (path, bytes) in &before {
        assert_eq!(&fs::read(path).unwrap(), bytes);
    }
    assert!(
        audio_files(&scratch.path.join("wav"), None).is_empty(),
        "copies are deleted on a pass"
    );
    let report = fs::read_to_string(scratch.path.join(REPORT)).unwrap();
    assert_eq!(report.lines().count(), 6);
    assert!(report.contains("\"scenario\":\"no-op write\""));
    let again = run(
        &Plan {
            every: 2,
            limit: Some(1),
            ..plan
        },
        &toy_registry(),
    )
    .unwrap();
    assert_eq!(again.files, 1, "a scratch folder with its marker is reused");
}

#[test]
fn a_failing_copy_stays_and_is_reported_with_its_source() {
    let lib = TempDir::new("dry_lib4");
    let scratch = TempDir::new("dry_scratch4");
    fs::write(lib.path.join("broken.wav"), b"not a toy at all").unwrap();
    let plan = Plan {
        library: lib.path.clone(),
        scratch: scratch.path.clone(),
        limit: None,
        every: 1,
    };
    let summary = run(&plan, &toy_registry()).unwrap();
    assert_eq!(summary.failed, 1);
    assert_eq!(audio_files(&scratch.path.join("wav"), None).len(), 1);
    let report = fs::read_to_string(scratch.path.join(REPORT)).unwrap();
    assert!(report.contains("broken.wav") && report.contains("FAIL"));
}

#[test]
fn a_walkerless_run_skips_and_passes() {
    let lib = TempDir::new("dry_lib5");
    let scratch = TempDir::new("dry_scratch5");
    fs::write(lib.path.join("a.flac"), b"fLaC").unwrap();
    let plan = Plan {
        library: lib.path.clone(),
        scratch: scratch.path.clone(),
        limit: None,
        every: 1,
    };
    let summary = run(&plan, &Registry::new()).unwrap();
    assert_eq!((summary.files, summary.failed, summary.skipped), (1, 0, 2));
}
