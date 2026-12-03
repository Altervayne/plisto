/*
 * The workload of P4b: the train and circuit-board programs, read out of the plugin fixtures the way the
 * render lab loads them (the committed runtime bundle against a stand-in window, the fixture captured at
 * its registration call), plus the shared stage programs. Also the page-side compile that times each
 * program to completion on its own.
 */

// -- Local Imports --
import bundleSource from "../../../../plugin-kit/visualizers/runtime/plisto-vis-1.js?raw";
import { SHARED_PROGRAMS } from "../../../components/player/visualizers/gl/shaders";
import { sleep } from "./p03Process";
import { saltPrograms } from "./p04Mount";

// -- Type Imports --
import type { ProgramSource } from "../../../components/player/visualizers/gl/kit";

const KINDS = ["train", "circuit-board"] as const;

const FIXTURES = import.meta.glob<string>("../../../../plugin-kit/visualizers/fixtures/{train,circuit-board}.js", {
  query: "?raw",
  import: "default",
});

/** The real window, except that the runtime's message listener goes nowhere. */
function standInWindow(): Window {
  return new Proxy(window, {
    get(target, key) {
      if (key === "addEventListener") return () => {};
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** The programs one fixture registers. */
async function fixturePrograms(kind: string): Promise<ProgramSource[]> {
  const load = FIXTURES[`../../../../plugin-kit/visualizers/fixtures/${kind}.js`];
  if (!load) throw new Error(`no fixture for ${kind}`);
  const source = await load();
  const runtime = new Function("window", `${bundleSource}\nreturn plistoVis;`)(standInWindow()) as Record<string, unknown>;
  const got: { programs?: ProgramSource[] } = {};
  const capture = (_factory: unknown, options?: { programs?: ProgramSource[] }) => {
    got.programs = options?.programs;
  };
  new Function("plistoVis", source)({ ...runtime, candidate: capture });
  if (!got.programs || got.programs.length === 0) throw new Error(`${kind} registered no programs`);
  return got.programs;
}

let heavy: Promise<ProgramSource[]> | null = null;

/** The train and circuit-board programs, then the shared stage programs. */
export function heavyPrograms(): Promise<ProgramSource[]> {
  heavy ??= Promise.all(KINDS.map(fixturePrograms)).then((lists) => [...lists.flat(), ...SHARED_PROGRAMS]);
  return heavy;
}

/** The workload under one salt. */
export async function saltedHeavy(salt: string): Promise<ProgramSource[]> {
  return saltPrograms(await heavyPrograms(), salt);
}

// ---- Per-program compile in the page ----

const TRIVIAL: ProgramSource = {
  name: "trivial",
  vs: "#version 300 es\nvoid main() { gl_Position = vec4(0.0); }\n",
  fs: "#version 300 es\nprecision mediump float;\nout vec4 o;\nvoid main() { o = vec4(1.0); }\n",
};

export interface ProgramTiming {
  name: string;
  ms: number;
  linked: boolean;
}

/**
 * Compiles each program alone in one page context and times submit to completion. A trivial program goes
 * first so context start-up is not charged to the first real one.
 */
export async function programTimings(programs: readonly ProgramSource[], signal: AbortSignal): Promise<ProgramTiming[]> {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) throw new Error("the page could not create a WebGL2 context");
  const ext = gl.getExtension("KHR_parallel_shader_compile");
  const out: ProgramTiming[] = [];
  try {
    for (const src of [TRIVIAL, ...programs]) {
      const started = performance.now();
      const program = gl.createProgram() as WebGLProgram;
      for (const [type, text] of [
        [gl.VERTEX_SHADER, src.vs],
        [gl.FRAGMENT_SHADER, src.fs],
      ] as const) {
        const shader = gl.createShader(type) as WebGLShader;
        gl.shaderSource(shader, text);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      while (ext && !gl.getProgramParameter(program, ext.COMPLETION_STATUS_KHR)) await sleep(0, signal);
      const linked = !!gl.getProgramParameter(program, gl.LINK_STATUS);
      out.push({ name: src.name, ms: performance.now() - started, linked });
    }
  } finally {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return out;
}
