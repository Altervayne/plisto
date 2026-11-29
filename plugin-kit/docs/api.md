# API reference

This page lists every method a plugin can call, the error codes, the events a page receives and the
SDK's own members. Keep it open while you code. The UI methods (toast, confirm, chips, sidebar, open page)
have longer explanations in [UI surfaces](ui-surfaces.md) and the [sidebar guide](sidebar.md).

## How a call works

Your page calls `plisto.call(method, args)`, or one of the helpers that wrap it. The SDK posts a message
to Plisto, Plisto checks the call and answers with a result or an error. Every result is JSON. Every
helper returns a promise.

Plisto checks each call in this order: the plugin is enabled and running (else `unavailable`), the
plugin's overall rate budget, the method exists (else `unknown_method`), the arguments are not too large,
the plugin holds the capability the method needs (else `denied`), the method's own rate budget, and the
limit on calls in flight (else `busy`).

Limits that apply to every call:

- A method name is two to four lowercase dotted parts, such as `storage.get`. Anything else is
  `invalid_args`.
- Arguments are a JSON object. From a page they are serialized to at most 262,144 characters; from a native
  program's `host_call`, to at most 1,048,576 bytes. Beyond that the call is `too_large`.
- One page may have 32 calls waiting for an answer, and a plugin may have 16 in flight at once. Past that,
  calls are refused `busy`. An open toast or prompt counts as a call in flight.
- A call is answered to the page that made it. If the page closes first, the answer is dropped.
- Calls from all of a plugin's pages share the budgets below.
- A page that does not use the SDK sends the same calls as `plisto:call` messages: see the
  [bridge reference](bridge.md). Every number in this reference is also in [limits](limits.md).

## Rate budgets

Each budget is a token bucket per plugin: a capacity (the burst you may make at once) and a refill rate.
Every call spends one token from the "all" budget and one from its own class. A refused call rejects with
`rate_limited` and `retryAfterMs`, the time to wait. The budgets belong to the plugin: a native program's
exit or restart does not refill them, and only disabling, uninstalling or updating the plugin does.

| Class | Used by | Capacity | Refill |
| --- | --- | --- | --- |
| all | every call | 100 | 50 per second |
| ambient | `app.info`, `app.methods`, `events.subscribe` | 10 | 2 per second |
| storage read | `storage.get`, `storage.keys`, `storage.usage` | 60 | 30 per second |
| storage write | `storage.set`, `storage.remove`, `storage.clear` | 20 | 5 per second |
| log | `log.write` | 40 | 10 per second |
| toast | `ui.toast` | 3 | 1 per 10 seconds |
| confirm | `ui.confirm` | 1 | 1 per 10 seconds |
| chips | `ui.chips` | 10 | 4 per second |
| sidebar | `ui.sidebar.update` | 20 | 10 per second |
| nav | `ui.open_page` | 3 | 1 per second |
| library read | `library.*` except `library.cover` | 60 | 30 per second |
| cover | `library.cover` | 30 | 10 per second |
| playback read | `playback.state`, `playback.queue`, `stream.state` | 20 | 10 per second |
| play | the other `playback.*` methods, `queue.*` | 10 | 5 per second |
| stream | `stream.play`, `stream.pause`, `stream.resume`, `stream.stop` | 4 | 1 per second |
| stream update | `stream.update` | 10 | 1 per second |
| stream push | `stream.push`, `stream.end` | 60 | 30 per second |
| net | `net.fetch`, `net.socket.open` | 30 | 10 per second |
| net send | `net.socket.send`, `net.socket.close`, `net.abort`, `net.stream.cancel` | 40 | 20 per second |
| net stream | `net.stream.ack`, `net.socket.ack` (both issued by the SDK, not by authors) | 40 | 20 per second |
| relay | `plugin.*`: a native plugin's page calling its program | 40 | 20 per second |
| sidebar click | The user's clicks on a toggle or action item (not a method) | 5 | 5 per second |
| page event | A native program's `page_event` messages to its page (not a method) | 20 | 20 per second |

The last two rows are not methods, so they spend nothing from the "all" budget. A click past the budget is
refused and never reaches the plugin. A page event past the budget is dropped and counted.

## Methods

Each entry gives the method, the capability it needs, its arguments, its result and its errors. Every
method can also fail with `rate_limited`, `busy`, `too_large` (arguments over the size limit),
`unavailable` and `invalid_args` (arguments that are not an object); these are not repeated below unless
the method has its own reason for them.

### `app.info`

Needs: nothing. Class: ambient. Helper: `plisto.app.info()`.

Arguments: none. Result:

| Field | Type | Meaning |
| --- | --- | --- |
| `api_version` | number | The API version. Currently `1`. |
| `plisto_version` | string | The running Plisto version. |
| `plugin_id` | string | Your plugin's id. |
| `plugin_version` | string | The version of your plugin that Plisto is serving. |
| `locale` | string | `"en"` or `"fr"`. |
| `theme` | string | `"light"` or `"dark"`. |
| `app_mode` | string | `"player"`, `"organizer"` or `"both"`. |
| `tier` | string | `"ui"` or `"native"`. |
| `granted` | string[] | The capabilities the user approved. |

The same object is what `plisto.ready` resolves with. `plisto.info` holds the latest copy.

```js
const info = await plisto.app.info();
console.log(info.locale, info.theme);
```

### `app.methods`

Needs: nothing. Class: ambient. Helper: `plisto.app.methods()`.

Arguments: none. Result: `{ api_version, methods, topics }`, where `methods` is the sorted list of every
method name this Plisto answers and `topics` is the sorted list of the app event topics it offers (see
[events](events.md)). A Plisto without events has no `topics` field.

```js
const { methods, topics } = await plisto.app.methods();
```

For a quick check use `plisto.has(name)` instead (see Feature detection), or `plisto.events.topics()` for the
topic names.

### `events.subscribe`

Needs: nothing of its own; each topic needs the capability that reading it needs (`playback.read` for
`now_playing`, `playback_state` and `queue`, `library.read` for `library_changed`, nothing for `theme`,
`locale` and `app_mode`). Class: ambient. Helper: `plisto.events.subscribe(topics)`.

Arguments: `{ topics }`, an array of 0 to 16 topic names; a name repeated is counted once. The call replaces
the whole set of the side that made it, a page or a native program, and `[]` clears it. Result:
`{ topics, current }`: the accepted topics, sorted, and the current value of each accepted topic but
`library_changed`. A topic whose value could not be read is left out of `current`. The helper hands each
value in `current` to the `plisto.events.on` handlers before it resolves.

Errors:

- `invalid_args`: `topics` is not an array of strings, holds more than 16, names an unknown topic, or names
  `stream`, which is reserved.
- `denied`: a topic needs a capability the plugin does not hold. The message names the topic, and the
  previous set is kept.
- `unavailable`: the plugin is not being served.
- `unknown_method`: this Plisto has no events.

A refused call changes nothing. The [events guide](events.md) has every topic, its payload and its pace.

```js
plisto.events.on("queue", ({ length }) => showCount(length));
await plisto.events.subscribe(["queue", "theme"]);
```

### `storage.get`

Needs: `storage`. Class: storage read. Helper: `plisto.storage.get(key, fallback)`.

Arguments: `{ key }`. Result: `{ found, value }`. When the key does not exist, `found` is `false` and
`value` is `null`. This is not an error. The helper returns `value` when found and your `fallback`
otherwise.

Errors: `invalid_args` (the key is not a string, is empty, is over 128 bytes or has a control character).

```js
const theme = await plisto.storage.get("theme", "auto");
```

### `storage.set`

Needs: `storage`. Class: storage write. Helper: `plisto.storage.set(key, value)`.

Arguments: `{ key, value }`. `value` is any JSON value, `null` included, and must be present. Result:
`{ usage }`, the stored size in bytes after the write.

Errors:

- `invalid_args`: bad key, or `value` is missing.
- `too_large`: the value is over 131,072 bytes once serialized, or the write would take your storage past
  the 1,048,576 byte quota. A refused write changes nothing.
- `unavailable`: the file could not be written.

```js
await plisto.storage.set("settings", { volume: 0.8, shuffle: true });
```

### `storage.remove`

Needs: `storage`. Class: storage write. Helper: `plisto.storage.remove(key)`.

Arguments: `{ key }`. Result: `{ removed, usage }`. `removed` is `false` when the key did not exist.

Errors: `invalid_args`.

### `storage.keys`

Needs: `storage`. Class: storage read. Helper: `plisto.storage.keys(prefix)`.

Arguments: `{ prefix? }`. The prefix follows the key rules except that it may be empty. Result:
`{ keys }`, the matching keys sorted in byte order.

Errors: `invalid_args` (a prefix that is not a string, is over 128 bytes or has a control character).

```js
const { keys } = await plisto.storage.keys("cache/");
```

### `storage.clear`

Needs: `storage`. Class: storage write. Helper: `plisto.storage.clear()`.

Arguments: none. Result: `{ usage }`. Removes every key.

### `storage.usage`

Needs: `storage`. Class: storage read. Helper: `plisto.storage.usage()`.

Arguments: none. Result: `{ usage, quota }`, both in bytes. The quota is 1,048,576.

Storage limits in one place:

| Limit | Value |
| --- | --- |
| Key | 1 to 128 bytes of UTF-8, no control characters |
| Value | any JSON, up to 131,072 bytes serialized |
| Total per plugin | 1,048,576 bytes |

Storage is kept per plugin and survives restarts and updates. It is removed on uninstall only if the user
ticks the box to delete it, and a later install under the same id starts with the kept data unless the user
ticks "Delete that data before installing" (see [lifecycle](lifecycle.md#uninstall)). Treat what you read
as possibly stale or written by another plugin. If Plisto finds the storage file damaged, it moves it aside to `kv.json.bad`,
starts empty and notes it in your log.

### `log.write`

Needs: nothing. Class: log. Helpers: `plisto.log.debug(text)`, `.info`, `.warn`, `.error`.

Arguments: `{ level, text }`. `level` is `"debug"`, `"info"`, `"warn"` or `"error"`. `text` is a string.
Result: `{ truncated }`.

Plisto replaces line breaks and other control characters with spaces and cuts the text to 2,048 bytes
(`truncated` is then `true`). See [lifecycle](lifecycle.md) for the file and where to find it.

Errors: `invalid_args` (unknown level, or `text` is not a string), `unavailable`.

```js
plisto.log.info("sync started");
```

### `ui.toast`

Needs: `ui.toast`. Class: toast. Helper: `plisto.ui.toast(text, { action }?)`.

Arguments: `{ text, action? }`. `text` is 1 to 140 characters. `action` is the label of an optional button,
1 to 24 characters. Result, when the toast leaves the screen: `{ result: "dismissed" }` or
`{ result: "action", gesture }`.

Errors: `invalid_args` (blank text, control or invisible characters), `too_large` (over a length cap),
`busy` (the plugin already has a toast open, or 16 are open).

Details, queueing and gestures are in [UI surfaces](ui-surfaces.md).

```js
const r = await plisto.ui.toast("Sync finished", { action: "Details" });
```

### `ui.confirm`

Needs: `ui.confirm`. Class: confirm. Helper: `plisto.ui.confirm(args)`.

Arguments: `{ title, body, confirm_label, cancel_label?, gesture? }`. `title` 1 to 60 characters, `body` 1
to 300, `confirm_label` and `cancel_label` 1 to 24. `gesture` is a token from a recent click (at most 64
bytes). Result: `{ answer }` where `answer` is a boolean. The helper resolves `true` or `false`.

Errors: `invalid_args`, `too_large`, `busy` (you already have a prompt open, or 16 are open across plugins),
`denied` with `reason: "no_gesture"` (see the prompt gate), `timeout` (nobody answered in 5 minutes).

```js
const yes = await plisto.ui.confirm({ title: "Delete cache?", body: "This frees 2 GB.", confirm_label: "Delete" });
```

### `ui.chips`

Needs: `ui.chips`. Class: chips. Helper: `plisto.ui.chips(chips)`.

Arguments: `{ chips }`, an array of at most 2 chips. Each chip has exactly one of `text` (1 to 12
characters) or `count` (an integer from 0 to 2147483647), and an optional `tone` of `"neutral"` (the
default), `"accent"` or `"warn"`. An empty array clears the chips. Result: `{}`.

Errors: `invalid_args` (both or neither of `text` and `count`, a bad tone, blank text), `too_large` (more
than 2 chips, text over 12 characters).

```js
await plisto.ui.chips([{ text: "3 devices" }, { count: 2, tone: "accent" }]);
```

### `ui.sidebar.update`

Needs: `ui.sidebar`. Class: sidebar. Helper: `plisto.ui.sidebar.update(itemId, state)`.

Arguments: `{ item_id, state }`. `item_id` is the id of an item declared in your manifest. `state` fits
that item's type; every update replaces the whole state. Result: `{}`.

Errors: `not_found` (the item is not declared, or the manifest has no sidebar block), `invalid_args` (the
state does not fit the item), `too_large` (text over its cap).

The state shapes are in the [sidebar guide](sidebar.md).

```js
await plisto.ui.sidebar.update("sync", { text: "Synced", tone: "neutral" });
```

### `ui.open_page`

Needs: nothing. Class: nav. Helper: `plisto.ui.openPage(route?, gesture?)`.

Arguments: `{ route?, gesture? }`. `route` is `null` (the page's start) or 1 to 64 visible ASCII
characters. `gesture` is a token from a recent click. Result: `{}`.

Errors: `invalid_args` (bad route or gesture), `denied` with `reason: "no_gesture"`.

It opens your own page only. Plisto may still not show it, for example when the current app mode hides
the plugin; the call does not say. See [UI surfaces](ui-surfaces.md).

```js
await plisto.ui.openPage("settings");
```

### Library data

The `library.*` methods read the user's library. They never change it. What they return is what Plisto
shows:

- A track's title and artist are the user's edits where there are some, else the file's tags.
- A track filed in an album shows the album's title, album artist and year. A track filed as a single, or
  not filed, shows its own edits over the single's fields or its file's tags.
- Tracks missing on disk never appear, and do not count in an album's or playlist's `track_count`.
- No result names a file, a folder or a drive. Tracks, albums and playlists are known by number ids.

A track object:

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | number | The track's id. |
| `title`, `artist` | string or `null` | |
| `album`, `album_artist` | string or `null` | Resolved as above. |
| `year` | number or `null` | Resolved as above. |
| `track_no` | number or `null` | The position in its album, or the file's track number for a track in none. |
| `disc_no` | number or `null` | |
| `duration_secs` | number or `null` | |
| `genres` | string[] | The track's genres in display order. |
| `album_id` | number or `null` | The album or single the track is filed into. |
| `stars` | number or `null` | The rating Plisto shows, 1 to 5: the user's own where they set one, else the file's. `null` when the track is unrated. |
| `favourite` | boolean | Whether the track is in the user's favourites. |

An album object: `{ id, kind, title, album_artist, year, track_count }`, where `kind` is `"album"` or
`"single"`. A playlist object: `{ id, name, description, track_count }`, where `track_count` is the
number of tracks the playlist plays; a track listed twice counts twice.

#### Album entries

From Plisto 2.7.1, a playlist holds entries: a track, or a whole album. An album entry plays the album's
tracks in album order and follows the album as the user edits it. It can keep its order: its tracks then
play together, in album order, also under shuffle. Every method that reads a playlist's tracks sees an
album entry as its tracks, in place: `library.playlist_tracks`, `track_count` and the `queue.*` methods.
`library.playlist_entries` lists the entries themselves.

#### Paging

The list methods return one page at a time: `{ items, next_cursor }`. Pass `next_cursor` back as `cursor`,
with the same `sort`, to get the next page. `next_cursor` is `null` on the last page.

- `limit` is 1 to 200; the default is 50.
- Each page continues after the last row of the previous one, in the sort's order. A track added or
  removed between two calls does not make a page repeat or skip the other rows.
- Treat a cursor as an opaque string. A cursor is valid only for the same list, sort and container (the
  album or playlist) it came from. A cursor that is changed, or used anywhere else, is `invalid_args`. A
  cursor is not tied to the session; a stale one starts after the place of the row it names, which is
  not always the same row (see below).
- A page of `library.playlist_tracks` can end inside an album entry, and the next page goes on from that
  track. A cursor from Plisto 2.7.0 still works: it goes on after the whole entry it names.
- In a playlist, what stays stable between two calls is a track added to or removed from the playlist,
  and a track added to or removed from an album the playlist holds as an entry. A change that renumbers
  the playlist is not: the user reordering it or unpacking an album entry into tracks, or an album
  entry turning into tracks because its album was deleted. After one, the next page may repeat or skip
  tracks; it is still a valid page. To read a playlist consistently, start again from the first page
  when a `library_changed` event reports `playlists` while you page.

```js
let cursor = null;
do {
  const page = await plisto.library.tracks({ sort: "title", cursor, limit: 200 });
  page.items.forEach(render);
  cursor = page.next_cursor;
} while (cursor);
```

### `library.tracks`

Needs: `library.read`. Class: library read. Helper: `plisto.library.tracks(options?)`.

Arguments: `{ sort?, cursor?, limit? }`. `sort` is `"id"` (the default), `"title"` or `"artist"`; the text
sorts ignore ASCII case. Result: a page of tracks.

Errors: `invalid_args` (unknown sort, a bad cursor, a limit out of range).

### `library.tracks_by_id`

Needs: `library.read`. Class: library read. Helper: `plisto.library.tracksById(ids)`, which resolves the
array.

Arguments: `{ ids }`, at most 200 integers. Result: `{ items }`, the tracks found, in the order asked. An id
that is unknown or missing on disk is left out; this is not an error.

Errors: `invalid_args` (not an array of integers), `too_large` (more than 200 ids).

### `library.albums`

Needs: `library.read`. Class: library read. Helper: `plisto.library.albums(options?)`.

Arguments: `{ sort?, kind?, cursor?, limit? }`. `sort` is `"id"` (the default), `"title"` or `"artist"`
(the album artist). `kind` is `"album"`, `"single"` or `null` for both. Result: a page of albums.

Errors: `invalid_args`.

### `library.album`, `library.playlist`

Needs: `library.read`. Class: library read. Helpers: `plisto.library.album(id)`,
`plisto.library.playlist(id)`.

Arguments: `{ id }`. Result: the album or playlist object.

Errors: `invalid_args` (`id` is not an integer), `not_found`.

### `library.album_tracks`, `library.playlist_tracks`

Needs: `library.read`. Class: library read. Helpers: `plisto.library.albumTracks(id, options?)`,
`plisto.library.playlistTracks(id, options?)`.

Arguments: `{ id, cursor?, limit? }`. Result: a page of tracks in the album's or playlist's own order (an
album: disc, then track number). The only sort is `"position"`. A track listed twice in a playlist appears twice.
A playlist's album entry appears as its tracks, in album order, at the entry's place.

Errors: `invalid_args`, `not_found` (no such album or playlist).

### `library.playlist_entries`

Needs: `library.read`. Class: library read. Helper: `plisto.library.playlistEntries(id, options?)`.
Plisto 2.7.1 or newer: check `plisto.has("library.playlist_entries")`.

Arguments: `{ id, cursor?, limit? }`. Result: a page of the playlist's entries in playlist order. The only
sort is `"position"`. An entry:

| Field | Type | Meaning |
| --- | --- | --- |
| `entry_id` | number | The entry's id, stable while it stays in the playlist. |
| `kind` | string | `"track"` or `"album"`. |
| `id` | number | The track id or the album id. |
| `keep_order` | boolean | The album's tracks play together, in album order, also under shuffle. Always `false` for a track. |

A track entry whose track is missing on disk is left out. An album entry is always listed; read its tracks
with `library.album_tracks`.

Errors: `invalid_args`, `not_found` (no such playlist).

```js
const { items } = await plisto.library.playlistEntries(playlist.id);
const albums = items.filter((e) => e.kind === "album");
```

### `library.playlists`

Needs: `library.read`. Class: library read. Helper: `plisto.library.playlists(options?)`.

Arguments: `{ sort?, cursor?, limit? }`. `sort` is `"id"` (the default) or `"name"`. Result: a page of
playlists.

Errors: `invalid_args`.

### `library.cover`

Needs: `library.read`. Class: cover. Helper: `plisto.library.cover(kind, id, size?)`, which resolves the URL.

Arguments: `{ kind, id, size }`. `kind` is `"track"`, `"album"` or `"playlist"`. `size` is `"thumb"`,
`"grid"` or `"detail"`, an image whose longest edge is 128, 256 or 512 pixels. Result: `{ data_url }`, a
`data:image/jpeg;base64,...` URL to put in an `<img>`, or `null` when there is no cover. It is the cover
Plisto shows: a playlist has one only when the user set one.

Errors: `invalid_args`, `not_found` (no such item, or a track missing on disk), `too_large` (the image is
over 262,144 bytes).

```js
img.src = (await plisto.library.cover("album", album.id, "grid")) ?? "placeholder.svg";
```

### Playback

`playback.state` and `playback.queue` read what is playing. The other `playback.*` methods and the
`queue.*` methods control the player; they act at once, as a click in Plisto would, and resolve as soon as
the player has the command. A track the user opened straight from a file is not in the library: its id
reads as `null`.

### `playback.state`

Needs: `playback.read`. Class: playback read. Helper: `plisto.playback.state()`.

Arguments: none. Result:

| Field | Type | Meaning |
| --- | --- | --- |
| `playing` | boolean | |
| `track_id` | number or `null` | The current track, or `null` when there is none or it was opened from a file. |
| `track` | track or `null` | The current track as `library.tracks` gives it; also `null` when it is missing on disk. |
| `position_secs`, `duration_secs` | number | |
| `volume` | number | 0 to 1. |
| `repeat` | string | `"off"`, `"all"` or `"one"`. |
| `shuffle` | boolean | |
| `queue_index` | number | The current track's place in the queue. |
| `queue_length` | number | |
| `stream` | object or `null` | The plugin stream that plays now, whoever owns it: `{ title, artist, live, mine }`, `mine` true when the caller owns it. `null` when none plays. While one plays, `track_id` and `track` are `null`. |

The position is a snapshot; read it again to follow playback, or subscribe to `playback_state` and work the
position out between events (see [events](events.md#following-the-play-head)).

### `playback.queue`

Needs: `playback.read`. Class: playback read. Helper: `plisto.playback.queue()`.

Arguments: none. Result: `{ track_ids, index, blocks? }`: the queue's ids in play order (shuffled when
shuffle is on), `null` for a track opened from a file, and the current track's index.

`blocks` lists the runs of tracks that play together, such as an album entry that keeps its order, as
`{ start, length }` spans over `track_ids`; the `null` entries count. A block holds at least two tracks.
It is left out when the queue holds none, and always by a Plisto before 2.7.1, which has no blocks. To
tell the two apart, check `plisto.has("library.playlist_entries")`: when it is `true`, Plisto reports
blocks, and a missing `blocks` means the queue has none.

Shuffle moves a block as a whole and keeps its tracks in album order. So under shuffle, a play that starts
inside a block starts with that block and its earlier tracks count as played: `index`, and the `queue`
event's `index`, can be above 0 right after the play.

### `playback.toggle`, `playback.pause`, `playback.resume`, `playback.next`, `playback.prev`

Needs: `playback.control`. Class: play. Helpers: `plisto.playback.toggle()`, `.pause()`, `.resume()`,
`.next()`, `.prev()`.

Arguments: none. Result: `{}`. `toggle` plays when paused and pauses when playing.

### `playback.seek`

Needs: `playback.control`. Class: play. Helper: `plisto.playback.seek(secs)`.

Arguments: `{ secs }`, a number of at least 0. Result: `{}`. A position past the end of the current track
is held to the track's length.

Errors: `invalid_args`.

### `queue.play`, `queue.add`, `queue.play_next`

Needs: `playback.control` and `library.read`, both; with either missing the call is `denied`. Class: play.
Helpers: `plisto.queue.play(source, start?)`,
`plisto.queue.add(source)`, `plisto.queue.playNext(source)`.

Arguments: exactly one source, `{ track_ids }` (at most 500 integers), `{ album_id }` or
`{ playlist_id }`, plus `start` for `queue.play`. Result: `{ queued }`, the number of tracks sent to the
player. When it is 0, nothing changes.

- `queue.play` replaces the queue and plays from `start`, an index into the source as given (default 0).
  If that track is left out, playback starts at the next one.
- `queue.add` appends to the end of the queue, and starts playing when nothing is.
- `queue.play_next` inserts right after the current track, and starts playing when nothing is. When the
  current track is in a block, the tracks go after the end of the block, whatever the source, a track
  list included. `{ queued }` counts the tracks sent, as for any source.

An album plays in album order, a playlist in playlist order. Tracks missing on disk, and ids that are not
library tracks, are left out. A playlist's album entries play as their tracks, and `start` counts those
tracks. An album entry that keeps its order goes to the player as a block (see `playback.queue`); an
`album_id` source or a track list makes no block.

Errors: `denied` (`playback.control` or `library.read` is not held), `invalid_args` (no source, more than one, or a bad id or start), `too_large` (more than 500
`track_ids`), `not_found` (no such album or playlist).

```js
await plisto.queue.playNext({ album_id: 12 });
await plisto.queue.play({ track_ids: [5, 9, 3] }, 1);
```

### `plugin.*` (native plugins)

Needs: nothing. Class: relay (40 at once, then 20 per second). Helper: `plisto.plugin.call(name, args?)`.

A native plugin's page calls its own program. `plisto.plugin.call("ping", args)` sends the program a
`call` for `ping`, and resolves with what the program answers. The name is one to three dotted parts of
lowercase letters, digits and `_`, each part starting with a letter; with the `plugin.` prefix the whole
name is at most 64 characters. `args` is any JSON object. The [native guide](native.md) has the program's
side.

Errors: `plugin_error` (the program answered with an error; its text is the message), `timeout` (no
answer within 10 seconds), `unavailable` (the program is not running, or stopped while the call waited),
`busy`, `too_large`, `invalid_args` (a bad name). A UI plugin gets `unknown_method`.

```js
try {
  const answer = await plisto.plugin.call("ping", {});
} catch (e) {
  if (e.code === "plugin_error") console.log("the program said: " + e.message);
}
```

### Network

The network methods are `net.fetch`, `net.abort`, `net.stream.ack`, `net.stream.cancel`, `net.socket.open`,
`net.socket.send`, `net.socket.ack` and `net.socket.close`. The two `ack` methods tell Plisto how many
bytes of a streamed body or of socket messages the page has taken; the SDK sends them for you, and a page
without the SDK sends them too (see the [bridge reference](bridge.md)). Use the `plisto.net` helpers rather than calling them with
`plisto.call`: a fetch carries its body beside the arguments, and streams and sockets deliver their data as
events the SDK reads for you. The [network guide](network.md) has the arguments, limits and errors, and
lists the few parts that are not reachable from Plisto's interface yet.

### Streams

The stream methods play audio a plugin hands Plisto: a URL Plisto fetches, or bytes the plugin pushes. They
need `playback.stream`; a URL also needs `network`.

| Method | Helper | Arguments | Result |
| --- | --- | --- | --- |
| `stream.play` | `plisto.stream.play(args)` | `source`, `title` and optional metadata | `{ item, state }` |
| `stream.update` | `plisto.stream.update(item, fields)` | `item` and the fields to change | `{}` |
| `stream.push` | `plisto.stream.push(item, bytes)` | `item`, `data_b64` of at most 64 KiB | `{ buffered_ms, room }` |
| `stream.end` | `plisto.stream.end(item)` | `item` | `{}` |
| `stream.pause`, `stream.resume`, `stream.stop` | `plisto.stream.pause(item)` and so on | `item` | `{}` |
| `stream.state` | `plisto.stream.state()` | none | the item, its state and `last_end` |

`plisto.stream.pushFrom(item, readable)` writes a `ReadableStream` of bytes into a push item. A start needs no
user action, pauses and parks the user's music, and replaces any stream that plays. The
[stream guide](stream.md) has the arguments, the events, every way a stream ends and the limits.

## Error codes

Every failure rejects with a `PlistoError` whose `code` is one of twelve values:

| Code | Meaning |
| --- | --- |
| `denied` | The plugin does not hold the capability the method needs, or a prompt or page-open call had no open page and no valid gesture (then `reason` is `"no_gesture"`). |
| `rate_limited` | A budget is empty. `retryAfterMs` says when to retry. |
| `invalid_args` | The arguments are malformed: wrong type, missing field, a key or text that breaks the rules, an unknown level, a state that does not fit its item, a method name that is not valid. |
| `too_large` | The arguments, a value, a text, a list of ids, a cover image or the storage quota is over its limit, or more than 2 chips. |
| `not_found` | The target does not exist, for example a sidebar item the manifest does not declare. |
| `unknown_method` | This version of Plisto does not have the method. |
| `busy` | Too many calls are waiting, or a prompt or toast slot is taken. |
| `timeout` | No answer within the call's timeout (raised by the SDK), or the user did not answer a prompt in 5 minutes (raised by Plisto). |
| `unavailable` | Plisto cannot serve the plugin right now: it is disabled, updating or broken, or the call could not be delivered. |
| `network` | A network request failed. `reason` says how: `dns`, `connect`, `tls`, `protocol`, `closed`, `redirect`, `handshake`, `stalled` or `proxy`. See the [network guide](network.md). |
| `aborted` | A network request or stream was ended before it finished. `reason` is `abort`, `frame_gone` or `stopped`. |
| `plugin_error` | A native plugin's program answered a `plisto.plugin.call` with an error. The message is the program's own text, cut to 200 characters. |

`reason` is `null` unless Plisto gives one: `"no_gesture"` with `denied`, and the reasons listed in the
[network guide](network.md) for the network methods. Branch on `code`. Use `reason` to tell a missing gesture
from a missing capability, or one network failure from another.

```js
try {
  await plisto.storage.set("k", 1);
} catch (e) {
  if (e.code === "rate_limited") setTimeout(retry, e.retryAfterMs);
  else plisto.log.error("storage failed: " + e.code);
}
```

Messages on errors are fixed English text meant for you, not for display to the user.

## Feature detection

`plisto.has(name)` is `true` when Plisto listed the method at start, and `false` before `plisto.ready`
resolves. Use it, or catch `unknown_method`, before relying on a method an older Plisto may lack.

```js
await plisto.ready;
if (plisto.has("ui.toast")) { /* safe to call */ }
```

`has` says only that the method exists. It does not say that the plugin holds the capability. Check
`info.granted` for that, or catch `denied`.

No method reads audio. A native plugin reads audio through the tap and the feed (see the
[native guide](native.md)), not through `plisto.call`.

## Events

Plisto posts messages to your page; the SDK turns them into events. Subscribe with `plisto.on(event,
callback)`, which returns a function that unsubscribes.

| Event | Callback value | When |
| --- | --- | --- |
| `theme` | `"light"` or `"dark"` | The app theme changed. The SDK has already updated `data-theme` on `<html>`. |
| `visibility` | `true` or `false` | The plugin's page was shown or hidden. |
| `route` | string or `null` | The page's route changed. `plisto.route` is already updated when the callback runs. |
| `sidebar` | `{ item_id, value, gesture }` | The user clicked a toggle or action item of your sidebar section. `value` is the position the user asked for, or `null` for an action. |

Notes:

- `route` is meaningful only while `plisto.pageOpen` is true. A closed page does not hear route changes.
- The `sidebar` event reaches your page only after it has initialised. A click while your page is not
  running is dropped and never replayed.
- A callback that throws does not stop other callbacks.
- Your page cannot send these messages to Plisto.

```js
plisto.on("theme", (theme) => console.log("theme is now " + theme));
plisto.on("sidebar", ({ item_id, value, gesture }) => { /* see the sidebar guide */ });
```

A native plugin's page also hears its program's page events. Subscribe by topic with
`plisto.onPluginEvent(topic, callback)`, which returns a function that unsubscribes. The callback gets the
event's data. A topic is 1 to 64 characters of `a-z`, `0-9`, `_`, `.` and `-`; anything else throws
`TypeError`. Events arrive only while the page is open, and none is replayed.

```js
plisto.onPluginEvent("levels", (data) => draw(data.peak_db));
```

App events are a separate channel. `plisto.events.on(topic, callback)` listens to a topic of the [events
guide](events.md) (`now_playing`, `playback_state`, `queue`, `library_changed`, `theme`, `locale`,
`app_mode`) after `plisto.events.subscribe(topics)` asked for it, and returns an unsubscribe function. A
native program's page events never reach `events.on`, and an app event never reaches `onPluginEvent`.

```js
plisto.events.on("now_playing", ({ track }) => showTitle(track ? track.title : ""));
await plisto.events.subscribe(["now_playing"]);
```

A plugin that owns a playing stream hears its events on the topic `stream`, whatever its tier.
`plisto.onStream(callback)` subscribes to it, and returns an unsubscribe function. The callback gets
`{ item, kind, ... }` with `kind` one of `state`, `skip`, `room` and `ended`; the [stream guide](stream.md#events)
lists the fields. Do not use the topic `stream` for your own program's page events.

## The SDK

`plisto-sdk.js` defines `window.plisto` and answers Plisto's heartbeat from the moment it loads. Its
version is `plisto.sdkVersion` (`1.6.0`).

| Member | Meaning |
| --- | --- |
| `sdkVersion` | The SDK version string. |
| `ready` | Promise that resolves with the app info once Plisto has initialised the page. |
| `info` | The latest app info, or `null` before `ready`. |
| `pageOpen` | `true` while the plugin's page is on screen. `false` before `ready`. |
| `route` | The page's current route, or `null`. |
| `call(method, args?, { timeoutMs }?)` | Calls any method. Resolves with the result, rejects with `PlistoError`. |
| `has(method)` | Whether Plisto listed the method at start. |
| `on(event, callback)` | Subscribes to an event. Returns an unsubscribe function. Throws `TypeError` for an unknown event. |
| `onPluginEvent(topic, callback)` | Subscribes to a native program's page events of one topic. Returns an unsubscribe function. |
| `onStream(callback)` | Subscribes to the events of the plugin's own stream. Returns an unsubscribe function. |
| `events.subscribe(topics)` | Replaces the page's set of app event topics. Resolves `{ topics, current }`. See the [events guide](events.md). |
| `events.on(topic, callback)` | Listens to one app event topic. Returns an unsubscribe function. Throws `TypeError` for a bad topic, `stream` included. |
| `events.topics()` | Resolves the topic names this Plisto offers. |
| `plugin.call(name, args?, { timeoutMs }?)` | Calls the plugin's own native program. |
| `app.info()`, `app.methods()` | Helpers for `app.info` and `app.methods`. |
| `storage.get/set/remove/keys/clear/usage` | Helpers for the `storage.*` methods. |
| `log.debug/info/warn/error` | Helpers for `log.write`. |
| `ui.toast/confirm/chips/openPage` | Helpers for the UI methods. |
| `ui.sidebar.update(itemId, state)` | Helper for `ui.sidebar.update`. |
| `library.tracks/tracksById/albums/album/albumTracks/playlists/playlist/playlistTracks/playlistEntries/cover` | Helpers for the `library.*` methods. |
| `playback.state/queue/toggle/pause/resume/next/prev/seek` | Helpers for the `playback.*` methods. |
| `queue.play/add/playNext` | Helpers for the `queue.*` methods. |
| `stream.play/update/push/pushFrom/end/pause/resume/stop/state` | Helpers for the `stream.*` methods. Need `playback.stream`. See the [stream guide](stream.md). |
| `net.fetch/eventSource/imageUrl/revoke/socket` | Network helpers. Need `network`. See the [network guide](network.md). |
| `PlistoError` | The error class. |

Details:

- **Timeouts.** A call times out after 10 seconds unless you pass `timeoutMs` (1 to 600000). A result that
  arrives later is dropped. `ui.toast` waits up to 70 seconds and `ui.confirm` up to 310 seconds, longer
  than Plisto's own deadlines, so Plisto answers first. `plugin.call` waits up to 12 seconds, past
  Plisto's 10-second wait for the program.
- **Arguments.** `call` takes an object. Leaving it out sends `{}`. Arguments that cannot be turned into
  JSON reject with `invalid_args`.
- **`PlistoError`.** It extends `Error`. Fields: `code`, `message`, `retryAfterMs` (a number for
  `rate_limited`, else `null`) and `reason` (a string or `null`).
- **Theme and language.** At start the SDK sets `data-theme` on `<html>` from `info.theme` and `lang`
  from `info.locale`.
- **Types.** `sdk/plisto-sdk.d.ts` types `window.plisto` and every `call`. Include it in a TypeScript
  project. A call to a method the types do not know still works and returns `unknown`.

```js
const result = await plisto.call("storage.get", { key: "count" }, { timeoutMs: 3000 });
```
