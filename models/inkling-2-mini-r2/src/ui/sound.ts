/**
 * Procedural sound for the 2048 product — Web Audio blips, no audio files.
 *
 * No DOM, no timers, no network, no browser globals at import time: the
 * context is created lazily on the first play, behind a guarded factory, so
 * a blocked/missing AudioContext (a non-browser harness, an autoplay policy)
 * can never take down the game loop. Erasable-only TypeScript.
 *
 * Contract (documented in docs/DECISIONS.md):
 *  - `createSound({ enabled, volume, createContext })` returns a handle:
 *      play(event)  — fires the blip for `merge` / `spawn` / `undo` / `win` / `over`.
 *        Never throws: the context is created lazily (on the first play, not
 *        at boot), and every failure — a throwing factory, a context whose
 *        methods throw or lie, an AudioContext that is blocked later — is
 *        swallowed. A disabled handle schedules nothing and never creates the
 *        context. Unknown events are a silent no-op.
 *      setEnabled(on) / isEnabled() — the master on/off the settings panel
 *        drives. setVolume(v) scales the peak of every blip (a fraction in
 *        [0, 1]; a non-number or out-of-range value clamps, a garbage value
 *        falls back to full). Toggling and setting never throws.
 *  - The default context factory reads `window.AudioContext` (or
 *    `webkitAudioContext`); anything missing/falsy returns null and the
 *    handle simply stays silent.
 */

export type SoundEvent = "merge" | "spawn" | "undo" | "win" | "over";

export interface SoundHandle {
  play(event: SoundEvent): void;
  setEnabled(on: boolean): void;
  isEnabled(): boolean;
  setVolume(v: number): void;
}

interface Tone {
  frequency: number;
  duration: number;
  type: OscillatorType;
  at: number;
}

/** The blip table — the product's sound design, drawn in code. */
const TONES: Record<SoundEvent, Tone[]> = {
  merge: [
    { frequency: 440, duration: 0.07, type: "triangle", at: 0 },
    { frequency: 660, duration: 0.09, type: "triangle", at: 0.06 },
  ],
  spawn: [{ frequency: 520, duration: 0.06, type: "triangle", at: 0 }],
  undo: [{ frequency: 340, duration: 0.09, type: "sine", at: 0 }],
  win: [
    { frequency: 523.25, duration: 0.09, type: "triangle", at: 0 },
    { frequency: 659.25, duration: 0.09, type: "triangle", at: 0.09 },
    { frequency: 783.99, duration: 0.18, type: "triangle", at: 0.18 },
  ],
  over: [{ frequency: 220, duration: 0.35, type: "sawtooth", at: 0 }],
};

function sanitizeVolume(value: unknown): number {
  const n = typeof value === "number" ? value : NaN;
  if (!Number.isFinite(n)) return 1;
  return Math.min(1, Math.max(0, n));
}

function defaultCreateContext(): any {
  if (typeof window === "undefined" || !window) return null;
  // webkitAudioContext is a legacy fallback invisible to the DOM lib types
  const w = window as any;
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) return null;
  return new Ctor();
}

/** The peak gain of a full-volume blip — scaled by the volume setting. */
const PEAK_GAIN = 0.16;

export function createSound(options: {
  enabled?: boolean;
  volume?: number;
  createContext?: () => any;
} = {}): SoundHandle {
  let enabled = options.enabled !== false;
  let volume = sanitizeVolume(options.volume);
  let ctx: any = null;

  function getContext(): any {
    if (!enabled) return null;
    if (ctx) return ctx;
    const create = options.createContext ?? defaultCreateContext;
    try {
      const c = create();
      if (c && typeof c.createOscillator === "function") {
        ctx = c;
        return c;
      }
      return null;
    } catch {
      return null;
    }
  }

  function scheduleTone(c: any, tone: Tone, t0: number): void {
    const osc = c.createOscillator();
    if (!osc) return;
    osc.type = tone.type;
    if (osc.frequency && typeof osc.frequency === "object") {
      osc.frequency.value = tone.frequency;
    }
    if (typeof c.createGain === "function") {
      const gain = c.createGain();
      if (gain && gain.gain && typeof gain.gain === "object") {
        gain.gain.value = PEAK_GAIN * volume;
        osc.connect(gain);
        gain.connect(c.destination);
      } else {
        osc.connect(c.destination);
      }
    } else {
      osc.connect(c.destination);
    }
    const start = t0 + tone.at;
    const end = start + tone.duration + 0.02;
    if (typeof osc.start === "function") osc.start(start);
    if (typeof osc.stop === "function") osc.stop(end);
  }

  function play(event: SoundEvent): void {
    if (!enabled) return;
    const toneList = TONES[event];
    if (!toneList) return;
    const c = getContext();
    if (!c) return;
    try {
      const t0 = typeof c.currentTime === "number" ? c.currentTime : 0;
      for (const tone of toneList) scheduleTone(c, tone, t0);
    } catch {
      // Sound failures are swallowed — no exception ever reaches the game loop.
    }
  }

  function setEnabled(on: boolean): void {
    enabled = Boolean(on);
  }

  function setVolume(v: unknown): void {
    volume = sanitizeVolume(v);
  }

  function isEnabled(): boolean {
    return enabled;
  }

  return { play, setEnabled, setVolume, isEnabled };
}
