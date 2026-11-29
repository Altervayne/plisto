// -- Component Imports --
import { SegmentedControl } from "../../common/SegmentedControl";

// -- i18n Imports --
import { useT } from "../../../i18n";

/** The two passes of Timing mode: lines first, then their words. */
export type TimingPassName = "lines" | "words";

/** The "Lines | Words" switch at the head of the key hints. Words is off until a line has a stamp. */
export function TimingPass({
  pass,
  canWords,
  onPass,
}: {
  pass: TimingPassName;
  canWords: boolean;
  onPass: (pass: TimingPassName) => void;
}) {
  const t = useT();
  return (
    <SegmentedControl
      small
      label={t((d) => d.lyricsEditor.passLabel)}
      value={pass}
      onChange={onPass}
      segments={[
        { value: "lines", label: t((d) => d.lyricsEditor.passLines) },
        {
          value: "words",
          label: t((d) => d.lyricsEditor.passWords),
          disabled: !canWords,
          hint: canWords ? undefined : t((d) => d.lyricsEditor.wordsNeedStamps),
        },
      ]}
    />
  );
}
