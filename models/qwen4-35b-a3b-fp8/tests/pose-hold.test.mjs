// pose-hold.test.mjs — the hold guarantee of ticket #312's acceptance criteria.
//
// "The pose holds through the capture settle and wait steps, so gravity and
// the aim ray cannot shift the frame." A held pose parks the body: the
// frame loop runs, the aim ray keeps firing, the body does not move. A pose
// without the hold keeps the old contract (ticket #305): gravity settles
// the body before the first click, which the break/place proofs rely on.
// Hermetic: local server + system Chrome through the shared harness; the
// file skips where puppeteer-core cannot resolve.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createWorldSession, BROWSER_SKIP_REASON } from "./world-harness.mjs";

let session;

before(async () => {
  if (BROWSER_SKIP_REASON) return;
  session = await createWorldSession({ width: 640, height: 400 });
  await session.openWorld();
  await session.play();
});

after(async () => {
  if (session) await session.close();
});

const aerial = { x: 11.5, y: 30, z: 85.5, yaw: 0.4, pitch: -0.2 };

test("hook: a held pose parks the body through settle frames", { skip: BROWSER_SKIP_REASON }, async () => {
  const out = await session.page.evaluate(async (pose) => {
    const mw = window.mineworld;
    mw.pose({ ...pose, hold: true });
    const before = { ...mw.player, yaw: mw.yaw, pitch: mw.pitch };
    const cam = mw.stage.camera;
    const cam0 = { x: cam.position.x, y: cam.position.y, z: cam.position.z };
    const f0 = mw.frames();
    const t0 = Date.now();
    while (mw.frames() - f0 < 30 && Date.now() - t0 < 30000) {
      await new Promise((r) => setTimeout(r, 50));
    }
    return { before, after: { ...mw.player, yaw: mw.yaw, pitch: mw.pitch }, cam0, frames: mw.frames() - f0 };
  }, aerial);
  assert.ok(out.frames >= 10, `only ${out.frames} frames ran: the hold proof needs the loop alive`);
  for (const key of ["x", "y", "z", "yaw", "pitch"]) {
    assert.equal(out.after[key], out.before[key], `a held pose let ${key} drift: ${out.before[key]} -> ${out.after[key]}`);
  }
  assert.equal(out.cam0.y, await session.page.evaluate(() => window.mineworld.stage.camera.position.y),
    "a held pose let the camera fall");
});

test("hook: a pose without the hold still lets gravity settle the body", { skip: BROWSER_SKIP_REASON }, async () => {
  const out = await session.page.evaluate(async (pose) => {
    const mw = window.mineworld;
    mw.pose({ ...pose, hold: false });
    const y0 = mw.player.y;
    const t0 = Date.now();
    let grounded = false;
    while (Date.now() - t0 < 8000) {
      if (mw.grounded) { grounded = true; break; }
      await new Promise((r) => setTimeout(r, 50));
    }
    return { y0, y1: mw.player.y, grounded };
  }, aerial);
  assert.ok(out.y1 < out.y0 - 1, `the body did not fall: ${out.y0} -> ${out.y1}`);
  assert.ok(out.grounded, "the body never reached the ground: the break/place contract is broken");
});