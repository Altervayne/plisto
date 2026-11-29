// -- Test Imports --
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { GoneBlock } from "./GoneBlock";

// -- Type Imports --
import type { LocateStep } from "../settings/locateFlow";

const refused = (reason: Extract<LocateStep, { kind: "refused" }>["reason"]): LocateStep => ({
  kind: "refused",
  name: "Music",
  folder: "E:\\Music\\Rock",
  reason,
});

const render = (step: LocateStep, onCheck?: (folder: string) => void) =>
  renderToStaticMarkup(
    <GoneBlock
      kind="offline"
      path="D:\\Music"
      count={3}
      step={step}
      locked={false}
      removeBlocked={false}
      onConfirm={() => {}}
      onRetry={() => {}}
      onCheck={onCheck}
      onDismiss={() => {}}
    />,
  );

describe("GoneBlock nearby refusal", () => {
  it("offers a button for the suggested folder when it can check one", () => {
    const html = render(refused({ code: "nearby", folder: "E:\\Music" }), () => {});
    expect(html).toContain("Check E:\\Music");
  });

  it("offers no button without a check action or for another refusal", () => {
    expect(render(refused({ code: "nearby", folder: "E:\\Music" }))).not.toContain("Check E:");
    expect(render(refused({ code: "same" }), () => {})).not.toContain("Check E:");
  });
});
