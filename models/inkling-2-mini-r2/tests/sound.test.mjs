#!/usr/bin/env node
// tests/sound.test.mjs — the synthesized break/place sound module (pure ESM,
// hermetic: the AudioContext is injected as a fake). Covers the acceptance
// criterion: sound on/off and volume control the sound module.
// Run: node tests/sound.test.mjs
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

// ---- fake AudioContext ------------------------------------------------------
function makeParam() {
  const p = { calls: [] };
  p.setValueAtTime = (v) => p.calls.push(["set", v]);
  p.exponentialRampToValueAtTime = (v) => p.calls.push(["exp", v]);
  return p;
}
function fakeCtx() {
  const state = { createOscillator: 0, osc: null, gain: null };
  const ctx = {
    state,
    currentTime: 1,
    destination: {},
    createOscillator() {
      state.createOscillator += 1;
      const osc = {
        type: "",
        frequency: makeParam(),
        connected: false,
        startCalled: false,
        stopCalled: false,
        connect() { this.connected = true; },
        start() { this.startCalled = true; },
        stop() { this.stopCalled = true; },
      };
      state.osc = osc;
      return osc;
    },
    createGain() {
      const gain = { gain: makeParam(), connected: false, connect() { this.connected = true; } };
      state.gain = gain;
      return gain;
    },
  };
  return ctx;
}
// The peak gain = the attack ramp (0.0001 -> peak); the final exp call is the fade-out.
function peakGain(ctx) {
  const expCalls = ctx.state.gain.gain.calls.filter(([kind]) => kind === "exp");
  assert(expCalls.length > 0, "the gain was never ramped");
  return expCalls[0][1];
}

const { playSound } = await import("../mineworld/sound.js");

const scenarios = [
  ["a disabled sound plays nothing", async () => {
    const ctx = fakeCtx();
    const played = playSound(ctx, "break", { sound: false, volume: 1 });
    assert(played === false, "a disabled sound must not report as played");
    assert(ctx.state.createOscillator === 0, "a disabled sound still built an oscillator");
  }],
  ["a zero volume plays nothing", async () => {
    const ctx = fakeCtx();
    const played = playSound(ctx, "break", { sound: true, volume: 0 });
    assert(played === false, "a zero-volume sound must not report as played");
    assert(ctx.state.createOscillator === 0, "a zero-volume sound still built an oscillator");
  }],
  ["half volume halves the peak gain", async () => {
    const ctx = fakeCtx();
    const played = playSound(ctx, "break", { sound: true, volume: 0.5 });
    assert(played === true, "a half-volume sound must report as played");
    assert(ctx.state.createOscillator === 1, "expected one oscillator");
    assert(ctx.state.osc.type === "square", `break should use a square wave (${ctx.state.osc.type})`);
    assertAlmostEqual(peakGain(ctx), 0.11, "half-volume break peak");
  }],
  ["full volume plays the full peak", async () => {
    const ctx = fakeCtx();
    const played = playSound(ctx, "break", { sound: true, volume: 1 });
    assert(played === true, "a full-volume sound must report as played");
    assertAlmostEqual(peakGain(ctx), 0.22, "full-volume break peak");
  }],
  ["the place sound is synthesized from the same settings", async () => {
    const ctx = fakeCtx();
    const played = playSound(ctx, "place", { sound: true, volume: 1 });
    assert(played === true, "place must report as played");
    assert(ctx.state.osc.type === "triangle", `place should use a triangle wave (${ctx.state.osc.type})`);
    assertAlmostEqual(peakGain(ctx), 0.16, "full-volume place peak");
  }],
  ["a missing/unknown context plays nothing", async () => {
    const played = playSound(null, "break", { sound: true, volume: 1 });
    assert(played === false, "a null context must not report as played");
  }],
];

(async () => {
  for (const [name, fn] of scenarios) await check(name, fn);
  console.log(`\n${failures === 0 ? "ALL PASSED" : "FAILURES"} — ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
