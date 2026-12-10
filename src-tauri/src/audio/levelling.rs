/*
 * The per-row levelling data and the Smart rule. A row carries both its track gain and, when it sits
 * in a filed album, its album gain and place in the album. Smart levels by album only while the row
 * plays next to its album neighbour in album order, so a shuffle or a mix levels by track.
 */

// -- Local Imports --
use super::QueueTrack;

/// A row's place in its filed album: the album id and the 0-based rank in album order.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AlbumSlot {
    pub id: i64,
    pub pos: u32,
}

/// The levelling gains a source carries. The live mode picks one; `album_ctx` is the Smart verdict
/// taken when the source opened.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Level {
    pub track_db: f32,
    pub album_db: Option<f32>,
    pub album_ctx: bool,
}

impl Level {
    /// The gains of `track` with the Smart verdict `album_ctx`.
    pub fn of(track: &QueueTrack, album_ctx: bool) -> Self {
        Self {
            track_db: track.gain_db,
            album_db: track.album_gain_db,
            album_ctx,
        }
    }
}

/// Whether the row at `slot` plays in album order: the row before it is the previous track of the
/// same album, or the row after it is the next one. The queue's ends never wrap.
pub fn album_context(queue: &[QueueTrack], slot: usize) -> bool {
    let Some(mine) = queue.get(slot).and_then(|t| t.album) else {
        return false;
    };
    let prev = slot
        .checked_sub(1)
        .and_then(|i| queue.get(i))
        .and_then(|t| t.album)
        .is_some_and(|a| a.id == mine.id && a.pos + 1 == mine.pos);
    let next = queue
        .get(slot + 1)
        .and_then(|t| t.album)
        .is_some_and(|a| a.id == mine.id && a.pos == mine.pos + 1);
    prev || next
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    // A queue row; `album` is (album id, position).
    fn row(album: Option<(i64, u32)>) -> QueueTrack {
        QueueTrack {
            id: 0,
            path: PathBuf::new(),
            gain_db: 0.0,
            album_gain_db: None,
            album: album.map(|(id, pos)| AlbumSlot { id, pos }),
            block: None,
            detached: false,
            from: None,
        }
    }

    fn verdicts(queue: &[QueueTrack]) -> Vec<bool> {
        (0..queue.len()).map(|i| album_context(queue, i)).collect()
    }

    fn album(id: i64, positions: &[u32]) -> Vec<QueueTrack> {
        positions.iter().map(|p| row(Some((id, *p)))).collect()
    }

    #[test]
    fn an_album_in_order_levels_as_album() {
        let queue = album(1, &[0, 1, 2, 3, 4]);
        assert_eq!(verdicts(&queue), vec![true; 5]);
    }

    #[test]
    fn the_first_and_last_tracks_of_an_album_level_as_album() {
        let queue = album(1, &[0, 1, 2]);
        assert!(album_context(&queue, 0));
        assert!(album_context(&queue, 2));
    }

    #[test]
    fn a_shuffled_album_levels_by_track() {
        let queue = album(1, &[3, 0, 4, 2, 1]);
        assert_eq!(verdicts(&queue), vec![false; 5]);
    }

    #[test]
    fn a_kept_album_block_inside_a_shuffle_levels_as_album() {
        let mut queue = vec![row(Some((7, 4))), row(None)];
        queue.extend(album(1, &[0, 1, 2]));
        queue.push(row(Some((9, 0))));
        assert_eq!(
            verdicts(&queue),
            vec![false, false, true, true, true, false]
        );
    }

    #[test]
    fn a_full_album_inside_a_playlist_levels_as_album() {
        let mut queue = vec![row(None), row(Some((2, 5)))];
        queue.extend(album(1, &[0, 1, 2, 3]));
        queue.push(row(None));
        assert_eq!(
            verdicts(&queue),
            vec![false, false, true, true, true, true, false]
        );
    }

    #[test]
    fn a_lone_album_track_among_others_levels_by_track() {
        let queue = vec![row(None), row(Some((1, 3))), row(Some((2, 4)))];
        assert!(!album_context(&queue, 1));
    }

    #[test]
    fn skipped_or_reversed_album_order_levels_by_track() {
        assert_eq!(verdicts(&album(1, &[1, 3])), vec![false, false]);
        assert_eq!(verdicts(&album(1, &[2, 1])), vec![false, false]);
    }

    #[test]
    fn the_same_row_twice_is_not_adjacent() {
        assert_eq!(verdicts(&album(1, &[2, 2])), vec![false, false]);
    }

    #[test]
    fn a_row_without_album_never_has_context() {
        let queue = vec![row(None), row(None)];
        assert_eq!(verdicts(&queue), vec![false, false]);
        // Neighbours of the same position in another album do not count either.
        let mixed = vec![row(Some((1, 0))), row(Some((2, 1)))];
        assert_eq!(verdicts(&mixed), vec![false, false]);
    }
}
