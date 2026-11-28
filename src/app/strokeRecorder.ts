/**
 * Records a brush stroke as it is drawn. Dab centres are placed along the pointer path at
 * dabSpacing(radius) intervals, applied to the live map immediately, and kept as the
 * stroke's point list, so replaying the stroke later (applyStroke) gives the same terrain.
 *
 * A stroke may be given a budget: the room left under the share-link caps (MAX_STROKE_POINTS
 * and MAX_STROKE_WORK in src/scene/validate.ts). Once a dab would not fit, the stroke stops
 * growing (nothing more is applied or recorded) and `limited` turns true, so a session never
 * holds more sculpting than its own link carries.
 */
import { BRUSH_RADIUS_MAX, BRUSH_RADIUS_MIN, BRUSH_STRENGTH_MAX, BRUSH_STRENGTH_MIN, HEIGHTMAP_SIZE } from '../scene/constants';
import type { BrushMode, BrushStroke, DirtyRect } from '../scene/types';
import { MAX_STROKE_POINTS, MAX_STROKE_WORK } from '../scene/validate';
import { applyDab, dabSpacing, dabWork, strokeWork, unionRect } from '../terrain';

const clampTexel = (v: number) => Math.min(HEIGHTMAP_SIZE - 1, Math.max(0, Math.round(v)));

/** Radius and strength exactly as a stroke stores them (integer radius, strength on a 0.01 grid). */
export function quantizeBrush(radius: number, strength: number): { radius: number; strength: number } {
  return {
    radius: Math.min(BRUSH_RADIUS_MAX, Math.max(BRUSH_RADIUS_MIN, Math.round(radius))),
    strength: Math.min(BRUSH_STRENGTH_MAX, Math.max(BRUSH_STRENGTH_MIN, Math.round(strength * 100) / 100)),
  };
}

/** Room left for new dabs: how many more dab centres, and how much more replay work (dabWork units). */
export interface StrokeBudget {
  dabs: number;
  work: number;
}

/** The room the share-link caps leave after the strokes a scene already holds (see capStrokes). */
export function strokeBudget(strokes: readonly BrushStroke[]): StrokeBudget {
  let dabs = 0;
  let work = 0;
  for (const s of strokes) {
    dabs += Math.floor(s.points.length / 2);
    work += strokeWork(s);
  }
  return { dabs: MAX_STROKE_POINTS - dabs, work: MAX_STROKE_WORK - work };
}

/** True when the budget has room for at least one dab of this brush. */
export function budgetFits(budget: StrokeBudget, mode: BrushMode, radius: number): boolean {
  return budget.dabs >= 1 && budget.work >= dabWork(mode, quantizeBrush(radius, 0.5).radius);
}

export class StrokeRecorder {
  readonly points: number[] = [];
  readonly radius: number;
  readonly strength: number;
  /** True once a dab was refused because the budget ran out. */
  limited = false;
  /** Union of everything changed since the last takeDirty(). */
  private dirty: DirtyRect | null = null;
  private dabsLeft: number;
  private workLeft: number;
  private readonly dabCost: number;

  constructor(
    private readonly heights: () => Float32Array,
    readonly mode: BrushMode,
    radius: number,
    strength: number,
    budget: StrokeBudget = { dabs: Infinity, work: Infinity },
  ) {
    const q = quantizeBrush(radius, strength);
    this.radius = q.radius;
    this.strength = q.strength;
    this.dabsLeft = budget.dabs;
    this.workLeft = budget.work;
    this.dabCost = dabWork(mode, this.radius);
  }

  /** Extends the stroke to texel (x, y): the first call dabs there, later calls dab along the way. */
  moveTo(x: number, y: number): void {
    const tx = clampTexel(x);
    const ty = clampTexel(y);
    const n = this.points.length;
    if (n === 0) {
      this.dab(tx, ty);
      return;
    }
    const lx = this.points[n - 2];
    const ly = this.points[n - 1];
    const dist = Math.hypot(tx - lx, ty - ly);
    const spacing = dabSpacing(this.radius);
    if (dist < spacing) return;
    const steps = Math.floor(dist / spacing);
    let px = lx;
    let py = ly;
    for (let i = 1; i <= steps; i++) {
      const t = (i * spacing) / dist;
      const nx = clampTexel(lx + (tx - lx) * t);
      const ny = clampTexel(ly + (ty - ly) * t);
      if (nx === px && ny === py) continue;
      this.dab(nx, ny);
      px = nx;
      py = ny;
    }
  }

  /** Re-applies every dab so far, onto a freshly rebuilt map. */
  replayOnto(h: Float32Array): void {
    for (let i = 0; i + 1 < this.points.length; i += 2) {
      this.dirty = unionRect(this.dirty, applyDab(h, this.mode, this.points[i], this.points[i + 1], this.radius, this.strength));
    }
  }

  /** The changed rectangle since the last call, or null when nothing changed. */
  takeDirty(): DirtyRect | null {
    const d = this.dirty;
    this.dirty = null;
    return d;
  }

  toStroke(): BrushStroke | null {
    if (this.points.length === 0) return null;
    return { mode: this.mode, radius: this.radius, strength: this.strength, points: this.points.slice() };
  }

  private dab(x: number, y: number): void {
    if (this.dabsLeft < 1 || this.workLeft < this.dabCost) {
      this.limited = true;
      return;
    }
    this.dabsLeft -= 1;
    this.workLeft -= this.dabCost;
    this.points.push(x, y);
    this.dirty = unionRect(this.dirty, applyDab(this.heights(), this.mode, x, y, this.radius, this.strength));
  }
}
