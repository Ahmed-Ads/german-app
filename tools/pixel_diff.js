#!/usr/bin/env node
/**
 * tools/pixel_diff.js
 * Compare two baseline directories produced by tools/capture_baseline.js.
 *
 * Uses only Node built-ins (zlib + fs). PNG decoding/encoding is implemented
 * here so no extra dependency is required. Supports the 8-bit, non-interlaced
 * PNG variants Chromium emits: grayscale, RGB, palette, grayscale+alpha, RGBA.
 *
 * Usage:
 *   node tools/pixel_diff.js <dirA> <dirB> [options]
 *
 * Options:
 *   --threshold N            Allowed differing pixels per image (default 0)
 *   --channel-tolerance N    Ignore per-channel differences <= N (default 0)
 *   --out DIR                Write a red-diff PNG for every differing image
 *   --report FILE            Write a machine-readable JSON report
 *   --ignore-missing         Do not fail when a PNG only exists on one side
 *   --verbose                Print a line for every compared image
 *
 * Exit code: 0 when every image is within threshold, 1 otherwise or on error.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilterScanline(filter, line, prev, bpp) {
  const len = line.length;
  if (filter === 0) return;
  if (filter === 1) {
    for (let i = bpp; i < len; i++) line[i] = (line[i] + line[i - bpp]) & 0xff;
    return;
  }
  if (filter === 2) {
    for (let i = 0; i < len; i++) line[i] = (line[i] + prev[i]) & 0xff;
    return;
  }
  if (filter === 3) {
    for (let i = 0; i < len; i++) {
      const left = i >= bpp ? line[i - bpp] : 0;
      line[i] = (line[i] + ((left + prev[i]) >> 1)) & 0xff;
    }
    return;
  }
  if (filter === 4) {
    for (let i = 0; i < len; i++) {
      const left = i >= bpp ? line[i - bpp] : 0;
      const upLeft = i >= bpp ? prev[i - bpp] : 0;
      line[i] = (line[i] + paeth(left, prev[i], upLeft)) & 0xff;
    }
    return;
  }
  throw new Error(`Unsupported PNG filter type: ${filter}`);
}

function readPng(file) {
  const buf = fs.readFileSync(file);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error(`Not a PNG file: ${file}`);
  }
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette = null;
  let transparency = null;
  const idatParts = [];

  while (pos + 12 <= buf.length) {
    const length = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + length);
    pos += 12 + length;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'PLTE') {
      palette = data;
    } else if (type === 'tRNS') {
      transparency = data;
    } else if (type === 'IDAT') {
      idatParts.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (!width || !height) throw new Error(`PNG has no IHDR dimensions: ${file}`);
  if (bitDepth !== 8) throw new Error(`Unsupported PNG bit depth ${bitDepth} (only 8-bit): ${file}`);
  if (interlace !== 0) throw new Error(`Unsupported interlaced PNG: ${file}`);

  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error(`Unsupported PNG color type ${colorType}: ${file}`);
  if (colorType === 3 && !palette) throw new Error(`Palette PNG without PLTE chunk: ${file}`);

  const raw = zlib.inflateSync(Buffer.concat(idatParts));
  const stride = width * channels;
  const expected = (stride + 1) * height;
  if (raw.length < expected) {
    throw new Error(`Truncated PNG data in ${file}: got ${raw.length} bytes, expected ${expected}`);
  }

  const rgba = Buffer.alloc(width * height * 4);
  let prev = Buffer.alloc(stride);
  let offset = 0;

  for (let y = 0; y < height; y++) {
    const filter = raw[offset++];
    const line = Buffer.from(raw.subarray(offset, offset + stride));
    offset += stride;
    unfilterScanline(filter, line, prev, channels);

    let out = y * width * 4;
    for (let x = 0; x < width; x++) {
      let r;
      let g;
      let b;
      let a = 255;
      if (colorType === 0) {
        r = g = b = line[x];
      } else if (colorType === 2) {
        const i = x * 3;
        r = line[i]; g = line[i + 1]; b = line[i + 2];
      } else if (colorType === 3) {
        const idx = line[x];
        const i = idx * 3;
        if (i + 2 >= palette.length) throw new Error(`Palette index out of range in ${file}`);
        r = palette[i]; g = palette[i + 1]; b = palette[i + 2];
        if (transparency && idx < transparency.length) a = transparency[idx];
      } else if (colorType === 4) {
        const i = x * 2;
        r = g = b = line[i]; a = line[i + 1];
      } else {
        const i = x * 4;
        r = line[i]; g = line[i + 1]; b = line[i + 2]; a = line[i + 3];
      }
      rgba[out++] = r; rgba[out++] = g; rgba[out++] = b; rgba[out++] = a;
    }
    prev = line;
  }

  return { width, height, data: rgba };
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  typeBuf.copy(out, 4);
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 8 + data.length);
  return out;
}

/** Encode RGBA pixels as a PNG (8-bit, filter 0). */
function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

/**
 * Compare two decoded images. Returns { differing, dimensionMismatch, total }.
 * A pixel differs when any RGBA channel differs by more than channelTolerance.
 */
function compareImages(a, b, channelTolerance) {
  const tolerance = Number.isFinite(channelTolerance) ? channelTolerance : 0;
  if (a.width !== b.width || a.height !== b.height) {
    return {
      differing: Math.max(a.width * a.height, b.width * b.height),
      total: Math.max(a.width * a.height, b.width * b.height),
      dimensionMismatch: true,
      diff: null
    };
  }
  const total = a.width * a.height;
  let differing = 0;
  const diff = Buffer.alloc(total * 4);
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const dr = Math.abs(a.data[o] - b.data[o]);
    const dg = Math.abs(a.data[o + 1] - b.data[o + 1]);
    const db = Math.abs(a.data[o + 2] - b.data[o + 2]);
    const da = Math.abs(a.data[o + 3] - b.data[o + 3]);
    const changed = dr > tolerance || dg > tolerance || db > tolerance || da > tolerance;
    if (changed) {
      differing++;
      diff[o] = 255; diff[o + 1] = 0; diff[o + 2] = 0; diff[o + 3] = 255;
    } else {
      const gray = Math.round((a.data[o] + a.data[o + 1] + a.data[o + 2]) / 3);
      const light = 220 + Math.round(gray * 0.14);
      diff[o] = light; diff[o + 1] = light; diff[o + 2] = light; diff[o + 3] = 255;
    }
  }
  return { differing, total, dimensionMismatch: false, diff };
}

function walkPngs(dir, base, out) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = base ? path.posix.join(base, entry.name) : entry.name;
    if (entry.isDirectory()) {
      walkPngs(full, rel, out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.png')) {
      out.push(rel);
    }
  }
}

function parseArgs(argv) {
  const args = { positional: [], threshold: 0, channelTolerance: 0, out: null, report: null, ignoreMissing: false, verbose: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--threshold') args.threshold = Number(argv[++i]);
    else if (a === '--channel-tolerance') args.channelTolerance = Number(argv[++i]);
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--report') args.report = argv[++i];
    else if (a === '--ignore-missing') args.ignoreMissing = true;
    else if (a === '--verbose') args.verbose = true;
    else if (a === '--help' || a === '-h') args.help = true;
    else if (a.startsWith('--')) throw new Error(`Unknown option: ${a}`);
    else args.positional.push(a);
  }
  return args;
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`pixel_diff: ${e.message}`);
    process.exit(1);
  }
  if (args.help || args.positional.length !== 2) {
    console.log('Usage: node tools/pixel_diff.js <dirA> <dirB> [--threshold N] [--channel-tolerance N] [--out DIR] [--report FILE] [--ignore-missing] [--verbose]');
    process.exit(args.help ? 0 : 1);
  }
  if (!Number.isFinite(args.threshold) || args.threshold < 0) throw new Error('--threshold must be a non-negative number');

  const dirA = path.resolve(args.positional[0]);
  const dirB = path.resolve(args.positional[1]);
  for (const dir of [dirA, dirB]) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      console.error(`pixel_diff: not a directory: ${dir}`);
      process.exit(1);
    }
  }

  const filesA = [];
  const filesB = [];
  walkPngs(dirA, '', filesA);
  walkPngs(dirB, '', filesB);
  filesA.sort();
  filesB.sort();
  const all = Array.from(new Set([...filesA, ...filesB])).sort();

  const results = [];
  let failed = 0;
  const missing = [];

  for (const rel of all) {
    const inA = filesA.includes(rel);
    const inB = filesB.includes(rel);
    if (!inA || !inB) {
      missing.push(rel);
      const entry = { file: rel, status: 'missing', differing: null, threshold: args.threshold };
      results.push(entry);
      if (!args.ignoreMissing) failed++;
      console.log(`${args.ignoreMissing ? 'MISSING' : 'FAIL'}  ${rel}  (missing on ${inA ? 'B' : 'A'})`);
      continue;
    }
    const fileA = path.join(dirA, rel);
    const fileB = path.join(dirB, rel);
    let a;
    let b;
    try {
      a = readPng(fileA);
      b = readPng(fileB);
    } catch (e) {
      failed++;
      results.push({ file: rel, status: 'error', error: e.message });
      console.log(`FAIL  ${rel}  (${e.message})`);
      continue;
    }
    const cmp = compareImages(a, b, args.channelTolerance);
    const ok = !cmp.dimensionMismatch && cmp.differing <= args.threshold;
    if (!ok) failed++;
    results.push({
      file: rel,
      status: ok ? 'pass' : 'fail',
      differing: cmp.differing,
      total: cmp.total,
      ratio: cmp.total ? cmp.differing / cmp.total : 0,
      dimensionMismatch: cmp.dimensionMismatch,
      threshold: args.threshold
    });
    if (!ok || args.verbose) {
      const extra = cmp.dimensionMismatch ? ' (dimension mismatch)' : '';
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${rel}  differing=${cmp.differing}/${cmp.total}${extra}`);
    }
    if (!ok && args.out && cmp.diff) {
      const outPath = path.join(args.out, rel);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, encodePng(a.width, a.height, cmp.diff));
    }
  }

  const compared = results.filter((r) => r.status === 'pass' || r.status === 'fail').length;
  const summary = {
    dirA,
    dirB,
    threshold: args.threshold,
    channelTolerance: args.channelTolerance,
    compared,
    failed,
    missing,
    results
  };
  if (args.report) {
    fs.mkdirSync(path.dirname(path.resolve(args.report)), { recursive: true });
    fs.writeFileSync(args.report, JSON.stringify(summary, null, 2) + '\n');
  }

  console.log(`\npixel_diff: compared ${compared} image(s), ${failed} failure(s), threshold=${args.threshold} px, channelTolerance=${args.channelTolerance}`);
  process.exit(failed === 0 ? 0 : 1);
}

module.exports = { readPng, encodePng, compareImages, crc32 };

if (require.main === module) {
  try {
    main();
  } catch (e) {
    console.error(`pixel_diff: ${e.stack || e.message}`);
    process.exit(1);
  }
}
