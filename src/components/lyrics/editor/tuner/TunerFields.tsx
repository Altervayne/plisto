// -- Framework Imports --
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

// -- Icon Imports --
import { Plus, X } from "lucide-react";

// -- Component Imports --
import { IconButton } from "../../../common/IconButton";
import { QuietButton } from "../../../common/QuietButton";
import { Tooltip } from "../../../common/Tooltip";

// -- Utils Imports --
import { NUDGE_STEPS, arrowStep, fieldKeyAction, fieldText, readTyped } from "./fieldModel";

// -- Type Imports --
import type { TunerSession } from "./useLineTuner";
import type { Edge } from "./fieldModel";

// -- i18n Imports --
import { useT } from "../../../../i18n";

// -- Style Imports --
import styles from "./LineTuner.module.css";

const FALLBACK_EXAMPLE = "00:43.55";

/**
 * One time field: the stamp face in play time. Typing holds a draft that applies on Enter or on leaving
 * and reverts on Escape; text that is not a time never applies. Up and Down nudge by 10 ms, 100 ms with
 * Shift, 1 s with Ctrl. Enter and Escape hand focus back to the list; Tab out of the last field does too.
 */
function StampField({
  edge,
  stampMs,
  last,
  tuner,
}: {
  edge: Edge;
  /** The edge's stamp in the file, null with none. */
  stampMs: number | null;
  last: boolean;
  tuner: TunerSession;
}) {
  const t = useT();
  const { edits, offsetMs } = tuner;
  const ref = useRef<HTMLInputElement | null>(null);
  // The ref mirrors the state so a blur right after Enter sees the draft already settled.
  const draftRef = useRef<string | null>(null);
  const [draft, setDraftState] = useState<string | null>(null);
  const setDraft = (value: string | null) => {
    draftRef.current = value;
    setDraftState(value);
  };
  const shown = fieldText(stampMs, offsetMs);
  const bad = draft != null && readTyped(draft).kind === "bad";

  // Applies the draft when it is a time; any other text reverts. Returns whether the field is settled.
  const settle = (): boolean => {
    const text = draftRef.current;
    if (text == null) return true;
    const typed = readTyped(text);
    if (typed.kind === "bad") return false;
    if (typed.kind === "time") edits.commit(edge, typed.playMs);
    setDraft(null);
    return true;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const step = arrowStep(event, "vertical");
    if (step != null) {
      event.preventDefault();
      setDraft(null);
      edits.nudge(edge, step, "field");
      return;
    }
    const action = fieldKeyAction(event.key, event.shiftKey, last);
    if (action == null) return;
    event.preventDefault();
    if (action === "revert") {
      // The editor's Escape would offer to discard the draft.
      event.stopPropagation();
      setDraft(null);
      edits.clearMsg();
    } else if (!settle()) {
      // Not a time: Enter stays in the field, Tab leaves and reverts.
      if (action === "apply") return;
      setDraft(null);
      edits.clearMsg();
    }
    tuner.refocus();
  };

  // Add end asks for the End field before it exists; it takes the ask as it mounts.
  const ask = edits.focusAsk;
  useEffect(() => {
    if (ask?.field !== edge) return;
    edits.clearFocusAsk();
    ref.current?.focus();
    ref.current?.select();
  }, [ask, edge, edits]);

  return (
    <input
      ref={ref}
      className={styles.field}
      data-bad={bad ? "" : undefined}
      value={draft ?? shown}
      placeholder="--:--.--"
      spellCheck={false}
      autoComplete="off"
      inputMode="decimal"
      aria-invalid={bad}
      aria-label={edge === "start" ? t((d) => d.lyricsEditor.tuneStartTime) : t((d) => d.lyricsEditor.tuneEndTime)}
      onChange={(event) => {
        const value = event.target.value;
        setDraft(value);
        if (readTyped(value).kind === "bad") edits.invalid(shown || FALLBACK_EXAMPLE);
        else edits.clearMsg();
      }}
      // The discard flag is a one-shot from an Undo or Redo press: a press that never clicks (disabled, or
      // released off the button) must not throw away text typed later.
      onFocus={() => {
        edits.discard.current = false;
      }}
      onBlur={() => {
        const drop = edits.discard.current;
        edits.discard.current = false;
        if (draftRef.current == null) return;
        if (drop) {
          setDraft(null);
          edits.clearMsg();
          return;
        }
        if (!settle()) {
          setDraft(null);
          edits.clearMsg();
        }
      }}
      onKeyDown={onKeyDown}
    />
  );
}

/** The four nudge buttons beside a field. They never take focus, and keep their keys on the field. */
function Nudges({ edge, tuner, disabled }: { edge: Edge; tuner: TunerSession; disabled: boolean }) {
  const t = useT();
  return (
    <>
      <span className={styles.nudge} role="group" aria-label={t((d) => d.lyricsEditor.tuneNudge)}>
        {NUDGE_STEPS.map((ms) => (
          <button
            key={ms}
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onClick={() => {
              tuner.refocus();
              tuner.edits.nudge(edge, ms, "button");
            }}
          >
            {`${ms > 0 ? "+" : "-"}${Math.abs(ms)}`}
          </button>
        ))}
      </span>
      <span className={styles.unit}>ms</span>
    </>
  );
}

/**
 * The Start and End groups of the tuner. An unstamped line leaves Start blank (typing stamps it) and End
 * waiting on it; a line with no end offers Add end where the model allows one. With `nudges` off (the
 * Words pass) the buttons are left out.
 */
export function TunerFields({ tuner, nudges = true }: { tuner: TunerSession; nudges?: boolean }) {
  const t = useT();
  const { view, offsetMs, edits } = tuner;
  if (!view) return null;
  const stamped = view.startMs != null;
  const endStamp = view.endMs == null ? null : view.endMs + offsetMs;
  const startStamp = view.startMs == null ? null : view.startMs + offsetMs;

  let end;
  if (view.gap) end = null;
  else if (!stamped) {
    end = <span className={styles.note}>{t((d) => d.lyricsEditor.tuneStampFirst)}</span>;
  } else if (endStamp != null) {
    end = (
      <>
        <StampField edge="end" stampMs={endStamp} last tuner={tuner} />
        {nudges ? <Nudges edge="end" tuner={tuner} disabled={false} /> : null}
        <Tooltip label={t((d) => d.lyricsEditor.tuneRemoveEnd)}>
          <IconButton
            tabIndex={-1}
            aria-label={t((d) => d.lyricsEditor.tuneRemoveEnd)}
            onClick={() => {
              tuner.refocus();
              edits.removeEnd();
            }}
          >
            <X size={13} strokeWidth={1.8} />
          </IconButton>
        </Tooltip>
      </>
    );
  } else {
    end = (
      <>
        <span className={styles.note}>
          {view.nextMs == null ? t((d) => d.lyricsEditor.tuneRunsEnd) : t((d) => d.lyricsEditor.tuneRunsNext)}
        </span>
        {view.canEnd ? (
          <QuietButton tabIndex={-1} onClick={edits.addEnd}>
            <Plus size={13} strokeWidth={1.8} />
            {t((d) => d.lyricsEditor.tuneAddEnd)}
          </QuietButton>
        ) : null}
      </>
    );
  }

  return (
    <>
      <span className={styles.group}>
        <span className={styles.name}>{t((d) => d.lyricsEditor.tuneStartName)}</span>
        <StampField
          edge="start"
          stampMs={startStamp}
          last={view.gap || endStamp == null}
          tuner={tuner}
        />
        {nudges ? <Nudges edge="start" tuner={tuner} disabled={!stamped} /> : null}
      </span>
      {end ? (
        <span className={styles.group}>
          <span className={styles.name}>{t((d) => d.lyricsEditor.tuneEndName)}</span>
          {end}
        </span>
      ) : null}
    </>
  );
}
