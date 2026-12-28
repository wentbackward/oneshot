#!/usr/bin/env node
// ================================================================
// Unit tests — model sandboxes wired into the shipped surface
//
// The pieces that must agree with each other:
//
//   1. Sandboxes — every models/<slug>/ has a valid model.json (slug
//      equals the folder), an AGENTS.md and a checks.json gate;
//      ACTIVE_MODEL names one of them, or the file is absent (no model
//      under test).
//   2. Picker — index.html is the fresh output of
//      scripts/build-hub.mjs (no hand edits).
//   3. Dockerfile — serves exactly the packaged tree dist/oneshot/,
//      and .dockerignore lets only that tree into the build context.
//   4. Gate (.devloop.json) — checks picker freshness, runs the root
//      suites and then scripts/check-models.sh.
//   5. CI (deploy.yml) — Node 24; the same three gate steps run before
//      the image build; the build packages first and uses the local
//      context (so the image sees dist/oneshot/).
//   6. Docs — AGENTS.md names the ACTIVE_MODEL rule.
//
// Hermetic: node + file reads only (plus the hub builder's --check).
// Run: node tests/oneshot-wiring.test.mjs
// ================================================================
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(path.join(root, p), "utf8");

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok   - ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL - ${name}\n       ${err.message}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const slugs = readdirSync(path.join(root, "models"))
  .filter((d) => existsSync(path.join(root, "models", d, "model.json")))
  .sort();

// ================================================================
// 1. Sandboxes
// ================================================================
check("sandboxes: at least one exists", () => assert(slugs.length > 0, "no models/*/model.json found"));

for (const slug of slugs) {
  check(`sandbox ${slug}: model.json, AGENTS.md and a parseable checks.json`, () => {
    const card = JSON.parse(read(`models/${slug}/model.json`));
    assert(card.slug === slug, `model.json slug "${card.slug}" must equal the folder name "${slug}"`);
    assert(typeof card.name === "string" && card.name.length > 0, "model.json needs a name");
    assert(existsSync(path.join(root, "models", slug, "AGENTS.md")), "AGENTS.md missing");
    const gate = JSON.parse(read(`models/${slug}/checks.json`));
    assert(Array.isArray(gate.checks) && gate.checks.length > 0, "checks.json needs a non-empty checks array");
  });
}

check("ACTIVE_MODEL is absent (no model under test) or names an existing sandbox", () => {
  if (!existsSync(path.join(root, "ACTIVE_MODEL"))) return;
  const active = read("ACTIVE_MODEL").trim();
  assert(slugs.includes(active), `ACTIVE_MODEL is "${active}", not one of [${slugs.join(", ")}]`);
});

// ================================================================
// 2. Picker freshness
// ================================================================
check("picker: index.html is the fresh output of scripts/build-hub.mjs", () => {
  execFileSync("node", [path.join(root, "scripts/build-hub.mjs"), "--check"], { stdio: "pipe" });
});

// ================================================================
// 3. Dockerfile + .dockerignore
// ================================================================
check("dockerfile: the single /srv/ COPY ships dist/oneshot/", () => {
  const copies = read("Dockerfile").match(/^COPY .*\/srv\/\s*$/gm) || [];
  assert(copies.length === 1 && copies[0].trim() === "COPY dist/oneshot/ /srv/",
    `expected exactly "COPY dist/oneshot/ /srv/", got [${copies.join(" | ")}]`);
});

check("dockerignore: only dist/oneshot/ enters the build context", () => {
  const lines = read(".dockerignore").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  assert(JSON.stringify(lines) === JSON.stringify(["*", "!dist/oneshot/"]),
    `.dockerignore must be exactly "*" then "!dist/oneshot/", got [${lines.join(", ")}]`);
});

// ================================================================
// 4. Root gate
// ================================================================
const gate = JSON.parse(read(".devloop.json")).checks || [];
check("gate: picker freshness, root suites, then every sandbox gate", () => {
  const at = (re) => gate.findIndex((c) => re.test(c));
  const hub = at(/node scripts\/build-hub\.mjs --check/);
  const suites = at(/for f in tests\/\*\.test\.mjs/);
  const models = at(/^scripts\/check-models\.sh\b/);
  assert(hub > -1 && suites > -1 && models > -1, `missing gate step (hub ${hub}, suites ${suites}, models ${models})`);
  assert(hub < models && suites < models, "scripts/check-models.sh must run last");
});

// ================================================================
// 5. CI
// ================================================================
const workflow = read(".github/workflows/deploy.yml");
check("ci: Node.js 24", () => {
  assert(/^\s*node-version:\s*24\s*$/m.test(workflow), "deploy.yml must pin node-version: 24");
});

check("ci: hub --check, root suites and check-models run before the build; build packages first", () => {
  const lines = workflow.split("\n").map((l) => l.trim());
  const at = (pred) => lines.findIndex(pred);
  const pos = [
    at((l) => l === "run: node scripts/build-hub.mjs --check"),
    at((l) => l.startsWith("for f in tests/*.test.mjs")),
    at((l) => l === "run: scripts/check-models.sh"),
    at((l) => l === "run: scripts/package-oneshot.sh"),
    at((l) => l.startsWith("uses: docker/build-push-action")),
  ];
  assert(pos.every((p) => p > -1), `deploy.yml is missing a step, positions [${pos.join(", ")}]`);
  assert(pos.every((p, i) => i === 0 || p > pos[i - 1]), `steps out of order, positions [${pos.join(", ")}]`);
  assert(/^\s*context:\s*\.\s*$/m.test(workflow), "build-push-action must use the local context (context: .)");
});

// ================================================================
// 6. Docs
// ================================================================
check("docs: AGENTS.md states the ACTIVE_MODEL sandbox rule", () => {
  const agents = read("AGENTS.md");
  assert(agents.includes("ACTIVE_MODEL") && agents.includes("models/<slug>/"),
    "AGENTS.md must explain ACTIVE_MODEL and models/<slug>/");
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
