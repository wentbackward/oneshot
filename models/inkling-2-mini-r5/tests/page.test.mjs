#!/usr/bin/env node
// ================================================================
// Tests — the product page shell (ticket #280).
//
// Covers, per the ticket's acceptance criteria:
//  1. the doctype and the pinned <title>;
//  2. the static exit link back to the repo picker;
//  3. the prefers-reduced-motion media rule;
//  4. no literal colour anywhere in the page (the style block writes
//     var(--…) custom properties from the token file at boot).
//
// Covers the design review round 1 (ticket #280): the exit link must be an
// opaque ink chip — background var(--ink), padding from the spacing tokens,
// radius from the radii tokens — with a tap target of at least 44 px
// (the token tapTarget) and the 24 px screen offset kept. The review
// measured the bare link at ~3.7:1 and ~1.8:1 on the live scene; the
// caption-on-ink pair passes 4.5:1, so the chip guarantees the contrast.
//
// Hermetic: file reads and one local module import. No network.
// Run: node tests/page.test.mjs
// ================================================================
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { tokens } from "../stillwater/src/design/tokens.js";

const page = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "stillwater/index.html");
const html = readFileSync(page, "utf8");
let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

check("the page starts with the doctype", /^<!doctype html>/i.test(html.trimStart()));
check("the title is pinned", html.includes("<title>Stillwater — a valley at dusk</title>"));
check("a static exit link resolves to the repo picker",
  /<a\b[^>]*href="\.\.\/\.\.\/\.\.\/index\.html"[^>]*>/.test(html));
check("the page honours prefers-reduced-motion", html.includes("@media (prefers-reduced-motion: reduce)"));
check("no literal colour in the page", !/#[0-9a-fA-F]{3,8}\b/.test(html) && !/\brgba?\(|\bhsla?\(/.test(html));

// ---- the exit chip (design review round 1, ticket #280) --------------------
const styleBlock = (html.match(/<style>([\s\S]*?)<\/style>/) ?? [, ""])[1];
const bootScript = (html.match(/<script type="module">([\s\S]*?)<\/script>/) ?? [, ""])[1];
// The first ".exit { … }" block is the base rule; the reduced-motion rule
// inside the media query carries only "transition: none".
const exitRule = (styleBlock.match(/\.exit\s*\{([^}]*)\}/) ?? [, ""])[1];

check("the exit link is an opaque ink chip",
  /background:\s*var\(--ink\)/.test(exitRule),
  "— the .exit rule must paint background: var(--ink) so contrast never depends on the scene");

check("the exit chip pads from the spacing tokens",
  /padding:[^;]*var\(--space-[\w-]+\)/.test(exitRule) && !/padding:[^;]*\d/.test(exitRule),
  "— padding must come from the --space-* custom properties, with no literal pixels");

check("the exit chip rounds from the radii tokens",
  /border-radius:\s*var\(--radius-[\w-]+\)/.test(exitRule),
  "— the .exit rule must set border-radius from a --radius-* custom property");

check("the exit tap target is at least 44 px tall",
  /min-height:\s*var\(--tap-target\)/.test(exitRule) && tokens.tapTarget >= 44,
  `— the .exit rule needs min-height: var(--tap-target) and the token must carry >= 44 (got ${JSON.stringify(tokens.tapTarget)})`);

check("the exit link keeps the 24 px screen offset",
  /left:\s*var\(--space-lg\)/.test(exitRule) && /bottom:\s*var\(--space-lg\)/.test(exitRule)
    && tokens.spacing.lg === 24,
  "— left and bottom stay var(--space-lg), and the spacing token must be 24 px");

// WCAG relative-luminance contrast, the same formula check-design.mjs uses.
const channel = (v) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const chipRatio = ratio(tokens.colours.caption, tokens.colours.ink);
check("the caption-on-ink chip pair passes 4.5:1", chipRatio >= 4.5,
  `— caption ${tokens.colours.caption} on ink ${tokens.colours.ink} gives ${chipRatio.toFixed(2)}:1`);

// Regression guard: every custom property the style block reads must be
// written at boot, or the chip (or any chrome) silently loses its value.
const usedVars = [...new Set([...styleBlock.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]))];
const writtenVars = new Set([...bootScript.matchAll(/setProperty\(\s*['"](--[\w-]+)['"]/g)].map((m) => m[1]));
const unwritten = usedVars.filter((v) => !writtenVars.has(v));
check("every custom property the page uses is written at boot", unwritten.length === 0,
  `— unwritten: ${unwritten.join(", ") || "(none)"}`);

// ---- the time-of-day HUD strip (ticket #283) -------------------------------
// The control the sky ticket pins: a labelled range input, keyboard
// operable natively. The geometry (min/max/step) lives in tokens.timeControl
// and is written onto the element at boot by scene.js; tokens.test pins it.
check("the time slider carries a labelled range input",
  /<label[^>]*for="time-of-day"[^>]*>\s*Time of day\s*<\/label>/.test(html)
  && /<input[^>]*id="time-of-day"[^>]*type="range"/.test(html),
  "— the HUD strip needs <label for=\"time-of-day\">Time of day</label> and an input#time-of-day[type=range]");
check("the HUD strip is pinned to the bottom over the canvas",
  /\.hud\s*\{[^}]*position:\s*fixed[^}]*bottom:\s*var\(--space-lg\)/.test(styleBlock),
  "— the .hud rule must pin bottom: var(--space-lg) with position: fixed");
// Fix round 283 (design 1, 2, 6 + code MUST 4): on phones the exit chip and
// the HUD strip collided in the same 24 px bottom band; the narrow-viewport
// rule lifts the HUD above the chip's tap band, the label never wraps, and
// the tap row carries the tapTarget token.
check("the HUD label never wraps",
  /\.hud\s+label\s*\{[^}]*white-space:\s*nowrap/.test(styleBlock),
  "— the .hud label rule must set white-space: nowrap");
check("the HUD tap row carries the tapTarget token",
  /\.hud\s*\{[^}]*min-height:\s*var\(--tap-target\)/.test(styleBlock),
  "— the .hud rule must set min-height: var(--tap-target)");
check("narrow viewports lift the HUD clear of the exit chip's tap band",
  /@media\s*\(max-width:\s*[\d.]+rem\)\s*\{\s*\.hud\s*\{\s*bottom:\s*calc\(\s*var\(--space-lg\)\s*\+\s*var\(--tap-target\)/.test(styleBlock),
  "— a max-width media rule must raise .hud bottom above the tap band");
check("the slider track width reads the named token custom property",
  /\.hud\s+input\[type="range"\]\s*\{[^}]*width:\s*var\(--time-track-width\)/.test(styleBlock)
  && !/width:\s*calc\(/.test(styleBlock),
  "— the track width must be var(--time-track-width), with no calc literal left");

if (failed) console.error(`${failed} check(s) failed`);
else console.log("page.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;
