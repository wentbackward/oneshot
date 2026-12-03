#!/usr/bin/env node
// check-external-refs.mjs — engineering guard for remote dependencies.
//
// Models may load libraries from a CDN (see root AGENTS.md, "Freedom of
// means"). What they may not do is load them carelessly. For every
// .html under the current folder (a sandbox; node_modules skipped), this
// check fails on:
//
//   1. a remote URL (http/https or protocol-relative) in <script src>,
//      <link href>, an ES `import ... from "..."`, `import("...")` or an
//      import map, that does not pin an exact version (x.y.z) — "latest"
//      or a bare major silently changes the product under you;
//   2. a remote <script src> or <link href> without an `integrity=`
//      (Subresource Integrity) hash — without it, a compromised CDN can
//      serve any code to your visitors.
//
// Plain hyperlinks (<a href>) are not dependencies and are ignored.
// Usage (from a sandbox folder):  node ../../scripts/check-external-refs.mjs [file.html ...]
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const REMOTE = /^(?:https?:)?\/\//i;
const PINNED = /(?:@|\/|-|v)\d+\.\d+\.\d+(?:[-.+][\w.]+)?(?=[/?#"']|$)/;

// Default: every .html under the current folder (skips node_modules and dot folders).
function htmlUnder(dir) {
  return readdirSync(dir).sort().flatMap((name) => {
    if (name.startsWith(".") || name === "node_modules") return [];
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return htmlUnder(full);
    return name.endsWith(".html") ? [full] : [];
  });
}
const files = process.argv.slice(2).length ? process.argv.slice(2) : htmlUnder(".");

const problems = [];
for (const file of files) {
  const html = readFileSync(file, "utf8");

  // <script src> and <link href>: pinned version + SRI integrity.
  for (const m of html.matchAll(/<(script|link)\b[^>]*>/gi)) {
    const tag = m[0];
    const url = /\b(?:src|href)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (!url || !REMOTE.test(url)) continue;
    if (!PINNED.test(url)) problems.push(`${file}: <${m[1]}> ${url} — pin an exact version (x.y.z)`);
    if (!/\bintegrity\s*=\s*["']sha(256|384|512)-/i.test(tag))
      problems.push(`${file}: <${m[1]}> ${url} — add an integrity="sha384-..." hash (SRI) and crossorigin="anonymous"`);
  }

  // ES module imports and import-map entries: pinned version.
  const moduleUrls = [
    ...html.matchAll(/\bimport\s*(?:[^"'()]*?\bfrom\s*)?["']([^"']+)["']/g),
    ...html.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g),
  ].map((m) => m[1]);
  for (const map of html.matchAll(/<script\b[^>]*type\s*=\s*["']importmap["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    moduleUrls.push(...[...map[1].matchAll(/["']((?:https?:)?\/\/[^"']+)["']/g)].map((m) => m[1]));
  }
  for (const url of moduleUrls) {
    if (REMOTE.test(url) && !PINNED.test(url)) problems.push(`${file}: import ${url} — pin an exact version (x.y.z)`);
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`check-external-refs: ${files.length} file(s) ok`);
