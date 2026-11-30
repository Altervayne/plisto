// -- Icon Imports --
import { ArrowRight, Download, Images, Info, ListMusic, ListStart, Pencil } from "lucide-react";
import type { LucideIcon } from "lucide-react";

// -- Utils Imports --
import { boldParts, previewLines } from "./mergeLines";

// -- Type Imports --
import type { LineIcon, PreviewLine, PreviewNames } from "./mergeLines";
import type { AlbumMergePlanView } from "../../types";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./PreviewLines.module.css";

const ICONS: Record<LineIcon, LucideIcon> = {
  move: ArrowRight,
  renumber: ListStart,
  info: Info,
  field: Pencil,
  cover: Images,
  playlist: ListMusic,
  export: Download,
};

/** A list of preview lines, each an icon and a sentence with its bold runs. A warn line tints. */
export function LineList({ lines }: { lines: PreviewLine[] }) {
  if (lines.length === 0) return null;
  return (
    <ul className={styles.lines}>
      {lines.map((line, i) => {
        const Icon = ICONS[line.icon];
        return (
          <li key={i} className={line.warn ? `${styles.line} ${styles.warn}` : styles.line}>
            <Icon size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>
              {boldParts(line.text).map((part, j) => (part.bold ? <b key={j}>{part.text}</b> : part.text))}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** What merging into the chosen keeper will do, or the reason it cannot, read from the preview. */
export function PreviewLines({
  plan,
  refusal,
  names,
}: {
  plan: AlbumMergePlanView | null;
  refusal: string | null;
  names: PreviewNames;
}) {
  const t = useT();
  if (refusal != null) return <LineList lines={[{ icon: "info", warn: true, text: refusal }]} />;
  if (plan == null) return null;
  return <LineList lines={previewLines(plan, names, t)} />;
}
