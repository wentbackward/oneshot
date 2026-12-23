#!/usr/bin/env node
// ================================================================
// Tests — the frame-diff helper (ticket #281, motion and Fresnel proof).
//
// The helper (scripts/diff-frames.mjs) produces the numbers that ride in
// docs/DECISIONS.md, so this suite pins what it claims to measure:
//  1. --mean-luminance reports the exact per-channel mean of a band;
//  2. the diff mode reports the mean absolute per-channel difference;
//  3. the decoder undoes the Sub, Up, Average and Paeth row filters;
//  4. RGBA captures decode with the alpha channel ignored;
//  5. a band clipped to fewer than 2 rows exits non-zero;
//  6. a mismatched image pair and a bad invocation exit non-zero;
//  7. an RGB/RGBA pair of the same size exits non-zero instead of
//     mis-striding the decode (code review 281 SHOULD 3);
//  8. a PNG whose chunk CRC does not match exits non-zero (fix round 4
//     nit: the decoder trusted chunk lengths, so a mutated or truncated
//     file decoded to wrong means).
//
// Hermetic: the fixture PNGs are encoded here with node:zlib; the helper
// runs as a subprocess. No network, no browser.
// Run: node tests/diff-frames.test.mjs
// ================================================================
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const helper = path.join(sandbox, "scripts", "diff-frames.mjs");

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

// --- a minimal PNG writer for the fixtures (8-bit, selectable filter) ------
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "latin1"), data])), 8 + data.length);
  return out;
};
const paeth = (a, b, c) => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
};

// pixels: Uint8Array/Buffer of width*height*channels, row-major.
// filter: 0 None, 1 Sub, 2 Up, 3 Average, 4 Paeth.
// padBytes: extra zero bytes appended to the scanline data (code review
// round 6 nit: the decoder must REFUSE an IDAT payload longer than the IHDR
// scanline data instead of truncating it silently).
function encodePng(width, height, channels, pixels, filter, padBytes = 0) {
  const colorType = { 1: 0, 3: 2, 4: 6 }[channels];
  const rowBytes = width * channels;
  const raw = Buffer.alloc((1 + rowBytes) * height + padBytes);
  const rawRow = Buffer.alloc(rowBytes);
  const filtRow = Buffer.alloc(rowBytes);
  const prevRaw = Buffer.alloc(rowBytes); // the row above; zeros on row 0
  for (let y = 0; y < height; y++) {
    Buffer.from(pixels.buffer, pixels.byteOffset + y * rowBytes, rowBytes).copy(rawRow);
    for (let i = 0; i < rowBytes; i++) {
      const a = i >= channels ? rawRow[i - channels] : 0;
      const b = prevRaw[i];
      const c = i >= channels ? prevRaw[i - channels] : 0;
      let f = 0;
      if (filter === 1) f = a;
      else if (filter === 2) f = b;
      else if (filter === 3) f = (a + b) >> 1;
      else if (filter === 4) f = paeth(a, b, c);
      filtRow[i] = (rawRow[i] - f) & 0xff;
    }
    raw[y * (1 + rowBytes)] = filter;
    filtRow.copy(raw, y * (1 + rowBytes) + 1);
    rawRow.copy(prevRaw);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = colorType;
  ihdr[12] = 0; // no interlace
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// --- running the helper -----------------------------------------------------
const work = mkdtempSync(path.join(tmpdir(), "diff-frames-test."));
const writePng = (name, buf) => {
  const p = path.join(work, name);
  writeFileSync(p, buf);
  return p;
};
const run = (...args) => spawnSync(process.execPath, [helper, ...args], { encoding: "utf8" });
// Pull "K=number" pairs out of the helper's single output line.
const values = (text) =>
  Object.fromEntries([...text.matchAll(/([RGBLA])=(-?\d+(?:\.\d+)?)/g)].map((m) => [m[1], Number(m[2])]));
const closeTo = (a, b, eps = 0.005) => Math.abs(a - b) < eps;

try {
  // 1. the exact per-channel mean of a band ---------------------------------
  const grid = Uint8Array.from([
    10, 20, 30, 40, 80, 120, 70, 140, 210, 100, 160, 250,
    30, 60, 90, 60, 120, 180, 90, 180, 230, 120, 240, 240,
  ]); // 4 x 2 RGB
  const gridPng = writePng("grid.png", encodePng(4, 2, 3, grid, 0));
  // A 2 x 3 grey-rich strip for the band-restriction check: rows (0,0,0)
  // (100,100,100) / (50,50,50) (50,50,50) / (200,200,200) (0,0,0).
  const strip3 = writePng("strip3.png", encodePng(2, 3, 3, Uint8Array.from([
    0, 0, 0, 100, 100, 100,
    50, 50, 50, 50, 50, 50,
    200, 200, 200, 0, 0, 0,
  ]), 0));
  const all = run("--mean-luminance", gridPng, "0", "2");
  const allV = values(all.stdout);
  check("mean-luminance reports the exact per-channel mean of the full band",
    all.status === 0 && closeTo(allV.R, 65) && closeTo(allV.G, 125) && closeTo(allV.B, 168.75),
    `rc=${all.status} out=${all.stdout.trim()} err=${all.stderr.trim()}`);
  const row0 = run("--mean-luminance", strip3, "0", "2");
  const row0V = values(row0.stdout);
  check("mean-luminance restricts the mean to the requested rows",
    row0.status === 0 && closeTo(row0V.R, 50) && closeTo(row0V.G, 50) && closeTo(row0V.B, 50),
    `rc=${row0.status} out=${row0.stdout.trim()}`);

  // 2. the mean absolute per-channel difference ------------------------------
  const aPixels = Uint8Array.from([10, 20, 30, 40, 80, 120, 5, 5, 5, 200, 100, 50]);
  const bPixels = Uint8Array.from(aPixels.map((v) => v + 20)); // every channel +20
  const a = writePng("a.png", encodePng(2, 2, 3, aPixels, 0));
  const b = writePng("b.png", encodePng(2, 2, 3, bPixels, 0));
  const diff = run(a, b, "0", "2");
  const diffV = values(diff.stdout);
  check("the diff mode reports the mean absolute per-channel difference",
    diff.status === 0 && closeTo(diffV.R, 20) && closeTo(diffV.G, 20) && closeTo(diffV.B, 20),
    `rc=${diff.status} out=${diff.stdout.trim()} err=${diff.stderr.trim()}`);

  // 3. every row filter decodes to the same pixels ---------------------------
  const filterRuns = [0, 1, 2, 3, 4].map((f) => {
    const p = writePng(`filter-${f}.png`, encodePng(4, 2, 3, grid, f));
    return run("--mean-luminance", p, "0", "2");
  });
  const expected = JSON.stringify(values(filterRuns[0].stdout));
  check("the decoder undoes the Sub, Up, Average and Paeth row filters",
    filterRuns.every((r) => r.status === 0 && JSON.stringify(values(r.stdout)) === expected) &&
      closeTo(values(filterRuns[0].stdout).R, 65),
    JSON.stringify(filterRuns.map((r) => r.stdout.trim())));

  // 4. RGBA: colour channels only, alpha ignored ------------------------------
  const rgba = writePng("rgba.png", encodePng(2, 2, 4, Uint8Array.from([
    100, 50, 25, 10, 200, 150, 75, 250,
    0, 0, 0, 255, 100, 100, 100, 128,
  ]), 0));
  const rgbaRun = run("--mean-luminance", rgba, "0", "2");
  const rgbaV = values(rgbaRun.stdout);
  check("RGBA captures decode with the alpha channel ignored",
    rgbaRun.status === 0 && !("A" in rgbaV) &&
      closeTo(rgbaV.R, 100) && closeTo(rgbaV.G, 75) && closeTo(rgbaV.B, 50),
    `rc=${rgbaRun.status} out=${rgbaRun.stdout.trim()}`);

  // 5. a band clipped to fewer than 2 rows exits non-zero ---------------------
  const twoRow = writePng("two-row.png", encodePng(2, 2, 3, Uint8Array.from([
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
  ]), 0));
  const clipped = [
    run("--mean-luminance", twoRow, "0", "1"),
    run("--mean-luminance", twoRow, "1", "2"),
    run("--mean-luminance", twoRow, "5", "9"),
    run(twoRow, twoRow, "0", "1"),
  ];
  check("a band clipped to fewer than 2 rows exits non-zero",
    clipped.every((r) => r.status !== 0),
    JSON.stringify(clipped.map((r) => r.status)));
  const whole = run("--mean-luminance", twoRow, "0", "2");
  check("a band of 2 rows is accepted", whole.status === 0, `rc=${whole.status}`);

  // 6. mismatches and bad invocations exit non-zero ---------------------------
  const wide = writePng("wide.png", encodePng(3, 1, 3, Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9]), 0));
  const mismatch = run(a, wide, "0", "1");
  const noArgs = run();
  const floatRows = run("--mean-luminance", gridPng, "0.5", "2");
  check("a mismatched image pair exits non-zero", mismatch.status !== 0, `rc=${mismatch.status}`);
  // The same pixels stored RGB and RGBA decode with different strides; the
  // helper must refuse the pair rather than report wrong means.
  const sameAsRgb = Uint8Array.from([200, 100, 50, 10, 20, 30, 40, 50, 60, 70, 80, 90]);
  const withAlpha = Uint8Array.from([
    200, 100, 50, 255, 10, 20, 30, 255,
    40, 50, 60, 255, 70, 80, 90, 255,
  ]);
  const asRgb = writePng("same-rgb.png", encodePng(2, 2, 3, sameAsRgb, 0));
  const asRgba = writePng("same-rgba.png", encodePng(2, 2, 4, withAlpha, 0));
  const strided = run(asRgb, asRgba, "0", "2");
  check("an RGB/RGBA pair of the same size exits non-zero",
    strided.status !== 0,
    `rc=${strided.status} out=${strided.stdout.trim()} err=${strided.stderr.trim()}`);
  check("a missing argument exits non-zero", noArgs.status !== 0, `rc=${noArgs.status}`);
  check("a non-integer row bound exits non-zero", floatRows.status !== 0, `rc=${floatRows.status}`);

  // 8. a corrupted chunk CRC exits non-zero -----------------------------------
  // The helper verifies every chunk CRC over type + data. Flip the stored
  // CRC of the IDAT chunk; the decoder must refuse the file, not decode it.
  const crcOk = encodePng(2, 2, 3, aPixels, 0);
  const crcOkPath = writePng("crc-ok.png", crcOk);
  const idatLen = crcOk.readUInt32BE(8 + 25); // sig(8) + IHDR chunk(4+4+13+4) -> IDAT length
  const crcAt = 8 + 25 + 8 + idatLen;
  const crcBad = Buffer.from(crcOk);
  crcBad.writeUInt32BE((crcBad.readUInt32BE(crcAt) ^ 0x0badc0de) >>> 0, crcAt);
  const crcBadPath = writePng("crc-bad.png", crcBad);
  const crcRun = run("--mean-luminance", crcBadPath, "0", "2");
  check("a PNG with a corrupted chunk CRC exits non-zero",
    crcRun.status !== 0 && /CRC/.test(crcRun.stderr),
    `rc=${crcRun.status} err=${crcRun.stderr.trim()}`);
  const crcClean = run("--mean-luminance", crcOkPath, "0", "2");
  check("the intact fixture of the same bytes still decodes",
    crcClean.status === 0, `rc=${crcClean.status} err=${crcClean.stderr.trim()}`);

  // 9. an oversized IDAT payload exits non-zero --------------------------------
  // Code review round 6 nit: the decoder truncated IDAT payloads longer than
  // the scanline data silently. It must refuse the file instead.
  const fatPath = writePng("fat-idat.png", encodePng(2, 2, 3, aPixels, 0, 16));
  const fatRun = run("--mean-luminance", fatPath, "0", "2");
  check("an IDAT payload longer than the scanline data exits non-zero",
    fatRun.status !== 0 && /IDAT/.test(fatRun.stderr),
    `rc=${fatRun.status} err=${fatRun.stderr.trim()}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (failed) console.error(`${failed} check(s) failed`);
else console.log("diff-frames.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;
