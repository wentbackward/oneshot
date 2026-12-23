// stillwater/src/fov.js — the aspect-adaptive camera FOV (ticket 280,
// design review round 2: the phone frame cropped the sun).
//
// A pure ES module: no three.js, no DOM. The pinned VERTICAL FOV shrinks the
// horizontal view on tall screens, so the phone frame lost the sun at its
// edge. This holds the HORIZONTAL coverage of the desktop reference frame
// (fov.refAspect) and lets the vertical FOV move instead, clamped to the
// fov tokens' min/max. scene.js calls it at boot and in the resize handler.

const RAD = Math.PI / 180;

// Vertical FOV (degrees) for a viewport of the given aspect. The horizontal
// tangent of the reference frame is held: tan(v/2) * aspect = tan(ref/2) *
// refAspect. Wider aspects ask for a narrower vertical FOV, down to fov.min;
// taller aspects open up to fov.max.
export function verticalFovFor(aspect, fovTokens) {
  if (!Number.isFinite(aspect) || aspect <= 0) {
    throw new RangeError(`verticalFovFor: aspect must be positive, got ${aspect}`);
  }
  const { default: refDegrees, min, max, refAspect } = fovTokens;
  const hTan = Math.tan(refDegrees * RAD * 0.5) * refAspect;
  const v = (2 * Math.atan(hTan / aspect)) / RAD;
  return Math.min(max, Math.max(min, v));
}
