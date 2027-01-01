// tests/hotbar-keys.test.mjs — ticket #338, item 2: the number-key
// hotbar path and its preventDefault ownership (the review-307/308
// lineage).
//
// The handler claims the digit press only where it owns it: a mapped
// digit, no modifier, no auto-repeat, the world playing, no form field
// focused. On that path it preventDefaults, so a browser or OS shortcut
// cannot steal the digit before the selection reads it. Everywhere else —
// an unmapped digit, a modified combo the browser consumes (Ctrl/Cmd+digit
// switches tabs), a frozen world, a focused field — the event keeps its
// default behaviour: the proofs read event.defaultPrevented on synthetic
// keydowns, which is exactly what the browser consults.
//
// Hermetic: the shared local static server and system Chrome of
// world-harness.mjs, nothing downloaded at run time. Run from the sandbox
// folder:  node tests/hotbar-keys.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createWorldSession, BROWSER_SKIP_REASON } from "./world-harness.mjs";

// Dispatches one synthetic keydown at `target` (a selector, or null for
// the window — the handler rides window) and reports what the page made
// of it: whether any handler prevented it, the hook's selection and the
// hotbar's single highlight. The event is cancelable, so defaultPrevented
// reads back the handler's claim (or its absence).
async function pressKey(page, code, { target = null, ...mods } = {}) {
  return page.evaluate((code, target, mods) => {
    const node = target ? document.querySelector(target) : window;
    const event = new KeyboardEvent("keydown", { code, bubbles: true, cancelable: true, ...mods });
    node.dispatchEvent(event);
    return {
      prevented: event.defaultPrevented,
      selected: window.mineworld.selected,
      highlighted: Array.from(document.querySelectorAll("#hotbar .slot.is-selected"), (el) => el.dataset.block),
    };
  }, code, target, mods);
}

let cleanSession; // ordinary storage, ordinary boot

before(async () => {
  if (BROWSER_SKIP_REASON) return; // clean gate checkout: no browser library
  cleanSession = await createWorldSession({ width: 900, height: 600 });
  await cleanSession.openWorld({ presentation: false });
});

after(async () => {
  if (cleanSession) await cleanSession.close();
});

test("hotbar keys: the frozen world and a focused field keep their digits — nothing prevented, the selection stands", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = cleanSession.page;
  // The world is frozen behind the start screen: the selection waits for
  // Play, and the digit keeps its default.
  const frozen = await pressKey(page, "Digit1");
  assert.equal(frozen.prevented, false, "a digit on the start screen must not be prevented");
  assert.equal(frozen.selected, "grass", "the frozen world must not move the selection");
  assert.deepEqual(frozen.highlighted, ["grass"], "the highlight must stand on the default slot");
  // A focused settings field keeps its own keys: the digit typed at the
  // input is the field's, not the hotbar's.
  await page.click("#start-settings");
  await page.waitForFunction(() => document.getElementById("settings").hidden === false, { timeout: 8000, polling: 50 });
  await page.focus("#setting-sensitivity");
  const inField = await pressKey(page, "Digit2", { target: "#setting-sensitivity" });
  assert.equal(inField.prevented, false, "a digit at a focused field must not be prevented");
  assert.equal(inField.selected, "grass", "a digit at a focused field must not move the selection");
  await page.keyboard.press("Escape"); // the panel closes back to the start screen
  await page.waitForFunction(() => document.getElementById("settings").hidden === true, { timeout: 8000, polling: 50 });
});

test("hotbar keys: a played digit press is claimed — prevented, and the slot selects and highlights", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = cleanSession.page;
  await cleanSession.play();
  for (const [code, type] of [["Digit1", "grass"], ["Digit2", "dirt"], ["Digit3", "stone"]]) {
    const pressed = await pressKey(page, code);
    assert.equal(pressed.prevented, true, `${code} during play must be prevented`);
    assert.equal(pressed.selected, type, `${code} must select ${type} in the hook`);
    assert.deepEqual(pressed.highlighted, [type], `${code} must highlight exactly the ${type} slot`);
  }
});

test("hotbar keys: an unmapped digit, a modified digit and an auto-repeat keep their default — the page does not handle them, nothing is swallowed", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = cleanSession.page;
  // The selection stands on stone from the previous proof; none of these
  // deliveries may move it, and none may be prevented.
  // An unmapped digit during play is not the hotbar's: it keeps its
  // default (the handled path is the mapped digits only).
  const unmapped = await pressKey(page, "Digit9");
  assert.equal(unmapped.prevented, false, "an unmapped digit must keep the default");
  assert.equal(unmapped.selected, "stone", "an unmapped digit must not move the selection");
  const combos = [
    { code: "Digit1", ctrlKey: true },  // Ctrl+digit: the browser's tab switch
    { code: "Digit2", metaKey: true },  // Cmd+digit: the OS switch
    { code: "Digit3", altKey: true },   // Alt+digit: the menu route
    { code: "Digit1", shiftKey: true }, // Shift+digit: the symbol the layout types
    { code: "Digit2", repeat: true },   // an auto-repeat of a held digit
  ];
  for (const combo of combos) {
    const pressed = await pressKey(page, combo.code, combo);
    const label = Object.entries(combo).filter(([k]) => k !== "code").map(([k, v]) => `${k}=${v}`).join(" ");
    assert.equal(pressed.prevented, false, `${combo.code} with ${label} must keep the default`);
    assert.equal(pressed.selected, "stone", `${combo.code} with ${label} must not move the selection`);
    assert.deepEqual(pressed.highlighted, ["stone"], `${combo.code} with ${label} must leave the highlight`);
  }
  assert.deepEqual(cleanSession.pageErrors, [], "the digit proofs must not raise a page error");
});
