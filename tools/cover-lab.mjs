// Drives the dev-only cover lab (cover-lab.html) through Playwright's headless Chromium (never the installed
// Edge, see lib/browserBin.mjs; --edge names another executable) and reads its result.
// The dev server must already be running; this script never starts one.
//   node tools/cover-lab.mjs sheet [OUT_DIR] [--type T] [--theme dark|light] [--px N] [--seed S]
//     (contact sheets, <type>-<theme>[-<px>][-seed].png; default folder: the system temp folder)
//   node tools/cover-lab.mjs hash [OUT.json] [--type T] [--ref URL] [--write]
//     (pixel fingerprints of every drawn cover; --ref compares each cover with a reference build's drawing;
//     --write stores them as the baseline check reads)
//   node tools/cover-lab.mjs check [--type T]
//     (fails a cover whose pixels moved while its type kept its v, a cover missing from the baseline, a cover
//     whose drawing reads the title against its catalog usesTitle, and a worker JPEG unlike the main thread's)
//   node tools/cover-lab.mjs bench [--type T]
// Shared flags: --url BASE (default http://localhost:1420), --edge PATH, --timeout SECONDS (default 900).
// sheet, hash and check run with the GPU off so pixels do not depend on the machine; bench keeps it.
// Edge runs on a fresh profile, closed and removed however the run ends.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browserBin, GPU_ARGS } from "./lib/browserBin.mjs";

const [mode, ...rest] = process.argv.slice(2);
const flags = {};
const positional = [];
for (let i = 0; i < rest.length; i++) {
  if (!rest[i].startsWith("--")) positional.push(rest[i]);
  else if (rest[i] === "--write") flags.write = true;
  else flags[rest[i].slice(2)] = rest[++i];
}

const BASE = flags.url ?? "http://localhost:1420";
const EDGE = flags.edge ?? browserBin();
const TIMEOUT_MS = Number(flags.timeout ?? 900) * 1000;
const BASELINE = new URL("./cover-lab-baseline.json", import.meta.url);
const SOFTWARE = ["--disable-gpu", "--disable-accelerated-2d-canvas"];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function labUrl(labMode, keys) {
  const q = new URLSearchParams({ mode: labMode });
  for (const key of keys) if (flags[key] !== undefined) q.set(key, flags[key]);
  return `${BASE}/cover-lab.html?${q}`;
}

/** Pids of the processes whose command line names the profile folder. */
function profilePids(profile) {
  const script = "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($env:LAB_PROFILE) } | ForEach-Object { $_.ProcessId }";
  const run = spawnSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8", env: { ...process.env, LAB_PROFILE: profile } });
  return (run.stdout ?? "").split(/\s+/).filter((p) => /^\d+$/.test(p));
}

/** Loads url in a fresh headless Edge and returns the parsed JSON the lab leaves in #out. */
async function runLab(url, software) {
  const profile = mkdtempSync(join(tmpdir(), "plisto-cover-lab-"));
  const deadline = Date.now() + TIMEOUT_MS;
  let ws = null;
  let startError = null;
  try {
    spawn(EDGE, ["--no-first-run", "--hide-scrollbars", "--force-device-scale-factor=1", "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, ...(software ? SOFTWARE : GPU_ARGS), url], { stdio: "ignore" }).on("error", (e) => {
      startError = new Error(`could not start Edge at ${EDGE}: ${e.message}`);
    });
    const portFile = join(profile, "DevToolsActivePort");
    while (!existsSync(portFile)) {
      if (startError) throw startError;
      if (Date.now() > deadline) throw new Error("Edge did not report a DevTools port");
      await sleep(250);
    }
    const port = readFileSync(portFile, "utf8").split("\n")[0];
    let target = null;
    while (!target) {
      if (Date.now() > deadline) throw new Error("the lab page did not open");
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json().catch(() => []);
      target = list.find((t) => t.type === "page" && t.url.includes("cover-lab")) ?? null;
      if (!target) await sleep(250);
    }
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve);
      ws.addEventListener("error", () => reject(new Error("the DevTools socket failed")));
    });
    let id = 0;
    const pending = new Map();
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
      pending.get(m.id)?.(m);
      pending.delete(m.id);
    });
    const evaluate = (expression) =>
      new Promise((resolve) => {
        const n = ++id;
        pending.set(n, resolve);
        ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression, returnByValue: true } }));
      });
    for (;;) {
      if (Date.now() > deadline) throw new Error(`timed out (--timeout ${TIMEOUT_MS / 1000} s)`);
      const m = await evaluate("document.body && document.body.dataset.done === '1' ? document.getElementById('out').textContent : null");
      const text = m.result?.result?.value;
      if (text) {
        const parsed = JSON.parse(text);
        if (parsed && parsed.error) throw new Error(`lab error: ${parsed.error}`);
        return parsed;
      }
      await sleep(500);
    }
  } finally {
    ws?.close();
    for (const pid of profilePids(profile)) spawnSync("taskkill", ["/PID", pid, "/T", "/F"], { stdio: "ignore" });
    for (let attempt = 0; attempt < 10; attempt++) {
      try {
        rmSync(profile, { recursive: true, force: true });
        break;
      } catch {
        await sleep(500);
      }
    }
  }
}

function printTable(rows) {
  const cols = Object.keys(rows[0] ?? {});
  const cell = (v) => (typeof v === "number" && !Number.isInteger(v) ? v.toFixed(2) : String(v));
  const width = cols.map((c) => Math.max(c.length, ...rows.map((r) => cell(r[c]).length)) + 2);
  console.log(cols.map((c, i) => c.padEnd(width[i])).join(""));
  for (const r of rows) console.log(cols.map((c, i) => cell(r[c]).padEnd(width[i])).join(""));
}

/** Reference columns: differing pixels and the largest channel gap, page canvas then OffscreenCanvas. */
function refCells(ref) {
  if (!ref) return { refPage: "none", refOffscreen: "none" };
  return { refPage: `${ref.page.pixels}/${ref.page.maxDelta}`, refOffscreen: `${ref.offscreen.pixels}/${ref.offscreen.maxDelta}` };
}

/** The problems check reports for current rows against the stored baseline. */
function problems(rows, baseline) {
  const out = [];
  for (const row of rows) {
    const base = baseline[row.id];
    if (!row.worker) out.push(`${row.id}: the worker's JPEG differs from the main thread's`);
    if (row.readsTitle !== row.usesTitle) out.push(`${row.id}: draws ${row.readsTitle ? "with" : "without"} the title but the catalog says usesTitle ${row.usesTitle}`);
    if (!base) out.push(`${row.id}: not in the baseline (run hash --write)`);
    else if (base.v === row.v) {
      const moved = Object.keys(row.hashes).filter((k) => row.hashes[k] !== base.hashes[k]);
      if (moved.length > 0) out.push(`${row.id}: pixels moved (${moved.join(", ")}) without a v bump (v${row.v})`);
    }
  }
  return out;
}

async function main() {
  if (mode === "sheet") {
    const rows = await runLab(labUrl("sheet", ["type", "theme", "px", "seed"]), true);
    const dir = positional[0] ?? join(tmpdir(), "plisto-cover-sheets");
    mkdirSync(dir, { recursive: true });
    const suffix = (flags.px && flags.px !== "200" ? `-${flags.px}` : "") + (flags.seed ? "-seed" : "");
    for (const row of rows) {
      const file = join(dir, `${row.type}-${row.theme}${suffix}.png`);
      writeFileSync(file, Buffer.from(row.dataUrl.split(",")[1], "base64"));
      console.log(file);
    }
  } else if (mode === "hash") {
    const rows = await runLab(labUrl("hash", ["type", "ref"]), true);
    const json = JSON.stringify(rows, null, 2) + "\n";
    if (positional[0]) writeFileSync(positional[0], json);
    printTable(rows.map((r) => ({ id: r.id, v: r.v, t128: r.hashes.t128, worker: r.worker, readsTitle: r.readsTitle, ...(r.ref !== undefined ? refCells(r.ref) : {}) })));
    if (flags.write) {
      const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : {};
      for (const r of rows) baseline[r.id] = { v: r.v, hashes: r.hashes };
      const sorted = Object.fromEntries(Object.keys(baseline).sort().map((k) => [k, baseline[k]]));
      writeFileSync(BASELINE, JSON.stringify(sorted, null, 2) + "\n");
      console.error(`${rows.length} covers written to the baseline`);
    }
  } else if (mode === "check") {
    const rows = await runLab(labUrl("hash", ["type"]), true);
    const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : {};
    const found = problems(rows, baseline);
    for (const p of found) console.error(p);
    console.log(`${rows.length} covers checked, ${found.length} problems`);
    if (found.length > 0) process.exit(1);
  } else if (mode === "bench") {
    printTable(await runLab(labUrl("bench", ["type"]), false));
  } else {
    console.error("usage: cover-lab.mjs sheet|hash|check|bench [options]");
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
