// -- Icon Imports --
import { HardDrive, TriangleAlert } from "lucide-react";

// -- Component Imports --
import { StampBanner } from "../StampRows";

// -- Utils Imports --
import { formatBytes } from "../../../lib/format";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Type Imports --
import type { StampPreview } from "../../../types";

/** The size of the kept copies, and a refusal for each drive that cannot hold its share of them. */
export function StampNotes({ preview }: { preview: StampPreview }) {
  const t = useT();
  return (
    <>
      {preview.spaceShort.map((short) => (
        <StampBanner key={short.drive} warn icon={<TriangleAlert size={16} strokeWidth={1.8} aria-hidden="true" />}>
          {t((d) => d.fileWrites.stamp.spaceShort, { drive: short.drive })}{" "}
          {t((d) => d.fileWrites.stamp.spaceNeeds, { needed: formatBytes(short.needed), free: formatBytes(short.free) })}
        </StampBanner>
      ))}
      {preview.backupBytes > 0 ? (
        <StampBanner icon={<HardDrive size={16} strokeWidth={1.8} aria-hidden="true" />}>
          {t((d) => d.fileWrites.stamp.backups, { size: formatBytes(preview.backupBytes) })}
        </StampBanner>
      ) : null}
    </>
  );
}
