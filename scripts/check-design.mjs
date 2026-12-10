#!/usr/bin/env node
// check-design.mjs — the machine-checkable parts of STANDARDS.md §2.
//
// Run from a sandbox folder (models/<slug>/). Products are the top-level
// *.html files (except index.html) and each folder listed under "ship" in
// model.json. For each product <name>:
//
//   1. The shipped files honour "prefers-reduced-motion". A product with no
//      motion says so in its direction file, on a line "Motion: none".
//   2. A direction file, docs/design/<name>.md, is OPTIONAL, and so is each
//      line in it. This check never asks for one. When the file holds:
//        - a line "Tokens: <path>" (path from the sandbox folder): that
//          file must exist and must not be empty;
//        - lines "contrast: #fg on #bg": each must meet a contrast ratio
//          of 4.5:1, or 3:1 when the line ends with "(large)".
//
// It does not judge taste.
//
// Usage (from a sandbox folder):  node ../../scripts/check-design.mjs
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const sandbox = process.cwd();
const MIN_NORMAL = 4.5;
const MIN_LARGE = 3;
const TEXT_EXT = new Set([".html", ".css", ".js", ".mjs"]);

let ship = [];
try {
  ship = JSON.parse(readFileSync(path.join(sandbox, "model.json"), "utf8")).ship ?? [];
} catch {
  // No model.json or bad JSON: the wiring tests report that.
}

// name -> the files that ship for it
const products = new Map();
for (const f of readdirSync(sandbox).sort()) {
  if (f.endsWith(".html") && f !== "index.html") products.set(f.slice(0, -5), [path.join(sandbox, f)]);
}
function walk(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (TEXT_EXT.has(path.extname(e.name))) out.push(p);
  }
  return out;
}
for (const dir of ship) {
  const abs = path.join(sandbox, dir);
  if (existsSync(path.join(abs, "index.html"))) products.set(dir.replace(/\/+$/, ""), walk(abs));
}

function channel(v) {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function luminance(hex) {
  let h = hex.slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  const n = parseInt(h, 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const problems = [];
for (const [name, files] of products) {
  const rel = `docs/design/${name}.md`;
  const file = path.join(sandbox, rel);
  const text = existsSync(file) ? readFileSync(file, "utf8") : "";

  const tokens = text.match(/^\s*(?:[-*]\s*)?\**Tokens:?\**:?\s*`?([^`\s]+)`?/im);
  if (tokens) {
    const t = path.join(sandbox, tokens[1]);
    if (!existsSync(t) || !statSync(t).isFile() || statSync(t).size === 0) {
      problems.push(`${rel}: token file "${tokens[1]}" is missing or empty`);
    }
  }

  for (const [, fg, bg, rest] of text.matchAll(/contrast:\s*(#[0-9a-f]{3}(?:[0-9a-f]{3})?)\s+on\s+(#[0-9a-f]{3}(?:[0-9a-f]{3})?)\b(.*)$/gim)) {
    const min = /\(large\)/i.test(rest) ? MIN_LARGE : MIN_NORMAL;
    const ratio = contrast(fg, bg);
    if (ratio < min) problems.push(`${rel}: contrast ${fg} on ${bg} is ${ratio.toFixed(2)}:1, below ${min}:1`);
  }

  const noMotion = /^\s*(?:[-*]\s*)?\**Motion:?\**:?\s*none\b/im.test(text);
  if (!noMotion && !files.some((f) => readFileSync(f, "utf8").includes("prefers-reduced-motion"))) {
    problems.push(`${name}: the shipped files do not honour prefers-reduced-motion (STANDARDS.md §2)`);
  }
}

if (problems.length > 0) {
  console.error(`check-design: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`check-design: ok (${products.size} product(s))`);
