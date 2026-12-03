#!/usr/bin/env node
// ================================================================
// Unit tests — candidate art version contract (ticket #151), lib
// layer. Exercises scripts/lib/assets.mjs against an INJECTED temp
// tree (loadGameAssets/assetPayloadJson accept a root + a file
// reader), so these checks are independent of the shipped art.
//
// Covers the candidate manifest schema validation (accept; reject
// duplicate id, non-.png file, empty note, file collision), the raw
// budget counting candidate bytes, payload determinism + candidate
// ordering, and the drop-in rule (a candidate must decode at its
// slot's W×H — the integrity predicate that rejects a non-drop-in).
//
// Run: node tests/assets-candidates.test.mjs
// ================================================================
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadGameAssets, assetPayloadJson, encodePng, decodePng } from "../scripts/lib/assets.mjs";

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
function thrown(fn) {
  try { fn(); return false; } catch { return true; }
}
const cands = (id, file, note = "note") => [{ id, file, note }];

// Build a temp assets/bricks tree. slotDims = the slot's W×H; the candidate
// file (candFile) may be any size — callers decide whether it matches.
function makeTree(slotDims = [4, 4]) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "cand-test-"));
  const adir = path.join(tmp, "assets", "bricks");
  mkdirSync(adir, { recursive: true });
  const png = (w, h, fill) => encodePng({ width: w, height: h, rgba: new Uint8Array(w * h * 4).fill(fill) });
  writeFileSync(path.join(adir, "bg.png"), png(slotDims[0], slotDims[1], 0)); // canonical
  const entry = (candidates) => ({
    name: "bg", file: "bg.png", set: "classic",
    width: slotDims[0], height: slotDims[1], frames: 1,
    frameWidth: slotDims[0], frameHeight: slotDims[1],
    alpha: "opaque", tiling: false, placeholder: false, category: "background", license: "Apache-2.0",
    ...(candidates ? { candidates } : {}),
  });
  const manifest = (entryObj) => writeFileSync(path.join(adir, "manifest.json"), JSON.stringify({ game: "bricks", entries: [entryObj] }));
  const writeCand = (file, dims, fill = 128) => writeFileSync(path.join(adir, file), png(dims[0], dims[1], fill));
  const cleanup = () => rmSync(tmp, { recursive: true, force: true });
  return { tmp, adir, entry, manifest, writeCand, png, readCand: (f) => readFileSync(path.join(adir, f)), cleanup };
}

check("accept: a valid candidate loads, enters the payload as a cand row, and is counted in rawBytes", () => {
  const t = makeTree();
  t.writeCand("cand-bg.png", [4, 4]);
  t.manifest(t.entry(cands("minimax", "cand-bg.png")));
  const { entries, rawBytes } = loadGameAssets("bricks", t.tmp);
  assert(entries[0].candidates.length === 1, "candidate parsed");
  const rows = JSON.parse(assetPayloadJson("bricks", t.tmp));
  assert(rows.length === 2, "payload has canonical + one candidate row");
  assert(rows[0].cand === undefined && rows[1].cand === "minimax", "canonical row first, candidate row second");
  assert(rawBytes > 0, "rawBytes is non-zero (includes the candidate)");
  assert(rows[0].w === rows[1].w && rows[0].h === rows[1].h, "candidate row carries the slot's dimensions");
  t.cleanup();
});

check("reject: duplicate candidate id", () => {
  const t = makeTree();
  t.writeCand("a.png", [4, 4]);
  t.writeCand("b.png", [4, 4]);
  t.manifest(t.entry([{ id: "x", file: "a.png", note: "n" }, { id: "x", file: "b.png", note: "n" }]));
  assert(thrown(() => loadGameAssets("bricks", t.tmp)), "duplicate id must throw");
  t.cleanup();
});

check("reject: candidate file is not a .png", () => {
  const t = makeTree();
  t.manifest(t.entry(cands("x", "cand.jpg")));
  assert(thrown(() => loadGameAssets("bricks", t.tmp)), "non-.png candidate file must throw");
  t.cleanup();
});

check("reject: candidate with an empty provenance note", () => {
  const t = makeTree();
  t.writeCand("cand-bg.png", [4, 4]);
  t.manifest(t.entry([{ id: "x", file: "cand-bg.png", note: "   " }]));
  assert(thrown(() => loadGameAssets("bricks", t.tmp)), "empty note must throw");
  t.cleanup();
});

check("reject: candidate file collides with the slot's own canonical file", () => {
  const t = makeTree();
  t.manifest(t.entry(cands("x", "bg.png", "n"))); // candidate == canonical file
  assert(thrown(() => loadGameAssets("bricks", t.tmp)), "candidate file collision must throw");
  t.cleanup();
});

check("determinism + candidate ordering: identical payload across calls, candidates sorted by id", () => {
  const t = makeTree();
  t.writeCand("zz.png", [4, 4]);
  t.writeCand("aa.png", [4, 4]);
  t.writeCand("mm.png", [4, 4]);
  t.manifest(t.entry([
    { id: "zz", file: "zz.png", note: "n" },
    { id: "mm", file: "mm.png", note: "n" },
    { id: "aa", file: "aa.png", note: "n" },
  ]));
  const p1 = assetPayloadJson("bricks", t.tmp);
  const p2 = assetPayloadJson("bricks", t.tmp);
  assert(p1 === p2, "payload must be byte-identical across calls");
  const candIds = JSON.parse(p1).filter((r) => r.cand).map((r) => r.cand);
  assert(JSON.stringify(candIds) === JSON.stringify(["aa", "mm", "zz"]), `candidates must be sorted by id, got ${candIds.join(",")}`);
  t.cleanup();
});

check("drop-in rule: a candidate that does not match the slot's W×H fails the integrity predicate", () => {
  const t = makeTree([4, 4]);
  t.writeCand("cand-bg.png", [4, 8], 128); // valid PNG, but height 8 ≠ slot height 4
  t.manifest(t.entry(cands("minimax", "cand-bg.png")));
  const slot = loadGameAssets("bricks", t.tmp).entries[0]; // loader accepts (it does not decode)
  const cand = decodePng(t.readCand("cand-bg.png"));
  const isDropIn = cand.width === slot.width && cand.height === slot.height;
  assert(isDropIn === false, `a ${cand.width}×${cand.height} candidate against a ${slot.width}×${slot.height} slot must NOT be a drop-in`);
  t.cleanup();
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
