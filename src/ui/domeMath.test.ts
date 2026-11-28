import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SUN_ELEVATION_MAX, SUN_ELEVATION_MIN } from '../scene/constants';
import { domeToSun, sunToDome, wrap360 } from './domeMath';
import { overheadSky, splitLayers } from './swatch';
import { formatSeed, stageLabel } from './format';

const angleDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

describe('sky dome geometry', () => {
  it('puts the zenith at the centre and the horizon on the rim', () => {
    const top = sunToDome({ azimuth: 0, elevation: 90 }, 0);
    expect(Math.hypot(top.x, top.y)).toBeCloseTo(0, 9);
    const rim = sunToDome({ azimuth: 77, elevation: 0 }, 123);
    expect(Math.hypot(rim.x, rim.y)).toBeCloseTo(1, 9);
  });

  it('draws heading-up: the view direction is up, behind the camera is down', () => {
    const yaw = 40;
    // The camera looks towards azimuth yaw + 180: that sun sits at the top of the dome.
    const ahead = sunToDome({ azimuth: yaw + 180, elevation: 0 }, yaw);
    expect(ahead.x).toBeCloseTo(0, 9);
    expect(ahead.y).toBeCloseTo(-1, 9);
    const behind = sunToDome({ azimuth: yaw, elevation: 0 }, yaw);
    expect(behind.y).toBeCloseTo(1, 9);
  });

  it('round-trips a sun through the dome (to 0.1 degree)', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 359.9, noNaN: true }),
        fc.double({ min: SUN_ELEVATION_MIN, max: 88, noNaN: true }),
        fc.double({ min: 0, max: 359.9, noNaN: true }),
        (azimuth, elevation, yaw) => {
          const p = sunToDome({ azimuth, elevation }, yaw);
          const back = domeToSun(p.x, p.y, yaw);
          expect(Math.abs(back.elevation - elevation)).toBeLessThanOrEqual(0.051);
          expect(angleDiff(back.azimuth, azimuth)).toBeLessThanOrEqual(0.051);
        },
      ),
    );
  });

  it('keeps every dragged sun inside the scene ranges', () => {
    fc.assert(
      fc.property(fc.double({ min: -3, max: 3, noNaN: true }), fc.double({ min: -3, max: 3, noNaN: true }), (x, y) => {
        const s = domeToSun(x, y, 200);
        expect(s.azimuth).toBeGreaterThanOrEqual(0);
        expect(s.azimuth).toBeLessThan(360);
        expect(s.elevation).toBeGreaterThanOrEqual(SUN_ELEVATION_MIN);
        expect(s.elevation).toBeLessThanOrEqual(SUN_ELEVATION_MAX);
      }),
    );
  });

  it('wraps angles into [0, 360)', () => {
    expect(wrap360(-10)).toBe(350);
    expect(wrap360(720)).toBe(0);
    expect(Object.is(wrap360(-0), 0)).toBe(true);
  });
});

describe('swatches and labels', () => {
  it('splits CSS background layers on top-level commas only', () => {
    expect(splitLayers('radial-gradient(circle, #fff 0, rgba(1,2,3,0.5) 10%), linear-gradient(to bottom, red, blue)')).toEqual([
      'radial-gradient(circle, #fff 0, rgba(1,2,3,0.5) 10%)',
      'linear-gradient(to bottom, red, blue)',
    ]);
  });

  it('turns a side-on sky swatch into an overhead one (zenith in the centre)', () => {
    expect(overheadSky('radial-gradient(circle at 70% 62%, #fff 0, #fff 7%), linear-gradient(to bottom, #123 0%, #abc 100%)')).toBe(
      'radial-gradient(circle closest-side, #123 0%, #abc 100%)',
    );
    expect(overheadSky('#28374d')).toBe('#28374d');
  });

  it('names every render stage', () => {
    expect(stageLabel('coarse', 0, 16)).toBe('Blocking in');
    expect(stageLabel('medium', 0, 16)).toBe('Refining');
    expect(stageLabel('full', 1, 16)).toBe('Full detail');
    expect(stageLabel('refine', 7, 16)).toBe('Sampling 7/16');
  });

  it('formats seeds as an 8-digit hex serial', () => {
    expect(formatSeed(2718)).toBe('0000 0A9E');
    expect(formatSeed(0xffffffff)).toBe('FFFF FFFF');
  });
});
