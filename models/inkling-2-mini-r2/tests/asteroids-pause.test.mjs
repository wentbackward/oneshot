#!/usr/bin/env node
// tests/asteroids-pause.test.mjs — the pause menu, focus loss and fullscreen (issue #205).
// Hermetic: fake DOM + fake canvas + fake storage, no network, no real browser.
//
// Covers the acceptance criteria:
//   - Esc or P opens the pause menu and freezes the game — no game key works while
//     it is open (Enter/R cannot start or restart) and the painted scene stays
//     visible behind the menu;
//   - window blur / focus loss opens the same menu;
//   - Resume closes and resumes (the game is live again — Esc reopens the menu);
//   - Restart resets the run without a page reload and closes the menu;
//   - F toggles fullscreen from anywhere (start screen, world, pause menu, dialog)
//     without disturbing the menu;
//   - the menu carries working Resume/Restart/Help/Settings buttons and an Exit
//     link that is a menu item (the href/tagName pin is review-verified once;
//     the structural order pin stays);
//   - the menu is keyboard-complete with visible focus (Tab traps, wraps, pulls
//     escaped focus back, non-Tab passes through);
//   - on coarse pointers a small pause button is visible in the HUD and opens the
//     same menu (the CSS visibility is review-verified, the wiring is pinned).
//
// Run: node tests/asteroids-pause.test.mjs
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

// ---- fake storage ──────────────────────────────────────────────────────────
function fakeStorage(seed = {}) {
  const store = new Map(Object.entries(seed));
  return {
    getItem(key) { return store.has(key) ? store.get(key) : null; },
    setItem(key, value) { store.set(key, String(value)); },
    removeItem(key) { store.delete(key); },
    _store: store,
  };
}

// ---- fake canvas context ───────────────────────────────────────────────────
function makeFakeCtx() {
  const ctx = { calls: [] };
  for (const name of [
    "fillRect", "strokeRect", "beginPath", "moveTo", "lineTo", "stroke",
    "arc", "fill", "closePath", "fillText", "save", "restore",
    "translate", "rotate", "clearRect",
  ]) {
    ctx[name] = (...a) => ctx.calls.push([name, ...a]);
  }
  ctx.fillStyle = "";
  ctx.strokeStyle = "";
  ctx.lineWidth = 1;
  ctx.globalAlpha = 1;
  ctx.font = "";
  ctx.textAlign = "";
  return ctx;
}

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
  get textContent() { return this._text ?? ""; }
  set textContent(v) {
    this._text = String(v);
    for (const child of this.children) child._parent = null;
    this.children = [];
  }
  set className(v) {
    this.classSet = new Set(String(v).split(/\s+/).filter(Boolean));
  }
  get className() { return [...this.classSet].join(" "); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  removeAttribute(k) { delete this.attrs[k]; }
  getAttribute(k) { return this.attrs[k]; }
  appendChild(child) {
    child._parent = this;
    this.children.push(child);
    return child;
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
  getContext() {
    if (!this._ctx) this._ctx = makeFakeCtx();
    return this._ctx;
  }
}

function installGlobals(seed = {}) {
  const elements = {};
  const docHandlers = {};
  const winHandlers = {};
  const storage = fakeStorage(seed);

  // Mirror the shipped markup (asteroids/index.html): the ids the product declares
  // return a node; an unknown id returns null so a missing-id regression surfaces.
  const DECLARED_IDS = new Set([
    "start", "controls-summary", "best-start", "start-btn", "help-btn", "settings-btn", "exit-link",
    "world", "scene",
    "game-over", "over-score", "over-best",
    "help", "help-heading", "help-body", "help-done-btn",
    "settings", "settings-heading", "sound-input", "volume-input", "volume-value", "settings-done-btn",
    "pause", "pause-heading", "resume-btn", "restart-btn", "pause-help-btn", "pause-settings-btn",
    "pause-exit-link", "pause-btn",
  ]);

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

  const documentFake = {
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
      if (!DECLARED_IDS.has(id)) return null;
      const tag = id === "scene"
        ? "canvas"
        : (id === "pause-exit-link" || id === "exit-link") ? "a"
        : /-btn$/.test(id) ? "button" : "div";
      const el = new FakeEl(tag, id);
      el.attachClassList();
      elements[id] = el;
      // Nest the pause overlay's five menu items inside the .pause-menu list,
      // exactly as the shipped markup does — the focus trap and the walk in the
      // assertions only work over the real tree.
      if (id === "pause") {
        el.classSet.add("pause");
        el.setAttribute("role", "dialog");
        el.setAttribute("aria-modal", "true");
        el.setAttribute("aria-hidden", "true");
        const card = new FakeEl("div", null);
        card.attachClassList();
        const heading = new FakeEl("h2", "pause-heading", "Paused");
        heading.attachClassList();
        const list = new FakeEl("ul", null);
        list.attachClassList();
        list.classSet.add("pause-menu");
        const nested = [
          ["resume-btn", "menu-btn primary"],
          ["restart-btn", "menu-btn"],
          ["pause-help-btn", "menu-btn"],
          ["pause-settings-btn", "menu-btn"],
          ["pause-exit-link", "menu-btn exit-link"],
        ];
        for (const [childId, classes] of nested) {
          const li = new FakeEl("li", null);
          li.attachClassList();
          const child = documentFake.getElementById(childId);
          child.classSet = new Set(classes.split(/\s+/));
          if (childId === "pause-exit-link") child.setAttribute("href", "../../../index.html");
          li.appendChild(child);
          list.appendChild(li);
        }
        card.appendChild(heading);
        card.appendChild(list);
        el.appendChild(card);
      }
      return el;
    },
    _fullscreenElement: null,
    exitFullscreen() { this._fullscreenElement = null; return undefined; },
  };
  Object.defineProperty(documentFake, "fullscreenElement", {
    configurable: true,
    get() { return this._fullscreenElement; },
  });
  documentElement.requestFullscreen = () => {
    documentFake._fullscreenElement = documentElement;
    return undefined;
  };
  globalThis.document = documentFake;

  return { elements, storage, docHandlers, winHandlers, documentElement, document: documentFake };
}

let importSeq = 0;
async function importMain() {
  return await import(`../asteroids/main.js?scenario=${++importSeq}`);
}

function fireKeyDown(env, event) {
  const fns = env.docHandlers.keydown || [];
  assert(fns.length > 0, "no document keydown handler registered");
  let prevented = false;
  const ev = { preventDefault() { prevented = true; }, shiftKey: false, target: null, ...event };
  fns.forEach((fn) => fn(ev));
  return { prevented };
}
function fireBlur(env) {
  for (const fn of env.winHandlers.blur || []) fn();
}
function startGame(env) {
  env.elements["start-btn"]._listeners.click();
}

// ---- scenario 1: Esc opens the pause menu and freezes the game ────────────

await check("Esc opens the pause menu and freezes the game; the scene stays visible behind it", async () => {
  const env = installGlobals();
  const module = await importMain();
  startGame(env);
  const canvas = env.elements.scene;
  assert(canvas._ctx && canvas._ctx.calls.some(([n]) => n === "fillRect"), "the scene was not painted");
  assert(env.elements.world.classList.contains("active"), "the world was not active after Start");

  // a non-default run state, so the freeze is observable
  module.run.hud.score = 42;
  module.run.hud.hull = 1;
  const paints = canvas._ctx.calls.filter(([n]) => n === "fillRect").length;

  fireKeyDown(env, { key: "Escape", code: "Escape" });
  const pause = env.elements.pause;
  assert(pause.classList.contains("active"), "the pause menu did not open on Escape");
  assert(pause.getAttribute("aria-hidden") === "false", "the pause menu was not marked aria-hidden=false");
  assert(module.isPaused() === true, "isPaused() reported the game as live");
  assert(env.elements.world.classList.contains("active"), "the world was hidden behind the menu");
  assert(env.elements.world.getAttribute("aria-hidden") === "false", "the world lost its aria-hidden");
  assert(canvas._ctx.calls.filter(([n]) => n === "fillRect").length === paints, "the scene was repainted while paused");
  assert(env.document.activeElement === env.elements["resume-btn"], "Resume was not focused when the menu opened");

  // the game must not advance while the menu is open
  fireKeyDown(env, { key: "Enter", code: "Enter" });
  fireKeyDown(env, { key: "r", code: "KeyR" });
  assert(module.run.hud.score === 42, "the score moved while paused");
  assert(module.run.hud.hull === 1, "the hull moved while paused");
  assert(module.run.over === false, "the run went over while paused");
  assert(pause.classList.contains("active"), "the menu closed while the game was paused");
});

// ---- scenario 2: P opens the menu too ──────────────────────────────────────

await check("P opens the pause menu too", async () => {
  const env = installGlobals();
  await importMain();
  startGame(env);
  fireKeyDown(env, { key: "p", code: "KeyP" });
  assert(env.elements.pause.classList.contains("active"), "the pause menu did not open on P");
  assert(env.elements.pause.getAttribute("aria-hidden") === "false", "the pause menu was not marked aria-hidden=false");
});

// ---- scenario 3: the menu cannot open before Start ─────────────────────────

await check("Esc, P and window blur open no pause menu before Start", async () => {
  const env = installGlobals();
  const module = await importMain();
  fireKeyDown(env, { key: "Escape", code: "Escape" });
  fireKeyDown(env, { key: "p", code: "KeyP" });
  fireBlur(env);
  assert(!env.elements.pause.classList.contains("active"), "the pause menu opened before Start");
  assert(module.isPaused() === false, "the game is paused before Start");
  assert(env.elements.world.classList.contains("active") === false, "the world activated before Start");
});

// ---- scenario 4: the menu cannot open after Game Over ─────────────────────

await check("Esc, P and window blur open no pause menu after Game Over", async () => {
  const env = installGlobals();
  const module = await importMain();
  startGame(env);
  module.run.over = true; // the run ended — the game is over, not live
  fireKeyDown(env, { key: "Escape", code: "Escape" });
  fireKeyDown(env, { key: "p", code: "KeyP" });
  fireBlur(env);
  assert(!env.elements.pause.classList.contains("active"), "the pause menu opened after Game Over");
  assert(module.isPaused() === false, "the game is paused after Game Over");
});

// ---- scenario 5: window blur opens the same menu ──────────────────────────

await check("window blur opens the same menu and a second blur is a no-op", async () => {
  const env = installGlobals();
  await importMain();
  startGame(env);
  fireBlur(env);
  const pause = env.elements.pause;
  assert(pause.classList.contains("active"), "window blur did not open the pause menu");
  assert(pause.getAttribute("aria-hidden") === "false", "the pause menu was not marked aria-hidden=false");
  assert(env.document.activeElement === env.elements["resume-btn"], "Resume was not focused after blur");
  fireBlur(env);
  assert(pause.classList.contains("active"), "the menu closed on the second blur");
  assert(pause.getAttribute("aria-hidden") === "false", "the menu was not left open");
});

// ---- scenario 6: resume closes and resumes ─────────────────────────────────

await check("Resume closes the menu and resumes the game", async () => {
  const env = installGlobals();
  const module = await importMain();
  startGame(env);
  fireKeyDown(env, { key: "Escape", code: "Escape" });
  assert(env.elements.pause.classList.contains("active"), "the pause menu did not open");
  env.elements["resume-btn"]._listeners.click();
  assert(!env.elements.pause.classList.contains("active"), "Resume left the menu open");
  assert(env.elements.pause.getAttribute("aria-hidden") === "true", "the pause menu was not marked aria-hidden=true");
  assert(module.isPaused() === false, "the game is still paused after Resume");
  assert(env.document.activeElement === env.elements.world, "focus did not return to the world");
  assert(env.elements.world.classList.contains("active"), "the world went hidden on resume");
  // the game is live again — Esc reopens the menu
  fireKeyDown(env, { key: "Escape", code: "Escape" });
  assert(env.elements.pause.classList.contains("active"), "the menu did not reopen after resume");
});

// ---- scenario 7: Esc toggles the menu closed ───────────────────────────────

await check("Esc closes the open menu (the Escape key toggles it)", async () => {
  const env = installGlobals();
  const module = await importMain();
  startGame(env);
  fireKeyDown(env, { key: "Escape", code: "Escape" });
  assert(env.elements.pause.classList.contains("active"), "the pause menu did not open");
  fireKeyDown(env, { key: "Escape", code: "Escape" });
  assert(!env.elements.pause.classList.contains("active"), "Esc did not close the menu");
  assert(module.isPaused() === false, "the game stayed paused after Esc");
  assert(env.document.activeElement === env.elements.world, "focus did not return to the world");
});

// ---- scenario 8: restart resets the run without a reload ───────────────────

await check("Restart resets the run without a reload and closes the menu", async () => {
  const env = installGlobals();
  const module = await importMain();
  startGame(env);
  module.run.hud.score = 42;
  module.run.hud.hull = 1;
  module.run.best = 42;
  fireKeyDown(env, { key: "Escape", code: "Escape" });
  assert(env.elements.pause.classList.contains("active"), "the pause menu did not open");
  env.elements["restart-btn"]._listeners.click();
  assert(!env.elements.pause.classList.contains("active"), "Restart left the menu open");
  assert(module.run.hud.score === 0, `the score was not reset (${module.run.hud.score})`);
  assert(module.run.hud.hull === 3, `the hull was not reset (${module.run.hud.hull})`);
  assert(module.run.over === false, "the run is still marked over after Restart");
  assert(env.elements.world.classList.contains("active"), "the world was lost on Restart");
  assert(env.elements["start"].classList.contains("hidden"), "the start screen came back — a reload happened");
  assert(env.document.activeElement === env.elements.world, "focus did not return to the world");
  // the best survives the restart (the restart never rewrites storage)
  assert(env.elements["best-start"].textContent === "BEST 42",
    `the best line was not preserved (${env.elements["best-start"].textContent})`);
});

// ---- scenario 9: F toggles fullscreen from anywhere ────────────────────────

await check("F toggles fullscreen from anywhere without disturbing the menu", async () => {
  const env = installGlobals();
  await importMain();
  // from the start screen (before Start)
  fireKeyDown(env, { key: "F", code: "KeyF" });
  assert(env.document.fullscreenElement === env.document.documentElement, "F did not enter fullscreen from the start screen");
  fireKeyDown(env, { key: "F", code: "KeyF" });
  assert(env.document.fullscreenElement === null, "F did not exit fullscreen from the start screen");

  startGame(env);
  fireKeyDown(env, { key: "Escape", code: "Escape" });
  assert(env.elements.pause.classList.contains("active"), "the pause menu did not open");
  // from the pause menu — the menu must not move
  fireKeyDown(env, { key: "F", code: "KeyF" });
  assert(env.document.fullscreenElement === env.document.documentElement, "F did not enter fullscreen from the menu");
  assert(env.elements.pause.classList.contains("active"), "F disturbed the menu (it closed)");
  fireKeyDown(env, { key: "F", code: "KeyF" });
  assert(env.document.fullscreenElement === null, "F did not exit fullscreen from the menu");
  assert(env.elements.pause.classList.contains("active"), "F disturbed the menu (it closed)");

  // from a dialog opened over the pause menu
  env.elements["pause-help-btn"]._listeners.click();
  assert(env.elements.help.classList.contains("active"), "Help did not open over the menu");
  fireKeyDown(env, { key: "F", code: "KeyF" });
  assert(env.elements.help.classList.contains("active"), "F closed the dialog");
  assert(env.elements.pause.classList.contains("active"), "F closed the menu");
  assert(env.document.fullscreenElement === env.document.documentElement, "F did not enter fullscreen from the dialog");
  fireKeyDown(env, { key: "Escape", code: "Escape" });
});

// ---- scenario 10: the menu carries working buttons + an Exit link ──────────

await check("the menu carries working Resume/Restart/Help/Settings buttons and an Exit link", async () => {
  const env = installGlobals();
  await importMain();
  // hidden until the menu opens
  const pause = env.elements.pause;
  assert(!pause.classList.contains("active"), "the menu was active at boot");
  assert(pause.getAttribute("aria-hidden") === "true", "the menu was not marked aria-hidden=true at boot");
  const exitLink = env.elements["pause-exit-link"];
  assert(exitLink.classList.contains("menu-btn"), "the Exit link must be a menu item");

  startGame(env);
  fireKeyDown(env, { key: "Escape", code: "Escape" });
  const items = pause.querySelectorAll(".menu-btn");
  assert(items.length === 5, `the menu carries ${items.length} items, not 5`);
  assert(items.map((el) => el.id).join(",") === "resume-btn,restart-btn,pause-help-btn,pause-settings-btn,pause-exit-link",
    `menu items in the wrong order: ${items.map((el) => el.id).join(",")}`);

  // Help opens the shared dialog over the menu and closes back to it
  env.elements["pause-help-btn"]._listeners.click();
  assert(env.elements.help.classList.contains("active"), "Help did not open from the menu");
  assert(pause.inert === true, "the menu was not inert under the Help dialog");
  assert(env.elements.help.getAttribute("aria-hidden") === "false", "the dialog was not marked aria-hidden=false");
  fireKeyDown(env, { key: "Escape", code: "Escape" });
  assert(!env.elements.help.classList.contains("active"), "Escape did not close the Help dialog");
  assert(pause.inert === false, "the menu was not restored after closing the dialog");
  assert(pause.getAttribute("aria-hidden") === "false", "the menu lost its aria-hidden=false");
  assert(env.document.activeElement === env.elements["pause-help-btn"], "focus did not return to the Help opener");

  // Settings opens the same way
  env.elements["pause-settings-btn"]._listeners.click();
  assert(env.elements.settings.classList.contains("active"), "Settings did not open from the menu");
  env.elements["settings-done-btn"]._listeners.click();
  assert(!env.elements.settings.classList.contains("active"), "Settings did not close");
  assert(pause.inert === false, "the menu was not restored after closing the dialog");
  assert(env.document.activeElement === env.elements["pause-settings-btn"], "focus did not return to the Settings opener");
});

// ---- scenario 11: the menu is keyboard-complete with visible focus ─────────

await check("Tab steps through the menu in order, wraps at both ends and pulls escaped focus back", async () => {
  const env = installGlobals();
  await importMain();
  startGame(env);
  fireKeyDown(env, { key: "Escape", code: "Escape" });
  assert(env.document.activeElement === env.elements["resume-btn"], "Resume was not focused when the menu opened");

  const nonTab = fireKeyDown(env, { key: "Space", code: "Space" });
  assert(!nonTab.prevented, "a non-Tab key was intercepted by the trap");
  assert(env.document.activeElement === env.elements["resume-btn"], "focus moved on a non-Tab key");

  fireKeyDown(env, { key: "Tab", code: "Tab" });
  assert(env.document.activeElement === env.elements["restart-btn"], "Tab did not move focus to Restart");
  fireKeyDown(env, { key: "Tab", code: "Tab" });
  assert(env.document.activeElement === env.elements["pause-help-btn"], "Tab did not move focus to Help");
  fireKeyDown(env, { key: "Tab", code: "Tab" });
  assert(env.document.activeElement === env.elements["pause-settings-btn"], "Tab did not move focus to Settings");
  fireKeyDown(env, { key: "Tab", code: "Tab" });
  assert(env.document.activeElement === env.elements["pause-exit-link"], "Tab did not move focus to the Exit link");
  fireKeyDown(env, { key: "Tab", code: "Tab" });
  assert(env.document.activeElement === env.elements["resume-btn"], "Tab did not wrap from the Exit link back to Resume");
  fireKeyDown(env, { key: "Tab", code: "Tab", shiftKey: true });
  assert(env.document.activeElement === env.elements["pause-exit-link"], "Shift+Tab did not wrap back from Resume to the Exit link");

  // focus escaped the menu (e.g. a click landed outside it) — the next Tab pulls it back
  env.elements.world.focus();
  const { prevented } = fireKeyDown(env, { key: "Tab", code: "Tab" });
  assert(prevented, "Tab with focus outside the menu was not prevented");
  assert(env.document.activeElement === env.elements["resume-btn"], "Tab did not pull focus back into the menu");
});

// ---- scenario 12: the touch HUD button opens the same menu ────────────────

await check("the HUD pause button opens the same menu and is idempotent", async () => {
  const env = installGlobals();
  const module = await importMain();
  startGame(env);
  assert(env.elements.pause.classList.contains("active") === false, "the menu was open at boot");
  env.elements["pause-btn"]._listeners.click();
  assert(env.elements.pause.classList.contains("active"), "the HUD pause button did not open the menu");
  assert(module.isPaused() === true, "the HUD pause button did not pause the game");
  assert(env.document.activeElement === env.elements["resume-btn"], "Resume was not focused");
  // a second press does not disturb the open menu
  env.elements["pause-btn"]._listeners.click();
  assert(env.elements.pause.classList.contains("active"), "the menu closed on the second press");
  assert(module.isPaused() === true, "the game was unpaused on the second press");
});

// ---- scenario 13: blur while the menu is open is a no-op ───────────────────

await check("window blur while the menu is open does not double-open or close it", async () => {
  const env = installGlobals();
  const module = await importMain();
  startGame(env);
  fireKeyDown(env, { key: "Escape", code: "Escape" });
  assert(env.elements.pause.classList.contains("active"), "the pause menu did not open");
  fireBlur(env);
  assert(env.elements.pause.classList.contains("active"), "the menu closed on blur");
  assert(module.isPaused() === true, "blur unpaused the game");
});

// ---- scenario 14: a held key (auto-repeat) never toggles anything ─────────

await check("a held key (auto-repeat) never toggles fullscreen, the menu or the dialog", async () => {
  const env = installGlobals();
  const module = await importMain();
  startGame(env);
  // F: a repeat must not enter/exit fullscreen
  fireKeyDown(env, { key: "F", code: "KeyF", repeat: true });
  assert(env.document.fullscreenElement === null, "a repeat F toggled fullscreen");
  fireKeyDown(env, { key: "F", code: "KeyF" });
  assert(env.document.fullscreenElement === env.document.documentElement, "F did not enter fullscreen");
  fireKeyDown(env, { key: "F", code: "KeyF", repeat: true });
  assert(env.document.fullscreenElement === env.document.documentElement, "a repeat F exited fullscreen");

  // the menu: a held Escape must not close the menu the user is still holding open
  fireKeyDown(env, { key: "Escape", code: "Escape" });
  assert(env.elements.pause.classList.contains("active"), "the menu did not open on Escape");
  fireKeyDown(env, { key: "Escape", code: "Escape", repeat: true });
  assert(env.elements.pause.classList.contains("active"), "a repeat Escape closed the menu");
  assert(module.isPaused() === true, "the game resumed under a held Escape");

  // the dialog-cascade case: a repeat Escape over the open-menu/dialog stack
  // must not close the dialog or cascade through to the menu
  env.elements["pause-help-btn"]._listeners.click();
  assert(env.elements.help.classList.contains("active"), "Help did not open over the menu");
  fireKeyDown(env, { key: "Escape", code: "Escape", repeat: true });
  assert(env.elements.help.classList.contains("active"), "a repeat Escape closed the dialog");
  assert(env.elements.pause.classList.contains("active"), "a repeat Escape closed the menu under the dialog");
});

// ---- scenario 15: the world is inert while the menu is open ────────────────

await check("the world is inert while the menu is open (scene still visible) and restored on close", async () => {
  const env = installGlobals();
  const module = await importMain();
  startGame(env);
  fireKeyDown(env, { key: "Escape", code: "Escape" });
  assert(env.elements.pause.classList.contains("active"), "the menu did not open");
  const world = env.elements.world;
  assert(world.inert === true, "the world was not inert while the menu was open");
  assert(world.getAttribute("aria-hidden") === "false", "the scene lost its aria-hidden=false — the scene must stay visible");

  env.elements["resume-btn"]._listeners.click();
  assert(world.inert === false, "the world stayed inert after Resume");
  assert(world.getAttribute("aria-hidden") === "false", "the world lost its aria-hidden=false after Resume");

  fireKeyDown(env, { key: "Escape", code: "Escape" });
  assert(env.elements.pause.classList.contains("active"), "the menu did not reopen");
  env.elements["restart-btn"]._listeners.click();
  assert(world.inert === false, "the world stayed inert after Restart");
  assert(module.isPaused() === false, "the game stayed paused after Restart");
});

// ---- scenario 16: gameOver() closes the pause menu ────────────────────────

await check("gameOver() closes the pause menu so the Game Over screen is visible", async () => {
  const env = installGlobals();
  const module = await importMain();
  startGame(env);
  fireKeyDown(env, { key: "Escape", code: "Escape" });
  assert(env.elements.pause.classList.contains("active"), "the pause menu did not open");
  assert(env.elements.world.inert === true, "the world was not inert while the menu was open");

  module.gameOver();

  assert(!env.elements.pause.classList.contains("active"), "the pause menu stayed open over the Game Over screen");
  assert(env.elements.pause.getAttribute("aria-hidden") === "true", "the pause menu was not marked aria-hidden=true");
  assert(env.elements.world.inert === false, "the world stayed inert after gameOver()");
  assert(module.run.over === true, "the run was not marked over");
  assert(!env.elements["game-over"].classList.contains("hidden"), "the Game Over screen was not shown");
  assert(env.elements["game-over"].getAttribute("aria-hidden") === "false", "the Game Over screen was not marked aria-hidden=false");
});

console.log(`\n${failures === 0 ? "ALL PASSED" : "FAILURES"} — ${failures} failed`);
process.exit(failures ? 1 : 0);
