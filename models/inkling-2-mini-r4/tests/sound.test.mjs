#!/usr/bin/env node
// ================================================================
// Sound test — the shipped stillwater.html (ticket #264)
//
// Boots the shipped page (stub DOM, no network, no timers) with a stub
// Web Audio graph installed at boot time, and drives it from the user's
// side: the wind bed and the dawn birds start only on the first user
// action (a #walk click or a first key press), the master gain is fed
// the persisted volume synchronously at that moment, the wind is a
// generated noise buffer through a low-pass filter and the birds are
// oscillator partials through a gain envelope, the time of day drives
// the bird group (non-zero at dawn, 0 at the dawn-bird cutoff and by
// noon), and no audio file ships. No <audio> element and no audio file
// reference may ship.
//
// Hermetic: node + file reads only, no network.
// Run: node tests/sound.test.mjs
// ================================================================
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { bootPage, keydown } from "./boot.mjs";
import { STORAGE_KEY } from "../assets/settings.js";
import { tokens } from "../assets/tokens.js";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try { await fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

// ---- the Web Audio stub ─────────────────────────────────────────────
// Records every context, node and connection the page makes. Mirrors
// the Web Audio surface the product touches — nothing else.
class FakeGain {
  constructor(ctx) {
    this.gain = { value: 0 };
    this._ctx = ctx;
    ctx._gains.push(this);
  }
  connect(target) {
    this._ctx._connections.push([this, target]);
    return target;
  }
}
class FakeSource {
  constructor(ctx) {
    this.buffer = null;
    this.loop = false;
    this.started = false;
    this._ctx = ctx;
    ctx._sources.push(this);
  }
  start() { this.started = true; }
  connect(target) {
    this._ctx._connections.push([this, target]);
    return target;
  }
}
class FakeFilter {
  constructor(ctx) {
    this.type = "";
    this.frequency = { value: 0 };
    this.Q = { value: 0 };
    this._ctx = ctx;
    ctx._filters.push(this);
  }
  connect(target) {
    this._ctx._connections.push([this, target]);
    return target;
  }
}
class FakeOscillator {
  constructor(ctx) {
    this.type = "";
    this.frequency = { value: 0 };
    this.started = false;
    this._ctx = ctx;
    ctx._oscillators.push(this);
  }
  start() { this.started = true; }
  connect(target) {
    this._ctx._connections.push([this, target]);
    return target;
  }
}

const contextInstances = [];

class FakeAudioContext {
  constructor() {
    this.destination = { isDestination: true };
    this.sampleRate = 48000;
    this._gains = [];
    this._oscillators = [];
    this._buffers = [];
    this._filters = [];
    this._sources = [];
    this._connections = [];
    contextInstances.push(this);
  }
  createGain() { return new FakeGain(this); }
  createBuffer(channels, length, sampleRate) {
    const data = new Float32Array(channels * length);
    const buffer = {
      channels,
      length,
      sampleRate,
      getChannelData: () => (channels === 1 ? data : data),
    };
    this._buffers.push(buffer);
    return buffer;
  }
  createBufferSource() { return new FakeSource(this); }
  createBiquadFilter() { return new FakeFilter(this); }
  createOscillator() { return new FakeOscillator(this); }
}

// ---- chain helpers ───────────────────────────────────────────────────
function masterOf(ctx) {
  return ctx._gains.find((g) =>
    ctx._connections.some(([src, target]) => src === g && target === ctx.destination));
}
function windGainOf(ctx) {
  // The gain fed by the wind's low-pass filter — a filter is the one
  // node with a Q parameter in this graph (the source, filter,
  // partials and envelope all vary).
  return ctx._gains.find((g) =>
    ctx._connections.some(([src, target]) => src && src.Q !== undefined && target === g));
}
function birdsGainOf(ctx) {
  const master = masterOf(ctx);
  const wind = windGainOf(ctx);
  return ctx._gains.find((g) =>
    g !== master && g !== wind && ctx._connections.some(([src, target]) => src === g && target === master));
}
function envelopeOf(ctx, birdsGain) {
  return ctx._gains.find((g) =>
    g !== birdsGain && ctx._connections.some(([src, target]) => src === g && target === birdsGain));
}
function connectionsFrom(ctx, source) {
  return ctx._connections.filter(([src]) => src === source).map(([, target]) => target);
}

// The live-state tracking for the volume-1 boot.
let currentBoot = null;
function bootWith(volume) {
  const storage = new Map([[STORAGE_KEY, JSON.stringify({ volume })]]);
  contextInstances.length = 0;
  return bootPage({
    motionAnswer: false,
    storage,
    windowProps: { AudioContext: FakeAudioContext },
  });
}

// ---- the volume-1 boot ───────────────────────────────────────────────
const boot = await bootWith(1);
assert(!boot.bootError, `the page did not boot: ${boot.bootError && boot.bootError.message}`);
currentBoot = boot;
const win = boot.window;
const stillwater = win.__stillwater;

await check("no AudioContext or gain node is created before the first action", () => {
  assert(contextInstances.length === 0,
    `${contextInstances.length} context(s) were created before the first action`);
});

await check("window.__stillwater.setTime drives the committed time mapping", () => {
  const label = boot.elements.get("time-label");
  stillwater.setTime(0);
  assert(/dawn/i.test(label.textContent), `label is ${JSON.stringify(label.textContent)} at dawn`);
  stillwater.setTime(1 / 3);
  assert(/noon/i.test(label.textContent), `label is ${JSON.stringify(label.textContent)} at noon`);
  stillwater.setTime(2 / 3);
  assert(/dusk/i.test(label.textContent), `label is ${JSON.stringify(label.textContent)} at dusk`);
  stillwater.setTime(1);
  assert(/night/i.test(label.textContent), `label is ${JSON.stringify(label.textContent)} at night`);
  stillwater.setTime(2 / 3);
});

await check("the dawn-bird cutoff is a token (1/6)", () => {
  assert(typeof tokens.soundLevels.dawnBirdCutoff === "number",
    "tokens.soundLevels.dawnBirdCutoff is missing");
  assert(Math.abs(tokens.soundLevels.dawnBirdCutoff - 1 / 6) < 1e-9,
    `tokens.soundLevels.dawnBirdCutoff is ${tokens.soundLevels.dawnBirdCutoff}, expected 1/6 (0.1666…)`);
});

await check("a #walk click creates the audio graph synchronously, master from the persisted volume", () => {
  boot.elements.get("walk").click();
  assert(contextInstances.length === 1,
    `${contextInstances.length} context(s) created — expected exactly one from the click`);
  const ctx = contextInstances[0];
  const master = masterOf(ctx);
  assert(master, "no gain node connects the master chain to the destination");
  assert(master.gain.value === 1, `the master gain is ${master.gain.value} — expected the persisted volume 1`);
});

const ctx = contextInstances[0];

await check("the chain is one master gain with the wind and birds as its group gains", () => {
  const master = masterOf(ctx);
  assert(master, "no master gain");
  const groups = ctx._gains.filter((g) =>
    g !== master && ctx._connections.some(([src, target]) => src === g && target === master));
  assert(groups.length === 2,
    `${groups.length} group gains below the master — expected exactly the wind and the birds`);
  const wind = windGainOf(ctx);
  assert(wind && groups.includes(wind), "the wind gain is not below the master");
  assert(wind.gain.value === tokens.soundLevels.wind,
    `the wind group gain is ${wind.gain.value}, expected tokens.soundLevels.wind (${tokens.soundLevels.wind})`);
  const birds = birdsGainOf(ctx);
  assert(birds && groups.includes(birds), "the birds group is not below the master");
});

await check("the wind path is a generated noise buffer through a low-pass filter", () => {
  assert(ctx._buffers.length >= 1, "no noise buffer was created");
  const buffer = ctx._buffers[0];
  const data = buffer.getChannelData(0);
  const expected = Math.round(ctx.sampleRate * tokens.sound.windBufferSeconds);
  assert(data.length === expected,
    `the noise buffer has ${data.length} samples, expected ${expected} (sampleRate × tokens.sound.windBufferSeconds)`);
  let min = Infinity;
  let max = -Infinity;
  for (const v of data) { if (v < min) min = v; if (v > max) max = v; }
  assert(min < 0 && max > 0 && max - min > 1,
    `the noise buffer is not noise (min ${min}, max ${max})`);

  assert(ctx._sources.length >= 1, "no buffer source was created");
  const source = ctx._sources[0];
  assert(source.buffer === buffer, "the wind source is not fed the noise buffer");
  assert(source.loop === true, "the wind bed source is not looped");
  assert(source.started === true, "the wind bed source never started");

  assert(ctx._filters.length >= 1, "no BiquadFilter was created");
  const filter = ctx._filters[0];
  assert(filter.type === "lowpass", `the wind filter is ${filter.type}, expected lowpass`);
  assert(filter.frequency.value === tokens.sound.windFilterHz,
    `the wind filter frequency is ${filter.frequency.value}, expected ${tokens.sound.windFilterHz}`);
  assert(connectionsFrom(ctx, source).includes(filter), "the source is not connected to the filter");
  assert(connectionsFrom(ctx, filter).includes(windGainOf(ctx)), "the filter is not connected to the wind group");
});

await check("the bird path is oscillator partials through a gain envelope", () => {
  const birdsGain = birdsGainOf(ctx);
  assert(birdsGain, "no birds group gain");
  const envelope = envelopeOf(ctx, birdsGain);
  assert(envelope, "no gain envelope feeds the birds group");
  assert(envelope.gain.value === tokens.sound.envelopePeak,
    `the envelope peak is ${envelope.gain.value}, expected tokens.sound.envelopePeak (${tokens.sound.envelopePeak})`);
  assert(connectionsFrom(ctx, envelope).includes(birdsGain),
    "the envelope is not connected to the birds group");
  assert(ctx._oscillators.length >= 3,
    `${ctx._oscillators.length} oscillators — expected the partials plus the chirp LFO`);
  const partials = ctx._oscillators.filter((osc) =>
    connectionsFrom(ctx, osc).includes(envelope));
  assert(partials.length >= 2,
    `${partials.length} partial oscillator(s) reach the envelope — expected the bird partials`);
  for (const partial of partials) {
    assert(partial.type === "sine", `a bird partial is ${partial.type}, expected sine`);
    assert(partial.frequency.value > 0, "a bird partial has no frequency");
    assert(partial.started === true, "a bird partial never started");
  }
});

await check("the bird group follows the time-of-day drive through the shell exposure", () => {
  const cutoff = tokens.soundLevels.dawnBirdCutoff;
  const birdsGain = birdsGainOf(ctx);
  stillwater.setTime(0);
  assert(birdsGain.gain.value > 0, "the birds are silent at t = 0 (dawn)");
  assert(birdsGain.gain.value <= tokens.soundLevels.birds,
    `bird gain at dawn is ${birdsGain.gain.value} — above tokens.soundLevels.birds (${tokens.soundLevels.birds})`);
  stillwater.setTime(cutoff);
  assert(birdsGain.gain.value === 0, `bird gain at the cutoff is ${birdsGain.gain.value} — expected 0`);
  stillwater.setTime(cutoff - 0.001);
  assert(birdsGain.gain.value > 0, "the birds are silent just before the cutoff");
  stillwater.setTime(1 / 3);
  assert(birdsGain.gain.value === 0, "the birds are not silent by noon");
  stillwater.setTime(2 / 3);
  assert(birdsGain.gain.value === 0, "the birds are not silent at dusk");
  stillwater.setTime(1);
  assert(birdsGain.gain.value === 0, "the birds are not silent at night");
  stillwater.setTime(2 / 3);
});

await check("the volume setting follows the settings dialog live to the master gain", () => {
  const master = masterOf(ctx);
  const volume = boot.elements.get("volume");
  volume.value = "0.4";
  volume.dispatch("change");
  assert(master.gain.value === 0.4,
    `the master gain is ${master.gain.value} after the volume change — expected 0.4`);
  const stored = JSON.parse(boot.storage.getItem(STORAGE_KEY));
  assert(stored && stored.volume === 0.4,
    `the stored volume is ${JSON.stringify(stored)} — expected 0.4`);
  volume.value = "1";
  volume.dispatch("change");
  assert(master.gain.value === 1,
    `the master gain is ${master.gain.value} after restoring 1`);
});

// ---- volume 0 boots silence ─────────────────────────────────────────
await check("volume 0 from localStorage silences the wind and the birds", async () => {
  const zeroBoot = await bootWith(0);
  const zeroWin = zeroBoot.window;
  zeroBoot.elements.get("walk").click();
  assert(contextInstances.length === 1,
    `${contextInstances.length} context(s) — expected exactly one from the click`);
  const zeroCtx = contextInstances[0];
  const master = masterOf(zeroCtx);
  assert(master, "no master gain");
  assert(master.gain.value === 0,
    `the master gain is ${master.gain.value} — a zero-volume store silences the chain`);
  zeroWin.__stillwater.setTime(0);
  const birds = birdsGainOf(zeroCtx);
  assert(birds, "no birds group");
  assert(birds.gain.value > 0, "the birds are silent at dawn with volume 0 — the master silences them, not the group");
  assert(birds.gain.value <= tokens.soundLevels.birds,
    `bird group gain ${birds.gain.value} exceeds the birds token`);
  const groups = zeroCtx._gains.filter((g) =>
    g !== master && zeroCtx._connections.some(([src, target]) => src === g && target === master));
  assert(groups.length === 2, `${groups.length} group gains below the master — expected 2`);
  assert(groups.includes(windGainOf(zeroCtx)), "the wind group is not below the master");
});

// ---- a first key press starts the graph too ──────────────────────────
await check("a first key press starts the audio graph", async () => {
  const keyBoot = await bootWith(1);
  keydown(keyBoot.window, "w");
  assert(contextInstances.length === 1,
    `${contextInstances.length} context(s) after the key press — expected the graph to start`);
  const master = masterOf(contextInstances[0]);
  assert(master.gain.value === 1,
    `the master gain is ${master.gain.value} — expected the persisted volume 1`);
});

// ---- source scan: no audio file ships ────────────────────────────────
await check("the shipped sources carry no <audio> element and no audio file reference", () => {
  const files = [path.join(sandbox, "stillwater.html")];
  const assetsDir = path.join(sandbox, "assets");
  for (const f of readdirSync(assetsDir).sort()) {
    const abs = path.join(assetsDir, f);
    if (statSync(abs).isFile() && /\.(js|css|html)$/.test(f)) files.push(abs);
  }
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    assert(!/<audio/i.test(text), `${f} carries a <audio> element`);
    assert(!/\.(mp3|wav|ogg|m4a)\b/i.test(text),
      `${f} references an audio file (.mp3/.wav/.ogg/.m4a)`);
    assert(!/https?:\/\/[^\s"'<>]+audio/i.test(text),
      `${f} references an audio URL`);
  }
});

await check("the sandbox ships no audio file for either cue", () => {
  const AUDIO_EXT = /\.(mp3|wav|ogg|m4a)$/i;
  const stack = [sandbox];
  const found = [];
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules") stack.push(p);
      } else if (AUDIO_EXT.test(entry.name)) {
        found.push(p);
      }
    }
  }
  assert(found.length === 0, `audio files shipped: ${found.join(", ")}`);
});

await check("the master token is unused — no product source multiplies it", () => {
  const files = ["stillwater.html"];
  for (const f of readdirSync(path.join(sandbox, "assets")).sort()) {
    if (/\.(js|css)$/.test(f)) files.push(path.join("assets", f));
  }
  for (const f of files) {
    const text = readFileSync(path.join(sandbox, f), "utf8");
    assert(!/soundLevels\.master/.test(text),
      `${f} references soundLevels.master — the token is unused`);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
