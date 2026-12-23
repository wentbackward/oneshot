// stillwater/src/smooth.js — the shared smoothstep helper (ticket 280,
// code review round 8: height.js and colour.js each carried their own copy
// of the same clamped smoothstep). One helper, one behaviour: 0 below a,
// 1 above b, smoothstep between.
export const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};