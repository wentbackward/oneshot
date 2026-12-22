#!/usr/bin/env node
// direction.test.mjs — docs/design/stillwater.md carries the approved design
// direction, verbatim (ticket #279). Hermetic node test, run by the sandbox
// gate's tests/*.test.mjs check.
//
// It proves presence and structure only — never correctness of the wording:
//   - the file exists and is non-empty;
//   - the first non-blank line is the direction title;
//   - no line carries plan chrome (ticket scaffolding leaked into the doc);
//   - every non-blank content line of the approved direction block is in the
//     file, list prefixes included.
//
// On failure it prints the missing lines and the file's length.
// Run: node tests/direction.test.mjs
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = path.join(root, "docs", "design", "stillwater.md");

const EXPECTED_TITLE = "# Stillwater — design direction";
const PLAN_CHROME = ["multipi:vars", "## Ticket", "## Ledger", "Depends on:", "Acceptance criteria:"];

// The approved direction text from ticket #279, verbatim (fence marks removed).
const EXPECTED_LINES = [
  "# Stillwater — design direction",
  "Mood: calm and still, like a landscape painting (STILLWATER.PRD.md, \"Look, motion and sound\"). Nothing in the scene asks for attention. Motion is slow and soft — grass sway, ripples, the walk — nothing rushes. Colour is the story: one palette per time of day (dawn, noon, dusk, night); the sky, fog, water, terrain and grass take their colours from that palette, and the scene moves smoothly between palettes as the time changes.",
  "Reference world: a temperate valley lake at dusk, seen from long grass on the shore — the world of the PRD's target images in design/references/stillwater/. Not neon, not glossy, not busy: no HUD clutter, no saturated UI, no fast motion.",
  "Palettes (the values live in the token file; named here):",
  "- Dawn: pale pink and gold sky, low warm sun over the far hills, thin mist on glass-flat water, rose-gold light.",
  "- Noon: deep blue sky with soft clouds, high white sun, bright green hills, the lake a blue mirror, light haze on the far hills.",
  "- Dusk: gold-to-teal sky, low orange sun on the far ridge, long soft shadows, rim-lit grass, a bright sun path on the lake, warm haze.",
  "- Night: deep indigo sky full of stars with a faint horizon glow, cool side moonlight, dark blue-grey hills, stars and hills in the water, grass silhouettes.",
  "Shell UI chrome (one look at every time of day): deep-indigo panel, light-paper text, muted paper captions, warm gold accent for the one thing that must draw the eye. Named colours: ink #0e1623 (panel), paper #eef2f7 (text), caption #a9b5c6 (quiet text), accent #f4c26b (gold). Scene colours come from the palettes, never from the chrome.",
  "Type: titles in a humanist serif, interface in a clean sans. System font stacks only — no font files ship, because the PRD makes every asset in code and the product stays hermetic. Names: typeFamilies.title, typeFamilies.reading. Scale 48 / 32 / 20 / 16 / 14 px; captions never under 14 px; tabular figures for changing numbers.",
  "Space and shape: one 4 px base scale — 4 / 8 / 12 / 16 / 24 / 32 / 48 / 64 px. Two radii (8 px panels, 4 px controls), one 1 px border, one soft shadow.",
  "Motion: UI durations 100 / 200 / 400 ms (fast / normal / slow) with one ease-out curve, cubic-bezier(0.2, 0.8, 0.2, 1). Scene motion is slow: grass sway on a 3–6 s period, ripples on a ~2 s period, a subtle walk bob. With reduced motion on, the grass and the water are still and the time of day changes without animation.",
  "Sound: soft and low. Timbre family: air and water — filtered-noise wind, short soft bird chirps. One scale for pitched cues: G major pentatonic (G A B D E). Ambience yes (the wind bed); music no. Peak levels: master 0.8, wind 0.08, birds 0.10. No sound starts before the user's first action.",
  "Design values: every colour, type size, type family, spacing value, duration, sound level, wind speed, wave size, fog distance and sun path is a named value in one place — the token file stillwater/src/design/tokens.js. Scene code and DOM UI both read the names.",
  "Tokens: stillwater/src/design/tokens.js",
  "Reference screens: (1) the token reference page docs/design/stillwater-tokens.html — swatches, type scale, spacing scale and contrast pairs, all read from the token file; (2) the start screen — the valley at dusk behind a deep-indigo panel, the title \"Stillwater\", the words \"Walk the valley\", the controls summary, a gold Walk button, the exit link; (3) the in-world dusk frame — eye height 1.7 m from long grass on the shore, the lake and hills mirrored, per target-dusk.jpg.",
  "Contrast (UI chrome over the scene; scripts/check-design.mjs checks these pairs):",
  "- contrast: #eef2f7 on #0e1623",
  "- contrast: #a9b5c6 on #0e1623",
  "- contrast: #f4c26b on #0e1623",
];

const problems = [];
let text = null;
try {
  text = readFileSync(file, "utf8");
} catch {
  problems.push(`missing file: ${path.relative(root, file)}`);
}

if (text !== null) {
  if (text.trim().length === 0) problems.push("file is empty");
  const lines = text.split("\n").map((l) => l.replace(/\s+$/, ""));
  const firstNonBlank = lines.find((l) => l.trim().length > 0);
  if (firstNonBlank !== EXPECTED_TITLE) {
    problems.push(`first non-blank line is not "${EXPECTED_TITLE}" (got ${JSON.stringify(firstNonBlank ?? null)})`);
  }
  for (const chrome of PLAN_CHROME) {
    const hit = lines.find((l) => l.includes(chrome));
    if (hit !== undefined) {
      problems.push(`plan chrome "${chrome}" on line: ${JSON.stringify(hit.slice(0, 80))}`);
    }
  }
  const missing = EXPECTED_LINES.filter((l) => !lines.includes(l));
  if (missing.length > 0) {
    problems.push(`missing ${missing.length} of ${EXPECTED_LINES.length} direction line(s)`);
  }
}

if (problems.length > 0) {
  console.error(`direction.test: FAIL (${problems.length} problem(s))`);
  for (const p of problems) console.error(`  - ${p}`);
  if (text !== null) {
    const missing = EXPECTED_LINES.filter((l) => !text.split("\n").map((x) => x.replace(/\s+$/, "")).includes(l));
    for (const m of missing) console.error(`  missing line: ${JSON.stringify(m)}`);
  }
  console.error(`file length: ${text === null ? "n/a (no file)" : text.length}`);
  process.exit(1);
}
console.log("direction.test: ok");