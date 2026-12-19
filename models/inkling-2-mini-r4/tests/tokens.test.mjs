#!/usr/bin/env node
// ================================================================
// Unit tests — assets/tokens.js (ticket #256: the Stillwater token file)
//
// The token file is the one place every Stillwater design value lives:
// the four palettes, the numeric scene values, the type/shape scale, the
// durations, the sound levels, the fog distances and the sun path. Each
// criterion is a named check that fails for the right reason.
//
// Hermetic: node + file reads only, no network.
// Run: node tests/tokens.test.mjs
// ================================================================
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tokensPath = path.join(sandbox, "assets", "tokens.js");

let tokensSource;
let tokens;
try {
  tokensSource = readFileSync(tokensPath, "utf8");
  ({ tokens } = await import(tokensPath));
} catch (err) {
  console.error(`tokens.test: cannot read the token file: ${err.message}`);
  process.exit(1);
}

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

const HEX = /^#[0-9a-f]{6}$/i;
const PALETTE_NAMES = ["dawn", "noon", "dusk", "night"];
const COLOUR_KEYS = ["sky", "fog", "water", "terrain", "grass", "sun", "light"];

check("the token set is frozen", () => {
  assert(tokens && Object.isFrozen(tokens), "tokens is missing or not frozen");
});

check("the four palettes exist, frozen, with a name each", () => {
  assert(Array.isArray(tokens.palettes), "palettes is not an array");
  assert(tokens.palettes.length === 4, `expected 4 palettes, saw ${tokens.palettes.length}`);
  for (const name of PALETTE_NAMES) {
    const p = tokens.palettes.find((x) => x && x.name === name);
    assert(p, `palette "${name}" is missing`);
    assert(Object.isFrozen(p), `palette "${name}" is not frozen`);
    assert(typeof p.name === "string" && p.name.length > 0, `palette "${name}" has no name`);
  }
});

check("every palette colour key is a hex colour", () => {
  for (const p of tokens.palettes) {
    for (const k of COLOUR_KEYS) {
      assert(typeof p[k] === "string" && HEX.test(p[k]), `palette "${p.name}": "${k}" is not a #rrggbb hex colour`);
    }
  }
});

check("the numeric scene values are finite numbers", () => {
  for (const k of ["windSpeed", "waveSize", "terrainAmplitude", "terrainWavelength", "waterLevel", "walkSpeed", "eyeHeight", "worldSize"]) {
    assert(Number.isFinite(tokens[k]), `${k} is not a finite number`);
  }
});

check("grassCount is an integer", () => {
  assert(Number.isInteger(tokens.grassCount), "grassCount is not an integer");
});

check("fogDistances has near < far", () => {
  assert(tokens.fogDistances && typeof tokens.fogDistances.near === "number", "fogDistances.near is not a number");
  assert(tokens.fogDistances && typeof tokens.fogDistances.far === "number", "fogDistances.far is not a number");
  assert(tokens.fogDistances.near < tokens.fogDistances.far, `near (${tokens.fogDistances.near}) must be < far (${tokens.fogDistances.far})`);
});

check("sunPath gives one elevation per palette, and night is negative", () => {
  for (const name of PALETTE_NAMES) {
    assert(typeof tokens.sunPath[name] === "number", `sunPath.${name} is missing`);
  }
  assert(tokens.sunPath.night < 0, "sunPath.night must be negative");
});

check("fonts name the two families", () => {
  assert(tokens.fonts && typeof tokens.fonts.display === "string" && tokens.fonts.display.length > 0, "fonts.display is missing");
  assert(tokens.fonts && typeof tokens.fonts.body === "string" && tokens.fonts.body.length > 0, "fonts.body is missing");
});

check("type scale is title 40, heading 25, body 16, small 14", () => {
  const ts = tokens.typeScale;
  assert(ts && Object.keys(ts).length === 4, "typeScale must hold exactly four entries");
  assert(ts.title === 40 && ts.heading === 25 && ts.body === 16 && ts.small === 14, `typeScale is ${JSON.stringify(ts)}`);
});

check("spacing scale is 4,8,12,16,24,32,48,64", () => {
  const ss = tokens.spacingScale;
  assert(Array.isArray(ss) && ss.length === 8, "spacingScale must hold exactly eight steps");
  assert(ss.join(",") === "4,8,12,16,24,32,48,64", `spacingScale is ${ss.join(",")}`);
});

check("durations are fast 100, normal 200, slow 400 ms", () => {
  const d = tokens.durations;
  assert(d && Object.keys(d).length === 3, "durations must hold exactly three entries");
  assert(d.fast === 100 && d.normal === 200 && d.slow === 400, `durations is ${JSON.stringify(d)}`);
});

check("soundLevels carry master, wind and birds in 0..1", () => {
  const s = tokens.soundLevels;
  assert(s && typeof s.master === "number", "soundLevels.master is missing");
  assert(s && typeof s.wind === "number", "soundLevels.wind is missing");
  assert(s && typeof s.birds === "number", "soundLevels.birds is missing");
  for (const v of [s.master, s.wind, s.birds]) {
    assert(v >= 0 && v <= 1, `soundLevel ${v} is out of 0..1`);
  }
});

check("hairline exists, is finite and is a number", () => {
  assert(typeof tokens.hairline === "number", "hairline is missing or not a number");
  assert(Number.isFinite(tokens.hairline), "hairline is not finite");
});

check("the contract is named in comments: camera feel, motion speed, scene extent", () => {
  for (const phrase of ["camera feel", "motion speed", "scene extent"]) {
    assert(tokensSource.includes(phrase), `the token file does not name "${phrase}"`);
  }
});

const TICKET_ONE_LINER = `import('./assets/tokens.js').then(async m=>{const fs=await import('node:fs');const src=fs.readFileSync('assets/tokens.js','utf8');const t=m.tokens;if(!t||!Object.isFrozen(t))process.exit(1);if(!Array.isArray(t.palettes)||t.palettes.length!==4)process.exit(1);for(const p of t.palettes){if(!Object.isFrozen(p)||typeof p.name!=='string'||!p.name)process.exit(1);for(const k of ['sky','fog','water','terrain','grass','sun','light']){if(typeof p[k]!=='string'||!/^#[0-9a-f]{6}$/i.test(p[k]))process.exit(1)}}for(const k of ['dawn','noon','dusk','night']){if(!t.palettes.some(p=>p.name===k))process.exit(1)}const req=['windSpeed','waveSize','fogDistances','sunPath','walkSpeed','eyeHeight','worldSize','terrainAmplitude','terrainWavelength','waterLevel','grassCount','fonts','typeScale','spacingScale','durations','soundLevels'];for(const k of req){if(!(k in t))process.exit(1)}for(const k of ['windSpeed','waveSize','terrainAmplitude','terrainWavelength','waterLevel','walkSpeed','eyeHeight','worldSize']){if(!Number.isFinite(t[k]))process.exit(1)}for(const c of ['camera feel','motion speed','scene extent']){if(!src.includes(c))process.exit(1)}const ts=t.typeScale;if(!ts||Object.keys(ts).length!==4||ts.title!==40||ts.heading!==25||ts.body!==16||ts.small!==14)process.exit(1);if(!Array.isArray(t.spacingScale)||t.spacingScale.length!==8||t.spacingScale.join(',')!=='4,8,12,16,24,32,48,64')process.exit(1);const d=t.durations;if(!d||Object.keys(d).length!==3||d.fast!==100||d.normal!==200||d.slow!==400)process.exit(1);const s=t.soundLevels;if(!s||typeof s.master!=='number'||typeof s.wind!=='number'||typeof s.birds!=='number')process.exit(1);for(const v of [s.master,s.wind,s.birds]){if(v<0||v>1)process.exit(1)}if(!Number.isInteger(t.grassCount))process.exit(1);if(typeof t.fogDistances.near!=='number'||typeof t.fogDistances.far!=='number'||t.fogDistances.near>=t.fogDistances.far)process.exit(1);for(const k of ['dawn','noon','dusk','night']){if(typeof t.sunPath[k]!=='number')process.exit(1)}if(!(t.sunPath.night<0))process.exit(1);process.exit(0)})`;

check("the ticket's acceptance one-liner exits 0", () => {
  execFileSync(process.execPath, ["--input-type=module", "-e", TICKET_ONE_LINER], { cwd: sandbox, stdio: "pipe" });
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
