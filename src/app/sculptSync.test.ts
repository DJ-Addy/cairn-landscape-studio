import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyStroke, buildHeightmap, dabSpacing } from '../terrain';
import type { BrushMode, TerrainState } from '../scene/types';
import { StrokeRecorder } from './strokeRecorder';
import { TerrainSync } from './terrainSync';

const BASE: TerrainState = { seed: 1234, preset: 'peaks', strokes: [] };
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
    expect(sync.sync({ seed: 99, preset: 'mesa', strokes: [] })).toBe(true);
  });
});
