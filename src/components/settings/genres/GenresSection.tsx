// -- Framework Imports --
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

// -- Component Imports --
import { Toast } from "../../common/Toast/Toast";
import { SettingRow } from "../SettingRow";
import { GenreAddField } from "./GenreAddField";
import { GenreBrowser } from "./GenreBrowser";

// -- State Imports --
import { useOpenGenre } from "../../../state/genres/store";
import { useCreateGenre, useGenres } from "../../../state/organize/store";

// -- Utils Imports --
import { fold } from "../../../lib/fold";
import { formatCount } from "../../../lib/format";
import { sectionAttr } from "../settingsSections";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Type Imports --
import type { GenreView } from "./GenreBrowser";
import type { GenreChangeEnd } from "./useGenreChange";

// -- Style Imports --
import pageStyles from "../SettingsView.module.css";
import styles from "./GenresSection.module.css";

const NOTICE_MS = 2600;
/** A notice that also says where to undo takes longer to read. */
const UNDO_NOTICE_MS = 5000;

/**
 * The Genres page of Settings: every genre of the library beside the one that is open, to rename, merge
 * and remove. Settings pages stay mounted, so nothing is built until this one is on show; its view and
 * its notice are kept here meanwhile. The Add genre row is stamped even then, since a landing looks for
 * every registered row.
 */
export function GenresSection({
  shown,
  viewportRef,
}: {
  shown: boolean;
  viewportRef: RefObject<HTMLDivElement | null>;
}) {
  const genres = useGenres();
  const createGenre = useCreateGenre();
  const openGenre = useOpenGenre();
  const t = useT();
  const [view, setView] = useState<GenreView>({ query: "", sort: "tracks" });
  const [notice, setNotice] = useState<{ text: string; ms: number } | null>(null);
  const lastText = useRef("");
  if (notice) lastText.current = notice.text;

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), notice.ms);
    return () => clearTimeout(timer);
  }, [notice]);

  const onAdd = (name: string) => {
    const held = genres.find((g) => fold(g.name) === fold(name));
    const show = (id: number) => {
      openGenre(id);
      setView((v) => ({ ...v, query: "" }));
    };
    if (held) return show(held.id);
    createGenre(name).then(
      (id) => {
        show(id);
        setNotice({ text: t((d) => d.genres.doneAdd, { name }), ms: NOTICE_MS });
      },
      // The store surfaces the failure through its error channel.
      () => {},
    );
  };

  const onEnd = (end: GenreChangeEnd) => {
    if (end === "stale") return setNotice({ text: t((d) => d.genres.failed), ms: NOTICE_MS });
    const { change, outcome } = end;
    const into = change.kind === "merge" ? genres.find((g) => g.id === change.groups[0].target_id) : undefined;
    const done = into ? t((d) => d.genres.doneMerge, { name: into.name }) : t((d) => d.genres.doneRemove);
    setNotice(
      outcome.point_saved
        ? { text: `${done} ${t((d) => d.genres.undoWhere)}`, ms: UNDO_NOTICE_MS }
        : { text: done, ms: NOTICE_MS },
    );
  };

  const body = !shown ? (
    <SettingRow id="addGenre">{null}</SettingRow>
  ) : genres.length === 0 ? (
    <div>
      <p className={pageStyles.empty}>{t((d) => d.settings.genresEmpty)}</p>
      <GenreAddField onAdd={onAdd} />
    </div>
  ) : (
    <GenreBrowser
      genres={genres}
      view={view}
      onView={setView}
      viewportRef={viewportRef}
      onAdd={onAdd}
      onEnd={onEnd}
    />
  );

  return (
    <section className={pageStyles.section} {...sectionAttr("genres")}>
      <h2 className={pageStyles.label}>
        {t((d) => d.settings.sectionGenres)}
        {genres.length > 0 ? <span className={styles.total}>{formatCount(genres.length)}</span> : null}
      </h2>
      {body}
      <Toast visible={notice !== null}>{lastText.current}</Toast>
    </section>
  );
}
