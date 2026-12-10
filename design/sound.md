# Sound

Sound gives half of the feeling of a product, and most generated
products have a few bare beeps. A small amount of sound design gives a
large gain.

## Decide first

Write these in the **Sound** part of the direction:

- **The family of timbres.** One material from the reference world:
  wood, glass, metal, water, soft electronics, an old computer. All
  sounds come from this family.
- **The key.** One scale that all pitched cues use, for example C major
  pentatonic (C D E G A). Notes from one pentatonic scale never clash,
  also when several cues play together.
- **The groups and their levels**: effects, ambience, music.
- **Ambience and music**: yes or no, and why.

## Every sound needs an envelope

A sound that starts or stops at full level makes a click. An envelope
is the shape of the loudness over time. Always ramp the gain:

```js
const t = ctx.currentTime;
gain.gain.setValueAtTime(0.0001, t);
gain.gain.exponentialRampToValueAtTime(peak, t + 0.01);   // attack: 10 ms
gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.25); // decay
osc.start(t);
osc.stop(t + 0.26);
```

- A short attack (5 to 20 ms) sounds like a hit or a pluck.
- A long attack (100 ms and more) sounds soft, like a pad.
- The decay time gives the size: 80 ms is a tick, 600 ms is a bell.
- An exponential ramp cannot reach 0. Ramp to 0.0001.

## Make a sound rich

One oscillator is a beep. Use one or more of these:

- **Layers.** Two or three oscillators together: the note, the octave
  above at a lower level, and a third that is a few cents out of tune.
- **Noise.** A short burst of filtered noise at the start gives the
  "hit". Explosions, wind, water and steps are mostly filtered noise.
- **Filter movement.** A low-pass filter that closes during the sound
  makes it natural (bright start, dull end).
- **Pitch movement.** A fast fall in pitch gives a thump or a laser. A
  rise gives a "pick up" feeling.
- **Space.** A short delay or a reverb puts all sounds in the same
  room. One shared reverb for the whole product is enough.

## Give sounds meaning

- Good events rise in pitch. Bad events fall.
- A more important event is longer, lower or has more layers.
- A sound that repeats often must be short and quiet, and must vary:
  change the pitch by a few percent each time, or step through the
  scale. A combo that climbs the scale feels like progress.
- Not every action needs a sound. Silence makes the important sounds
  stronger.

## The mix

- Route all sound through one master gain. Give each group its own gain
  below it. The settings (`STANDARDS.md` §4.1) control these gains.
- Put a `DynamicsCompressorNode` on the master as a limiter, so many
  sounds at once do not distort.
- Keep peaks low: about 0.2 to 0.3 for an effect, about 0.05 to 0.1 for
  ambience. Ambience sits far below the effects.
- Limit how many copies of one sound play at once.
- When an important sound plays, lower the ambience or music for a
  moment ("ducking").

## Ambience and music

An ambience bed is a quiet, continuous sound that makes the world feel
real: filtered noise for wind or water, a slow low drone, rare random
small sounds. Change it slowly over time, so the loop is not heard.

Generated music is hard to do well. Simple forms that work: a slow
sequence of notes from the scale with long envelopes, or a drone with
a few notes that fade in and out at random times. If the brief does not
need music, a good ambience bed is better than weak music.

## Browser rules

- A browser lets sound start only after a user action. Create or
  resume the `AudioContext` on the first click or key.
- Create one `AudioContext` for the product.
- Stop sound when the product pauses or the tab is hidden.

## Tools

The Web Audio API alone is enough for everything above. Small libraries
with licences that allow redistribution: ZzFX (MIT, very small, sound
effects from a list of numbers), jsfxr (Unlicense), Tone.js (MIT,
large, for sequenced music). Check the licence of any library before
you use it: some audio libraries have copyleft licences that do not fit
(`AGENTS.md`, "Freedom of means"). Pin the version.

## Tests

- Each cue function can be tested without a sound card: record the
  calls on a fake audio context and assert that the gain ramps up and
  down, that the peak is under the limit, and that the frequencies are
  in the scale.
- In a browser, `OfflineAudioContext` renders a cue to a buffer. Assert
  that the first and last samples are near 0 (no click) and that no
  sample is clipped.
