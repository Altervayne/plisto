use super::scenarios::{Ctx, Scenario};
use super::*;
use crate::file_writes::container::flac::tests::with_flac;
use crate::file_writes::container::mp3::tests::with_mp3;
use crate::file_writes::container::mp4::tests::with_m4a;
use crate::file_writes::container::pace::Pace;
use crate::file_writes::container::riff::tests::with_wav;
use crate::file_writes::verify::tests::{source_bytes, ToyRiff};
use crate::file_writes::verify::Walk;
use std::fs::File;
use std::sync::atomic::AtomicBool;

fn toy_registry() -> Registry {
    Registry::new().with_walker(Format::Wav, Box::new(ToyRiff))
}

#[test]
#[ignore = "reads the files under PLISTO_WRITE_CORPUS and writes outputs to PLISTO_WRITE_CORPUS_OUT"]
fn corpus() {
    let Some(corpus) = Corpus::from_env() else {
        println!("{SKIP_LINE}");
        return;
    };
    let out = OutDir::create().expect("creates the output folder");
    // Format phases add their walker and scenarios here.
    let registry = with_m4a(with_mp3(with_flac(with_wav(Registry::new()))));
    let report = run(&corpus, &registry, &corpus.golden(), &out.path);
    report.print();
    let failed = report.failed();
    out.settle(failed > 0);
    assert_eq!(failed, 0, "{failed} corpus scenarios failed");
}

#[test]
fn an_empty_corpus_reports_zero_files() {
    let root = TempDir::new("empty");
    let out = TempDir::new("empty_out");
    let corpus = Corpus {
        root: root.path.clone(),
        limit: None,
    };
    let report = run(&corpus, &toy_registry(), &Golden::none(), &out.path);
    assert!(report.rows.is_empty());
    assert!(report.counts.iter().all(|(_, n)| *n == 0));
    assert_eq!(report.counts.len(), 5);
}

#[test]
fn a_registered_walker_runs_every_scenario_and_no_walker_skips() {
    let root = TempDir::new("toy");
    let out = TempDir::new("toy_out");
    for folder in ["wav", "flac", REFUSE] {
        fs::create_dir_all(root.path.join(folder)).unwrap();
    }
    fs::write(root.path.join("wav/a.wav"), source_bytes()).unwrap();
    fs::write(root.path.join("flac/b.flac"), b"fLaC").unwrap();
    fs::write(root.path.join("refuse/bad.wav"), b"not a toy at all").unwrap();
    fs::write(root.path.join("wav/notes.txt"), b"ignored").unwrap();
    let corpus = Corpus {
        root: root.path.clone(),
        limit: None,
    };
    let report = run(&corpus, &toy_registry(), &Golden::none(), &out.path);
    assert_eq!(
        report.failed(),
        0,
        "{:?}",
        report
            .rows
            .iter()
            .map(|r| r.outcome.detail())
            .collect::<Vec<_>>()
    );
    let find = |file: &str, scenario: &str| {
        report
            .rows
            .iter()
            .find(|r| r.file == file && r.scenario == scenario)
            .map(|r| r.outcome.clone())
    };
    assert_eq!(find("a.wav", "walk"), Some(Outcome::Passed));
    assert_eq!(find("a.wav", "no-op write"), Some(Outcome::Passed));
    assert_eq!(find("a.wav", "fuzz"), Some(Outcome::Passed));
    assert_eq!(find("bad.wav", "refused"), Some(Outcome::Passed));
    assert!(matches!(find("b.flac", "walk"), Some(Outcome::Skipped(_))));
    assert_eq!(report.rows.len(), 3 + 3 + 1);
}

#[test]
fn a_file_that_must_be_refused_but_walks_fails() {
    let root = TempDir::new("walks");
    let out = TempDir::new("walks_out");
    fs::create_dir_all(root.path.join(REFUSE)).unwrap();
    fs::write(root.path.join("refuse/fine.wav"), source_bytes()).unwrap();
    let corpus = Corpus {
        root: root.path.clone(),
        limit: None,
    };
    let report = run(&corpus, &toy_registry(), &Golden::none(), &out.path);
    assert_eq!(report.failed(), 1);
}

#[test]
fn the_limit_caps_files_per_folder() {
    let root = TempDir::new("limit");
    fs::create_dir_all(root.path.join("wav")).unwrap();
    for name in ["a.wav", "b.wav", "c.wav"] {
        fs::write(root.path.join("wav").join(name), b"x").unwrap();
    }
    let corpus = Corpus {
        root: root.path.clone(),
        limit: Some(2),
    };
    assert_eq!(corpus.files("wav").len(), 2);
}

#[test]
fn golden_blesses_once_then_catches_a_change() {
    let root = TempDir::new("golden");
    let bytes = source_bytes();
    let path = root.path.join("a.wav");
    fs::write(&path, &bytes).unwrap();
    let flag = AtomicBool::new(false);
    let never = || false;
    let layout = ToyRiff
        .walk(
            &mut File::open(&path).unwrap(),
            &mut Pace::new(&flag, &never),
        )
        .unwrap();
    let dir = root.path.join(".golden");
    assert!(matches!(
        Golden::at(dir.clone(), false).check("wav", "a.wav", &layout),
        Outcome::Skipped(_)
    ));
    assert_eq!(
        Golden::at(dir.clone(), true).check("wav", "a.wav", &layout),
        Outcome::Passed
    );
    assert_eq!(
        Golden::at(dir.clone(), false).check("wav", "a.wav", &layout),
        Outcome::Passed
    );
    let mut other = layout.clone();
    other.units.pop();
    assert!(matches!(
        Golden::at(dir, false).check("wav", "a.wav", &other),
        Outcome::Failed(_)
    ));
}

#[test]
fn a_registered_scenario_runs_beside_the_built_in_ones() {
    fn custom(ctx: &Ctx) -> Outcome {
        match ctx.walker.is_some() {
            true => Outcome::Passed,
            false => Outcome::Failed("no walker".to_string()),
        }
    }
    let root = TempDir::new("custom");
    let out = TempDir::new("custom_out");
    fs::create_dir_all(root.path.join("wav")).unwrap();
    fs::write(root.path.join("wav/a.wav"), source_bytes()).unwrap();
    let registry = toy_registry().with_scenario(Scenario {
        name: "custom",
        kind: Kind::Format,
        dry_run: false,
        run: custom,
    });
    let corpus = Corpus {
        root: root.path.clone(),
        limit: None,
    };
    let report = run(&corpus, &registry, &Golden::none(), &out.path);
    let row = report.rows.iter().find(|r| r.scenario == "custom").unwrap();
    assert_eq!(row.outcome, Outcome::Passed);
}
