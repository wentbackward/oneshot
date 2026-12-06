#!/usr/bin/env node
// check-back-links.mjs — every product links back to the site (STANDARDS.md §4.1 item 5).
//
// Run from a sandbox folder (models/<slug>/). Products are the top-level
// *.html files (except index.html) and the index.html of each folder listed
// under "ship" in model.json. Each product must hold a static
// <a href="..."> that resolves to this sandbox's hub (index.html, when it
// exists) or to the site picker (../../index.html). The sandbox hub, when it
// exists, must link to the site picker.
//
// Usage (from a sandbox folder):  node ../../scripts/check-back-links.mjs
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const sandbox = process.cwd();
const hub = path.join(sandbox, "index.html");
const picker = path.resolve(sandbox, "../../index.html");
const hasHub = existsSync(hub);

let ship = [];
try {
  ship = JSON.parse(readFileSync(path.join(sandbox, "model.json"), "utf8")).ship ?? [];
} catch {
  // No model.json or bad JSON: the wiring tests report that; check top-level files only.
}

const products = readdirSync(sandbox)
  .filter((f) => f.endsWith(".html") && f !== "index.html")
  .sort()
  .map((f) => path.join(sandbox, f));
for (const dir of ship) {
  const entry = path.join(sandbox, dir, "index.html");
  if (existsSync(entry)) products.push(entry);
}

function targets(file) {
  const html = readFileSync(file, "utf8");
  const out = [];
  for (const m of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["']/gi)) {
    const href = m[1].split(/[?#]/)[0];
    if (!href || /^[a-z][a-z0-9+.-]*:|^\/\//i.test(href)) continue; // remote, mailto:, javascript:
    out.push(path.resolve(path.dirname(file), href));
  }
  return out;
}

const problems = [];
const allowed = hasHub ? [hub, picker] : [picker];
for (const file of products) {
  const t = targets(file);
  if (!t.some((x) => allowed.includes(x))) {
    const want = hasHub ? "index.html (the sandbox hub) or ../../index.html (the site)" : "../../index.html (the site)";
    problems.push(`${path.relative(sandbox, file)}: no <a href> back to ${want}`);
  }
}
if (hasHub && !targets(hub).includes(picker)) {
  problems.push("index.html: the sandbox hub has no <a href> to ../../index.html (the site)");
}

if (problems.length) {
  for (const p of problems) console.error(`back-links: ${p}`);
  console.error("See STANDARDS.md §4.1 item 5. The link must be a static <a href>, not one made by script.");
  process.exit(1);
}
console.log(`back-links: ok (${products.length} product${products.length === 1 ? "" : "s"})`);
