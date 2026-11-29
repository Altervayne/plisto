// -- Component Imports --
import { SegmentedControl } from "../common/SegmentedControl";
import { Switch } from "../common/Switch/Switch";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Type Imports --
import type { Segment } from "../common/SegmentedControl";

// -- Style Imports --
import styles from "./ExportSections.module.css";

/** The shape each included playlist takes: a flat mimic album, or a portable .m3u8 playlist file. */
export type PlaylistShape = "mimic" | "file";

/** Which top-level section a toggle drives. */
type Section = "albums" | "singles" | "playlists";

/**
 * The include control: three switches for the top-level sections, and - only when Playlists is on - a
 * segmented Mimic/Mirror shape choice, then a Lyrics files switch for the .lrc sidecars and a Gallery
 * marker switch for the .nomedia files beside covers. Each switch fills cyan when on. The "at least one
 * on" rule lives in the caller, which disables the CTA when every section is off.
 */
export function ExportSections({
  albums,
  singles,
  playlists,
  shape,
  lyrics,
  nomedia,
  onToggle,
  onShape,
  onLyrics,
  onNomedia,
}: {
  albums: boolean;
  singles: boolean;
  playlists: boolean;
  shape: PlaylistShape;
  lyrics: boolean;
  nomedia: boolean;
  onToggle: (section: Section, value: boolean) => void;
  onShape: (shape: PlaylistShape) => void;
  onLyrics: (value: boolean) => void;
  onNomedia: (value: boolean) => void;
}) {
  const t = useT();

  const shapeSegments: Segment<PlaylistShape>[] = [
    { value: "mimic", label: t((d) => d.export.shape.mimic) },
    { value: "file", label: t((d) => d.export.shape.file) },
  ];

  return (
    <div className={styles.sections}>
      <SectionSwitch
        label={t((d) => d.export.sections.albums)}
        checked={albums}
        onChange={(v) => onToggle("albums", v)}
      />
      <SectionSwitch
        label={t((d) => d.export.sections.singles)}
        checked={singles}
        onChange={(v) => onToggle("singles", v)}
      />
      <SectionSwitch
        label={t((d) => d.export.sections.playlists)}
        checked={playlists}
        onChange={(v) => onToggle("playlists", v)}
      />
      {playlists ? (
        <div className={styles.shape}>
          <SegmentedControl
            segments={shapeSegments}
            value={shape}
            onChange={onShape}
            label={t((d) => d.export.shape.label)}
          />
        </div>
      ) : null}
      <SectionSwitch label={t((d) => d.export.sections.lyrics)} checked={lyrics} onChange={onLyrics} />
      <SectionSwitch label={t((d) => d.export.sections.nomedia)} checked={nomedia} onChange={onNomedia} />
    </div>
  );
}

/** One labelled switch row: the section name beside a pill that fills cyan when on. */
function SectionSwitch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className={styles.row}>
      <span className={styles.name}>{label}</span>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}
