import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SUN_ELEVATION_MAX, SUN_ELEVATION_MIN } from '../scene/constants';
import {
  azimuthToBearing,
  azimuthToOffset,
  bearingToAzimuth,
  CARDINALS,
  compassPoint,
  domeToSun,
  sunToDome,
  wrap360,
} from './domeMath';
import { overheadSky, splitLayers } from './swatch';
import { formatBearing, formatCount, formatFps, formatMultiplier, formatSeed, stageLabel } from './format';
import { sunDirection } from '../scene/math';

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

  it('reads as a true compass seen from above: N, E, S, W run clockwise', () => {
    // Screen angle clockwise from up (x right, y down), for any heading of the view.
    const screenAngle = (o: { x: number; y: number }) => wrap360((Math.atan2(o.x, -o.y) * 180) / Math.PI);
    for (const yaw of [0, 37, 120, 250]) {
      const angles = CARDINALS.map((c) => screenAngle(azimuthToOffset(bearingToAzimuth(c.bearing), yaw)));
      for (let i = 0; i < 4; i++) {
        const step = wrap360(angles[(i + 1) % 4] - angles[i]);
        expect(step).toBeCloseTo(90, 9);
      }
    }
    expect(CARDINALS.map((c) => c.label).join('')).toBe('NESW');
  });

  it('puts east a quarter turn clockwise from north in the lit world too, seen from above', () => {
    // Seen from above (+y down onto the ground), with world +z as north, clockwise is from +z towards -x.
    const north = sunDirection({ azimuth: bearingToAzimuth(0), elevation: 0 });
    const east = sunDirection({ azimuth: bearingToAzimuth(90), elevation: 0 });
    // (north x east) points down (-y) when east is clockwise from north seen from above.
    const crossY = north[2] * east[0] - north[0] * east[2];
    expect(crossY).toBeLessThan(0);
  });

  it('converts between azimuth and bearing both ways', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 3599 }), (tenths) => {
        const az = tenths / 10;
        expect(azimuthToBearing(bearingToAzimuth(az))).toBeCloseTo(az, 9);
        expect(azimuthToBearing(az)).toBeGreaterThanOrEqual(0);
        expect(azimuthToBearing(az)).toBeLessThan(360);
      }),
    );
    expect(azimuthToBearing(170)).toBe(190);
    expect(compassPoint(190)).toBe('S');
    expect(compassPoint(350)).toBe('N');
    expect(compassPoint(95)).toBe('E');
    expect(compassPoint(225)).toBe('SW');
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
    expect(stageLabel('preparing', 0, 32)).toBe('Preparing');
    expect(stageLabel('preparing', 0, 32, true)).toBe('Preparing objects');
    expect(stageLabel('coarse', 0, 16)).toBe('Blocking in');
    expect(stageLabel('medium', 0, 16)).toBe('Refining');
    expect(stageLabel('full', 1, 16)).toBe('Full detail');
    expect(stageLabel('refine', 7, 16)).toBe('Sampling 7/16');
  });

  it('formats seeds in decimal, as in the PNG file name', () => {
    expect(formatSeed(2718)).toBe('2718');
    expect(formatSeed(0xffffffff)).toBe('4294967295');
  });

  it('formats the Shape readouts: Roughness as a multiplier, Terraces as a count with Off', () => {
    expect(formatMultiplier(1)).toBe('×1.00');
    expect(formatMultiplier(0.5)).toBe('×0.50');
    expect(formatMultiplier(1.35)).toBe('×1.35');
    expect(formatMultiplier(2)).toBe('×2.00');
    expect(formatCount(0)).toBe('Off');
    expect(formatCount(6)).toBe('6');
    expect(formatCount(12)).toBe('12');
  });

  it('formats bearings and preview speed without jargon', () => {
    expect(formatBearing(359.6)).toBe('0°');
    expect(formatBearing(190.2)).toBe('190°');
    expect(formatFps(11)).toBe('91 fps');
    expect(formatFps(2)).toBe('240+ fps');
  });
});
