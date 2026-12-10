# Motion and feedback

Motion has three jobs: to show cause and effect, to guide the eye, and
to give the product a character. Motion that does none of these is
noise.

## Timing

- Feedback to an action starts within 100 ms (`STANDARDS.md` §4.1).
- Small changes (a button, a hover, a toggle): about 100 ms.
- A piece that moves, a panel that opens: about 150 to 250 ms.
- A screen change or a large reveal: about 300 to 500 ms.
- Longer than 500 ms feels slow, unless the product is calm by design.
- Take every duration from the tokens.

## Easing

Linear motion looks mechanical. Real things speed up and slow down.

- **Ease out** (fast start, slow end) for things that appear or answer
  the user. It feels responsive. Example: `cubic-bezier(0.2, 0.8, 0.2, 1)`.
- **Ease in** (slow start, fast end) for things that leave.
- **Ease in-out** for things that move from one place to another.
- **Overshoot** (goes a little past the end, then settles) gives a
  playful, springy character. Use it only if the brief is playful.
- Use one family in the whole product.

## Feedback ("juice")

A good action answers on several channels at once. Each channel is
small. Together they make the action feel solid.

- The thing itself changes: scale, colour flash, squash and stretch.
- Something appears: particles, a ring, a number that floats up.
- The camera or the board answers: a small shake, a short pause of 30
  to 60 ms on a heavy hit.
- A sound plays (`sound.md`).

Scale the answer to the importance of the event. A common action gets a
small answer. A rare, important event gets the big one. If everything
shakes, nothing is important.

## Life in a still scene

A scene with no motion looks dead. Add slow, small, continuous motion:
drifting particles, a light that breathes, a gentle float. Keep it slow
(periods of 2 to 10 seconds) and small, so it does not pull the eye
from the content.

## How to animate

- Use the frame time (`requestAnimationFrame` with a time difference).
  Speed must not change with the frame rate.
- In the DOM, animate `transform` and `opacity`. They are cheap. A
  change to size or position properties makes the browser do layout
  again, which is slow.
- Do not create objects in the frame loop. Reuse particles from a pool.

## Reduced motion

Some users get ill from motion. Honour the browser preference
(`@media (prefers-reduced-motion: reduce)` in CSS,
`matchMedia('(prefers-reduced-motion: reduce)')` in script):

- remove shake, zoom, parallax and large movement;
- replace slides with short fades;
- keep the feedback that carries information (a colour change, a sound).

The product must stay fully usable in this mode.
