#!/usr/bin/env node
// tests/ts-scaffold.test.mjs — the TS-pipeline scaffold contract (issue #218).
//
// Covers, from the user's side:
//  - package.json pins esbuild and typescript to exact x.y.z versions
//  - package-lock.json exists and matches those pins
//  - src/engine/, src/ai/, src/ui/ exist and hold module stubs
//  - `node scripts/build-2048.mjs --check` exits 0 (committed 2048.html in sync)
//  - 2048.html has a doctype, exactly one <script> and one <style>
//  - 2048.html carries zero remote src=/href= (repo check-external-refs passes)
//  - every src/**/*.ts imports under stock node without flags (erasable-only)
//  - the walk-and-import mechanism is not vacuous: a non-erasable fixture throws
//
// Hermetic: no network, no npm install, no timers.
import { readFileSync, writeFileSync, rmSync, existsSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
const here = path.dirname(fileURLToPath(import.meta.url));
const sandbox = path.resolve(here, "..");
const root = path.resolve(sandbox, "..", "..");

let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok   - ${name}`);
  } catch (err) {
    failures += 1;
    console.error(`FAIL - ${name}\n       ${err.message}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
function walkTs(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTs(full));
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

async function importModule(file) {
  await import(pathToFileURL(file).href);
}

// ---- pinned versions -------------------------------------------------------
let pkg;
await check("package.json pins esbuild and typescript to exact x.y.z versions", () => {
  pkg = JSON.parse(readFileSync(path.join(sandbox, "package.json"), "utf8"));
  for (const name of ["esbuild", "typescript"]) {
    const v = pkg.devDependencies?.[name] ?? pkg.dependencies?.[name];
    assert(typeof v === "string" && /^\d+\.\d+\.\d+$/.test(v),
      `package.json: ${name} must be pinned to an exact x.y.z version (no ranges), got ${JSON.stringify(v)}`);
  }
});

await check("package-lock.json exists and matches the pinned versions", () => {
  assert(existsSync(path.join(sandbox, "package-lock.json")), "package-lock.json is missing");
  const lock = JSON.parse(readFileSync(path.join(sandbox, "package-lock.json"), "utf8"));
  for (const name of ["esbuild", "typescript"]) {
    const pinned = pkg.devDependencies?.[name] ?? pkg.dependencies?.[name];
    const locked = lock.packages?.[`node_modules/${name}`]?.version;
    assert(locked === pinned,
      `package-lock.json: node_modules/${name} is ${JSON.stringify(locked)} but package.json pins ${JSON.stringify(pinned)}`);
  }
});

// ---- src/ shape --------------------------------------------------------------
await check("src/engine/, src/ai/, src/ui/ exist and hold module stubs", () => {
  for (const dir of ["src/engine", "src/ai", "src/ui"]) {
    const abs = path.join(sandbox, dir);
    assert(statSync(abs).isDirectory(), `${dir}/ is missing`);
    assert(walkTs(abs).length > 0, `${dir}/ holds no .ts module stub`);
  }
});

// ---- build -------------------------------------------------------------------
await check("node scripts/build-2048.mjs --check exits 0 (committed 2048.html in sync)", () => {
  const r = spawnSync(process.execPath, [path.join(sandbox, "scripts", "build-2048.mjs"), "--check"],
    { cwd: sandbox, encoding: "utf8" });
  assert(r.status === 0, `build --check exited ${r.status}: ${(r.stderr || r.stdout || "").trim()}`);
});

// ---- committed HTML contract --------------------------------------------------
await check("2048.html has a doctype, exactly one <script> and one <style>", () => {
  const html = readFileSync(path.join(sandbox, "2048.html"), "utf8");
  assert(/^\s*<!doctype html>/i.test(html), "2048.html is missing a doctype");
  assert((html.match(/<script\b/gi) || []).length === 1,
    `2048.html must hold exactly one <script> (found ${(html.match(/<script\b/gi) || []).length})`);
  assert((html.match(/<style\b/gi) || []).length === 1,
    `2048.html must hold exactly one <style> (found ${(html.match(/<style\b/gi) || []).length})`);
});

await check("2048.html passes the repo's check-external-refs (zero remote src=/href=)", () => {
  const r = spawnSync(process.execPath,
    [path.join(root, "scripts", "check-external-refs.mjs"), "2048.html"],
    { cwd: sandbox, encoding: "utf8" });
  assert(r.status === 0, `check-external-refs exited ${r.status}: ${(r.stderr || r.stdout || "").trim()}`);
});

// ---- erasable-only + importable ----------------------------------------------
await check("every src/**/*.ts imports under stock node without flags", async () => {
  const src = path.join(sandbox, "src");
  const files = walkTs(src);
  assert(files.length > 0, "no src/**/*.ts files found");
  for (const f of files) {
    await importModule(f);
  }
});

await check("walk-and-import is not vacuous: a non-erasable fixture throws", async () => {
  const bad = path.join(tmpdir(), `ts-scaffold-nonerasable-${process.pid}-${Date.now()}.ts`);
  writeFileSync(bad, "export enum Bad { A = 1 }\n");
  let threw = false;
  try {
    await importModule(bad);
  } catch {
    threw = true;
  } finally {
    rmSync(bad, { force: true });
  }
  assert(threw, "a file with a plain enum must throw under stock node — the walk-and-import test would be vacuous otherwise");
});

console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
