// -- Test Imports --
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { EditorLines } from "./EditorLines";

// -- Type Imports --
import type { DraftOutcome } from "../../../state/lyrics/draft";

const render = (
  outcome: DraftOutcome | null,
  extra: {
    encoding?: string;
    malformed?: boolean;
    reach?: "offline" | "missing";
    needsReload?: boolean;
    shared?: boolean;
    unstamped?: number;
    announce?: string;
    timeThem?: boolean;
    untimedWords?: { count: number; word: string };
    routeLine?: "format" | "onlyLrc";
  } = {},
) =>
  renderToStaticMarkup(
    <EditorLines
      outcome={outcome}
      name="Harbour Lights.lrc"
      fileName="Harbour Lights.opus"
      routeLine={extra.routeLine ?? null}
      folder="D:\Music"
      encoding={extra.encoding ?? null}
      malformed={extra.malformed ?? false}
      reach={extra.reach ?? null}
      needsReload={extra.needsReload ?? false}
      shared={extra.shared ?? false}
      unstamped={extra.unstamped ?? 0}
      untimedWords={extra.untimedWords ?? null}
      busy={false}
      announce={extra.announce ? { text: extra.announce, seq: 1 } : null}
      onTimeThem={extra.timeThem ? () => {} : null}
      onTimeWords={extra.untimedWords ? () => {} : null}
      onUndo={() => {}}
      onAllow={() => {}}
      onDismiss={() => {}}
      onReload={() => {}}
    />,
  );

const refused = (kind: string, code: string | null = null): DraftOutcome =>
  ({ kind: "refused", failure: { kind, code } }) as DraftOutcome;

describe("the state lines", () => {
  it("show nothing for a draft with nothing to say", () => {
    expect(render(null)).not.toContain("<b");
  });

  it("announce an outcome in the live region, and keep standing facts out of it", () => {
    const html = render({ kind: "optIn" }, { shared: true });
    const live = html.slice(html.indexOf('role="status"'), html.indexOf("Shared with another"));
    expect(live).toContain("Lyrics files are off");
    expect(html.match(/role="status"/g)).toHaveLength(1);
  });

  it("keep Undo after an undo refused for a reason that passes, and say why", () => {
    const html = render({
      kind: "saved",
      undoHandle: "u",
      reencoded: false,
      wrote: ["sidecar"],
      undoFailure: { kind: "fileWrite", code: null },
    });
    expect(html).toContain("Undo");
    expect(html).toContain("Not undone");
    expect(html).toContain("Wait for it to finish");
  });

  it("stand in for the text when the folder is offline or the file is gone", () => {
    expect(render(null, { reach: "offline" })).toContain("D:\\Music is not connected, so Plisto cannot read");
    expect(render(null, { reach: "missing" })).toContain("The music file is gone");
  });

  it("say why Save is off after a failed read back", () => {
    expect(render(null, { needsReload: true })).toContain("Reload");
  });

  it("warn of characters that could not be read", () => {
    expect(render(null, { encoding: "UTF-8", malformed: true })).toContain("could not be read as UTF-8");
  });

  it("show a save with its Undo, and a conversion to UTF-8", () => {
    expect(render({ kind: "saved", undoHandle: "u", reencoded: false, wrote: ["sidecar"], undoFailure: null })).toContain("Saved Harbour Lights.lrc");
    expect(render({ kind: "saved", undoHandle: "u", reencoded: false, wrote: ["sidecar"], undoFailure: null })).toContain("Undo");
    expect(render({ kind: "saved", undoHandle: "u", reencoded: true, wrote: ["sidecar"], undoFailure: null })).toContain("written as UTF-8");
  });

  it("name the music file when a save landed only in its tags, and the extra write for both", () => {
    const tags = render({ kind: "saved", undoHandle: "u", reencoded: false, wrote: ["tags"], undoFailure: null });
    expect(tags).toContain("Saved in Harbour Lights.opus");
    expect(tags).not.toContain("Saved Harbour Lights.lrc");
    const both = render({
      kind: "saved",
      undoHandle: "u",
      reencoded: false,
      wrote: ["sidecar", "tags"],
      undoFailure: null,
    });
    expect(both).toContain("Saved Harbour Lights.lrc");
    expect(both).toContain("Also saved in the music file.");
  });

  it("say a file cannot hold lyrics, or that only the .lrc is saved", () => {
    expect(render(null, { routeLine: "format" })).toContain("This file can&#x27;t hold lyrics.");
    expect(render(null, { routeLine: "onlyLrc" })).toContain("Only the .lrc file is saved.");
    expect(render(null)).not.toContain("hold lyrics");
  });

  it("offer Allow and save while lyrics files are off", () => {
    const html = render({ kind: "optIn" });
    expect(html).toContain("Lyrics files are off");
    expect(html).toContain("Allow and save");
    expect(html).toContain("Cancel");
  });

  it.each([
    ["offline", "Not saved: the folder is offline", "D:\\Music is not connected."],
    ["denied", "Not saved: Harbour Lights.lrc is read-only", "Clear the read-only flag"],
    ["changed", "Not saved: Harbour Lights.lrc changed on disk", "Reload"],
    ["missing", "Not saved: the music file is gone", "no longer on disk"],
    ["fileWrite", "Not saved: Plisto is busy", "Wait for it to finish"],
    ["format", "Not saved", "can&#x27;t hold lyrics"],
    ["refused", "Not saved", "could not keep the file exact"],
  ])("word a %s refusal", (kind, title, text) => {
    const html = render(refused(kind));
    expect(html).toContain(title);
    expect(html).toContain(text);
  });

  it("quote the Windows error of another failure", () => {
    expect(render(refused("other", "1392"))).toContain("Windows error 1392");
  });

  it("show the encoding, the shared file and the untimed lines together", () => {
    const html = render(null, { encoding: "Windows-1252", shared: true, unstamped: 2 });
    expect(html).toContain("Read as Windows-1252");
    expect(html).toContain("Shared with another music file");
    expect(html).toContain("2 lines have no time yet");
  });
});

describe("EditorLines in Timing", () => {
  it("offers Time them on the untimed lines only while Text mode shows", () => {
    expect(render(null, { unstamped: 2, timeThem: true })).toMatch(/<button[^>]*>Time them<\/button>/);
    expect(render(null, { unstamped: 2 })).not.toContain("<button");
  });

  it("reads a timing edit in the live region", () => {
    const html = render(null, { announce: "Line 7 at 00:44.65" });
    expect(html).toMatch(/role="status"[^>]*>.*Line 7 at 00:44\.65/);
  });

  it("names the one word an edit left untimed and offers Time it", () => {
    const html = render(null, { untimedWords: { count: 1, word: "stopped" } });
    expect(html).toContain("1 word has no time yet");
    expect(html).toContain("&quot;stopped&quot; sweeps with the word before it until it is timed.");
    expect(html).toMatch(/<button[^>]*>Time it<\/button>/);
  });
});
