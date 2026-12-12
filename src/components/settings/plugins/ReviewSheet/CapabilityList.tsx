// -- State Imports --
import { useNetEnvironment } from "../../../../state/plugins/useNetEnvironment";

// -- Utils Imports --
import { knownCapabilities } from "../../../../state/plugins/capabilities";
import { isDevOrigin } from "../../../../state/plugins/origins";
import { isNewCapability, isNewOrigin } from "../../../../state/plugins/review";

// -- i18n Imports --
import { useT } from "../../../../i18n";

// -- Type Imports --
import type { ReviewSubject } from "../../../../state/plugins/review";
import type { PluginCapability } from "../../../../types";

// -- Style Imports --
import styles from "./ReviewSheet.module.css";

// A native plugin reads nothing through Plisto's API, so the note applies to the UI tier only. A
// visualizer sees what is playing, so it reads too.
const READS: PluginCapability[] = ["library.read", "playback.read", "visualizer", "visualizer.waveform", "visualizer.words"];
const readsPlisto = (subject: ReviewSubject): boolean =>
  subject.tier === "ui" && subject.capabilities.some((cap) => READS.includes(cap));

/**
 * What the plugin asks for, in Plisto's own words: one line per capability, never the plugin's text.
 * A capability or network origin the approved version lacked carries a New badge. The network line
 * lists the declared origins beneath it as plain text, and says the plugin can play audio from them when it
 * also holds the stream capability. A capability value this Plisto has no label for
 * is not drawn (it is still granted unchanged).
 */
export function CapabilityList({ subject, heading }: { subject: ReviewSubject; heading: string }) {
  const t = useT();
  const caps = knownCapabilities(subject.capabilities);
  const proxy = useNetEnvironment(caps.includes("network"));

  return (
    <div className={styles.sect}>
      <span className={styles.label}>{heading}</span>
      <ul className={styles.caps}>
        {caps.map((cap) => (
          <li key={cap}>
            <div className={styles.capText}>
              {t((d) => d.plugins.capability[cap])}
              {isNewCapability(subject, cap) ? (
                <span className={styles.badge}>{t((d) => d.plugins.sheet.newBadge)}</span>
              ) : null}
              {cap === "network" && subject.origins.length > 0 ? (
                <ul className={styles.origins}>
                  {subject.origins.map((origin) => (
                    <li key={origin}>
                      {origin}
                      {isDevOrigin(origin) ? (
                        <span className={styles.devTag}>{t((d) => d.plugins.sheet.devOrigin)}</span>
                      ) : null}
                      {isNewOrigin(subject, origin) ? (
                        <span className={styles.badge}>{t((d) => d.plugins.sheet.newBadge)}</span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              {cap === "network" && caps.includes("playback.stream") ? (
                <p className={styles.netNote}>{t((d) => d.plugins.sheet.streamNetwork)}</p>
              ) : null}
              {cap === "network" ? (
                <p className={styles.netNote}>{t((d) => d.plugins.sheet.networkHow)}</p>
              ) : null}
              {cap === "network" && readsPlisto(subject) ? (
                <p className={styles.netNote}>{t((d) => d.plugins.sheet.networkReadsNote)}</p>
              ) : null}
              {cap === "network" && proxy !== "none" ? (
                <p className={styles.proxyNote}>{t((d) => d.plugins.net.proxyWarning)}</p>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
