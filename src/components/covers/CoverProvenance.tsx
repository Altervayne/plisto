// -- Framework Imports --
import { useState } from "react";

// -- Component Imports --
import { Tooltip } from "../common/Tooltip";

// -- State Imports --
import { openCoverPicker } from "../../state/covers/pickerStore";
import { applyClear, applyLibrary, applyOwnArt } from "../../state/covers/coverApply";
import { logged } from "../../state/covers/coverFailure";

// -- Utils Imports --
import { coverTargetOf } from "./coverTargets";
import { coverSeed } from "./picker/pickerModel";
import { lookupStyle } from "./picker/styleText";
import { libraryCover } from "./library/registry";
import { provenanceActions } from "./provenanceModel";

// -- Type Imports --
import type { PickerTarget } from "../../state/covers/pickerStore";
import type { ProvenanceView } from "./provenanceModel";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./CoverProvenance.module.css";

/**
 * The line under a cover slot that says where the cover comes from, with the one-click actions that fit:
 * Keep it on an automatic cover (its tip says what it does), Change and Clear on a picked one, Show your
 * art on one over the user's art. A file source is `plain` text with no action. `onChanged` runs after
 * an action lands so the surface rereads its cover.
 */
export function CoverProvenance({
  target,
  view,
  plain,
  onChanged,
}: {
  target: PickerTarget;
  view: ProvenanceView;
  plain: string;
  onChanged: () => void;
}) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  const cover = view.libraryId ? libraryCover(view.libraryId) : undefined;
  const style = cover ? lookupStyle(t, cover.typeId) : null;

  let text = plain;
  if (view.kind === "automatic") text = t((d) => d.coverLibrary.prov.automatic);
  else if (view.kind === "picked" && cover) {
    text = t((d) => d.coverLibrary.prov.picked, { name: cover.name, style: style?.name ?? cover.typeId });
  } else if (view.kind === "overArt" && cover) {
    text = t((d) => d.coverLibrary.prov.overArt, { name: cover.name });
  }

  const run = (work: () => Promise<void>) => {
    setFailed(false);
    void work()
      .then(onChanged)
      .catch(() => setFailed(true));
  };

  const coverTarget = coverTargetOf(target);
  const keepTip =
    target.kind === "single"
      ? t((d) => d.coverLibrary.prov.keepTip.single)
      : target.kind === "track"
        ? t((d) => d.coverLibrary.prov.keepTip.track)
        : t((d) => d.coverLibrary.prov.keepTip.album);

  const link = (label: string, onClick: () => void) => (
    <button key={label} type="button" className={styles.link} onClick={onClick}>
      {label}
    </button>
  );

  return (
    <p className={styles.line}>
      <span>{text}</span>
      {provenanceActions(view).map((action) => {
        switch (action) {
          case "keep":
            return (
              <Tooltip key={action} label={keepTip}>
                {link(t((d) => d.coverLibrary.prov.keep), () =>
                  run(() =>
                    logged(coverTarget, "library", () =>
                      applyLibrary(
                        coverTarget,
                        view.libraryId ?? "",
                        { seed: coverSeed(target.kind, target.id), title: target.title, untitled: t((d) => d.albums.untitled) },
                        target.kind === "single" || target.kind === "track" ? target.kind : "album",
                      ),
                    ),
                  ),
                )}
              </Tooltip>
            );
          case "change":
            return link(t((d) => d.coverLibrary.prov.change), () => openCoverPicker(target));
          case "clear":
            return link(t((d) => d.coverLibrary.prov.clear), () =>
              run(() => logged(coverTarget, "clear", () => applyClear(coverTarget))),
            );
          case "showArt":
            return link(t((d) => d.coverLibrary.prov.showArt), () =>
              run(() => logged(coverTarget, "ownArt", () => applyOwnArt(coverTarget)).then(() => {})),
            );
        }
      })}
      {failed ? <span className={styles.failed}>{t((d) => d.cover.setError)}</span> : null}
    </p>
  );
}
