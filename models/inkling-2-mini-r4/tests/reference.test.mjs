#!/usr/bin/env node
// ================================================================
// Unit tests — docs/design/reference.html (ticket #256: the dusk reference screen)
//
// The reference screen shows the opening screen at the dusk palette, plus
// the four palettes, the type scale and the spacing scale, all from the
// token file. The test extracts the page's inline <script type="module">,
// runs it with a minimal document stub and asserts what the screen shows.
// No network, no real browser.
//
// Hermetic: node + file reads only.
// Run: node tests/reference.test.mjs
// ================================================================
import { readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const pagePath = path.join(sandbox, "docs", "design", "reference.html");

let pageHtml;
let tokens;
try {
  pageHtml = readFileSync(pagePath, "utf8");
  ({ tokens } = await import(path.join(sandbox, "assets", "tokens.js")));
} catch (err) {
  console.error(`reference.test: cannot read the page or the token file: ${err.message}`);
  process.exit(1);
}

const dusk = tokens.palettes.find((p) => p.name === "dusk");
assertTokens(dusk);

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function assertTokens(p) {
  if (!p) {
    console.error("reference.test: the token file has no dusk palette");
    process.exit(1);
  }
}

// ---- minimal document stub -------------------------------------------------
function makeEl(tag) {
  return {
    tagName: tag.toLowerCase(),
    children: [],
    style: {},
    textContent: "",
    parentNode: null,
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
  };
}

// Collect only the ids the page skeleton gives us. The page is an ordered
// set of tagged elements; each gets a stub mounted in the order it appears.
const SKIP_TAGS = new Set([
  "script", "link", "meta", "br", "img", "hr", "input", "source", "path", "use",
  "circle", "rect", "line", "polyline", "polygon", "ellipse", "text", "tspan",
]);
const skeleton = [...pageHtml.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*?)>/gi)]
  .map((m) => ({
    tag: m[1].toLowerCase(),
    attrs: m[2],
    id: /\bid="([^"]+)"/i.exec(m[2])?.[1],
  }))
  .filter((t) => !SKIP_TAGS.has(t.tag) && t.id);

const byId = new Map(skeleton.map((t) => [t.id, makeEl(t.tag)]));
const documentStub = {
  getElementById(id) { return byId.get(id) ?? null; },
  createElement(tag) { return makeEl(tag); },
  body: makeEl("body"),
  documentElement: makeEl("html"),
};

// Run the page's inline <script type="module"> with the page as the base of
// the relative import: the temp file sits in the page's own folder, so
// ../../assets/tokens.js resolves to the sandbox's token file.
const inlineMatch = pageHtml.match(/<script\b[^>]*type="module"[^>]*>([\s\S]*?)<\/script>/i);
assert(inlineMatch, "reference.html holds no inline <script type=\"module\">");

const previousDocument = globalThis.document;
globalThis.document = documentStub;
const tempScript = path.join(sandbox, "docs", "design", ".reference-inline.mjs");
writeFileSync(tempScript, inlineMatch[1]);
let inlineError = null;
try {
  await import(pathToFileURL(tempScript).href);
} catch (err) {
  inlineError = err;
} finally {
  if (existsSync(tempScript)) rmSync(tempScript, { force: true });
  globalThis.document = previousDocument;
}

if (inlineError) {
  console.error(`FAIL - the page's inline module runs without errors\n       ${inlineError && inlineError.message}`);
  process.exit(1);
}
console.log("ok   - the page's inline module runs without errors");
passed += 1;

const textOf = (el) => !el ? "" : el.textContent + el.children.reduce((s, c) => s + textOf(c), "");

const openingPanel = documentStub.getElementById("opening-panel");
const openingTitle = documentStub.getElementById("opening-title");
const openingTagline = documentStub.getElementById("opening-tagline");
const sceneBand = documentStub.getElementById("scene-band");
const controlsRegion = documentStub.getElementById("controls");
const walkButton = documentStub.getElementById("walk");
const palettesSection = documentStub.getElementById("palettes");
const typeScaleSection = documentStub.getElementById("type-scale");
const spacingScaleSection = documentStub.getElementById("spacing-scale");

check("the opening screen shows the title 'Walk the valley'", () => {
  assert(openingTitle && openingTitle.textContent === "Walk the valley",
    `title text is ${JSON.stringify(openingTitle && openingTitle.textContent)}`);
});

check("the opening screen carries a controls region with WASD and mouse", () => {
  assert(controlsRegion, "the controls region is missing");
  const text = textOf(controlsRegion);
  assert(/WASD/i.test(text), `controls region does not mention WASD (has ${JSON.stringify(text)})`);
  assert(/mouse/i.test(text), `controls region does not mention the mouse (has ${JSON.stringify(text)})`);
});

check("the Walk button exists with the label 'Walk'", () => {
  assert(walkButton, "the Walk button is missing");
  assert(textOf(walkButton) === "Walk", `Walk button label is ${JSON.stringify(textOf(walkButton))}`);
});

check("the opening panel is painted with dusk-palette colours", () => {
  assert(openingPanel, "the opening panel is missing");
  assert(openingPanel.style.background === dusk.terrain,
    `panel background is ${openingPanel.style.background} (expected ${dusk.terrain})`);
  assert(String(openingPanel.style.border).includes(dusk.fog),
    `panel border is ${openingPanel.style.border} (expected a hairline of ${dusk.fog})`);
  assert(walkButton.style.background === dusk.sun,
    `Walk button background is ${walkButton.style.background} (expected ${dusk.sun})`);
  assert(openingTitle.style.color === dusk.light,
    `title colour is ${openingTitle.style.color} (expected ${dusk.light})`);
  assert(sceneBand.style.background === dusk.sky,
    `scene band is ${sceneBand.style.background} (expected the dusk sky ${dusk.sky})`);
});

check("the opening panel border reads the hairline token, not a literal", () => {
  assert(openingPanel, "the opening panel is missing");
  assert(openingPanel.style.border === `${tokens.hairline}px solid ${dusk.fog}`,
    `panel border is ${JSON.stringify(openingPanel.style.border)} (expected ${tokens.hairline}px solid ${dusk.fog})`);
});

check("the four palettes show sky, fog, water, terrain, grass, sun and light, in token order", () => {
  assert(palettesSection, "the palettes section is missing");
  const rows = palettesSection.children;
  assert(rows.length === 4, `expected 4 palette rows, saw ${rows.length}`);
  const byName = new Map(tokens.palettes.map((p) => [p.name, p]));
  const expectedNames = tokens.palettes.map((p) => p.name);
  const COLOUR_KEYS = ["sky", "fog", "water", "terrain", "grass", "sun", "light"];
  rows.forEach((row, i) => {
    const name = expectedNames[i];
    const palette = byName.get(name);
    assert(palette, `token file has no palette "${name}"`);
    const heading = row.children[0];
    assert(heading && textOf(heading).toLowerCase() === name,
      `row ${i} heading is "${heading && textOf(heading)}" (expected "${name}")`);
    const strip = row.children[1];
    assert(strip, `row "${name}" has no swatch strip`);
    const swatches = strip.children;
    assert(swatches.length === 7, `row "${name}" has ${swatches.length} swatches (expected 7)`);
    for (const key of COLOUR_KEYS) {
      const swatch = swatches.find((s) => textOf(s).toLowerCase().trim() === key);
      assert(swatch, `row "${name}" has no swatch for "${key}"`);
      const chip = swatch.children[0];
      assert(chip && chip.style.background === palette[key],
        `row "${name}" ${key} swatch is ${chip && chip.style.background} (expected ${palette[key]})`);
    }
  });
});

check("the type scale shows every token entry with its size and font family", () => {
  assert(typeScaleSection, "the type scale section is missing");
  const rows = typeScaleSection.children;
  const entries = [
    ["title", "display"],
    ["heading", "display"],
    ["body", "body"],
    ["small", "body"],
  ];
  assert(rows.length === 4, `expected 4 type rows, saw ${rows.length}`);
  rows.forEach((row, i) => {
    const [key, family] = entries[i];
    const size = tokens.typeScale[key];
    assert(size !== undefined, `tokens has no ${key} in the type scale`);
    assert(row.style.fontSize === `${size}px`,
      `row ${i} font size is ${row.style.fontSize} (expected ${size}px)`);
    assert(row.style.fontFamily === tokens.fonts[family],
      `row ${i} font family is ${row.style.fontFamily} (expected ${tokens.fonts[family]})`);
    assert(new RegExp(`\\b${size}\\b`).test(textOf(row)),
      `row ${i} text is ${JSON.stringify(textOf(row))} (expected it to name ${size})`);
  });
});

check("the spacing scale shows every token step, from smallest to largest", () => {
  assert(spacingScaleSection, "the spacing scale section is missing");
  const rows = spacingScaleSection.children;
  assert(rows.length === 8, `expected 8 spacing rows, saw ${rows.length}`);
  rows.forEach((row, i) => {
    const step = tokens.spacingScale[i];
    assert(step !== undefined, `tokens has no spacing step at index ${i}`);
    const bar = row.children[0];
    assert(bar && bar.style.width === `${step}px` && bar.style.height === `${step}px`,
      `row ${i} bar is ${bar && bar.style.width}px x ${bar && bar.style.height}px (expected ${step}px square)`);
  });
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
