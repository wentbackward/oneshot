// config.js — the named constants of first-person play (ticket 305).
//
// One plain ES module holds the movement, look, seed and spawn numbers:
// speed, jump strength, gravity, reach, eye height and the pitch clamp the
// ticket names, plus the player box, the frame guard and the settings
// defaults. It imports nothing and touches no DOM global, so a node test
// imports the defaults directly (tests/config.test.mjs) while the browser
// bundle reads the same values — one source, no magic numbers in the loop.
//
// The seed, the spawn position and the spawn direction are named here too.
// The chosen spawn puts a hill side and a ledge within a short walk (the
// movement tests find both at run time and prove the criterion); the
// reasoning is recorded in docs/DECISIONS.md.

// --- world -----------------------------------------------------------------

// The initial seed is fixed: a reload rebuilds the identical world, which
// the determinism test and the movement proofs require. The New world menu
// item (shipped in ticket 306) reseeds inside the session only.
// Owned here since ticket 305; world.js builds from it.
export const WORLD_SEED = 20261228;

// The spawn: column (SPAWN_X, SPAWN_Z), facing SPAWN_YAW_DEGREES. The feet
// rest on the column top, derived from the terrain at load. The spawn shelf
// is a designed set piece: the "Spawn shelf" comment in world.js is the one
// source of its shape - a flat +x and -z corridor (the two open walking
// directions), a two-block hill side at -x with the runway the stall check
// needs, a two-block drop at +z past a flat runway (the ledge to walk off)
// and a one-block step at the +x+z diagonal (the slope neighbour the stand
// proof stands on). The round-5 code review caught this paragraph describing
// a pre-shelf tree (hill to the south-west, ledge to the west); the shipped
// shelf measures hill side at -x, ledge drop at +z and flat east/south
// neighbours. Every movement proof starts within a short walk of these
// features; the movement tests derive the directions at run time with the
// product's own physics across the face() tolerance band - a centre-ray
// search cannot see how the 0.6-wide box clips corners and feeder steps,
// and a single exact-yaw walk cannot see which column catches a fall when
// the yaw errs by a tenth of a degree.
export const SPAWN_X = 11;
export const SPAWN_Z = 85;
export const SPAWN_YAW_DEGREES = -90; // faces +x, along the open corridor

// --- movement ----------------------------------------------------------------

export const WALK_SPEED = 4.3; // blocks per second, relative to yaw
export const JUMP_SPEED = 8.7; // upward speed when jumping while grounded
export const GRAVITY = 30; // blocks per second squared, accelerating the fall
export const PLAYER_HALF_WIDTH = 0.3; // the axis-aligned box is 0.6 wide
export const PLAYER_HEIGHT = 1.8; // and 1.8 tall, like the player model
export const EYE_HEIGHT = 1.62; // the camera sits this far above the feet
export const STEP_HEIGHT = 1.0; // one-block steps climb without jumping
export const MAX_FRAME_DT = 0.1; // a stalled frame never steps more than 0.1 s
export const VERTICAL_SUBSTEP = 0.5; // falls integrate in chunks below this
export const SUPPORT_PROBE = 0.02; // the grounded probe reaches this far down

// --- look --------------------------------------------------------------------

// The pitch clamp: ±89 degrees, exported in degrees and radians so the
// product and the tests never re-derive it. The radian form builds from the
// degree constant: one source, no second literal to drift. Yaw has no
// clamp: looking around never stops at the screen edge.
export const PITCH_CLAMP_DEGREES = 89;
export const PITCH_CLAMP = (PITCH_CLAMP_DEGREES * Math.PI) / 180;

export const LOOK_SENSITIVITY = 0.0022; // radians of turn per pixel moved
export const ARROW_TURN_SPEED = 2.4; // radians per second, arrow-key fallback
export const FIELD_OF_VIEW = 75; // the default field of view (settings ticket 308)

// --- interaction ---------------------------------------------------------------

// The aim reach for breaking and placing blocks, named here per the ticket
// and consumed by ticket 309.
export const REACH = 5; // blocks from the eye

// --- shell (ticket 306) ---------------------------------------------------------

// The hint's life after Play: it shows for HINT_HOLD_MS, then fades over
// the --duration-slow token. The fade length is read from the computed
// style at run time (the JS never copies the token value), and reduced
// motion computes 0, so the hint hides right after the hold there.
export const HINT_HOLD_MS = 1800;
// Timer slack past the computed fade, so the hide lands after the last
// painted frame of the transition on a starved machine.
export const HINT_HIDE_MARGIN_MS = 120;

// The Escape grace period (ticket 306, design run 3 finding 1): when the
// browser releases the pointer lock on Escape, pointerlockchange opens
// the pause menu and the same key's keydown can still arrive at the page
// afterwards. A pause that began from a lock loss within this span
// swallows the keydown handler's resume branch — the press already spent
// itself opening the menu. Resume and Enter stay the plain close paths.
export const PAUSE_LOCK_LOSS_GRACE_MS = 500;

// --- settings surface (ticket 308) ------------------------------------------------

// The settings screen's numbers live here, once: the five defaults the
// corrupt-or-missing fallback restores, and the slider ranges and steps
// the screen's inputs take (main.js writes them onto the markup — the
// HTML carries no numbers of its own). The look trio doubles as the live
// object the look code and the camera read every frame (no allocation);
// the setters below are its only writers.

export const SENSITIVITY_MIN = 0.1;
export const SENSITIVITY_MAX = 3;
export const SENSITIVITY_STEP = 0.1;

export const FIELD_OF_VIEW_MIN = 55;
export const FIELD_OF_VIEW_MAX = 110;
export const FIELD_OF_VIEW_STEP = 1;

export const VOLUME_MIN = 0;
export const VOLUME_MAX = 1;
export const VOLUME_STEP = 0.05;

// The ticket's defaults: sensitivity 1.0, invert-Y off, field of view 75
// degrees, sound on, volume 0.8. The tests import them from here.
export const SETTINGS_DEFAULTS = {
  sensitivity: 1,
  invertY: false,
  fieldOfView: FIELD_OF_VIEW,
  sound: true,
  volume: 0.8,
};

export const LOOK_SETTINGS = {
  lookSpeed: SETTINGS_DEFAULTS.sensitivity,
  invertY: SETTINGS_DEFAULTS.invertY,
  fieldOfView: SETTINGS_DEFAULTS.fieldOfView,
};

export function setLookSpeed(multiplier) {
  LOOK_SETTINGS.lookSpeed = multiplier;
}

export function setInvertY(inverted) {
  LOOK_SETTINGS.invertY = Boolean(inverted);
}

export function setFieldOfView(degrees) {
  LOOK_SETTINGS.fieldOfView = degrees;
}
