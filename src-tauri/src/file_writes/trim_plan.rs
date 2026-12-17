/*
 * What a trim in place will write, read before the confirm so the user sees it: the frames it keeps,
 * the markers it moves, whether loudness tags go, or why the file cannot be trimmed. Each format
 * answers from its own writer's plan, so the confirm and the trim can never disagree. An Opus trim
 * keeps the job's frames and touches nothing else.
 */

// -- Library Imports --
use std::fs::File;
use std::path::Path;
use std::sync::atomic::AtomicBool;

// -- Local Imports --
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
    if Format::from_source(source) != Some(Format::Wav) {
        return Ok(unchanged);
    }
    let mut file = File::open(source).map_err(|e| TrimFailure::of_io(&e))?;
    // Planning reads chunk headers and the small chunks only; it holds no lock to yield.
    let (no_yield, never) = (AtomicBool::new(false), || false);
    let mut pace = Pace::new(&no_yield, &never);
    let refused = |refusal| {
        Ok(TrimPlan {
            refusal: Some(refusal),
            ..unchanged.clone()
        })
    };
    match plan_wav(&mut file, asked.clone(), &mut pace) {
        Ok(wav) => Ok(TrimPlan {
            start_frame: wav.kept.start,
            end_frame: wav.kept.end,
            snapped: wav.kept != asked,
            moved: (wav.kept.start > 0 && wav.markers > 0).then_some(TrimMoved {
                kind: MovedKind::Markers,
                n: wav.markers,
            }),
            loudness_removed: wav.loudness_removed,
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
