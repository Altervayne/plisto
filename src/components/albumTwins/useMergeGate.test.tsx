// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { useMergeGate } from "./useMergeGate";

const h = vi.hoisted(() => ({ loaded: true, scan: "idle" }));

vi.mock("../organize/useWriteGate", () => ({
  useWriteGate: () =>
    h.loaded ? { blocked: false, tip: undefined } : { blocked: true, tip: "Available once albums and playlists have loaded" },
}));
vi.mock("../../state/store", () => ({ useScanStatus: () => h.scan }));

function Probe() {
  const gate = useMergeGate();
  return <i data-blocked={String(gate.blocked)} data-tip={gate.tip ?? ""} />;
}

beforeEach(() => {
  h.loaded = true;
  h.scan = "idle";
});

describe("useMergeGate", () => {
  it("opens once loaded with no scan running", () => {
    expect(renderToStaticMarkup(<Probe />)).toBe('<i data-blocked="false" data-tip=""></i>');
  });

  it("waits on a running scan with the scan tip", () => {
    h.scan = "scanning";
    expect(renderToStaticMarkup(<Probe />)).toContain('data-tip="A scan is running. Merging waits until it finishes."');
  });

  it("names the load first while both hold", () => {
    h.loaded = false;
    h.scan = "scanning";
    expect(renderToStaticMarkup(<Probe />)).toContain('data-tip="Available once albums and playlists have loaded"');
  });
});
