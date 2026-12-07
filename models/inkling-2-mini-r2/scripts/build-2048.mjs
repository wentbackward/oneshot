#!/usr/bin/env node
// scripts/build-2048.mjs — bundles src/ui/main.ts into the committed,
// self-contained 2048.html (doctype + one <style> + one inline <script>, no
// remote references). Node stdlib + the pinned esbuild.
// The inlined bundle is escaped before it is written into the HTML
// (escapeInlineScript) so a literal "</script" or "<!--" inside the bundle
// cannot terminate the <script> element.
//
// Usage (from the sandbox folder):
//   node scripts/build-2048.mjs                      — build + write 2048.html
//   node scripts/build-2048.mjs --check              — exit 0 only if the committed 2048.html is in sync
//   node scripts/build-2048.mjs [--check] --out <path>  — target a different output
//                                                        file (tests use this for
//                                                        staleness fixtures)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const entry = path.join(root, "src", "ui", "main.ts");

// --out <path> overrides the output file (absolute or relative to the cwd).
const argv = process.argv.slice(2);
const outFlagIndex = argv.indexOf("--out");
const outValue = outFlagIndex === -1 ? undefined : argv[outFlagIndex + 1];
if (outFlagIndex !== -1 && (outValue === undefined || outValue === "" || outValue.startsWith("--"))) {
  console.error("build-2048: --out requires a path");
  process.exit(2);
}
const outFile = outFlagIndex === -1
  ? path.join(root, "2048.html")
  : path.resolve(outValue);

const CSS = `
  :root {
    --bg: #0b1220;
    --board: #141f30;
    --cell: #1c2940;
    --ink: #eef4fb;
    --dim: #8fa3bd;
    --accent: #ffd166;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; }
  body {
    background: var(--bg);
    color: var(--ink);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    display: flex; align-items: center; justify-content: center;
  }
  .boot { text-align: center; padding: 2rem 1.25rem; max-width: 34rem; }
  .kicker { font-size: 0.75rem; letter-spacing: 0.35em; text-transform: uppercase; color: var(--dim); }
  h1 { margin: 0; font-size: clamp(2.6rem, 10vw, 4.2rem); letter-spacing: 0.14em; text-indent: 0.14em; color: var(--ink); }
  #status { min-height: 1.2em; color: var(--dim); font-size: 0.95rem; }
  a.exit-link {
    display: inline-block; margin-top: 1.25rem; padding: 0.55rem 1.1rem;
    border: 1px solid var(--cell); border-radius: 8px;
    color: var(--accent); text-decoration: none; font-size: 0.9rem;
  }
`;

// Escape the bundle before it is inlined: a literal "</script" (any casing)
// would terminate the <script> element, and a literal "<!--" would send the
// HTML parser into the script-data-escaped state, where the same literal
// closes the script early. Escaping "\/"/"!" keeps every JS position valid —
// string, template, comment and regex all read the same value back.
// "-->" needs no escape: the escaped state is unreachable once "<!--" is
// neutralized, and in plain script data it is inert text.
export function escapeInlineScript(scriptText) {
  return scriptText
    .replace(/<\/script/gi, "<\\/script")
    .replace(/<!--/g, "<\\!--");
}

export function renderHtml(scriptText) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>2048</title>
<style>${CSS}</style>
</head>
<body>
  <main class="boot">
    <p class="kicker">A dark arcade cabinet · TS pipeline · scaffold</p>
    <h1>2048</h1>
    <p id="status" role="status"></p>
    <a class="exit-link" href="../../index.html">← Back to the picker</a>
  </main>
<script>
${escapeInlineScript(scriptText)}
</script>
</body>
</html>
`;
}

async function build() {
  const result = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    write: false,
    absWorkingDir: root,
    logLevel: "silent",
  });
  const js = result.outputFiles[0].text;
  return renderHtml(js);
}

// The stale message must suggest the invocation that would regenerate the
// actual target — with --out, that is the --out invocation, not the committed
// default (which would rewrite the committed 2048.html instead).
function staleMessage() {
  const suggested = outFlagIndex === -1
    ? "node scripts/build-2048.mjs"
    : `node scripts/build-2048.mjs --out ${outValue}`;
  return `build-2048: ${outFile} is stale — run \`${suggested}\` and commit the result`;
}

async function main() {
  if (argv.includes("--check")) {
    const built = await build();
    const current = existsSync(outFile) ? readFileSync(outFile, "utf8") : null;
    if (current !== built) {
      console.error(staleMessage());
      process.exit(1);
    }
    console.log(`build-2048: ${outFile} is in sync`);
  } else {
    const html = await build();
    writeFileSync(outFile, html);
    console.log(`build-2048: wrote ${outFile}`);
  }
}

// Only run the CLI when invoked directly — tests import renderHtml for the
// inlining-safety contract without triggering a build.
const isDirectRun = !!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  await main();
}
