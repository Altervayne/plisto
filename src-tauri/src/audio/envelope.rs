/*
 * Gain shapes over one source, applied per frame on rodio's mixer thread under the sink volume, so
 * the user's volume is never touched. A snippet is a quiet audition of a library file: a level, a
 * fade-in from silence, a tail that reaches silence at its out-point, and a fade to silence the
 * engine can ask for at any time. A ramp carries a track continued from a snippet from the snippet's
 * gain up to unity, where it then stays. An ease, set on a playing library source at any time, takes
 * it from unity to silence at its end, on top of whatever shape it opened with.
 */

// -- Library Imports --
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use rodio::Source;

/// A snippet's envelope as the command layer asks for it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Envelope {
    // The share of the user's volume the snippet peaks at, in 0..=1.
    pub level: f32,
    pub fade_in_ms: u32,
    pub tail_ms: u32,
}

impl Envelope {
    /// An envelope with `level` clamped to 0..=1; a level that is not a number is silent.
    pub fn new(level: f32, fade_in_ms: u32, tail_ms: u32) -> Self {
        Self {
            level: if level.is_finite() {
                level.clamp(0.0, 1.0)
            } else {
                0.0
            },
            fade_in_ms,
            tail_ms,
        }
    }
}

/// What the engine thread and the mixer thread share about one shaped source.
#[derive(Default)]
pub(super) struct ShapeCtl {
    fade_asked: AtomicBool,
    fade_ms: AtomicU32,
    // Set once a fade asked for has reached silence. The source plays on silent until it is cleared.
    faded: AtomicBool,
    // The gain of the frame last played, as f32 bits.
    gain: AtomicU32,
    // The source frame the shaped audio starts at, the scale an ease is set on.
    origin: u64,
    // The ease set on the source: its first frame and length, read only while `eased` is set.
    eased: AtomicBool,
    ease_from: AtomicU64,
    ease_len: AtomicU64,
}

impl ShapeCtl {
    /// A control for a source whose shaped audio starts at source frame `origin`.
    pub(super) fn at_frame(origin: u64) -> Self {
        Self {
            origin,
            ..Self::default()
        }
    }

    /// Sets the ease to silence over `(from, len)` source frames, or lifts it with None. A frame past
    /// `from` already takes its share of the fade.
    pub(super) fn set_ease(&self, ease: Option<(u64, u64)>) {
        match ease {
            Some((from, len)) => {
                self.ease_from.store(from, Ordering::Relaxed);
                self.ease_len.store(len, Ordering::Relaxed);
                self.eased.store(true, Ordering::Release);
            }
            None => self.eased.store(false, Ordering::Release),
        }
    }

    /// The ease set, as a shape over source frames.
    fn ease(&self) -> Option<Shape> {
        self.eased.load(Ordering::Acquire).then(|| Shape::Ease {
            from_frame: self.ease_from.load(Ordering::Relaxed),
            len: self.ease_len.load(Ordering::Relaxed),
        })
    }

    /// Asks for a fade to silence over `ms` from the next frame. A second ask is ignored.
    pub(super) fn fade(&self, ms: u32) {
        self.fade_ms.store(ms, Ordering::Relaxed);
        self.fade_asked.store(true, Ordering::Release);
    }

    pub(super) fn faded(&self) -> bool {
        self.faded.load(Ordering::Relaxed)
    }

    pub(super) fn gain(&self) -> f32 {
        f32::from_bits(self.gain.load(Ordering::Relaxed))
    }
}

/// A gain shape, its lengths in frames at the source's rate.
#[derive(Clone, Copy, Debug)]
pub(super) enum Shape {
    Snippet {
        level: f32,
        fade_in: u64,
        len: u64,
        tail: u64,
    },
    Ramp {
        from: f32,
        len: u64,
    },
    // Unity until `from_frame`, then down to silence over `len`.
    Ease {
        from_frame: u64,
        len: u64,
    },
}

impl Shape {
    /// A snippet `secs` long at `rate`.
    pub(super) fn snippet(env: Envelope, secs: f64, rate: u32) -> Self {
        Shape::Snippet {
            level: env.level,
            fade_in: ms_frames(env.fade_in_ms, rate),
            len: (secs.max(0.0) * f64::from(rate)).round() as u64,
            tail: ms_frames(env.tail_ms, rate),
        }
    }

    /// A ramp from `from` to unity over `ms` at `rate`.
    pub(super) fn ramp(from: f32, ms: u32, rate: u32) -> Self {
        Shape::Ramp {
            from: from.clamp(0.0, 1.0),
            len: ms_frames(ms, rate),
        }
    }

    /// Unity throughout.
    pub(super) fn unity() -> Self {
        Shape::Ramp { from: 1.0, len: 0 }
    }

    /// The gain at frame `at` of the source.
    fn at(&self, at: u64) -> f32 {
        match *self {
            Shape::Snippet {
                level,
                fade_in,
                len,
                tail,
            } => level * rise(at, fade_in) * fall(at, len, tail),
            Shape::Ramp { from, len } => {
                if at >= len {
                    1.0
                } else {
                    from + (1.0 - from) * (at as f32 / len as f32)
                }
            }
            Shape::Ease { from_frame, len } => leave(at.saturating_sub(from_frame), len),
        }
    }
}

fn ms_frames(ms: u32, rate: u32) -> u64 {
    u64::from(ms) * u64::from(rate) / 1000
}

/// The fade-in share at frame `at`, linear from silence.
fn rise(at: u64, fade_in: u64) -> f32 {
    if at >= fade_in {
        1.0
    } else {
        at as f32 / fade_in as f32
    }
}

/// The tail share at frame `at`, linear to silence at `len`.
fn fall(at: u64, len: u64, tail: u64) -> f32 {
    let left = len.saturating_sub(at);
    if left >= tail {
        1.0
    } else {
        left as f32 / tail as f32
    }
}

/// The share left `since` frames into a fade of `len` frames.
fn leave(since: u64, len: u64) -> f32 {
    if since >= len {
        0.0
    } else {
        1.0 - since as f32 / len as f32
    }
}

/// A source played through a shape. It yields exactly the samples of `inner`, scaled, so the queue's
/// block accounting and the inner source's counters read as they would bare.
pub(super) struct Shaped<S> {
    inner: S,
    shape: Shape,
    ctl: Arc<ShapeCtl>,
    rate: u32,
    // Frames played through the shape, and the channel the next sample belongs to.
    frame: u64,
    chan: u16,
    channels: u16,
    gain: f32,
    // The fade asked for: the frame it began at and its length.
    fading: Option<(u64, u64)>,
}

impl<S: Source<Item = f32>> Shaped<S> {
    pub(super) fn new(inner: S, shape: Shape, ctl: Arc<ShapeCtl>) -> Self {
        let rate = inner.sample_rate();
        Self {
            inner,
            shape,
            ctl,
            rate,
            frame: 0,
            chan: 0,
            channels: 1,
            gain: 0.0,
            fading: None,
        }
    }

    /// The gain of the frame starting now, with a fade asked for since the last frame taken in.
    fn frame_gain(&mut self) -> f32 {
        if self.fading.is_none() && self.ctl.fade_asked.load(Ordering::Acquire) {
            let len = ms_frames(self.ctl.fade_ms.load(Ordering::Relaxed), self.rate);
            self.fading = Some((self.frame, len));
        }
        let mut gain = self.shape.at(self.frame);
        if let Some(ease) = self.ctl.ease() {
            gain *= ease.at(self.ctl.origin + self.frame);
        }
        if let Some((start, len)) = self.fading {
            let share = leave(self.frame - start, len);
            if share <= 0.0 {
                self.ctl.faded.store(true, Ordering::Relaxed);
            }
            gain *= share;
        }
        gain
    }
}

impl<S: Source<Item = f32>> Iterator for Shaped<S> {
    type Item = f32;

    fn next(&mut self) -> Option<f32> {
        if self.chan == 0 {
            self.channels = self.inner.channels().max(1);
            self.gain = self.frame_gain();
            self.ctl.gain.store(self.gain.to_bits(), Ordering::Relaxed);
        }
        let s = self.inner.next()?;
        self.chan += 1;
        if self.chan >= self.channels {
            self.chan = 0;
            self.frame += 1;
        }
        Some(s * self.gain)
    }
}

impl<S: Source<Item = f32>> Source for Shaped<S> {
    fn current_frame_len(&self) -> Option<usize> {
        self.inner.current_frame_len()
    }

    fn channels(&self) -> u16 {
        self.inner.channels()
    }

    fn sample_rate(&self) -> u32 {
        self.inner.sample_rate()
    }

    fn total_duration(&self) -> Option<Duration> {
        self.inner.total_duration()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rodio::buffer::SamplesBuffer;

    const RATE: u32 = 1_000;

    fn ones(frames: usize) -> SamplesBuffer<f32> {
        SamplesBuffer::new(2, RATE, vec![1.0; frames * 2])
    }

    /// The left channel of every frame played through `shape`.
    fn heard(shape: Shape, frames: usize, ctl: &Arc<ShapeCtl>) -> Vec<f32> {
        Shaped::new(ones(frames), shape, Arc::clone(ctl))
            .step_by(2)
            .collect()
    }

    fn close(a: f32, b: f32) -> bool {
        (a - b).abs() < 1e-4
    }

    #[test]
    fn a_snippet_rises_holds_at_its_level_and_falls_to_silence_at_its_end() {
        let env = Envelope::new(0.35, 1_000, 1_200);
        let shape = Shape::snippet(env, 5.0, RATE);
        let ctl = Arc::default();
        let g = heard(shape, 5_000, &ctl);
        assert_eq!(g[0], 0.0);
        assert!(close(g[500], 0.175));
        assert!(close(g[1_000], 0.35));
        assert!(close(g[3_000], 0.35));
        assert!(close(g[3_800], 0.35));
        assert!(close(g[4_400], 0.35 * 0.5));
        assert!(g[4_999] < 0.001);
        assert!(g.iter().all(|&s| s <= 0.35 + 1e-6));
        assert!(!ctl.faded());
    }

    #[test]
    fn both_channels_of_a_frame_take_one_gain() {
        let shape = Shape::snippet(Envelope::new(1.0, 1_000, 0), 5.0, RATE);
        let all: Vec<f32> = Shaped::new(ones(100), shape, Arc::default()).collect();
        assert!(all.chunks(2).all(|f| f[0] == f[1]));
    }

    #[test]
    fn a_fade_asked_for_reaches_silence_and_says_so() {
        let ctl: Arc<ShapeCtl> = Arc::default();
        let shape = Shape::snippet(Envelope::new(0.5, 0, 0), 10.0, RATE);
        let mut src = Shaped::new(ones(2_000), shape, Arc::clone(&ctl));
        for _ in 0..200 {
            src.next();
        }
        ctl.fade(300);
        let g: Vec<f32> = src.step_by(2).collect();
        assert!(close(g[0], 0.5));
        assert!(close(g[150], 0.25));
        assert_eq!(g[300], 0.0);
        assert!(g[300..].iter().all(|&s| s == 0.0));
        assert!(ctl.faded());
    }

    #[test]
    fn a_ramp_climbs_from_its_start_to_unity_and_stays_there() {
        let ctl = Arc::default();
        let g = heard(Shape::ramp(0.35, 800, RATE), 2_000, &ctl);
        assert!(close(g[0], 0.35));
        assert!(close(g[400], 0.675));
        assert!(g.windows(2).all(|w| w[1] >= w[0]));
        assert!(g[800..].iter().all(|&s| s == 1.0));
    }

    #[test]
    fn the_shared_gain_follows_the_frame_played() {
        let ctl: Arc<ShapeCtl> = Arc::default();
        let shape = Shape::snippet(Envelope::new(0.4, 1_000, 0), 10.0, RATE);
        let mut src = Shaped::new(ones(2_000), shape, Arc::clone(&ctl));
        // The first sample of frame 500.
        for _ in 0..1_001 {
            src.next();
        }
        assert!(close(ctl.gain(), 0.2));
    }

    #[test]
    fn an_ease_set_while_playing_falls_to_silence_on_the_source_frame_scale() {
        // The shaped audio starts at source frame 1_000.
        let ctl = Arc::new(ShapeCtl::at_frame(1_000));
        let mut src = Shaped::new(ones(3_000), Shape::unity(), Arc::clone(&ctl));
        for _ in 0..200 {
            src.next();
        }
        ctl.set_ease(Some((1_500, 2_000)));
        // g[i] is source frame 1_100 + i.
        let g: Vec<f32> = src.step_by(2).collect();
        assert_eq!(g[0], 1.0);
        assert_eq!(g[400], 1.0);
        assert!(close(g[1_400], 0.5));
        assert!(g.windows(2).all(|w| w[1] <= w[0]));
        assert_eq!(g[2_400], 0.0);
        assert!(g[2_400..].iter().all(|&s| s == 0.0));
    }

    #[test]
    fn an_ease_rides_on_top_of_the_shape_and_lifts_back_to_it() {
        let ctl = Arc::new(ShapeCtl::at_frame(0));
        ctl.set_ease(Some((0, 1_000)));
        let mut src = Shaped::new(ones(2_000), Shape::ramp(0.5, 1_000, RATE), Arc::clone(&ctl));
        for _ in 0..1_001 {
            src.next();
        }
        // Frame 500: the ramp at 0.75, the ease at 0.5.
        assert!(close(ctl.gain(), 0.375));
        ctl.set_ease(None);
        let g: Vec<f32> = src.step_by(2).collect();
        assert!((g[1] - 0.75).abs() < 0.01);
        assert!(g[600..].iter().all(|&s| s == 1.0));
    }

    #[test]
    fn a_level_out_of_range_is_clamped_and_one_that_is_not_a_number_is_silent() {
        assert_eq!(Envelope::new(1.5, 0, 0).level, 1.0);
        assert_eq!(Envelope::new(-0.2, 0, 0).level, 0.0);
        assert_eq!(Envelope::new(f32::NAN, 0, 0).level, 0.0);
    }
}
