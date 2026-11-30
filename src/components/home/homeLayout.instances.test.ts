// -- Test Imports --
import { describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import {
  addBox,
  configureBox,
  instanceId,
  parseLayout,
  removeBox,
  reorderLayout,
  serializeLayout,
  switchLayout,
} from "./homeLayout";
import { seedLayout } from "./boxCatalog";

// -- Type Imports --
import type { BoxConfig, BoxSpec, BoxType } from "./boxCatalog";

// The catalog gains three stand-in types the engine must handle before their boxes exist: two multi
// types (one with a config that drops the box when invalid) and a single type whose invalid config
// reads as none.
vi.mock("./boxCatalog", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./boxCatalog")>();
  const target = (raw: unknown): BoxConfig | null => {
    const value = raw as { kind?: unknown; id?: unknown } | undefined;
    return value && (value.kind === "playlist" || value.kind === "album") && typeof value.id === "number"
      ? { kind: value.kind, id: value.id }
      : null;
  };
  const kinds = (raw: unknown): BoxConfig | undefined =>
    raw && typeof (raw as { album?: unknown }).album === "boolean" ? { album: (raw as { album: boolean }).album } : undefined;
  const extra: Record<string, BoxSpec> = {
    pinned: {
      size: "2x1",
      allowedSizes: actual.LIST_SIZES,
      shape: "list",
      modes: ["player", "organizer"],
      section: "yours",
      multi: true,
      seeds: false,
      layouts: actual.LAYOUT_KINDS,
    },
    spotlight: {
      size: "2x2",
      allowedSizes: ["2x1", "2x2", "3x2"],
      shape: "list",
      modes: ["player", "organizer"],
      section: "yours",
      multi: true,
      seeds: false,
      parseConfig: target,
    },
    spin: {
      size: "2x2",
      allowedSizes: ["2x2"],
      shape: "list",
      modes: ["player"],
      section: "listening",
      parseConfig: kinds,
    },
  };
  return { ...actual, BOX_CATALOG: { ...actual.BOX_CATALOG, ...extra } };
});

const PINNED = "pinned" as BoxType;
const SPOTLIGHT = "spotlight" as BoxType;

describe("instanceId", () => {
  it("takes a multi id carrying its type prefix", () => {
    expect(instanceId(PINNED, "pinned:12")).toBe("pinned:12");
    expect(instanceId(SPOTLIGHT, "spotlight:k3x9")).toBe("spotlight:k3x9");
  });

  it("refuses a multi id that is missing, bare, foreign or empty after the prefix", () => {
    expect(instanceId(PINNED, undefined)).toBeNull();
    expect(instanceId(PINNED, "pinned")).toBeNull();
    expect(instanceId(PINNED, "pinned:")).toBeNull();
    expect(instanceId(PINNED, "spotlight:12")).toBeNull();
    expect(instanceId(PINNED, 12)).toBeNull();
  });
});

describe("parseLayout with multi-instance boxes", () => {
  it("keeps several instances of one multi type, each under its own id", () => {
    const saved =
      '[{"id":"pinned:1","type":"pinned","size":"2x1"},{"id":"pinned:2","type":"pinned","size":"2x2","layout":"list"}]';
    expect(parseLayout(saved, "player")).toEqual([
      { id: "pinned:1", type: "pinned", size: "2x1" },
      { id: "pinned:2", type: "pinned", size: "2x2", layout: "list" },
    ]);
  });

  it("drops a multi entry without a valid prefixed id, keeping the rest", () => {
    const saved =
      '[{"type":"pinned","size":"2x1"},{"id":"pinned","type":"pinned","size":"2x1"},' +
      '{"id":"mostPlayed","type":"pinned","size":"2x1"},{"id":"pinned:7","type":"pinned","size":"2x1"}]';
    expect(parseLayout(saved, "player")).toEqual([{ id: "pinned:7", type: "pinned", size: "2x1" }]);
  });

  it("dedupes a repeated multi id, keeping its first placement", () => {
    const saved =
      '[{"id":"pinned:3","type":"pinned","size":"2x2"},{"id":"pinned:3","type":"pinned","size":"2x1"}]';
    expect(parseLayout(saved, "player")).toEqual([{ id: "pinned:3", type: "pinned", size: "2x2" }]);
  });

  it("falls back to the seed when only unplaceable multi entries remain", () => {
    expect(parseLayout('[{"type":"pinned","size":"2x1"}]', "player")).toEqual(seedLayout("player"));
  });

  it("keeps a valid config through the type's parser", () => {
    const saved = '[{"id":"spotlight:a","type":"spotlight","size":"3x2","config":{"kind":"album","id":9,"x":1}}]';
    expect(parseLayout(saved, "player")).toEqual([
      { id: "spotlight:a", type: "spotlight", size: "3x2", config: { kind: "album", id: 9 } },
    ]);
  });

  it("drops an entry whose parser rejects its config", () => {
    const saved =
      '[{"id":"spotlight:a","type":"spotlight","size":"2x2","config":{"kind":"radio"}},' +
      '{"id":"spotlight:b","type":"spotlight","size":"2x2"},{"type":"mostPlayed","size":"2x1"}]';
    expect(parseLayout(saved, "player")).toEqual([{ id: "mostPlayed", type: "mostPlayed", size: "2x1" }]);
  });

  it("keeps an entry whose parser reads an invalid config as none", () => {
    expect(parseLayout('[{"type":"spin","size":"2x2","config":"on"}]', "player")).toEqual([
      { id: "spin", type: "spin", size: "2x2" },
    ]);
    expect(parseLayout('[{"type":"spin","size":"2x2","config":{"album":false}}]', "player")).toEqual([
      { id: "spin", type: "spin", size: "2x2", config: { album: false } },
    ]);
  });

  it("reads a layout on a type that offers none as none", () => {
    expect(parseLayout('[{"id":"spotlight:a","type":"spotlight","size":"2x2","layout":"list","config":{"kind":"playlist","id":1}}]', "player")).toEqual([
      { id: "spotlight:a", type: "spotlight", size: "2x2", config: { kind: "playlist", id: 1 } },
    ]);
  });
});

describe("mutators on multi-instance boxes", () => {
  const base = [
    { id: "pinned:1", type: PINNED, size: "2x1" as const },
    { id: "mostPlayed", type: "mostPlayed" as const, size: "2x1" as const },
    { id: "pinned:2", type: PINNED, size: "2x1" as const },
  ];

  it("adds a multi box under the id it is given", () => {
    const result = addBox(base, PINNED, { id: "pinned:9" });
    expect(result.id).toBe("pinned:9");
    expect(result.layout[result.layout.length - 1]).toEqual({ id: "pinned:9", type: "pinned", size: "2x1" });
  });

  it("adds a multi box under a fresh prefixed id when none or an invalid one is given", () => {
    const first = addBox(base, SPOTLIGHT, { config: { kind: "playlist", id: 4 } });
    const second = addBox(first.layout, SPOTLIGHT, { id: "nope" });
    expect(first.id).toMatch(/^spotlight:[0-9a-z]+$/);
    expect(second.id).toMatch(/^spotlight:[0-9a-z]+$/);
    expect(second.id).not.toBe(first.id);
    expect(first.layout[first.layout.length - 1]).toEqual({ id: first.id, type: "spotlight", size: "2x2", config: { kind: "playlist", id: 4 } });
  });

  it("refuses a bad config on a multi box, which survives the write and the next read", () => {
    const placed = [{ id: "spotlight:a", type: SPOTLIGHT, size: "2x2" as const, config: { kind: "album", id: 3 } }];
    const written = configureBox(placed, "spotlight:a", { kind: "radio" });
    expect(written).toEqual(placed);
    expect(parseLayout(serializeLayout(written), "player")).toEqual(placed);
  });

  it("stores the parsed config, not the raw one", () => {
    const placed = [{ id: "spotlight:a", type: SPOTLIGHT, size: "2x2" as const, config: { kind: "album", id: 3 } }];
    expect(configureBox(placed, "spotlight:a", { kind: "playlist", id: 5, junk: 1 })[0].config).toEqual({ kind: "playlist", id: 5 });
  });

  it("places nothing when a new multi box brings a bad config", () => {
    expect(addBox(base, SPOTLIGHT, { config: { kind: "radio" } })).toEqual({ layout: base, id: null });
  });

  it("never places one multi id twice", () => {
    const result = addBox(base, PINNED, { id: "pinned:2" });
    expect(result.layout).toEqual(base);
    expect(result.id).toBe("pinned:2");
  });

  it("reorders, switches and removes one instance without touching its sibling", () => {
    expect(reorderLayout(base, "pinned:2", "pinned:1").map((b) => b.id)).toEqual(["pinned:2", "pinned:1", "mostPlayed"]);
    expect(switchLayout(base, "pinned:2", "cards")[2]).toEqual({ id: "pinned:2", type: "pinned", size: "3x1", layout: "cards" });
    expect(switchLayout(base, "pinned:2", "cards")[0]).toEqual(base[0]);
    expect(removeBox(base, "pinned:1").map((b) => b.id)).toEqual(["mostPlayed", "pinned:2"]);
  });
});
