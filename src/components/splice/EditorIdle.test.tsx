// -- Test Imports --
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("./picker/FilePicker", () => ({
  FilePicker: ({ mode, session }: { mode: string; session: unknown }) => (
    <div data-picker={mode} data-session={String(session)} />
  ),
}));

// -- Unit Imports --
import { EditorIdle } from "./EditorIdle";

// -- i18n Imports --
import { en } from "../../i18n/en";

describe("EditorIdle", () => {
  it("shows the title, the intro line and the inline picker with no session", () => {
    const html = renderToStaticMarkup(<EditorIdle />);
    expect(html).toContain(en.splice.editorTitle);
    expect(html).toContain(en.splice.picker.intro);
    expect(html).toContain('data-picker="inline"');
    expect(html).toContain('data-session="null"');
  });
});
