<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="src/assets/plisto-logo-final.svg">
    <source media="(prefers-color-scheme: light)" srcset="src/assets/plisto-logo-steel.svg">
    <img src="src/assets/plisto-logo-final.svg" alt="Plisto" width="120" />
  </picture>

  # Plisto

  **A calm, native desktop app for organizing and playing your local music library.**

  [![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](./LICENSE)
  ![Platform: Windows](https://img.shields.io/badge/platform-Windows_x64-informational)
  ![Version](https://img.shields.io/badge/version-2.10.0-success)
</div>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/player-dark-readme.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/media/player-light-readme.png">
    <img src="docs/media/player-dark-readme.png" alt="The Plisto Player playing the album Night Transit: the cover in the middle of an animated synthwave visualizer, the up-next queue beside it, and the library sidebar on the left." width="100%">
  </picture>
</p>

---

Plisto is an audio library organizer application. Point it to folders containing
mixed up music files, and it'll help you separate them into albums and singles.
It'll help you fill out their metadata, and apply image files in the folders as
actual embedded covers. It will also help you create playlists with those
organized tracks, and finally, export them into an entirely new folder of your
choosing exactly as you organized them.

Plisto also helps you trim silence off of tracks, or split a single large file
into several smaller ones using a .cue file, embedded chapters, by detecting
silence, or by hand. Plisto is **NOT** a DAW.

When everything is all neatly organized, Plisto also doubles as a basic music
player, with a pop-out widget, sequencing, and queueing.

Everything runs locally. Your library, and edits, live in a bundled
SQLite database placed under `%APPDATA%`. This means every edit is non-destructive.

## Features

### Library and organization

- **Scan** your music folders into a fast, searchable track index.
- **All Tracks**, the whole library on one surface, with filter chips
  (artist, album, genre, year), grouping, search, and list or cards views.
- **Albums, singles, and playlists.** Curate collections, reorder tracks, and
  keep a slot-based playlist model, where a track can appear more than once.
- **Unsorted workspace** for triaging freshly imported material.
- A configurable **Home** with per-mode layouts, and a **Player / Organizer /
  Both** mode switch that tailors the sidebar to what you are doing.
- **History** of what you have played, most-recent and most-played.
- **Covers workspace** that shows which folders and albums still need art, with
  one-click assignment from loose images, auto-matching by filename, and
  pick-from-folder.
- A **per-track edit layer**, so your changes overlay the file's tags without
  touching the originals until you export or write them.
- **Write your tags into your files** when you want to (FLAC, MP3, M4A and WAV).
  You see the changes first, and the originals are kept so you can put them back.
- A **Genres page** to search, rename, merge and remove genres.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/home-dark-readme.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/media/home-light-readme.png">
    <img src="docs/media/home-dark-readme.png" alt="Plisto's Home: a Spin an album box with a record sliding out of its sleeve, recently played and most played tracks, an album to play next, old favourites to rediscover, and favourites." width="100%">
  </picture>
</p>

### Browse

- **Flip through your albums** on a 3D shelf with the scroll wheel or the arrow
  keys. Stop on one and its record slides out of the sleeve.
- Optionally, **hear a quiet snippet** of a random track while you linger, so you
  can pick by ear. Play continues what you heard and carries the record into the
  Player.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/browse-dark-readme.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/media/browse-light-readme.png">
    <img src="docs/media/browse-dark-readme.png" alt="The Browse shelf resting on the album Moonwell, its record slid halfway out of the sleeve, with the neighbouring albums angled away on either side and the track list below." width="100%">
  </picture>
</p>

### Tags and filenames

- **Bulk tag editing**, **title cleaning** (it strips the `(128kbit_AAC)` style
  cruft), and a **filename-to-metadata extractor** (the reverse of the export
  naming grammar).
- **Per-track cover art**, with folder-wide and album-wide assignment.

### Player

- Native in-app playback (Rust `symphonia` decode into `rodio` output), not a
  browser audio element.
- Now-playing surfaces everywhere it makes sense: a sidebar **mini-player**, a
  full **Player** destination (big cover, seek, transport, and a live up-next
  queue), a **system-tray** block, and a frameless, always-on-top **pop-out
  widget**.
- **Audio-reactive visualizers**, from calm meadows and fireflies to neon
  highways, black holes and tape machines, fed straight from the audio engine. The cover can
  sit in the middle or tuck into a corner.
- **Queue management**: add to queue, drag to reorder, remove, shuffle, and
  repeat (off, the whole queue, or a single track).
- **Output-device selection**, with follow-the-default behavior.

### Lyrics

- **Synced lyrics** beside the queue, and **karaoke** on the full-screen stage,
  read from `.lrc` files next to your music or from the tags.
- A **Lyrics workspace** to write and time your own: tap along to stamp each line,
  then fine-tune its start and end on a zoomable waveform. Save them beside the
  music, inside the file, or both.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/karaoke-dark-readme.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/media/karaoke-light-readme.png">
    <img src="docs/media/karaoke-dark-readme.png" alt="Karaoke on Plisto's full-screen stage: the current lyric line large in the middle, the next line below it, over a night meadow full of fireflies, with the album cover and track title in the top-left corner." width="100%">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/lyrics-editor-dark-readme.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/media/lyrics-editor-light-readme.png">
    <img src="docs/media/lyrics-editor-dark-readme.png" alt="The Lyrics editor in Timing mode: a list of timestamped lines with one selected, and the line tuner below showing that line's start and end handles on a zoomable waveform." width="100%">
  </picture>
</p>

### Track Editor (splicer and cropper)

- **Split** one file into several at cut points (manual, silence-detected, `.cue`
  import, or embedded chapters), or **trim** leading and trailing silence.
- **Lossless per format.** Plisto stream-copies the encoded frames rather than
  re-encoding, so cuts introduce no quality loss. Supported formats are **WAV**
  (sample-exact), **FLAC**, **MP3**, **m4a/AAC**, and **Opus**. There is no
  FFmpeg; the cut engine is pure Rust.

### Export and device sync

- **Token-based export** with configurable folder and file naming,
  album-structured output, and playlist export (`.m3u` or `.m3u8`, in place or as
  a portable copy).
- **Direct-to-device (MTP) export on Windows.** Copy a curated selection straight
  onto a connected phone, with progress and cancel, including an update-in-place
  merge mode.

## Plugins

Plisto can be extended with plugins. Install one from **Settings > Plugins**,
from a folder or a `.plistoplugin` file. A plugin can add its own page and
sidebar entries, run in the background, and play audio through Plisto's player.
A native plugin can also ship its own program that runs next to Plisto.

Plisto does not review plugins. Before you turn one on, Plisto shows what it
asks for, so install only plugins you trust. **Safe mode** starts Plisto with
every plugin off for one session.

To write a plugin, start with the [plugin kit](./plugin-kit/README.md). It has
the guides, the API reference, the SDK, and three example plugins.

## Tech stack

- **[Tauri 2](https://tauri.app/)** gives Plisto a Rust core behind a WebView2
  interface, which keeps the installer small and the app native.
- **Rust** owns the library index and scan pipeline, the audio engine, the
  lossless cut engine, and the exporters. Key crates: `rusqlite`, `symphonia`,
  `rodio`, `lofty`, `image`, `walkdir`, `rayon`.
- **React 19, TypeScript, and Vite**, with **Zustand** for state, CSS Modules on
  a design-token system, and **`@dnd-kit`** for drag-reordering.

## Building from source

**Prerequisites**

- [Rust](https://www.rust-lang.org/tools/install) (stable toolchain)
- [Node.js](https://nodejs.org/) (LTS)
- Tauri's platform prerequisites. On Windows that means the **WebView2 runtime**
  and the **MSVC C++ build tools**. See the
  [Tauri prerequisites guide](https://tauri.app/start/prerequisites/).

**Run in development**

```bash
npm install
npm run tauri dev
```

**Build installers**

```bash
npm run tauri build
```

The NSIS (`.exe`) and WiX (`.msi`) installers are written to
`src-tauri/target/release/bundle/`.

**Tests and checks**

```bash
npm run test                                      # frontend unit tests (Vitest)
npx tsc --noEmit                                  # frontend type-check
cargo test --manifest-path src-tauri/Cargo.toml   # Rust tests
```

## Platform support

Plisto is currently built and supported on **Windows (x64)**. The Tauri and Rust
core is largely cross-platform, but some features are Windows-specific today. The
MTP device export and the pop-out widget's window styling both use the Windows
APIs, so macOS and Linux are not yet packaged.

## License

Plisto's source code is licensed under the **GNU Affero General Public License
v3.0**. See [`LICENSE`](./LICENSE). In short: you are free to use, study, modify,
and redistribute it, but any distributed or network-hosted version (modifications
included) must make its complete corresponding source available under the same
license.

The name "Plisto" and the Plisto logo are **© 2026 Florian Douay, all rights
reserved**, and are not covered by the AGPL. If you distribute a modified version,
please give it a different name and remove the Plisto branding. See
[`NOTICE`](./NOTICE).

Third-party components are licensed under their own permissive, AGPL-compatible
terms. See [`THIRD_PARTY_LICENSES.md`](./THIRD_PARTY_LICENSES.md).

## Acknowledgements

Plisto stands on a deep stack of open-source work: the Tauri, Rust, and React
ecosystems, and in particular the
[Symphonia](https://github.com/pdeljanov/Symphonia) decoders and
[rodio](https://github.com/RustAudio/rodio) that make its audio features
possible. Thank you to everyone who builds and maintains those.
