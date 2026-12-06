// sound.js — the synthesized break/place sounds for MineWorld. Pure ESM, no
// browser APIs: the caller injects an AudioContext (main.js lazily creates
// one), so the module is hermetically testable in node.
//
// Contract:
//   - playSound(ctx, kind, settings) — builds the two short synthesized clips
//     (square-drop for "break", triangle-rise for "place"; any other kind
//     plays the place shape). The settings' sound on/off and volume control
//     the clip: disabled or silent settings build nothing and report false;
//     otherwise the peak gain is scaled by the volume. Returns true when the
//     clip was started. A null context is never an error.

import { sanitizeSettings } from "./settings.js";

export const CLIPS = Object.freeze({
  break: { type: "square", from: 190, to: 55, peak: 0.22, dur: 0.16, rampAt: 0.14 },
  place: { type: "triangle", from: 400, to: 880, peak: 0.16, dur: 0.11, rampAt: 0.09 },
});

export function playSound(ctx, kind, settings) {
  if (!ctx) return false;
  const s = sanitizeSettings(settings);
  if (!s.sound) return false;
  const volume = s.volume;
  if (volume <= 0) return false;
  const clip = CLIPS[kind] ?? CLIPS.place;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = clip.type;
  osc.frequency.setValueAtTime(clip.from, t);
  osc.frequency.exponentialRampToValueAtTime(clip.to, t + clip.rampAt);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(clip.peak * volume, t + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + clip.dur);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.2);
  return true;
}
