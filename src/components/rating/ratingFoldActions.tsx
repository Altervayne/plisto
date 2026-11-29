// -- Component Imports --
import { QuietButton } from "../common/QuietButton";
import { Tooltip } from "../common/Tooltip";

// -- Type Imports --
import type { FoldAction } from "../common/ActionFold/FoldedActions";
import type { Translate } from "../../i18n";
import type { SelectionRating } from "./useSelectionRating";

/**
 * The selection bar's Rate and Favourite actions. They reach the selected tracks that can be rated; none
 * left greys them out. Rate opens the popover through `onRate`; folded into More, it offers the stars as steps.
 */
export function ratingFoldActions(
  t: Translate,
  rating: SelectionRating,
  rateOpen: boolean,
  onRate: () => void,
): FoldAction[] {
  const rateLabel = t((d) => d.ratings.rate);
  const favouriteLabel = t((d) => d.ratings[rating.favouriteMode === "remove" ? "removeFavourite" : rating.favouriteMode]);
  const noRateable = rating.rateable.length === 0;
  const tip = noRateable ? t((d) => d.player.fileMissing) : undefined;
  const steps = [5, 4, 3, 2, 1, 0].map((n) => ({
    label: n === 0 ? t((d) => d.ratings.clearRating) : t((d) => d.ratings.starsCount, { n }),
    onSelect: () => void rating.rate(n),
  }));

  return [
    {
      id: "rate",
      keep: 3,
      group: 6,
      label: rateLabel,
      onSelect: onRate,
      disabled: noRateable,
      steps,
      node: (
        <Tooltip label={tip}>
          <QuietButton aria-haspopup="dialog" aria-expanded={rateOpen} onClick={onRate} disabled={noRateable}>
            {rateLabel}
          </QuietButton>
        </Tooltip>
      ),
    },
    {
      id: "favourite",
      keep: 4,
      group: 6,
      label: favouriteLabel,
      onSelect: () => void rating.toggleFavourite(),
      disabled: noRateable,
      node: (
        <Tooltip label={tip}>
          <QuietButton onClick={() => void rating.toggleFavourite()} disabled={noRateable}>
            {favouriteLabel}
          </QuietButton>
        </Tooltip>
      ),
    },
  ];
}
