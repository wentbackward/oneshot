// stillwater/src/fov.js — the aspect-adaptive camera FOV (ticket 280,
// design review round 2: the phone frame cropped the sun; ticket 284,
// banked debt 1: the portrait frame read flat).
//
// A pure ES module: no three.js, no DOM. The pinned VERTICAL FOV shrinks the
// horizontal view on tall screens, so the phone frame lost the sun at its
// edge. This holds the HORIZONTAL coverage of the desktop reference frame
// (fov.refAspect) and lets the vertical FOV move instead, clamped to the fov
// tokens' min/max. scene.js calls it at boot and on every resize.
//
// Ticket ticket 284 rebalance: on portrait aspects (aspect < 1) the vertical FOV
// also caps at fov.portraitMax. Holding the horizontal coverage on a tall
// frame asked for a near-vertical FOV, and the tall frame paid for it: a
// flat teal cap above and a blurred near bank below, half the audience's
// frame empty. The cap keeps the top edge inside the sky's gradient and the
// bottom edge on readable blades; the sun's azimuth stays inside the
// narrowed horizontal view (tests/fov.test.mjs pins both). The landscape
// side keeps the old rule untouched.

const RAD = Math.PI / 180;

// Vertical FOV (degrees) for a viewport of the given aspect. The horizontal
// tangent of the reference frame is held: tan(v/2) * aspect = tan(ref/2) *
// refAspect. Wider aspects ask for a narrower vertical FOV, down to fov.min;
// taller aspects open up to the cap below the fov tokens' max.
export function verticalFovFor(aspect, fovTokens) {
  if (!Number.isFinite(aspect) || aspect <= 0) {
    throw new RangeError(`verticalFovFor: aspect must be positive, got ${aspect}`);
  }
  const { default: refDegrees, min, max, refAspect, portraitMax } = fovTokens;
  const hTan = Math.tan(refDegrees * RAD * 0.5) * refAspect;
  const v = (2 * Math.atan(hTan / aspect)) / RAD;
  const cap = aspect < 1 ? Math.min(max, portraitMax) : max;
  return Math.min(cap, Math.max(min, v));
}
