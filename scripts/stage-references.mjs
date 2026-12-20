#!/usr/bin/env node
// stage-references.mjs — give the look critic the reference images the PRD names.
//
// Usage: node scripts/stage-references.mjs --base <dir> --out <dir>
//
//   --base  a tree that holds .devloop.json, the PRDs and design/references/
//           (the look stage passes $MULTIPI_STAGE_TRUSTED: the BASE versions,
//           so a branch cannot change its own references)
//   --out   the stage input folder ($MULTIPI_STAGE_OUT)
//
// It reads docs.prd from .devloop.json, finds the PRD's "## Reference images"
// section, and copies each image it names (from the folder the section names)
// to <out>/ref-<name>. Files listed in the folder's PLACEHOLDERS file are not
// made yet and are skipped. It always writes <out>/references.md: the section,
// the folder README, and what was copied or skipped. A PRD without the section
// gets a references.md that says so. Exit 0 in every normal case; exit 2 on bad
// arguments.

import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const IMAGE = /`([^`\s]+\.(?:jpe?g|png|webp))`/gi;
const FOLDER = /`(design\/references\/[^`\s]+?)\/?`/;

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const base = arg("--base");
const out = arg("--out");
if (!base || !out) {
  console.error("usage: stage-references.mjs --base <dir> --out <dir>");
  process.exit(2);
}

function write(lines) {
  writeFileSync(path.join(out, "references.md"), lines.join("\n") + "\n");
}

function none(reason) {
  write([
    "# Reference images",
    "",
    `None: ${reason}.`,
    "",
    "Score `matches-references` 1 and say \"no reference images\". Judge the other items from the pictures alone.",
  ]);
  console.log(`stage-references: none (${reason})`);
  process.exit(0);
}

let prdName;
try {
  prdName = JSON.parse(readFileSync(path.join(base, ".devloop.json"), "utf8"))?.docs?.prd;
} catch {
  none("no readable .devloop.json in the base");
}
if (!prdName || /\{\{/.test(prdName)) none("docs.prd is not set to a plain file name");
const prdPath = path.join(base, prdName);
if (!existsSync(prdPath)) none(`the PRD ${prdName} is not in the base`);

const prd = readFileSync(prdPath, "utf8");
const m = prd.match(/^##+\s+[^\n]*Reference images[^\n]*\n([\s\S]*?)(?=^##?\s|(?![\s\S]))/m);
if (!m) none(`${prdName} has no "Reference images" section`);
const section = m[1].trim();

const folderMatch = section.match(FOLDER);
if (!folderMatch) none(`the "Reference images" section of ${prdName} names no design/references/ folder`);
const folder = folderMatch[1];
const folderAbs = path.join(base, folder);

const placeholdersFile = path.join(folderAbs, "PLACEHOLDERS");
const placeholders = new Set(
  existsSync(placeholdersFile)
    ? readFileSync(placeholdersFile, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))
    : [],
);

const names = [...new Set([...section.matchAll(IMAGE)].map((x) => path.basename(x[1])))];
const copied = [], skipped = [], missing = [];
for (const name of names) {
  if (placeholders.has(name)) { skipped.push(name); continue; }
  const src = path.join(folderAbs, name);
  if (!existsSync(src)) { missing.push(name); continue; }
  copyFileSync(src, path.join(out, `ref-${name}`));
  copied.push(name);
}

const readmePath = path.join(folderAbs, "README.md");
const lines = [
  "# Reference images",
  "",
  `PRD: \`${prdName}\`. Folder: \`${folder}\`.`,
  "",
  "Each image below is in this folder with the prefix `ref-` (for example `ref-target-dusk.jpg`).",
  "",
  `- Copied: ${copied.length ? copied.map((n) => "`ref-" + n + "`").join(", ") : "none"}`,
  `- Not made yet (placeholders; ignore them): ${skipped.length ? skipped.join(", ") : "none"}`,
  `- Named but missing: ${missing.length ? missing.join(", ") : "none"}`,
  "",
];
if (!copied.length) {
  lines.push("No reference image is ready. Score `matches-references` 1 and say \"no reference images ready\".", "");
}
lines.push("## The PRD's section", "", section, "");
if (existsSync(readmePath)) lines.push("## The folder README", "", readFileSync(readmePath, "utf8").trim(), "");
write(lines);
console.log(`stage-references: ${copied.length} copied, ${skipped.length} placeholders, ${missing.length} missing`);
