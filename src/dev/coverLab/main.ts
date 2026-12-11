/*
 * The cover render lab. A dev-only page that draws the library covers and writes its result as JSON into
 * <pre id="out">, then sets body[data-done]. Query params: mode=hash|sheet|bench, type=<style id> (absent: every
 * drawn type). hash takes ref=<url> of a reference build to compare pixels against; sheet takes theme=dark|light
 * (absent: both), px=<size> (default 200) and seed=<s>.
 */

// -- Local Imports --
import { runBench } from "./labBench";
import { runHash } from "./labHash";
import { runSheet } from "./labSheet";

const params = new URLSearchParams(location.search);

async function main(): Promise<unknown> {
  const mode = params.get("mode") ?? "hash";
  const type = params.get("type");
  // System fonts load on first use; settle them before any drawing is fingerprinted.
  await document.fonts.ready;
  switch (mode) {
    case "hash":
      return runHash(type, params.get("ref"));
    case "sheet":
      return runSheet(type, params.get("theme"), Number(params.get("px") ?? 200), params.get("seed"));
    case "bench":
      return runBench(type);
    default:
      throw new Error(`unknown mode: ${mode}`);
  }
}

function write(result: unknown): void {
  const out = document.createElement("pre");
  out.id = "out";
  out.textContent = JSON.stringify(result);
  document.body.appendChild(out);
}

main()
  .then(write)
  .catch((e) => write({ error: String(e instanceof Error ? e.message : e) }))
  .finally(() => {
    document.body.dataset.done = "1";
  });
