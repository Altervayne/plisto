// -- Framework Imports --
import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

// -- Component Imports --
import { EditableField } from "../../common/EditableField/EditableField";
import { QuietButton } from "../../common/QuietButton";
import { Tooltip } from "../../common/Tooltip";
import { ChangeConfirm, MergeSentence } from "./ChangeConfirm";
import { GenreRecords } from "./GenreRecords";
import { MergePicker } from "./MergePicker";
import { NearGenres } from "./NearGenres";

// -- Hook Imports --
import { useWriteGate } from "../../organize/useWriteGate";
import { usePanelFocus } from "./usePanelFocus";

// -- State Imports --
import { closeTo } from "../../../state/genres/closeTo";
import { useRenameGenre } from "../../../state/organize/store";

// -- Utils Imports --
import { fold } from "../../../lib/fold";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Type Imports --
import type { GenreRecords as Records } from "../../../state/genres/genreRecords";
import type { GenreRow } from "../../../types";
import type { GenreChangeFlow } from "./useGenreChange";

// -- Style Imports --
import styles from "./GenreDetail.module.css";
import panelStyles from "./GenrePanels.module.css";

const NEAR_MAX = 5;

/**
 * The open genre: its name to edit, what it can become, its records and the names close to it. A panel
 * stands in for the buttons it came from. Renaming onto a name in use asks to merge into it instead.
 */
export function GenreDetail({
  genre,
  genres,
  records,
  flow,
  onOpen,
  onPanel,
}: {
  genre: GenreRow;
  genres: GenreRow[];
  records: Map<number, Records>;
  flow: GenreChangeFlow;
  onOpen: (id: number) => void;
  /** Brings a panel just opened into view. */
  onPanel: (el: Element) => void;
}) {
  const gate = useWriteGate("albums");
  const renameGenre = useRenameGenre();
  const t = useT();
  const root = useRef<HTMLDivElement | null>(null);
  // Bumped to put the committed name back in the field after an edit that did not land.
  const [edits, setEdits] = useState(0);
  const near = useMemo(() => closeTo(genre.id, genres).slice(0, NEAR_MAX), [genre.id, genres]);
  const own = records.get(genre.id);
  usePanelFocus(root, flow.panel, onPanel);

  // A counted or refused change can add a line that pushes the buttons out of view.
  const { impact, failure } = flow;
  useEffect(() => {
    const el = root.current?.querySelector("[data-panel]");
    if (el && (impact || failure)) onPanel(el);
  }, [impact, failure, onPanel]);

  const revert = () => setEdits((n) => n + 1);
  const onRename = (name: string) => {
    const holder = genres.find((g) => g.id !== genre.id && fold(g.name) === fold(name));
    if (name === "" || holder) revert();
    if (holder) flow.open({ kind: "merge", targetId: holder.id });
    // The store surfaces a failure through its error channel.
    else if (name !== "") void renameGenre(genre.id, name).catch(() => {}).then(revert);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !flow.panel || flow.pending) return;
    e.stopPropagation();
    flow.close();
  };

  return (
    <div className={styles.detail} ref={root} onKeyDown={onKeyDown}>
      <Tooltip label={gate.tip}>
        <div>
          <EditableField
            key={`${genre.id}-${edits}`}
            big
            value={genre.name}
            onCommit={onRename}
            ariaLabel={t((d) => d.genres.rename)}
            disabled={gate.blocked || flow.pending}
          />
        </div>
      </Tooltip>
      <p className={styles.meta}>
        {genre.track_count > 0 ? t((d) => d.genres.tracks, { n: genre.track_count }) : t((d) => d.genres.unused)}
        {own && own.albums.length > 0 ? `, ${t((d) => d.genres.albums, { n: own.albums.length })}` : null}
        {own && own.singles.length > 0 ? `, ${t((d) => d.genres.singles, { n: own.singles.length })}` : null}
      </p>
      <Actions genre={genre} genres={genres} flow={flow} />
      {own ? <GenreRecords records={own} /> : null}
      <NearGenres genre={genre} near={near} records={records} flow={flow} onOpen={onOpen} />
    </div>
  );
}

/** Merge and Remove, or the panel one of them opened. */
function Actions({ genre, genres, flow }: { genre: GenreRow; genres: GenreRow[]; flow: GenreChangeFlow }) {
  const gate = useWriteGate("albums");
  const t = useT();
  const { panel, impact } = flow;
  const tracks = impact?.tracks ?? genre.track_count;

  if (panel?.kind === "pick") {
    return (
      <MergePicker
        genre={genre}
        genres={genres}
        onPick={(targetId) => flow.open({ kind: "merge", targetId })}
        onCancel={flow.close}
      />
    );
  }
  const into = panel?.kind === "merge" ? genres.find((g) => g.id === panel.targetId) : undefined;
  if (into) {
    return (
      <div className={panelStyles.panel} data-panel="">
        <ChangeConfirm
          flow={flow}
          sentence={<MergeSentence from={genre} into={into} tracks={tracks} />}
          focusConfirm
          onChange={() => flow.open({ kind: "pick" })}
        />
      </div>
    );
  }
  if (panel?.kind === "remove") {
    return (
      <div className={panelStyles.panel} data-panel="">
        <ChangeConfirm
          flow={flow}
          destructive
          sentence={
            tracks > 0
              ? t((d) => d.genres.confirmRemove, { n: tracks, name: genre.name })
              : t((d) => d.genres.confirmRemoveUnused, { name: genre.name })
          }
        />
      </div>
    );
  }
  const blocked = gate.blocked || flow.pending;
  return (
    <div className={styles.acts}>
      {genres.length > 1 ? (
        <Tooltip label={gate.tip}>
          <QuietButton data-opens="pick" disabled={blocked} onClick={() => flow.open({ kind: "pick" })}>
            {t((d) => d.genres.mergeInto)}
          </QuietButton>
        </Tooltip>
      ) : null}
      <Tooltip label={gate.tip}>
        <QuietButton data-opens="remove" disabled={blocked} onClick={() => flow.open({ kind: "remove" })}>
          {t((d) => d.genres.remove)}
        </QuietButton>
      </Tooltip>
    </div>
  );
}
