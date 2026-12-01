/**
 * The terrain shape pass (terrain-shaping spec): Roughness, Erosion and Terraces applied to a
 * preset's normalized height field, after the recipe and before the soft border fade (see
 * generate.ts finishBase). Each step is skipped at its neutral value, so the default shape leaves
 * the field bit-identical.
 *
 * Pure and deterministic like the rest of generation: only exactly-rounded operations
 * (+ - * /, Math.sqrt, Math.floor, comparisons), no Math.random, no time, no module state, and
 * every tie broken by texel index, so a link rebuilds the same terrain in every browser.
 */
import type { TerrainShapeState } from '../scene/types';
import { terraceValue } from './presets';

/** Radius in texels of the box blur that separates the large landforms from the fine detail. */
export const ROUGHNESS_BLUR_RADIUS = 4;
/** Box passes: two make a 17-texel triangle kernel, smooth enough to leave no box artefacts. */
export const ROUGHNESS_BLUR_PASSES = 2;
/** Share of each terrace band taken by its riser (Canyon's strata use the same). */
export const TERRACE_RISER = 0.45;
/** Stream-power coefficient at erosion 1 (the incision step's K). */
export const EROSION_K = 1.5;
/** Rise per texel through filled hollows, so every texel drains to the map edge. */
export const EROSION_FLOOD_EPSILON = 1e-7;

/** Field-for-field equality of two shapes. */
export function shapesEqual(a: TerrainShapeState, b: TerrainShapeState): boolean {
  return (
    a === b ||
    (a.roughness === b.roughness &&
      a.erosion === b.erosion &&
      a.terraces === b.terraces &&
      a.terraceStrength === b.terraceStrength)
  );
}

/** "roughness:erosion:terraces:terraceStrength", for cache keys (thumbnails, memos). */
export function shapeKey(s: TerrainShapeState): string {
  return `${s.roughness}:${s.erosion}:${s.terraces}:${s.terraceStrength}`;
}

/** A shape whose pass changes nothing: roughness 1, erosion 0, and terraces 0 or Flatten 0. */
export function isNeutralShape(s: TerrainShapeState): boolean {
  return s.roughness === 1 && !(s.erosion > 0) && !(s.terraces > 0 && s.terraceStrength > 0);
}

/**
 * Separable running-sum box blur with clamp-to-edge, `passes` times (rows, then columns, per
 * pass). Returns a new array; `src` is not changed. Used by Roughness and by the tests' detail
 * metric.
 */
export function boxBlur(src: Float64Array, n: number, radius: number, passes: number): Float64Array {
  let a = src.slice();
  if (radius < 1 || passes < 1) return a;
  const b = new Float64Array(a.length);
  const inv = 1 / (2 * radius + 1);
  const last = n - 1;
  for (let p = 0; p < passes; p++) {
    // Rows: a -> b. Indices outside the row clamp to its ends.
    for (let y = 0; y < n; y++) {
      const row = y * n;
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += a[row + (k < 0 ? 0 : k > last ? last : k)];
      for (let x = 0; x < n; x++) {
        b[row + x] = sum * inv;
        const enter = x + radius + 1;
        const leave = x - radius;
        sum += a[row + (enter > last ? last : enter)] - a[row + (leave < 0 ? 0 : leave)];
      }
    }
    // Columns: b -> a.
    for (let x = 0; x < n; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += b[(k < 0 ? 0 : k > last ? last : k) * n + x];
      for (let y = 0; y < n; y++) {
        a[y * n + x] = sum * inv;
        const enter = y + radius + 1;
        const leave = y - radius;
        sum += b[(enter > last ? last : enter) * n + x] - b[(leave < 0 ? 0 : leave) * n + x];
      }
    }
  }
  return a;
}

/**
 * Roughness: rescales the field's own fine detail around its large landforms (a box blur), then
 * stretches the result back over [0, 1]. Below 1 the detail fades, above 1 it sharpens.
 */
function roughen(h: Float64Array, n: number, roughness: number): void {
  const large = boxBlur(h, n, ROUGHNESS_BLUR_RADIUS, ROUGHNESS_BLUR_PASSES);
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < h.length; i++) {
    const v = large[i] + roughness * (h[i] - large[i]);
    h[i] = v;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (!(hi > lo)) return; // a flat field stays as computed rather than dividing by zero
  const span = hi - lo;
  for (let i = 0; i < h.length; i++) h[i] = (h[i] - lo) / span;
}

/**
 * Terraces: `steps` equal bands of the normalized field, each a flat tread joined to the next
 * by an S-shaped riser taking TERRACE_RISER of the band, blended in by `strength` (Flatten).
 */
function terrace(h: Float64Array, steps: number, strength: number): void {
  const c = (0.5 - TERRACE_RISER / 2) / steps;
  for (let i = 0; i < h.length; i++) {
    let t = terraceValue(h[i] + c, steps, TERRACE_RISER) - c;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    h[i] = h[i] + strength * (t - h[i]);
  }
}

/**
 * A binary min-heap of texel indices ordered by (key, index), both ascending, so the pop order
 * is unique whatever order the texels were pushed in (and whatever the heap's layout). Sifts
 * move a hole instead of swapping, with the comparisons inline: the first call of a page (a
 * shared link with Erosion) runs before the JIT has warmed up, where every step counts.
 */
class TexelHeap {
  private readonly keys: Float64Array;
  private readonly items: Int32Array;
  size = 0;

  constructor(capacity: number) {
    this.keys = new Float64Array(capacity);
    this.items = new Int32Array(capacity);
  }

  push(item: number, key: number): void {
    const keys = this.keys;
    const items = this.items;
    let i = this.size++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      const pk = keys[parent];
      if (pk < key || (pk === key && items[parent] < item)) break;
      keys[i] = pk;
      items[i] = items[parent];
      i = parent;
    }
    keys[i] = key;
    items[i] = item;
  }

  pop(): number {
    const keys = this.keys;
    const items = this.items;
    const top = items[0];
    const last = --this.size;
    if (last > 0) {
      const key = keys[last];
      const item = items[last];
      let i = 0;
      for (;;) {
        let child = 2 * i + 1;
        if (child >= last) break;
        const right = child + 1;
        if (right < last) {
          const rk = keys[right];
          const lk = keys[child];
          if (rk < lk || (rk === lk && items[right] < items[child])) child = right;
        }
        const ck = keys[child];
        if (key < ck || (key === ck && item < items[child])) break;
        keys[i] = ck;
        items[i] = items[child];
        i = child;
      }
      keys[i] = key;
      items[i] = item;
    }
    return top;
  }
}

/**
 * Erosion: priority-flood drainage, then one implicit stream-power incision (after Braun and
 * Willett's implicit scheme and Barnes et al.'s Priority-Flood+epsilon), in place on an n x n
 * field. Every texel drains to the map edge through its receiver; each one moves towards its
 * receiver's (already eroded) height, more where more ground drains through it (sqrt of the
 * upstream area), so channels deepen downstream and branch upstream, while the floor of a
 * closed hollow, whose receiver the flood raised, rises towards its spill point. A 3 x 3 blur of
 * the change softens the channel walls. One flood and one incision whatever the amount: the
 * amount sets the strength, and the change grows with it.
 */
export function erodeField(h: Float64Array, n: number, amount: number): void {
  if (!(amount > 0)) return;
  const size = n * n;
  const k = amount * EROSION_K;
  const before = h.slice();
  const level = h.slice();
  const order = new Int32Array(size);
  const receiver = new Int32Array(size);
  const seen = new Uint8Array(size);
  const heap = new TexelHeap(size);
  const last = n - 1;

  // 1. Drainage: flood from the edge inwards, lowest first; each texel drains to the texel that
  // reached it, and a texel in a closed hollow is lifted just above it so the flood keeps going.
  const seed = (i: number): void => {
    if (seen[i]) return;
    seen[i] = 1;
    receiver[i] = i;
    heap.push(i, level[i]);
  };
  for (let x = 0; x < n; x++) {
    seed(x);
    seed(last * n + x);
  }
  for (let y = 1; y < last; y++) {
    seed(y * n);
    seed(y * n + last);
  }
  let count = 0;
  while (heap.size > 0) {
    const c = heap.pop();
    order[count++] = c;
    const cx = c % n;
    const cy = (c - cx) / n;
    const spill = level[c] + EROSION_FLOOD_EPSILON;
    for (let dy = -1; dy <= 1; dy++) {
      const y = cy + dy;
      if (y < 0 || y > last) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx;
        if ((dx === 0 && dy === 0) || x < 0 || x > last) continue;
        const j = y * n + x;
        if (seen[j]) continue;
        seen[j] = 1;
        receiver[j] = c;
        if (level[j] <= spill) level[j] = spill;
        heap.push(j, level[j]);
      }
    }
  }

  // 2. Upstream area: every texel counts itself, plus everything that drains through it.
  const area = new Float64Array(size).fill(1);
  for (let q = size - 1; q >= 0; q--) {
    const i = order[q];
    const r = receiver[i];
    if (r !== i) area[r] += area[i];
  }

  // 3. Incision, receivers first (the flood order), so each texel moves towards its receiver's
  // new height: h = (h + F * h_r) / (1 + F).
  for (let q = 0; q < size; q++) {
    const i = order[q];
    const r = receiver[i];
    if (r === i) continue;
    // Receivers are 8-neighbours, so the index step tells a diagonal one (n - 1 or n + 1 apart).
    const step = r > i ? r - i : i - r;
    const f = (k * Math.sqrt(area[i])) / (step === n - 1 || step === n + 1 ? Math.SQRT2 : 1);
    h[i] = (h[i] + f * h[r]) / (1 + f);
  }

  // 4. Soften the channel walls: a 3 x 3 box blur of the change (clamped at the map edge).
  const rows = new Float64Array(size);
  for (let y = 0; y < n; y++) {
    const row = y * n;
    for (let x = 0; x < n; x++) {
      const a = row + (x > 0 ? x - 1 : 0);
      const b = row + x;
      const c = row + (x < last ? x + 1 : last);
      rows[b] = h[a] - before[a] + (h[b] - before[b]) + (h[c] - before[c]);
    }
  }
  for (let y = 0; y < n; y++) {
    const up = (y > 0 ? y - 1 : 0) * n;
    const mid = y * n;
    const down = (y < last ? y + 1 : last) * n;
    for (let x = 0; x < n; x++) h[mid + x] = before[mid + x] + (rows[up + x] + rows[mid + x] + rows[down + x]) / 9;
  }
}

/**
 * Applies the shape in place to an n x n field in [0, 1], in the order roughness, erosion,
 * terraces, then clamps every value to [0, 1]. Returns at once for a neutral shape, leaving the
 * field untouched.
 */
export function applyShape(h: Float64Array, n: number, shape: TerrainShapeState): void {
  if (isNeutralShape(shape)) return;
  if (shape.roughness !== 1) roughen(h, n, shape.roughness);
  if (shape.erosion > 0) erodeField(h, n, shape.erosion);
  if (shape.terraces > 0 && shape.terraceStrength > 0) terrace(h, shape.terraces, shape.terraceStrength);
  for (let i = 0; i < h.length; i++) {
    const v = h[i];
    h[i] = v > 1 ? 1 : v < 0 ? 0 : v;
  }
}
