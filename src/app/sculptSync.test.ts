import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyStroke, buildHeightmap, dabSpacing, dabWork } from '../terrain';
import { DEFAULT_SHAPE } from '../scene/defaults';
import type { BrushMode, BrushStroke, TerrainState } from '../scene/types';
import { capStrokes, MAX_STROKE_POINTS, MAX_STROKE_WORK } from '../scene/validate';
import { budgetFits, StrokeRecorder, strokeBudget } from './strokeRecorder';
import { onlyShapeChanged, TerrainSync } from './terrainSync';

const BASE: TerrainState = { seed: 1234, preset: 'peaks', strokes: [], shape: DEFAULT_SHAPE };
const BASE_MAP = buildHeightmap(BASE);

describe('live sculpting', () => {
  it('records dabs that replay to exactly the live heightmap', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<BrushMode>('raise', 'lower', 'smooth'),
        fc.integer({ min: 2, max: 48 }),
        fc.double({ min: 0.01, max: 1, noNaN: true }),
        fc.array(fc.tuple(fc.double({ min: -20, max: 275, noNaN: true }), fc.double({ min: -20, max: 275, noNaN: true })), {
          minLength: 1,
          maxLength: 8,
        }),
        (mode, radius, strength, path) => {
          const live = BASE_MAP.slice();
          const rec = new StrokeRecorder(() => live, mode, radius, strength);
          for (const [x, y] of path) rec.moveTo(x, y);
          const stroke = rec.toStroke();
          expect(stroke).not.toBeNull();
          const replay = BASE_MAP.slice();
          applyStroke(replay, stroke!);
          expect(replay).toEqual(live);
          for (const p of stroke!.points) {
            expect(Number.isInteger(p)).toBe(true);
            expect(p).toBeGreaterThanOrEqual(0);
            expect(p).toBeLessThanOrEqual(255);
          }
        },
      ),
      { numRuns: 20 },
    );
  }, 30_000);

  it('spaces dabs along a long drag', () => {
    const h = buildHeightmap(BASE);
    const rec = new StrokeRecorder(() => h, 'raise', 20, 0.5);
    rec.moveTo(20, 128);
    rec.moveTo(220, 128);
    const pts = rec.toStroke()!.points;
    const n = pts.length / 2;
    expect(n).toBeGreaterThan(30);
    for (let i = 1; i < n; i++) {
      const d = Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
      expect(d).toBeGreaterThanOrEqual(dabSpacing(20) - 1);
    }
  });
});

describe('sculpt budget', () => {
  it('stops a stroke where the share-link caps would be crossed, so the link carries the whole session', () => {
    const live = BASE_MAP.slice();
    // A scene already near the work cap: one dab of a radius-20 raise brush is left.
    const cost = dabWork('raise', 20);
    const heavy: BrushStroke = { mode: 'smooth', radius: 48, strength: 0.5, points: [] };
    const perSmooth = dabWork('smooth', 48);
    const smoothDabs = Math.floor((MAX_STROKE_WORK - cost) / perSmooth);
    for (let i = 0; i < smoothDabs; i++) heavy.points.push(128, 128);
    const budget = strokeBudget([heavy]);
    expect(budget.work).toBeGreaterThanOrEqual(cost);
    expect(budgetFits(budget, 'raise', 20)).toBe(true);
    const rec = new StrokeRecorder(() => live, 'raise', 20, 0.5, budget);
    rec.moveTo(20, 128);
    rec.moveTo(220, 128);
    const stroke = rec.toStroke()!;
    const dabs = stroke.points.length / 2;
    expect(dabs).toBe(Math.floor(budget.work / cost));
    expect(rec.limited).toBe(true);
    // Nothing the recorder refused reached the live map: replaying the stroke gives it exactly.
    const replay = BASE_MAP.slice();
    applyStroke(replay, stroke);
    expect(replay).toEqual(live);
    // And capStrokes (what a link keeps) keeps every stroke of the session.
    const strokes = [heavy, stroke];
    expect(capStrokes(strokes)).toBe(strokes);
    expect(budgetFits(strokeBudget(strokes), 'raise', 20)).toBe(false);
  });

  it('counts dab centres against MAX_STROKE_POINTS too', () => {
    const full: BrushStroke = { mode: 'raise', radius: 2, strength: 0.5, points: new Array(MAX_STROKE_POINTS * 2).fill(3) };
    expect(strokeBudget([full]).dabs).toBe(0);
    expect(budgetFits(strokeBudget([full]), 'raise', 2)).toBe(false);
    const live = BASE_MAP.slice();
    const rec = new StrokeRecorder(() => live, 'raise', 2, 0.5, strokeBudget([full]));
    rec.moveTo(40, 40);
    expect(rec.toStroke()).toBeNull();
    expect(rec.limited).toBe(true);
    expect(live).toEqual(BASE_MAP);
  });

  it('leaves ordinary sculpting alone', () => {
    const live = BASE_MAP.slice();
    const rec = new StrokeRecorder(() => live, 'raise', 14, 0.5, strokeBudget([]));
    rec.moveTo(10, 10);
    rec.moveTo(240, 240);
    expect(rec.limited).toBe(false);
    expect(rec.toStroke()!.points.length).toBeGreaterThan(20);
  });
});

describe('terrain sync', () => {
  it('does not rebuild when the stroke it just drew is appended', () => {
    let builds = 0;
    const build = (t: TerrainState) => {
      builds++;
      return buildHeightmap(t);
    };
    const sync = new TerrainSync(BASE, build);
    const rec = new StrokeRecorder(() => sync.heights, 'raise', 12, 0.6);
    rec.moveTo(100, 100);
    rec.moveTo(140, 110);
    const stroke = rec.toStroke()!;
    sync.expectAppend(stroke);
    const withStroke = { ...BASE, strokes: [stroke] };
    expect(sync.sync(withStroke)).toBe(false);
    expect(builds).toBe(1);

    // Undo (stroke list shrinks) rebuilds; redo (not something we drew) rebuilds too.
    expect(sync.sync(BASE)).toBe(true);
    expect(sync.sync({ ...BASE, strokes: [{ ...stroke, points: stroke.points.slice() }] })).toBe(true);
    const expected = buildHeightmap(withStroke);
    expect(sync.heights).toEqual(expected);
  });

  it('rebuilds on a new seed or preset, and ignores unrelated identity changes', () => {
    const sync = new TerrainSync(BASE);
    expect(sync.sync({ ...BASE })).toBe(false);
    expect(sync.sync({ ...BASE, seed: 99 })).toBe(true);
    expect(sync.sync({ seed: 99, preset: 'mesa', strokes: [], shape: DEFAULT_SHAPE })).toBe(true);
  });

  it('rebuilds on a shape-only change, to the shaped heightmap', () => {
    const sculpted: TerrainState = { ...BASE, strokes: [{ mode: 'raise', radius: 10, strength: 0.5, points: [128, 128, 130, 129] }] };
    const sync = new TerrainSync(sculpted);
    const next = { ...sculpted, shape: { ...DEFAULT_SHAPE, roughness: 1.6, terraces: 5 } };
    expect(sync.sync(next)).toBe(true);
    expect(sync.heights).toEqual(buildHeightmap(next));
    // An equal shape in a new object is not a change.
    expect(sync.sync({ ...next, shape: { ...next.shape } })).toBe(false);
  });

  it('still skips the rebuild for the stroke it just drew under a shape', () => {
    const shaped: TerrainState = { ...BASE, shape: { ...DEFAULT_SHAPE, terraces: 6 } };
    const sync = new TerrainSync(shaped);
    const stroke: BrushStroke = { mode: 'lower', radius: 8, strength: 0.4, points: [90, 90] };
    applyStroke(sync.heights, stroke);
    const live = sync.heights;
    sync.expectAppend(stroke);
    expect(sync.sync({ ...shaped, strokes: [stroke] })).toBe(false);
    expect(sync.heights).toBe(live);
    expect(live).toEqual(buildHeightmap({ ...shaped, strokes: [stroke] }));
  });

  it('onlyShapeChanged is true only when the shape alone differs', () => {
    const shape = { ...DEFAULT_SHAPE, erosion: 0.3 };
    expect(onlyShapeChanged(BASE, { ...BASE, shape })).toBe(true);
    expect(onlyShapeChanged(BASE, { ...BASE, shape: { ...DEFAULT_SHAPE } })).toBe(false);
    expect(onlyShapeChanged(BASE, { ...BASE, shape, strokes: [] })).toBe(false); // a new stroke list
    expect(onlyShapeChanged(BASE, { ...BASE, shape, seed: 7 })).toBe(false);
    expect(onlyShapeChanged(BASE, { ...BASE, shape, preset: 'mesa' })).toBe(false);
  });
});
