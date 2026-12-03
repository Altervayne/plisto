/*
 * The levelling gain rules. Per track: a tag track gain wins; otherwise a measurement that still
 * describes the file; otherwise 0 dB. Per album: a tag album gain wins; otherwise the
 * duration-weighted power mean of the members' loudness, only once every member is measured. The
 * results are always computed here, and the DSP stage decides which applies from the levelling mode.
 */

/// ReplayGain 2 reference loudness a measured track is levelled to.
const TARGET_LUFS: f64 = -18.0;
/// Opus `R128_*` gains are relative to -23 LUFS; this moves them onto the -18 LUFS reference.
const OPUS_OFFSET_DB: f64 = 5.0;
const MIN_DB: f64 = -24.0;
const MAX_DB: f64 = 12.0;

/// What is known about one track. `measured_*` must already be stamp-checked against the file's
/// current size and mtime; a stale measurement is passed as None.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct GainInputs {
    pub tag_gain_db: Option<f64>,
    pub tag_peak: Option<f64>,
    pub measured_lufs: Option<f64>,
    pub measured_peak: Option<f64>,
    /// The stored tag gain came from `R128_*` (an Opus file).
    pub opus: bool,
}

/// The levelling gain in dB for a track, clamped to [-24, +12]. A boost never lifts the known peak
/// above full scale.
pub fn track_gain_db(i: &GainInputs) -> f32 {
    let (gain, peak) = match (i.tag_gain_db, i.measured_lufs) {
        (Some(g), _) => (g + opus_shift(i), i.tag_peak),
        (None, Some(lufs)) => (TARGET_LUFS - lufs, i.measured_peak),
        (None, None) => return 0.0,
    };
    cap_and_clamp(gain, peak)
}

/// One member of a filed album, as the album gain reads it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct AlbumMember {
    pub inputs: GainInputs,
    /// A measurement stamp matches the file, even one that found no loudness.
    pub measured: bool,
    pub duration_secs: Option<f64>,
}

/// What is known of a member's loudness.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Loudness {
    Known { lufs: f64, peak: Option<f64> },
    /// Measured with no value: a silent or undecodable file.
    NoValue,
    Unknown,
}

/// A member's loudness: from its tag track gain taken back to the reference, else from its
/// measurement.
pub fn member_loudness(m: &AlbumMember) -> Loudness {
    let i = &m.inputs;
    match (i.tag_gain_db, i.measured_lufs) {
        (Some(g), _) => Loudness::Known {
            lufs: TARGET_LUFS - (g + opus_shift(i)),
            peak: i.tag_peak,
        },
        (None, Some(lufs)) => Loudness::Known {
            lufs,
            peak: i.measured_peak,
        },
        (None, None) if m.measured => Loudness::NoValue,
        (None, None) => Loudness::Unknown,
    }
}

/// The album gain in dB for `row`, clamped like a track gain. A tag album gain wins. Otherwise the
/// members derive it, and any member not yet measured leaves None. A member with no duration weighs
/// as the mean known duration of the album, or every member weighs the same when none is known. A
/// boost is capped by the tag album peak, else by the loudest known member peak.
pub fn album_gain_db(
    row: &GainInputs,
    tag_album_gain: Option<f64>,
    tag_album_peak: Option<f64>,
    members: &[AlbumMember],
) -> Option<f32> {
    let louds: Vec<(Loudness, Option<f64>)> = members
        .iter()
        .map(|m| (member_loudness(m), m.duration_secs.filter(|d| *d > 0.0)))
        .collect();
    let member_peak = louds
        .iter()
        .filter_map(|(l, _)| match l {
            Loudness::Known { peak, .. } => *peak,
            _ => None,
        })
        .reduce(f64::max);
    let peak = tag_album_peak.or(member_peak);
    if let Some(g) = tag_album_gain {
        return Some(cap_and_clamp(g + opus_shift(row), peak));
    }
    if louds.iter().any(|(l, _)| *l == Loudness::Unknown) {
        return None;
    }
    let known: Vec<f64> = louds.iter().filter_map(|(_, d)| *d).collect();
    let fill = if known.is_empty() {
        1.0
    } else {
        known.iter().sum::<f64>() / known.len() as f64
    };
    let (mut power, mut weight) = (0.0, 0.0);
    for (l, d) in &louds {
        if let Loudness::Known { lufs, .. } = l {
            let w = d.unwrap_or(fill);
            power += w * 10f64.powf(lufs / 10.0);
            weight += w;
        }
    }
    if weight == 0.0 {
        return None;
    }
    let lufs = 10.0 * (power / weight).log10();
    Some(cap_and_clamp(TARGET_LUFS - lufs, peak))
}

fn opus_shift(i: &GainInputs) -> f64 {
    if i.opus {
        OPUS_OFFSET_DB
    } else {
        0.0
    }
}

// A boost never lifts a known peak above full scale; the result stays in [-24, +12].
fn cap_and_clamp(gain: f64, peak: Option<f64>) -> f32 {
    let capped = match peak.filter(|p| *p > 0.0) {
        Some(p) if gain > 0.0 => gain.min(-20.0 * p.log10()),
        _ => gain,
    };
    capped.clamp(MIN_DB, MAX_DB) as f32
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tagged(gain: f64) -> GainInputs {
        GainInputs {
            tag_gain_db: Some(gain),
            ..GainInputs::default()
        }
    }

    #[test]
    fn a_tag_gain_wins_over_a_measurement() {
        let i = GainInputs {
            measured_lufs: Some(-30.0),
            ..tagged(-4.0)
        };
        assert_eq!(track_gain_db(&i), -4.0);
    }

    #[test]
    fn a_measurement_levels_to_the_reference() {
        let i = GainInputs {
            measured_lufs: Some(-24.0),
            ..GainInputs::default()
        };
        assert_eq!(track_gain_db(&i), 6.0);
        let loud = GainInputs {
            measured_lufs: Some(-10.0),
            ..GainInputs::default()
        };
        assert_eq!(track_gain_db(&loud), -8.0);
    }

    #[test]
    fn no_data_is_zero_db() {
        assert_eq!(track_gain_db(&GainInputs::default()), 0.0);
    }

    #[test]
    fn opus_tag_gain_moves_to_the_minus_18_reference() {
        let i = GainInputs {
            opus: true,
            ..tagged(-3.0)
        };
        assert_eq!(track_gain_db(&i), 2.0);
    }

    #[test]
    fn a_boost_is_capped_by_the_tag_peak() {
        // Peak 0.5 leaves 6.02 dB of headroom.
        let i = GainInputs {
            tag_peak: Some(0.5),
            ..tagged(10.0)
        };
        let g = track_gain_db(&i);
        assert!((g - 6.0206).abs() < 1e-3, "{g}");
        assert!(0.5 * 10f64.powf(g as f64 / 20.0) <= 1.0 + 1e-6);
    }

    #[test]
    fn a_boost_is_capped_by_the_measured_peak() {
        let i = GainInputs {
            measured_lufs: Some(-28.0),
            measured_peak: Some(0.8),
            ..GainInputs::default()
        };
        let g = track_gain_db(&i);
        assert!((g - 1.9382).abs() < 1e-3, "{g}");
    }

    #[test]
    fn a_cut_is_never_capped_and_an_unknown_peak_does_not_cap() {
        let cut = GainInputs {
            tag_peak: Some(0.1),
            ..tagged(-6.0)
        };
        assert_eq!(track_gain_db(&cut), -6.0);
        assert_eq!(track_gain_db(&tagged(8.0)), 8.0);
    }

    fn measured(lufs: f64, secs: f64) -> AlbumMember {
        AlbumMember {
            inputs: GainInputs {
                measured_lufs: Some(lufs),
                ..GainInputs::default()
            },
            measured: true,
            duration_secs: Some(secs),
        }
    }

    fn near(got: Option<f32>, want: f64) {
        let g = got.expect("an album gain");
        assert!((g as f64 - want).abs() < 1e-3, "{g} vs {want}");
    }

    #[test]
    fn a_tag_album_gain_wins_over_the_derived_one() {
        let members = [measured(-30.0, 100.0)];
        near(
            album_gain_db(&GainInputs::default(), Some(-4.0), None, &members),
            -4.0,
        );
        // Even over an album with a member not measured yet.
        let unknown = [AlbumMember::default()];
        near(
            album_gain_db(&GainInputs::default(), Some(-4.0), None, &unknown),
            -4.0,
        );
    }

    #[test]
    fn an_opus_album_tag_moves_to_the_minus_18_reference() {
        let row = GainInputs {
            opus: true,
            ..GainInputs::default()
        };
        near(album_gain_db(&row, Some(-3.0), None, &[]), 2.0);
    }

    #[test]
    fn a_derived_album_gain_is_the_duration_weighted_power_mean() {
        // -20 LUFS for 300 s and -10 LUFS for 100 s.
        let members = [measured(-20.0, 300.0), measured(-10.0, 100.0)];
        let power = (300.0 * 10f64.powf(-2.0) + 100.0 * 10f64.powf(-1.0)) / 400.0;
        let want = -18.0 - 10.0 * power.log10();
        near(album_gain_db(&GainInputs::default(), None, None, &members), want);
        // A member with a tag track gain counts at the loudness the gain levels from.
        let tagged = AlbumMember {
            inputs: tagged(-2.0),
            measured: false,
            duration_secs: Some(100.0),
        };
        let members = [measured(-20.0, 300.0), tagged];
        let power = (300.0 * 10f64.powf(-2.0) + 100.0 * 10f64.powf(-1.6)) / 400.0;
        let want = -18.0 - 10.0 * power.log10();
        near(album_gain_db(&GainInputs::default(), None, None, &members), want);
    }

    #[test]
    fn an_unmeasured_member_leaves_no_album_gain() {
        let members = [measured(-20.0, 300.0), AlbumMember::default()];
        assert_eq!(album_gain_db(&GainInputs::default(), None, None, &members), None);
    }

    #[test]
    fn a_member_with_no_duration_weighs_as_the_album_mean() {
        // The missing duration weighs as the mean of 100 and 300.
        let missing = AlbumMember {
            duration_secs: None,
            ..measured(-10.0, 0.0)
        };
        let members = [measured(-20.0, 100.0), measured(-20.0, 300.0), missing];
        let power = (400.0 * 10f64.powf(-2.0) + 200.0 * 10f64.powf(-1.0)) / 600.0;
        let want = -18.0 - 10.0 * power.log10();
        near(album_gain_db(&GainInputs::default(), None, None, &members), want);
        // No duration at all: every member weighs the same.
        let bare = [
            AlbumMember {
                duration_secs: None,
                ..measured(-20.0, 0.0)
            },
            AlbumMember {
                duration_secs: Some(0.0),
                ..measured(-10.0, 0.0)
            },
        ];
        let power = (10f64.powf(-2.0) + 10f64.powf(-1.0)) / 2.0;
        let want = -18.0 - 10.0 * power.log10();
        near(album_gain_db(&GainInputs::default(), None, None, &bare), want);
    }

    #[test]
    fn a_tried_no_value_member_is_left_out() {
        let silent = AlbumMember {
            measured: true,
            duration_secs: Some(60.0),
            ..AlbumMember::default()
        };
        let members = [measured(-24.0, 200.0), silent];
        near(album_gain_db(&GainInputs::default(), None, None, &members), 6.0);
        assert_eq!(
            album_gain_db(&GainInputs::default(), None, None, &[silent]),
            None
        );
    }

    #[test]
    fn an_album_boost_is_capped_by_the_tag_album_peak() {
        let members = [measured(-30.0, 100.0)];
        near(
            album_gain_db(&GainInputs::default(), None, Some(0.5), &members),
            6.0206,
        );
    }

    #[test]
    fn an_album_boost_is_capped_by_the_loudest_member_peak() {
        let peaked = |lufs, peak| AlbumMember {
            inputs: GainInputs {
                measured_lufs: Some(lufs),
                measured_peak: Some(peak),
                ..GainInputs::default()
            },
            measured: true,
            duration_secs: Some(100.0),
        };
        let members = [peaked(-30.0, 0.25), peaked(-30.0, 0.5)];
        near(album_gain_db(&GainInputs::default(), None, None, &members), 6.0206);
    }

    #[test]
    fn the_album_result_is_clamped() {
        let row = GainInputs::default();
        near(album_gain_db(&row, Some(20.0), None, &[]), 12.0);
        near(album_gain_db(&row, Some(-30.0), None, &[]), -24.0);
        near(album_gain_db(&row, None, None, &[measured(-50.0, 100.0)]), 12.0);
    }

    #[test]
    fn the_result_is_clamped() {
        assert_eq!(track_gain_db(&tagged(20.0)), 12.0);
        assert_eq!(track_gain_db(&tagged(-30.0)), -24.0);
        let quiet = GainInputs {
            measured_lufs: Some(-50.0),
            ..GainInputs::default()
        };
        assert_eq!(track_gain_db(&quiet), 12.0);
    }
}
