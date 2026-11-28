/**
 * Sculpt brush: raise, lower and smooth dabs on the live heightmap, plus stroke replay.
 *
 * Dab inputs are quantized exactly as a committed BrushStroke stores them (integer centre and
 * radius, strength in steps of 0.01, both clamped to the brush ranges). So whatever the UI
 * passes while dragging, replaying the recorded stroke from a share link gives the same terrain.
 */
import {
  BRUSH_RADIUS_MAX,
  BRUSH_RADIUS_MIN,
  BRUSH_STRENGTH_MAX,
  BRUSH_STRENGTH_MIN,
  HEIGHTMAP_SIZE,
} from '../scene/constants';
import type { BrushMode, BrushStroke, DirtyRect } from '../scene/types';

/**
 * Height added at the centre of one raise dab at strength 1. With dabs every radius/4 a texel
 * under the stroke receives ~4.3 dab-centres worth, so one pass at strength 0.5 lifts it ~0.1.
 */
const RAISE_PER_DAB = 0.05;
/** Fraction of the way towards the local average that one smooth dab moves at strength 1. */
const SMOOTH_PER_DAB = 0.5;
/** Smoothing neighbourhood (box half-width in texels) relative to the brush radius. */
const SMOOTH_KERNEL_RATIO = 0.18;
const SMOOTH_KERNEL_MAX = 8;

const N = HEIGHTMAP_SIZE;

const emptyRect = (): DirtyRect => ({ x0: 0, y0: 0, x1: 0, y1: 0 });
const isEmpty = (r: DirtyRect): boolean => r.x1 <= r.x0 || r.y1 <= r.y0;

/** Clamps to [0, 1] and maps NaN to 0, so a written height is always valid. */
const clamp01 = (x: number): number => (x > 0 ? (x < 1 ? x : 1) : 0);

/** Minimum texel distance between recorded dab centres for a brush of this radius. */
export function dabSpacing(radius: number): number {
  return Math.max(1, radius * 0.25);
}

/**
 * Applies one dab centred on texel (cx, cy) and returns the rectangle of texels it may have
 * changed (inclusive min, exclusive max, clipped to the map; empty when nothing changed).
 * Every written height is clamped to [0, 1].
 */
export function applyDab(
  h: Float32Array,
  mode: BrushMode,
  cx: number,
  cy: number,
  radius: number,
  strength: number,
): DirtyRect {
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(radius) || !Number.isFinite(strength)) {
    return emptyRect();
  }
  const x = Math.round(cx);
  const y = Math.round(cy);
  const r = Math.min(BRUSH_RADIUS_MAX, Math.max(BRUSH_RADIUS_MIN, Math.round(radius)));
  const s = Math.min(BRUSH_STRENGTH_MAX, Math.max(BRUSH_STRENGTH_MIN, Math.round(strength * 100) / 100));

  // Texels strictly inside the radius; the falloff is zero at distance r.
  const rect: DirtyRect = {
    x0: Math.max(0, x - r + 1),
    y0: Math.max(0, y - r + 1),
    x1: Math.min(N, x + r),
    y1: Math.min(N, y + r),
  };
  if (isEmpty(rect)) return emptyRect();

  if (mode === 'raise' || mode === 'lower') {
    displace(h, rect, x, y, r, (mode === 'raise' ? RAISE_PER_DAB : -RAISE_PER_DAB) * s);
  } else if (mode === 'smooth') {
    smooth(h, rect, x, y, r, s * SMOOTH_PER_DAB);
  } else {
    return emptyRect();
  }
  return rect;
}

/** Radial falloff (1 - (d/r)²)², smooth at the rim and flat-topped in the middle. */
function falloff(dx: number, dy: number, r2: number): number {
  const t = 1 - (dx * dx + dy * dy) / r2;
  return t > 0 ? t * t : 0;
}

function displace(h: Float32Array, rect: DirtyRect, cx: number, cy: number, r: number, amount: number): void {
  const r2 = r * r;
  for (let y = rect.y0; y < rect.y1; y++) {
    const row = y * N;
    for (let x = rect.x0; x < rect.x1; x++) {
      const w = falloff(x - cx, y - cy, r2);
      if (w > 0) h[row + x] = clamp01(h[row + x] + amount * w);
    }
  }
}

/**
 * Moves each texel towards the box average of its neighbourhood. Averages come from a
 * summed-area table of the heights before the dab, so the result does not depend on the
 * order texels are visited. Near the map border only in-map texels are averaged.
 */
function smooth(h: Float32Array, rect: DirtyRect, cx: number, cy: number, r: number, rate: number): void {
  const k = Math.max(1, Math.min(SMOOTH_KERNEL_MAX, Math.round(r * SMOOTH_KERNEL_RATIO)));
  const ax0 = Math.max(0, rect.x0 - k);
  const ay0 = Math.max(0, rect.y0 - k);
  const ax1 = Math.min(N, rect.x1 + k);
  const ay1 = Math.min(N, rect.y1 + k);
  const w = ax1 - ax0;
  const sw = w + 1;
  const sat = new Float64Array(sw * (ay1 - ay0 + 1));
  for (let y = ay0; y < ay1; y++) {
    let rowSum = 0;
    const src = y * N;
    const dst = (y - ay0 + 1) * sw;
    for (let x = ax0; x < ax1; x++) {
      const v = h[src + x];
      rowSum += v === v ? v : 0; // NaN-safe
      sat[dst + x - ax0 + 1] = sat[dst - sw + x - ax0 + 1] + rowSum;
    }
  }
  const r2 = r * r;
  for (let y = rect.y0; y < rect.y1; y++) {
    const by0 = Math.max(ay0, y - k) - ay0;
    const by1 = Math.min(ay1, y + k + 1) - ay0;
    const row = y * N;
    for (let x = rect.x0; x < rect.x1; x++) {
      const wgt = falloff(x - cx, y - cy, r2) * rate;
      if (wgt <= 0) continue;
      const bx0 = Math.max(ax0, x - k) - ax0;
      const bx1 = Math.min(ax1, x + k + 1) - ax0;
      const sum = sat[by1 * sw + bx1] - sat[by0 * sw + bx1] - sat[by1 * sw + bx0] + sat[by0 * sw + bx0];
      const avg = sum / ((bx1 - bx0) * (by1 - by0));
      const cur = h[row + x];
      h[row + x] = clamp01(cur + (avg - cur) * (wgt < 1 ? wgt : 1));
    }
  }
}

/** Fixed cost of one raise or lower dab (call, rect, loop setup), in texel updates. */
const DAB_OVERHEAD = 40;
/** Fixed cost of one smooth dab (summed-area table allocation and setup), in texel updates. */
const SMOOTH_OVERHEAD = 400;
/** One texel of a smooth dab's box costs about this many raise texel updates. */
const SMOOTH_TEXEL_COST = 4;

/**
 * Replay cost of one dab, in units of one raise texel update (about 5 ns on a laptop CPU).
 * It counts the full footprint even where the map edge clips it, so it depends only on the
 * stored stroke. Fitted to measured dab times, erring high: raise and lower cost the overhead
 * plus one unit per texel of the (2r - 1)² footprint; smooth builds a summed-area table over
 * a box k texels wider on each side (the kernel) and averages every texel of the footprint,
 * which comes to about four units per box texel.
 */
export function dabWork(mode: BrushMode, radius: number): number {
  const r = Number.isFinite(radius) ? Math.min(BRUSH_RADIUS_MAX, Math.max(BRUSH_RADIUS_MIN, Math.round(radius))) : BRUSH_RADIUS_MAX;
  const side = 2 * r - 1;
  if (mode === 'smooth') {
    const k = Math.max(1, Math.min(SMOOTH_KERNEL_MAX, Math.round(r * SMOOTH_KERNEL_RATIO)));
    const box = side + 2 * k;
    return SMOOTH_OVERHEAD + SMOOTH_TEXEL_COST * box * box;
  }
  return DAB_OVERHEAD + side * side;
}

/** Replay cost of a whole stroke (see dabWork): every dab costs the same. */
export function strokeWork(stroke: BrushStroke): number {
  return dabWork(stroke.mode, stroke.radius) * Math.floor(stroke.points.length / 2);
}

/** Replays a committed stroke: its dabs in point order. Returns null when nothing changed. */
export function applyStroke(h: Float32Array, stroke: BrushStroke): DirtyRect | null {
  const pts = stroke.points;
  let rect: DirtyRect | null = null;
  for (let i = 0; i + 1 < pts.length; i += 2) {
    rect = unionRect(rect, applyDab(h, stroke.mode, pts[i], pts[i + 1], stroke.radius, stroke.strength));
  }
  return rect;
}

/** Bounding rectangle of two rects. Empty rects count as nothing; null when both are nothing. */
export function unionRect(a: DirtyRect | null, b: DirtyRect | null): DirtyRect | null {
  const p = a && !isEmpty(a) ? a : null;
  const q = b && !isEmpty(b) ? b : null;
  if (!p) return q ? { ...q } : null;
  if (!q) return { ...p };
  return {
    x0: Math.min(p.x0, q.x0),
    y0: Math.min(p.y0, q.y0),
    x1: Math.max(p.x1, q.x1),
    y1: Math.max(p.y1, q.y1),
  };
}
