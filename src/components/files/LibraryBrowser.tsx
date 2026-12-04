// -- Framework Imports --
import { useCallback, useMemo, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

// -- Component Imports --
import { Breadcrumb } from "./Breadcrumb";
import { FolderBand } from "./FolderBand";
import { LensToggle } from "./LensToggle";
import { TrackGrid } from "../tracks/TrackGrid";
import { TrackDetail } from "../tracks/TrackDetail";
import { Resizer } from "../common/Resizer/Resizer";
import { QuietButton } from "../common/QuietButton";
import { Tooltip } from "../common/Tooltip/Tooltip";

// -- Icon Imports --
import { CheckCheck } from "lucide-react";

// -- Hook Imports --
import { useDrawerResize } from "../common/Resizer/useDrawerResize";
import { useBandResize } from "../common/Resizer/useBandResize";
import { sameItems, useStable } from "../../hooks/useStable";

// -- State Imports --
import { useAddSelection, useSelectRange } from "../../state/organize/store";
import {
  useFilesSearch,
  useFilesSort,
  useRoots,
  useSetFilesSearch,
  useSetFilesSort,
} from "../../state/store";
import {
  childFolders,
  descendantTracks,
  foldId,
  folderContents,
  immediateTracks,
  isLibraryScope,
  LIBRARY_SCOPE,
  libraryBreadcrumb,
  parentId,
  rootFolders,
  samePaths,
} from "../../state/files/folderTree";

// -- Utils Imports --
import { gatherMode } from "./selectContents";
import type { GatherMode } from "./selectContents";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Type Imports --
import type { Lens } from "./LensToggle";
import type { TrackRow } from "../../types";

// -- Style Imports --
import styles from "./LibraryBrowser.module.css";

/**
 * The folder the browser stands in, handed to a header action: its folded id, every track beneath it
 * whatever the lens or search, and its real-case name - null at the anchor, where it spans the library.
 */
export interface BrowseScope {
  id: string;
  tracks: TrackRow[];
  name: string | null;
}

/**
 * Folder-hierarchy navigation over a set of tracks. A breadcrumb and a lens toggle head a nav column
 * that shows the current folder's subfolders over its own tracks (Folders lens) or every file beneath it
 * flat (All-files lens). Drilling changes the scope; the organize selection lives in the store, so it
 * rides across folders untouched. A row peek opens beside the grid. The tree, breadcrumb, and folder band
 * all derive from the passed tracks, so feeding a subset scopes the whole browser to it. An empty set
 * with an emptyState shows that in place of the browser; without one it falls through to the empty grid.
 * `headerAction` renders beside the lens toggle from the current scope, so a caller adds its own control;
 * `banner` renders above the header from the same scope.
 */
export function LibraryBrowser({
  tracks,
  emptyState,
  headerAction,
  banner,
}: {
  tracks: TrackRow[];
  emptyState?: ReactNode;
  headerAction?: (scope: BrowseScope) => ReactNode;
  banner?: (scope: BrowseScope) => ReactNode;
}) {
  const roots = useRoots();
  const t = useT();

  // One root anchors the tree at that folder; several anchor at the library level above them all.
  const initialScope = useMemo(
    () => (roots.length > 1 ? LIBRARY_SCOPE : foldId(roots[0]?.path ?? "")),
    [roots],
  );
  // A fold-stable signature of the root set, so an add or remove resets the scope below.
  const rootsKey = useMemo(() => roots.map((r) => foldId(r.path)).join("|"), [roots]);

  const [scope, setScope] = useState(initialScope);
  const [lens, setLens] = useState<Lens>("folders");
  // Sort and search live in the store, scoped to Files alone, so a re-scan holds them and the library
  // surface's own filters never bleed in. Files is a plain browser: no facets, no card wall.
  const sort = useFilesSort();
  const setSort = useSetFilesSort();
  const search = useFilesSearch();
  const setSearch = useSetFilesSearch();
  const [selected, setSelected] = useState<TrackRow | null>(null);
  const { width, containerRef, resizer } = useDrawerResize();
  const band = useBandResize();

  // A changed root set (a folder added or removed) resets the scope to its anchor, so the view
  // never strands on a path that no longer exists.
  const [knownRoots, setKnownRoots] = useState(rootsKey);
  if (knownRoots !== rootsKey) {
    setKnownRoots(rootsKey);
    setScope(initialScope);
    setSelected(null);
  }

  const atLibrary = isLibraryScope(scope);
  const libraryName = t((d) => d.files.library);

  // The tree reads only ids and paths, so a row change that moves no file keeps the last list and
  // skips the rebuild.
  const pathTracks = useStable(tracks, samePaths);
  const crumbs = useMemo(
    () => libraryBreadcrumb(pathTracks, roots, scope, libraryName),
    [pathTracks, roots, scope, libraryName],
  );
  // At the library level the rows are the roots; below it the scope's subfolders. No immediate
  // tracks sit at the library level, so its grid stays quietly empty in the Folders lens.
  const folders = useMemo(
    () => (atLibrary ? rootFolders(pathTracks, roots) : childFolders(pathTracks, scope)),
    [atLibrary, pathTracks, roots, scope],
  );
  // Held while they list the same rows, so the grid skips its sort when a change missed this folder.
  const immediate = useStable(
    useMemo(() => (atLibrary ? [] : immediateTracks(tracks, scope)), [atLibrary, tracks, scope]),
    sameItems,
  );
  const descendant = useStable(
    useMemo(() => (atLibrary ? tracks : descendantTracks(tracks, scope)), [atLibrary, tracks, scope]),
    sameItems,
  );

  // Drilling drops the open peek: the track may not sit in the folder just entered.
  const navigate = (id: string) => {
    setScope(id);
    setSelected(null);
  };

  // Up from a root returns to the library; from a subfolder it climbs one folder as usual.
  const scopeIsRoot = roots.some((r) => foldId(r.path) === scope);
  const onUp = () =>
    navigate(roots.length > 1 && scopeIsRoot ? LIBRARY_SCOPE : parentId(scope));

  // Every row's gatherable ids, rebuilt only when the paths or the visible folders change.
  const contents = useMemo(() => folderContents(pathTracks, folders), [pathTracks, folders]);

  // Plain gathers replace the shared selection; Ctrl/Cmd unions into it. Never removes.
  const selectRange = useSelectRange();
  const addSelection = useAddSelection();
  const gather = useCallback(
    (ids: number[], mode: GatherMode) => (mode === "add" ? addSelection(ids) : selectRange(ids)),
    [addSelection, selectRange],
  );
  const scopeName = crumbs[crumbs.length - 1]?.name ?? libraryName;

  const scoped = lens === "folders" ? immediate : descendant;

  // Nothing to browse: an empty set stands in for the whole browser when a terminal state is given.
  if (tracks.length === 0 && emptyState != null) {
    return <>{emptyState}</>;
  }

  const browseScope: BrowseScope = {
    id: scope,
    tracks: descendant,
    name: scope === initialScope ? null : (crumbs[crumbs.length - 1]?.name ?? null),
  };

  return (
    <div className={styles.view}>
      {banner?.(browseScope)}
      <div className={styles.header}>
        <div className={styles.path}>
          <Breadcrumb
            crumbs={crumbs}
            atRoot={scope === initialScope}
            onNavigate={navigate}
            onUp={onUp}
          />
        </div>
        <div className={styles.lenses}>
          {headerAction?.(browseScope)}
          <Tooltip label={t((d) => d.files.selectAllTitle, { name: scopeName })}>
            <QuietButton
              aria-disabled={descendant.length === 0 || undefined}
              onClick={(event) => {
                if (descendant.length > 0) {
                  gather(
                    descendant.map((track) => track.id),
                    gatherMode(event),
                  );
                }
              }}
            >
              <CheckCheck size={15} strokeWidth={1.8} />
              {t((d) => d.files.selectAll)}
            </QuietButton>
          </Tooltip>
          <LensToggle value={lens} onChange={setLens} />
        </div>
      </div>

      <div
        className={styles.body}
        ref={containerRef}
        style={{ "--drawer-width": `${width}px` } as CSSProperties}
      >
        <div
          className={styles.nav}
          ref={band.containerRef}
          style={{ "--band-height": `${band.height}px` } as CSSProperties}
        >
          {lens === "folders" && folders.length > 0 ? (
            <FolderBand
              folders={folders}
              contents={contents}
              onOpen={navigate}
              onGather={gather}
              resizer={band.resizer}
            />
          ) : null}
          <TrackGrid
            tracks={scoped}
            view="table"
            enableFacets={false}
            sort={sort}
            onSortChange={setSort}
            search={search}
            onSearchChange={setSearch}
            selectedId={selected?.id ?? null}
            onSelect={setSelected}
          />
        </div>
        {selected ? (
          <div className={styles.panel}>
            <Resizer resizer={resizer} />
            <TrackDetail track={selected} onClose={() => setSelected(null)} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
