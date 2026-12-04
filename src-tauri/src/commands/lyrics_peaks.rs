/*
 * The lyrics tuner's waveform: one decode of a track into dense min/max peaks, returned as raw bytes
 * rather than JSON objects. The wire is an f64 LE duration in seconds, a u32 LE count, then count
 * pairs of (i8 min, i8 max) scaled by 127. A newer request supersedes an older one through a
 * generation counter the decode loop reads per packet, so flipping tracks never stacks decodes.
 */

// -- Library Imports --
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

use rusqlite::{params, OptionalExtension};
use tauri::ipc::Response;
use tauri::{AppHandle, Manager};

// -- Local Imports --
use crate::adhoc::is_ad_hoc;
use crate::audio::{downmix_mono, Decoder, Peak, PeakAccumulator};
use crate::paths::relative_under;
use crate::scan::root_reachable;
use crate::state::AppState;

/// Buckets per second of audio.
const BUCKETS_PER_SEC: f64 = 200.0;
/// The most buckets a file yields; a longer one comes out coarser.
const MAX_BUCKETS: usize = 240_000;
const HEADER_LEN: usize = 12;

/// The peaks of a track's audio for the lyrics tuner, as the wire described in the file header. An
/// unreadable, offline or missing file rejects; a request superseded by a newer one resolves to an
/// empty body.
#[tauri::command]
pub async fn lyrics_peaks(track_id: i64, app: AppHandle) -> Result<Response, String> {
    let mine = app
        .state::<AppState>()
        .lyrics_peaks_gen
        .fetch_add(1, Ordering::SeqCst)
        + 1;
    let bytes =
        tauri::async_runtime::spawn_blocking(move || {
            let state = app.state::<AppState>();
            let path = audio_path(&state, track_id)?;
            let superseded = || state.lyrics_peaks_gen.load(Ordering::SeqCst) != mine;
            let mut decoder = Decoder::open(&path).map_err(|e| e.to_string())?;
            let spec = decoder.spec();
            let total = decoder.total_frames();
            let duration = decoder.duration_secs();
            let chunks = std::iter::from_fn(|| {
                decoder
                    .next_packet()
                    .map(|chunk| downmix_mono(&chunk.samples, chunk.spec.channels))
            });
            let found = reduce_stream(chunks, spec.sample_rate, total, &superseded);
            Ok::<_, String>(found.map(|(frames, peaks)| {
                pack(duration_secs(duration, frames, spec.sample_rate), &peaks)
            }))
        })
        .await
        .map_err(|_| "waveform task failed to run".to_string())??;
    Ok(Response::new(bytes.unwrap_or_default()))
}

// The audio file of a library or ad-hoc track; the index lock is held only for the row read.
fn audio_path(state: &AppState, track_id: i64) -> Result<PathBuf, String> {
    if is_ad_hoc(track_id) {
        return state
            .ad_hoc
            .lock()
            .map_err(|_| "player is unavailable".to_string())?
            .get(&track_id)
            .and_then(|track| track.path.clone())
            .ok_or_else(|| "the file is not available".to_string());
    }
    let row = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "index is unavailable".to_string())?;
        conn.query_row(
            "SELECT r.path, COALESCE(t.display_path, t.source_path), t.missing_at IS NOT NULL
             FROM tracks t JOIN roots r ON r.id = t.root_id WHERE t.id = ?1",
            params![track_id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, bool>(2)?,
                ))
            },
        )
        .optional()
        .map_err(|e| e.to_string())?
    };
    let (root, path, missing) = row.ok_or_else(|| "the track is not in the library".to_string())?;
    let root = PathBuf::from(root);
    if missing || !root_reachable(&root) {
        return Err("the file is not available".to_string());
    }
    let rel = relative_under(Path::new(&path), &root)
        .filter(|r| !r.as_os_str().is_empty())
        .ok_or_else(|| "the file is not available".to_string())?;
    Ok(root.join(rel))
}

/// Folds mono chunks into peaks at `BUCKETS_PER_SEC`, capped at `MAX_BUCKETS`, checking `superseded`
/// before each chunk. Returns the frames seen with the peaks, or None when superseded. A known
/// `total` sizes the buckets up front; without one the frames fold at a fixed width and the result
/// is merged down if it passes the cap.
fn reduce_stream(
    chunks: impl Iterator<Item = Vec<f32>>,
    sample_rate: u32,
    total: Option<u64>,
    superseded: &dyn Fn() -> bool,
) -> Option<(u64, Vec<Peak>)> {
    let rate = sample_rate.max(1) as f64;
    let mut frames = 0u64;
    match total {
        Some(total) => {
            let wanted = (total as f64 / rate * BUCKETS_PER_SEC).ceil() as usize;
            let mut acc = PeakAccumulator::new(wanted.clamp(1, MAX_BUCKETS), Some(total));
            for mono in chunks {
                if superseded() {
                    return None;
                }
                frames += mono.len() as u64;
                mono.iter().for_each(|&v| acc.push_mono(v));
            }
            Some((frames, acc.finish()))
        }
        None => {
            let width = ((rate / BUCKETS_PER_SEC).round() as u64).max(1);
            let mut peaks: Vec<Peak> = Vec::new();
            let mut live: Option<Peak> = None;
            for mono in chunks {
                if superseded() {
                    return None;
                }
                for &v in &mono {
                    let cur = live.get_or_insert(Peak { min: v, max: v });
                    cur.min = cur.min.min(v);
                    cur.max = cur.max.max(v);
                    frames += 1;
                    if frames.is_multiple_of(width) {
                        peaks.extend(live.take());
                    }
                }
            }
            peaks.extend(live);
            Some((frames, merge_to_cap(peaks)))
        }
    }
}

// Merges runs of neighbours so the count fits `MAX_BUCKETS`.
fn merge_to_cap(peaks: Vec<Peak>) -> Vec<Peak> {
    if peaks.len() <= MAX_BUCKETS {
        return peaks;
    }
    let n = peaks.len();
    (0..MAX_BUCKETS)
        .map(|b| {
            let run = &peaks[b * n / MAX_BUCKETS..(b + 1) * n / MAX_BUCKETS];
            run.iter().fold(run[0], |acc, p| Peak {
                min: acc.min.min(p.min),
                max: acc.max.max(p.max),
            })
        })
        .collect()
}

// The container duration, else the frames seen over the sample rate.
fn duration_secs(stated: Option<f64>, frames: u64, sample_rate: u32) -> f64 {
    stated.unwrap_or(if sample_rate > 0 {
        frames as f64 / sample_rate as f64
    } else {
        0.0
    })
}

fn quantize(v: f32) -> i8 {
    (v.clamp(-1.0, 1.0) * 127.0).round() as i8
}

/// The wire bytes for `peaks` over a file of `duration_secs`.
fn pack(duration_secs: f64, peaks: &[Peak]) -> Vec<u8> {
    let mut out = Vec::with_capacity(HEADER_LEN + peaks.len() * 2);
    out.extend_from_slice(&duration_secs.to_le_bytes());
    out.extend_from_slice(&(peaks.len() as u32).to_le_bytes());
    for p in peaks {
        out.push(quantize(p.min) as u8);
        out.push(quantize(p.max) as u8);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    fn peak(min: f32, max: f32) -> Peak {
        Peak { min, max }
    }

    #[test]
    fn pack_writes_header_then_pairs() {
        let bytes = pack(12.5, &[peak(-1.0, 1.0), peak(-0.5, 0.25)]);
        assert_eq!(bytes.len(), HEADER_LEN + 4);
        assert_eq!(f64::from_le_bytes(bytes[0..8].try_into().unwrap()), 12.5);
        assert_eq!(u32::from_le_bytes(bytes[8..12].try_into().unwrap()), 2);
        let pairs: Vec<i8> = bytes[12..].iter().map(|&b| b as i8).collect();
        assert_eq!(pairs, vec![-127, 127, -64, 32]);
    }

    #[test]
    fn quantize_clamps_out_of_range() {
        assert_eq!(quantize(3.0), 127);
        assert_eq!(quantize(-3.0), -127);
        assert_eq!(quantize(0.0), 0);
    }

    #[test]
    fn known_total_yields_dense_buckets() {
        let chunks = (0..4).map(|_| vec![0.5f32; 1000]);
        let (frames, peaks) = reduce_stream(chunks, 1000, Some(4000), &|| false).unwrap();
        assert_eq!(frames, 4000);
        assert_eq!(peaks.len(), 800);
        assert!(peaks.iter().all(|p| p.max == 0.5));
    }

    #[test]
    fn known_total_caps_long_files() {
        let secs = (MAX_BUCKETS as f64 / BUCKETS_PER_SEC) as u64 + 100;
        let chunks = std::iter::once(vec![0.1f32; 10]);
        let (_, peaks) = reduce_stream(chunks, 1, Some(secs), &|| false).unwrap();
        assert_eq!(peaks.len(), MAX_BUCKETS);
    }

    #[test]
    fn unknown_total_still_counts_frames_and_buckets() {
        let chunks = (0..3).map(|_| vec![0.25f32; 1000]);
        let (frames, peaks) = reduce_stream(chunks, 1000, None, &|| false).unwrap();
        assert_eq!(frames, 3000);
        assert_eq!(peaks.len(), 600);
    }

    #[test]
    fn unknown_total_merges_down_to_the_cap() {
        let merged = merge_to_cap(vec![peak(-0.5, 0.5); MAX_BUCKETS * 2]);
        assert_eq!(merged.len(), MAX_BUCKETS);
        assert_eq!(merged[0], peak(-0.5, 0.5));
    }

    #[test]
    fn merge_keeps_a_run_that_never_crosses_zero() {
        let merged = merge_to_cap(vec![peak(0.2, 0.5); MAX_BUCKETS * 2]);
        assert_eq!(merged[0].min, 0.2);
        assert_eq!(merged[0].max, 0.5);
    }

    #[test]
    fn duration_prefers_the_stated_value_then_frames() {
        assert_eq!(duration_secs(Some(9.0), 100, 50), 9.0);
        assert_eq!(duration_secs(None, 100, 50), 2.0);
        assert_eq!(duration_secs(None, 100, 0), 0.0);
    }

    #[test]
    fn a_superseded_request_stops_before_reading_on() {
        let pulled = Cell::new(0);
        let chunks = std::iter::repeat_with(|| {
            pulled.set(pulled.get() + 1);
            vec![0.1f32; 100]
        })
        .take(50);
        let flagged = || pulled.get() >= 3;
        assert!(reduce_stream(chunks, 1000, Some(5000), &flagged).is_none());
        assert_eq!(pulled.get(), 3);
    }
}
