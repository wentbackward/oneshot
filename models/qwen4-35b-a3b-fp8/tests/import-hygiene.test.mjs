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
import { existsSync, readFileSync, readdirSync } from "node:fs";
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
  "tests/sound-core.test.mjs",
  "tests/storage-safe.test.mjs",
];

// The browser-side gate files: each must carry the skip wiring.
const BROWSER_FILES = [
  "tests/movement.test.mjs",
  "tests/look.test.mjs",
  "tests/world.test.mjs",
  "tests/world-session.test.mjs",
  "tests/break-place.test.mjs",
  "tests/break-place-isolation.test.mjs",
  "tests/hud.test.mjs",
  "tests/sound.test.mjs",
  "tests/shell.test.mjs",
  "tests/fullscreen.test.mjs",
  "tests/frame-ao.test.mjs",
  "tests/frame-census.test.mjs",
  "tests/frame-closeup.test.mjs",
  "tests/frame-distance.test.mjs",
  "tests/frame-look-309.test.mjs",
  "tests/frame-look-312.test.mjs",
  "tests/frame-look-312r3.test.mjs",
  "tests/frame-look-312r4.test.mjs",
  "tests/frame-look-312r5.test.mjs",
  "tests/frame-look-312r7.test.mjs",
  "tests/help.test.mjs",
  "tests/look-335.test.mjs",
  "tests/network.test.mjs",
  "tests/playthrough.test.mjs",
  "tests/pose-hold.test.mjs",
  "tests/settings.test.mjs",
  "tests/shell-isolation.test.mjs",
  "tests/storage-boot.test.mjs",
  "tests/hotbar-keys.test.mjs",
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

// The gate defect shape of ticket #312's fix round: a browser proof that
// touches the session WITHOUT a skip option. On the gate checkout
// puppeteer-core does not resolve, the guarded before hook leaves the
// session undefined, and such a proof fails with
// TypeError: Cannot read properties of undefined (reading 'page')
// instead of skipping by name — and the gate loop exits at the first
// failing file, so every suite after it alphabetically never runs.
// This pin closes the shape statically: in EVERY test file, a top-level
// test block that touches the session — directly (the word "session",
// a createWorldSession call) or through a module-level helper whose own
// code touches the session — must declare skip: BROWSER_SKIP_REASON, and
// a before hook that creates a session must carry a BROWSER_SKIP_REASON
// guard. The hygiene file excludes itself: its own check code names the
// session identifier, and its blocks are not browser proofs. The
// empirical backstop is the fresh-checkout loop proof (the gate runs one):
// a wrapper that catches and rethrows a skip away is not statically
// detectable, so the named-skip run in a nothing-installed checkout stays
// the acceptance.
test("imports: every browser proof declares the named skip so the gate loop skips it instead of failing", () => {
  const SESSION_WORD = /\bsession\b/;
  const CREATE_SESSION = /\bcreateWorldSession\s*\(/;
  const SKIP_OPTION = /skip:\s*BROWSER_SKIP_REASON/;
  const SELF = "tests/import-hygiene.test.mjs";
  const violations = [];

  const allFiles = readdirSync(path.join(SANDBOX, "tests"))
    .filter((f) => f.endsWith(".test.mjs"))
    .map((f) => `tests/${f}`)
    .sort();

  for (const rel of allFiles) {
    if (rel === SELF) continue;
    const code = stripComments(readFileSync(path.join(SANDBOX, rel), "utf8"));

    // Column-0 anchors: test/before/after calls and module-level
    // declarations. A block runs from its anchor to the next anchor, so a
    // helper's region never swallows a following test.
    const anchors = [
      ...[...code.matchAll(/^(?:test|before|after)\(/gm)].map((m) => ({ kind: m[0].slice(0, -1), name: null, index: m.index })),
      ...[...code.matchAll(/^(?:const|let|var|function|async function)\s+(\w+)/gm)].map((m) => ({ kind: "decl", name: m[1], index: m.index })),
    ].sort((a, b) => a.index - b.index);
    const endOf = (i) => (anchors[i + 1] ? anchors[i + 1].index : code.length);

    // Module-level helpers whose own code touches the session: their
    // callers are browser proofs too, even when the call site never
    // spells "session" (the setWalk shape of frame-look-309).
    const sessionHelpers = new Set();
    for (let i = 0; i < anchors.length; i++) {
      if (anchors[i].kind !== "decl") continue;
      if (SESSION_WORD.test(code.slice(anchors[i].index, endOf(i)))) sessionHelpers.add(anchors[i].name);
    }

    for (let i = 0; i < anchors.length; i++) {
      const block = code.slice(anchors[i].index, endOf(i));
      if (anchors[i].kind === "before") {
        if (CREATE_SESSION.test(block) && !block.includes("BROWSER_SKIP_REASON")) {
          violations.push(`${rel}: the before hook creates a session with no BROWSER_SKIP_REASON guard`);
        }
        continue;
      }
      if (anchors[i].kind !== "test") continue;
      const touchesSession =
        SESSION_WORD.test(block) ||
        CREATE_SESSION.test(block) ||
        [...sessionHelpers].some((h) => new RegExp(`\\b${h}\\s*\\(`).test(block));
      if (touchesSession && !SKIP_OPTION.test(block)) {
        const head = block.split("\n")[0].slice(0, 90);
        violations.push(`${rel}: ${head} — touches the session but declares no skip: BROWSER_SKIP_REASON`);
      }
    }
  }

  assert.deepEqual(
    violations,
    [],
    `the gate loop would fail these browser proofs with undefined session instead of skipping them by name:\n${violations.join("\n")}`,
  );
});
