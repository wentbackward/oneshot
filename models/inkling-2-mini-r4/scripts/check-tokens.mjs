#!/usr/bin/env node
// check-tokens.mjs — no literal colour or px outside the token file.
//
// STANDARDS.md §2: design values live in the token file. A hex colour, an
// rgb()/rgba() call, an hsl()/hsla() call or a literal px value in a
// product source file is a loose value and fails this check.
//
// Files scanned (skipped when absent):
//   - stillwater.html
//   - assets/*.js and assets/*.css (the token file itself is excluded)
//   - docs/design/reference.html
// Pure comment lines are skipped.
//
// Usage (from a sandbox folder):  node scripts/check-tokens.mjs
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const sandbox = process.cwd();
const TOKEN_FILE = path.join("assets", "tokens.js");

function scanFiles() {
  const out = ["stillwater.html"];
  const assetsDir = path.join(sandbox, "assets");
  if (existsSync(assetsDir)) {
    for (const file of readdirSync(assetsDir).sort()) {
      const rel = path.join("assets", file);
      if (rel === TOKEN_FILE) continue;
      const abs = path.join(sandbox, rel);
      if (!statSync(abs).isFile()) continue;
      if (!/\.(js|css)$/.test(file)) continue;
      out.push(rel);
    }
  }
  out.push(path.join("docs", "design", "reference.html"));
  return out;
}

const HEX = /#[0-9a-f]{3,8}\b/i;
const FUNC = /\b(?:rgb|rgba|hsl|hsla)\s*\(/i;
const PX = /\d+(?:\.\d+)?\s*px\b/i;

function isPureComment(line) {
  const t = line.trim();
  return t.startsWith("//") || t.startsWith("/*") || t.startsWith("*") || t.startsWith("<!--");
}

let problems = 0;
for (const rel of scanFiles()) {
  const abs = path.join(sandbox, rel);
  if (!existsSync(abs)) continue;
  const lines = readFileSync(abs, "utf8").split("\n");
  lines.forEach((line, index) => {
    if (isPureComment(line)) return;
    if (HEX.test(line) || FUNC.test(line)) {
      console.error(`check-tokens: ${rel}:${index + 1}: literal colour value (the token file is the only place colours live)`);
      problems += 1;
      return;
    }
    if (PX.test(line)) {
      console.error(`check-tokens: ${rel}:${index + 1}: literal px value (the token file is the only place values live)`);
      problems += 1;
    }
  });
}

if (problems > 0) {
  console.error(`check-tokens: ${problems} literal value(s) outside the token file`);
  process.exit(1);
}
console.log("check-tokens: ok (no literal colours or px values outside the token file)");
