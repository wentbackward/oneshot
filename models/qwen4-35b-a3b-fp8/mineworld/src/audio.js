// audio.js — the break and place cues (ticket 311): two short sounds
// synthesised in WebAudio, never loaded from a file.
//
// The break wears a dull thud — a low triangle sweep under a lowpass — and
// the place a dry click, a band-passed noise burst. Both envelopes rise
// out of silence and decay back to it, so no cue starts or stops with a
// click (STANDARDS.md §2). Every level is a named token the caller reads
// from tokens.css; the envelope timings and frequencies below are this
// module's own named constants — one definition each, never inline numbers
// in the synth calls.
//
// The mixer admits a cue only while the summed gain of the live cues plus
// the new peak stays at or under the master token: rapid repeated actions
// drop the cue that would cross the ceiling instead of stacking into
// distortion. A cue whose peak is zero (the stored volume at 0) never
// starts, and with the stored sound off nothing at all happens. The
// context is created lazily — the first unlock() call, which the page
// wires to the first user gesture — and resumed whenever a cue finds it
// suspended.
//
// The module imports nothing and touches no DOM global at import time:
// createSoundEngine takes the levels and a live settings source, and the
// context appears only when unlock() or a cue runs inside the page.
//
// The level, ceiling and envelope maths are exported as pure functions
// (cuePeak, staysUnderCeiling, envelopeGainAt, CUE_ENVELOPES, RAMP_FLOOR),
// and the engine routes every level, admission and envelope through them:
// the pure node suite (tests/sound-core.test.mjs) proves the maths the
// shipped sound runs, on every checkout, browser or not (ticket 311,
// review round 1, should-fix 1). createSoundEngine stays the only
// stateful entry.

// The thud's envelope: a 6 ms rise out of silence, a decay to the floor
// over 130 ms, the source stopped 15 ms past the floor; the sweep falls
// from 120 Hz to 48 Hz and the lowpass keeps it dull under 260 Hz.
const THUD_ATTACK_S = 0.006;
const THUD_DECAY_S = 0.13;
const THUD_STOP_S = 0.145;
const THUD_START_HZ = 120;
const THUD_END_HZ = 48;
const THUD_LOWPASS_HZ = 260;

// The click's envelope: a 2 ms rise, a 35 ms decay, the source stopped at
// 45 ms; the noise buffer carries 50 ms and the band-pass centres the tick
// at 1900 Hz.
const CLICK_ATTACK_S = 0.002;
const CLICK_DECAY_S = 0.035;
const CLICK_STOP_S = 0.045;
const CLICK_NOISE_S = 0.05;
const CLICK_BAND_HZ = 1900;
const CLICK_BAND_Q = 0.9;

// The two cue envelopes as data: the synth schedules from these, and the
// node-side proof pins their shape against the same numbers. The constants
// above stay the one definition of each timing.
export const CUE_ENVELOPES = Object.freeze({
  break: Object.freeze({
    attackS: THUD_ATTACK_S,
    decayS: THUD_DECAY_S,
    stopS: THUD_STOP_S,
  }),
  place: Object.freeze({
    attackS: CLICK_ATTACK_S,
    decayS: CLICK_DECAY_S,
    stopS: CLICK_STOP_S,
  }),
});

// The exponential ramp cannot touch zero; the floor stands in for silence.
export const RAMP_FLOOR = 0.0005;

// --- the pure maths ---------------------------------------------------------
// No state, no DOM global, no browser: the gate checkout proves these
// directly (tests/sound-core.test.mjs). createSoundEngine routes every
// level, admission and envelope through them, so a green proof here means
// the shipped sound obeys the same rule.

// The level chain one cue wears: its token peak times the effects level
// times the stored volume. Pure, and linear in the volume.
export function cuePeak(levels, kind, volume) {
  const tokenPeak = kind === "break" ? levels.breakGain : levels.placeGain;
  return tokenPeak * levels.effects * volume;
}

// The mixer's admission rule: the cue joins the live voices only while the
// summed gain of the live voices plus the new peak stays at or under the
// master ceiling. Over the ceiling the cue is dropped, never stacked.
export function staysUnderCeiling(liveSum, peak, master) {
  return liveSum + peak <= master;
}

// The cue envelope at `elapsed` seconds into the cue: silence at zero, a
// linear rise to the peak across the attack, an exponential decay to the
// ramp floor across the decay, flat at the floor after it. This mirrors
// the ramps the synth schedules (a value set at silence, a linear ramp to
// the peak, an exponential ramp to the floor), so the proof pins the shape
// the speaker hears. Precondition: peak must be positive — a zero-peak cue
// is refused before any envelope runs.
export function envelopeGainAt(elapsed, peak, attackS, decayS) {
  if (elapsed <= 0) return 0;
  if (elapsed >= decayS) return RAMP_FLOOR;
  if (elapsed <= attackS) return peak * (elapsed / attackS);
  const t = (elapsed - attackS) / (decayS - attackS);
  return peak * Math.pow(RAMP_FLOOR / peak, t);
}

// Schedules the shared envelope on a gain parameter from one envelope
// descriptor: the decay endpoint is computed by envelopeGainAt, so the
// scheduled cue and the node-side proof read one maths.
function scheduleEnvelope(param, peak, now, envelope) {
  param.setValueAtTime(0, now);
  param.linearRampToValueAtTime(peak, now + envelope.attackS);
  param.exponentialRampToValueAtTime(
    envelopeGainAt(envelope.decayS, peak, envelope.attackS, envelope.decayS),
    now + envelope.decayS,
  );
}

// levels: { master, effects, breakGain, placeGain } — the four sound
// tokens, read from tokens.css by the caller. source: { isEnabled(),
// volume() } — the stored sound pair, read live per cue.
export function createSoundEngine(levels, source) {
  let context = null;
  let master = null;
  let noise = null;
  let voices = []; // the live cues: { until, gain }, in context time
  let breakCount = 0;
  let placeCount = 0;

  // The context and its one master gain, created on first need. The master
  // gain carries the master token, so even the admitted ceiling reaches the
  // speakers scaled by it.
  function ensureContext() {
    if (context) return context;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    context = new Ctor();
    master = context.createGain();
    master.gain.value = levels.master;
    master.connect(context.destination);
    return context;
  }

  // The gesture seam (ticket 311): create the context, and resume it
  // whenever the browser parked it. The page calls this on the first
  // pointerdown and keydown; a cue also re-checks the state defensively.
  function unlock() {
    const ctx = ensureContext();
    // The autoplay refusal is swallowed on purpose: a refused resume starts
    // no cue, throws nothing and keeps the console clean, and the next user
    // gesture retries it (docs/DECISIONS.md, ticket 311 — like the
    // pointer-lock and full-screen escapes).
    if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
  }

  // Drop the cues whose lifetime has passed; return the live ones.
  function liveVoices(now) {
    voices = voices.filter((voice) => voice.until > now);
    return voices;
  }

  function cueGain() {
    if (!context) return 0;
    let sum = 0;
    for (const voice of liveVoices(context.currentTime)) sum += voice.gain;
    return sum;
  }

  // The noise buffer the click slices: one buffer per context, white noise
  // made in code (STANDARDS.md §2: media in code first).
  function noiseBuffer(ctx) {
    if (noise) return noise;
    const frames = Math.ceil(ctx.sampleRate * CLICK_NOISE_S);
    noise = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
    return noise;
  }

  // The dull thud: a triangle sweeping 120 Hz down to 48 Hz under a lowpass,
  // rising out of silence in 6 ms and decaying to the floor over 130 ms.
  function synthThud(ctx, peak, now) {
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(THUD_START_HZ, now);
    osc.frequency.exponentialRampToValueAtTime(THUD_END_HZ, now + THUD_DECAY_S);
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = THUD_LOWPASS_HZ;
    const gain = ctx.createGain();
    scheduleEnvelope(gain.gain, peak, now, CUE_ENVELOPES.break);
    osc.connect(lowpass);
    lowpass.connect(gain);
    gain.connect(master);
    osc.start(now);
    osc.stop(now + THUD_STOP_S);
    osc.onended = () => {
      gain.disconnect();
      lowpass.disconnect();
    };
  }

  // The dry click: a band-passed noise burst, 2 ms up and silent again by
  // 35 ms — no tail, no reverb, no click at either edge.
  function synthClick(ctx, peak, now) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx);
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = CLICK_BAND_HZ;
    band.Q.value = CLICK_BAND_Q;
    const gain = ctx.createGain();
    scheduleEnvelope(gain.gain, peak, now, CUE_ENVELOPES.place);
    src.connect(band);
    band.connect(gain);
    gain.connect(master);
    src.start(now);
    src.stop(now + CLICK_STOP_S);
    src.onended = () => {
      gain.disconnect();
      band.disconnect();
    };
  }

  // One cue: refuse when the sound is off, when the peak is zero, or when
  // the summed gain of the live cues plus this peak would cross the master
  // ceiling (the dropped cue keeps many sounds from distorting). Otherwise
  // synthesise, count, and book the voice until its lifetime passes.
  function play(kind) {
    if (!source.isEnabled()) return false;
    const ctx = ensureContext();
    if (!ctx) return false;
    // A suspended context is resumed on the spot; a refusal is swallowed as
    // in unlock() (docs/DECISIONS.md, ticket 311).
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    const peak = cuePeak(levels, kind, source.volume());
    if (!(peak > 0)) return false; // a zero volume starts nothing audible
    const now = ctx.currentTime;
    let sum = 0;
    for (const voice of liveVoices(now)) sum += voice.gain;
    if (!staysUnderCeiling(sum, peak, levels.master)) return false; // the ceiling: drop, never distort
    const lifetime = kind === "break" ? THUD_STOP_S : CLICK_STOP_S;
    if (kind === "break") {
      synthThud(ctx, peak, now);
      breakCount += 1;
    } else {
      synthClick(ctx, peak, now);
      placeCount += 1;
    }
    voices.push({ until: now + lifetime, gain: peak });
    return true;
  }

  return {
    unlock,
    playBreak: () => play("break"),
    playPlace: () => play("place"),
    // The counters the sound proofs read: cues that actually started.
    get breakCount() {
      return breakCount;
    },
    get placeCount() {
      return placeCount;
    },
    // The summed gain of the live cues, in context time.
    get cueGain() {
      return cueGain();
    },
    get hasContext() {
      return context !== null;
    },
    get contextState() {
      return context ? context.state : "none";
    },
  };
}
