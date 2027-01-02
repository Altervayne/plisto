/*
 * The shell's mount-time reads: the saved session and the preferences. The library boot starts every
 * library read, and standalone runs that boot here, since no gate ran it.
 */

// -- Framework Imports --
import { useEffect } from "react";

// -- State Imports --
import { useBoot } from "../../state/store";
import { useLoadPreferences } from "../../state/preferences/store";
import { restoreResume } from "../../state/player/restoreResume";
import { settleWarningKind } from "../../state/player/visualizerWarning";

export function useShellBoot(standalone: boolean): void {
  const boot = useBoot();
  const loadPreferences = useLoadPreferences();

  // Seat the saved session paused. Only a launch with no file to open reaches the non-standalone shell,
  // so an open-with launch never restores and leaves the blob intact.
  useEffect(() => {
    if (!standalone) void restoreResume();
  }, [standalone]);

  // Right after the preferences load the visualizer notice settles its wording, before the Player can
  // write a key that would change it; only the shell does this (the tray and the widget never show the
  // notice), and it is idempotent.
  useEffect(() => {
    void loadPreferences().then(settleWarningKind);
  }, [loadPreferences]);

  useEffect(() => {
    if (standalone) void boot();
  }, [standalone, boot]);
}
