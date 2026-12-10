/*
 * The year review reads. One year's review is fetched when asked for and kept per year, so a year switch
 * shows the held review at once while a fresh read lands. A recorded play refetches after a pause, so a
 * burst of plays reads once. The year list behind the History door is read the same way.
 */

// -- Framework Imports --
import { useEffect, useRef, useState } from "react";

// -- State Imports --
import { usePlaysVersion } from "../player/store";

// -- IPC Imports --
import { getYearList, getYearReview } from "../../lib/ipc";
import { withRetry } from "../../lib/withRetry";

// -- Type Imports --
import type { YearReview, YearSummary } from "../../types";

/** How long after a recorded play the open page waits before it reads again. */
const REFETCH_MS = 2000;

const reviews = new Map<number, YearReview>();
let list: YearSummary[] | null = null;

/** A year's review, and where its read stands. */
export interface YearReviewRead {
  review: YearReview | null;
  status: "loading" | "ready" | "error";
}

/** The first read goes at once; a later one, driven by a recorded play, waits out a burst. */
function useRead<T>(key: unknown, read: () => Promise<T>, hold: (value: T) => void): boolean {
  const playsVersion = usePlaysVersion();
  const [failed, setFailed] = useState(false);
  const firstFor = useRef<unknown>(undefined);
  const readRef = useRef(read);
  readRef.current = read;
  const holdRef = useRef(hold);
  holdRef.current = hold;

  useEffect(() => {
    let alive = true;
    const delay = firstFor.current === key ? REFETCH_MS : 0;
    if (delay === 0) setFailed(false);
    const timer = setTimeout(() => {
      firstFor.current = key;
      withRetry(() => readRef.current(), 3).then(
        (value) => {
          if (!alive) return;
          holdRef.current(value);
          setFailed(false);
        },
        () => {
          if (alive) setFailed(true);
        },
      );
    }, delay);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [key, playsVersion]);

  return failed;
}

/** One year's review, or null while it loads. A year switch reads the held review first. */
export function useYearReview(year: number): YearReviewRead {
  const [current, setCurrent] = useState<{ year: number; review: YearReview | null }>({
    year,
    review: reviews.get(year) ?? null,
  });
  const failed = useRead(
    year,
    () => getYearReview(year),
    (review) => {
      reviews.set(year, review);
      setCurrent({ year, review });
    },
  );
  const review = current.year === year ? current.review : (reviews.get(year) ?? null);
  const status = review ? "ready" : failed ? "error" : "loading";
  return { review, status };
}

/** The years with plays plus the current one, oldest first; null until the first read lands. */
export function useYearList(): YearSummary[] | null {
  const [value, setValue] = useState<YearSummary[] | null>(list);
  useRead(
    "list",
    () => getYearList(),
    (next) => {
      list = next;
      setValue(next);
    },
  );
  return value;
}
