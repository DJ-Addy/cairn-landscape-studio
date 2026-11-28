/**
 * Shaded-relief thumbnails of a heightmap, for preset tiles: a hillshade lit from the upper
 * left (the cartographic convention) over a subtle hypsometric tint.
 */
import { HEIGHT_SCALE, HEIGHTMAP_SIZE, WORLD_HALF } from '../scene/constants';
import { sampleHeight } from './heightfield';

/** Vertical exaggeration, so relief still reads at tile sizes. */
const EXAGGERATION = 1.3;
/**
 * Most the tint may stretch a low map's heights: the tint follows height relative to the
 * map's highest point, so a low sand sea still runs from lowland to crest colours, but a
 * nearly flat map is not stretched into noise.
 */
const MAX_TINT_STRETCH = 4;
/** Direction towards the light in image space (x right, y down, z up): upper left, 40° up. */
const LIGHT = normalize3(-1, -1, 1.19);

/** Hypsometric stops: height -> RGB, from lowland sage through ochre to pale summit rock. */
const TINT: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.0, 104, 112, 92],
  [0.12, 124, 130, 98],
  [0.3, 168, 150, 110],
  [0.55, 190, 172, 142],
  [0.8, 210, 194, 166],
  [1.0, 236, 228, 212],
];

/** RGBA pixels (row 0 = map row 0, i.e. world -z at the top) of a size x size relief image. */
export function reliefThumbnail(h: Float32Array, size: number): Uint8ClampedArray {
  const s = Math.max(1, Math.floor(Number.isFinite(size) ? size : 1));
  const heights = resample(h, s);
  const out = new Uint8ClampedArray(s * s * 4);
  const w = s + 2;
  // Pixel spacing in world units, and heights in world units (exaggerated).
  const dxWorld = (2 * WORLD_HALF) / s;
  const k = (HEIGHT_SCALE * EXAGGERATION) / (2 * dxWorld);
  let top = 0;
  for (let i = 0; i < heights.length; i++) if (heights[i] > top) top = heights[i];
  const stretch = top > 1 / MAX_TINT_STRETCH ? 1 / top : MAX_TINT_STRETCH;
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const c = (y + 1) * w + x + 1;
      const hx = (heights[c + 1] - heights[c - 1]) * k;
      const hy = (heights[c + w] - heights[c - w]) * k;
      // Normal of z = f(x, y) is (-fx, -fy, 1), normalized.
      const inv = 1 / Math.sqrt(hx * hx + hy * hy + 1);
      const lambert = Math.max(0, (-hx * LIGHT[0] - hy * LIGHT[1] + LIGHT[2]) * inv);
      // Soft ambient plus key light; flat ground lands mid-grey, slopes to the light glow.
      const shade = 0.36 + 0.8 * lambert;
      const [r, g, b] = tint(heights[c] * stretch);
      const o = (y * s + x) * 4;
      out[o] = r * shade;
      out[o + 1] = g * shade;
      out[o + 2] = b * shade;
      out[o + 3] = 255;
    }
  }
  return out;
}

/**
 * Heights at the centres of an (s + 2)² grid of output pixels (one pixel of margin for the
 * gradient), box-filtered over each pixel's footprint when shrinking so detail does not alias.
 */
function resample(h: Float32Array, s: number): Float64Array {
  const w = s + 2;
  const out = new Float64Array(w * w);
  const sub = Math.max(1, Math.ceil(HEIGHTMAP_SIZE / s));
  const inv = 1 / (sub * sub);
  for (let py = 0; py < w; py++) {
    for (let px = 0; px < w; px++) {
      let sum = 0;
      for (let j = 0; j < sub; j++) {
        const v = (py - 1 + (j + 0.5) / sub) / s;
        for (let i = 0; i < sub; i++) sum += sampleHeight(h, (px - 1 + (i + 0.5) / sub) / s, v);
      }
      out[py * w + px] = sum * inv;
    }
  }
  return out;
}

function tint(height: number): [number, number, number] {
  const x = height > 0 ? (height < 1 ? height : 1) : 0;
  for (let i = 1; i < TINT.length; i++) {
    const [h1, r1, g1, b1] = TINT[i];
    if (x <= h1) {
      const [h0, r0, g0, b0] = TINT[i - 1];
      const t = (x - h0) / (h1 - h0);
      return [r0 + (r1 - r0) * t, g0 + (g1 - g0) * t, b0 + (b1 - b0) * t];
    }
  }
  const [, r, g, b] = TINT[TINT.length - 1];
  return [r, g, b];
}

function normalize3(x: number, y: number, z: number): [number, number, number] {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}
