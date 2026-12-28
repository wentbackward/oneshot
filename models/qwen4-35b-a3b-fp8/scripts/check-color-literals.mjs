#!/usr/bin/env node
// check-color-literals.mjs — the token file is the only source of colour.
//
// design/tokens.md "The check": let the sandbox gate fail when a colour is
// written outside the token file. This script fails when #rgb, #rrggbb,
// rgb( or hsl( appears in mineworld/ or tools/ outside the token file
// mineworld/style/tokens.css. Text extensions scanned: .html, .css, .js,
// .mjs (the same set scripts/check-design.mjs uses).
//
// Usage (from a sandbox folder):  node scripts/check-color-literals.mjs
//
// Note: "#" plus 3 or 6 hex digits is a trigger even when it means a
// ticket number (#303 is a valid #rgb). Write ticket numbers without the
// "#" inside mineworld/ and tools/.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const SCAN_DIRS = ["mineworld", "tools"];
const TOKEN_FILE = "mineworld/style/tokens.css";
const TEXT_EXT = new Set([".html", ".css", ".js", ".mjs"]);
const LITERALS = [
  [/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g, "hex colour"],
  [/\brgba?\(/g, "rgb()/rgba()"],
  [/\bhsla?\(/g, "hsl()/hsla()"],
];

function filesUnder(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        return entry.name.startsWith(".") || entry.name === "node_modules" ? [] : filesUnder(full);
      }
      return TEXT_EXT.has(path.extname(entry.name)) ? [full] : [];
    });
}

const problems = [];
let scanned = 0;
for (const dir of SCAN_DIRS) {
  for (const file of filesUnder(dir)) {
    const rel = path.relative(process.cwd(), file).split(path.sep).join("/");
    if (rel === TOKEN_FILE) continue; // the token file defines the colours
    scanned += 1;
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      for (const [re, what] of LITERALS) {
        re.lastIndex = 0;
        const m = re.exec(line);
        if (m) problems.push(`${rel}:${i + 1}: ${m[0]} — ${what}, outside ${TOKEN_FILE}`);
      }
    });
  }
}

if (problems.length > 0) {
  console.error(`check-color-literals: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  - ${p}`);
  console.error(`Design values live in one place: ${TOKEN_FILE} (STANDARDS.md §2).`);
  process.exit(1);
}
console.log(`check-color-literals: ok (${scanned} file(s) scanned)`);