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
// Pure comment lines are skipped, and only comment lines that are real
// comments for the file's own syntax: // and /* */ in .js, /* */ in .css,
// <!-- --> in .html outside <script> (which uses JS comment rules).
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

// Pure comment lines per region: only lines whose syntax is a real comment
// are skipped, so a one-line CSS universal selector ("* { ... }") or any
// "//"-ish line in a .css/.html file is never skipped. In .html the
// <script> block is JS, so it gets JS comment rules.
function commentLines(rel, lines) {
  const ext = path.extname(rel).toLowerCase();
  const isHtml = ext === ".html" || ext === ".htm";
  const isJs = ext === ".js" || ext === ".mjs" || ext === ".cjs";
  const tagRe = /(<script\b[^>]*>|<\/script\s*>)/i;

  let inScript = false;  // HTML only: inside <script> ... </script>
  let inBlock = false;   // inside a block comment (of whichever region is live)

  return lines.map((line) => {
    let comment = true;
    const parts = isHtml
      ? line.split(tagRe).filter((p) => p.length > 0)
      : [line];
    for (const part of parts) {
      if (isHtml && tagRe.test(part)) {
        inScript = /^<script/i.test(part);
        continue;
      }
      const jsRegion = isHtml ? inScript : isJs;
      const cssRegion = !isHtml && path.extname(rel).toLowerCase() === ".css";
      const blockStart = jsRegion || cssRegion ? "/*" : "<!--";
      const blockEnd = jsRegion || cssRegion ? "*/" : "-->";
      const lineComment = jsRegion ? "//" : null;
      const t = part.trim();
      if (inBlock) {
        if (t.includes(blockEnd)) inBlock = false;
        continue;
      }
      if (lineComment && t.startsWith(lineComment)) continue;
      if (t.startsWith(blockStart)) {
        if (!t.includes(blockEnd)) inBlock = true;
        continue;
      }
      comment = false;
      break;
    }
    return comment;
  });
}

let problems = 0;
for (const rel of scanFiles()) {
  const abs = path.join(sandbox, rel);
  if (!existsSync(abs)) continue;
  const lines = readFileSync(abs, "utf8").split("\n");
  const skipped = commentLines(rel, lines);
  lines.forEach((line, index) => {
    if (skipped[index]) return;
    if (HEX.test(line) || FUNC.test(line)) {
      console.error(`check-tokens: ${rel}:${index + 1}: literal colour value (the token file is the only place colours live)`);
      problems += 1;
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
