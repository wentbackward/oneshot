// network.test.mjs — ticket #312: the product requests nothing over the
// network after load, and never touches the design references.
//
// Criterion 6 of #312: boot the page in a headless browser, let it finish
// loading, then read every performance.getEntriesByType("resource") URL:
// each one must be same-origin (or a data:/blob: URI). A shipped file that
// pointed at design/references or at any remote host would show up here as
// a foreign-origin resource. The file lived at the repo root until review
// round 1 MUST FIX 3: the root has no package.json and no node_modules, so
// puppeteer-core never resolved from there and the test skipped everywhere
// ("skipped 1 … ERR_MODULE_NOT_FOUND"). It moves into the sandbox, served
// like the other browser suites through world-harness.mjs, where the dev
// worktree's node_modules resolve the library and the run is proven.
// Hermetic: local server + system Chrome; where puppeteer-core cannot
// resolve (clean gate checkout) the file skips through BROWSER_SKIP_REASON.
// Run from the sandbox folder: node tests/network.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createWorldSession, BROWSER_SKIP_REASON } from "./world-harness.mjs";

let session;

before(async () => {
  if (BROWSER_SKIP_REASON) return;
  session = await createWorldSession({ width: 640, height: 400 });
  await session.openWorld();
});

after(async () => {
  if (session) await session.close();
});

test("network: the loaded page requests every resource from its own origin", { skip: BROWSER_SKIP_REASON }, async () => {
  const out = await session.page.evaluate(() => ({
    origin: location.origin,
    urls: performance.getEntriesByType("resource").map((e) => e.name),
  }));
  assert.ok(out.urls.length > 0, "the page recorded no resource entries: the sampling path is broken");
  for (const url of out.urls) {
    if (url.startsWith("data:") || url.startsWith("blob:")) continue;
    assert.equal(new URL(url).origin, out.origin, `the page requested a foreign origin: ${url}`);
    assert.ok(!url.includes("design/references"), `the page requested the design references: ${url}`);
  }
});
