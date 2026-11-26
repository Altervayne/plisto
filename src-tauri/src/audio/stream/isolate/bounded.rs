/*
 * A blocking call given a deadline. Opening, resolving or listing a path on storage that stopped
 * answering (a sleeping USB disk, an unreachable share) can hang with no timeout of its own.
 */

// -- Library Imports --
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

/// Runs `f` on a thread of its own and waits up to `wait` for its result. None when it does not
/// answer in time: the thread is left to finish and its result is dropped.
pub fn run_within<T: Send + 'static>(
    wait: Duration,
    f: impl FnOnce() -> T + Send + 'static,
) -> Option<T> {
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        let _ = tx.send(f());
    });
    rx.recv_timeout(wait).ok()
}
