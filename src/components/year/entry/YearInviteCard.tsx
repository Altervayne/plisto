// -- Framework Imports --
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";

// -- Icon Imports --
import { Play, X } from "lucide-react";

// -- Component Imports --
import { IconButton } from "../../common/IconButton";
import { PrimaryButton } from "../../common/PrimaryButton";
import { QuietButton } from "../../common/QuietButton";
import { YearSleeve } from "../YearSleeve";

// -- Hook Imports --
import { useMountTransition } from "../../../hooks/useMountTransition";

// -- State Imports --
import { usePreferencesLoaded } from "../../../state/preferences/store";
import { reviewPage } from "../../../state/year/reviewModel";
import { cardSeason, inviteToShow } from "../../../state/year/inviteMachine";
import { useInviteBlocked } from "../../../state/year/useInviteBlocked";
import { useMonthPalettes } from "../../../state/year/useMonthPalettes";
import { useYearList, useYearReview } from "../../../state/year/useYearReview";
import { yearNow } from "../../../state/year/yearClock";
import {
  useDismissYearInvite,
  useMarkJanuaryShown,
  useYearEnabled,
  useYearInvites,
} from "../../../state/year/yearPrefs";

// -- Utils Imports --
import { glowColors } from "./inviteGlow";

// -- Type Imports --
import type { InviteShow } from "../../../state/year/inviteMachine";
import type { MonthBar } from "../../../state/year/reviewModel";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./YearInviteCard.module.css";

/** The card's exit before it unmounts, matching the exit keyframe. */
const EXIT_MS = 160;

/** The sleeve's edge on the card. */
const SLEEVE_SIZE = 148;

const NO_MONTHS: MonthBar[] = Array.from({ length: 12 }, () => ({ plays: 0, albumId: null }));

/**
 * The invitation to look back, a larger sibling of the update card: the year's sleeve rises on a glow
 * in its own album colours and slides its record out. Mount once in the main window; it shows from 21
 * December and decides for itself when, so outside the season it reads nothing. `onOpen` lands on the
 * year's page. Static under reduced motion.
 */
export function YearInviteCard({
  onOpen,
  playerShowing,
}: {
  onOpen: (year: number) => void;
  playerShowing: boolean;
}) {
  const enabled = useYearEnabled();
  const loaded = usePreferencesLoaded();
  if (!enabled || !loaded || !cardSeason(yearNow())) return null;
  return <InviteGate onOpen={onOpen} playerShowing={playerShowing} />;
}

/** Reads the year list and the records, holds the card for the session and plays its enter and exit. */
function InviteGate({ onOpen, playerShowing }: { onOpen: (year: number) => void; playerShowing: boolean }) {
  const list = useYearList();
  const invites = useYearInvites();
  const blocked = useInviteBlocked(playerShowing);
  const markJanuaryShown = useMarkJanuaryShown();
  const [held, setHeld] = useState<InviteShow | null>(null);

  const show = list ? inviteToShow({ now: yearNow(), enabled: true, invites, list, blocked, held }) : null;

  // The card stays for the session once it is up: stamping January as shown must not take it away.
  useEffect(() => {
    if (show && (held?.year !== show.year || held.copy !== show.copy)) setHeld(show);
  }, [show, held]);
  useEffect(() => {
    if (held?.copy === "january") markJanuaryShown(held.year);
  }, [held, markJanuaryShown]);

  const card = useMountTransition(show != null, EXIT_MS);
  // The last card shown, so its text holds through the exit fade.
  const last = useRef<InviteShow | null>(null);
  if (show) last.current = show;
  const view = last.current;
  if (!card.mounted || !view || !list) return null;

  const plays = list.find((entry) => entry.year === view.year)?.plays ?? 0;
  return <InviteSurface show={view} plays={plays} state={card.state} onOpen={onOpen} />;
}

function InviteSurface({
  show,
  plays,
  state,
  onOpen,
}: {
  show: InviteShow;
  plays: number;
  state: "enter" | "exit";
  onOpen: (year: number) => void;
}) {
  const t = useT();
  const dismiss = useDismissYearInvite();
  const { review } = useYearReview(show.year);
  const months = useMemo(() => (review ? reviewPage(review, 0).months : NO_MONTHS), [review]);
  const palettes = useMonthPalettes(months.map((m) => m.albumId));
  const glow = glowColors(months, palettes);

  const january = show.copy === "january";
  const style = Object.fromEntries(glow.map((color, i) => [`--glow-${i}`, color])) as CSSProperties;
  const playsText = t((d) => d.year.page.plays, { n: plays });

  return (
    <div className={styles.card} data-state={state} data-glow={glow.length} style={style} role="status" aria-live="polite">
      <div className={styles.stage}>
        <div className={styles.bloom} aria-hidden="true" />
        <div className={styles.sleeve}>
          <YearSleeve months={months} year={show.year} size={SLEEVE_SIZE} palettes={palettes} slide />
          <span className={styles.sheen} aria-hidden="true" />
        </div>
        <div className={styles.close}>
          <IconButton aria-label={t((d) => d.year.invite.close)} onClick={() => dismiss(show.year)}>
            <X size={15} strokeWidth={2} aria-hidden="true" />
          </IconButton>
        </div>
      </div>
      <div className={styles.body}>
        <span className={styles.kicker}>
          {t((d) => (january ? d.year.invite.januaryKicker : d.year.invite.kicker), { year: show.year })}
        </span>
        <p className={styles.title}>
          {t((d) => (january ? d.year.invite.januaryTitle : d.year.invite.title), { year: show.year })}
        </p>
        <p className={styles.text}>
          {t((d) => (january ? d.year.invite.januaryText : d.year.invite.text), { plays: playsText })}
        </p>
      </div>
      <div className={styles.actions}>
        <span className={styles.spacer} />
        <QuietButton onClick={() => dismiss(show.year)}>{t((d) => d.year.invite.notNow)}</QuietButton>
        <PrimaryButton onClick={() => onOpen(show.year)}>
          <Play size={12} strokeWidth={2.2} aria-hidden="true" />
          {t((d) => d.year.invite.open)}
        </PrimaryButton>
      </div>
    </div>
  );
}
