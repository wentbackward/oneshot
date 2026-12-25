#!/usr/bin/env node
// scripts/diff-frames.mjs — the motion and Fresnel evidence helper
// (ticket #281). Node and the built-in zlib only: no npm PNG dependency.
//
// Usage:
//   node scripts/diff-frames.mjs <pngA> <pngB> <rowStart> <rowEnd>
//       Prints the mean absolute per-channel pixel difference between the
//       two captures over the row band [rowStart, rowEnd). A non-zero
//       number proves the frame changed between the two captures.
//   node scripts/diff-frames.mjs --mean-luminance <png> <rowStart> <rowEnd>
//       Prints one band's mean per-channel luminance of one capture.
//
// Both modes exit non-zero when the clipped band spans fewer than 2 rows. The
// diff mode also refuses a pair whose colour types or bytes per pixel differ:
// equal sizes with different layouts decode with different strides and would
// report wrong means. The colour channels are reported (R, G, B; L for
// grayscale); the alpha channel is ignored because the captures are opaque.
// Supported input: 8-bit, non-interlaced PNG, colour types grayscale, RGB,
// gray+alpha, RGBA.
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// PNG colour type -> bytes per pixel.
const COLOR_PIXEL_BYTES = { 0: 1, 2: 3, 4: 2, 6: 4 };
// Bytes per pixel -> colour channels reported (the alpha byte is dropped).
const PIXEL_BYTES_TO_COLOR_CHANNELS = { 1: 1, 3: 3, 2: 1, 4: 3 };
const CHANNEL_NAMES = { 1: ["L"], 3: ["R", "G", "B"] };

function fail(message) {
  console.error(`diff-frames: ${message}`);
  process.exit(2);
}

// PNG CRC-32 (the zlib polynomial) over type + data. The decoder verifies
// every chunk, so a mutated or truncated file fails loudly instead of
// decoding to wrong means (fix round 4 nit).
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// --- PNG decoding (8-bit, non-interlaced) -----------------------------------
function decodePng(file) {
  const buf = readFileSync(file);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIGNATURE)) fail(`${file}: not a PNG`);
  let offset = 8;
  let header = null;
  const idat = [];
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString("latin1", offset + 4, offset + 8);
    const start = offset + 8;
    const end = start + length;
    if (end + 4 > buf.length) fail(`${file}: truncated chunk ${type}`);
    const storedCrc = buf.readUInt32BE(end);
    const computedCrc = crc32(buf.subarray(start - 4, end));
    if (storedCrc !== computedCrc) {
      fail(`${file}: chunk ${type} CRC mismatch — corrupt or altered PNG`);
    }
    if (type === "IHDR") {
      header = {
        width: buf.readUInt32BE(start),
        height: buf.readUInt32BE(start + 4),
        depth: buf[start + 8],
        colorType: buf[start + 9],
        interlace: buf[start + 12],
      };
    } else if (type === "IDAT") {
      idat.push(buf.subarray(start, end));
    } else if (type === "IEND") {
      break;
    }
    offset = end + 4;
  }
  if (!header) fail(`${file}: no IHDR chunk`);
  const { width, height, depth, colorType, interlace } = header;
  if (depth !== 8) fail(`${file}: bit depth ${depth} unsupported — need 8`);
  if (interlace !== 0) fail(`${file}: interlaced PNG unsupported`);
  const pixelBytes = COLOR_PIXEL_BYTES[colorType];
  if (!pixelBytes) fail(`${file}: colour type ${colorType} unsupported`);
  const raw = inflateSync(Buffer.concat(idat));
  const rowStride = 1 + width * pixelBytes;
  if (raw.length < rowStride * height) fail(`${file}: IDAT data too short for ${height} rows`);
  // Code review round 6 nit: an oversized payload used to truncate silently.
  // A well-formed file never carries more scanline data than the IHDR asks.
  if (raw.length > rowStride * height) {
    fail(`${file}: IDAT payload carries ${raw.length} bytes of scanline data but the IHDR asks for ${rowStride * height}`);
  }

  // Undo the per-row filters (PNG spec: None, Sub, Up, Average, Paeth).
  const data = Buffer.alloc(width * pixelBytes * height);
  const prev = Buffer.alloc(width * pixelBytes); // the row above; zeros on row 0
  for (let y = 0; y < height; y++) {
    const rowStart = y * rowStride;
    const filter = raw[rowStart];
    const cur = data.subarray(y * width * pixelBytes, (y + 1) * width * pixelBytes);
    for (let x = 0; x < cur.length; x++) {
      const f = raw[rowStart + 1 + x];
      const a = x >= pixelBytes ? cur[x - pixelBytes] : 0;
      const b = prev[x];
      let value;
      if (filter === 0) value = f;
      else if (filter === 1) value = f + a;
      else if (filter === 2) value = f + b;
      else if (filter === 3) value = f + ((a + b) >> 1);
      else if (filter === 4) {
        const c = x >= pixelBytes ? prev[x - pixelBytes] : 0;
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        value = f + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      } else {
        fail(`${file}: row ${y} has unknown filter ${filter}`);
      }
      cur[x] = value & 0xff;
    }
    cur.copy(prev);
  }
  return {
    width,
    height,
    colorType,
    pixelBytes,
    colorChannels: PIXEL_BYTES_TO_COLOR_CHANNELS[pixelBytes],
    data,
  };
}

// --- band handling ------------------------------------------------------------
function parseRow(value, what) {
  if (!/^-?\d+$/.test(value)) fail(`${what} must be an integer row, got ${JSON.stringify(value)}`);
  return Number(value);
}

function clipBand(rowStart, rowEnd, height) {
  const first = Math.max(0, rowStart);
  const last = Math.min(height, rowEnd);
  const rows = last - first;
  if (rows < 2) {
    fail(`the clipped band spans ${rows} row${rows === 1 ? "" : "s"} — need at least 2`);
  }
  return { first, last, rows };
}

// The optional column clip (--cols a b): the orchestrator's night-band
// measurement names a column window (x 40-300), so the mean modes can
// report one region instead of the full width.
function clipColBand(colStart, colEnd, width) {
  const first = Math.max(0, colStart);
  const last = Math.min(width, colEnd);
  const cols = last - first;
  if (cols < 2) {
    fail(`the clipped band spans ${cols} column${cols === 1 ? "" : "s"} — need at least 2`);
  }
  return { first, last, cols };
}

// Pull a trailing `--cols a b` off the argument list; null when absent.
function takeCols(args) {
  const at = args.indexOf("--cols");
  if (at === -1) return null;
  if (at + 2 > args.length - 1) fail("--cols takes <colStart> <colEnd>");
  const cols = [parseRow(args[at + 1], "colStart"), parseRow(args[at + 2], "colEnd")];
  args.splice(at, 3);
  return cols;
}

// Per-colour-channel means over the band: `sum` accumulates the quantity.
function channelMeans(image, band, sum, colBand) {
  const { pixelBytes, colorChannels, data } = image;
  const col = colBand ?? { first: 0, last: image.width, cols: image.width };
  const totals = new Array(colorChannels).fill(0);
  const pixels = band.rows * col.cols;
  for (let y = band.first; y < band.last; y++) {
    for (let x = col.first; x < col.last; x++) {
      const base = (y * image.width + x) * pixelBytes;
      for (let c = 0; c < colorChannels; c++) totals[c] += sum(data[base + c]);
    }
  }
  return totals.map((t) => t / pixels);
}

function report(kind, names, means, band, colBand) {
  const body = names.map((name, i) => `${name}=${means[i].toFixed(2)}`).join(" ");
  const cols = colBand ? ` cols=${colBand.first}-${colBand.last}` : "";
  console.log(`${kind} ${body} rows=${band.rows} band=${band.first}-${band.last}${cols}`);
}

// --- main ----------------------------------------------------------------------
const args = process.argv.slice(2);
if (args.length === 0) {
  fail("usage: diff-frames.mjs <pngA> <pngB> <rowStart> <rowEnd> [--cols a b] | --mean-luminance <png> <rowStart> <rowEnd> [--cols a b]");
}
const colArgs = takeCols(args);

if (args[0] === "--mean-luminance") {
  if (args.length !== 4) fail("--mean-luminance takes <png> <rowStart> <rowEnd>");
  const image = decodePng(args[1]);
  const band = clipBand(parseRow(args[2], "rowStart"), parseRow(args[3], "rowEnd"), image.height);
  const colBand = colArgs ? clipColBand(colArgs[0], colArgs[1], image.width) : null;
  const names = CHANNEL_NAMES[image.colorChannels];
  const means = channelMeans(image, band, (v) => v, colBand);
  report("meanLuminance", names, means, band, colBand);
} else {
  if (args.length !== 4) fail("the diff mode takes <pngA> <pngB> <rowStart> <rowEnd>");
  const imageA = decodePng(args[0]);
  const imageB = decodePng(args[1]);
  if (imageA.width !== imageB.width || imageA.height !== imageB.height) {
    fail(`image sizes differ: ${imageA.width}x${imageA.height} vs ${imageB.width}x${imageB.height}`);
  }
  // Same size but a different colour type decodes with a different stride:
  // an RGB and an RGBA pair of one image would report wrong means instead of
  // refusing (code review 281 SHOULD 3).
  if (imageA.colorType !== imageB.colorType || imageA.pixelBytes !== imageB.pixelBytes) {
    fail(`colour layouts differ: type ${imageA.colorType} (${imageA.pixelBytes} bytes/px) vs type ${imageB.colorType} (${imageB.pixelBytes} bytes/px)`);
  }
  const band = clipBand(parseRow(args[2], "rowStart"), parseRow(args[3], "rowEnd"), imageA.height);
  const colBand = colArgs ? clipColBand(colArgs[0], colArgs[1], imageA.width) : null;
  const names = CHANNEL_NAMES[imageA.colorChannels];
  // Per-channel mean absolute difference: accumulate |A - B| per channel.
  const col = colBand ?? { first: 0, last: imageA.width, cols: imageA.width };
  const totals = new Array(names.length).fill(0);
  const pixels = band.rows * col.cols;
  for (let y = band.first; y < band.last; y++) {
    for (let x = col.first; x < col.last; x++) {
      const base = (y * imageA.width + x) * imageA.pixelBytes;
      for (let c = 0; c < names.length; c++) totals[c] += Math.abs(imageA.data[base + c] - imageB.data[base + c]);
    }
  }
  report("meanAbsDiff", names, totals.map((t) => t / pixels), band, colBand);
}
