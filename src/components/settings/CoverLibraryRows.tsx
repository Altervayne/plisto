// -- Framework Imports --
import { useMemo } from "react";

// -- Icon Imports --
import { Check } from "lucide-react";

// -- Component Imports --
import { Cover } from "../common/Cover/Cover";
import { SegmentedControl, type Segment } from "../common/SegmentedControl";
import { Switch } from "../common/Switch/Switch";
import { SettingRow } from "./SettingRow";

// -- Local Imports --
import catalog from "../covers/library/catalog.json";
import { coverTotal, coverlessKinds, joinParts, noArtCount, toggleStyle } from "./coverLibraryModel";
import { useCoverlessSummary } from "./useCoverlessSummary";
import { useLibraryCoverUrl } from "./useLibraryCoverUrl";

// -- State Imports --
import {
  PREF_KEYS,
  normalizeCoverAutoStyles,
  usePreference,
  usePreferencesLoaded,
  useCoverAuto,
  useSetCoverAuto,
  useSetCoverAutoStyles,
} from "../../state/preferences/store";

// -- i18n Imports --
import { useLocale, useT } from "../../i18n";

// -- Type Imports --
import type { Dict } from "../../i18n/en";
import type { CoverlessSample } from "../../types";

// -- Style Imports --
import styles from "./SettingsView.module.css";
import own from "./CoverLibraryRows.module.css";

type StyleId = keyof Dict["coverLibrary"]["styles"];

const STYLE_IDS = catalog.types.map((type) => type.id);
const COVER_COUNTS = new Map(catalog.types.map((type) => [type.id, type.covers.length]));
// One representative cover per style, shown on its chip.
const CHIP_COVERS = catalog.types.map((type) => ({ id: type.id, cover: type.covers[1 % type.covers.length].id }));

const CHIP_EDGE = 44;
const SAMPLE_EDGE = 160;

function StyleChip({
  id,
  coverId,
  chosen,
  locked,
  untitled,
  onPress,
}: {
  id: string;
  coverId: string;
  chosen: boolean;
  locked: boolean;
  untitled: string;
  onPress: () => void;
}) {
  const t = useT();
  const src = useLibraryCoverUrl(coverId, CHIP_EDGE, id, null, untitled);
  return (
    <li>
      <button type="button" className={own.chip} aria-pressed={chosen} disabled={locked} onClick={onPress}>
        <span className={own.chipArt}>
          <Cover src={src} />
        </span>
        {t((d) => d.coverLibrary.styles[id as StyleId].name)}
        {chosen ? <Check size={13} className={own.chipCheck} aria-hidden /> : null}
      </button>
    </li>
  );
}

function AutoSample({ sample, untitled }: { sample: CoverlessSample; untitled: string }) {
  const src = useLibraryCoverUrl(sample.library_id, SAMPLE_EDGE, sample.seed, sample.title, untitled);
  return (
    <div className={own.sample}>
      <Cover src={src} />
      {sample.title ? <div className={own.sampleTitle}>{sample.title}</div> : null}
    </div>
  );
}

/**
 * The Appearance row for automatic covers: the switch, the styles to draw from, and a before and after
 * strip of the user's own coverless items. Choosing styles redraws the after strip from the backend's pick.
 */
export function CoverLibraryRows() {
  const t = useT();
  const locale = useLocale();
  const loaded = usePreferencesLoaded();
  const on = useCoverAuto();
  const setOn = useSetCoverAuto();
  const setStyles = useSetCoverAutoStyles();
  const rawStyles = usePreference(PREF_KEYS.coverAutoStyles);
  const chosen = useMemo(() => normalizeCoverAutoStyles(rawStyles, STYLE_IDS), [rawStyles]);
  const summary = useCoverlessSummary(rawStyles);

  const label = t((d) => d.coverLibrary.settings.autoLabel);
  const untitled = t((d) => d.albums.untitled);
  const modes: Segment<"all" | "chosen">[] = [
    { value: "all", label: t((d) => d.coverLibrary.settings.allStyles) },
    { value: "chosen", label: t((d) => d.coverLibrary.settings.chosenStyles) },
  ];

  const kinds = summary ? coverlessKinds(summary) : [];
  const noArt = kinds.length
    ? t((d) => d.coverLibrary.settings.noArt, {
        n: noArtCount(kinds),
        list: joinParts(
          kinds.map((entry) =>
            t(
              (d) =>
                entry.kind === "albums"
                  ? d.coverLibrary.settings.countAlbums
                  : entry.kind === "singles"
                    ? d.coverLibrary.settings.countSingles
                    : d.coverLibrary.settings.countTracks,
              { n: entry.n },
            ),
          ),
          locale,
        ),
      })
    : null;

  return (
    <SettingRow id="autoCovers" className={styles.pref}>
      <div className={styles.row}>
        <span className={styles.rowLabel}>{label}</span>
        <Switch checked={on} onChange={setOn} label={label} disabled={!loaded} />
      </div>
      <p className={styles.helper}>{t((d) => d.coverLibrary.settings.autoHelper)}</p>

      <div className={on ? own.drawFrom : `${own.drawFrom} ${own.dim}`}>
        <div className={styles.row}>
          <span className={styles.helper}>{t((d) => d.coverLibrary.settings.drawFrom)}</span>
          <span className={styles.control}>
            <SegmentedControl
              segments={modes}
              value={chosen ? "chosen" : "all"}
              onChange={(mode) => setStyles(mode === "chosen" ? STYLE_IDS : null)}
              label={t((d) => d.coverLibrary.settings.drawFrom)}
            />
          </span>
        </div>
        {chosen ? (
          <>
            <ul className={own.chips}>
              {CHIP_COVERS.map(({ id, cover }) => (
                <StyleChip
                  key={id}
                  id={id}
                  coverId={cover}
                  chosen={chosen.includes(id)}
                  locked={chosen.length === 1 && chosen[0] === id}
                  untitled={untitled}
                  onPress={() => setStyles(toggleStyle(chosen, id, STYLE_IDS))}
                />
              ))}
            </ul>
            <p className={styles.helper}>
              {t((d) => d.coverLibrary.settings.chosenCount, {
                n: chosen.length,
                total: STYLE_IDS.length,
                covers: coverTotal(chosen, COVER_COUNTS),
              })}
            </p>
          </>
        ) : null}
      </div>

      {summary && summary.samples.length > 0 ? (
        <div className={own.strips}>
          <span className={own.stripLabel}>{t((d) => d.coverLibrary.settings.nowRow)}</span>
          <div className={own.samples}>
            {summary.samples.map((sample) => (
              <div key={`${sample.kind}-${sample.id}`} className={own.sample}>
                <Cover src={null} />
              </div>
            ))}
          </div>
          <span className={on ? own.stripLabel : `${own.stripLabel} ${own.dim}`}>
            {t((d) => (on ? d.coverLibrary.settings.withRow : d.coverLibrary.settings.withOffRow))}
          </span>
          <div className={on ? own.samples : `${own.samples} ${own.dim}`}>
            {summary.samples.map((sample) => (
              <AutoSample key={`${sample.kind}-${sample.id}-${sample.library_id}`} sample={sample} untitled={untitled} />
            ))}
          </div>
        </div>
      ) : null}
      {noArt ? <p className={styles.helper}>{noArt}</p> : null}
    </SettingRow>
  );
}
