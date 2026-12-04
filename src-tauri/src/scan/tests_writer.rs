/*
 * Tests of the scan writer's commit cadence: a transaction never outlives the rows queued for it, so
 * another connection reads and writes between rows instead of waiting out a whole batch.
 */

// -- Library Imports --
use std::fs;
use std::sync::atomic::AtomicU32;
use std::thread::JoinHandle;

use crossbeam_channel::Sender;

// -- Local Imports --
use super::*;
use crate::model::RawTags;

// A unique throwaway directory under the system temp dir, removed on drop.
struct TempDir {
    path: PathBuf,
}

impl TempDir {
    fn new(tag: &str) -> Self {
        static COUNTER: AtomicU32 = AtomicU32::new(0);
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path =
            std::env::temp_dir().join(format!("plisto_writer_{tag}_{}_{n}", std::process::id()));
        fs::create_dir_all(&path).unwrap();
        Self { path }
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

// A database at `dir` with one root, and that root's id.
fn library(dir: &Path) -> (PathBuf, i64) {
    let db_path = dir.join("plisto.sqlite");
    let conn = db::open_db(&db_path).unwrap();
    let root = db::get_or_create_root(&conn, &dir.join("music").to_string_lossy(), 1)
        .unwrap()
        .0;
    (db_path, root)
}

// Runs the writer on its own thread, fed by the returned sender. Dropping the sender ends the drain;
// the handle then yields every batch of ids the writer announced.
fn spawn_writer(db_path: &Path) -> (Sender<Write>, JoinHandle<Vec<Vec<i64>>>) {
    let conn = db::open_db(db_path).unwrap();
    let (tx, rx) = bounded::<Write>(CHANNEL_CAP);
    let handle = std::thread::spawn(move || {
        let issues = Mutex::new(Vec::new());
        let healed = Mutex::new(Vec::new());
        let input = ReconcileInput {
            seen: HashMap::new(),
            failed_dirs: &[],
            scopes: &[],
            issues: &issues,
            healed: &healed,
        };
        let batches = Mutex::new(Vec::new());
        let emit = |e: ScanEmit| {
            if let ScanEmit::Changed(ids) = e {
                batches.lock().unwrap().push(ids);
            }
        };
        let cancel = Arc::new(AtomicBool::new(false));
        writer_loop(conn, rx, input, 1000, cancel, &emit).unwrap();
        batches.into_inner().unwrap()
    });
    (tx, handle)
}

fn track(root: i64, n: usize) -> Write {
    let path = format!("/music/{n}.mp3");
    let rec = normalize_track(&path, 1, 1, 1000, &RawTags::default());
    Write::Track(Box::new(rec), root)
}

fn track_count(conn: &Connection) -> i64 {
    conn.query_row("SELECT COUNT(*) FROM tracks", [], |r| r.get(0))
        .unwrap()
}

// Polls until `count` rows are visible to `conn`, or gives up after a few seconds.
fn wait_for_rows(conn: &Connection, count: i64) -> bool {
    let deadline = Instant::now() + Duration::from_secs(5);
    while Instant::now() < deadline {
        if track_count(conn) == count {
            return true;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    false
}

#[test]
fn a_transaction_closes_at_the_cap_after_the_hold_or_when_nothing_is_queued() {
    let short = Duration::from_millis(1);
    assert!(!commit_due(1, short, false));
    assert!(commit_due(1, short, true));
    assert!(commit_due(WRITE_BATCH, short, false));
    assert!(commit_due(1, WRITE_HOLD, false));
}

#[test]
fn an_idle_writer_has_committed_its_rows_and_holds_no_lock() {
    let dir = TempDir::new("idle");
    let (db_path, root) = library(&dir.path);
    let (tx, writer) = spawn_writer(&db_path);

    tx.send(track(root, 1)).unwrap();
    let other = db::open_db(&db_path).unwrap();
    assert!(
        wait_for_rows(&other, 1),
        "the row lands while the channel is open"
    );
    other.busy_timeout(Duration::ZERO).unwrap();
    db::set_setting(&other, "probe", "1").expect("no write lock is held between rows");

    drop(tx);
    assert_eq!(writer.join().unwrap().concat().len(), 1);
}

#[test]
fn changed_ids_go_out_in_full_batches_then_the_rest() {
    let dir = TempDir::new("batches");
    let (db_path, root) = library(&dir.path);
    let (tx, writer) = spawn_writer(&db_path);

    let total = WRITE_BATCH + 100;
    for n in 0..total {
        tx.send(track(root, n)).unwrap();
    }
    drop(tx);
    let batches = writer.join().unwrap();

    let (last, full) = batches.split_last().unwrap();
    assert!(full.iter().all(|b| b.len() >= WRITE_BATCH));
    assert!(!last.is_empty());
    let mut ids = batches.concat();
    ids.sort_unstable();
    ids.dedup();
    assert_eq!(ids.len(), total);
}

#[test]
fn the_writer_gives_way_while_an_app_write_waits_and_only_for_so_long() {
    let short = Duration::from_millis(1);
    assert!(!give_way(0, short));
    assert!(give_way(1, short));
    assert!(!give_way(1, GIVE_WAY_MAX));
}

/// Feeds the writer for a few seconds, a row per `pace` or as fast as the channel takes them, while a
/// second connection writes a setting the way the write lane does. Returns the slowest setting write.
fn slowest_setting_write(tag: &str, pace: Option<Duration>) -> Duration {
    let dir = TempDir::new(tag);
    let (db_path, root) = library(&dir.path);
    let (tx, writer) = spawn_writer(&db_path);
    let feeder = std::thread::spawn(move || {
        let started = Instant::now();
        let mut n = 0;
        while started.elapsed() < Duration::from_secs(3) {
            tx.send(track(root, n)).unwrap();
            n += 1;
            if let Some(pace) = pace {
                std::thread::sleep(pace);
            }
        }
        n
    });

    let other = db::open_db(&db_path).unwrap();
    let mut slowest = Duration::ZERO;
    let mut writes = 0;
    while !feeder.is_finished() {
        let started = Instant::now();
        {
            let _waiting = db::wait_to_write();
            db::set_setting(&other, "player_resume", &writes.to_string()).unwrap();
        }
        slowest = slowest.max(started.elapsed());
        writes += 1;
        std::thread::sleep(Duration::from_millis(20));
    }
    let rows = feeder.join().unwrap();
    writer.join().unwrap();
    println!("{tag}: {rows} rows, {writes} setting writes, slowest {slowest:?}");
    slowest
}

/// A pass whose readers are slower than the database: the writer idles between rows.
/// Run on demand: cargo test --lib a_setting_write_never_waits_out_a_scan_batch -- --ignored --nocapture
#[test]
#[ignore]
fn a_setting_write_never_waits_out_a_scan_batch() {
    let slowest = slowest_setting_write("paced", Some(Duration::from_millis(2)));
    assert!(slowest < Duration::from_secs(1), "slowest {slowest:?}");
}

/// A pass whose readers outrun the database: the channel never runs dry.
/// Run on demand: cargo test --lib a_setting_write_gets_a_turn_from_a_saturated_writer -- --ignored --nocapture
#[test]
#[ignore]
fn a_setting_write_gets_a_turn_from_a_saturated_writer() {
    let slowest = slowest_setting_write("saturated", None);
    assert!(slowest < Duration::from_secs(1), "slowest {slowest:?}");
}
