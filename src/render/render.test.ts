import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { assembleShader, toHalf } from './gl';
import { jitter } from './finalJob';
import { buildSceneUniforms, cloudAltitudeScale, effectiveCloudCover, OVERCAST_COVER, overcastLight } from './uniforms';
import { HEIGHT_SCALE } from '../scene/constants';
import { DEFAULT_ATMOSPHERE, DEFAULT_SCENE } from '../scene/defaults';
import { MATERIAL_IDS, SKY_PRESET_IDS } from '../scene/types';
import { SKY_PRESETS } from '../sky/presets';
import { MATERIALS } from '../materials/materials';

/** Reference half -> float decode. */
function fromHalf(h: number): number {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const m = h & 0x3ff;
  if (e === 0) return s * m * 2 ** -24;
  if (e === 31) return m ? NaN : s * Infinity;
  return s * (1 + m / 1024) * 2 ** (e - 15);
}

describe('render helpers', () => {
  it('toHalf encodes known values', () => {
    expect(toHalf(0)).toBe(0);
    expect(toHalf(1)).toBe(0x3c00);
    expect(toHalf(0.5)).toBe(0x3800);
    expect(toHalf(65504)).toBe(0x7bff);
    expect(toHalf(1e9)).toBe(0x7bff);
  });

  it('toHalf round-trips heights in [0, 1] within half precision', () => {
    fc.assert(
      fc.property(fc.float({ min: 0, max: 1, noNaN: true }), (x) => {
        const back = fromHalf(toHalf(x));
        expect(Math.abs(back - x)).toBeLessThanOrEqual(Math.max(x * 2 ** -11, 2 ** -25));
      }),
    );
  });

  it('assembleShader maps lines back to their chunks', () => {
    const src = assembleShader([
      { name: 'a', code: 'one\ntwo\n' },
      { name: 'b', code: 'three' },
    ]);
    expect(src.code).toBe('one\ntwo\nthree\n');
    expect(src.chunks).toEqual([
      { name: 'a', firstLine: 1, lines: 2 },
      { name: 'b', firstLine: 3, lines: 1 },
    ]);
  });

  it('jitter starts at the pixel centre and stays inside the pixel', () => {
    expect(jitter(0)).toEqual([0.5, 0.5]);
    for (let s = 1; s < 256; s++) {
      const [x, y] = jitter(s);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThan(1);
    }
  });

  it('builds finite uniforms for every sky, material, sun and haze', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...SKY_PRESET_IDS),
        fc.constantFrom(...MATERIAL_IDS),
        fc.double({ min: 0, max: 359.99, noNaN: true }),
        fc.double({ min: -4, max: 89, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (sky, mat, az, el, haze) => {
          const u = buildSceneUniforms({
            ...DEFAULT_SCENE,
            sky: { preset: sky, sun: { azimuth: az, elevation: el }, haze, atmosphere: DEFAULT_SCENE.sky.atmosphere },
            material: { id: mat },
          });
          for (const v of Object.values(u)) {
            const arr = typeof v === 'number' ? [v] : Array.from(v as ArrayLike<number>);
            for (const x of arr) expect(Number.isFinite(x)).toBe(true);
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it('AtmUniformsFinite: builds finite uniforms for every sky, sun, haze, cloud and fog setting', () => {
    const unit = fc.double({ min: 0, max: 1, noNaN: true });
    fc.assert(
      fc.property(
        fc.constantFrom(...SKY_PRESET_IDS),
        fc.constantFrom(...MATERIAL_IDS),
        fc.double({ min: 0, max: 359.99, noNaN: true }),
        fc.double({ min: -4, max: 89, noNaN: true }),
        unit,
        fc.tuple(unit, unit, unit, unit),
        (sky, mat, az, el, haze, [coverage, altitude, density, height]) => {
          const atmosphere = { clouds: { coverage, altitude }, fog: { density, height } };
          const u = buildSceneUniforms({
            ...DEFAULT_SCENE,
            sky: { preset: sky, sun: { azimuth: az, elevation: el }, haze, atmosphere },
            material: { id: mat },
          });
          for (const v of Object.values(u)) {
            const arr = typeof v === 'number' ? [v] : Array.from(v as ArrayLike<number>);
            for (const x of arr) expect(Number.isFinite(x)).toBe(true);
          }
          expect(u.cloud[0]).toBeGreaterThanOrEqual(0);
          expect(u.cloud[0]).toBeLessThanOrEqual(OVERCAST_COVER);
          expect(u.cloud[2]).toBeGreaterThan(0);
          expect(u.groundFog[0]).toBe(density);
          expect(u.groundFog[1]).toBeCloseTo(height * HEIGHT_SCALE, 12);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("the default atmosphere gives each preset exactly today's cloud tuple and no fog", () => {
    for (const id of SKY_PRESET_IDS) {
      const c = SKY_PRESETS[id].clouds;
      const u = buildSceneUniforms({ ...DEFAULT_SCENE, sky: { ...DEFAULT_SCENE.sky, preset: id, atmosphere: DEFAULT_ATMOSPHERE } });
      expect(u.cloud, id).toEqual([c.cover, c.softness, c.scale, c.stretch]);
      expect(u.groundFog[0], id).toBe(0);
    }
  });

  it('fog density 0 means no ground fog uniform, whatever the fog height', () => {
    for (const height of [0, 0.3, 1]) {
      const sky = { ...DEFAULT_SCENE.sky, atmosphere: { ...DEFAULT_ATMOSPHERE, fog: { density: 0, height } } };
      expect(buildSceneUniforms({ ...DEFAULT_SCENE, sky }).groundFog[0]).toBe(0);
    }
  });

  it('Clouds runs from a clear sky through the preset deck to overcast; Cloud height raises the deck', () => {
    for (const id of SKY_PRESET_IDS) {
      const cover = SKY_PRESETS[id].clouds.cover;
      expect(effectiveCloudCover(cover, 0)).toBe(0);
      expect(effectiveCloudCover(cover, 0.5)).toBe(cover);
      expect(effectiveCloudCover(cover, 1)).toBe(OVERCAST_COVER);
      let prev = -1;
      for (let c = 0; c <= 1.0001; c += 0.05) {
        const v = effectiveCloudCover(cover, c);
        expect(v).toBeGreaterThanOrEqual(prev);
        prev = v;
      }
    }
    expect(cloudAltitudeScale(0.5)).toBe(1);
    expect(cloudAltitudeScale(0)).toBeLessThan(0.7);
    expect(cloudAltitudeScale(1)).toBeGreaterThan(1.5);
    for (let a = 0.05; a <= 1.0001; a += 0.05) expect(cloudAltitudeScale(a)).toBeGreaterThan(cloudAltitudeScale(a - 0.05));
  });

  it('Clouds past the preset deck dims the sun on the land and softens it; at or below the deck the light is untouched', () => {
    const at = (id: (typeof SKY_PRESET_IDS)[number], coverage: number) =>
      buildSceneUniforms({
        ...DEFAULT_SCENE,
        sky: { ...DEFAULT_SCENE.sky, preset: id, atmosphere: { ...DEFAULT_ATMOSPHERE, clouds: { coverage, altitude: 0.5 } } },
      });
    for (const id of SKY_PRESET_IDS) {
      const cover = SKY_PRESETS[id].clouds.cover;
      // The neutral 0.5 and anything clearer keep the light the preset was composed with, exactly.
      for (const c of [0, 0.25, 0.5]) expect(overcastLight(cover, c), `${id} ${c}`).toEqual({ direct: 1, sky: 1 });
      const neutral = at(id, 0.5);
      for (const c of [0, 0.3]) {
        const u = at(id, c);
        expect([u.light, u.ambient, u.bounce], `${id} ${c}`).toEqual([neutral.light, neutral.ambient, neutral.bounce]);
      }
      // Closing the deck: less direct sun and bounce, more sky light, step by step.
      let prev = overcastLight(cover, 0.5);
      for (let c = 0.55; c <= 1.0001; c += 0.05) {
        const next = overcastLight(cover, c);
        expect(next.direct, `${id} ${c}`).toBeLessThan(prev.direct);
        expect(next.sky, `${id} ${c}`).toBeGreaterThan(prev.sky);
        expect(next.direct).toBeGreaterThan(0);
        prev = next;
      }
      const full = at(id, 1);
      for (let k = 0; k < 3; k++) {
        if (neutral.light[k] > 0) expect(full.light[k], id).toBeLessThan(neutral.light[k]);
        expect(full.ambient[k], id).toBeGreaterThanOrEqual(neutral.ambient[k]);
      }
    }
    // A deck already near overcast (Storm) loses little; an open one (Clear) loses most of its sun.
    expect(overcastLight(SKY_PRESETS.storm.clouds.cover, 1).direct).toBeGreaterThan(0.85);
    expect(overcastLight(SKY_PRESETS.clear.clouds.cover, 1).direct).toBeLessThan(0.5);
  });

  it('every preset and material has the label the UI shows and a swatch', () => {
    expect(SKY_PRESET_IDS.map((id) => SKY_PRESETS[id].label)).toEqual(['Clear', 'Dusk', 'Storm', 'Blood Moon']);
    expect(MATERIAL_IDS.map((id) => MATERIALS[id].label)).toEqual(['Alpine', 'Sandstone', 'Basalt', 'Tundra', 'Moonstone']);
    for (const id of SKY_PRESET_IDS) expect(SKY_PRESETS[id].swatch).toMatch(/gradient\(/);
    for (const id of MATERIAL_IDS) expect(MATERIALS[id].swatch).toMatch(/radial-gradient\(/);
  });
});
