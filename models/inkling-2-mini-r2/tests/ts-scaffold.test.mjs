#!/usr/bin/env node
// tests/ts-scaffold.test.mjs — the TS-pipeline scaffold contract (issue #218).
//
// Covers, from the user's side (behavioural checks only — file-shape criteria
// are verified once at review, not pinned here; the executable gate in
// checks.json owns those):
//  - `node scripts/build-2048.mjs --check` exits 0 (committed 2048.html in sync),
//    and stays in sync when run from any cwd — the build must not depend on where
//    it is invoked from (a cwd-stamped bundle would make --check red and rewrite
//    the committed file from the wrong directory)
//  - 2048.html carries zero remote src=/href= (repo check-external-refs passes)
//  - every src/**/*.ts imports under stock node without flags (erasable-only)
//  - the walk-and-import mechanism is not vacuous: a non-erasable fixture throws
//
// Hermetic: no network, no npm install, no timers.
import { writeFileSync, rmSync, readdirSync } from "node:fs";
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

// One tmp fixture per test, named by pid + an in-process counter (no wall clock).
let fixtureCounter = 0;
function tmpFixture(prefix, ext) {
  return path.join(tmpdir(), `${prefix}-${process.pid}-${fixtureCounter++}.${ext}`);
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

// ---- build -------------------------------------------------------------------
function runBuild(cwd, args) {
  return spawnSync(process.execPath, [path.join(sandbox, "scripts", "build-2048.mjs"), ...args],
    { cwd, encoding: "utf8" });
}

await check("node scripts/build-2048.mjs --check exits 0 (committed 2048.html in sync)", () => {
  const r = runBuild(sandbox, ["--check"]);
  assert(r.status === 0, `build --check exited ${r.status}: ${(r.stderr || r.stdout || "").trim()}`);
});

await check("build --check is cwd-independent (committed 2048.html in sync from any cwd)", () => {
  // Regression: a plain build used to bake cwd-relative comments into the bundle,
  // so --check exited 1 (and the default build rewrote the committed file) when
  // invoked from outside the sandbox. The output must not depend on where the
  // script is invoked from.
  for (const cwd of [root, tmpdir()]) {
    const r = runBuild(cwd, ["--check"]);
    assert(r.status === 0, `build --check exited ${r.status} from ${cwd}: ${(r.stderr || r.stdout || "").trim()}`);
  }
});

await check("build --check compares the output: in-sync temp file exits 0, stale fixture exits 1", () => {
  // Regression: a bare "--check exits 0 on the committed file" cannot tell a
  // healthy check from one that always exits 0 and never compares content.
  // Point the build at a temp output: it must exit 0 while in sync, then exit 1
  // once the temp file is corrupted.
  const tmp = tmpFixture("build-2048-out", "html");
  try {
    const built = runBuild(sandbox, ["--out", tmp]);
    assert(built.status === 0, `build --out exited ${built.status}: ${(built.stderr || built.stdout || "").trim()}`);
    const sync = runBuild(sandbox, ["--check", "--out", tmp]);
    assert(sync.status === 0, `build --check exited ${sync.status} on an in-sync temp file: ${(sync.stderr || sync.stdout || "").trim()}`);
    writeFileSync(tmp, "<!doctype html><p>not the build</p>\n");
    const stale = runBuild(sandbox, ["--check", "--out", tmp]);
    assert(stale.status === 1, `build --check exited ${stale.status} on a stale fixture — expected exit 1: ${(stale.stderr || stale.stdout || "").trim()}`);
  } finally {
    rmSync(tmp, { force: true });
  }
});

await check("build --out followed by another flag is a usage error (exit 2, not a path)", () => {
  // Regression: `--out --check` used to treat `--check` as the output path
  // instead of erroring — the arity guard must reject a next-token that looks
  // like a flag.
  const r = runBuild(sandbox, ["--out", "--check"]);
  assert(r.status === 2, `expected exit 2, got ${r.status}: ${(r.stderr || r.stdout || "").trim()}`);
});

await check("build logs name the actual output file, not a hardcoded name", () => {
  // Regression: the log/stale messages hardcoded `2048.html`, so with --out the
  // messages lied about which file was written/checked.
  const tmp = tmpFixture("build-2048-out-msg", "html");
  try {
    const built = runBuild(sandbox, ["--out", tmp]);
    assert(built.status === 0, `build --out exited ${built.status}: ${(built.stderr || built.stdout || "").trim()}`);
    assert(built.stdout.includes(tmp), `built message should name the actual output path "${tmp}", got: ${built.stdout.trim()}`);
    const sync = runBuild(sandbox, ["--check", "--out", tmp]);
    assert(sync.status === 0, `build --check exited ${sync.status}: ${(sync.stderr || sync.stdout || "").trim()}`);
    assert(sync.stdout.includes(tmp), `in-sync message should name the actual output path "${tmp}", got: ${sync.stdout.trim()}`);
    writeFileSync(tmp, "<!doctype html><p>not the build</p>\n");
    const stale = runBuild(sandbox, ["--check", "--out", tmp]);
    assert(stale.status === 1, `stale --check exited ${stale.status} — expected exit 1`);
    assert(stale.stderr.includes(tmp), `stale message should name the actual output path "${tmp}", got: ${stale.stderr.trim()}`);
  } finally {
    rmSync(tmp, { force: true });
  }
});

// ---- inline-script safety ------------------------------------------------------
// A future engine bundle containing a literal "</script" or "<!--" (inside a
// string, template, comment or regex) must not terminate the <script> element:
// the inlined bundle is escaped before it is written into the HTML. Verified
// through renderHtml without a build — the import is side-effect-free.
await check("build escapes dangerous </script>/<!-- sequences in the inlined bundle", async () => {
  const mod = await import(pathToFileURL(path.join(sandbox, "scripts", "build-2048.mjs")).href);
  const dangerous = `var a = "</script>"; var b = "<!--"; var c = "</SCRIPT>"; var d = "-->";\n`;
  const html = mod.renderHtml(dangerous);
  const closes = html.match(/<\/script/gi) || [];
  assert(closes.length === 1,
    `expected exactly one closing </script> tag (the real one), found ${closes.length}`);
  const body = html.split("<script>")[1].split("</script>")[0];
  new Function(body); // the inlined body must still parse as JavaScript
  assert(!/<\/script/i.test(body), `the inlined body still holds a literal closing tag: ${body}`);
  assert(!body.includes("<!--"), `the inlined body still holds a literal <!--: ${body}`);
});

await check("build --check stale message suggests the --out invocation that regenerates the actual target", () => {
  const tmp = tmpFixture("build-2048-stale-suggest", "html");
  try {
    const built = runBuild(sandbox, ["--out", tmp]);
    assert(built.status === 0, `build --out exited ${built.status}: ${(built.stderr || built.stdout || "").trim()}`);
    writeFileSync(tmp, "<!doctype html><p>not the build</p>\n");
    const r = runBuild(sandbox, ["--check", "--out", tmp]);
    assert(r.status === 1, `stale --check exited ${r.status} — expected exit 1: ${(r.stderr || r.stdout || "").trim()}`);
    assert(r.stderr.includes("--out") && r.stderr.includes(tmp),
      `stale message should suggest regenerating the actual target (--out ${tmp}), got: ${r.stderr.trim()}`);
  } finally {
    rmSync(tmp, { force: true });
  }
});

// ---- committed HTML contract --------------------------------------------------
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
  const bad = tmpFixture("ts-scaffold-nonerasable", "ts");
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
