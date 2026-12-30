// tests/import-hygiene.test.mjs — ticket #304, the gate-defect fix round.
//
// The gate runs a clean checkout: no node_modules anywhere, and the gate
// installs nothing (train-6-check-7.log). A bare specifier ("three",
// "puppeteer-core") resolves only from node_modules, so ONE bare import
// inside the module graph the node test loop loads kills the loop with
// ERR_MODULE_NOT_FOUND. The dev worktree hides the defect: node_modules
// sits uncommitted there and every bare import resolves.
//
// This test pins the invariant statically — it reads sources, resolves
// nothing — so the defect cannot return even in the dev worktree where
// every bare import happens to resolve. Browser-side files are covered
// by the second test: on the gate they load only world-harness.mjs and
// skip through BROWSER_SKIP_REASON instead of hard-importing
// puppeteer-core.
//
// Run from the sandbox folder:  node tests/import-hygiene.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const SANDBOX = path.resolve(import.meta.dirname, "..");

// The gate test files that need no browser. Their import closures are the
// node-side module graph.
const NODE_SIDE_ENTRIES = [
  "tests/aim.test.mjs",
  "tests/atlas.test.mjs",
  "tests/config.test.mjs",
  "tests/design-foundation.test.mjs",
  "tests/mesher-config.test.mjs",
  "tests/outline.test.mjs",
];

// The browser-side gate files: each must carry the skip wiring.
const BROWSER_FILES = [
  "tests/movement.test.mjs",
  "tests/look.test.mjs",
  "tests/world.test.mjs",
  "tests/world-session.test.mjs",
  "tests/break-place.test.mjs",
  "tests/shell.test.mjs",
  "tests/fullscreen.test.mjs",
  "tests/frame-ao.test.mjs",
  "tests/frame-census.test.mjs",
  "tests/frame-closeup.test.mjs",
  "tests/frame-distance.test.mjs",
  "tests/frame-look-309.test.mjs",
  "tests/help.test.mjs",
];

// Strip comments first, with a small tokenizer: a specifier quoted inside
// prose (the vendored ImprovedNoise jsdoc carries one) is not an import,
// and a naive regex pass is defeated by a "/*" inside a line comment (the
// harness mentions tests/*.test.mjs in prose). Strings are kept verbatim;
// no source file in this sandbox nests a template literal inside an
// interpolation, so the simple state machine is exact enough here.
function stripComments(source) {
  let out = "";
  let i = 0;
  let state = "code"; // code | line | block | sq | dq | tpl
  while (i < source.length) {
    const c = source[i];
    const n = source[i + 1];
    if (state === "code") {
      if (c === "/" && n === "/") { state = "line"; i += 2; continue; }
      if (c === "/" && n === "*") { state = "block"; i += 2; continue; }
      if (c === "'") { state = "sq"; }
      if (c === '"') { state = "dq"; }
      if (c === "`") { state = "tpl"; }
      out += c; i++; continue;
    }
    if (state === "line") {
      if (c === "\n") { state = "code"; out += c; }
      i++; continue;
    }
    if (state === "block") {
      if (c === "*" && n === "/") { state = "code"; i += 2; continue; }
      i++; continue;
    }
    // inside a string literal: copy verbatim, honour the escape, stop at the quote
    if (c === "\\") { out += source.slice(i, i + 2); i += 2; continue; }
    const end = state === "sq" ? "'" : state === "dq" ? '"' : "`";
    if (c === end) state = "code";
    out += c; i++;
  }
  return out;
}

// Every module specifier a file imports: static (import/export ... from),
// side-effect (import "...") and dynamic (import("...")).
function specifiersOf(source) {
  const code = stripComments(source);
  const found = [];
  const patterns = [
    /\bfrom\s*["']([^"']+)["']/g,
    /(^|\n)\s*import\s*["']([^"']+)["']/g,
    /\bimport\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const re of patterns) {
    for (const m of code.matchAll(re)) found.push(m[m.length - 1]);
  }
  return found;
}

test("imports: no bare specifier hides in the node test loop's module graph", () => {
  const visited = new Set();
  const violations = [];
  const stack = [...NODE_SIDE_ENTRIES];
  while (stack.length > 0) {
    const rel = stack.pop();
    if (visited.has(rel)) continue;
    visited.add(rel);
    const file = path.join(SANDBOX, rel);
    assert.ok(existsSync(file), `${rel}: module in the closure is missing`);
    for (const spec of specifiersOf(readFileSync(file, "utf8"))) {
      if (spec.startsWith("node:") || spec.startsWith("./") || spec.startsWith("../")) {
        continue; // builtins and checkout-relative paths always resolve
      }
      violations.push(`${rel}: bare specifier "${spec}" resolves only from node_modules, absent in the gate checkout`);
      continue;
    }
    // Walk the relative edges inside our own tree. Edges into vendor/
    // are accepted (they are relative) but not walked: vendor is the
    // pinned three library, its internals are not this sandbox's graph.
    for (const spec of specifiersOf(readFileSync(file, "utf8"))) {
      if (!spec.startsWith("./") && !spec.startsWith("../")) continue;
      const target = path.normalize(path.join(path.dirname(file), spec));
      if (!/\.(js|mjs)$/.test(target)) continue;
      const relTarget = path.relative(SANDBOX, target);
      if (relTarget.startsWith("..") || relTarget.split(path.sep)[0] === "vendor") continue;
      stack.push(relTarget);
    }
  }
  assert.deepEqual(violations, [], `the gate test loop would die with ERR_MODULE_NOT_FOUND:\n${violations.join("\n")}`);
});

test("imports: the browser harness degrades to a skip reason instead of hard-importing puppeteer-core", () => {
  const harnessRel = "tests/world-harness.mjs";
  const harness = readFileSync(path.join(SANDBOX, harnessRel), "utf8");
  const harnessCode = stripComments(harness);
  assert.doesNotMatch(
    harnessCode,
    /from\s*["']puppeteer-core["']/,
    `${harnessRel} hard-imports puppeteer-core: the gate checkout cannot resolve it and the test loop dies`,
  );
  assert.match(
    harnessCode,
    /import\(\s*["']puppeteer-core["']\s*\)/,
    `${harnessRel} must import puppeteer-core dynamically, guarded by try/catch`,
  );
  assert.match(harness, /export const BROWSER_SKIP_REASON/, `${harnessRel} must export BROWSER_SKIP_REASON`);
  for (const rel of BROWSER_FILES) {
    const src = readFileSync(path.join(SANDBOX, rel), "utf8");
    assert.match(
      src,
      /BROWSER_SKIP_REASON/,
      `${rel} must skip its browser tests through BROWSER_SKIP_REASON so the gate loop stays green`,
    );
  }
});