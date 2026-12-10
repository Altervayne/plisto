// -- Utils Imports --
import { groupLabelText } from "./groupLabelText";

// -- Type Imports --
import type { Translate } from "../../../i18n";
import type { BrowseOrder } from "./browseOrder";

/** The toolbar's place readout: "n of total", led by the focused record's group when grouped. */
export function browseReadout(order: BrowseOrder, focus: number, nowYear: number, t: Translate): string {
  if (order.items.length === 0) return "";
  const vars = { n: focus + 1, total: order.items.length };
  return order.groups.length > 0
    ? t((d) => d.collection.browseReadoutGroup, {
        ...vars,
        group: groupLabelText(order.groups[order.groupOf[focus]].label, t, nowYear),
      })
    : t((d) => d.collection.browseReadout, vars);
}
