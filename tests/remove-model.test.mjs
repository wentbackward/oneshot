#!/usr/bin/env node
// ================================================================
// Unit tests — scripts/remove-model.sh (start a model's run over)
//
// In a throwaway git repo made from this repo's scripts: removing the
// active model is refused; removing another one deletes its folder,
// rebuilds the picker and commits exactly those paths.
//
// Hermetic: a temp git repo only, no network.
// Run: node tests/remove-model.test.mjs
// ================================================================
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import os from "node:os";
import path from "node:path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = mkdtempSync(path.join(os.tmpdir(), "remove-model-"));

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function sh(cmd, args) {
  return spawnSync(cmd, args, { cwd: tmp, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" } });
}

// A minimal repo: the scripts, two sandboxes, a picker and ACTIVE_MODEL.
cpSync(path.join(root, "scripts"), path.join(tmp, "scripts"), { recursive: true });
for (const slug of ["keep", "old"]) {
  mkdirSync(path.join(tmp, "models", slug), { recursive: true });
  writeFileSync(path.join(tmp, "models", slug, "model.json"), JSON.stringify({ name: slug, slug, notes: "" }));
  writeFileSync(path.join(tmp, "models", slug, "game.html"), `<!doctype html><title>${slug} game</title>`);
}
writeFileSync(path.join(tmp, "ACTIVE_MODEL"), "keep\n");
sh("git", ["init", "-q", "-b", "main"]);
const built = sh("node", ["scripts/build-hub.mjs"]);
sh("git", ["add", "-A"]);
sh("git", ["commit", "-q", "-m", "init"]);

check("setup: the picker lists both sandboxes", () => {
  assert(built.status === 0, built.stderr);
  const hub = readFileSync(path.join(tmp, "index.html"), "utf8");
  assert(hub.includes("models/old/") && hub.includes("models/keep/"), "picker lacks a sandbox");
});
check("refuses to remove the active model", () => {
  const r = sh("scripts/remove-model.sh", ["keep"]);
  assert(r.status === 1 && /active model/.test(r.stderr), `status ${r.status}: ${r.stderr}`);
  assert(existsSync(path.join(tmp, "models", "keep")), "active sandbox was deleted");
});
check("refuses an unknown slug", () => {
  const r = sh("scripts/remove-model.sh", ["nope"]);
  assert(r.status === 1, `status ${r.status}`);
});
check("removes another model, rebuilds the picker and commits only that", () => {
  writeFileSync(path.join(tmp, "stray.txt"), "not mine");
  const r = sh("scripts/remove-model.sh", ["old"]);
  assert(r.status === 0, r.stderr + r.stdout);
  assert(!existsSync(path.join(tmp, "models", "old")), "folder still there");
  const hub = readFileSync(path.join(tmp, "index.html"), "utf8");
  assert(!hub.includes("models/old/") && hub.includes("models/keep/"), "picker not rebuilt");
  const files = sh("git", ["show", "--name-only", "--format=%s", "HEAD"]).stdout.trim().split("\n");
  assert(files[0] === "chore: remove the old sandbox", `subject: ${files[0]}`);
  const changed = files.slice(1).filter(Boolean).sort();
  assert(JSON.stringify(changed) === JSON.stringify(["index.html", "models/old/game.html", "models/old/model.json"]), `committed: ${changed}`);
  assert(sh("git", ["status", "--porcelain"]).stdout.trim() === "?? stray.txt", "unexpected leftovers");
});

rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
