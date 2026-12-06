#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const ADDON_DIR = path.join(ROOT_DIR, "addon");
const BUILD_DIR = path.join(ROOT_DIR, "build");
const DIST_DIR = path.join(ROOT_DIR, "dist");

async function main() {
  const pkg = JSON.parse(
    await fs.readFile(path.join(ROOT_DIR, "package.json"), "utf8"),
  );
  const version = pkg.version || "1.0.0";
  const xpiName = `${pkg.name}-${version}.xpi`;
  const xpiPath = path.join(DIST_DIR, xpiName);

  await fs.rm(BUILD_DIR, { recursive: true, force: true });
  await fs.mkdir(BUILD_DIR, { recursive: true });
  await fs.mkdir(DIST_DIR, { recursive: true });

  // Copy static addon assets
  await fs.cp(ADDON_DIR, BUILD_DIR, { recursive: true });

  // Bundle main plugin code
  const scriptsDir = path.join(BUILD_DIR, "content", "scripts");
  await fs.mkdir(scriptsDir, { recursive: true });

  await esbuild.build({
    entryPoints: [path.join(ROOT_DIR, "src", "index.ts")],
    bundle: true,
    platform: "browser",
    format: "iife",
    target: ["firefox140"],
    outfile: path.join(scriptsDir, "index.js"),
    charset: "utf8",
    minify: false,
    sourcemap: false,
    logLevel: "info",
  });

  // Bundle preferences pane isolated script
  await esbuild.build({
    entryPoints: [path.join(ROOT_DIR, "src", "zotero", "preferences.ts")],
    bundle: true,
    platform: "browser",
    format: "iife",
    target: ["firefox140"],
    outfile: path.join(scriptsDir, "preferences.js"),
    charset: "utf8",
    minify: false,
    sourcemap: false,
    logLevel: "info",
  });

  // Package build/ contents at root of XPI archive
  await fs.rm(xpiPath, { force: true });
  execFileSync("zip", ["-rq", xpiPath, "."], {
    cwd: BUILD_DIR,
    stdio: "inherit",
  });

  const stat = await fs.stat(xpiPath);
  console.log(
    `Built XPI package: ${xpiPath} (${(stat.size / 1024).toFixed(1)} KB)`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
