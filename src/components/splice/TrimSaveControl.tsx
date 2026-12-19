// -- Framework Imports --
import { useEffect, useId, useRef } from "react";
import type { ReactNode } from "react";

// -- Icon Imports --
import { TriangleAlert } from "lucide-react";

// -- Component Imports --
import { PrimaryButton } from "../common/PrimaryButton";
import { SegmentedControl } from "../common/SegmentedControl";
import { Tooltip } from "../common/Tooltip/Tooltip";

// -- Hook Imports --
import { useKeepFor } from "./useTrimReplaceFlow";
import type { SaveMode, TrimReplaceFlow, TrimSource } from "./useTrimReplaceFlow";

// -- State Imports --
import { formatLabel, useTrimFormats } from "../../state/fileWrites/formats";
import { useOpenSettings } from "../../state/shell/store";

// -- Utils Imports --
import { isPlanBlock } from "../../lib/trimReplace";
import { joinParts } from "../settings/coverLibraryModel";

// -- Type Imports --
import type { ReplaceBlock } from "../../lib/trimReplace";

// -- i18n Imports --
import { useLocale, useT } from "../../i18n";
import type { Translate } from "../../i18n";

// -- Style Imports --
import styles from "./TrimSaveControl.module.css";

/**
 * Why Replace the original is unavailable, worded for the line under the Save control. `formats` names
 * the formats that can be replaced, as a sentence list.
 */
function whyLine(t: Translate, block: ReplaceBlock, formats: string): string | null {
  switch (block.kind) {
    case "format":
      return t((d) => d.fileWrites.trim.why.format, { format: block.format, formats });
    case "adHoc":
      return t((d) => d.fileWrites.trim.why.adHoc);
    case "inUse":
      return t((d) => d.fileWrites.trim.why.inUse);
    case "stale":
      return t((d) => d.fileWrites.trim.why.stale);
    case "missing":
      return t((d) => d.fileWrites.trim.missingLine);
    case "offline":
      return t((d) => d.fileWrites.trim.offlineLine, { folder: block.folder });
    case "pointInCut":
      return t((d) => d.fileWrites.trim.why.pointInCut);
    case "layout":
      return t((d) => d.fileWrites.trim.why.layout);
    case "off":
      return null;
  }
}

/**
 * The trim panel's Save control: as a new file through the destination config passed as `children`, or
 * over the library file itself. A blocked replace keeps its segment, dimmed, with the reason under it;
 * with the feature off there is no choice at all, only the new-file config and a pointer to Settings.
 * A stale analysis blocks both modes, so its reason and Reread show whatever the mode; a failed reread
 * says so above the editor instead. Replace waits while the file is reread or its plan is read. A plan's
 * refusal keeps the replace mode and shows in place of what it replaces. A run that drops back here
 * moves focus to the Save control.
 */
export function TrimSaveControl({
  replace,
  path,
  canTrim,
  source,
  onReplace,
  children,
}: {
  replace: TrimReplaceFlow;
  path: string;
  canTrim: boolean;
  source: TrimSource;
  onReplace: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const locale = useLocale();
  const formats = joinParts(useTrimFormats().map(formatLabel), locale);
  const openSettings = useOpenSettings();
  const reasonId = useId();
  const refusalId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const { block, mode, backAt } = replace;
  const { stale, rereadFailed, reading, onReread } = source;

  // The chosen save mode takes focus, or the first live button when replacing is off.
  useEffect(() => {
    if (backAt === 0) return;
    const root = rootRef.current;
    const target =
      root?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]') ??
      root?.querySelector<HTMLButtonElement>("button:not(:disabled)");
    target?.focus();
  }, [backAt]);

  const off = block?.kind === "off";
  const staleWhy = rereadFailed ? null : t((d) => d.fileWrites.trim.why.stale);
  const planBlock = isPlanBlock(block);
  const why = stale ? staleWhy : block && !planBlock ? whyLine(t, block, formats) : null;
  const refusal = mode === "replace" && block && planBlock ? whyLine(t, block, formats) : null;
  const keep = useKeepFor();
  const waitLine = !canTrim
    ? t((d) => d.splice.trimNothing)
    : reading
      ? t((d) => d.fileWrites.trim.why.rereading)
      : null;

  return (
    <div ref={rootRef} className={styles.control}>
      {off ? null : (
        <div className={styles.block}>
          <span className={styles.label}>{t((d) => d.fileWrites.trim.saveLabel)}</span>
          <SegmentedControl<SaveMode>
            segments={[
              { value: "new", label: t((d) => d.fileWrites.trim.saveNew) },
              {
                value: "replace",
                label: t((d) => d.fileWrites.trim.saveReplace),
                disabled: block != null && !planBlock,
              },
            ]}
            value={mode}
            onChange={replace.choose}
            label={t((d) => d.fileWrites.trim.saveLabel)}
          />
        </div>
      )}
      {why ? (
        <p className={styles.why}>
          {why}
          {stale ? (
            <>
              {" "}
              <button type="button" className={styles.link} onClick={onReread} disabled={reading}>
                {t((d) => d.fileWrites.trim.reread)}
              </button>
            </>
          ) : null}
        </p>
      ) : null}

      {mode === "replace" ? (
        <>
          {refusal ? (
            <p id={refusalId} className={styles.refusal}>
              <TriangleAlert size={14} strokeWidth={1.8} aria-hidden="true" />
              <span>{refusal}</span>
            </p>
          ) : (
            <div className={styles.block}>
              <span className={styles.label}>{t((d) => d.fileWrites.trim.replacesLabel)}</span>
              <Tooltip label={path}>
                <span className={styles.target}>
                  <span className={styles.dot} aria-hidden="true" />
                  <span className={styles.path}>{path}</span>
                </span>
              </Tooltip>
              <p className={styles.why}>{t((d) => d.fileWrites.trim.replacesLine, { keep })}</p>
            </div>
          )}
          <PrimaryButton
            onClick={onReplace}
            disabled={waitLine != null || refusal != null || replace.planning}
            aria-describedby={waitLine ? reasonId : refusal ? refusalId : undefined}
            block
          >
            {t((d) => d.fileWrites.trim.trimAndReplace)}
          </PrimaryButton>
          {waitLine ? (
            <p id={reasonId} className={styles.why}>
              {waitLine}
            </p>
          ) : null}
        </>
      ) : (
        children
      )}

      {off ? (
        <p className={styles.why}>
          {t((d) => d.fileWrites.trim.off)}{" "}
          <button
            type="button"
            className={styles.link}
            onClick={() => openSettings({ target: "trimReplace" })}
          >
            {t((d) => d.fileWrites.trim.turnOn)}
          </button>
        </p>
      ) : null}
    </div>
  );
}
