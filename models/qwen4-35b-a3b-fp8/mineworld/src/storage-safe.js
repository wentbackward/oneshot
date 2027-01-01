// storage-safe.js — the one safe door to the page's localStorage
// (ticket 338, the review-308 should-fix 2).
//
// Where a browser blocks storage — private mode with storage denied, some
// embedded webviews — the localStorage ACCESSOR itself throws a
// SecurityError. A throw on that property access escapes main() and takes
// the whole boot path to the fatal screen, before the store ever sees the
// handle; the store's own guards cover a storage that throws on its
// METHODS, not the access that fetches it.
//
// The helper extends the guard to that one access. Where the accessor
// works, the page's own localStorage rides through UNCHANGED — the same
// handle, so the working path is identical by construction. Where the
// accessor throws, the caller gets null, and the settings store reads that
// as missing data on load and a silent loss on save (settings.js). Where
// no storage global exists at all, undefined rides through: a wiring fault
// the store still answers loudly.
//
// No other DOM global is named: node tests stub globalThis.localStorage
// to drive both routes (tests/storage-safe.test.mjs).

export function safeLocalStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return null; // the accessor threw: the storage is blocked
  }
}
