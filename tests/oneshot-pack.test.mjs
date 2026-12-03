#!/usr/bin/env node
// ================================================================
// Unit tests — the deployable one-shot package (hub + packager)
//
// The served tree is the picker (index.html), about.html and each
// model sandbox's top-level .html files (models/<slug>/*.html).
// scripts/package-oneshot.sh copies them to dist/oneshot/ and zips
// them under a single `oneshot/` folder so the demo can be dropped
// into any static host at any mount depth.
//
// Criteria covered:
//  1. The picker is a self-contained page: valid doctype, no <script>,
//     no external references, and it links EVERY sandbox product by
//     a relative href (models/<slug>/<file>.html).
//  2. In a sandbox that has its own hub, every product links back to
//     that hub (relative `index.html`) and the hub links back to the
//     picker (`../../index.html`).
//  3. The packager runs green: it emits dist/oneshot.zip whose
//     members are EXACTLY the picker, about.html and every sandbox's
//     top-level .html, each byte-identical to the repo copy.
//  4. The archive is deterministic: two consecutive builds produce
//     byte-identical zips (pinned ZipInfo timestamps).
//  5. The about page (about.html) joins the deployable surface: same
//     self-contained contract as the hub, a back link to index.html,
//     the hub links it, and the packer carries it.
//
// Hermetic: no network, no wall clock; the only external process is
// python3 (std-lib zipfile), which the packager itself depends on.
// Run: node tests/oneshot-pack.test.mjs
// ================================================================
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(path.join(root, p), "utf8");
const sha = (buf) => createHash("sha256").update(buf).digest("hex");

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok   - ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL - ${name}\n       ${err.message}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
// Read the zip back via python3 (node has no built-in zip reader):
// returns [{ name, sha }] for every member.
function zipManifest(zipPath) {
  const py = `
import sys, zipfile, hashlib
zf = zipfile.ZipFile(sys.argv[1])
for i in sorted(zf.infolist(), key=lambda i: i.filename):
    print(i.filename, hashlib.sha256(zf.read(i.filename)).hexdigest())
`;
  const out = execFileSync("python3", ["-c", py, zipPath], { encoding: "utf8" });
  return out.trim().split("\n").map((ln) => {
    const [name, hex] = ln.split(" ");
    return { name, sha: hex };
  });
}

// Every sandbox (a models/<slug>/ with a model.json), its top-level .html
// files and the files of the folders its model.json "ship" array names.
const walk = (dir, pre = "") => readdirSync(dir).sort().filter((n) => !n.startsWith(".")).flatMap((n) =>
  statSync(path.join(dir, n)).isDirectory() ? walk(path.join(dir, n), `${pre}${n}/`) : [pre + n]);
const SANDBOXES = readdirSync(path.join(root, "models"))
  .filter((slug) => existsSync(path.join(root, "models", slug, "model.json")))
  .sort()
  .map((slug) => {
    const dir = path.join(root, "models", slug);
    const top = readdirSync(dir).filter((f) => f.endsWith(".html")).sort();
    const ship = (JSON.parse(read(`models/${slug}/model.json`)).ship || []).map((f) => f.replace(/\/+$/, ""));
    const shipFiles = ship.flatMap((f) => walk(path.join(dir, f), `${f}/`));
    return { slug, html: [...top, ...shipFiles], products: [
      ...top.filter((f) => f !== "index.html"),
      ...ship.filter((f) => existsSync(path.join(dir, f, "index.html"))).map((f) => `${f}/index.html`),
    ], hasHub: top.includes("index.html"), top };
  });
const SHIPPED = ["index.html", "about.html",
  ...SANDBOXES.flatMap((s) => s.html.map((f) => `models/${s.slug}/${f}`))];

// ================================================================
// 1. The hub: self-contained, links both games relatively
// ================================================================
check("hub: doctype, pure-CSS (no <script>), zero external references", () => {
  const idx = read("index.html");
  assert(/^<!doctype html>/i.test(idx.trim()), "index.html must start with a doctype");
  assert(!/<script[\s>]/i.test(idx), "the hub must not contain any <script> — pure CSS, no JS to break");
  const ext = idx.match(/(?:src|href)\s*=\s*["'][^"']*["']/gi) || [];
  for (const ref of ext) {
    const url = /["']([^"']+)["']/.exec(ref)[1];
    assert(!/^(?:https?:)?\/\//i.test(url) && !url.startsWith("//"),
      `external reference found in the hub: ${url}`);
    assert(!/\.(css|js|png|jpg|svg|woff2?)(["'#]|$)/i.test(url),
      `asset reference found in the hub: ${url} — the hub must be one self-contained file`);
  }
});

check("hub: links EVERY sandbox product by a relative href (works at any mount depth)", () => {
  const idx = read("index.html");
  assert(SANDBOXES.length > 0, "at least one model sandbox must exist");
  for (const sb of SANDBOXES) {
    for (const f of sb.products) {
      assert(idx.includes(`href="models/${sb.slug}/${f}"`), `picker must link models/${sb.slug}/${f}`);
    }
  }
});

check("hub: links the about page with a bare relative href", () => {
  const idx = read("index.html");
  assert(/href=["']about\.html["']/.test(idx),
    "hub must link about.html with a bare relative href");
});

// ================================================================
// 5. The about page: static, self-contained, credits the models
// ================================================================
check("about: doctype, pure-CSS (no <script>), and its only reference is the hub back link", () => {
  const about = read("about.html");
  assert(/^<!doctype html>/i.test(about.trim()), "about.html must start with a doctype");
  assert(!/<script[\s>]/i.test(about),
    "about.html must not contain any <script> — a static page, no JS to break");
  const refs = about.match(/(?:src|href)\s*=\s*["'][^"']*["']/gi) || [];
  for (const ref of refs) {
    const url = /["']([^"']+)["']/.exec(ref)[1];
    assert(url === "index.html",
      `about.html may carry no src=/href= except the back link to index.html, found: ${url}`);
  }
});

check("about: links back to the hub with a relative index.html href", () => {
  const about = read("about.html");
  assert(/href=["']index\.html["']/.test(about),
    "about.html must carry the back link to index.html");
});

check("about: states the purpose and the site-wide credits (asset-forge, MiniMax-H3), not per-model ones", () => {
  const about = read("about.html");
  assert(/autonomous AI dev loop/i.test(about), "about.html must state the autonomous AI dev loop purpose");
  assert(/non-technical product owner/i.test(about), "the purpose must name the non-technical product owner");
  assert(/asset-forge/i.test(about), "credits must name the shared asset-forge skill");
  assert(about.includes("MiniMax-H3") && about.includes("MiniMax Community"),
    "credits must attribute MiniMax-H3-Image under the MiniMax Community License");
  for (const slug of SANDBOXES.map((x) => x.slug)) {
    assert(!about.includes(slug), `about.html is site-wide: it must not name the ${slug} sandbox`);
  }
});

// ================================================================
// 2. Back links: inert relative markup in every game
// ================================================================
for (const sb of SANDBOXES.filter((x) => x.hasHub)) {
  check(`models/${sb.slug}/index.html: links back to the picker with ../../index.html`, () => {
    assert(/href=["']\.\.\/\.\.\/index\.html["']/.test(read(`models/${sb.slug}/index.html`)),
      `models/${sb.slug}/index.html must link back to ../../index.html`);
  });
  for (const game of sb.top.filter((f) => f !== "index.html")) {
    check(`models/${sb.slug}/${game}: links back to its hub with a relative index.html href`, () => {
      assert(/href=["']index\.html["']/.test(read(`models/${sb.slug}/${game}`)),
        `models/${sb.slug}/${game} must carry the back link to index.html`);
    });
  }
}

// ================================================================
// 3+4. The packager: exact members, byte-identical content, deterministic
// ================================================================
function buildZip() {
  execFileSync("bash", [path.join(root, "scripts/package-oneshot.sh")], { encoding: "utf8" });
  const zipPath = path.join(root, "dist", "oneshot.zip");
  assert(existsSync(zipPath), "dist/oneshot.zip must exist after running the packager");
  return zipPath;
}

check("packager: zip members are EXACTLY the picker, about.html and every sandbox .html, byte-identical to the repo", () => {
  const zipPath = buildZip();
  const manifest = zipManifest(zipPath);
  const expected = [...SHIPPED].sort().map((g) => "oneshot/" + g);
  const got = manifest.map((m) => m.name);
  assert(JSON.stringify(got) === JSON.stringify(expected),
    `zip members must be exactly ${expected.join(", ")} in that order, got [${got.join(", ")}]`);
  for (const m of manifest) {
    const repoFile = read(m.name.replace(/^oneshot\//, ""));
    assert(sha(repoFile) === m.sha,
      `${m.name} in the zip must be byte-identical to the repo copy`);
  }
});

check("packager: deterministic — two consecutive builds are byte-identical", () => {
  const zipPath = buildZip();
  const first = sha(readFileSync(zipPath));
  buildZip();
  const second = sha(readFileSync(zipPath));
  assert(first === second,
    `consecutive builds must produce identical archives, got ${first.slice(0, 12)} vs ${second.slice(0, 12)}`);
});

check("packager: dist/oneshot/ (the tree the Dockerfile copies) holds exactly the shipped files", () => {
  buildZip();
  for (const f of SHIPPED) {
    assert(sha(readFileSync(path.join(root, "dist/oneshot", f))) === sha(readFileSync(path.join(root, f))),
      `dist/oneshot/${f} must be byte-identical to the repo copy`);
  }
  const extra = execFileSync("find", [path.join(root, "dist/oneshot"), "-type", "f"], { encoding: "utf8" })
    .trim().split("\n").length;
  assert(extra === SHIPPED.length, `dist/oneshot/ must hold ${SHIPPED.length} files, found ${extra}`);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
