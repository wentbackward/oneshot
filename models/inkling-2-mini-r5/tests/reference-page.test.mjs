#!/usr/bin/env node
// reference-page.test.mjs — docs/design/stillwater-tokens.html shows the
// tokens in use (ticket #279, dev-method extra; never a product screen,
// never shipped). Hermetic node test, run by the sandbox gate.
//
// Asserts:
//   - the file exists and imports the tokens by the relative path
//     ../../stillwater/src/design/tokens.js in an inline <script type="module">;
//   - after removing the inline <script> block, no literal colour
//     (#hex, rgb(, hsl() and no bare length literal (a number followed by
//     px, rem, em, vh, vw or %) remains in the markup or style text —
//     every rendered value comes from a token;
//   - the script references colours.ink/paper/caption/accent,
//     type.display/title/subtitle/body/caption and
//     spacing.xs/sm/md/base/lg/xl/2xl/3xl.
//
// Run: node tests/reference-page.test.mjs
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = path.join(root, "docs", "design", "stillwater-tokens.html");
const IMPORT_PATH = "../../stillwater/src/design/tokens.js";

const problems = [];
const fail = (msg) => problems.push(msg);

if (!existsSync(file)) {
  console.error(`reference-page.test: FAIL — missing file: ${path.relative(root, file)}`);
  process.exit(1);
}
const html = readFileSync(file, "utf8");

// ---- the token import ----------------------------------------------------
if (!html.includes(IMPORT_PATH)) fail(`the file does not import the tokens by "${IMPORT_PATH}"`);

const scriptBlocks = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)].map((m) => m[1]);
if (scriptBlocks.length === 0) fail("no inline <script> block found");
const script = scriptBlocks.join("\n");
if (!/<script\b[^>]*\btype\s*=\s*["']module["']/i.test(html)) fail("the inline script is not a <script type=\"module\">");

// ---- no literal colour or length outside the script ----------------------
const outside = html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "");
const FORBIDDEN = [
  [/#[0-9a-fA-F]{3,8}/, "hex colour literal"],
  [/rgba?\(/i, "rgb( literal"],
  [/hsla?\(/i, "hsl( literal"],
  [/\d\s*(?:px|rem|em|vh|vw|%)/, "bare length literal"],
];
for (const [re, label] of FORBIDDEN) {
  const m = re.exec(outside);
  if (m) fail(`${label} in the markup or style text: ${JSON.stringify(m[0])}`);
}

// ---- the script reads every required token --------------------------------
const dotRef = (group, key) => new RegExp(`${group}\\s*\\.\\s*${key}\\b`);
const bracketRef = (group, key) => new RegExp(`${group}\\s*\\[\\s*["'\`]${key}["'\`]\\s*\\]`);
function requires(group, key) {
  if (!dotRef(group, key).test(script) && !bracketRef(group, key).test(script)) {
    fail(`the script does not reference ${group}.${key}`);
  }
}
for (const key of ["ink", "paper", "caption", "accent"]) requires("colours", key);
for (const key of ["display", "title", "subtitle", "body", "caption"]) requires("type", key);
for (const key of ["xs", "sm", "md", "base", "lg", "xl", "2xl", "3xl"]) requires("spacing", key);

// ---- verdict ---------------------------------------------------------------
if (problems.length > 0) {
  console.error(`reference-page.test: FAIL (${problems.length} problem(s))`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("reference-page.test: ok");