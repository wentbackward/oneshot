// design-foundation.test.mjs — ticket #303: the token system and styleguide.
//
// One test per acceptance criterion of the ticket, plus the edge cases of
// the colour-literal gate script. Hermetic: no network, no browser, nothing
// downloaded. Run from anywhere:  node tests/design-foundation.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

const SANDBOX = path.resolve(import.meta.dirname, "..");
const DESIGN_DOC = path.join(SANDBOX, "docs", "design", "mineworld.md");
const TOKENS_FILE = path.join(SANDBOX, "mineworld", "style", "tokens.css");
const STYLEGUIDE = path.join(SANDBOX, "tools", "styleguide.html");
const COLOR_SCRIPT = path.join(SANDBOX, "scripts", "check-color-literals.mjs");
const CHECKS_JSON = path.join(SANDBOX, "checks.json");

// The direction text the ticket commits verbatim (one entry per line).
const DIRECTION_LINES = [
  "Warm daylight voxel world. Calm, crisp, \"Minecraft-like but more refined\" (the",
  "prompt in `design/references/mineworld/README.md`). Cubic hills of grass, dirt",
  "and stone under a soft blue sky. A low warm sun from the side. Distant hills",
  "fade into sky-coloured haze. Every block face carries a small pixel texture",
  "drawn in code. Soft corner shading where blocks meet.",
  "",
  "Interface: dark blue-tinted panels float over the world. Square 2 px corners.",
  "One warm amber accent marks the selected hotbar slot, the focus ring and the",
  "primary button. Off-white text, never pure white. One monospace family for",
  "title, HUD and buttons gives the blocky character. Body text sits at 16 px in",
  "the same family.",
  "",
  "- Tokens: `mineworld/style/tokens.css` — every colour, type size, spacing",
  "  step, corner radius, duration, easing and sound level is a named CSS custom",
  "  property here. Script code reads the scene colours from the same file.",
  "- Surfaces: background `#141b26`, panel `#1b2432`, raised `#232f42`.",
  "- Text: normal `#e9eef5`, quiet `#a7b4c4`. Accent `#f5a83c`. Aim outline",
  "  `#fff3d6` with a dark backing `#221a12`.",
  "- Scene: sky `#87b5e0`, horizon and fog `#cfe0ee`, sun `#ffe3b3`, fill",
  "  `#bcd0e4`. Grass `#5f8f3e`, dirt `#7a5a3d`, stone `#8b8b90`.",
  "- Type scale 14, 16, 20, 25, 31 px. Weights 400 and 700.",
  "- Spacing steps 4, 8, 12, 16, 24, 32, 48, 64 px. Corner radii 2 px and 6 px.",
  "- Motion: 100, 200 and 400 ms durations, one ease-out cubic curve.",
  "  `prefers-reduced-motion` removes menu slide and fade.",
  "- Sound: master level 0.8, effects 1.0. Cues are short dry clicks and thuds",
  "  synthesised in code.",
  "",
  "Contrast pairs, checked by `scripts/check-design.mjs`:",
  "",
  "- contrast: #e9eef5 on #1b2432",
  "- contrast: #a7b4c4 on #1b2432",
  "- contrast: #f5a83c on #141b26 (large)",
];
const DIRECTION_TEXT = DIRECTION_LINES.join("\n") + "\n";

// The colour the direction names, as the tokens must define them.
const EXPECTED_COLOURS = {
  "--color-bg": "#141b26",
  "--color-panel": "#1b2432",
  "--color-raised": "#232f42",
  "--color-text": "#e9eef5",
  "--color-text-quiet": "#a7b4c4",
  "--color-accent": "#f5a83c",
  "--color-aim": "#fff3d6",
  "--color-aim-backing": "#221a12",
  "--color-sky": "#87b5e0",
  "--color-haze": "#cfe0ee",
  "--color-sun": "#ffe3b3",
  "--color-fill": "#bcd0e4",
  "--color-grass": "#5f8f3e",
  "--color-dirt": "#7a5a3d",
  "--color-stone": "#8b8b90",
};

// Type, space, shape, motion and sound tokens the direction names.
const EXPECTED_OTHER_TOKENS = {
  "--text-sm": "14px",
  "--text-base": "16px",
  "--text-md": "20px",
  "--text-lg": "25px",
  "--text-xl": "31px",
  "--font-weight-regular": "400",
  "--font-weight-bold": "700",
  "--space-1": "4px",
  "--space-2": "8px",
  "--space-3": "12px",
  "--space-4": "16px",
  "--space-5": "24px",
  "--space-6": "32px",
  "--space-7": "48px",
  "--space-8": "64px",
  "--radius-sm": "2px",
  "--radius-md": "6px",
  "--border-width": "2px",
  "--duration-fast": "100ms",
  "--duration-normal": "200ms",
  "--duration-slow": "400ms",
  "--sound-master": "0.8",
  "--sound-effects": "1.0",
};

function readTokens() {
  assert.ok(existsSync(TOKENS_FILE), `${path.relative(SANDBOX, TOKENS_FILE)} does not exist`);
  const css = readFileSync(TOKENS_FILE, "utf8");
  const tokens = new Map();
  for (const [, name, value] of css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;}]+);?/g)) {
    tokens.set(name, (tokens.get(name) ?? []).concat(value.trim()));
  }
  return { css, tokens };
}

function wcagRatio(fg, bg) {
  const channel = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = (hex) => {
    let h = hex.slice(1);
    if (h.length === 3) h = [...h].map((c) => c + c).join("");
    const n = parseInt(h, 16);
    return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
  };
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function runColorScript(cwd) {
  return spawnSync(process.execPath, [COLOR_SCRIPT], { cwd, encoding: "utf8" });
}

// Criterion 1: the direction file exists and its body is the ticket text.
test("design direction: the file holds the direction text verbatim", () => {
  assert.ok(existsSync(DESIGN_DOC), `${path.relative(SANDBOX, DESIGN_DOC)} does not exist`);
  assert.equal(readFileSync(DESIGN_DOC, "utf8"), DIRECTION_TEXT);
});

// Criterion 1 + wiring: the Tokens directive points at a real, non-empty file.
test("design direction: the Tokens line points at an existing non-empty token file", () => {
  assert.ok(existsSync(DESIGN_DOC), "the direction file does not exist");
  const doc = readFileSync(DESIGN_DOC, "utf8");
  const m = /^\s*-\s*Tokens:\s*`([^`]+)`/m.exec(doc);
  assert.ok(m, "no '- Tokens: `path`' line in the direction file");
  const target = path.join(SANDBOX, m[1]);
  assert.ok(existsSync(target) && statSync(target).isFile(), `token file ${m[1]} is missing`);
  assert.ok(statSync(target).size > 0, `token file ${m[1]} is empty`);
  assert.equal(target, TOKENS_FILE, "the Tokens line must name mineworld/style/tokens.css");
});

// Criterion 1: the contrast lines are real and meet the WCAG ratios the
// gate (scripts/check-design.mjs) will demand once a product exists.
test("design direction: every contrast pair meets its WCAG ratio", () => {
  assert.ok(existsSync(DESIGN_DOC), "the direction file does not exist");
  const doc = readFileSync(DESIGN_DOC, "utf8");
  const pairs = [...doc.matchAll(/contrast:\s*(#[0-9a-fA-F]{3,6})\s+on\s+(#[0-9a-fA-F]{3,6})\s*(\(large\))?/g)];
  assert.equal(pairs.length, 3, "expected the three contrast lines of the direction");
  for (const [, fg, bg, large] of pairs) {
    const min = large ? 3 : 4.5;
    const ratio = wcagRatio(fg, bg);
    assert.ok(ratio >= min, `contrast ${fg} on ${bg} is ${ratio.toFixed(2)}:1, below ${min}:1`);
  }
});

// Criterion 2: every colour of the direction is one named token, no others.
test("tokens: every colour named in the direction has exactly one token", () => {
  const { tokens } = readTokens();
  for (const [name, value] of Object.entries(EXPECTED_COLOURS)) {
    const found = tokens.get(name);
    assert.ok(found, `token ${name} is not defined`);
    assert.deepEqual(found, [value], `token ${name} is ${found.join(", ")}, expected ${value}`);
  }
  for (const name of tokens.keys()) {
    if (name.startsWith("--color-")) {
      assert.ok(name in EXPECTED_COLOURS, `${name} is a colour token outside the direction palette`);
    }
  }
});

// Criterion 2: type, space, shape, motion and sound tokens, one definition each.
test("tokens: type, space, shape, motion and sound tokens cover the direction", () => {
  const { css, tokens } = readTokens();
  for (const [name, value] of Object.entries(EXPECTED_OTHER_TOKENS)) {
    const found = tokens.get(name);
    assert.ok(found, `token ${name} is not defined`);
    assert.deepEqual(found, [value], `token ${name} is ${found.join(", ")}, expected ${value}`);
  }
  for (const name of tokens.keys()) {
    const count = tokens.get(name).length;
    assert.equal(count, 1, `token ${name} is defined ${count} times; every value has one definition`);
  }
  const font = tokens.get("--font-ui");
  assert.ok(font && /monospace/i.test(font[0]), "one monospace family token --font-ui is missing");
  const ease = tokens.get("--ease-out");
  assert.ok(ease && /^cubic-bezier\(/.test(ease[0]), "one ease-out cubic curve token --ease-out is missing");
  assert.match(css, /prefers-reduced-motion|Motion: /, "the token file should mention how reduced motion is handled");
});

// Criterion 2 + 3: the styleguide links the token file and declares no
// design value of its own — every styled value is a var() reference.
test("styleguide: links the token file and writes no design value of its own", () => {
  assert.ok(existsSync(STYLEGUIDE), "tools/styleguide.html does not exist");
  const html = readFileSync(STYLEGUIDE, "utf8");
  assert.match(html, /<link[^>]+href="[^"]*mineworld\/style\/tokens\.css"/, "the styleguide must link the token file");
  assert.doesNotMatch(html, /#[0-9a-fA-F]{3}\b|#[0-9a-fA-F]{6}\b|\brgba?\(|\bhsla?\(/, "the styleguide holds a colour literal");

  const ENFORCED = new Set([
    "color", "background", "background-color", "border", "border-color", "border-radius",
    "outline", "outline-color", "outline-offset", "font", "font-family", "font-size", "font-weight",
    "margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
    "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
    "gap", "row-gap", "column-gap",
    "transition", "transition-duration", "transition-timing-function",
    "animation", "animation-duration", "box-shadow", "text-shadow",
  ]);
  const ALLOWED = new Set(["none", "0", "inherit", "initial", "unset", "currentColor", "transparent"]);
  const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, prop, value] of styles.matchAll(/([a-z-]+)\s*:\s*([^{}]+?)(?=[;}])/gi)) {
    if (!ENFORCED.has(prop.toLowerCase())) continue;
    const v = value.trim();
    const ok = v.includes("var(--") || ALLOWED.has(v);
    assert.ok(ok, `styleguide declaration "${prop}: ${v}" is a loose design value; use a token`);
  }
});

// Criterion 3: the reference screen shows every required piece.
test("styleguide: shows the panel, the four button states, the text samples, the hotbar and the swatches", () => {
  assert.ok(existsSync(STYLEGUIDE), "tools/styleguide.html does not exist");
  const html = readFileSync(STYLEGUIDE, "utf8");

  assert.match(html, /class="[^"]*\bpanel\b/, "no panel on the styleguide");

  const buttons = html.match(/<button\b/g) ?? [];
  assert.ok(buttons.length >= 4, `expected at least four buttons, found ${buttons.length}`);
  assert.match(html, /\.button:hover\s*,\s*\.button\.is-hover/, "no hover state rule for buttons");
  assert.match(html, /\.button:focus-visible\s*,\s*\.button\.is-focus/, "no focus state rule for buttons");
  assert.match(html, /\.button:active\s*,\s*\.button\.is-active/, "no active state rule for buttons");
  for (const state of ["is-hover", "is-focus", "is-active"]) {
    assert.match(html, new RegExp(`class="[^"]*\\b${state}\\b`), `no button showing the ${state} state`);
  }

  for (const cls of ["title", "body-text", "caption"]) {
    assert.match(html, new RegExp(`class="[^"]*\\b${cls}\\b`), `no ${cls} text sample`);
  }

  assert.match(html, /class="[^"]*\bhotbar\b/, "no hotbar sample");
  const slots = html.match(/class="[^"]*\bslot\b[^"]*"/g) ?? [];
  assert.equal(slots.length, 3, `expected three hotbar slots, found ${slots.length}`);
  for (const digit of ["1", "2", "3"]) {
    assert.match(html, new RegExp(`<kbd[^>]*>\\s*${digit}\\s*</kbd>`), `no digit key ${digit} in the hotbar`);
  }
  const selected = html.match(/class="[^"]*\bslot\b[^"]*\bis-selected\b[^"]*"/g) ?? [];
  assert.equal(selected.length, 1, `expected exactly one selected slot, found ${selected.length}`);

  const swatches = html.match(/class="[^"]*\bswatch\b[^"]*"/g) ?? [];
  assert.equal(swatches.length, 3, `expected three block swatches, found ${swatches.length}`);
  for (const label of ["Grass", "Dirt", "Stone"]) {
    assert.ok(html.includes(`>${label}<`), `no ${label} swatch label`);
  }
  for (const colour of ["--color-grass", "--color-dirt", "--color-stone"]) {
    assert.ok(html.includes(`var(${colour})`), `the swatches must use ${colour}`);
  }
});

// Criterion 4: the gate script passes on the current tree.
test("colour check: passes on the current sandbox tree", () => {
  const result = runColorScript(SANDBOX);
  assert.equal(result.status, 0, `check-color-literals failed on the real tree:\n${result.stdout}${result.stderr}`);
  assert.match(result.stdout, /ok/);
});

// Criterion 4: the gate script fails on a stray literal, and only the
// token file is exempt. Each case runs in its own scratch folder.
test("colour check: fails on a colour literal outside the token file", () => {
  const cases = [
    { name: "three-digit hex in mineworld css fails", file: "mineworld/style/loose.css", content: "a { color: #f00; }", fail: true },
    { name: "six-digit hex in mineworld js fails", file: "mineworld/world.js", content: "const c = '#A1B2C3';", fail: true },
    { name: "rgb() in a tools html fails", file: "tools/page.html", content: "<p>/* rgb(1, 2, 3) */</p>", fail: true },
    { name: "hsl() in a tools css fails", file: "tools/page.css", content: "a { color: hsl(210 40% 60%); }", fail: true },
    { name: "the token file is exempt", file: "mineworld/style/tokens.css", content: "--color-x: #ffffff;\n--edge: 0 0 0 rgb(0 0 0 / 5%);", fail: false },
    { name: "a clean tree passes", file: "tools/styleguide.html", content: "<link rel=\"stylesheet\" href=\"../mineworld/style/tokens.css\">", fail: false },
    { name: "missing scan folders pass", file: null, content: null, fail: false },
  ];
  for (const c of cases) {
    const scratch = mkdtempSync(path.join(tmpdir(), "mw303-check-"));
    try {
      if (c.file) {
        const target = path.join(scratch, c.file);
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, c.content);
      }
      const result = runColorScript(scratch);
      const out = `${result.stdout}${result.stderr}`;
      if (c.fail) {
        assert.notEqual(result.status, 0, `case "${c.name}": the script passed a stray literal`);
        assert.ok(out.includes(c.file), `case "${c.name}": the output does not name ${c.file}`);
      } else {
        assert.equal(result.status, 0, `case "${c.name}": unexpected failure:\n${out}`);
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
});

// Criterion 4: the sandbox gate runs the script.
test("gate: checks.json runs the colour-literal check", () => {
  const checks = JSON.parse(readFileSync(CHECKS_JSON, "utf8")).checks;
  assert.ok(Array.isArray(checks), "checks.json holds no checks array");
  assert.ok(
    checks.some((c) => c.includes("scripts/check-color-literals.mjs")),
    "checks.json does not run scripts/check-color-literals.mjs",
  );
});