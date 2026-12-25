#!/usr/bin/env node
// ================================================================
// Tests — the stillwater capture plan (ticket #285, the restore round).
//
// Why the plan carries six images: STANDARDS §4.4 requires a desktop
// AND a phone picture for each key screen. Commit 3008f0a trimmed the
// plan to desktop-only to protect the 300 s prepare budget, but the
// design stage ruled the omission a breach: it named no ticket, and
// §4.5 allows deferral only through a real one. This round restores
// the six-image set the design stage APPROVED on #283: dusk and night
// keep both viewports (the §4.4 key-screen pair), dawn and noon stay
// desktop-only (the ticket proof clause names one capture per stop and
// no viewport count). The set measured 208 s on a quiet machine; the
// budget is managed by load discipline (load checked and leaked
// browsers purged before each capture dispatch), not by dropping
// viewports.
//
// The pins, hermetic (JSON reads plus one driver --dry-run; no browser,
// no network, nothing started):
//  1. the plan covers all four stops;
//  2. each screen carries its sized list — dusk and night at desktop
//     and phone, dawn and noon desktop-only;
//  3. the driver dry-run over the real sandbox yields exactly those
//     six pictures and no others — plan and driver agree.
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
let checked = 0;
const check = (name, ok, detail = "") => {
  checked++;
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
check("dusk and night carry the desktop and phone pair",
  sizesOf("dusk-frame") === '["desktop","phone"]' && sizesOf("night-frame") === '["desktop","phone"]',
  plan.screens.map((s) => `${s.name} ${sizesOf(s.name)}`).join(" | "));
check("dawn and noon are desktop-only, one capture per stop",
  sizesOf("dawn-frame") === '["desktop"]' && sizesOf("noon-frame") === '["desktop"]',
  plan.screens.map((s) => `${s.name} ${sizesOf(s.name)}`).join(" | "));

// The driver over the real sandbox: exactly the six restored pictures.
const r = spawnSync(process.execPath, [driver, "--root", repo, "--sandbox", `models/${slug}`,
  "--out", path.join(sandbox, "..", "..", "tmp", "capture-plan-dryrun"), "--dry-run"], { encoding: "utf8" });
const lines = (r.stdout ?? "").split("\n").filter((l) => l.startsWith("stillwater/"));
const expected = [
  "dusk-frame-desktop", "dusk-frame-phone",
  "night-frame-desktop", "night-frame-phone",
  "dawn-frame-desktop", "noon-frame-desktop",
];
check("the driver dry-run yields exactly six stillwater pictures",
  r.status === 0 && lines.length === 6, `rc=${r.status} lines=${lines.length}: ${lines.join(" | ")}`);
check("the six pictures are the restored set, one per stop with the §4.4 pair on dusk and night",
  expected.every((s) => lines.some((l) => l.startsWith(`stillwater/${s}.png`))),
  lines.join(" | "));

console.log(`\n${checked - failed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);