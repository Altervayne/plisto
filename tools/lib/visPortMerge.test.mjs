import { describe, expect, it } from "vitest";

import { declarationsOf, mergeModules } from "./visPortMerge.mjs";

const mod = (name, body, extra = {}) => ({ name, file: name, body, bindings: [], deps: [], ...extra, decls: declarationsOf(body) });
const failWith = (why) => {
  throw new Error(why);
};
const run = (body) => new Function(`${body}\nreturn { clamp, clamp$b, use };`)();

describe("mergeModules", () => {
  it("emits a declaration two modules share once", () => {
    const a = mod("shared/a.ts", "const TAU = Math.PI * 2;\nconst a = TAU;");
    const b = mod("shared/b.ts", "const TAU  =  Math.PI * 2;\nconst b = TAU;");
    const { body } = mergeModules([a, b], failWith);
    expect(body.match(/const TAU/g)).toHaveLength(1);
    expect(body).toContain("const b = TAU;");
  });

  it("renames the later declaration and its references when they differ", () => {
    const a = mod("shared/a.ts", "const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));");
    const b = mod(
      "shared/b.ts",
      "const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));\n" +
        "const shade = (v) => { const clamp = 5; return clamp + v; };\n" +
        "const o = { clamp, clamp: 1 };\nconst use = (v) => clamp(v) + o.clamp + shade(0);",
    );
    const { body } = mergeModules([a, b], failWith);
    expect(body).toContain("const clamp$b = ");
    expect(body).toContain("clamp: clamp$b");
    expect(body).toContain("const clamp = 5; return clamp + v;");
    expect(body).toContain("o.clamp");
    const m = run(body);
    expect(m.clamp(9, 0, 4)).toBe(4);
    expect(m.clamp$b(9)).toBe(1);
    expect(m.use(9)).toBe(1 + 1 + 5);
  });

  it("binds an import from the renamed module to the renamed name", () => {
    const a = mod("shared/a.ts", "const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));");
    const b = mod("shared/b.ts", "const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));");
    const scene = mod("scene.ts", "const use = (v) => clamp(v);", {
      deps: [{ file: "shared/b.ts", names: ["clamp"] }],
    });
    const { body } = mergeModules([a, b, scene], failWith);
    expect(body).toContain("const use = (v) => clamp$b(v);");
    expect(run(body).use(9)).toBe(1);
  });

  it("fails when a declaration clashes with a plistoVis binding", () => {
    const a = mod("a.ts", "const y = 1;", { bindings: ["x"] });
    const b = mod("b.ts", "const x = 2;");
    expect(() => mergeModules([a, b], failWith)).toThrow("x is a top-level name in both gl/a.ts and gl/b.ts");
  });
});
