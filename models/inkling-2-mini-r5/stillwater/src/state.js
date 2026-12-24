// stillwater/src/state.js — the shared mutable product state.
//
// The scene creates it once and every animated system reads it. The media
// query matcher is injectable, so hermetic tests drive both matcher values
// without a DOM. Nothing here touches three.js.
//
// While reducedMotion is true the water's time uniform is frozen (the
// ripples hold still); while false the scene advances it (PRD "Motion":
// with reduced motion on, the water is still). The flag is the one shared
// seam: a later settings ticket can flip it and the ripple clock follows.

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

// The real matcher, wrapped as the default argument: importing this module
// stays safe where matchMedia does not exist (nothing runs at import), but
// calling createProductState() WITHOUT injecting a matcher throws there —
// the default reaches globalThis.matchMedia. Browsers have it; the tests
// always inject their own.
const browserMatcher = (query) => globalThis.matchMedia(query);

export function createProductState(matchMedia = browserMatcher) {
  const query = matchMedia(REDUCED_MOTION_QUERY);
  const state = {
    reducedMotion: query.matches,
    // The ripple freeze: true while the water must hold still. Reads the
    // live property, so a later settings ticket can flip reducedMotion and
    // the water follows.
    waterIsFrozen: () => state.reducedMotion,
    // The walk's invert-Y flag (ticket ticket 284): false by default, the sign
    // lever stepWalk reads. The settings ticket (ticket 288) binds persistence
    // later; the field lives here so one state owns every product flag.
    invertY: false,
  };
  // A mid-session OS change moves the flag live (code review round 8: a
  // boot-time read ignored the change). An injected stub matcher may carry
  // no addEventListener; the guard keeps the tests DOM-free.
  if (typeof query.addEventListener === "function") {
    query.addEventListener("change", (event) => {
      state.reducedMotion = event.matches;
    });
  }
  return state;
}