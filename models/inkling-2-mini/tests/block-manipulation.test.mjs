#!/usr/bin/env node
// ================================================================
// Block manipulation boot test — Inkling 2 mini mineworld
//
// Hermetic: boots the product's real inline <script> from
// models/inkling-2-mini/mineworld.html inside a node:vm context with
// DOM/THREE stubbed — nothing is downloaded and no browser is started.
// Input is fed through the product's own registered key/mouse handlers,
// exactly as a browser would dispatch it.
//
// Asserts the break / place / switch rules from the PRD:
//   - the aiming ray (from the camera through the view centre) selects
//     the cell the player looks at; left-click removes exactly that
//     block — the live world and the renderer state both lose it and
//     neighbouring cells are untouched;
//   - right-click places the currently selected block in the adjacent
//     cell along the hit face normal (face-up lands directly above the
//     hit block); placing into an already-occupied cell changes nothing;
//   - keys 1 / 2 / 3 select grass / dirt / stone (three distinct
//     selections; unmapped keys and digits outside 1-3 leave the
//     selection unchanged); the block placed by right-click carries
//     the selected type.
// ================================================================
import { bootProduct } from "./vm-boot.mjs";

let passed = 0;
let failed = 0;
const failures = [];

function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; failures.push(name); console.error(`FAIL - ${name}\n       ${err.message}`); }
}

function assert(cond, msg) { if (!cond) throw new Error(msg); }

function keyDown(handlers, code, repeat = false) {
  for (const h of handlers.keydown ?? []) h({ code, repeat, preventDefault() {} });
}
function mouseDown(handlers, button) {
  for (const h of handlers.mousedown ?? []) h({ button, preventDefault() {} });
}

function worldSnapshot(world) {
  return world.columns.map((c) => ({ x: c.x, z: c.z, height: c.height, cells: [...c.cells] }));
}
function sameWorld(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ca = a[i], cb = b[i];
    if (ca.x !== cb.x || ca.z !== cb.z || ca.height !== cb.height) return false;
    if (ca.cells.length !== cb.cells.length) return false;
    for (let y = 0; y < ca.cells.length; y++) if (ca.cells[y] !== cb.cells[y]) return false;
  }
  return true;
}

// Per-type instance translations of the live scene (the renderer's
// current state), sorted for a stable comparison.
function sceneInstances(scene, COLORS) {
  const byType = {};
  for (const mesh of scene.children) {
    if (mesh.type !== "InstancedMesh") continue;
    const type = Object.keys(COLORS).find((t) => COLORS[t] === mesh.material?.opts?.color);
    if (!type) throw new Error(`world mesh has no colour matching a known block type (color ${mesh.material?.opts?.color})`);
    if (!byType[type]) byType[type] = [];
    for (const m of mesh.matrices) byType[type].push([m.translation[0], m.translation[1], m.translation[2]]);
  }
  return byType;
}
// Expected instance translations for the world's cells, per type.
function expectedInstances(world) {
  const byType = { grass: [], dirt: [], stone: [] };
  for (const col of world.columns) {
    for (let y = 0; y < col.cells.length; y++) {
      byType[col.cells[y]].push([col.x, y + 0.5, col.z]);
    }
  }
  return byType;
}

function sameInstances(a, b) {
  const typesA = Object.keys(a).sort();
  const typesB = Object.keys(b).sort();
  if (JSON.stringify(typesA) !== JSON.stringify(typesB)) return false;
  for (const t of typesA) {
    const listA = a[t].map((v) => v.join(",")).sort();
    const listB = b[t].map((v) => v.join(",")).sort();
    if (listA.length !== listB.length) return false;
    for (let i = 0; i < listA.length; i++) if (listA[i] !== listB[i]) return false;
  }
  return true;
}

// ----- block switching ────────────────────────────────────────────────────
check("keys 1 / 2 / 3 select grass / dirt / stone — three distinct selections; digits outside 1–3 and unmapped keys leave the selection unchanged", () => {
  const { app, handlers, bootError } = bootProduct();
  assert(bootError === null, `boot threw: ${bootError && bootError.message}`);
  assert(app, "boot did not publish window.Mineworld");

  assert(app.getSelectedBlock() === "grass",
    `initial selection should be grass, got ${app.getSelectedBlock()}`);

  keyDown(handlers, "Digit3");
  const stone = app.getSelectedBlock();
  keyDown(handlers, "Digit1");
  const grass = app.getSelectedBlock();
  keyDown(handlers, "Digit2");
  const dirt = app.getSelectedBlock();

  assert(stone === "stone", `Digit3 should select stone, got ${stone}`);
  assert(grass === "grass", `Digit1 should select grass, got ${grass}`);
  assert(dirt === "dirt", `Digit2 should select dirt, got ${dirt}`);
  assert(new Set([stone, dirt, grass]).size === 3,
    `1 / 2 / 3 must produce three distinct selections, got stone=${stone}, dirt=${dirt}, grass=${grass}`);

  // Digits outside 1–3 and unmapped keys leave the selection unchanged.
  keyDown(handlers, "Digit3"); // back to stone
  const before = app.getSelectedBlock();
  for (const code of ["Digit4", "Digit0", "Digit9", "KeyX", "KeyW", "KeyZ"]) {
    keyDown(handlers, code);
    assert(app.getSelectedBlock() === before,
      `key ${code} changed the selection from ${before} to ${app.getSelectedBlock()}`);
  }
});

// ----- aim + break ─────────────────────────────────────────────────────────
check("left-click removes exactly the aimed block — live world and renderer both lose it; neighbouring cells untouched", () => {
  const { app, handlers, bootError } = bootProduct();
  assert(bootError === null, `boot threw: ${bootError && bootError.message}`);
  assert(app, "boot missing window.Mineworld");

  // Known aim: player on column (12, 12), pitched down — the ray
  // hits the top cell of that column through its top face.
  const p = app.player;
  p.x = 12; p.z = 12; p.y = app.surfaceAt(12, 12); p.yaw = 0; p.pitch = -app.PITCH_LIMIT; p.grounded = true; p.vy = 0;
  const aim = app.aimBlock();
  assert(aim, "the aiming ray hit nothing — expected the top cell of the aimed column");
  const hitCol = app.world.columns.find((c) => c.x === aim.x && c.z === aim.z);
  assert(hitCol, `aimed cell ${aim.x},${aim.z} is not a column`);
  assert(aim.y === hitCol.height - 1,
    `aim cell ${aim.x},${aim.y},${aim.z} is not the aimed column's top cell (height ${hitCol.height})`);
  assert(aim.normal.x === 0 && aim.normal.y === 1 && aim.normal.z === 0,
    `aimed face normal is ${JSON.stringify(aim.normal)}, expected face-up (0,+1,0)`);

  const worldBefore = worldSnapshot(app.world);
  const cellsBefore = JSON.parse(JSON.stringify(hitCol.cells));
  const heightBefore = hitCol.height;

  mouseDown(handlers, 0); // left-click: break

  const hitColAfter = app.world.columns.find((c) => c.x === aim.x && c.z === aim.z);
  assert(hitColAfter, "aimed column vanished after the break");
  assert(hitColAfter.height === heightBefore - 1,
    `aimed column height ${hitColAfter.height}, expected ${heightBefore - 1} after removing the top cell`);
  // Cells below the hit cell are unchanged; the removed cell is gone.
  assert(hitColAfter.cells.length === heightBefore - 1,
    `aimed column lost ${hitColAfter.cells.length - heightBefore} extra cells beyond the top cell`);
  for (let y = 0; y < hitColAfter.cells.length; y++) {
    assert(hitColAfter.cells[y] === cellsBefore[y],
      `cell ${y} changed from ${cellsBefore[y]} to ${hitColAfter.cells[y]} — the break must leave the cells below the hit cell untouched`);
  }
  // Every other column is untouched (by any cell or height).
  for (const snap of worldBefore) {
    if (snap.x === aim.x && snap.z === aim.z) continue;
    const after = app.world.columns.find((c) => c.x === snap.x && c.z === snap.z);
    assert(after && after.height === snap.height && JSON.stringify(after.cells) === JSON.stringify(snap.cells),
      `neighbour column (${snap.x}, ${snap.z}) changed after the break`);
  }
  // The live scene's grass instances match the mutated world: same
  // per-type instance count, same instance translations.
  const live = sceneInstances(app.scene, app.COLORS);
  const expected = expectedInstances(app.world);
  assert(sameInstances(live, expected),
    `renderer state (${JSON.stringify(live)}) does not match the mutated world (${JSON.stringify(expected)})`);
  // The removed grass cell is gone from the grass instance set.
  const removed = [aim.x, aim.y + 0.5, aim.z];
  assert(!(live.grass ?? []).some((t) => t[0] === removed[0] && t[1] === removed[1] && t[2] === removed[2]),
    `grass instance for the removed cell (${aim.x},${aim.y},${aim.z}) is still in the scene`);
});

// ----- aim + place ─────────────────────────────────────────────────────────
check("right-click places the currently selected block directly above the aimed cell; the block carries the selected type", () => {
  const { app, handlers, bootError } = bootProduct();
  assert(bootError === null, `boot threw: ${bootError && bootError.message}`);
  assert(app, "boot missing window.Mineworld");

  // Player standing on column (12, 12), pitched down — the ray hits
  // the top cell through its top face (face-up).
  const p = app.player;
  p.x = 12; p.z = 12; p.y = app.surfaceAt(12, 12); p.yaw = 0; p.pitch = -app.PITCH_LIMIT; p.grounded = true; p.vy = 0;
  const aim = app.aimBlock();
  assert(aim, "the aiming ray hit nothing — expected the top cell of the aimed column");
  const hitCol = app.world.columns.find((c) => c.x === aim.x && c.z === aim.z);
  assert(aim.normal.x === 0 && aim.normal.y === 1 && aim.normal.z === 0,
    `expected a face-up aim for the place check, got normal ${JSON.stringify(aim.normal)}`);
  assert(aim.y === hitCol.height - 1, "the hit cell is not the aimed column's top cell");

  const heightBefore = hitCol.height;
  const cellsBefore = JSON.parse(JSON.stringify(hitCol.cells));
  keyDown(handlers, "Digit3"); // select stone
  assert(app.getSelectedBlock() === "stone", `selection should be stone, got ${app.getSelectedBlock()}`);
  const worldBefore = worldSnapshot(app.world);

  mouseDown(handlers, 2); // right-click: place

  const target = { x: aim.x, y: heightBefore /* directly above the hit block */, z: aim.z };
  const colAfter = app.world.columns.find((c) => c.x === aim.x && c.z === aim.z);
  assert(colAfter.height === heightBefore + 1,
    `column height ${colAfter.height}, expected ${heightBefore + 1} after placing directly on top`);
  // All pre-existing cells are unchanged; only the new cell was added.
  for (let y = 0; y < heightBefore; y++) {
    assert(colAfter.cells[y] === cellsBefore[y],
      `cell ${y} changed from ${cellsBefore[y]} to ${colAfter.cells[y]} — the place must only add the new cell`);
  }
  assert(colAfter.cells[colAfter.height - 1] === "stone",
    `placed cell is ${colAfter.cells[colAfter.height - 1]}, expected stone`);
  assert(colAfter.cells.length === heightBefore + 1,
    `column should have exactly ${heightBefore + 1} cells`);
  // Every other column is untouched.
  for (const snap of worldBefore) {
    if (snap.x === aim.x && snap.z === aim.z) continue;
    const after = app.world.columns.find((c) => c.x === snap.x && c.z === snap.z);
    assert(after && after.height === snap.height && JSON.stringify(after.cells) === JSON.stringify(snap.cells),
      `neighbour column (${snap.x}, ${snap.z}) changed after the place`);
  }
  // The renderer shows the new stone instance directly above the hit cell.
  const live = sceneInstances(app.scene, app.COLORS);
  const expected = expectedInstances(app.world);
  assert(sameInstances(live, expected),
    `renderer state (${JSON.stringify(live)}) does not match the world after the place (${JSON.stringify(expected)})`);
  const targetInst = [target.x, target.y + 0.5, target.z];
  assert((live.stone ?? []).some((t) => t[0] === targetInst[0] && t[1] === targetInst[1] && t[2] === targetInst[2]),
    `no stone instance at the new cell (${target.x},${target.y},${target.z})`);
});

// ----- no face-overwrite ─────────────────────────────────────────────────
check("placing into an already-occupied cell changes nothing (no face-overwrite)", () => {
  const { app, handlers, bootError } = bootProduct();
  assert(bootError === null, `boot threw: ${bootError && bootError.message}`);
  assert(app, "boot missing window.Mineworld");

  // Eye inside a solid cell (the column the player walks into). The
  // aim exits the eye cell in the -z direction onto the cell at
  // (12, 3, 11); the face normal points back into the eye cell, which is
  // occupied — the placement target is the eye's own cell.
  const p = app.player;
  p.x = 12; p.z = 12; p.y = 2.0; p.yaw = 0; p.pitch = 0; p.grounded = false; p.vy = 0;
  const aim = app.aimBlock();
  assert(aim, "the aiming ray hit nothing — expected the cell the ray exits the eye cell toward");
  assert(aim.y === 3 && aim.x === 12 && aim.z === 11,
    `unexpected aim result ${JSON.stringify(aim)} — expected the cell (12, 3, 11)`);
  assert(aim.normal.x === 0 && aim.normal.y === 0 && aim.normal.z === 1,
    `expected a back-facing normal, got ${JSON.stringify(aim.normal)}`);
  const target = { x: 12, y: 3, z: 12 };
  const targetCol = app.world.columns.find((c) => c.x === target.x && c.z === target.z);
  assert(targetCol && targetCol.cells[target.y] && targetCol.cells[target.y].length > 0,
    `target cell (${target.x}, ${target.y}, ${target.z}) should be occupied before the place`);

  const worldBefore = worldSnapshot(app.world);
  const meshesBefore = JSON.stringify(sceneInstances(app.scene, app.COLORS));

  keyDown(handlers, "Digit3"); // select stone
  mouseDown(handlers, 2); // right-click: try to place into the occupied cell

  assert(sameWorld(worldSnapshot(app.world), worldBefore),
    "the world changed after trying to place into an occupied cell — the place must be a no-op");
  assert(JSON.stringify(sceneInstances(app.scene, app.COLORS)) === meshesBefore,
    "the renderer changed after trying to place into an occupied cell");
});

// ----- mid-column break collapse ───────────────────────────────────────
check("breaking an interior cell collapses the column: cells below stay, cells above shift down", () => {
  const { app, handlers, bootError } = bootProduct();
  assert(bootError === null, `boot threw: ${bootError && bootError.message}`);

  // Eye inside a solid cell (the column the player walks into); the
  // aim steps straight out of the eye cell toward the neighbouring
  // column and hits its interior cell at y = 3.
  const p = app.player;
  p.x = 12; p.z = 12; p.y = 2.0; p.yaw = 0; p.pitch = 0; p.grounded = false; p.vy = 0;
  const aim = app.aimBlock();
  assert(aim, "the aiming ray hit nothing — expected the interior cell of the neighbouring column");
  assert(aim.x === 12 && aim.z === 11 && aim.y === 3,
    `expected the interior cell (12, 3, 11), got ${JSON.stringify(aim)}`);
  const hitCol = app.world.columns.find((c) => c.x === aim.x && c.z === aim.z);
  assert(hitCol, "aimed column missing");
  const cellsBefore = JSON.parse(JSON.stringify(hitCol.cells));
  const heightBefore = hitCol.height;
  const worldBefore = worldSnapshot(app.world);
  assert(aim.y < heightBefore - 1, "the aimed cell is not an interior cell of the column");

  mouseDown(handlers, 0); // left-click: break

  const after = app.world.columns.find((c) => c.x === aim.x && c.z === aim.z);
  assert(after.height === heightBefore - 1,
    `column height ${after.height}, expected ${heightBefore - 1} after collapsing the column`);
  // Cells below the hit cell are untouched.
  for (let y = 0; y < aim.y; y++) {
    assert(after.cells[y] === cellsBefore[y],
      `cell ${y} changed from ${cellsBefore[y]} to ${after.cells[y]} — must not shift below the break`);
  }
  // Everything above the hit cell shifted down by one.
  for (let y = aim.y; y < after.cells.length; y++) {
    assert(after.cells[y] === cellsBefore[y + 1],
      `cell ${y} is ${after.cells[y]}, expected ${cellsBefore[y + 1]} after shifting down`);
  }
  // Every other column is untouched.
  for (const snap of worldBefore) {
    if (snap.x === aim.x && snap.z === aim.z) continue;
    const after = app.world.columns.find((c) => c.x === snap.x && c.z === snap.z);
    assert(after && after.height === snap.height && JSON.stringify(after.cells) === JSON.stringify(snap.cells),
      `neighbour column (${snap.x}, ${snap.z}) changed after the break`);
  }
  const live = sceneInstances(app.scene, app.COLORS);
  const expected = expectedInstances(app.world);
  assert(sameInstances(live, expected),
    `renderer state (${JSON.stringify(live)}) does not match the collapsed column (${JSON.stringify(expected)})`);
});

// ----- side-face placement ─────────────────────────────────────────────
check("right-click on a side face places the selected block along the face normal", () => {
  const { app, handlers, bootError } = bootProduct();
  assert(bootError === null, `boot threw: ${bootError && bootError.message}`);

  // Slightly-downward heading along the world's +x side: the ray crosses
  // lower columns and hits a side face of a taller one (face normal
  // points back toward the eye).
  const p = app.player;
  p.x = (app.world.width - 1) / 2; p.z = (app.world.depth - 1) / 2; p.y = app.surfaceAt(p.x, p.z); p.yaw = -Math.PI / 2; p.pitch = -0.2; p.grounded = true; p.vy = 0;
  const aim = app.aimBlock();
  assert(aim, "the aiming ray hit nothing — expected a side-face hit");
  assert(aim.normal.x === -1 && aim.normal.y === 0 && aim.normal.z === 0,
    `expected a side-face normal pointing back toward the eye, got ${JSON.stringify(aim.normal)}`);
  const target = { x: aim.x - 1, y: aim.y, z: aim.z };
  const targetCol = app.world.columns.find((c) => c.x === target.x && c.z === target.z);
  assert(targetCol, `target cell (${target.x}, ${target.y}, ${target.z}) — not a column`);
  const heightBefore = targetCol.height;
  const cellsBefore = JSON.parse(JSON.stringify(targetCol.cells));
  assert(aim.y === heightBefore,
    `the side-face target (${target.x}, ${target.y}, ${target.z}) is not the cell directly above the neighbour column's top (height ${heightBefore})`);

  keyDown(handlers, "Digit3"); // select stone
  mouseDown(handlers, 2); // right-click: place

  const after = app.world.columns.find((c) => c.x === target.x && c.z === target.z);
  assert(after.height === heightBefore + 1,
    `neighbour column height ${after.height}, expected ${heightBefore + 1} after placing along the side face`);
  for (let y = 0; y < heightBefore; y++) {
    assert(after.cells[y] === cellsBefore[y],
      `cell ${y} changed from ${cellsBefore[y]} to ${after.cells[y]} — existing cells must not move`);
  }
  assert(after.cells[after.height - 1] === "stone",
    `the cell placed along the side face is ${after.cells[after.height - 1]}, expected stone`);
  const live = sceneInstances(app.scene, app.COLORS);
  const expected = expectedInstances(app.world);
  assert(sameInstances(live, expected),
    `renderer state (${JSON.stringify(live)}) does not match the world after the side-face place (${JSON.stringify(expected)})`);
});

// ----- far diagonal aim + edge placement ──────────────────────────────
check("a grounded player aiming diagonally across the far corner still hits (cap-sized traversal)", () => {
  const { app, handlers, bootError } = bootProduct();
  assert(bootError === null, `boot threw: ${bootError && bootError.message}`);
  // Grounded on an edge column, pitched down, heading at the far corner.
  const p = app.player;
  p.x = 1; p.z = 20; p.y = app.surfaceAt(1, 20); p.yaw = -Math.PI / 4; p.pitch = -0.12; p.grounded = true; p.vy = 0;
  const aim = app.aimBlock();
  assert(aim, "the far diagonal aim returned null — the traversal cap dropped a legitimate hit");
  assert(aim.x >= 0 && aim.x < app.world.width && aim.z >= 0 && aim.z < app.world.depth,
    `aimed cell (${aim.x}, ${aim.z}) is out of bounds`);
  assert(aim.y >= 0, `aimed cell y ${aim.y} is negative`);
  const normalLen = Math.hypot(aim.normal.x, aim.normal.y, aim.normal.z);
  assert(normalLen === 1, `aim normal ${JSON.stringify(aim.normal)} is not unit length`);
  const hitCol = app.world.columns.find((c) => c.x === aim.x && c.z === aim.z);
  assert(hitCol && aim.y < hitCol.cells.length,
    `aimed cell (${aim.x}, ${aim.y}, ${aim.z}) is not a solid cell of the world`);
});

check("placing outside the world along the edge leaves the world and scene unchanged", () => {
  const { app, handlers, bootError } = bootProduct();
  assert(bootError === null, `boot threw: ${bootError && bootError.message}`);

  // Eye just left of the world; the ray enters the edge column through
  // its side face — the placement target is the cell beyond it, which
  // is out of bounds.
  const p = app.player;
  p.x = -1.0; p.z = 12; p.y = 2.0; p.yaw = -Math.PI / 2; p.pitch = 0; p.grounded = false; p.vy = 0;
  const aim = app.aimBlock();
  assert(aim, "the aiming ray hit nothing — expected the edge column's side face");
  assert(aim.normal.x === -1 && aim.normal.y === 0 && aim.normal.z === 0,
    `expected a back-facing side normal, got ${JSON.stringify(aim.normal)}`);
  const target = { x: aim.x + aim.normal.x, y: aim.y + aim.normal.y, z: aim.z + aim.normal.z };
  assert(target.x < 0 || target.x >= app.world.width,
    `target cell (${target.x}, ${target.y}, ${target.z}) is not out of bounds — this pin does not mean what it says`);

  const worldBefore = worldSnapshot(app.world);
  const meshesBefore = JSON.stringify(sceneInstances(app.scene, app.COLORS));
  keyDown(handlers, "Digit3"); // select stone
  mouseDown(handlers, 2); // right-click: try to place out of bounds
  assert(sameWorld(worldSnapshot(app.world), worldBefore),
    "the world changed after placing into an out-of-bounds cell — the place must be a no-op");
  assert(JSON.stringify(sceneInstances(app.scene, app.COLORS)) === meshesBefore,
    "the renderer changed after placing into an out-of-bounds cell");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
