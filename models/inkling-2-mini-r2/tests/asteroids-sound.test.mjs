#!/usr/bin/env node
// tests/asteroids-sound.test.mjs — the procedural Web Audio sound module
// (pure ESM: the AudioContext is injected as a fake, no browser APIs).
// Covers the acceptance criteria:
//   - every named event synthesizes through the injected context (beep/noise);
//   - sound on/off swallows every event silently (nothing is built);
//   - the peak gain scales with the volume setting;
//   - a missing or throwing AudioContext never breaks the game loop — the
//     context is created lazily on first play and any failure is swallowed;
//   - unknown events and non-finite settings are swallowed, never thrown.
// Run: node tests/asteroids-sound.test.mjs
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
  assert(Math.abs(actual - expected) < 1e-9, `${label}: expected ${expected}, got ${actual}`);
}

// ---- fake AudioContext ------------------------------------------------------
function makeParam() {
  const calls = [];
  return {
    calls,
    setValueAtTime(v) { calls.push(["set", v]); },
    exponentialRampToValueAtTime(v) { calls.push(["exp", v]); },
  };
}
function fakeAudioContext() {
  const state = { oscillators: [], noiseBuffers: [], bufferSources: [], gains: [], started: 0 };
  const ctx = {
    state,
    currentTime: 1,
    sampleRate: 8000, // small: noise buffers stay tiny
    destination: { id: "fake-destination" },
    createOscillator() {
      const osc = {
        type: "",
        frequency: makeParam(),
        connectedToGain: null,
        started: false,
        stopped: false,
        connect(target) { this.connectedToGain = target; },
        start() { this.started = true; state.started += 1; },
        stop() { this.stopped = true; },
      };
      state.oscillators.push(osc);
      return osc;
    },
    createGain() {
      const gain = {
        gain: makeParam(),
        connectedToDestination: null,
        connect(target) { this.connectedToDestination = target; },
      };
      state.gains.push(gain);
      return gain;
    },
    createBuffer(channels, length, sampleRate) {
      const buf = {
        channels,
        length,
        sampleRate,
        data: new Float32Array(length),
        getChannelData(ch) {
          if (ch !== 0) throw new Error("fake buffer: only channel 0");
          return this.data;
        },
      };
      state.noiseBuffers.push(buf);
      return buf;
    },
    createBufferSource() {
      const src = {
        buffer: null,
        connectedToGain: null,
        started: false,
        stopped: false,
        connect(target) { this.connectedToGain = target; },
        start() { this.started = true; state.started += 1; },
        stop() { this.stopped = true; },
      };
      state.bufferSources.push(src);
      return src;
    },
  };
  return ctx;
}
// The peak gain = the attack ramp (0.0001 -> peak); the final exp call is the fade-out.
function peakGain(ctx) {
  const gain = ctx.state.gains[0];
  assert(gain, "no gain was created");
  const expCalls = gain.gain.calls.filter(([kind]) => kind === "exp");
  assert(expCalls.length > 0, "the gain was never ramped");
  return expCalls[0][1];
}
function sourceCount(ctx) {
  return ctx.state.oscillators.length + ctx.state.bufferSources.length;
}

// ---- the module under test --------------------------------------------------
const { SOUND_EVENTS, CLIPS, DEFAULT_SOUND_SETTINGS, createAudio, playSound } = await import("../asteroids/sound.js");

const scenarios = [
  ["every named event synthesizes through the injected context", async () => {
    for (const event of SOUND_EVENTS) {
      const ctx = fakeAudioContext();
      const played = playSound(ctx, event, { sound: true, volume: 1 });
      assert(played === true, `"${event}" did not report as played`);
      assert(sourceCount(ctx) === 1, `"${event}" built ${sourceCount(ctx)} sources, expected exactly 1`);
      const gain = ctx.state.gains[0];
      assert(gain, `"${event}" built no gain`);
      assert(gain.connectedToDestination === ctx.destination, `"${event}" gain was not connected to the destination`);
      assertAlmostEqual(peakGain(ctx), CLIPS[event].peak, `"${event}" full-volume peak`);
      assert(ctx.state.started === 1, `"${event}" source never started`);
    }
  }],
  ["the noise events synthesize a non-empty, filled buffer", async () => {
    for (const event of ["explosion", "hit"]) {
      const ctx = fakeAudioContext();
      const played = playSound(ctx, event, { sound: true, volume: 1 });
      assert(played === true, `"${event}" did not report as played`);
      assert(ctx.state.noiseBuffers.length === 1, `"${event}" built ${ctx.state.noiseBuffers.length} noise buffers, expected exactly 1`);
      const data = ctx.state.noiseBuffers[0].data;
      assert(data.length > 0, `"${event}" built an empty noise buffer`);
      assert(data.some((v) => v !== 0), `"${event}" noise buffer was never filled`);
    }
  }],
  ["an honest sampleRate is used as-is", async () => {
    // The noise buffer is floor(dur x sampleRate) frames at the caller-provided
    // rate — the clamp must never truncate an honest rate.
    for (const event of ["explosion", "hit"]) {
      const ctx = fakeAudioContext(); // 8000 Hz
      const played = playSound(ctx, event, { sound: true, volume: 1 });
      assert(played === true, `"${event}" did not report as played`);
      const buf = ctx.state.noiseBuffers[0];
      assert(buf.length === Math.floor(CLIPS[event].dur * ctx.sampleRate), `"${event}" built ${buf.length} frames, expected ${Math.floor(CLIPS[event].dur * ctx.sampleRate)} at ${ctx.sampleRate} Hz`);
      assert(buf.sampleRate === 8000, `"${event}" buffer rate was ${buf.sampleRate}, expected the honest 8000 Hz`);
    }
  }],
  ["a garbage sampleRate never drives a multi-hundred-million-frame buffer", async () => {
    // A hostile/garbage context can lie about its sampleRate (1e9, 1e6, ...);
    // the buffer length and the rate handed to createBuffer must both stay
    // sane, never multi-hundred-million-frame. The fake records the requested
    // length without allocating it, so the pre-fix failure is cheap.
    for (const hostile of [1e9, 1e6, Infinity, NaN, -1e6]) {
      const ctx = fakeAudioContext();
      ctx.sampleRate = hostile;
      const requested = [];
      ctx.createBuffer = (channels, length, rate) => {
        requested.push({ channels, length, sampleRate: rate });
        return {
          channels,
          length,
          sampleRate: rate,
          data: new Float32Array(4), // tiny: the fill loop stays bounded
          getChannelData() { return this.data; },
        };
      };
      const played = playSound(ctx, "explosion", { sound: true, volume: 1 });
      assert(played === true, `a garbage sampleRate (${hostile}) must still report as played`);
      assert(requested.length === 1, `a garbage sampleRate (${hostile}) built no buffer`);
      assert(
        Number.isFinite(requested[0].length) && requested[0].length >= 1 && requested[0].length <= 200000,
        `a garbage sampleRate (${hostile}) drove a ${requested[0].length}-frame buffer`,
      );
      assert(
        Number.isFinite(requested[0].sampleRate) && requested[0].sampleRate >= 1 && requested[0].sampleRate <= 200000,
        `a garbage sampleRate (${hostile}) was passed to createBuffer as rate ${requested[0].sampleRate}`,
      );
    }
  }],
  ["sound on/off swallows every event silently", async () => {
    for (const event of SOUND_EVENTS) {
      const ctx = fakeAudioContext();
      const played = playSound(ctx, event, { sound: false, volume: 1 });
      assert(played === false, `"${event}" played while sound is off`);
      assert(sourceCount(ctx) === 0 && ctx.state.gains.length === 0, `"${event}" built something with sound off`);
    }
    // volume 0 is silent the same way
    const ctx = fakeAudioContext();
    const played = playSound(ctx, "shoot", { sound: true, volume: 0 });
    assert(played === false, "a zero-volume sound must not report as played");
    assert(sourceCount(ctx) === 0 && ctx.state.gains.length === 0, "a zero-volume sound still built something");
  }],
  ["the peak gain scales with the volume setting", async () => {
    for (const event of SOUND_EVENTS) {
      const full = fakeAudioContext();
      playSound(full, event, { sound: true, volume: 1 });
      const half = fakeAudioContext();
      playSound(half, event, { sound: true, volume: 0.5 });
      const quarter = fakeAudioContext();
      playSound(quarter, event, { sound: true, volume: 0.25 });
      assertAlmostEqual(peakGain(full), CLIPS[event].peak, `"${event}" full-volume peak`);
      assertAlmostEqual(peakGain(half), CLIPS[event].peak * 0.5, `"${event}" half-volume peak`);
      assertAlmostEqual(peakGain(quarter), CLIPS[event].peak * 0.25, `"${event}" quarter-volume peak`);
    }
  }],
  ["no settings means the documented default (sound on, 0.7 volume)", async () => {
    for (const event of SOUND_EVENTS) {
      const ctx = fakeAudioContext();
      const played = playSound(ctx, event);
      assert(played === true, `"${event}" did not play with default settings`);
      assertAlmostEqual(peakGain(ctx), CLIPS[event].peak * DEFAULT_SOUND_SETTINGS.volume, `"${event}" default-settings peak`);
    }
  }],
  ["a missing AudioContext never breaks the game loop", async () => {
    const ctxMissing = null;
    const played = playSound(ctxMissing, "shoot", { sound: true, volume: 1 });
    assert(played === false, "a null context must not report as played");
    const empty = {};
    const playedEmpty = playSound(empty, "explosion", { sound: true, volume: 1 });
    assert(playedEmpty === false, "a context with no methods must not report as played");
  }],
  ["a throwing AudioContext never propagates out of the game loop", async () => {
    const throwing = {
      currentTime: 1,
      destination: {},
      createOscillator() { throw new Error("oscillator explodes"); },
      createGain() { throw new Error("gain explodes"); },
      createBuffer() { throw new Error("buffer explodes"); },
      createBufferSource() { throw new Error("buffer source explodes"); },
    };
    for (const event of SOUND_EVENTS) {
      const played = playSound(throwing, event, { sound: true, volume: 1 });
      assert(played === false, `"${event}" propagated out of a throwing context`);
    }
    // the oscillator path specifically: a working gain but a throwing oscillator
    const oscThrow = {
      currentTime: 1,
      destination: {},
      createGain: () => ({ gain: makeParam(), connect() {} }),
      createOscillator() { throw new Error("oscillator explodes"); },
    };
    const oscPlayed = playSound(oscThrow, "shoot", { sound: true, volume: 1 });
    assert(oscPlayed === false, "a throwing oscillator path escaped");
    // the noise path specifically: oscillator events are covered by the shared
    // loop above, but pin the noise path's throw (createBuffer) separately.
    const throwingNoise = { currentTime: 1, destination: {}, createGain: () => ({ gain: makeParam(), connect() {} }) };
    throwingNoise.createBuffer = () => { throw new Error("buffer explodes"); };
    const noisePlayed = playSound(throwingNoise, "explosion", { sound: true, volume: 1 });
    assert(noisePlayed === false, "a throwing noise path escaped");
  }],
  ["a clip is never started when the destination connect throws", async () => {
    // The documented contract is "returns true when the clip was started": the
    // destination connect must happen before the source starts, so a gain whose
    // connect() throws yields false with no source ever built or started.
    let oscCreated = false;
    let gainConnectCalled = false;
    const oscCtx = {
      currentTime: 1,
      destination: { id: "fake-destination" },
      createGain() {
        return {
          gain: makeParam(),
          connect() { gainConnectCalled = true; throw new Error("destination explodes"); },
        };
      },
      createOscillator() {
        oscCreated = true;
        return { type: "", frequency: makeParam(), connect() {}, start() {}, stop() {} };
      },
      createBuffer() { throw new Error("must not be reached"); },
      createBufferSource() { throw new Error("must not be reached"); },
    };
    const oscPlayed = playSound(oscCtx, "shoot", { sound: true, volume: 1 });
    assert(oscPlayed === false, "an unconnected oscillator clip must not report as played");
    assert(gainConnectCalled === true, "the gain was never asked to connect to the destination");
    assert(oscCreated === false, "the oscillator was created after the destination connect threw");
    let bufferCreated = false;
    let bufferSourceCreated = false;
    const noiseCtx = {
      currentTime: 1,
      sampleRate: 8000,
      destination: { id: "fake-destination" },
      createGain() {
        return {
          gain: makeParam(),
          connect() { throw new Error("destination explodes"); },
        };
      },
      createBuffer(channels, length, sampleRate) {
        bufferCreated = true;
        return { channels, length, sampleRate, getChannelData() { return new Float32Array(length); } };
      },
      createBufferSource() {
        bufferSourceCreated = true;
        return { connect() {}, start() {}, stop() {} };
      },
      createOscillator() { throw new Error("must not be reached"); },
    };
    const noisePlayed = playSound(noiseCtx, "explosion", { sound: true, volume: 1 });
    assert(noisePlayed === false, "an unconnected noise clip must not report as played");
    assert(!bufferCreated && !bufferSourceCreated, "the noise buffer/source were built after the destination connect threw");
  }],
  ["the context is created lazily and failures are swallowed", async () => {
    let factoryCalls = 0;
    const factory = () => {
      factoryCalls += 1;
      return fakeAudioContext();
    };
    const audio = createAudio({ factory, settings: { sound: true, volume: 1 } });
    assert(factoryCalls === 0, "the factory ran at import/construction time");
    const played = audio.play("shoot");
    assert(played === true, "the lazy player did not report as played");
    assert(factoryCalls === 1, `the factory ran ${factoryCalls} times, expected 1 (lazy)`);
    const playedAgain = audio.play("shoot");
    assert(playedAgain === true, "the lazy player returned false on a second play");
    assert(factoryCalls === 1, `the factory re-ran (${factoryCalls} times) — the context must be cached`);
    // a missing factory: silent, never throws
    const noFactory = createAudio({ settings: { sound: true } });
    assert(noFactory.play("shoot") === false, "a missing factory must swallow silently");
    // a throwing factory: silent, never throws — and the next play is still safe
    const throwingFactory = () => { throw new Error("no AudioContext here"); };
    const throwing = createAudio({ factory: throwingFactory, settings: { sound: true } });
    assert(throwing.play("explosion") === false, "a throwing factory must swallow");
    assert(throwing.play("hit") === false, "a second throwing-factory play escaped");
    // a factory that returns garbage: silent, never throws
    const nullFactory = () => null;
    const nullish = createAudio({ factory: nullFactory, settings: { sound: true } });
    assert(nullish.play("game-over") === false, "a null-returning factory must swallow");
  }],
  ["unknown events are swallowed, nothing is built", async () => {
    const ctx = fakeAudioContext();
    const played = playSound(ctx, "boom", { sound: true, volume: 1 });
    assert(played === false, "an unknown event must not report as played");
    assert(sourceCount(ctx) === 0 && ctx.state.gains.length === 0, "an unknown event still built something");
    const noEvent = playSound(ctx, undefined, { sound: true, volume: 1 });
    assert(noEvent === false, "an undefined event must not report as played");
    // prototype-chain names must not resolve through Object.prototype: an
    // own-property lookup is the only honest way to reject them.
    for (const protoName of ["constructor", "toString", "hasOwnProperty", "valueOf", "__proto__", "isPrototypeOf", "propertyIsEnumerable", "toLocaleString"]) {
      const protoCtx = fakeAudioContext();
      const protoPlayed = playSound(protoCtx, protoName, { sound: true, volume: 1 });
      assert(protoPlayed === false, `a prototype-chain name ("${protoName}") must not report as played`);
      assert(sourceCount(protoCtx) === 0 && protoCtx.state.gains.length === 0, `a prototype-chain name ("${protoName}") still built something`);
    }
  }],
  ["hostile event/settings values never throw out of playSound", async () => {
    // the event coerced via ToPropertyKey inside the own-property lookup must
    // not throw out of the documented "never throws" contract.
    const hostileEvent = { toString() { throw new Error("boom"); } };
    const ctx = fakeAudioContext();
    let threw = null;
    let played = null;
    try {
      played = playSound(ctx, hostileEvent, { sound: true, volume: 1 });
    } catch (err) {
      threw = err;
    }
    assert(threw === null, `playSound threw for a hostile event: ${threw && threw.message}`);
    assert(played === false, "a hostile event must not report as played");
    assert(sourceCount(ctx) === 0 && ctx.state.gains.length === 0, "a hostile event still built something");
    // the settings read (.volume/.sound) must not throw either.
    const hostileSettings = new Proxy({}, { get() { throw new Error("proxy get explodes"); } });
    let threw2 = null;
    let played2 = null;
    try {
      played2 = playSound({}, "shoot", hostileSettings);
    } catch (err) {
      threw2 = err;
    }
    assert(threw2 === null, `playSound threw for a hostile settings object: ${threw2 && threw2.message}`);
    assert(played2 === false, "a hostile settings object must not report as played");
  }],
  ["an override settings object wins over the constructor settings", async () => {
    let built = [];
    const factory = () => { const c = fakeAudioContext(); built.push(c); return c; };
    const audio = createAudio({ factory, settings: { sound: true, volume: 1 } });
    const played = audio.play("shoot", { sound: true, volume: 0.5 });
    assert(played === true, "an overridden play did not report as played");
    assertAlmostEqual(peakGain(built[0]), CLIPS.shoot.peak * 0.5, "the override volume did not win over the constructor settings");
    const audioNull = createAudio({ factory, settings: { sound: true, volume: 1 } });
    const playedNull = audioNull.play("shoot", null);
    assert(playedNull === true, "a null override must still play");
    assertAlmostEqual(peakGain(built[1]), CLIPS.shoot.peak * 1, "a null override must fall back to the constructor settings");
  }],
  ["a throwing factory is re-tried on each play() after a failure", async () => {
    let factoryCalls = 0;
    const factory = () => { factoryCalls += 1; throw new Error("no AudioContext here"); };
    const audio = createAudio({ factory, settings: { sound: true } });
    assert(audio.play("shoot") === false, "a throwing factory must swallow the first play");
    assert(audio.play("hit") === false, "a throwing factory must swallow the second play");
    assert(audio.play("wave") === false, "a throwing factory must swallow the third play");
    assert(factoryCalls === 3, `the throwing factory was not re-tried on each play() — ran ${factoryCalls} times, expected 3`);
  }],
  ["a falsy non-null factory result is re-tried on each play(), never cached", async () => {
    // Documenting "the factory's non-null result is cached permanently" is
    // false for falsy non-null results (0, "", false, NaN): the `?? null` only
    // coalesces null/undefined and the truthy cache check re-invokes the
    // factory. Pin that play() stays silent either way and the factory is
    // re-tried (it is not cached).
    let factoryCalls = 0;
    const factory = () => { factoryCalls += 1; return 0; };
    const audio = createAudio({ factory, settings: { sound: true } });
    assert(audio.play("shoot") === false, "a falsy factory result must swallow the first play");
    assert(audio.play("hit") === false, "a falsy factory result must swallow the second play");
    assert(audio.play("wave") === false, "a falsy factory result must swallow the third play");
    assert(factoryCalls === 3, `the falsy-returning factory should be re-tried on each play() — ran ${factoryCalls} times, expected 3`);
  }],
  ["non-finite / out-of-range settings are sanitized, never spread", async () => {
    const ctx = fakeAudioContext();
    const played = playSound(ctx, "shoot", { sound: true, volume: 99 });
    assert(played === true, "a clamped volume must still play");
    assertAlmostEqual(peakGain(ctx), CLIPS.shoot.peak * 1, "out-of-range volume was not clamped to 1");
    const ctx2 = fakeAudioContext();
    const played2 = playSound(ctx2, "shoot", { sound: "yes", volume: "loud" });
    assert(played2 === true, "a wrong-typed settings object must fall back to defaults, not crash");
    assertAlmostEqual(peakGain(ctx2), CLIPS.shoot.peak * DEFAULT_SOUND_SETTINGS.volume, "wrong-typed settings did not fall back");
  }],
];

(async () => {
  for (const [name, fn] of scenarios) await check(name, fn);
  console.log(`\n${failures === 0 ? "ALL PASSED" : "FAILURES"} — ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
