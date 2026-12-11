/*
 * The automatic cover tier's shared state: a mirror of its settings, the renders the resolver found
 * missing, and the nudge that tells the front end to fetch them. A miss answers no cover at once and
 * leaves a request here; the front end takes the requests, draws each at its edge and stores it, and
 * only a wanted render is accepted. A request taken but never stored is offered again after a while, so
 * a reloaded window still gets it.
 */

// -- Library Imports --
use std::collections::HashMap;
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};

use serde::Serialize;

// -- Local Imports --
use super::library::{eligible, pick, render_key, title_part};
use crate::plugins::api::app::{resolve_locale, SETTING_LOCALE};

/// The kv key of the switch: absent or "1" is on, "0" off.
pub const SETTING_COVER_AUTO: &str = "cover_auto";
/// The kv key of the chosen styles: absent for every style, else a JSON list of style ids.
pub const SETTING_COVER_AUTO_STYLES: &str = "cover_auto_styles";

/// The most requests held at once; a miss past it is dropped and asked again on a later read.
const MAX_WANTED: usize = 2048;
/// How long a taken request waits for its render before a miss offers it again.
const RETAKE_AFTER: Duration = Duration::from_secs(60);

/// The settings the resolver reads, rebuilt whole on every change.
pub struct AutoSettings {
    pub on: bool,
    styles: Option<Vec<String>>,
    locale: &'static str,
    eligible: Vec<usize>,
}

impl AutoSettings {
    /// Builds the mirror from the stored values of the switch, the chosen styles and the locale.
    pub fn from_values(on: Option<&str>, styles: Option<&str>, locale: Option<&str>) -> Self {
        let styles = styles.and_then(|s| serde_json::from_str::<Vec<String>>(s).ok());
        Self {
            on: on != Some("0"),
            eligible: eligible(styles.as_deref()),
            styles,
            locale: resolve_locale(locale),
        }
    }

    /// The cover `seed` wears, with the title it draws, or None while the switch is off.
    pub fn pick(&self, seed: String, title: Option<&str>) -> Option<AutoPick> {
        if self.on {
            self.preview(seed, title)
        } else {
            None
        }
    }

    /// The cover `seed` would wear under the chosen styles, whether the switch is on or not.
    pub fn preview(&self, seed: String, title: Option<&str>) -> Option<AutoPick> {
        let cover = pick(&seed, &self.eligible)?;
        let part = title_part(cover, title, self.locale);
        Some(AutoPick {
            key: render_key(cover, &seed, &part),
            library_id: cover.id.clone(),
            version: cover.version,
            title: title
                .filter(|t| cover.uses_title && !t.is_empty())
                .map(str::to_string),
            seed,
        })
    }

    // A copy with one stored value replaced.
    fn with(&self, key: &str, value: &str) -> Self {
        let styles = serde_json::to_string(&self.styles).unwrap_or_default();
        let on = if self.on { "1" } else { "0" };
        let mut values = [on, styles.as_str(), self.locale];
        match key {
            SETTING_COVER_AUTO => values[0] = value,
            SETTING_COVER_AUTO_STYLES => values[1] = value,
            _ => values[2] = value,
        }
        Self::from_values(Some(values[0]), Some(values[1]), Some(values[2]))
    }
}

/// The automatic cover an item wears: the cover, the seed and title it is drawn from, and its render key.
/// `title` is None when the cover draws no title or the item has none (the untitled word).
#[derive(Debug, Clone)]
pub struct AutoPick {
    pub key: String,
    pub library_id: String,
    pub version: u32,
    pub seed: String,
    pub title: Option<String>,
}

/// One render the front end is asked for. Mirrors AutoCoverRequest in types.ts.
#[derive(Debug, Clone, Serialize)]
pub struct AutoCoverRequest {
    pub key: String,
    pub edge: u32,
    pub library_id: String,
    pub version: u32,
    pub seed: String,
    pub title: Option<String>,
}

struct WantedEntry {
    request: AutoCoverRequest,
    seq: u64,
    taken_at: Option<Instant>,
}

#[derive(Default)]
struct Wanted {
    entries: HashMap<(String, u32), WantedEntry>,
    next: u64,
}

/// Counts of the items that would wear an automatic cover, with up to six of them, cached against the
/// index state it was read at.
#[derive(Debug, Clone)]
pub struct CoverlessCache {
    pub stamp: (i64, u64),
    pub albums: i64,
    pub singles: i64,
    pub tracks: i64,
    /// `(id, is_single, title)` of every coverless album and single.
    pub albums_list: Vec<(i64, bool, Option<String>)>,
    /// `(kind, id, seed, title)` of each sample, kind being "album", "single" or "track".
    pub samples: Vec<(&'static str, i64, String, Option<String>)>,
}

/// The automatic tier's state, shared by the resolver, the commands and the settings writer.
pub struct AutoCoverState {
    settings: RwLock<Arc<AutoSettings>>,
    wanted: Mutex<Wanted>,
    nudge: crossbeam_channel::Sender<()>,
    pub coverless: Mutex<Option<CoverlessCache>>,
}

impl AutoCoverState {
    /// `nudge` is signalled whenever a new request waits; a full channel means a signal is already due.
    pub fn new(settings: AutoSettings, nudge: crossbeam_channel::Sender<()>) -> Self {
        Self {
            settings: RwLock::new(Arc::new(settings)),
            wanted: Mutex::new(Wanted::default()),
            nudge,
            coverless: Mutex::new(None),
        }
    }

    pub fn settings(&self) -> Arc<AutoSettings> {
        Arc::clone(&self.settings.read().unwrap_or_else(|e| e.into_inner()))
    }

    /// Follows a written setting. True when it is one the tier reads; the waiting requests are dropped
    /// then, since their keys may no longer be current.
    pub fn apply_setting(&self, key: &str, value: &str) -> bool {
        if ![SETTING_COVER_AUTO, SETTING_COVER_AUTO_STYLES, SETTING_LOCALE].contains(&key) {
            return false;
        }
        let mut settings = self.settings.write().unwrap_or_else(|e| e.into_inner());
        *settings = Arc::new(settings.with(key, value));
        self.wanted.lock().unwrap_or_else(|e| e.into_inner()).entries.clear();
        true
    }

    /// Asks for the render of `pick` at `edge`, nudging the front end when the request is new or was
    /// taken long ago without a render.
    pub fn want(&self, pick: &AutoPick, edge: u32) {
        let mut wanted = self.wanted.lock().unwrap_or_else(|e| e.into_inner());
        let slot = (pick.key.clone(), edge);
        if let Some(entry) = wanted.entries.get_mut(&slot) {
            match entry.taken_at {
                Some(at) if at.elapsed() > RETAKE_AFTER => entry.taken_at = None,
                _ => return,
            }
        } else {
            if wanted.entries.len() >= MAX_WANTED {
                return;
            }
            let seq = wanted.next;
            wanted.next += 1;
            let request = AutoCoverRequest {
                key: pick.key.clone(),
                edge,
                library_id: pick.library_id.clone(),
                version: pick.version,
                seed: pick.seed.clone(),
                title: pick.title.clone(),
            };
            wanted.entries.insert(
                slot,
                WantedEntry {
                    request,
                    seq,
                    taken_at: None,
                },
            );
        }
        let _ = self.nudge.try_send(());
    }

    /// The requests not handed out yet, oldest first, now marked as taken.
    pub fn take(&self) -> Vec<AutoCoverRequest> {
        let mut wanted = self.wanted.lock().unwrap_or_else(|e| e.into_inner());
        let now = Instant::now();
        let mut open: Vec<&mut WantedEntry> = wanted
            .entries
            .values_mut()
            .filter(|e| e.taken_at.is_none())
            .collect();
        open.sort_by_key(|e| e.seq);
        open.into_iter()
            .map(|e| {
                e.taken_at = Some(now);
                e.request.clone()
            })
            .collect()
    }

    pub fn is_wanted(&self, key: &str, edge: u32) -> bool {
        let wanted = self.wanted.lock().unwrap_or_else(|e| e.into_inner());
        wanted.entries.contains_key(&(key.to_string(), edge))
    }

    /// Drops the request for `key` at `edge` once its render is stored.
    pub fn complete(&self, key: &str, edge: u32) {
        let mut wanted = self.wanted.lock().unwrap_or_else(|e| e.into_inner());
        wanted.entries.remove(&(key.to_string(), edge));
    }

    /// Every render key current for `items`, given as `(seed, title)`. Empty while the switch is off.
    pub fn current_keys(&self, items: Vec<(String, Option<String>)>) -> Vec<String> {
        let settings = self.settings();
        items
            .into_iter()
            .filter_map(|(seed, title)| settings.pick(seed, title.as_deref()))
            .map(|p| p.key)
            .collect()
    }
}

#[cfg(test)]
impl AutoCoverState {
    /// A state with the switch at `on`, every style, English, and no one listening for nudges.
    pub(crate) fn for_test(on: bool) -> Self {
        let (nudge, _rx) = crossbeam_channel::bounded(1);
        let value = if on { "1" } else { "0" };
        Self::new(AutoSettings::from_values(Some(value), None, None), nudge)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state_with_listener(on: bool) -> (AutoCoverState, crossbeam_channel::Receiver<()>) {
        let (tx, rx) = crossbeam_channel::bounded(1);
        let value = if on { "1" } else { "0" };
        let state = AutoCoverState::new(AutoSettings::from_values(Some(value), None, None), tx);
        (state, rx)
    }

    #[test]
    fn the_switch_defaults_on_and_off_picks_nothing() {
        assert!(AutoSettings::from_values(None, None, None).on);
        let off = AutoSettings::from_values(Some("0"), None, None);
        assert!(off.pick("album:1".into(), Some("A")).is_none());
        assert!(off.preview("album:1".into(), Some("A")).is_some());
    }

    #[test]
    fn chosen_styles_narrow_the_pick() {
        let settings = AutoSettings::from_values(None, Some(r#"["ink"]"#), None);
        for n in 0..40 {
            let p = settings.pick(format!("track:{n}"), Some("T")).unwrap();
            assert!(p.library_id.starts_with("ink-"), "{}", p.library_id);
        }
    }

    #[test]
    fn a_style_change_follows_and_drops_waiting_requests() {
        let (state, _rx) = state_with_listener(true);
        let p = state.settings().pick("album:1".into(), None).unwrap();
        state.want(&p, 128);
        assert!(state.is_wanted(&p.key, 128));

        assert!(!state.apply_setting("theme", "dark"));
        assert!(state.apply_setting(SETTING_COVER_AUTO_STYLES, r#"["sprites"]"#));
        assert!(!state.is_wanted(&p.key, 128));
        let q = state.settings().pick("album:1".into(), None).unwrap();
        assert!(q.library_id.starts_with("sprites-"));

        state.apply_setting(SETTING_COVER_AUTO, "0");
        assert!(state.settings().pick("album:1".into(), None).is_none());
        state.apply_setting(SETTING_COVER_AUTO, "1");
        let r = state.settings().pick("album:1".into(), None).unwrap();
        assert_eq!(r.key, q.key, "the styles survive a toggle");
    }

    #[test]
    fn requests_are_taken_once_in_order_and_nudge_once() {
        let (state, rx) = state_with_listener(true);
        let settings = state.settings();
        let a = settings.pick("album:1".into(), Some("A")).unwrap();
        let b = settings.pick("album:2".into(), Some("B")).unwrap();
        state.want(&a, 256);
        state.want(&b, 128);
        state.want(&a, 256);
        assert!(rx.try_recv().is_ok());
        assert!(rx.try_recv().is_err(), "the nudges coalesce");

        let taken = state.take();
        let got: Vec<(String, u32)> = taken.iter().map(|r| (r.key.clone(), r.edge)).collect();
        assert_eq!(got, vec![(a.key.clone(), 256), (b.key.clone(), 128)]);
        assert!(state.take().is_empty());

        state.want(&a, 256);
        assert!(rx.try_recv().is_err(), "a taken request is not offered again at once");
        assert!(state.is_wanted(&a.key, 256));
        state.complete(&a.key, 256);
        assert!(!state.is_wanted(&a.key, 256));
    }

    #[test]
    fn the_untitled_word_is_not_sent_as_a_title() {
        let settings = AutoSettings::from_values(None, Some(r#"["headline"]"#), Some("fr"));
        let p = settings.pick("album:3".into(), None).unwrap();
        assert_eq!(p.title, None);
        let q = settings.pick("album:3".into(), Some("Nuit")).unwrap();
        assert_eq!(q.title.as_deref(), Some("Nuit"));
        assert_ne!(p.key, q.key);
    }
}
