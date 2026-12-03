#!/usr/bin/env node
// build-hub.mjs — generate the root index.html: the model picker.
//
// Every sandbox models/<slug>/ with a model.json is one card. The card
// lists everything that model has produced: each top-level *.html in
// its sandbox (index.html excepted — that is the model's own hub, which
// the card title links to). A product's label is its <title>.
//
// model.json: { "name": "...", "slug": "<folder name>", "notes": "...",
//               "accent": "#rrggbb" (optional),
//               "ship": ["app-folder/", ...] (optional) }
//
// "ship" lists sandbox folders that deploy whole (multi-file apps). Every
// file in them ships; a shipped folder with an index.html is also listed
// on the card as a product.
//
// --list-shipped prints every shipped path (repo-relative), one per line;
// scripts/package-oneshot.sh uses it, so the picker and the package agree.
//
// The output is static HTML + CSS, no JS (the hub gate forbids <script>).
//
// Usage:  node scripts/build-hub.mjs           # write index.html
//         node scripts/build-hub.mjs --check   # exit 1 if index.html is stale
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const MODELS_DIR = path.join(ROOT, "models");
const OUT = path.join(ROOT, "index.html");
const DEFAULT_ACCENT = "#9fb4c7";
const HEX = /^#[0-9a-fA-F]{6}$/;

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ============ Discovery ============
// Every file under dir (recursively, dotfiles skipped), relative to dir, sorted.
function walk(dir, prefix = "") {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith(".")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full, `${prefix}${name}/`));
    else out.push(prefix + name);
  }
  return out;
}

function shipFolders(slug, meta, dir) {
  const ship = meta.ship ?? [];
  if (!Array.isArray(ship)) throw new Error(`models/${slug}/model.json: "ship" must be an array of folders`);
  return ship.map((raw) => {
    const folder = String(raw).replace(/\/+$/, "");
    if (!folder || folder.startsWith("/") || folder.split("/").some((part) => part === ".." || part === "." || part === ""))
      throw new Error(`models/${slug}/model.json: ship entry "${raw}" must be a plain relative folder`);
    if (!existsSync(path.join(dir, folder)) || !statSync(path.join(dir, folder)).isDirectory())
      throw new Error(`models/${slug}/model.json: ship folder "${raw}" does not exist`);
    return folder;
  });
}

function titleOf(file) {
  const m = /<title>([\s\S]*?)<\/title>/i.exec(readFileSync(file, "utf8"));
  return m ? m[1].trim() : null; // already HTML text: keep entities as written
}

export function loadModels() {
  if (!existsSync(MODELS_DIR)) return [];
  const models = [];
  for (const slug of readdirSync(MODELS_DIR).sort()) {
    const card = path.join(MODELS_DIR, slug, "model.json");
    if (!existsSync(card)) continue;
    const meta = JSON.parse(readFileSync(card, "utf8"));
    if (meta.slug !== slug) throw new Error(`models/${slug}/model.json: slug "${meta.slug}" must equal the folder name`);
    if (!meta.name) throw new Error(`models/${slug}/model.json: "name" is required`);
    const dir = path.join(MODELS_DIR, slug);
    const topHtml = readdirSync(dir).filter((f) => f.endsWith(".html")).sort();
    const folders = shipFolders(slug, meta, dir);
    const entries = [
      ...topHtml.filter((f) => f !== "index.html"),
      ...folders.filter((f) => existsSync(path.join(dir, f, "index.html"))).map((f) => `${f}/index.html`),
    ];
    const products = entries.map((f) => ({ file: f, title: titleOf(path.join(dir, f)) || esc(f) }));
    const shipped = [...topHtml, ...folders.flatMap((f) => walk(path.join(dir, f), `${f}/`))]
      .map((f) => `models/${slug}/${f}`);
    models.push({
      slug,
      name: meta.name,
      notes: meta.notes || "",
      accent: HEX.test(meta.accent || "") ? meta.accent : DEFAULT_ACCENT,
      hasHub: existsSync(path.join(dir, "index.html")),
      products,
      shipped,
    });
  }
  return models;
}

// ============ Render ============
function renderCard(m, i) {
  const base = `models/${encodeURI(m.slug)}/`;
  const num = String(i + 1).padStart(2, "0");
  const head = m.hasHub
    ? `<a class="hub" href="${base}index.html"><h2>${esc(m.name)}</h2></a>`
    : `<h2>${esc(m.name)}</h2>`;
  const list = m.products.length
    ? `<ul class="builds">\n${m.products
        .map((p) => `          <li><a href="${base}${p.file.split("/").map(encodeURIComponent).join("/")}">${p.title} <span class="file">${esc(p.file)}</span></a></li>`)
        .join("\n")}\n        </ul>`
    : `<p class="empty">no builds yet</p>`;
  return `      <section class="card" style="--accent: ${m.accent}" aria-label="${esc(m.name)}">
        <span class="num">${num} &middot; ${m.products.length} BUILD${m.products.length === 1 ? "" : "S"}</span>
        ${head}
        ${m.notes ? `<p class="notes">${esc(m.notes)}</p>` : ""}
        ${list}
      </section>`;
}

export function render(models) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>One-Shot</title>
<!-- GENERATED by scripts/build-hub.mjs from models/*/model.json — do not edit by hand. -->
<style>
  /* ============ Retro arcade shell ============ */
  :root { --bg: #05070f; --panel: #0b0f14; --ink: #9fb4c7; --dim: #5a6b7d; }
  html, body { margin: 0; padding: 0; height: 100%; background: var(--bg); color: var(--ink); font-family: monospace; }
  body::before {
    content: ""; position: fixed; inset: 0; pointer-events: none;
    background-image:
      radial-gradient(1px 1px at 25% 35%, rgba(159, 180, 199, 0.5), transparent 55%),
      radial-gradient(1px 1px at 70% 15%, rgba(159, 180, 199, 0.35), transparent 55%),
      radial-gradient(1.5px 1.5px at 45% 75%, rgba(159, 180, 199, 0.3), transparent 55%);
    background-size: 420px 420px, 560px 560px, 340px 340px;
  }
  .wrap { position: relative; min-height: 100%; display: flex; flex-direction: column; align-items: center;
    justify-content: center; gap: 2.5rem; padding: 3rem 1.25rem; box-sizing: border-box; }

  /* ============ Marquee ============ */
  .marquee { text-align: center; }
  .marquee h1 { margin: 0; font-size: clamp(2.4rem, 7vw, 4.2rem); letter-spacing: 0.42em; text-indent: 0.42em;
    color: #e8f2fb; text-shadow: 0 0 18px rgba(92, 242, 176, 0.45), 0 0 2px rgba(232, 242, 251, 0.8); }
  .marquee .sub { margin-top: 0.9rem; font-size: 0.78rem; letter-spacing: 0.3em; text-transform: uppercase; color: var(--dim); }

  /* ============ Model cards ============ */
  .models { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 440px));
    justify-content: center; gap: 1.4rem; width: min(1400px, 100%); }
  .card { display: flex; flex-direction: column; gap: 0.8rem; padding: 1.4rem 1.3rem 1.2rem; background: var(--panel);
    border: 1px solid #1c2430; border-radius: 10px; transition: border-color 120ms ease, box-shadow 120ms ease; }
  .card:hover, .card:focus-within { border-color: var(--accent); box-shadow: 0 8px 30px -12px var(--accent); }
  .card .num { font-size: 0.68rem; letter-spacing: 0.3em; color: var(--dim); }
  .card h2 { margin: 0; font-size: 1.35rem; letter-spacing: 0.12em; color: var(--accent); }
  .card a.hub { text-decoration: none; }
  .card a.hub h2::after { content: " \\25BA"; font-size: 0.8em; color: var(--dim); }
  .card a.hub:hover h2::after, .card a.hub:focus-visible h2::after { color: var(--accent); }
  .card .notes, .card .empty { margin: 0; font-size: 0.82rem; line-height: 1.55; }
  .card .empty { color: var(--dim); font-style: italic; }
  .builds { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 0.35rem; }
  .builds a { display: flex; justify-content: space-between; gap: 1rem; padding: 0.45rem 0.6rem; border-radius: 6px;
    color: var(--ink); text-decoration: none; background: rgba(159, 180, 199, 0.04); }
  .builds a:hover, .builds a:focus-visible { color: #05070f; background: var(--accent); outline: none; }
  .builds .file { color: var(--dim); }
  .builds a:hover .file, .builds a:focus-visible .file { color: inherit; }

  /* ============ Footer ============ */
  .footer { text-align: center; line-height: 2; font-size: 0.68rem; letter-spacing: 0.22em; color: var(--dim); }
  .footer a { color: var(--dim); text-decoration: none; }
  .footer a:hover, .footer a:focus-visible { color: #e8f2fb; outline: none; }
  .footer .go { color: #fbbf24; }
  @media (prefers-reduced-motion: reduce) { .card { transition: none; } }
</style>
</head>
<body>
  <div class="wrap">
    <header class="marquee">
      <h1>ONE-SHOT</h1>
      <div class="sub">dev-loop build hall &middot; choose a model</div>
    </header>

    <main class="models" aria-label="Models">
${models.map(renderCard).join("\n")}
    </main>

    <footer class="footer">
      <a href="about.html">ABOUT ONE-SHOT &middot; CREDITS <span class="go">&#9658;</span></a><br>
      same PRDs, different local models &mdash; compare what each one built
    </footer>
  </div>
</body>
</html>
`;
}

// ============ Main ============
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--list-shipped")) {
    for (const f of ["index.html", "about.html", ...loadModels().flatMap((m) => m.shipped)]) console.log(f);
    process.exit(0);
  }
  const html = render(loadModels());
  if (process.argv.includes("--check")) {
    const current = existsSync(OUT) ? readFileSync(OUT, "utf8") : "";
    if (current !== html) {
      console.error("build-hub: index.html is stale — run: node scripts/build-hub.mjs");
      process.exit(1);
    }
    console.log("build-hub: index.html is fresh");
  } else {
    writeFileSync(OUT, html);
    console.log(`build-hub: wrote index.html (${loadModels().length} models)`);
  }
}
