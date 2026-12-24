#!/usr/bin/env node
// ================================================================
// Tests — the shared product state (ticket #281, PRD "Water" row).
//
// Covers, per the ticket's acceptance criteria:
//  1. reducedMotion follows the injected prefers-reduced-motion matcher,
//     for both matcher values;
//  2. the water freeze predicate flips with the flag;
//  3. a mid-session media-query change moves the flag live (the OS can flip
//     the preference while the page runs);
//  4. the state reads exactly the prefers-reduced-motion query;
//  5. invertY defaults to false (ticket #284): the walker's pitch sign flip
//     starts un-inverted and the settings ticket binds persistence later.
//
// Hermetic: a pure module with an injected matcher stub. No DOM, no
// network, no browser.
// Run: node tests/state.test.mjs
// ================================================================
import { createProductState } from "../stillwater/src/state.js";

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

// A matcher stub: records every query it was asked and answers with
// `matches`. With `listen`, the answer also carries addEventListener so
// the state can subscribe to mid-session changes.
const matcherFor = (matches, listen = false) => {
  const queries = [];
  const listeners = [];
  const matcher = (query) => {
    queries.push(query);
    const mq = { matches };
    if (listen) {
      mq.addEventListener = (_type, fn) => listeners.push(fn);
    }
    return mq;
  };
  matcher.queries = queries;
  matcher.listeners = listeners;
  return matcher;
};

const still = createProductState(matcherFor(true));
check("reducedMotion is true when the media query matches",
  still.reducedMotion === true,
  `got ${still.reducedMotion}`);
check("the water freeze predicate is true under reduced motion",
  still.waterIsFrozen() === true);

const moving = createProductState(matcherFor(false));
check("reducedMotion is false when the media query does not match",
  moving.reducedMotion === false,
  `got ${moving.reducedMotion}`);
check("the water freeze predicate is false without reduced motion",
  moving.waterIsFrozen() === false);

check("the freeze predicate flips with the flag",
  still.waterIsFrozen() !== moving.waterIsFrozen());

// A mid-session OS change: the state subscribes and follows.
const liveMatcher = matcherFor(false, true);
const live = createProductState(liveMatcher);
check("a live matcher change moves the flag to reduced motion",
  liveMatcher.listeners.length === 1
  && (liveMatcher.listeners[0]({ matches: true }), live.reducedMotion === true && live.waterIsFrozen() === true),
  `listeners=${liveMatcher.listeners.length} flag=${live.reducedMotion}`);
check("a live matcher change back moves the flag to motion",
  (liveMatcher.listeners[0]({ matches: false }), live.reducedMotion === false && live.waterIsFrozen() === false),
  `flag=${live.reducedMotion}`);

// The state is the shared mutable seam: a later settings ticket can flip
// the flag and the freeze predicate follows without a new matcher.
const handFlipped = createProductState(matcherFor(false));
handFlipped.reducedMotion = true;
check("the freeze predicate reads the live flag, not a snapshot",
  handFlipped.waterIsFrozen() === true);

const asked = matcherFor(false);
createProductState(asked);
check("the state reads the prefers-reduced-motion query",
  asked.queries.includes("(prefers-reduced-motion: reduce)"),
  JSON.stringify(asked.queries));

// The walk ticket adds the invert-Y field here; the settings ticket (#288)
// binds persistence later. Default false: the pitch sign starts un-inverted.
check("invertY defaults to false", moving.invertY === false,
  `got ${JSON.stringify(moving.invertY)}`);
const flippedState = createProductState(matcherFor(false));
flippedState.invertY = true;
check("invertY is a live mutable field the walker reads", flippedState.invertY === true);

if (failed) console.error(`${failed} check(s) failed`);
else console.log("state.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;
