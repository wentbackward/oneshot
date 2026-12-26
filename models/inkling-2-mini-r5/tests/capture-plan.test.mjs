#!/usr/bin/env node
// ================================================================
// Tests — the stillwater capture plan (ticket #285, restored by the
// #286 round; extended by ticket #290).
//
// Why the plan carries ten images: STANDARDS §4.4 requires a desktop
// AND a phone picture for each key screen, and the PRD names the eight
// screens to capture. The six-image scene set is a contract (#285:
// "§4.4 outranks the prepare budget") — dusk and night keep the
// desktop + phone pair, dawn and noon stay desktop-only (the ticket
// proof clause names one capture per stop). Ticket #290 ADDS the four
// shell panel screens the banked look-stage findings deferred to it:
// start (the boot state — zero steps), pause, Help and Settings, each
// desktop-only, each shown through the NON-ARMING pattern: the plan
// never clicks #stillwater-walk (beginWalk arms pointer-lock, the hint
// timers, the AudioContext and the walker — measured ~90 s across the
// six screens on 2026-12-25 and a budget burst); the pause screen sets
// the phase through the __stillwaterDebug.setPhase seam (no arming),
// and Help and Settings click their start-screen entries inside a
// bounded-retry eval (the entries are inert until scene.js attaches the
// shell's handlers, and a raw eval has no selector wait). The measured
// total and the per-screen trail ride in docs/DECISIONS.md.
//
// The pins, hermetic (JSON reads plus one driver --dry-run; no browser,
// no network, nothing started):
//  1. the plan covers all four walk stops;
//  2. each scene screen carries its sized list — dusk and night at
//     desktop and phone, dawn and noon desktop-only;
//  3. the four panel screens exist (start, pause, help, settings),
//     desktop-only, the start screen carrying zero steps;
//  4. the plan never arms the walk — no click step targets
//     #stillwater-walk and no eval mentions it; the pause screen rides
//     the setPhase seam;
//  5. the driver dry-run over the real sandbox yields exactly those ten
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

// ---- the four panel screens (ticket #290) ----------------------------------
const PANELS = ["start", "pause", "help", "settings"];
check("the four panel screens exist, desktop-only",
  PANELS.every((n) => screens.has(n) && sizesOf(n) === '["desktop"]'),
  PANELS.map((n) => `${n} ${sizesOf(n)}`).join(" | "));
check("the start screen is the boot state: zero steps",
  screens.get("start") !== undefined && (screens.get("start").steps ?? []).length === 0,
  JSON.stringify(screens.get("start")?.steps ?? null));
check("the pause screen sets the phase through the setPhase seam",
  (screens.get("pause")?.steps ?? []).some((step) => typeof step.eval === "string"
    && step.eval.includes("setPhase") && step.eval.includes("__stillwaterDebug")),
  JSON.stringify(screens.get("pause")?.steps ?? null));

// ---- the non-arming contract -------------------------------------------------
// The walk click is the one state-arming control: it arms pointer-lock, the
// hint timers, the AudioContext and the walker. No step may touch it — not a
// click, not an eval that names the id or beginWalk.
const stepText = (s) => JSON.stringify(s.steps ?? []);
check("the plan never arms the walk: no step clicks or evals #stillwater-walk",
  plan.screens.every((s) => !(s.steps ?? []).some((step) => {
    if (typeof step.click === "string" && step.click.includes("stillwater-walk")) return true;
    if (typeof step.eval === "string"
      && (step.eval.includes("stillwater-walk") || step.eval.includes("beginWalk"))) return true;
    return false;
  })),
  plan.screens.filter((s) => (s.steps ?? []).some((step) => stepText(s).includes("stillwater-walk"))).map((s) => s.name).join(", "));

// The panel screens' evals are bounded retry loops (the #286 round-5 lesson:
// a raw eval has no selector wait), so every eval either polls or clicks a
// control scene.js has already wired — pin the poll form on the panels.
check("the panel evals poll before they act (bounded retry, no one-shot read)",
  PANELS.filter((n) => n !== "start").every((n) => (screens.get(n)?.steps ?? [])
    .filter((step) => typeof step.eval === "string")
    .every((step) => step.eval.includes("Date.now()") && step.eval.includes("__stillwaterDebug"))),
  PANELS.map((n) => `${n}: ${JSON.stringify(screens.get(n)?.steps ?? null)}`).join(" | "));

// ---- the driver over the real sandbox: exactly the ten pictures -------------
const r = spawnSync(process.execPath, [driver, "--root", repo, "--sandbox", `models/${slug}`,
  "--out", path.join(sandbox, "..", "..", "tmp", "capture-plan-dryrun"), "--dry-run"], { encoding: "utf8" });
const lines = (r.stdout ?? "").split("\n").filter((l) => l.startsWith("stillwater/"));
const expected = [
  "dusk-frame-desktop", "dusk-frame-phone",
  "night-frame-desktop", "night-frame-phone",
  "dawn-frame-desktop", "noon-frame-desktop",
  "start-desktop", "pause-desktop", "help-desktop", "settings-desktop",
];
check("the driver dry-run yields exactly ten stillwater pictures",
  r.status === 0 && lines.length === 10, `rc=${r.status} lines=${lines.length}: ${lines.join(" | ")}`);
check("the ten pictures are the scene set plus the four panel screens",
  expected.every((s) => lines.some((l) => l.startsWith(`stillwater/${s}.png`))),
  lines.join(" | "));

console.log(`\n${checked - failed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);