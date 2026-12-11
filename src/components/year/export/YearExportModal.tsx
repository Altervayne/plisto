// -- Framework Imports --
import { useEffect, useId, useMemo, useRef } from "react";
import { createPortal } from "react-dom";

// -- Icon Imports --
import { Check } from "lucide-react";

// -- Component Imports --
import { PrimaryButton } from "../../common/PrimaryButton";
import { QuietButton } from "../../common/QuietButton";
import { ScrollArea } from "../../common/ScrollArea/ScrollArea";
import { SegmentedControl } from "../../common/SegmentedControl";
import { ExportPicker } from "./ExportPicker";
import { ExportPreview } from "./ExportPreview";

// -- Hook Imports --
import { useExportArt } from "./useExportArt";
import { useExportChoices } from "./useExportChoices";
import { useExportSave } from "./useExportSave";

// -- Utils Imports --
import { revealFile } from "../../../lib/opener";
import { labelColor, monthColors } from "./exportColors";
import { availableItems, EXPORT_LAYOUTS, safeFileName } from "./exportChoices";
import { exportContent } from "./exportContent";
import { composeExport } from "./exportLayout";
import { renderPng } from "./renderPng";
import { savedPlace } from "./saveOutcome";

// -- Type Imports --
import type { Palette } from "../../covers/useCoverPalette";
import type { NoteContext } from "../review/noteText";
import type { ExportLook, ExportShape } from "./exportChoices";
import type { ReviewPage } from "../../../state/year/reviewModel";
import type { YearReview } from "../../../types";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./YearExportModal.module.css";

/**
 * The sheet that saves a year as an image: a live preview on the left, the layout, items, shape and look
 * on the right. The sheet holds one height and keeps the saved row's room while it is empty, so a save
 * never moves anything. Any change after a save returns the sheet to saving again.
 */
export function YearExportModal({
  review,
  page,
  noteContext,
  palettes,
  onClose,
}: {
  review: YearReview;
  page: ReviewPage;
  noteContext: NoteContext;
  palettes: ReadonlyMap<number, Palette | null>;
  onClose: () => void;
}) {
  const t = useT();
  const titleId = useId();
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const available = useMemo(() => availableItems(review), [review]);
  const selection = useExportChoices(available);
  const { layout, picks, shape, look } = selection;
  const { state, save, reset } = useExportSave();
  const busy = state.kind === "saving";

  const content = exportContent(review, page, {
    ...noteContext,
    monthColors: monthColors(page.months, palettes),
    labelColor: labelColor(page.months, palettes),
  });
  const composition = composeExport(layout, shape, picks, content);
  const albumIds = composition.ops.flatMap((op) => (op.op === "cover" && op.albumId != null ? [op.albumId] : []));
  const { art, loadArt } = useExportArt(albumIds, look);

  // The latest close, so the key listener is bound once.
  const closeRef = useRef(onClose);
  closeRef.current = busy ? () => {} : onClose;

  useEffect(() => {
    sheetRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      closeRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const changed =
    <V,>(set: (value: V) => void) =>
    (value: V) => {
      if (state.kind !== "idle") reset();
      set(value);
    };

  const onSave = () =>
    void save(safeFileName(t((d) => d.year.export.fileName, { year: review.year })), async () =>
      renderPng(composition, content, look, await loadArt()),
    );

  const saved = state.kind === "saved" ? savedPlace(state.path) : null;

  return createPortal(
    <div className={styles.overlay} onClick={(event) => event.stopPropagation()}>
      <div className={styles.backdrop} onClick={busy ? undefined : onClose} aria-hidden="true" />
      <div ref={sheetRef} className={styles.sheet} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className={styles.previewWrap}>
          <ExportPreview
            composition={composition}
            content={content}
            look={look}
            art={art}
            label={t((d) => d.year.export.previewLabel)}
          />
        </div>
        <div className={styles.side}>
          <ScrollArea className={styles.fieldsArea} contentClassName={styles.fields} edgeFade>
            <div>
              <h2 id={titleId} className={styles.title}>
                {t((d) => d.year.export.title)}
              </h2>
              <p className={styles.helper}>{t((d) => d.year.export.helper)}</p>
            </div>
            <div className={styles.field}>
              <span className={styles.micro}>{t((d) => d.year.export.layout)}</span>
              <SegmentedControl
                segments={EXPORT_LAYOUTS.map((value) => ({ value, label: t((d) => d.year.export.layouts[value]) }))}
                value={layout}
                onChange={changed(selection.setLayout)}
                label={t((d) => d.year.export.layout)}
              />
              <span className={styles.helper}>{t((d) => d.year.export.layoutHelp[layout])}</span>
            </div>
            <div className={styles.field}>
              <span className={styles.micro}>{t((d) => d.year.export.onImage)}</span>
              <ExportPicker layout={layout} picks={picks} available={available} onToggle={changed(selection.toggle)} />
            </div>
            <div className={styles.pair}>
              <div className={styles.field}>
                <span className={styles.micro}>{t((d) => d.year.export.shape)}</span>
                <SegmentedControl<ExportShape>
                  segments={(["tall", "square"] as const).map((value) => ({
                    value,
                    label: t((d) => d.year.export.shapes[value]),
                  }))}
                  value={shape}
                  onChange={changed(selection.setShape)}
                  label={t((d) => d.year.export.shape)}
                />
              </div>
              <div className={styles.field}>
                <span className={styles.micro}>{t((d) => d.year.export.look)}</span>
                <SegmentedControl<ExportLook>
                  segments={(["light", "dark"] as const).map((value) => ({
                    value,
                    label: t((d) => d.year.export.looks[value]),
                  }))}
                  value={look}
                  onChange={changed(selection.setLook)}
                  label={t((d) => d.year.export.look)}
                />
              </div>
            </div>
          </ScrollArea>
          <div className={styles.outcome} role="status">
            {saved ? (
              <>
                <Check size={16} strokeWidth={2} aria-hidden="true" className={styles.good} />
                <span className={styles.savedText}>{t((d) => d.year.export.saved, saved)}</span>
                <QuietButton onClick={() => state.kind === "saved" && void revealFile(state.path)}>
                  {t((d) => d.year.export.showInFolder)}
                </QuietButton>
              </>
            ) : state.kind === "failed" ? (
              <span className={styles.failed}>{t((d) => d.year.export.errors[state.code])}</span>
            ) : null}
          </div>
          <div className={styles.acts}>
            <QuietButton onClick={onClose} disabled={busy}>
              {saved ? t((d) => d.year.export.close) : t((d) => d.year.export.cancel)}
            </QuietButton>
            {saved ? null : (
              <PrimaryButton onClick={onSave} disabled={busy || picks.length === 0}>
                {busy ? t((d) => d.year.export.saving) : t((d) => d.year.export.save)}
              </PrimaryButton>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
