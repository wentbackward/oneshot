#!/usr/bin/env node
// tests/asteroids-help.test.mjs — Help and Settings dialogs, persisted (issue #204).
// Hermetic: fake DOM + fake storage, no network, no real browser.
//
// Covers the acceptance criteria:
//   - Help opens from the start screen, lists every control (move, rotate, thrust,
//     shoot, full screen, pause), the scoring table (large 20 / medium 10 / small 5 /
//     drone 25) and the 3-HP rule; Back and Escape close it, focus returning to the opener.
//   - Settings opens from the start screen, exposes sound on/off and volume (0–100%);
//     changes apply live (in-memory settings + readout + storage, synchronously) and
//     persist across a reload; missing, corrupt or out-of-range stored values fall back
//     to the documented defaults; storage failures never crash the product.
//   - Both dialogs open from the pause menu via the shared seam (openScreen) — the same
//     call the pause menu (#205) will make — with the underlying screen inert, focus
//     trapped inside the dialog, and Esc/Done closing back to the opener.
//   - Tab/Shift+Tab trap focus inside a dialog (steps, wraps and pulls escaped focus back).
//
// Run: node tests/asteroids-help.test.mjs
import {
  STORAGE_KEY,
  DEFAULT_SETTINGS,
  sanitizeSettings,
  loadSettings,
  saveSettings,
} from "../asteroids/settings.js";
import { HELP_CONTENT, renderHelp, renderControlsSummary } from "../asteroids/help.js";

let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok   - ${name}`);
  } catch (err) {
    failures += 1;
    console.error(`FAIL - ${name}\n       ${err.message}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
function assertAlmostEqual(actual, expected, label) {
  const diff = Math.abs(actual - expected);
  assert(diff < 1e-9, `${label}: expected ${expected}, got ${actual}`);
}

// ---- fake storage ──────────────────────────────────────────────────────────
function fakeStorage(seed = {}, { throwOnGet = false, throwOnSet = false } = {}) {
  const store = new Map(Object.entries(seed));
  return {
    getItem(key) {
      if (throwOnGet) throw new Error("unavailable");
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      if (throwOnSet) throw new Error("unavailable");
      store.set(key, String(value));
    },
    removeItem(key) { store.delete(key); },
    _store: store,
  };
}

// ---- pure settings module ──────────────────────────────────────────────────

await check("missing, corrupt, wrong-typed and out-of-range stored settings yield the documented defaults", () => {
  assert(loadSettings(null) !== null, "null storage must not throw");
  for (const stored of [null, "", "not json", "[]", "42", "\"sound\"", "{\"volume\":\"loud\"}", "{\"sound\":yes}", "{\"volume\":7}", "{\"volume\":-1}", "{\"volume\":NaN}", "{\"volume\":Infinity}"]) {
    const got = loadSettings(fakeStorage({ [STORAGE_KEY]: stored }));
    assert(got.sound === DEFAULT_SETTINGS.sound, `stored ${JSON.stringify(stored)}: sound fell back to ${got.sound}`);
    assert(got.volume === DEFAULT_SETTINGS.volume, `stored ${JSON.stringify(stored)}: volume fell back to ${got.volume}`);
  }
  const throwing = fakeStorage({}, { throwOnGet: true });
  const got = loadSettings(throwing);
  assert(got.sound === true && got.volume === DEFAULT_SETTINGS.volume, "a storage that throws must fall back to the defaults");
  // a storage that is not localStorage-style at all (no getItem)
  assert(loadSettings({}).sound === true, "a storage without getItem must fall back to the defaults");
});

await check("sanitizeSettings drops unknown keys and clamps the shape", () => {
  const s = sanitizeSettings({ sound: false, volume: 0.3, extra: "nope", sensitivity: 3 });
  assert(s.sound === false && s.volume === 0.3, `sanitized ${JSON.stringify(s)}`);
  assert(Object.keys(s).sort().join(",") === "sound,volume", `unknown keys leaked: ${JSON.stringify(s)}`);
  assert(sanitizeSettings(null).sound === true, "sanitizeSettings(null) must yield the defaults");
  assert(sanitizeSettings([]).volume === DEFAULT_SETTINGS.volume, "an array is not a settings object");
});

await check("saveSettings sanitizes and round-trips through storage", () => {
  const storage = fakeStorage();
  const saved = saveSettings(storage, { sound: false, volume: 0.42, junk: 1 });
  assert(saved.sound === false && saved.volume === 0.42, `returned ${JSON.stringify(saved)}`);
  assertAlmostEqual(JSON.parse(storage.getItem(STORAGE_KEY)).volume, 0.42, "stored volume");
  assert(JSON.parse(storage.getItem(STORAGE_KEY)).sound === false, "stored sound");
  // a fresh load reads back exactly what was stored
  assert(loadSettings(storage).sound === false && loadSettings(storage).volume === 0.42, "the round-trip must hold");
});

await check("a missing or throwing storage never breaks saveSettings — the in-memory settings still work", () => {
  const saved = saveSettings(null, { sound: false, volume: 0.5 });
  assert(saved.sound === false && saved.volume === 0.5, "null storage must still return sanitized settings");
  const throwing = fakeStorage({}, { throwOnSet: true });
  const s = saveSettings(throwing, { sound: true, volume: 0.8 });
  assert(s.sound === true && s.volume === 0.8, "a throwing storage must not break the save");
});

// ---- fake DOM ─────────────────────────────────────────────────────────────
class FakeEl {
  constructor(tag, id, text) {
    this.tagName = tag;
    this.id = id ?? null;
    this._text = text ?? "";
    this.attrs = {};
    this.children = [];
    this.classSet = new Set();
    this._parent = null;
    this._listeners = {};
    this.inert = false;
    this.checked = false;
    this.value = "";
    this.clientWidth = 800;
    this.clientHeight = 600;
    this.width = 300;
    this.height = 150;
  }
  // The real DOM: assigning textContent replaces every child with a single text
  // node. The fake mirrors that — the setter clears the children (the only
  // clear the real DOM needs in renderHelp) — and the getter returns the node's
  // own text, not the concatenation of descendants (dialogText walks the tree).
  get textContent() { return this._text ?? ""; }
  set textContent(v) {
    this._text = String(v);
    for (const child of this.children) child._parent = null;
    this.children = [];
  }
  set className(v) {
    this.classSet = new Set(String(v).split(/\s+/).filter(Boolean));
  }
  get className() {
    return [...this.classSet].join(" ");
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  removeAttribute(k) { delete this.attrs[k]; }
  getAttribute(k) { return this.attrs[k]; }
  appendChild(child) {
    child._parent = this;
    this.children.push(child);
    return child;
  }
  remove() {
    if (this._parent) {
      const i = this._parent.children.indexOf(this);
      if (i >= 0) this._parent.children.splice(i, 1);
      this._parent = null;
    }
  }
  querySelectorAll(sel) {
    const parts = String(sel).split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length === 0) return [];
    const out = [];
    const matches = (node) => parts.some((s) => {
      if (s.startsWith(".")) return node.classSet && node.classSet.has(s.slice(1));
      return node.tagName && node.tagName.toLowerCase() === s.toLowerCase();
    });
    const walk = (node) => {
      for (const child of node.children) {
        if (matches(child)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
  addEventListener(type, fn) { this._listeners[type] = fn; }
  attachClassList() {
    this.classList = {
      add: (...cs) => cs.forEach((c) => this.classSet.add(c)),
      remove: (...cs) => cs.forEach((c) => this.classSet.delete(c)),
      contains: (c) => this.classSet.has(c),
      toggle: (c, force) => {
        const on = force === undefined ? !this.classSet.has(c) : force;
        if (on) this.classSet.add(c); else this.classSet.delete(c);
        return on;
      },
    };
  }
  focus() { globalThis.document.activeElement = this; }
  blur() { if (globalThis.document.activeElement === this) globalThis.document.activeElement = null; }
}

// Nest the dialog's focusable controls inside their wrapper elements exactly as
// the shipped markup does (index.html): Help's Done button is a direct child of the
// card; the Settings inputs sit in <label class="setting-row"> wrappers and the Done
// button in a <div class="settings-actions"> row. Creation order mirrors the markup,
// so querySelectorAll sees the browser's walk order.
function nestDialogControl(elements, card, id) {
  if (id === "help-done-btn") {
    const btn = new FakeEl("button", id, "Back");
    btn.classSet.add("dialog-btn"); btn.attachClassList();
    card.appendChild(btn);
    elements[id] = btn;
    return btn;
  }
  if (id === "settings-done-btn") {
    const row = new FakeEl("div", null); row.classSet.add("settings-actions"); row.attachClassList();
    const btn = new FakeEl("button", id, "Done"); btn.classSet.add("dialog-btn"); btn.attachClassList();
    row.appendChild(btn); card.appendChild(row);
    elements[id] = btn;
    return btn;
  }
  if (id === "sound-input") {
    const row = new FakeEl("label", null); row.classSet.add("setting-row"); row.attachClassList();
    const label = new FakeEl("span", null, "Sound"); label.classSet.add("setting-label"); label.attachClassList();
    const input = new FakeEl("input", id); input.classSet.add("sound-input"); input.attachClassList();
    row.appendChild(label); row.appendChild(input); card.appendChild(row);
    elements[id] = input;
    return input;
  }
  if (id === "volume-input") {
    const row = new FakeEl("label", null); row.classSet.add("setting-row"); row.attachClassList();
    const label = new FakeEl("span", null, "Volume"); label.classSet.add("setting-label"); label.attachClassList();
    const output = new FakeEl("output", "volume-value", "70%"); output.classSet.add("setting-value"); output.attachClassList();
    const input = new FakeEl("input", id); input.classSet.add("volume-input"); input.attachClassList();
    row.appendChild(label); row.appendChild(output); row.appendChild(input); card.appendChild(row);
    elements["volume-value"] = output;
    elements[id] = input;
    return input;
  }
  return null;
}

function installGlobals(seed = {}) {
  const elements = {};
  const docHandlers = {};
  const winHandlers = {};
  const storage = fakeStorage(seed);

  // The ids the shipped markup declares (see asteroids/index.html). An id outside
  // this set returns null instead of a freshly-invented node, so a missing-id
  // regression surfaces in the tests instead of silently auto-creating an orphan.
  const DECLARED_IDS = new Set([
    "start", "controls-summary", "best-start", "start-btn", "help-btn", "settings-btn", "exit-link",
    "world", "scene",
    "game-over", "over-score", "over-best",
    "help", "help-heading", "help-body", "help-done-btn",
    "settings", "settings-heading", "sound-input", "volume-input", "volume-value", "settings-done-btn",
  ]);

  function flat(id) {
    if (elements[id]) return elements[id];
    const el = new FakeEl("div", id);
    el.attachClassList();
    elements[id] = el;
    return el;
  }

  const documentElement = {
    tagName: "html",
    style: {
      props: {},
      setProperty(k, v) { this.props[k] = String(v); },
    },
  };

  globalThis.window = {
    innerWidth: 800,
    innerHeight: 600,
    addEventListener: (type, fn) => { (winHandlers[type] = winHandlers[type] || []).push(fn); },
    removeEventListener: () => {},
  };
  globalThis.requestAnimationFrame = () => {};
  globalThis.setTimeout = () => {};
  globalThis.localStorage = storage;
  globalThis.performance = { now: () => 0 };

  globalThis.document = {
    activeElement: null,
    documentElement,
    addEventListener: (type, fn) => { (docHandlers[type] = docHandlers[type] || []).push(fn); },
    removeEventListener: () => {},
    createElement: (tag) => {
      const el = new FakeEl(tag, null);
      el.attachClassList();
      return el;
    },
    getElementById: (id) => {
      if (elements[id]) return elements[id];
      if (id === "help" || id === "settings") {
        const el = new FakeEl("div", id);
        el.attachClassList();
        el.setAttribute("aria-hidden", "true");
        const card = new FakeEl("div", null);
        card.classSet.add("dialog-card"); card.attachClassList();
        const title = new FakeEl("h2", id === "help" ? "help-heading" : "settings-heading", id === "help" ? "Help" : "Settings");
        title.classSet.add("dialog-title"); title.attachClassList();
        card.appendChild(title);
        el.appendChild(card);
        elements[id] = el;
        return el;
      }
      if (id === "help-body") {
        const el = new FakeEl("div", id);
        el.classSet.add("help-body"); el.attachClassList();
        const card = elements.help.children[0];
        card.appendChild(el);
        elements[id] = el;
        return el;
      }
      if (id === "help-done-btn" || id === "settings-done-btn" || id === "sound-input" || id === "volume-input") {
        const card = id.startsWith("help") ? elements.help.children[0] : elements.settings.children[0];
        const el = nestDialogControl(elements, card, id);
        return el;
      }
      if (id === "volume-value") return elements["volume-value"] ?? null;
      if (!DECLARED_IDS.has(id)) return null;
      return flat(id);
    },
  };
  documentElement.attachClassList?.();
  globalThis.document.documentElement = documentElement;

  return { elements, storage, docHandlers, winHandlers, documentElement, document: globalThis.document };
}

let importSeq = 0;
async function importMain() {
  return await import(`../asteroids/main.js?scenario=${++importSeq}`);
}

// Fire a keydown through the real keyboard path: the handlers the product
// registered on `document` (the single owner of the keyboard while a dialog is
// open) receive it, and whether preventDefault was called is reported back.
function fireKeyDown(env, event) {
  const fns = env.docHandlers.keydown || [];
  assert(fns.length > 0, "no document keydown handler registered");
  let prevented = false;
  const ev = { preventDefault() { prevented = true; }, shiftKey: false, ...event };
  fns.forEach((fn) => fn(ev));
  return { prevented };
}
function fireInput(env, id) {
  const el = env.elements[id];
  assert(el && typeof el._listeners.input === "function", `no input listener on #${id}`);
  el._listeners.input();
}

// The dialog's rendered text (headings, body, table) — walks the tree, so the
// test asserts what the user would read.
function dialogText(el) {
  let out = el && el.textContent ? el.textContent : "";
  for (const child of el.children) out += ` ${dialogText(child)}`;
  return out;
}

// ---- scenario 1: Help opens from the start screen ──────────────────────────

await check("Help opens from the start screen; Back closes it and returns focus to Help", async () => {
  const env = installGlobals();
  await importMain();
  const help = env.elements.help;
  const start = env.elements.start;
  env.elements["help-btn"]._listeners.click();
  assert(help.classList.contains("active"), "Help did not open from the start screen");
  assert(help.getAttribute("aria-hidden") === "false", "Help aria-hidden was not set to false");
  assert(help.inert === false, "Help itself is a dialog, not inert");
  assert(start.inert === true, "the start screen should be inert while Help is open");
  assert(start.getAttribute("aria-hidden") === "true", "the start screen was not marked aria-hidden");
  assert(env.document.activeElement === env.elements["help-done-btn"], "the Back button was not focused when Help opened");
  env.elements["help-done-btn"]._listeners.click();
  assert(!help.classList.contains("active"), "Help stayed open after Back");
  assert(help.getAttribute("aria-hidden") === "true", "Help aria-hidden was not set back to true");
  assert(start.inert === false, "the start screen was not restored after Back");
  assert(start.getAttribute("aria-hidden") === undefined, "the start screen kept an aria-hidden attribute");
  assert(env.document.activeElement === env.elements["help-btn"], "focus did not return to the Help opener");
});

// ---- scenario 2: Settings opens from the start screen ──────────────────────

await check("Settings opens from the start screen and Done closes it", async () => {
  const env = installGlobals();
  await importMain();
  const settings = env.elements.settings;
  env.elements["settings-btn"]._listeners.click();
  assert(settings.classList.contains("active"), "Settings did not open from the start screen");
  assert(settings.getAttribute("aria-hidden") === "false", "Settings aria-hidden was not set to false");
  assert(env.document.activeElement === env.elements["sound-input"], "the first control was not focused when Settings opened");
  assert(env.elements["sound-input"].checked === true, "the default sound toggle did not reflect the stored default");
  assert(env.elements["volume-input"].value === "70", `the default volume did not load into the slider (${env.elements["volume-input"].value})`);
  assert(env.elements["volume-value"].textContent === "70%", `the readout did not reflect the stored volume (${env.elements["volume-value"].textContent})`);
  env.elements["settings-done-btn"]._listeners.click();
  assert(!settings.classList.contains("active"), "Settings stayed open after Done");
  assert(env.document.activeElement === env.elements["settings-btn"], "focus did not return to the Settings opener");
});

// ---- scenario 3: live apply + persistence ──────────────────────────────────

await check("changing the volume and sound live-applies and persists in browser storage", async () => {
  const env = installGlobals();
  await importMain();
  env.elements["settings-btn"]._listeners.click();
  const volume = env.elements["volume-input"];
  volume.value = "30";
  fireInput(env, "volume-input");
  assert(env.elements["volume-value"].textContent === "30%", `the readout did not follow the live change (${env.elements["volume-value"].textContent})`);
  assert(env.storage.getItem(STORAGE_KEY) !== null, "no settings were written to storage");
  const stored = JSON.parse(env.storage.getItem(STORAGE_KEY));
  assert(stored.volume === 0.3, `stored volume was ${stored.volume}`);
  assert(stored.sound === true, `stored sound was ${stored.sound} (the volume change must not touch sound)`);
  // the sound toggle applies live too — off, before the dialog closes
  const sound = env.elements["sound-input"];
  sound.checked = false;
  fireInput(env, "sound-input");
  const stored2 = JSON.parse(env.storage.getItem(STORAGE_KEY));
  assert(stored2.sound === false, `stored sound was ${stored2.sound}`);
  assert(stored2.volume === 0.3, "the sound toggle must not clobber the volume");
  // leaving the dialog does not rewrite storage
  env.elements["settings-done-btn"]._listeners.click();
  assert(env.storage.getItem(STORAGE_KEY) === JSON.stringify({ sound: false, volume: 0.3 }),
    `Done rewrote storage: ${env.storage.getItem(STORAGE_KEY)}`);
});

await check("volume boundaries 0% and 100% apply live and persist", async () => {
  const env = installGlobals();
  await importMain();
  env.elements["settings-btn"]._listeners.click();
  const volume = env.elements["volume-input"];

  volume.value = "0";
  fireInput(env, "volume-input");
  assert(env.elements["volume-value"].textContent === "0%",
    `the readout did not follow 0% (${env.elements["volume-value"].textContent})`);
  assert(env.storage.getItem(STORAGE_KEY) !== null, "no settings were written to storage");
  assert(JSON.parse(env.storage.getItem(STORAGE_KEY)).volume === 0,
    `stored volume was ${JSON.parse(env.storage.getItem(STORAGE_KEY)).volume}`);

  volume.value = "100";
  fireInput(env, "volume-input");
  assert(env.elements["volume-value"].textContent === "100%",
    `the readout did not follow 100% (${env.elements["volume-value"].textContent})`);
  assert(JSON.parse(env.storage.getItem(STORAGE_KEY)).volume === 1,
    `stored volume was ${JSON.parse(env.storage.getItem(STORAGE_KEY)).volume}`);
  env.elements["settings-done-btn"]._listeners.click();
});

await check("settings persist across a reload — a fresh boot reflects them", async () => {
  const env = installGlobals();
  await importMain();
  env.elements["settings-btn"]._listeners.click();
  env.elements["volume-input"].value = "42";
  fireInput(env, "volume-input");
  env.elements["sound-input"].checked = false;
  fireInput(env, "sound-input");
  env.elements["settings-done-btn"]._listeners.click();
  // a reload: fresh main.js booted over a fresh fake DOM sharing the persisted
  // values — the dialog must reflect the stored settings.
  const env2 = installGlobals(Object.fromEntries(env.storage._store));
  await importMain();
  assert(env2.elements["settings-btn"], "settings button missing after reload");
  env2.elements["settings-btn"]._listeners.click();
  assert(env2.elements["volume-input"].value === "42",
    `the persisted volume did not reload into the slider (${env2.elements["volume-input"].value})`);
  assert(env2.elements["volume-value"].textContent === "42%",
    `the persisted readout did not reload (${env2.elements["volume-value"].textContent})`);
  assert(env2.elements["sound-input"].checked === false, "the persisted sound toggle did not reload");
});

// ---- scenario 4: Help content ──────────────────────────────────────────────

await check("Help lists every control, the scoring table and the 3-HP rule", async () => {
  const env = installGlobals();
  await importMain();
  env.elements["help-btn"]._listeners.click();
  const help = env.elements.help;
  const text = dialogText(help);
  const lower = text.toLowerCase();
  for (const word of ["move", "thrust", "rotate", "shoot", "full screen", "pause"]) {
    assert(lower.includes(word), `Help is missing the "${word}" control: ${text}`);
  }
  for (const word of ["Large asteroid", "Medium asteroid", "Small asteroid", "Drone"]) {
    assert(text.includes(word), `the scoring table is missing ${word}: ${text}`);
  }
  for (const pts of ["20", "10", "5", "25"]) {
    assert(text.includes(pts), `the scoring table is missing point value ${pts}: ${text}`);
  }
  assert(text.includes("3 HP"), `the 3-HP rule is missing: ${text}`);
  // the render must match the pure content contract (one source of truth)
  for (const row of HELP_CONTENT.scoring) {
    const expected = `${row.label} ${row.points}`;
    assert(text.includes(row.label), `rendered scoring missing ${expected}`);
  }
});

// ---- scenario 5: dialogs open from the pause menu (the shared seam) ───────

await check("Help and Settings open from the pause menu via the shared seam and close back to it", async () => {
  const env = installGlobals();
  const module = await importMain();
  assert(typeof module.openScreen === "function", "main.js must export the shared dialog seam");
  assert(typeof module.closeScreen === "function", "main.js must export the shared dialog seam");

  // the pause menu does not exist yet (#205) — the test builds the exact opener the
  // pause menu will wire: a dialog-role overlay with Help/Settings buttons.
  const pauseEl = new FakeEl("div", "pause");
  pauseEl.attachClassList();
  pauseEl.classSet.add("pause");
  pauseEl.setAttribute("aria-hidden", "true");
  pauseEl.setAttribute("role", "dialog");
  const pauseHelpBtn = new FakeEl("button", "pause-help-btn", "Help");
  pauseHelpBtn.attachClassList();
  const pauseSettingsBtn = new FakeEl("button", "pause-settings-btn", "Settings");
  pauseSettingsBtn.attachClassList();
  pauseEl.appendChild(pauseHelpBtn);
  pauseEl.appendChild(pauseSettingsBtn);

  // Help path — the same call the pause menu will make
  module.openScreen("help", pauseHelpBtn, pauseEl);
  const help = env.elements.help;
  assert(help.classList.contains("active"), "Help did not open from the pause menu");
  assert(pauseEl.inert === true, "the pause menu should be inert under the Help dialog");
  assert(pauseEl.getAttribute("aria-hidden") === "true", "the pause menu was not marked aria-hidden");
  assert(env.document.activeElement === env.elements["help-done-btn"], "Help did not focus its Back button");
  module.closeScreen();
  assert(!help.classList.contains("active"), "Help stayed open after the shared close");
  assert(pauseEl.inert === false, "the pause menu was not restored after closing Help");
  assert(pauseEl.getAttribute("aria-hidden") === "true", "the pause menu lost its original aria-hidden");
  assert(env.document.activeElement === pauseHelpBtn, "focus did not return to the Help opener");

  // Settings path — same seam, same behaviour
  module.openScreen("settings", pauseSettingsBtn, pauseEl);
  const settings = env.elements.settings;
  assert(settings.classList.contains("active"), "Settings did not open from the pause menu");
  assert(pauseEl.inert === true, "the pause menu should be inert under the Settings dialog");
  module.closeScreen();
  assert(!settings.classList.contains("active"), "Settings stayed open after the shared close");
  assert(pauseEl.inert === false, "the pause menu was not restored after closing Settings");
  assert(env.document.activeElement === pauseSettingsBtn, "focus did not return to the Settings opener");

  // Escape with a dialog open closes the dialog (never the game/menu)
  module.openScreen("settings", pauseSettingsBtn, pauseEl);
  fireKeyDown(env, { key: "Escape", code: "Escape" });
  assert(!settings.classList.contains("active"), "Escape did not close Settings");
  assert(pauseEl.inert === false, "the pause menu was not restored after Escape");
  assert(env.document.activeElement === pauseSettingsBtn, "Escape did not return focus to the Settings opener");
});

// ---- scenario 6: focus trap ────────────────────────────────────────────────

await check("the Settings dialog traps Tab — steps, wraps, ignores non-Tab, pulls escaped focus back", async () => {
  const env = installGlobals();
  await importMain();
  env.elements["settings-btn"]._listeners.click();
  const sound = env.elements["sound-input"];
  const volume = env.elements["volume-input"];
  const done = env.elements["settings-done-btn"];
  assert(env.document.activeElement === sound, "the first control was not focused when Settings opened");

  const nonTab = fireKeyDown(env, { key: "Space", code: "Space" });
  assert(!nonTab.prevented, "a non-Tab key was intercepted by the trap");
  assert(env.document.activeElement === sound, "focus moved on a non-Tab key");

  fireKeyDown(env, { key: "Tab", code: "Tab" });
  assert(env.document.activeElement === volume, "Tab did not move focus to the volume slider");
  fireKeyDown(env, { key: "Tab", code: "Tab" });
  assert(env.document.activeElement === done, "Tab did not move focus to Done");
  fireKeyDown(env, { key: "Tab", code: "Tab" });
  assert(env.document.activeElement === sound, "Tab did not wrap from Done back to the sound toggle");

  const shiftBack = fireKeyDown(env, { key: "Tab", code: "Tab", shiftKey: true });
  assert(shiftBack.prevented, "Shift+Tab on the first control was not prevented");
  assert(env.document.activeElement === done, "Shift+Tab did not wrap from the sound toggle back to Done");

  // focus escaped the dialog (e.g. a click landed outside it) — the next Tab
  // must pull focus back to the first control through the document handler
  env.elements["settings-btn"].focus();
  const { prevented } = fireKeyDown(env, { key: "Tab", code: "Tab" });
  assert(prevented, "Tab with focus outside the dialog was not prevented");
  assert(env.document.activeElement === sound, "Tab did not pull focus back into the dialog");
});

await check("the Help dialog traps Tab — wraps, ignores non-Tab keys, pulls escaped focus back", async () => {
  const env = installGlobals();
  await importMain();
  env.elements["help-btn"]._listeners.click();
  const back = env.elements["help-done-btn"];
  assert(env.document.activeElement === back, "the Back button (first focusable) was not focused when Help opened");

  const nonTab = fireKeyDown(env, { key: "ArrowRight", code: "ArrowRight" });
  assert(!nonTab.prevented, "a non-Tab key was intercepted by the trap");
  assert(env.document.activeElement === back, "focus moved on a non-Tab key");

  const tab = fireKeyDown(env, { key: "Tab", code: "Tab" });
  assert(tab.prevented, "Tab was not prevented");
  assert(env.document.activeElement === back, "Tab did not keep focus inside the dialog");

  // focus escaped the dialog — the next Tab must pull it back in
  env.elements["help-btn"].focus();
  const { prevented } = fireKeyDown(env, { key: "Tab", code: "Tab" });
  assert(prevented, "Tab with focus outside the dialog was not prevented");
  assert(env.document.activeElement === back, "Tab did not pull focus back into the dialog");
});

// ---- scenario 7: dialog guard on the document handler ──────────────────────

await check("the document handler never starts the game (or restarts a run) while a dialog is open", async () => {
  const env = installGlobals();
  await importMain();
  env.elements["help-btn"]._listeners.click();
  assert(env.elements.help.classList.contains("active"), "Help did not open");
  const start = env.elements.start;
  fireKeyDown(env, { key: "Enter", code: "Enter", target: env.elements["help-done-btn"] });
  assert(!start.classList.contains("hidden"), "Enter started the game while the dialog was open");
  assert(env.elements.help.classList.contains("active"), "Help was closed by Enter");
});

// ---- scenario 8: Help content renders into the DOM ──────────────────────────

await check("renderHelp builds the goal, controls, scoring table and hull rule into the dialog body", () => {
  const env = installGlobals();
  const body = new FakeEl("div", "help-body");
  body.attachClassList();
  renderHelp(body);
  const text = dialogText(body);
  assert(text.includes(HELP_CONTENT.goal.slice(0, 40)), "the goal did not render");
  for (const c of HELP_CONTENT.controls) assert(text.includes(c.keys.split(" ")[0]), `missing control ${c.keys}`);
  for (const row of HELP_CONTENT.scoring) assert(text.includes(row.label) && text.includes(String(row.points)), `missing scoring row ${row.label}`);
  assert(text.includes("3 HP"), "the hull rule did not render");
  // the goal and controls are frozen data — the product never drifts
  assert(Object.isFrozen(HELP_CONTENT.controls), "the controls list is not frozen");
});

await check("renderControlsSummary renders the Start line and one span per locked control row", () => {
  const env = installGlobals();
  const el = new FakeEl("div", "controls-summary");
  el.attachClassList();
  renderControlsSummary(el);
  assert(el.children.length === HELP_CONTENT.controls.length + 1,
    `expected 1 Start line + ${HELP_CONTENT.controls.length} control spans, got ${el.children.length}`);
  const start = el.children[0];
  const startText = dialogText(start);
  assert(startText.includes("Enter"), `the Start line is missing Enter: ${startText}`);
  assert(startText.includes("or click"), `the Start line is missing "or click": ${startText}`);
  assert(startText.includes("Start"), `the Start line is missing Start: ${startText}`);
  for (let i = 0; i < HELP_CONTENT.controls.length; i += 1) {
    const control = HELP_CONTENT.controls[i];
    const row = el.children[i + 1];
    const rowText = dialogText(row);
    assert(rowText.includes(control.keys), `row ${i} is missing the keys "${control.keys}": ${rowText}`);
    const split = control.action.indexOf(" — ");
    const lead = split === -1 ? control.action : control.action.slice(0, split);
    assert(rowText.includes(lead), `row ${i} is missing the action lead "${lead}": ${rowText}`);
  }
  // re-rendering replaces the summary — a stale span must never survive
  renderControlsSummary(el);
  assert(el.children.length === HELP_CONTENT.controls.length + 1, "a re-render left stale spans");
});

console.log(`\n${failures === 0 ? "ALL PASSED" : "FAILURES"} — ${failures} failed`);
process.exit(failures ? 1 : 0);
