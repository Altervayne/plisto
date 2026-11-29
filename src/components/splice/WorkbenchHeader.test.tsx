// -- Test Imports --
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { WorkbenchHeader } from "./WorkbenchHeader";

const render = (props: { outside?: boolean; trailing?: boolean }) =>
  renderToStaticMarkup(
    <WorkbenchHeader
      verb="split"
      filename="set.flac"
      ext="flac"
      outside={props.outside}
      trailing={props.trailing ? <button>Change file</button> : undefined}
      onBack={vi.fn()}
    />,
  );

describe("WorkbenchHeader", () => {
  it("omits the pill for a library file", () => {
    expect(render({})).not.toContain("Not in your library");
  });

  it("marks a file outside the library", () => {
    expect(render({ outside: true })).toContain("Not in your library");
  });

  it("renders the trailing slot at the row end", () => {
    expect(render({ trailing: true })).toContain("Change file");
    expect(render({})).not.toContain("Change file");
  });
});
