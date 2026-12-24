#!/usr/bin/env node
// check-tokens.mjs — no raw colour literals in the product tree (ticket
// #279, dev-method extra). Every colour must come from the one token file,
// stillwater/src/design/tokens.js.
//
// Usage (from anywhere):  node scripts/check-tokens.mjs [root]
//   root defaults to ".". The scanned set is every .html, .css, .js and
//   .mjs file under <root>/stillwater/, each path normalised relative to
//   <root>. A file fails when it contains a hex literal (# followed by 3,
//   4, 6 or 8 hex digits) or an rgb( / hsl( literal (case-insensitive,
//   including the a-variants). The colour-function alternatives sit behind a
//   word boundary (fix round 3 SHOULD I), so a method call such as
//   color.setHSL(...) is not mistaken for an `hsl(` literal — the alias
//   workaround the false positive taught is retired with it.
//
// Exclusions by normalised path: a file ending stillwater/src/design/
// tokens.js (the one exception — the token file owns the literals) and any
// file whose path contains /vendor/.
//
// A missing <root> prints "nothing to scan" and exits 0.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.argv[2] ?? ".";
if (!existsSync(root)) {
  console.log("nothing to scan");
  process.exit(0);
}

const tree = path.join(root, "stillwater");
if (!existsSync(tree)) process.exit(0); // no product tree yet

const EXT = new Set([".html", ".css", ".js", ".mjs"]);
const TOKEN_FILE = "stillwater/src/design/tokens.js";
const BAD = /#[0-9a-fA-F]{3,8}|\brgba?\(|\bhsla?\(/i;

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (EXT.has(path.extname(entry.name))) out.push(full);
  }
  return out;
}

const problems = [];
let scanned = 0;
for (const file of walk(tree)) {
  const rel = path.relative(root, file).split(path.sep).join("/");
  if (rel === TOKEN_FILE) continue; // the one exception
  if (rel.includes("/vendor/")) continue;
  scanned += 1;
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, i) => {
    const m = BAD.exec(line);
    if (m) problems.push(`${rel}:${i + 1}: ${JSON.stringify(m[0])} — colour literal; read the token file instead`);
  });
}

if (problems.length > 0) {
  console.error(`check-tokens: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`check-tokens: ok (${scanned} file(s) scanned)`);