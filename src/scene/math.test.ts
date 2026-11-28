import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { FINAL_RENDER_HEIGHT, FINAL_RENDER_WIDTH } from './constants';
import { cameraBasis, DEG, dot, frameFit, screenRay } from './math';
import type { CameraState } from './types';

const FINAL_ASPECT = FINAL_RENDER_WIDTH / FINAL_RENDER_HEIGHT;

const camera = fc.record({
  yaw: fc.double({ min: 0, max: 359.9, noNaN: true }),
  pitch: fc.double({ min: -10, max: 80, noNaN: true }),
  distance: fc.double({ min: 0.8, max: 5, noNaN: true }),
  fov: fc.double({ min: 20, max: 80, noNaN: true }),
}) as fc.Arbitrary<CameraState>;

const viewSize = fc.double({ min: 1, max: 6000, noNaN: true });

describe('frameFit', () => {
  it('is the largest centred rect of the frame aspect inside the viewport', () => {
    fc.assert(
      fc.property(viewSize, viewSize, fc.double({ min: 0.2, max: 5, noNaN: true }), (vw, vh, a) => {
        const f = frameFit(vw, vh, a);
        const eps = 1e-9 * Math.max(vw, vh);
        expect(f.w / f.h).toBeCloseTo(a, 9);
        // Inside the viewport, centred.
        expect(f.x).toBeGreaterThanOrEqual(-eps);
        expect(f.y).toBeGreaterThanOrEqual(-eps);
        expect(f.x + f.w).toBeLessThanOrEqual(vw + eps);
        expect(f.y + f.h).toBeLessThanOrEqual(vh + eps);
        expect(f.x * 2 + f.w).toBeCloseTo(vw, 6);
        expect(f.y * 2 + f.h).toBeCloseTo(vh, 6);
        // Largest: it spans the full width or the full height.
        expect(Math.min(Math.abs(f.w - vw), Math.abs(f.h - vh))).toBeLessThanOrEqual(eps);
        // The camera only ever widens, by exactly viewH / h.
        expect(f.fovScale).toBeCloseTo(vh / f.h, 9);
        expect(f.fovScale).toBeGreaterThanOrEqual(1 - 1e-12);
      }),
      { numRuns: 500 },
    );
  });

  it('matches hand-worked layouts', () => {
    // Desktop studio at 1440 x 900: a nearly square glass, the frame spans the width.
    const desk = frameFit(796, 752, FINAL_ASPECT);
    expect(desk.w).toBeCloseTo(796, 9);
    expect(desk.h).toBeCloseTo(447.75, 9);
    expect(desk.y).toBeCloseTo(152.125, 9);
    expect(desk.fovScale).toBeCloseTo(752 / 447.75, 9);
    // A viewport wider than 16:9: the frame spans the height and the fov is untouched.
    const wide = frameFit(2000, 720, FINAL_ASPECT);
    expect(wide).toEqual({ x: 360, y: 0, w: 1280, h: 720, fovScale: 1 });
    // Portrait phone: the frame spans the width, more sky and water above and below.
    const phone = frameFit(358, 673, FINAL_ASPECT);
    expect(phone.x).toBe(0);
    expect(phone.h).toBeCloseTo(201.375, 9);
    expect(phone.fovScale).toBeCloseTo(673 / 201.375, 9);
    // Exactly the frame aspect: the whole viewport.
    expect(frameFit(1280, 720, FINAL_ASPECT)).toEqual({ x: 0, y: 0, w: 1280, h: 720, fovScale: 1 });
  });

  it('never returns NaN for empty or invalid input', () => {
    for (const [w, h, a] of [
      [0, 0, FINAL_ASPECT],
      [0, 500, FINAL_ASPECT],
      [500, -3, FINAL_ASPECT],
      [Number.NaN, 400, FINAL_ASPECT],
      [800, 600, 0],
      [800, 600, Number.NaN],
      [800, 600, Infinity],
    ]) {
      const f = frameFit(w, h, a);
      for (const v of Object.values(f)) expect(Number.isFinite(v)).toBe(true);
      expect(f.fovScale).toBeGreaterThan(0);
    }
    // An invalid aspect falls back to the whole viewport.
    expect(frameFit(800, 600, Number.NaN)).toEqual({ x: 0, y: 0, w: 800, h: 600, fovScale: 1 });
  });
});

describe('screenRay', () => {
  it('fovScale defaults to 1', () => {
    fc.assert(
      fc.property(camera, fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }), (cam, x, y) => {
        const b = cameraBasis(cam);
        expect(screenRay(b, x, y, 1.6)).toEqual(screenRay(b, x, y, 1.6, 1));
      }),
    );
  });

  it('uses the vertical fov at every aspect, widened by fovScale', () => {
    fc.assert(
      fc.property(
        camera,
        fc.double({ min: 0.3, max: 4, noNaN: true }),
        fc.double({ min: 1, max: 4, noNaN: true }),
        (cam, aspect, s) => {
          const b = cameraBasis(cam);
          // Top edge of the image: half the vertical fov above the view axis, portrait included.
          const top = screenRay(b, 0, 1, aspect, s).dir;
          const angle = Math.acos(Math.min(1, dot(top, b.forward)));
          expect(angle).toBeCloseTo(Math.atan(Math.tan((cam.fov * DEG) / 2) * s), 9);
          // Right edge: the horizontal extent follows the aspect.
          const right = screenRay(b, 1, 0, aspect, s).dir;
          const h = Math.acos(Math.min(1, dot(right, b.forward)));
          expect(h).toBeCloseTo(Math.atan(Math.tan((cam.fov * DEG) / 2) * s * aspect), 9);
        },
      ),
    );
  });

  it('the frame rect of a widened preview shoots exactly the rays of the final render', () => {
    // The WYSIWYG law: a point at frame coordinates (fx, fy) inside frameFit's rect of the
    // preview, drawn with the preview aspect and fovScale, sees what the final render's pixel at
    // (fx, fy) sees.
    fc.assert(
      fc.property(
        camera,
        viewSize,
        viewSize,
        fc.double({ min: -1, max: 1, noNaN: true }),
        fc.double({ min: -1, max: 1, noNaN: true }),
        (cam, vw, vh, fx, fy) => {
          const b = cameraBasis(cam);
          const fit = frameFit(vw, vh, FINAL_ASPECT);
          const ndcX = (fx * fit.w) / vw;
          const ndcY = (fy * fit.h) / vh;
          const preview = screenRay(b, ndcX, ndcY, vw / vh, fit.fovScale).dir;
          const final = screenRay(b, fx, fy, FINAL_ASPECT).dir;
          for (let i = 0; i < 3; i++) expect(preview[i]).toBeCloseTo(final[i], 9);
        },
      ),
      { numRuns: 500 },
    );
  });
});
