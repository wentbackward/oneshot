// tests/sound-core.test.mjs — ticket #311, review round 1 should-fix 1:
// the node-side proof of the synthesis maths.
//
// The browser suite (tests/sound.test.mjs) skips on a clean gate checkout.
// With the level, ceiling and envelope maths sealed inside the engine's
// closures, every sound proof would skip there, and a future envelope or
// ceiling bug would keep the gate green. audio.js therefore exports the
// pure maths as named functions, and createSoundEngine routes every level,
// admission and envelope through them. This suite pins the maths the
// shipped sound actually runs, with plain node: no browser, no harness, no
// skip, so the gate checkout proves it too.
//
// The levels are read from the same token file the product reads
// (tokens.css), and the stored volume default comes from config.js, so no
// expected gain is a copied number. Run from the sandbox folder:
//   node tests/sound-core.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CUE_ENVELOPES,
  RAMP_FLOOR,
  cuePeak,
  envelopeGainAt,
  staysUnderCeiling,
} from "../mineworld/src/audio.js";
import { SETTINGS_DEFAULTS } from "../mineworld/src/config.js";

// The sound levels: the proofs read the same token file the product reads,
// so the expected gains are never copied numbers (STANDARDS.md §2).
const TOKENS_CSS = readFileSync(
  new URL("../mineworld/style/tokens.css", import.meta.url),
  "utf8",
);
function token(name) {
  const match = new RegExp(`${name}\\s*:\\s*([0-9.]+)`).exec(TOKENS_CSS);
  assert.ok(match, `tokens.css must define ${name}`);
  return Number(match[1]);
}
const LEVELS = {
  master: token("--sound-master"),
  effects: token("--sound-effects"),
  breakGain: token("--sound-break-gain"),
  placeGain: token("--sound-place-gain"),
};
// The stored volume default the browser proof starts from, and the burst
// count the browser proof presses too.
const VOLUME = SETTINGS_DEFAULTS.volume;
const BURST = 10;
const EPS = 1e-9;

// The envelope shape and endpoints of BOTH cues, pinned against the real
// timings the synth schedules from: silence at zero, the peak at the
// attack end, the exponential fall to the ramp floor, a flat floor after
// it, the linear rise and the exponential fall told apart by their
// midpoints, and the source stopped only once the envelope has settled.
test("sound-core: the envelope rises out of silence to the peak and decays back to the floor", () => {
  for (const [kind, env] of Object.entries(CUE_ENVELOPES)) {
    const peak = cuePeak(LEVELS, kind, VOLUME);
    assert.ok(peak > 0, `${kind}: the cue peak must be positive for the envelope proof`);
    const at = (t) => envelopeGainAt(t, peak, env.attackS, env.decayS);

    // The endpoints.
    assert.equal(at(0), 0, `${kind}: the envelope must start at silence, never at a click`);
    assert.ok(Math.abs(at(env.attackS) - peak) < EPS,
      `${kind}: the envelope must reach the token peak at the end of the attack`);
    assert.equal(at(env.decayS), RAMP_FLOOR,
      `${kind}: the envelope must reach the ramp floor at the end of the decay`);
    assert.equal(at(env.decayS * 2), RAMP_FLOOR,
      `${kind}: the envelope must stay flat at the floor after the decay`);

    // The two curve shapes, pinned apart by their midpoints: the rise is
    // linear (half the attack is half the peak) and the fall is
    // exponential (its midpoint is the geometric mean of peak and floor).
    assert.ok(Math.abs(at(env.attackS / 2) - peak / 2) < EPS,
      `${kind}: the attack must rise linearly out of silence`);
    const fallMid = env.attackS + (env.decayS - env.attackS) / 2;
    assert.ok(Math.abs(at(fallMid) - Math.sqrt(peak * RAMP_FLOOR)) < EPS,
      `${kind}: the decay must fall exponentially toward the floor`);

    // Monotone: never dipping across the rise, never climbing across the
    // fall, never negative.
    let prev = at(0);
    for (let i = 1; i <= 20; i++) {
      const gain = at((env.attackS * i) / 20);
      assert.ok(gain >= prev - EPS,
        `${kind}: the attack must not dip below its previous sample`);
      assert.ok(gain >= 0, `${kind}: the envelope must never go negative`);
      prev = gain;
    }
    prev = at(env.attackS);
    for (let i = 1; i <= 20; i++) {
      const gain = at(env.attackS + ((env.decayS - env.attackS) * i) / 20);
      assert.ok(gain <= prev + EPS,
        `${kind}: the decay must not climb above its previous sample`);
      prev = gain;
    }

    // The source outlives the envelope, so the cue never cuts mid-decay.
    assert.ok(env.stopS > env.decayS,
      `${kind}: the cue must stop only after its envelope has settled`);
  }
});

// Ten rapid cues, worst case: every cue of the burst is treated as live
// for the whole burst, so each attempt faces the full summed gain of the
// ones before it. However many the mixer admits, the running sum must stay
// at or under the master ceiling from the token file.
test("sound-core: ten rapid cues never cross the master ceiling", () => {
  const peak = cuePeak(LEVELS, "break", VOLUME);
  assert.ok(peak > 0, "premise: the break cue must have a positive peak at the stored volume");
  assert.ok(peak <= LEVELS.master, "premise: one break cue alone must fit under the ceiling");

  let sum = 0;
  let admitted = 0;
  for (let i = 0; i < BURST; i++) {
    if (!staysUnderCeiling(sum, peak, LEVELS.master)) continue; // dropped: the sum stands
    sum += peak;
    admitted += 1;
    assert.ok(sum <= LEVELS.master + EPS,
      `attempt ${i + 1} pushed the summed cue gain past the master ceiling: ${sum} > ${LEVELS.master}`);
  }
  assert.ok(admitted >= 1, "the burst must admit at least one cue");
  assert.ok(Math.abs(sum - admitted * peak) < EPS,
    `the summed gain must equal the admitted peaks: ${sum} vs ${admitted * peak}`);
});

// The refusal shape: a cue that would cross the ceiling is refused whole —
// the summed gain stands exactly as it was, never growing toward
// distortion. The mixed cues (the break thud and the place click) share
// the one ceiling and the one rule.
test("sound-core: a cue over the ceiling drops instead of stacking", () => {
  const breakPeak = cuePeak(LEVELS, "break", VOLUME);
  const placePeak = cuePeak(LEVELS, "place", VOLUME);
  assert.ok(staysUnderCeiling(breakPeak, placePeak, LEVELS.master),
    "premise: a break and a place together must fit under the ceiling");

  const sum = breakPeak + placePeak;
  assert.equal(staysUnderCeiling(sum, breakPeak, LEVELS.master), false,
    "a third cue would cross the ceiling and must be refused");
  assert.equal(staysUnderCeiling(sum, placePeak, LEVELS.master), false,
    "another place cue would cross the ceiling too");

  // The dropped cue leaves the summed gain byte-for-byte as it was: the
  // refusal drops the voice whole, it never books a partial gain.
  const offered = staysUnderCeiling(sum, breakPeak, LEVELS.master)
    ? sum + breakPeak
    : sum;
  assert.equal(offered, sum,
    "the refused cue must leave the summed gain untouched — dropped, never stacked");
});

// The volume chain is linear: halving the stored volume halves every cue
// peak, and so halves the summed gain of a fixed set of live cues. This is
// the pure counterpart of the browser proof that halves the slider and
// reads the halved summed cue gain back through the hook.
test("sound-core: halving the stored volume halves the summed cue gain", () => {
  // The lone cue, at the stored default volume.
  const full = cuePeak(LEVELS, "break", VOLUME);
  const half = cuePeak(LEVELS, "break", VOLUME / 2);
  assert.ok(Math.abs(half - full / 2) < EPS,
    `the lone cue gain must halve with the volume: ${full} -> ${half}`);

  // A fixed set: at a quiet volume the whole burst fits, so the admitted
  // set is the same before and after halving, and its sum halves exactly.
  const unit = LEVELS.breakGain * LEVELS.effects; // the peak chain at volume 1
  const quiet = LEVELS.master / (2 * BURST * unit); // ten cues fit twice over
  assert.ok(quiet > 0 && quiet < VOLUME,
    "premise: the quiet volume must sit below the stored default");

  const admit = (volume) => {
    const peak = cuePeak(LEVELS, "break", volume);
    let sum = 0;
    let count = 0;
    for (let i = 0; i < BURST; i++) {
      if (!staysUnderCeiling(sum, peak, LEVELS.master)) continue;
      sum += peak;
      count += 1;
    }
    return { sum, count };
  };
  const atQuiet = admit(quiet);
  const atHalfQuiet = admit(quiet / 2);
  assert.equal(atQuiet.count, BURST, "premise: all ten cues must fit at the quiet volume");
  assert.equal(atHalfQuiet.count, BURST,
    "premise: all ten cues must still fit at the halved quiet volume");
  assert.ok(Math.abs(atHalfQuiet.sum - atQuiet.sum / 2) < EPS,
    `the summed cue gain must halve with the volume: ${atQuiet.sum} -> ${atHalfQuiet.sum}`);
});