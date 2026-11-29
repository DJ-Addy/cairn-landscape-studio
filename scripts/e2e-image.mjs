/**
 * Image helpers for scripts/e2e.mjs: a small PNG decoder, frame statistics and differences, the box a
 * letterboxed render occupies on the canvas, and a check for the tile-border "moat" (the
 * glittering outline the water used to draw round the terrain tile at its lowest level).
 *
 * Plain JavaScript with no dependencies, so the checks can also be run on saved screenshots
 * (for example to confirm that the moat check flags the old broken frames).
 */
import { inflateSync } from 'node:zlib';

/** Minimal PNG decoder (8-bit greyscale, RGB or RGBA, not interlaced): enough to inspect screenshots. */
export function decodePng(buf) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!sig.every((b, i) => buf[i] === b)) throw new Error('not a PNG');
  let off = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  let bitDepth = 0;
  let interlace = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[colorType];
  if (bitDepth !== 8 || !channels || interlace !== 0) return { width, height, pixels: null, channels: 0 };
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[y * stride + x - channels] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? out[(y - 1) * stride + x - channels] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + x] = v & 255;
    }
  }
  return { width, height, channels, pixels: out };
}

/** Luminance (0-255) of pixel (x, y), or of the mean of a (2r+1)² window round it. */
export function luminance(png, x, y, r = 0) {
  const { width, height, pixels, channels } = png;
  let sum = 0;
  let n = 0;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const xx = Math.min(width - 1, Math.max(0, Math.round(x) + dx));
      const yy = Math.min(height - 1, Math.max(0, Math.round(y) + dy));
      const i = (yy * width + xx) * channels;
      sum += channels >= 3 ? 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2] : pixels[i];
      n++;
    }
  }
  return sum / n;
}

/** Mean luminance and its standard deviation: a blank or single-colour frame has a tiny deviation. */
export function imageStats(png, box = null) {
  const { pixels, channels, width } = png;
  if (!pixels) return null;
  const x0 = box ? Math.round(box.x) : 0;
  const y0 = box ? Math.round(box.y) : 0;
  const x1 = box ? Math.round(box.x + box.w) : png.width;
  const y1 = box ? Math.round(box.y + box.h) : png.height;
  let n = 0;
  let sum = 0;
  let sum2 = 0;
  for (let y = y0; y < y1; y += 3) {
    for (let x = x0; x < x1; x += 3) {
      const i = (y * width + x) * channels;
      const l = channels >= 3 ? 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2] : pixels[i];
      sum += l;
      sum2 += l * l;
      n++;
    }
  }
  const mean = sum / n;
  return { mean: Math.round(mean * 10) / 10, std: Math.round(Math.sqrt(Math.max(0, sum2 / n - mean * mean)) * 10) / 10 };
}

/**
 * How much two same-sized frames differ inside a band of rows (fractions of the height, so
 * [0, 0.25] is the top quarter): the mean absolute difference per channel (0-255) and the share
 * of sampled pixels that changed by more than 6 levels. Used to see that a control changed the
 * picture, and where.
 */
export function imageDiff(a, b, rows = [0, 1]) {
  if (!a?.pixels || !b?.pixels || a.width !== b.width || a.height !== b.height) return null;
  const y0 = Math.floor(rows[0] * a.height);
  const y1 = Math.min(a.height, Math.ceil(rows[1] * a.height));
  let n = 0;
  let sum = 0;
  let changed = 0;
  for (let y = y0; y < y1; y += 2) {
    for (let x = 0; x < a.width; x += 2) {
      let d = 0;
      for (let c = 0; c < 3; c++) {
        const v = Math.abs(a.pixels[(y * a.width + x) * a.channels + c] - b.pixels[(y * b.width + x) * b.channels + c]);
        sum += v;
        d = Math.max(d, v);
      }
      if (d > 6) changed++;
      n++;
    }
  }
  return { mean: Math.round((sum / (3 * n)) * 100) / 100, changed: Math.round((changed / n) * 1000) / 1000 };
}

/**
 * Exact difference of two same-sized frames, optionally inside a box { x, y, w, h }: the largest
 * difference of any channel (0-255), the mean absolute luminance difference, and how many pixels
 * differ at all. Every pixel is compared (no sampling), so a change to one pixel shows. Used to
 * check that a renderer change leaves a frame as it was (max <= 1) and that objects changed it.
 * Returns null when the frames cannot be compared.
 */
export function diffStats(a, b, box = null) {
  if (!a?.pixels || !b?.pixels || a.width !== b.width || a.height !== b.height) return null;
  const x0 = box ? Math.max(0, Math.round(box.x)) : 0;
  const y0 = box ? Math.max(0, Math.round(box.y)) : 0;
  const x1 = box ? Math.min(a.width, Math.round(box.x + box.w)) : a.width;
  const y1 = box ? Math.min(a.height, Math.round(box.y + box.h)) : a.height;
  const lum = (p, i) => 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2];
  let max = 0;
  let lumSum = 0;
  let differ = 0;
  let n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const ia = (y * a.width + x) * a.channels;
      const ib = (y * b.width + x) * b.channels;
      let d = 0;
      for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(a.pixels[ia + c] - b.pixels[ib + c]));
      if (d > 0) differ++;
      if (d > max) max = d;
      lumSum += Math.abs(lum(a.pixels, ia) - lum(b.pixels, ib));
      n++;
    }
  }
  return { max, meanLum: n ? Math.round((lumSum / n) * 1000) / 1000 : 0, differ, pixels: n };
}

/** The renderer's letterbox backdrop (src/render/renderer.ts BACKDROP) as 8-bit sRGB. */
export const BACKDROP_RGB = [16, 17, 19];

/**
 * Where a letterboxed render sits in a canvas screenshot: the longest run of rows (then of
 * columns within it) in which most pixels are not the backdrop colour. Overlays drawn over
 * the letterbox bars (a chip, the progress bar, the result tray) cover only part of a row, so
 * they do not count. Returns { x, y, w, h } in image pixels, or null.
 */
export function letterboxBox(png, { backdrop = BACKDROP_RGB, tol = 3, fill = 0.6 } = {}) {
  const { width, height, pixels, channels } = png;
  if (!pixels) return null;
  const isImage = (x, y) => {
    const i = (y * width + x) * channels;
    return (
      Math.abs(pixels[i] - backdrop[0]) > tol ||
      Math.abs(pixels[i + 1] - backdrop[1]) > tol ||
      Math.abs(pixels[i + 2] - backdrop[2]) > tol
    );
  };
  const longestRun = (count, test) => {
    let best = null;
    let start = -1;
    for (let k = 0; k <= count; k++) {
      const on = k < count && test(k);
      if (on && start < 0) start = k;
      if (!on && start >= 0) {
        if (!best || k - start > best.len) best = { from: start, len: k - start };
        start = -1;
      }
    }
    return best;
  };
  const rows = longestRun(height, (y) => {
    let n = 0;
    for (let x = 0; x < width; x++) if (isImage(x, y)) n++;
    return n > width * fill;
  });
  if (!rows) return null;
  const cols = longestRun(width, (x) => {
    let n = 0;
    for (let y = rows.from; y < rows.from + rows.len; y++) if (isImage(x, y)) n++;
    return n > rows.len * fill;
  });
  if (!cols) return null;
  return { x: cols.from, y: rows.from, w: cols.len, h: rows.len };
}

// ------------------------------------------------------------------ camera projection

const DEG = Math.PI / 180;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Same orbit camera as src/scene/math.ts cameraBasis. */
export function cameraBasis(cam, targetY) {
  const yaw = cam.yaw * DEG;
  const pitch = cam.pitch * DEG;
  const target = [0, targetY, 0];
  const position = [
    Math.sin(yaw) * Math.cos(pitch) * cam.distance,
    targetY + Math.sin(pitch) * cam.distance,
    Math.cos(yaw) * Math.cos(pitch) * cam.distance,
  ];
  const forward = norm(sub(target, position));
  const right = norm(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  return { position, forward, right, up, tanHalfFov: Math.tan((cam.fov * DEG) / 2) };
}

/** World point to pixel coordinates inside `box` (an image of aspect box.w / box.h), or null behind the eye. */
export function project(basis, p, box, fovScale = 1) {
  const d = sub(p, basis.position);
  const z = dot(d, basis.forward);
  if (z <= 1e-3) return null;
  const t = basis.tanHalfFov * fovScale;
  const aspect = box.w / box.h;
  const nx = dot(d, basis.right) / (z * t * aspect);
  const ny = dot(d, basis.up) / (z * t);
  return { x: box.x + ((nx + 1) / 2) * box.w, y: box.y + ((1 - ny) / 2) * box.h };
}

/**
 * How much the edge of the terrain tile (world x or z = ±1 at ground level) stands out from
 * the picture around it. With the water plane lying on the ground it used to draw a bright,
 * speckled square just inside that edge (the "moat"); in a sound frame the water (or the
 * ground) runs across the edge and the edge cannot be seen.
 * For every visible point of the four edges it compares the luminance just inside the tile
 * (`inset` world units) with the luminance just outside it (`outset`).
 * Returns { samples, absMedian, brightShare }: the median absolute difference, and the share
 * of points where the inside is more than 8 levels brighter. Calibrated on the frames of the
 * review (shots/review-render, shots/review-judge): moat frames score 12.5-17.4 and 0.44-0.63,
 * sound frames 5-6 and about 0.2.
 */
export function tileEdgeContrast(png, box, cam, { targetY, fovScale = 1, worldHalf = 1, y = 0, inset = 0.01, outset = 0.03 } = {}) {
  const basis = cameraBasis(cam, targetY);
  const inside = (q) => q && q.x >= box.x + 2 && q.x <= box.x + box.w - 3 && q.y >= box.y + 2 && q.y <= box.y + box.h - 3;
  const diffs = [];
  const N = 200;
  for (const [axis, sign] of [
    ['x', 1],
    ['x', -1],
    ['z', 1],
    ['z', -1],
  ]) {
    for (let k = 1; k < N; k++) {
      const s = -worldHalf + (2 * worldHalf * k) / N;
      const at = (e) => (axis === 'x' ? [sign * e, y, s] : [s, y, sign * e]);
      const pin = project(basis, at(worldHalf - inset), box, fovScale);
      const pout = project(basis, at(worldHalf + outset), box, fovScale);
      if (!inside(pin) || !inside(pout)) continue;
      diffs.push(luminance(png, pin.x, pin.y, 1) - luminance(png, pout.x, pout.y, 1));
    }
  }
  if (diffs.length === 0) return { samples: 0, absMedian: 0, brightShare: 0 };
  const abs = diffs.map(Math.abs).sort((m, n) => m - n);
  return {
    samples: diffs.length,
    absMedian: Math.round(abs[Math.floor(abs.length / 2)] * 10) / 10,
    brightShare: Math.round((diffs.filter((v) => v > 8).length / diffs.length) * 100) / 100,
  };
}

/** True when tileEdgeContrast found no moat (see its calibration). */
export function noTileMoat(c) {
  return c.samples >= 40 && c.absMedian < 9 && c.brightShare < 0.35;
}
