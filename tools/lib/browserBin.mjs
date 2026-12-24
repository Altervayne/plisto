// The browser the lab tools drive: Playwright's own headless Chromium, never the installed Edge or Chrome, which
// carry the user's accounts. PLISTO_BROWSER names another executable.

import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const SHELLS = {
  win32: ["chrome-headless-shell-win64", "chrome-headless-shell.exe"],
  linux: ["chrome-headless-shell-linux64", "chrome-headless-shell"],
};
const CACHES = {
  win32: () => join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "ms-playwright"),
  linux: () => join(homedir(), ".cache", "ms-playwright"),
};

/** Puts the shell on the real GPU; without them it draws in software and every timing is wrong. */
export const GPU_ARGS = ["--enable-gpu", "--ignore-gpu-blocklist", ...(process.platform === "win32" ? ["--use-angle=d3d11"] : [])];

/** The newest installed Playwright headless shell, or an error that says how to install it. */
export function browserBin() {
  if (process.env.PLISTO_BROWSER) return process.env.PLISTO_BROWSER;
  const root = CACHES[process.platform]?.();
  const builds = root && existsSync(root) ? readdirSync(root).filter((d) => /^chromium_headless_shell-\d+$/.test(d)) : [];
  builds.sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
  for (const build of builds) {
    const bin = join(root, build, ...SHELLS[process.platform]);
    if (existsSync(bin)) return bin;
  }
  throw new Error("Playwright's Chromium is missing: run `python -m playwright install chromium`");
}
