/*
 * A file's own rating as whole stars 0-5, from the fields taggers write: ID3v2 POPM frames (a byte
 * 0-255 per owner email) and text fields (Vorbis `RATING`, `RATING:<email>` and `FMPS_RATING`, an MP4
 * `rate` atom, a RIFF `IRTD` entry). 0 means examined with no rating. Pure: the caller reads the
 * native fields, since lofty's generic tag turns a POPM byte of 0 into one star and drops `FMPS_RATING`.
 */

#[cfg(test)]
pub(super) mod fixtures;
#[cfg(test)]
mod tag_scales;
#[cfg(test)]
mod tests;

const MUSICBEE: &str = "MusicBee";
const WMP: &str = "Windows Media Player 9 Series";
const PICARD: &str = "users@musicbrainz.org";

/// Whole stars from POPM frames given as (owner email, rating byte) in file order. Frames are tried by
/// owner, MusicBee, WMP, Picard, then any other in file order; the first that yields a star wins.
pub fn stars_from_popm(frames: &[(String, u8)]) -> u8 {
    let mut ordered: Vec<&(String, u8)> = frames.iter().collect();
    ordered.sort_by_key(|(email, _)| popm_rank(email));
    first_star(ordered.iter().map(|(email, byte)| popm_stars(email, *byte)))
}

/// Whole stars from text fields given as (key, value) in file order. Keys match case-insensitively and
/// are tried as plain `RATING` (with `IRTD` and `rate`), then `RATING:<email>`, then `FMPS_RATING`; any
/// other key is ignored. The first that yields a star wins.
pub fn stars_from_comments(fields: &[(String, String)]) -> u8 {
    let mut ordered: Vec<(u8, &str, &str)> = fields
        .iter()
        .filter_map(|(key, value)| Some((text_rank(key)?, key.as_str(), value.as_str())))
        .collect();
    ordered.sort_by_key(|(rank, _, _)| *rank);
    first_star(
        ordered
            .iter()
            .map(|(_, key, value)| stars_from_text(key, value)),
    )
}

/// Whole stars from one text field. `FMPS_RATING` is 0.0-1.0; every other key holds 1-5 stars or
/// 0-100, told apart by the value. Out of range or non-numeric reads 0.
pub fn stars_from_text(key: &str, text: &str) -> u8 {
    let Some(v) = text.trim().parse::<f64>().ok().filter(|v| v.is_finite()) else {
        return 0;
    };
    let stars = if key.eq_ignore_ascii_case("FMPS_RATING") {
        if (0.0..=1.0).contains(&v) {
            v * 5.0
        } else {
            0.0
        }
    } else if v <= 0.0 {
        0.0
    } else if v <= 5.0 {
        v
    } else if v <= 100.0 {
        v / 20.0
    } else {
        0.0
    };
    // Half stars round up, so MusicBee's half steps land on the star above.
    (stars + 0.5).floor() as u8
}

fn first_star(mut readings: impl Iterator<Item = u8>) -> u8 {
    readings.find(|s| *s > 0).unwrap_or(0)
}

fn popm_rank(email: &str) -> u8 {
    match email {
        MUSICBEE => 0,
        WMP => 1,
        PICARD => 2,
        _ => 3,
    }
}

/// One POPM byte as stars. Byte 0 is unrated for every owner. Picard writes stars x 51 and rounds on
/// read; every other owner uses the WMP bands.
fn popm_stars(email: &str, byte: u8) -> u8 {
    if email == PICARD {
        return ((u16::from(byte) + 25) / 51) as u8;
    }
    match byte {
        0 => 0,
        1..=31 => 1,
        32..=95 => 2,
        96..=159 => 3,
        160..=223 => 4,
        _ => 5,
    }
}

fn text_rank(key: &str) -> Option<u8> {
    let upper = key.to_ascii_uppercase();
    match upper.as_str() {
        "RATING" | "IRTD" | "RATE" => Some(0),
        "FMPS_RATING" => Some(2),
        _ if upper.starts_with("RATING:") => Some(1),
        _ => None,
    }
}
