/*
 * The Plisto cover catalog as the resolver sees it: which covers exist, which an item wears, and the key
 * its renders are cached under. The catalog is the front end's own catalog.json, included at build time,
 * so both sides list the same covers. An item picks by rendezvous: every eligible cover scores
 * blake3(seed | cover id) and the highest wins, so adding a style only moves the items the new covers now
 * win, and removing one only moves the items it held.
 */

// -- Library Imports --
use std::collections::HashSet;
use std::path::Path;
use std::sync::OnceLock;

use serde::Deserialize;

const CATALOG_JSON: &str = include_str!("../../../src/components/covers/library/catalog.json");

#[derive(Deserialize)]
struct CatalogFile {
    types: Vec<CatalogType>,
}

#[derive(Deserialize)]
struct CatalogType {
    id: String,
    v: u32,
    covers: Vec<CatalogEntry>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatalogEntry {
    id: String,
    uses_title: bool,
}

/// One cover of the catalog, with its style and that style's draw version.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LibraryCover {
    pub id: String,
    pub style: String,
    pub version: u32,
    pub uses_title: bool,
}

/// The seed of an album or single; its member tracks wear it too.
pub fn album_seed(album_id: i64) -> String {
    format!("album:{album_id}")
}

/// The seed of a track outside any album.
pub fn track_seed(track_id: i64) -> String {
    format!("track:{track_id}")
}

/// Every cover of the catalog, in catalog order.
pub fn catalog() -> &'static [LibraryCover] {
    static CATALOG: OnceLock<Vec<LibraryCover>> = OnceLock::new();
    CATALOG.get_or_init(|| {
        let file: CatalogFile =
            serde_json::from_str(CATALOG_JSON).expect("catalog.json is valid");
        file.types
            .into_iter()
            .flat_map(|t| {
                let (style, version) = (t.id, t.v);
                t.covers.into_iter().map(move |c| LibraryCover {
                    id: c.id,
                    style: style.clone(),
                    version,
                    uses_title: c.uses_title,
                })
            })
            .collect()
    })
}

/// The catalog indexes an item may pick from: the covers of `styles`, or of every style when `styles` is
/// None or names no known style.
pub fn eligible(styles: Option<&[String]>) -> Vec<usize> {
    let all = catalog();
    let chosen: HashSet<&str> = styles
        .unwrap_or_default()
        .iter()
        .map(String::as_str)
        .collect();
    let picked: Vec<usize> = (0..all.len())
        .filter(|&i| chosen.contains(all[i].style.as_str()))
        .collect();
    if picked.is_empty() {
        (0..all.len()).collect()
    } else {
        picked
    }
}

/// The cover `seed` wears among the `eligible` indexes. None only when `eligible` is empty.
pub fn pick(seed: &str, eligible: &[usize]) -> Option<&'static LibraryCover> {
    let all = catalog();
    eligible
        .iter()
        .map(|&i| &all[i])
        .max_by_key(|cover| *score(seed, &cover.id).as_bytes())
}

fn score(seed: &str, cover_id: &str) -> blake3::Hash {
    let mut hasher = blake3::Hasher::new();
    hasher.update(seed.as_bytes());
    hasher.update(b"|");
    hasher.update(cover_id.as_bytes());
    hasher.finalize()
}

/// The part of the key the title adds: the title, or the untitled word's language when there is none.
/// Empty when the cover draws no title, so a rename never redraws it.
pub fn title_part(cover: &LibraryCover, title: Option<&str>, locale: &str) -> String {
    match (cover.uses_title, title.filter(|t| !t.is_empty())) {
        (false, _) => String::new(),
        (true, Some(title)) => title.to_string(),
        (true, None) => format!("untitled:{locale}"),
    }
}

/// The key the renders of `cover` for `seed` are cached under, as 64 hex characters.
pub fn render_key(cover: &LibraryCover, seed: &str, title_part: &str) -> String {
    let text = format!(
        "auto|{}|v{}|{}|{}",
        cover.id, cover.version, seed, title_part
    );
    blake3::hash(text.as_bytes()).to_hex().to_string()
}

/// True for a string shaped like a render key.
pub fn valid_key(key: &str) -> bool {
    key.len() == 64 && key.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// Deletes every render in `auto_dir` whose key is not in `current`, and any file not named like a
/// render. Returns how many files went. Best-effort: an unreadable folder or a locked file is skipped.
pub fn prune(auto_dir: &Path, current: &HashSet<String>) -> usize {
    let Ok(entries) = std::fs::read_dir(auto_dir) else {
        return 0;
    };
    let mut removed = 0;
    for entry in entries.flatten() {
        let name = entry.file_name();
        let keep = name
            .to_str()
            .and_then(|n| n.split_once('_'))
            .is_some_and(|(key, _)| current.contains(key));
        if !keep && entry.path().is_file() && std::fs::remove_file(entry.path()).is_ok() {
            removed += 1;
        }
    }
    removed
}

#[cfg(test)]
mod tests {
    use super::*;

    fn styles(ids: &[&str]) -> Vec<String> {
        ids.iter().map(|s| s.to_string()).collect()
    }

    fn all_styles() -> Vec<String> {
        let mut seen = Vec::new();
        for cover in catalog() {
            if !seen.contains(&cover.style) {
                seen.push(cover.style.clone());
            }
        }
        seen
    }

    fn seeds() -> Vec<String> {
        (0..600)
            .map(|n| match n % 2 {
                0 => format!("album:{n}"),
                _ => format!("track:{n}"),
            })
            .collect()
    }

    #[test]
    fn the_catalog_lists_every_cover_once() {
        let all = catalog();
        assert_eq!(all.len(), 239);
        assert_eq!(all_styles().len(), 17);
        let ids: HashSet<&str> = all.iter().map(|c| c.id.as_str()).collect();
        assert_eq!(ids.len(), all.len());
        assert!(all.iter().all(|c| c.version >= 1));
    }

    #[test]
    fn no_known_style_means_every_style() {
        let every = eligible(None);
        assert_eq!(every.len(), catalog().len());
        assert_eq!(eligible(Some(&[])), every);
        assert_eq!(eligible(Some(&styles(&["nope"]))), every);
        let ink = eligible(Some(&styles(&["ink", "nope"])));
        assert_eq!(ink.len(), 14);
        assert!(ink.iter().all(|&i| catalog()[i].style == "ink"));
    }

    #[test]
    fn picks_are_pinned() {
        let every = eligible(None);
        let ink = eligible(Some(&styles(&["ink"])));
        let picked: Vec<&str> = [
            ("album:1", &every),
            ("album:2", &every),
            ("track:1", &every),
            ("track:42", &every),
            ("folder:c:\\music\\a", &every),
            ("album:1", &ink),
        ]
        .into_iter()
        .map(|(seed, set)| pick(seed, set).unwrap().id.as_str())
        .collect();
        assert_eq!(picked, PINNED);
    }

    const PINNED: [&str; 6] = [
        "mixtape-unspooled",
        "quiet-greysea",
        "twelveinch-discobag",
        "riso-ridge",
        "mixtape-openreel",
        "ink-hatch",
    ];

    #[test]
    fn removing_a_style_moves_only_its_items() {
        let all = all_styles();
        let every = eligible(Some(&all));
        for removed in ["session", "sprites", "standins"] {
            let rest: Vec<String> = all.iter().filter(|s| *s != removed).cloned().collect();
            let fewer = eligible(Some(&rest));
            for seed in seeds() {
                let before = pick(&seed, &every).unwrap();
                let after = pick(&seed, &fewer).unwrap();
                if before.style != removed {
                    assert_eq!(before, after, "{seed} moved without cause");
                } else {
                    assert_ne!(after.style, removed);
                }
            }
        }
    }

    #[test]
    fn adding_a_style_moves_items_only_onto_it() {
        let all = all_styles();
        let without: Vec<String> = all.iter().filter(|s| *s != "riso").cloned().collect();
        let before_set = eligible(Some(&without));
        let after_set = eligible(Some(&all));
        let mut moved = 0;
        for seed in seeds() {
            let before = pick(&seed, &before_set).unwrap();
            let after = pick(&seed, &after_set).unwrap();
            if before != after {
                assert_eq!(after.style, "riso", "{seed} moved elsewhere");
                moved += 1;
            }
        }
        assert!(moved > 0 && moved < seeds().len() / 4);
    }

    #[test]
    fn the_key_follows_the_title_only_when_the_cover_draws_it() {
        let titled = catalog().iter().find(|c| c.uses_title).unwrap();
        let plain = catalog().iter().find(|c| !c.uses_title).unwrap();

        let key = |cover: &LibraryCover, title: Option<&str>, locale: &str| {
            render_key(cover, "album:7", &title_part(cover, title, locale))
        };
        assert_ne!(key(titled, Some("A"), "en"), key(titled, Some("B"), "en"));
        assert_eq!(key(titled, Some("A"), "en"), key(titled, Some("A"), "fr"));
        assert_ne!(key(titled, None, "en"), key(titled, None, "fr"));
        assert_eq!(key(titled, None, "en"), key(titled, Some(""), "en"));

        assert_eq!(key(plain, Some("A"), "en"), key(plain, Some("B"), "fr"));
        assert_eq!(key(plain, Some("A"), "en"), key(plain, None, "en"));
        assert_ne!(
            render_key(plain, "album:7", ""),
            render_key(plain, "album:8", "")
        );

        let bumped = LibraryCover {
            version: plain.version + 1,
            ..plain.clone()
        };
        assert_ne!(key(plain, None, "en"), key(&bumped, None, "en"));
        assert!(valid_key(&key(plain, None, "en")));
        assert!(!valid_key("../etc"));
    }

    #[test]
    fn prune_keeps_only_current_keys() {
        let dir = std::env::temp_dir().join(format!("plisto_auto_prune_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let keep = "a".repeat(64);
        let stale = "b".repeat(64);
        for name in [
            format!("{keep}_128.jpg"),
            format!("{keep}_512.jpg"),
            format!("{stale}_256.jpg"),
            "stray.txt".to_string(),
        ] {
            std::fs::write(dir.join(name), b"x").unwrap();
        }

        let current: HashSet<String> = [keep.clone()].into();
        assert_eq!(prune(&dir, &current), 2);
        let mut left: Vec<String> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        left.sort();
        assert_eq!(left, vec![format!("{keep}_128.jpg"), format!("{keep}_512.jpg")]);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
