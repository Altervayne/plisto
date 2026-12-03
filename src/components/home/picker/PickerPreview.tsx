// -- Icon Imports --
import { Check, Copy, GalleryHorizontal, LayoutPanelTop, List, Plus } from "lucide-react";
import type { LucideIcon } from "lucide-react";

// -- Component Imports --
import { PrimaryButton } from "../../common/PrimaryButton";
import { PreviewStage } from "./PreviewStage";

// -- Registry Imports --
import { BOX_CATALOG, SIZE_SPAN } from "../boxCatalog";
import { BOX_DESC, BOX_LABEL } from "../boxLabels";

// -- Unit Imports --
import { PICKER_STEPS } from "./pickerSteps";

// -- Type Imports --
import type { BoxSize, BoxType, LayoutKind } from "../boxCatalog";
import type { PickerRow } from "./pickerModel";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./Picker.module.css";

/** Each layout's glyph, as the layout switch draws it. */
const LAYOUT_ICON: Record<LayoutKind, LucideIcon> = {
  feature: LayoutPanelTop,
  cards: GalleryHorizontal,
  list: List,
};

/** A footprint as the picker writes it, "2 x 1". */
function sizeText(size: BoxSize): string {
  const { cols, rows } = SIZE_SPAN[size];
  return `${cols} x ${rows}`;
}

/**
 * The picker's right pane: the shown box's name, badges and line, the real box drawn with the user's
 * library at its Home footprint, the layouts it offers, and Add. With no row it says why.
 */
export function PickerPreview({
  row,
  cellWidth,
  filtered,
  onChoose,
}: {
  row: PickerRow | null;
  cellWidth: number;
  filtered: boolean;
  onChoose: (type: BoxType) => void;
}) {
  const t = useT();

  if (!row) {
    return (
      <div className={styles.right}>
        <div className={styles.previewNone}>
          {t((d) => (filtered ? d.home.picker.previewNoMatch : d.home.picker.previewNone))}
        </div>
      </div>
    );
  }

  const { type } = row;
  const spec = BOX_CATALOG[type];
  const hasStep = PICKER_STEPS[type] != null;

  return (
    <div className={styles.right} aria-live="polite">
      <div className={styles.previewHead}>
        <h3 className={styles.previewName}>{t(BOX_LABEL[type])}</h3>
        <span className={styles.sizeTag}>{sizeText(spec.size)}</span>
        {row.many ? (
          <span className={styles.tag}>
            <Copy size={12} strokeWidth={2} />
            {t((d) => d.home.picker.addMany)}
          </span>
        ) : null}
        {row.many && row.count > 0 ? (
          <span className={`${styles.tag} ${styles.tagQuiet}`}>
            {t((d) => d.home.picker.onHomeCount, { n: row.count })}
          </span>
        ) : null}
        {row.onHome ? (
          <span className={`${styles.tag} ${styles.tagQuiet}`}>
            <Check size={12} strokeWidth={2.4} />
            {t((d) => d.home.picker.onHome)}
          </span>
        ) : null}
      </div>
      <p className={styles.previewDesc}>{t(BOX_DESC[type])}</p>

      <PreviewStage key={type} type={type} size={spec.size} cellWidth={cellWidth} />

      <div className={styles.previewFoot}>
        <div className={styles.layouts}>
          {spec.layouts ? (
            <>
              <span className={styles.layoutsLabel}>{t((d) => d.home.picker.layouts)}</span>
              {spec.layouts.map((kind) => {
                const Icon = LAYOUT_ICON[kind];
                return (
                  <span key={kind} className={styles.layoutTag}>
                    <Icon size={13} strokeWidth={2} />
                    {t((d) => d.home.layout[kind])}
                    {/* Favourites draws its mosaic until a layout is picked, so no layout is its default. */}
                    {kind === "feature" && type !== "favourites" ? (
                      <i>{t((d) => d.home.picker.layoutDefault)}</i>
                    ) : null}
                  </span>
                );
              })}
            </>
          ) : (
            <span className={styles.layoutsLabel}>{t((d) => d.home.picker.fixedLook)}</span>
          )}
        </div>
        {row.onHome ? (
          <PrimaryButton disabled>
            <Check size={14} strokeWidth={2.4} />
            {t((d) => d.home.picker.onHome)}
          </PrimaryButton>
        ) : (
          <PrimaryButton onClick={() => onChoose(type)}>
            <Plus size={14} strokeWidth={2.4} />
            {hasStep ? t((d) => d.home.picker.addEllipsis) : t((d) => d.home.addBox)}
          </PrimaryButton>
        )}
      </div>
    </div>
  );
}
