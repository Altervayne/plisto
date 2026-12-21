/*
 * What a trim in place will write, read before the confirm so the user sees it: the frames it keeps,
 * the markers it moves, whether loudness tags go, or why the file cannot be trimmed. Each format
 * answers from its own writer's plan, so the confirm and the trim can never disagree. A FLAC file
 * is answered from its metadata and first frame alone, so a fault deeper in its frames refuses the
 * trim itself. An MP3 file is answered from a walk of its frame headers, an M4A file from its
 * sample table, and its Nero chapters are reported as chapters. An Opus trim keeps the job's frames
 * and touches nothing else.
 */

// -- Library Imports --
use std::fs::File;
use std::path::Path;
use std::sync::atomic::AtomicBool;

// -- Local Imports --
use super::container::flac::trim::preview_trim as preview_flac;
use super::container::mp3::trim::preview_trim as preview_mp3;
use super::container::mp4::trim::preview_trim as preview_m4a;
use super::container::pace::Pace;
use super::container::riff::trim::{plan_trim as plan_wav, TrimError};
use super::trim::TrimFailure;
use crate::dto::{MovedKind, Segment, TrimMoved, TrimPlan, TrimRefusal};
use crate::splice::Format;

/// The plan of trimming the file at `source` to `segment`.
pub fn plan_trim(source: &Path, segment: &Segment) -> Result<TrimPlan, TrimFailure> {
    let asked = segment.start_frame..segment.end_frame;
    let unchanged = TrimPlan {
        start_frame: asked.start,
        end_frame: asked.end,
        snapped: false,
        moved: None,
        loudness_removed: false,
        refusal: None,
    };
    let format = Format::from_source(source);
    if !matches!(
        format,
        Some(Format::Wav | Format::Flac | Format::Mp3 | Format::M4a)
    ) {
        return Ok(unchanged);
    }
    let mut file = File::open(source).map_err(|e| TrimFailure::of_io(&e))?;
    // Planning reads headers and the small chunks or blocks only; it holds no lock to yield.
    let (no_yield, never) = (AtomicBool::new(false), || false);
    let mut pace = Pace::new(&no_yield, &never);
    let refused = |refusal| {
        Ok(TrimPlan {
            refusal: Some(refusal),
            ..unchanged.clone()
        })
    };
    let markers = MovedKind::Markers;
    let planned = match format {
        Some(Format::Flac) => preview_flac(&mut file, asked.clone(), &mut pace)
            .map(|flac| (flac.kept, (markers, flac.markers), flac.loudness_removed)),
        Some(Format::Mp3) => preview_mp3(&mut file, asked.clone(), &mut pace)
            .map(|mp3| (mp3.kept, (markers, mp3.markers), mp3.loudness_removed)),
        Some(Format::M4a) => preview_m4a(&mut file, asked.clone(), &mut pace).map(|m4a| {
            let moved = (MovedKind::Chapters, m4a.chapters);
            (m4a.kept, moved, m4a.loudness_removed)
        }),
        _ => plan_wav(&mut file, asked.clone(), &mut pace)
            .map(|wav| (wav.kept, (markers, wav.markers), wav.loudness_removed)),
    };
    match planned {
        Ok((kept, (kind, n), loudness_removed)) => Ok(TrimPlan {
            start_frame: kept.start,
            end_frame: kept.end,
            snapped: kept != asked,
            moved: (kept.start > 0 && n > 0).then_some(TrimMoved { kind, n }),
            loudness_removed,
            refusal: None,
        }),
        Err(TrimError::Layout(_)) => refused(TrimRefusal::Layout),
        Err(TrimError::PointInCut(_)) => refused(TrimRefusal::PointInCut),
        Err(TrimError::Io(e)) => Err(TrimFailure::of_io(&e)),
        Err(TrimError::Paused(why)) => Err(TrimFailure::Other(format!("{why:?}"))),
    }
}

#[cfg(test)]
mod tests;
