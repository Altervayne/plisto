// -- Framework Imports --
import type { Ref } from "react";

// -- Icon Imports --
import { Search } from "lucide-react";

// -- Component Imports --
import { SearchField } from "../../common/SearchField";
import { SegmentedControl } from "../../common/SegmentedControl";
import { SettingRow } from "../SettingRow";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Type Imports --
import type { GenreSort } from "../../../state/genres/genreIndex";

// -- Style Imports --
import styles from "./GenreTools.module.css";

/** The search and order row, which sticks to the top of the page once the index scrolls under it. */
export function GenreTools({
  query,
  onQuery,
  sort,
  onSort,
  ref,
}: {
  query: string;
  onQuery: (query: string) => void;
  sort: GenreSort;
  onSort: (sort: GenreSort) => void;
  ref: Ref<HTMLDivElement>;
}) {
  const t = useT();
  return (
    <div className={styles.tools} ref={ref}>
      <SettingRow id="addGenre" className={styles.find}>
        <Search size={15} aria-hidden />
        <SearchField value={query} onChange={onQuery} placeholder={t((d) => d.genres.find)} />
      </SettingRow>
      <SegmentedControl
        small
        label={t((d) => d.genres.sortBy)}
        segments={[
          { value: "tracks", label: t((d) => d.genres.byTracks) },
          { value: "name", label: t((d) => d.genres.byName) },
        ]}
        value={sort}
        onChange={onSort}
      />
    </div>
  );
}
