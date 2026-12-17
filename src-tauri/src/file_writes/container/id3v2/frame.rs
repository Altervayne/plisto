/*
 * Frame encoding for an edited ID3v2 frame. An edited text frame keeps its encoding when that
 * encoding can hold the new text; Latin-1 that no longer can moves to UTF-16 in 2.3 and to UTF-8
 * in 2.4. A 2.3 frame never gets UTF-8, which 2.3 does not define.
 */

// -- Local Imports --
use super::{synchsafe, synchsafe_value, Sizes, HEADER_LEN};

pub const LATIN1: u8 = 0;
/// UTF-16 with a byte order mark before each value.
pub const UTF16: u8 = 1;
/// UTF-16 big-endian with no byte order mark, 2.4 only.
pub const UTF16BE: u8 = 2;
/// 2.4 only.
pub const UTF8: u8 = 3;

/// The encoding an edited text frame of a `major` tag is written in. `current` is the frame's
/// encoding byte, None for a new frame, which is Latin-1 when every value fits in it.
pub fn pick_encoding(major: u8, current: Option<u8>, values: &[String]) -> u8 {
    let unicode = match major {
        3 => UTF16,
        _ => UTF8,
    };
    match current {
        None | Some(LATIN1) if values.iter().all(|v| fits_latin1(v)) => LATIN1,
        Some(UTF16) => UTF16,
        Some(kept @ (UTF16BE | UTF8)) if major == 4 => kept,
        _ => unicode,
    }
}

fn fits_latin1(text: &str) -> bool {
    text.chars().all(|c| u32::from(c) <= 0xFF)
}

/// The body of a text frame: the encoding byte, then the values split by the encoding's null,
/// with no terminator. Values hold no null, and every value fits `encoding` (see
/// `pick_encoding`).
pub fn text_body(encoding: u8, values: &[String]) -> Vec<u8> {
    let mut body = vec![encoding];
    for (i, value) in values.iter().enumerate() {
        match encoding {
            LATIN1 => {
                if i > 0 {
                    body.push(0);
                }
                body.extend(value.chars().map(|c| u32::from(c) as u8));
            }
            UTF8 => {
                if i > 0 {
                    body.push(0);
                }
                body.extend_from_slice(value.as_bytes());
            }
            UTF16BE => {
                if i > 0 {
                    body.extend_from_slice(&[0, 0]);
                }
                body.extend(value.encode_utf16().flat_map(u16::to_be_bytes));
            }
            _ => {
                if i > 0 {
                    body.extend_from_slice(&[0, 0]);
                }
                body.extend_from_slice(&[0xFF, 0xFE]);
                body.extend(value.encode_utf16().flat_map(u16::to_le_bytes));
            }
        }
    }
    body
}

/// A whole frame: the header with `id`, the body length in `sizes` and the `status` flag byte, no
/// format flags, then `body`. None when the body is too long for the size field.
pub fn frame_bytes(id: [u8; 4], status: u8, sizes: Sizes, body: &[u8]) -> Option<Vec<u8>> {
    let len = body.len() as u64;
    let size = match sizes {
        Sizes::Synchsafe => synchsafe(len)?,
        Sizes::Plain => u32::try_from(len).ok()?.to_be_bytes(),
    };
    let mut out = Vec::with_capacity(HEADER_LEN as usize + body.len());
    out.extend_from_slice(&id);
    out.extend_from_slice(&size);
    out.extend_from_slice(&[status, 0]);
    out.extend_from_slice(body);
    Some(out)
}

/// The body length a frame header gives in `sizes`; None when it does not read in that style.
pub fn header_len(head: &[u8], sizes: Sizes) -> Option<u64> {
    let size = head.get(4..8)?;
    match sizes {
        Sizes::Synchsafe => synchsafe_value(size),
        Sizes::Plain => Some(u64::from(u32::from_be_bytes(size.try_into().ok()?))),
    }
}
