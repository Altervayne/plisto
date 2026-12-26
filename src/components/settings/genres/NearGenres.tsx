// -- Component Imports --
import { QuietButton } from "../../common/QuietButton";
import { Tooltip } from "../../common/Tooltip";
import { CoverStrip } from "./AlbumTile";
import { MergeLines } from "./MergeLines";

// -- Hook Imports --
import { useWriteGate } from "../../organize/useWriteGate";

// -- Utils Imports --
import { formatCount } from "../../../lib/format";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Type Imports --
import type { GenreRecords } from "../../../state/genres/genreRecords";
import type { GenreRow } from "../../../types";
import type { GenreChangeFlow } from "./useGenreChange";

// -- Style Imports --
import styles from "./GenreDetail.module.css";

/** The names close to the open genre, each one step from being merged with it. */
export function NearGenres({
  genre,
  near,
  records,
  flow,
  onOpen,
}: {
  genre: GenreRow;
  near: GenreRow[];
  records: Map<number, GenreRecords>;
  flow: GenreChangeFlow;
  onOpen: (id: number) => void;
}) {
  const gate = useWriteGate("albums");
  const t = useT();
  const { panel } = flow;
  if (near.length === 0) return null;
  return (
    <>
      <h4 className={styles.label}>{t((d) => d.genres.close)}</h4>
      {near.map((other) =>
        panel?.kind === "near" && panel.otherId === other.id ? (
          <MergeLines
            key={other.id}
            flow={flow}
            pair={[genre, other]}
            keepId={panel.keepId}
            onKeep={(keepId) => flow.open({ kind: "near", otherId: other.id, keepId })}
            records={records}
          />
        ) : (
          <div key={other.id} className={styles.near}>
            <button type="button" className={styles.nearName} onClick={() => onOpen(other.id)}>
              {other.name}
            </button>
            <CoverStrip albums={records.get(other.id)?.albums ?? []} />
            <span className={styles.count}>{formatCount(other.track_count)}</span>
            <Tooltip label={gate.tip}>
              <QuietButton
                data-opens={`near-${other.id}`}
                disabled={gate.blocked || flow.pending}
                onClick={() =>
                  flow.open({
                    kind: "near",
                    otherId: other.id,
                    keepId: other.track_count > genre.track_count ? other.id : genre.id,
                  })
                }
              >
                {t((d) => d.settings.mergeAction)}
              </QuietButton>
            </Tooltip>
          </div>
        ),
      )}
    </>
  );
}
