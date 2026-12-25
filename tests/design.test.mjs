#!/usr/bin/env node
// ================================================================
// Unit tests — scripts/check-design.mjs (STANDARDS.md §2: the parts a
// machine can check; a direction file is optional) and the plan
// handling of scripts/capture-screens.mjs (STANDARDS.md §4.4 item 4).
//
// Hermetic: a temp repo layout only, no network and no browser
// (capture-screens runs with --dry-run or stops at a usage error).
// Run: node tests/design.test.mjs
// ================================================================
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import os from "node:os";
import path from "node:path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const guard = path.join(root, "scripts/check-design.mjs");
const capture = path.join(root, "scripts/capture-screens.mjs");

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

const GOOD = `# Game
Tokens: \`game/tokens.css\`
## Brief
## Colour
- contrast: #e8eef7 on #0b1220
- contrast: #777 on #fff (large)
## Type
## Layout
## Motion
## Sound
## Media
`;
const PAGE = "<!doctype html><style>@media (prefers-reduced-motion: reduce){*{animation:none}}</style>";

// Build tmp/models/m/ with the given files; run a script on it.
function sandbox(files, model = { name: "M", slug: "m" }) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "design-"));
  const sb = path.join(tmp, "models", "m");
  mkdirSync(sb, { recursive: true });
  writeFileSync(path.join(sb, "model.json"), JSON.stringify(model));
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(sb, rel)), { recursive: true });
    writeFileSync(path.join(sb, rel), body);
  }
  return { tmp, sb };
}
function runGuard(files, model) {
  const { tmp, sb } = sandbox(files, model);
  const r = spawnSync(process.execPath, [guard], { cwd: sb, encoding: "utf8" });
  rmSync(tmp, { recursive: true, force: true });
  return { code: r.status, out: r.stdout + r.stderr };
}
function runCapture(files, args, model) {
  const { tmp } = sandbox(files, model);
  const r = spawnSync(process.execPath, [capture, "--root", tmp, "--sandbox", "models/m", "--out", path.join(tmp, "out"), ...args], { encoding: "utf8" });
  rmSync(tmp, { recursive: true, force: true });
  return { code: r.status, out: r.stdout + r.stderr };
}
const good = () => ({ "game.html": PAGE, "game/tokens.css": ":root{--c:#fff}", "docs/design/game.md": GOOD });

// ---- check-design ------------------------------------------------------------
check("an empty sandbox passes", () => {
  const r = runGuard({});
  assert(r.code === 0, r.out);
});
check("a complete direction passes", () => {
  const r = runGuard(good());
  assert(r.code === 0, r.out);
});
check("a product with no direction file passes", () => {
  const f = good(); delete f["docs/design/game.md"];
  const r = runGuard(f);
  assert(r.code === 0, r.out);
});
check("a direction file needs no fixed parts, no Tokens line and no contrast line", () => {
  const f = good(); f["docs/design/game.md"] = "# Game\nA calm paper board game.\n";
  const r = runGuard(f);
  assert(r.code === 0, r.out);
});
check("a shipped folder is a product", () => {
  const r = runGuard({ ...good(), "app/index.html": "<!doctype html>" }, { name: "M", slug: "m", ship: ["app/"] });
  assert(r.code === 1 && r.out.includes("app: the shipped files do not honour"), r.out);
});
check("the sandbox hub (index.html) is not a product", () => {
  const r = runGuard({ ...good(), "index.html": "<!doctype html>" });
  assert(r.code === 0, r.out);
});
check("a token file that does not exist fails", () => {
  const f = good(); delete f["game/tokens.css"];
  const r = runGuard(f);
  assert(r.code === 1 && r.out.includes('token file "game/tokens.css" is missing or empty'), r.out);
});
check("a weak contrast pair fails with its ratio", () => {
  const f = good(); f["docs/design/game.md"] = GOOD.replace("#777 on #fff (large)", "#777 on #fff");
  const r = runGuard(f);
  assert(r.code === 1 && /contrast #777 on #fff is 4\.48:1, below 4\.5:1/.test(r.out), r.out);
});
check("a large pair needs 3:1 only", () => {
  const f = good(); f["docs/design/game.md"] = GOOD.replace("#777 on #fff (large)", "#999 on #fff (large)");
  const r = runGuard(f);
  assert(r.code === 1 && r.out.includes("below 3:1"), r.out);
});
check("a product without reduced motion fails", () => {
  const r = runGuard({ ...good(), "game.html": "<!doctype html>" });
  assert(r.code === 1 && r.out.includes("prefers-reduced-motion"), r.out);
});
check('"Motion: none" removes the reduced-motion rule', () => {
  const f = { ...good(), "game.html": "<!doctype html>" };
  f["docs/design/game.md"] = GOOD.replace("## Motion\n", "## Motion\nMotion: none\n");
  const r = runGuard(f);
  assert(r.code === 0, r.out);
});
check("new sandboxes run the check in their checks.json", () => {
  const sh = readFileSync(path.join(root, "scripts/new-model.sh"), "utf8");
  assert(sh.includes("node ../../scripts/check-design.mjs"), "scripts/new-model.sh must add the check to checks.json");
});

// ---- capture-screens: products and plans ---------------------------------------
check("with no plan, the start screen is captured at both sizes", () => {
  const r = runCapture({ "game.html": PAGE }, ["--dry-run"]);
  assert(r.code === 0 && r.out.includes("game/start-desktop.png") && r.out.includes("game/start-phone.png"), r.out);
});
check("a plan lists its screens, and shipped folders are products", () => {
  const plan = JSON.stringify({ screens: [{ name: "start" }, { name: "play", steps: [{ click: "#go" }, { wait: 100 }] }] });
  const r = runCapture({ "game.html": PAGE, "app/index.html": PAGE, "docs/design/game.capture.json": plan }, ["--dry-run"], { name: "M", slug: "m", ship: ["app/"] });
  assert(r.code === 0 && r.out.includes("game/play-phone.png  (game.html, 2 step(s))") && r.out.includes("app/start-desktop.png"), r.out);
});
check("--product selects one product", () => {
  const r = runCapture({ "game.html": PAGE, "other.html": PAGE }, ["--dry-run", "--product", "other"]);
  assert(r.code === 0 && r.out.includes("other/start-desktop.png") && !r.out.includes("game/"), r.out);
});
check("an unknown product is a usage error", () => {
  const r = runCapture({ "game.html": PAGE }, ["--dry-run", "--product", "nope"]);
  assert(r.code === 2 && r.out.includes('no product "nope"'), r.out);
});
check("a branch with no products is not an error (exit 0)", () => {
  const r = runCapture({}, ["--dry-run"]);
  assert(r.code === 0 && r.out.includes("no products"), r.out);
});
check("a plan with an unknown step kind is a usage error", () => {
  const plan = JSON.stringify({ screens: [{ name: "start", steps: [{ shell: "rm -rf /" }] }] });
  const r = runCapture({ "game.html": PAGE, "docs/design/game.capture.json": plan }, ["--dry-run"]);
  assert(r.code === 2 && r.out.includes("a step has one key of"), r.out);
});
check("a screen may limit itself to named sizes (#283: the stage prepare budget)", () => {
  const plan = JSON.stringify({ screens: [
    { name: "wide", sizes: ["desktop"] },
    { name: "both", sizes: ["desktop", "phone"] },
  ] });
  const r = runCapture({ "game.html": PAGE, "docs/design/game.capture.json": plan }, ["--dry-run"]);
  assert(r.code === 0
    && r.out.includes("game/wide-desktop.png") && !r.out.includes("game/wide-phone.png")
    && r.out.includes("game/both-desktop.png") && r.out.includes("game/both-phone.png"), r.out);
});
check("a screen with an unknown, empty or malformed sizes list is a usage error", () => {
  for (const sizes of [["tablet"], [], "desktop", [1280], [true]]) {
    const plan = JSON.stringify({ screens: [{ name: "start", sizes }] });
    const r = runCapture({ "game.html": PAGE, "docs/design/game.capture.json": plan }, ["--dry-run"]);
    assert(r.code === 2 && r.out.includes("sizes"), r.out);
  }
});
check("a plan with a bad or repeated screen name is a usage error", () => {
  for (const screens of [[{ name: "../x" }], [{ name: "a" }, { name: "a" }]]) {
    const r = runCapture({ "game.html": PAGE, "docs/design/game.capture.json": JSON.stringify({ screens }) }, ["--dry-run"]);
    assert(r.code === 2, r.out);
  }
});
check("a plan that is not JSON is a usage error", () => {
  const r = runCapture({ "game.html": PAGE, "docs/design/game.capture.json": "{" }, ["--dry-run"]);
  assert(r.code === 2 && r.out.includes("not valid JSON"), r.out);
});
check("--out is required", () => {
  const r = spawnSync(process.execPath, [capture, "--dry-run"], { encoding: "utf8" });
  assert(r.status === 2 && (r.stdout + r.stderr).includes("--out is required"), r.stdout + r.stderr);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
