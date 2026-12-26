#!/usr/bin/env node
// ================================================================
// Tests — the persisted settings (ticket #288): stillwater/src/settings.js,
// the pure validation/merge logic plus the localStorage adapter under the
// pinned key stillwater.settings.v1.
//
// The pins, hermetic (fake storage objects; no browser, no network):
//  1. the defaults: seven fields, every value from the token file (or the
//     injected reduced-motion fallback);
//  2. round-trip of all seven fields through save and load;
//  3. corrupt JSON falls back to every default and never throws;
//  4. a missing, partial or wrong-shaped record falls back per field;
//  5. one wrong-typed field defaults while the rest survive;
//  6. a throwing getItem degrades to defaults without throwing;
//  7. a throwing setItem never throws; the in-memory store still serves
//     the new values;
//  8. boundary values validate — sensitivity 0.2 and 3, volume 0 and 1,
//     fov min and max — and one step outside every band defaults;
//  9. the quality enum accepts only low, medium and high;
// 10. the store writes under the pinned key and refuses unknown fields.
//
// Run: node tests/settings.test.mjs
// ================================================================
import {
  SETTINGS_KEY, defaultSettings, sanitizeSettings,
  loadSettings, createSettingsStore,
} from "../stillwater/src/settings.js";
import { tokens } from "../stillwater/src/design/tokens.js";

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
};

// The fake storage: a Map-backed double that records every key written and
// can throw on either side (the privacy-mode and quota failure paths).
const makeStorage = (initial = {}, opts = {}) => {
  const map = new Map(Object.entries(initial));
  return {
    map,
    keys: [],
    getItem(key) {
      if (opts.throwGet) throw new Error("getItem denied");
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      this.keys.push(key);
      if (opts.throwSet) throw new Error("setItem denied");
      map.set(key, value);
    },
  };
};

const FB = defaultSettings(false);

// --- 1. the defaults ---------------------------------------------------------
{
  check("the defaults are the seven fields on the token values",
    FB.mouseSensitivity === tokens.settings.sensitivityDefault
    && FB.invertY === false
    && FB.fov === tokens.fov.default
    && FB.quality === tokens.quality.default
    && FB.volume === tokens.audio.defaultVolume
    && FB.soundOn === true
    && FB.reducedMotion === false,
    JSON.stringify(FB));
  check("the reduced-motion default follows the injected fallback (the matchMedia preference at first run)",
    defaultSettings(true).reducedMotion === true);
}

// --- 2. the round trip --------------------------------------------------------
{
  const storage = makeStorage();
  const store = createSettingsStore({ storage, fallbacks: FB });
  store.set("mouseSensitivity", 2.5);
  store.set("invertY", true);
  store.set("fov", 75);
  store.set("quality", "high");
  store.set("volume", 0.3);
  store.set("soundOn", false);
  store.set("reducedMotion", true);
  const reloaded = loadSettings(storage, FB);
  check("all seven fields round-trip through the adapter",
    reloaded.mouseSensitivity === 2.5 && reloaded.invertY === true
    && reloaded.fov === 75 && reloaded.quality === "high"
    && reloaded.volume === 0.3 && reloaded.soundOn === false
    && reloaded.reducedMotion === true,
    JSON.stringify(reloaded));
}

// --- 3. corrupt JSON -----------------------------------------------------------
{
  const storage = makeStorage({ [SETTINGS_KEY]: "{ not json" });
  let threw = false;
  let loaded = null;
  try { loaded = loadSettings(storage, FB); } catch { threw = true; }
  check("corrupt JSON falls back to every default without throwing",
    !threw && JSON.stringify(loaded) === JSON.stringify(FB), JSON.stringify(loaded));
}

// --- 4. missing, partial and wrong-shaped records ------------------------------
{
  const cases = [
    ["a missing record", null],
    ["an empty object", "{}"],
    ["an array", "[1,2,3]"],
    ["a string", '"settings"'],
    ["a number", "42"],
    ["JSON null", "null"],
  ];
  let allOk = true;
  for (const [label, text] of cases) {
    const storage = makeStorage(text === null ? {} : { [SETTINGS_KEY]: text });
    let loaded = null;
    let threw = false;
    try { loaded = loadSettings(storage, FB); } catch { threw = true; }
    if (threw || JSON.stringify(loaded) !== JSON.stringify(FB)) {
      allOk = false;
      console.error(`  case failed: ${label} -> ${JSON.stringify(loaded)}${threw ? " (threw)" : ""}`);
    }
  }
  const partial = loadSettings(
    makeStorage({ [SETTINGS_KEY]: JSON.stringify({ fov: 70, invertY: true }) }), FB);
  const partialOk = partial.fov === 70 && partial.invertY === true
    && partial.volume === FB.volume && partial.quality === FB.quality
    && partial.mouseSensitivity === FB.mouseSensitivity;
  check("missing, partial and wrong-shaped records fall back per field, never throwing",
    allOk && partialOk, `partial=${JSON.stringify(partial)}`);
}

// --- 5. one wrong-typed field ---------------------------------------------------
{
  const mixed = {
    mouseSensitivity: 1.4, invertY: "yes", fov: 66, quality: "high",
    volume: 0.5, soundOn: true, reducedMotion: false,
  };
  const loaded = loadSettings(makeStorage({ [SETTINGS_KEY]: JSON.stringify(mixed) }), FB);
  check("one wrong-typed field defaults while the rest survive",
    loaded.invertY === FB.invertY
    && loaded.mouseSensitivity === 1.4 && loaded.fov === 66
    && loaded.quality === "high" && loaded.volume === 0.5
    && loaded.soundOn === true && loaded.reducedMotion === false,
    JSON.stringify(loaded));
}

// --- 6. a throwing getItem --------------------------------------------------------
{
  const storage = makeStorage({ [SETTINGS_KEY]: '{"volume":0.2}' }, { throwGet: true });
  let threw = false;
  let loaded = null;
  try { loaded = loadSettings(storage, FB); } catch { threw = true; }
  check("a throwing getItem degrades to the defaults without throwing",
    !threw && JSON.stringify(loaded) === JSON.stringify(FB), JSON.stringify(loaded));
}

// --- 7. a throwing setItem ---------------------------------------------------------
{
  const storage = makeStorage({}, { throwSet: true });
  const store = createSettingsStore({ storage, fallbacks: FB });
  let threw = false;
  try { store.set("volume", 0.2); } catch { threw = true; }
  check("a throwing setItem never throws and the in-memory store serves the new value",
    !threw && store.get().volume === 0.2, `volume=${store.get().volume}`);
}

// --- 8. the boundary values ----------------------------------------------------------
{
  const band = (field, value) => sanitizeSettings({ [field]: value }, FB)[field];
  const atEdges =
    band("mouseSensitivity", 0.2) === 0.2 && band("mouseSensitivity", 3) === 3
    && band("volume", 0) === 0 && band("volume", 1) === 1
    && band("fov", tokens.fov.min) === tokens.fov.min
    && band("fov", tokens.fov.max) === tokens.fov.max;
  const outside =
    band("mouseSensitivity", 0.19) === FB.mouseSensitivity
    && band("mouseSensitivity", 3.1) === FB.mouseSensitivity
    && band("volume", -0.1) === FB.volume && band("volume", 1.1) === FB.volume
    && band("fov", tokens.fov.min - 1) === FB.fov
    && band("fov", tokens.fov.max + 1) === FB.fov
    && band("mouseSensitivity", Number.NaN) === FB.mouseSensitivity
    && band("volume", Number.POSITIVE_INFINITY) === FB.volume
    && band("fov", "70") === FB.fov;
  check("boundary values validate and one step outside every band defaults",
    atEdges && outside, `atEdges=${atEdges} outside=${outside}`);
}

// --- 9. the quality enum ---------------------------------------------------------------
{
  const q = (v) => sanitizeSettings({ quality: v }, FB).quality;
  check("the quality enum accepts only the three tiers",
    q("low") === "low" && q("medium") === "medium" && q("high") === "high"
    && q("ultra") === FB.quality && q(42) === FB.quality && q(null) === FB.quality,
    `ultra=${q("ultra")}`);
}

// --- 10. the pinned key and unknown fields ---------------------------------------------
{
  const storage = makeStorage();
  const store = createSettingsStore({ storage, fallbacks: FB });
  store.set("volume", 0.4);
  let parsed = null;
  try { parsed = JSON.parse(storage.map.get(SETTINGS_KEY)); } catch { /* left null */ }
  const refused = store.set("nope", 1) === false;
  check("the store writes under the pinned key and refuses unknown fields",
    SETTINGS_KEY === "stillwater.settings.v1"
    && storage.keys.length === 1 && storage.keys[0] === SETTINGS_KEY
    && parsed?.volume === 0.4 && Object.keys(parsed ?? {}).length === 7
    && refused && store.get().nope === undefined,
    `keys=${JSON.stringify(storage.keys)} parsed=${JSON.stringify(parsed)}`);
}

console.log(`\n${failed === 0 ? "all checks passed" : `${failed} check(s) failed`}`);
process.exit(failed > 0 ? 1 : 0);
