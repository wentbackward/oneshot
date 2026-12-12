#!/usr/bin/env node
// check-tokens.mjs — the design-token guard.
//
// Every colour and every size in a product source file must come from the
// token file (stillwater/src/tokens.js); this script fails (exit 1) when a
// literal colour or a literal size appears in a product source file.
//
// Product source files:
//   stillwater/**/*.{html,css,js,mjs}   (the Stillwater product)
//   docs/design/stillwater.reference.html   (the reference page, when it ships)
// Exclusions:
//   stillwater/vendor/**      (the vendored three.js)
//   stillwater/src/tokens.js  (the token file itself)
//
// Usage (from a sandbox folder):  node scripts/check-tokens.mjs
import { readdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";

const sandbox = process.cwd();

const HEX = /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b/i;
const RGBHSL = /\b(?:rgb|rgba|hsl|hsla)\s*\(/i;
const SIZE = /\d+(?:\.\d+)?(?:px|rem|em)/i;

const TEXT_EXT = new Set([".html", ".css", ".js", ".mjs"]);
const TOKEN_REL = path.join("stillwater", "src", "tokens.js");
const VENDOR_REL = path.join("stillwater", "vendor");
const VENDOR_PREFIX = VENDOR_REL + path.sep;

function vendored(rel) {
  return rel === VENDOR_REL || rel.startsWith(VENDOR_PREFIX);
}

function collect(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    const rel = path.relative(sandbox, p);
    if (vendored(rel)) continue;
    if (entry.isDirectory()) {
      collect(p, out);
    } else if (TEXT_EXT.has(path.extname(entry.name))) {
      out.push(p);
    }
  }
  return out;
}

const targets = [];
const stillwater = path.join(sandbox, "stillwater");
if (existsSync(stillwater)) {
  for (const file of collect(stillwater)) {
    if (path.relative(sandbox, file) === TOKEN_REL) continue;
    targets.push(file);
  }
}
const reference = path.join(sandbox, "docs", "design", "stillwater.reference.html");
if (existsSync(reference)) targets.push(reference);

const problems = [];
for (const file of targets) {
  const rel = path.relative(sandbox, file);
  const text = readFileSync(file, "utf8");

  const hex = text.match(HEX);
  if (hex) problems.push(`${rel}: hex colour '${hex[0]}' — read it from the token file instead`);

  const rgbhsl = text.match(RGBHSL);
  if (rgbhsl) problems.push(`${rel}: rgb/hsl literal '${rgbhsl[0]}' — read it from the token file instead`);

  const size = text.match(SIZE);
  if (size) problems.push(`${rel}: literal size '${size[0]}' — read it from the token file instead`);
}

if (problems.length) {
  console.error(`check-tokens: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`check-tokens: ok (${targets.length} file(s) scanned, token file excluded)`);
