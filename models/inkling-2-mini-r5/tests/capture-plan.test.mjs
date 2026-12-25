#!/usr/bin/env node
// ================================================================
// Tests — the stillwater capture plan (ticket #283, the small round).
//
// Why the plan is trimmed: the design and look stages prepare their
// inputs by running scripts/capture-screens.mjs under a hard 300 s
// budget. On this 16-core host under software GL the eight-image set
// (four stops x two viewports) measured 250-320 s per run; two timed
// probes (307 s and 295 s) hit the timeout and voided their verdicts.
// The plan now carries SIX images: dusk and night keep both viewports
// (the HUD and portrait look items were judged there), dawn and noon
// go desktop-only. The ticket proof clause demands one capture per stop
// and names no viewport count, so six images keep the clause intact.
//
// The pins, hermetic (JSON reads plus one driver --dry-run; no browser,
// no network, nothing started):
//  1. the plan covers all four stops;
//  2. dusk and night carry two sizes each; dawn and noon one (desktop);
//  3. the driver dry-run over the real sandbox yields exactly those six
//     pictures and no others — plan and driver agree.
// Run: node tests/capture-plan.test.mjs
// ================================================================
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const repo = path.resolve(sandbox, "..", "..");
const driver = path.join(repo, "scripts", "capture-screens.mjs");
const slug = path.basename(sandbox);

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name}${detail ? ` ${detail}` : ""}`);
  }
};

const plan = JSON.parse(readFileSync(path.join(sandbox, "docs", "design", "stillwater.capture.json"), "utf8"));
const screens = new Map(plan.screens.map((s) => [s.name, s]));
const sizesOf = (n) => JSON.stringify(screens.get(n)?.sizes ?? null);

check("the plan covers all four stops",
  ["dawn-frame", "noon-frame", "dusk-frame", "night-frame"].every((n) => screens.has(n)),
  `have: ${[...screens.keys()].join(", ")}`);
check("dusk carries two sizes (desktop and phone)", sizesOf("dusk-frame") === '["desktop","phone"]', `have: ${sizesOf("dusk-frame")}`);
check("night carries two sizes (desktop and phone)", sizesOf("night-frame") === '["desktop","phone"]', `have: ${sizesOf("night-frame")}`);
check("dawn carries one size (desktop only)", sizesOf("dawn-frame") === '["desktop"]', `have: ${sizesOf("dawn-frame")}`);
check("noon carries one size (desktop only)", sizesOf("noon-frame") === '["desktop"]', `have: ${sizesOf("noon-frame")}`);

// The driver over the real sandbox: exactly the six trimmed pictures.
const r = spawnSync(process.execPath, [driver, "--root", repo, "--sandbox", `models/${slug}`,
  "--out", path.join(sandbox, "..", "..", "tmp", "capture-plan-dryrun"), "--dry-run"], { encoding: "utf8" });
const lines = (r.stdout ?? "").split("\n").filter((l) => l.startsWith("stillwater/"));
const expected = ["dawn-frame-desktop", "noon-frame-desktop", "dusk-frame-desktop",
  "dusk-frame-phone", "night-frame-desktop", "night-frame-phone"];
check("the driver dry-run yields exactly six stillwater pictures",
  r.status === 0 && lines.length === 6, `rc=${r.status} lines=${lines.length}: ${lines.join(" | ")}`);
check("the six pictures are the trimmed set, one capture per stop",
  expected.every((s) => lines.some((l) => l.startsWith(`stillwater/${s}.png`))), lines.join(" | "));

console.log(`\n${7 - failed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);