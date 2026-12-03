// -- Utils Imports --
import { formatTotalLength } from "../../../lib/format";

// -- Type Imports --
import type { SpinItem } from "./spinPool";
import type { Translate } from "../../../i18n";

const DOT = " \u00b7 ";

/** The caption under the shelf: the kind, the title, and a line of what it holds. */
export interface SpinCaption {
  kicker: string;
  title: string;
  line: string;
}

/** The caption for a pick, or the nothing-to-spin caption when there is none. */
export function spinCaption(item: SpinItem | null, t: Translate): SpinCaption {
  if (!item) {
    return {
      kicker: t((d) => d.home.spinLabel),
      title: t((d) => d.home.spin.nothingTitle),
      line: t((d) => d.home.spin.nothingLine),
    };
  }
  const year = item.year != null ? [String(item.year)] : [];
  const artist = item.artist ? [item.artist] : [];
  if (item.kind === "playlist") {
    const length = item.durationSecs > 0 ? [formatTotalLength(item.durationSecs, t)] : [];
    return {
      kicker: t((d) => d.home.item.playlist),
      title: item.title,
      line: [t((d) => d.home.item.tracks, { n: item.trackCount }), ...length].join(DOT),
    };
  }
  if (item.kind === "single") {
    return { kicker: t((d) => d.home.item.single), title: item.title, line: [...artist, ...year].join(DOT) };
  }
  return {
    kicker: t((d) => d.home.item.album),
    title: item.title,
    line: [...artist, ...year, t((d) => d.home.item.tracks, { n: item.trackCount })].join(DOT),
  };
}
