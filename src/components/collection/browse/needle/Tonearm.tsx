// -- Framework Imports --
import type { CSSProperties } from "react";

// -- Hook Imports --
import { useNeedleState } from "./useRecordPull";

// -- Utils Imports --
import { ARM, armOpacity, needleAt, onGrooves } from "./needleMath";
import { formatDuration } from "../../../../lib/format";

// -- Type Imports --
import type { Needle } from "./useRecordPull";

// -- Style Imports --
import styles from "./Needle.module.css";

// The drawing's units: a record is U across. The parts and the stroke widths in the sheet use them.
const U = 282;

const PART = {
  counterweight: 46,
  head: 30,
  grip: 14,
  shadow: 3,
  shadowLifted: 12,
  lift: 2,
  post: 17,
  cap: 6,
  stylus: 3.2,
  reach: 24,
} as const;

/**
 * The tonearm beside the record at full pull, fading in over the last stretch of the pull. Its head
 * takes the pointer once the record rests out; while it is dragged the needle lifts, a dashed ring
 * follows the groove under it and a pill gives the track time there.
 */
export function Tonearm({ needle }: { needle: Needle }) {
  const phase = useNeedleState(needle, (s) => s.phase);
  const pull = useNeedleState(needle, (s) => s.pull);
  const radius = useNeedleState(needle, (s) => s.radius);
  if (phase === "out") return null;

  const lifted = phase === "dragging";
  const at = needleAt(radius);
  const tip = { x: at.x * U, y: at.y * U };
  const pivot = { x: ARM.px * U, y: ARM.py * U };
  const u = { x: Math.cos(at.angle), y: Math.sin(at.angle) };
  const cw = {
    x: pivot.x - u.x * PART.counterweight,
    y: pivot.y - u.y * PART.counterweight,
  };
  const hs = { x: tip.x - u.x * PART.head, y: tip.y - u.y * PART.head };
  const off = lifted ? PART.shadowLifted : PART.shadow;
  const grabbable =
    phase === "reached" || phase === "dragging" || phase === "playing";
  const style = { opacity: armOpacity(pull) } as CSSProperties;

  return (
    <span
      className={styles.frame}
      data-held={phase === "pulling" || phase === "pushing" ? "" : undefined}
      style={style}
      data-needle=""
      aria-hidden="true"
    >
      <svg className={styles.over} viewBox={`${-U / 2} ${-U / 2} ${U} ${U}`}>
        {lifted ? (
          <circle className={styles.ring} cx={0} cy={0} r={radius * U} />
        ) : null}
        <g transform={lifted ? `translate(0 ${-PART.lift})` : undefined}>
          <line
            className={styles.edge}
            x1={cw.x}
            y1={cw.y}
            x2={tip.x}
            y2={tip.y}
          />
          <line
            className={styles.shadow}
            x1={pivot.x + off}
            y1={pivot.y + off * 1.4}
            x2={tip.x + off}
            y2={tip.y + off * 1.4}
          />
          <line
            className={styles.arm}
            x1={cw.x}
            y1={cw.y}
            x2={tip.x}
            y2={tip.y}
          />
          <circle
            className={styles.post}
            cx={pivot.x}
            cy={pivot.y}
            r={PART.post}
          />
          <circle
            className={styles.postCap}
            cx={pivot.x}
            cy={pivot.y}
            r={PART.cap}
          />
          <line
            className={styles.head}
            x1={hs.x}
            y1={hs.y}
            x2={tip.x}
            y2={tip.y}
          />
          <circle
            className={styles.stylus}
            cx={tip.x}
            cy={tip.y}
            r={PART.stylus}
          />
          {grabbable ? (
            <circle
              className={styles.grip}
              cx={tip.x - u.x * PART.grip}
              cy={tip.y - u.y * PART.grip}
              r={PART.reach}
              {...needle.arm}
            />
          ) : null}
        </g>
      </svg>
      {lifted && onGrooves(radius) ? (
        <span
          className={styles.time}
          style={{
            left: `${(0.5 + at.x) * 100}%`,
            top: `${(0.5 + at.y) * 100}%`,
          }}
        >
          {formatDuration(needle.timeAt(radius))}
        </span>
      ) : null}
    </span>
  );
}
