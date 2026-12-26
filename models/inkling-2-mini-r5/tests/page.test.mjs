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
// (the token tapTarget). The review measured the bare link at ~3.7:1 and
// ~1.8:1 on the live scene; the caption-on-ink pair passes 4.5:1, so the
// chip guarantees the contrast.
//
// Covers ticket #286 (the shell): the start panel is up on load and carries
// the pinned copy; the pause menu is hidden in the markup and carries
// Resume, Restart, the time slider (moved here from the old bottom HUD
// strip) and its own exit link; the start screen's exit link is the valley
// ticket's original element MOVED into the panel (not copied); the hint and
// the touch pause button exist hidden until the walk; every shell value is
// a custom property written from the token file at boot.
//
// Covers ticket #287 (photo mode): the in-world hint and the HUD pause
// button carry the data-chrome attribute photo mode hides (the panels are
// menus, not walk chrome), and the start panel's controls summary names the
// P photo-mode and C save keys — the summary is the only place a player
// learns the controls.
//
// Covers ticket #288 (Help and Settings) and its design fix rounds: the
// four entry ids, the two panels shipping hidden, the pinned help copy,
// the seven labelled settings rows, the Help panel's picker chip after
// Close, the tabular-figure readouts, the narrow-viewport settings row
// and the checkbox tap floor of design round 2.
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

// Ticket #286: the chip moved INTO the start panel and the pause menu; the
// fixed screen offset of the valley ticket retires with the move (the
// carried rule keeps the tap target, not the position).
check("the exit chip sits in the panel flow, not pinned to the screen",
  !/position:\s*fixed/.test(exitRule) && !/left:\s*var/.test(exitRule) && !/bottom:\s*var/.test(exitRule),
  "— the .exit rule must not carry position/left/bottom any more: the chip lives in the panel");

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

// ---- the start panel and the pause menu (ticket #286) -----------------------
// The shell the PRD's Shell/Exit/Kind rows pin. The start panel is up on
// load; the pause menu, the hint and the touch pause button ship hidden in
// the markup and the shell reveals them (tests/shell.test.mjs drives the
// state machine; this file pins the markup and the chrome).
// Ticket #287: the summary is the only place a player learns the controls;
// the P photo-mode and C save rows ride as a second line beside the first.
const controlSummary = [...html.matchAll(/<p class="controls">([^<]*)<\/p>/g)].map((m) => m[1]);
check("the start panel is up on load and carries the pinned copy",
  /<div id="stillwater-start"(?![^>]*\bhidden)/.test(html)
  && html.includes(">Stillwater</h1>")
  && html.includes("Walk the valley")
  && controlSummary.length === 2
  && controlSummary[0] === "WASD move · mouse look · time slider and [ ] keys · Esc menu · F full screen"
  && controlSummary[1] === "P photo mode · C save a photo",
  "— #stillwater-start must carry no hidden attribute, the title, the subtitle and a controls summary naming only keys that exist, the photo-mode and save rows included");
check("the Walk button carries the pinned id",
  /<button id="stillwater-walk"[^>]*type="button"[^>]*>/.test(html),
  "— the start screen's primary action must be <button id=\"stillwater-walk\">");
check("the pause menu is hidden in the markup and carries Resume, Restart and its own exit link",
  /<div id="stillwater-pause"[^>]*\bhidden[^>]*>/.test(html)
  && html.includes('<button id="stillwater-resume"')
  && html.includes('<button id="stillwater-restart"')
  && /<a id="stillwater-exit-pause"[^>]*href="\.\.\/\.\.\/\.\.\/index\.html"/.test(html),
  "— the pause menu ships hidden; Resume, Restart and <a id=\"stillwater-exit-pause\"> must be in it");
check("the start exit link is the moved original chip; the picker carries exactly three anchors",
  /<a id="stillwater-exit-start" class="exit" href="\.\.\/\.\.\/\.\.\/index\.html">/.test(html)
  && (html.match(/<a\b[^>]*href="\.\.\/\.\.\/\.\.\/index\.html"/g) ?? []).length === 3,
  "— the valley ticket's <a class=\"exit\"> must be MOVED (id stillwater-exit-start), not copied; the pause menu adds the second picker anchor and the Help panel the third (design fix round 288); no fourth may exist");
check("the hint and the touch pause button exist, hidden until the walk",
  /<p id="stillwater-hint"[^>]*\bhidden[^>]*>/.test(html)
  && /<button id="stillwater-pause-button"[^>]*\bhidden[^>]*>/.test(html),
  "— #stillwater-hint and #stillwater-pause-button must ship hidden");
// Ticket #287: photo mode hides every [data-chrome] element. The walk's own
// chrome is the hint and the pause button; the panels are menus, not chrome.
check("the walk chrome carries data-chrome for photo mode, the panels do not",
  /<p id="stillwater-hint"[^>]*\bdata-chrome\b/.test(html)
  && /<button id="stillwater-pause-button"[^>]*\bdata-chrome\b/.test(html)
  && !/<div id="stillwater-start"[^>]*\bdata-chrome\b/.test(html)
  && !/<div id="stillwater-pause"[^>]*\bdata-chrome\b/.test(html),
  "— #stillwater-hint and #stillwater-pause-button must carry data-chrome; neither panel may");
check("no win state, score or goal UI in the markup",
  // The ticket #288 purpose line states the absence of a goal — the one
  // mandated sentence that carries the word; the check guards against
  // gameplay UI, so that sentence steps aside before the scan.
  !/\b(score|goal|win)\b/i.test(
    html.replace(/<[^>]+>/g, " ")
      .replace(/A calm walk through a valley at dusk — there is no goal\./g, " ")),
  "— the product is a showcase: no score, goal or win text anywhere");

// ---- the shell chrome (ticket #286) ------------------------------------------
// The dim layer between the scene and the panel (design/ui.md), the panel
// card, the menu buttons, the hint fade and the focus ring — every value a
// custom property written from the token file at boot.
check("the overlay dim layer mixes the ink token, never a literal",
  /\.overlay\s*\{[^}]*position:\s*fixed[^}]*inset:\s*0[^}]*color-mix\(in srgb,\s*var\(--ink\)\s*var\(--shell-dim\),\s*transparent\)/.test(styleBlock),
  "— the .overlay rule must dim with color-mix(in srgb, var(--ink) var(--shell-dim), transparent)");
check("the panel rounds from the panel radius token and shadows from the token",
  /\.panel\s*\{[^}]*border-radius:\s*var\(--radius-panel\)[^}]*box-shadow:\s*var\(--shadow\)/.test(styleBlock),
  "— the .panel rule must read var(--radius-panel) and var(--shadow)");
check("the menu buttons carry the tapTarget token",
  /\.menu-button\s*\{[^}]*min-height:\s*var\(--tap-target\)/.test(styleBlock),
  "— the .menu-button rule must set min-height: var(--tap-target) (the carried 44 px rule)");
check("the hint fades with the slow duration token's opacity transition",
  /\.hint\s*\{[^}]*transition:\s*opacity\s*var\(--dur-slow\)/.test(styleBlock)
  && /\.hint\.fading\s*\{\s*opacity:\s*0;?\s*\}/.test(styleBlock),
  "— the .hint rule needs transition: opacity var(--dur-slow) and a .fading rule at opacity 0");
check("the focus ring reads the accent token at the token width",
  /:focus-visible\s*\{\s*outline:\s*var\(--shell-focus-ring\)\s*solid\s*var\(--accent\)/.test(styleBlock),
  "— the :focus-visible rule must paint the accent ring at var(--shell-focus-ring)");
// The time-of-day slider moved from the old bottom HUD strip into the pause
// menu (ticket #286); the label, the track token and the nowrap label stay.
check("the time slider keeps its labelled range input in the menu row",
  /<label[^>]*for="time-of-day"[^>]*>\s*Time of day\s*<\/label>/.test(html)
  && /<input[^>]*id="time-of-day"[^>]*type="range"/.test(html)
  && /\.time-row\s+label\s*\{[^}]*white-space:\s*nowrap/.test(styleBlock)
  && /\.time-row\s+input\[type="range"\]\s*\{[^}]*width:\s*var\(--time-track-width\)/.test(styleBlock),
  "— the menu row needs <label for=\"time-of-day\">Time of day</label>, input#time-of-day[type=range], the nowrap label and the track-width token");
check("narrow viewports lift the hint clear of the pause button's tap band",
  /@media\s*\(max-width:\s*[\d.]+rem\)\s*\{\s*\.hint\s*\{\s*bottom:\s*calc\(\s*var\(--space-lg\)\s*\+\s*var\(--tap-target\)/.test(styleBlock),
  "— a max-width media rule must raise .hint bottom above the tap band (the fix round 283 pattern)");

// ---- the Help and Settings panels (ticket #288) -------------------------------
// The four entries (STANDARDS §4.1.2: Help, Settings reachable from the menu
// AND the start screen — all four pinned ids), the two panels shipping hidden
// in the markup, the pinned help copy and the seven labelled settings rows
// with the pinned invert-Y id.
check("the pause menu carries the Help and Settings entries with the pinned ids",
  /<button id="stillwater-help"[^>]*type="button"/.test(html)
  && /<button id="stillwater-settings"[^>]*type="button"/.test(html),
  "— the pause menu needs <button id=\"stillwater-help\"> and <button id=\"stillwater-settings\">");
check("the start screen carries the Help and Settings links with the pinned ids",
  /<button id="stillwater-help-start"[^>]*type="button"/.test(html)
  && /<button id="stillwater-settings-start"[^>]*type="button"/.test(html),
  "— the start screen needs <button id=\"stillwater-help-start\"> and <button id=\"stillwater-settings-start\">");
check("the help panel ships hidden and carries the purpose, the credits and a close button",
  /<div id="stillwater-help-panel"[^>]*\bhidden/.test(html)
  && html.includes("A calm walk through a valley at dusk — there is no goal.")
  && html.includes("All visuals and sound are made in code. Three.js (MIT) renders the scene.")
  && /<button id="stillwater-help-close"[^>]*type="button"/.test(html),
  "— #stillwater-help-panel must ship hidden with the pinned purpose line, the credits line and a close button");
{
  const settingIds = [
    "stillwater-setting-sensitivity", "stillwater-inverty", "stillwater-setting-fov",
    "stillwater-setting-quality", "stillwater-setting-volume",
    "stillwater-setting-sound", "stillwater-setting-reducedmotion",
  ];
  const rows = (html.match(/<div class="setting-row">/g) ?? []).length;
  const labelled = settingIds.every((id) =>
    html.includes(`id="${id}"`) && html.includes(`<label for="${id}"`));
  const invertyCheckbox = /<input id="stillwater-inverty" type="checkbox"/.test(html);
  check("the settings panel ships hidden with the seven labelled controls, invert-Y carrying the pinned id",
    /<div id="stillwater-settings-panel"[^>]*\bhidden/.test(html)
    && rows === 7 && labelled && invertyCheckbox
    && /<button id="stillwater-settings-close"[^>]*type="button"/.test(html),
    `— #stillwater-settings-panel must ship hidden with seven labelled rows (got ${rows}), the pinned <input id=\"stillwater-inverty\" type=\"checkbox\"> and a close button`);
}
// Design fix round 1 (ticket #288, finding 1): the Help panel ends with the
// picker chip after Close. The ticket names the credits line and the exit
// link as the panel's closing elements, the start and pause panels both end
// with the chip, and while Help is open the chip behind it is hidden.
check("the help panel ends with the picker chip after the close button",
  /<button id="stillwater-help-close"[^>]*>Close<\/button>\s*<a id="stillwater-exit-help" class="exit" href="\.\.\/\.\.\/\.\.\/index\.html">Back to the picker<\/a>/.test(html),
  "— #stillwater-help-panel must carry <a id=\"stillwater-exit-help\" class=\"exit\"> as its last child, after Close");
// Design fix round 1 (finding 2): design/tokens.md and design/ui.md require
// tabular figures for changing numbers — the readout digits must not shake
// while the slider moves.
check("the settings readouts wear tabular figures",
  /\.setting-row output\s*\{[^}]*font-variant-numeric:\s*tabular-nums/.test(styleBlock),
  "— the .setting-row output rule must set font-variant-numeric: tabular-nums");
// Design fix round 1 (finding 3): at the 320 px viewport the nowrap label
// plus the fixed readout column squeezed the sensitivity track under the
// 44 px touch floor of design/ui.md. The row wraps, the label gives up its
// nowrap, and the track carries the tap-target token as its minimum.
check("narrow viewports wrap the settings rows and floor the track at the tap target",
  /@media\s*\(max-width:\s*24rem\)\s*\{\s*\.setting-row\s*\{\s*flex-wrap:\s*wrap;?\s*\}\s*\.setting-row label\s*\{\s*white-space:\s*normal;?\s*\}\s*\.setting-row input\[type="range"\]\s*\{\s*min-width:\s*var\(--tap-target\);?\s*\}\s*\}/.test(styleBlock),
  "— a max-width: 24rem media rule must wrap .setting-row, release the label nowrap and floor the range at var(--tap-target)");
// Design fix round 2 (finding): the three settings checkboxes (Invert-Y,
// Sound, Reduced motion) carried no touch floor — a native ~13 px box and
// a ~19 px label line — while the ranges and the select carry the 48 px
// --tap-target floor. The product's own floor for touch chrome is the
// tapTarget token (design/ui.md), so the checkbox rule wears it too;
// accent-color: var(--accent) stays.
check("the settings checkboxes wear the tap-target floor",
  /\.setting-row input\[type="checkbox"\]\s*\{[^}]*accent-color:\s*var\(--accent\)[^}]*min-height:\s*var\(--tap-target\)[^}]*min-width:\s*var\(--tap-target\)[^}]*\}/.test(styleBlock),
  "— the .setting-row input[type=\"checkbox\"] rule must keep accent-color: var(--accent) and add min-height and min-width: var(--tap-target)");

if (failed) console.error(`${failed} check(s) failed`);
else console.log("page.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;
