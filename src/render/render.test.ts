import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { assembleShader, flipRows, toHalf } from './gl';
import { jitter } from './finalJob';
import { buildSceneUniforms, cloudAltitudeScale, effectiveCloudCover, OVERCAST_COVER, overcastLight } from './uniforms';
import { OBJ_FLOATS, OBJ_MAT_FLOATS, OBJECT_MATERIAL_DATA, packObjects, seatObjects } from './objectUniforms';
import { FINAL_QUALITY, PREVIEW_QUALITY, sceneFragmentSource } from './shaders';
import {
  HEIGHT_SCALE,
  OBJECT_COUNT_MAX,
  OBJECT_LIFT_MAX,
  OBJECT_LIFT_MIN,
  OBJECT_SIZE_MAX,
  OBJECT_SIZE_MIN,
} from '../scene/constants';
import { DEFAULT_ATMOSPHERE, DEFAULT_SCENE } from '../scene/defaults';
import { MATERIAL_IDS, OBJECT_KINDS, OBJECT_MATERIAL_IDS, SKY_PRESET_IDS, type SceneObject } from '../scene/types';
import { normalizeScene } from '../scene/validate';
import { OBJECT_MATERIALS } from '../objects/materials';
import { objectOrigin } from '../objects/sdf';
import { buildHeightmap } from '../terrain';
import { OBJECT_SHAPES } from '../objects/shapes';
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

  it('packObjects lays out x = 2u - 1, z = 2v - 1, lift, size, kind, material, cos and sin of yaw, and the bound', () => {
    const objs: SceneObject[] = [
      { kind: 'torus', material: 'gold', u: 0.25, v: 0.75, lift: 0.05, size: 0.2, yaw: 90 },
      { kind: 'cairn', material: 'checker', u: 1, v: 0, lift: -0.1, size: 0.02, yaw: 0 },
    ];
    const p = packObjects(objs);
    expect(p).toHaveLength(OBJECT_COUNT_MAX * OBJ_FLOATS);
    const a = Array.from(p.subarray(0, OBJ_FLOATS));
    const close = (got: number[], want: number[]) => want.forEach((w, i) => expect(got[i], String(i)).toBeCloseTo(w, 6));
    close(a, [-0.5, 0.5, 0.05, 0.2, 4, 2, 0, 1, 1.25 * 0.2, 1.25 * 0.2, 0, 0]);
    const b = Array.from(p.subarray(OBJ_FLOATS, 2 * OBJ_FLOATS));
    close(b, [1, -1, -0.1, 0.02, 5, 5, 1, 0, 0.9 * 0.02, 1 * 0.02, 0, 0]);
    // Unused slots are zero.
    expect(Array.from(p.subarray(2 * OBJ_FLOATS)).every((x) => x === 0)).toBe(true);
  });

  it('seatObjects reads each base height from the heights as objectOrigin does, in a new array', () => {
    const heights = buildHeightmap(DEFAULT_SCENE.terrain);
    const objs: SceneObject[] = [
      { kind: 'sphere', material: 'mirrorChrome', u: 0.619, v: 0.541, lift: 0.05, size: 0.1, yaw: 0 },
      { kind: 'cube', material: 'gold', u: 0.5, v: 0.5, lift: -0.02, size: 0.2, yaw: 30 },
      { kind: 'cone', material: 'checker', u: 1, v: 0, lift: 0, size: 0.4, yaw: 0 },
    ];
    const packed = packObjects(objs);
    const seated = seatObjects(packed, objs.length, heights);
    expect(seated).not.toBe(packed);
    expect(packed[10]).toBe(0); // packObjects alone leaves the base for the renderer
    objs.forEach((o, i) => {
      const at = i * OBJ_FLOATS;
      // The shader's origin: base height plus lift.
      expect(seated[at + 10] + seated[at + 2]).toBeCloseTo(objectOrigin(heights, o)[1], 5);
      expect(Array.from(seated.subarray(at, at + 10))).toEqual(Array.from(packed.subarray(at, at + 10)));
    });
    expect(seated[10]).toBeGreaterThan(0.3); // the sphere sits on the default terrain's peak
    expect(seated[2 * OBJ_FLOATS + 10]).toBe(0); // the tile's corner fades to the ground plane
    expect(Array.from(seated.subarray(objs.length * OBJ_FLOATS)).every((x) => x === 0)).toBe(true);
  });

  it('packObjects gives finite values for every kind, material and boundary value', () => {
    for (const kind of OBJECT_KINDS) {
      for (const material of OBJECT_MATERIAL_IDS) {
        for (const [u, v, lift, size, yaw] of [
          [0, 0, OBJECT_LIFT_MIN, OBJECT_SIZE_MIN, 0],
          [1, 1, OBJECT_LIFT_MAX, OBJECT_SIZE_MAX, 359.9],
        ]) {
          const p = packObjects([{ kind, material, u, v, lift, size, yaw }]);
          expect(Array.from(p).every(Number.isFinite), `${kind} ${material}`).toBe(true);
          expect(p[9]).toBeCloseTo(OBJECT_SHAPES[kind].bound.r * size, 6);
        }
      }
    }
  });

  it('the object material data follows OBJECT_MATERIALS, four vec4 per material', () => {
    expect(OBJECT_MATERIAL_DATA).toHaveLength(OBJECT_MATERIAL_IDS.length * OBJ_MAT_FLOATS);
    OBJECT_MATERIAL_IDS.forEach((id, m) => {
      const d = OBJECT_MATERIALS[id];
      const row = Array.from(OBJECT_MATERIAL_DATA.subarray(m * OBJ_MAT_FLOATS, (m + 1) * OBJ_MAT_FLOATS));
      const want = [...d.albedo, d.spec, ...d.albedo2, d.gloss, ...d.tint, d.mirror, d.glass ? 1 : 0, d.ior, d.checker ? 1 : 0, 0];
      want.forEach((w, i) => expect(row[i], `${id} ${i}`).toBeCloseTo(w, 6));
    });
  });

  it('builds finite uniforms with 0 to 12 objects of any kind, material and placement', () => {
    const raw = fc.record({
      kind: fc.constantFrom(...OBJECT_KINDS),
      material: fc.constantFrom(...OBJECT_MATERIAL_IDS),
      u: fc.double({ min: -1, max: 2, noNaN: true }),
      v: fc.double({ min: -1, max: 2, noNaN: true }),
      lift: fc.double({ min: -1, max: 1, noNaN: true }),
      size: fc.double({ min: 0, max: 1, noNaN: true }),
      yaw: fc.double({ min: -720, max: 720, noNaN: true }),
    });
    fc.assert(
      fc.property(fc.array(raw, { maxLength: 14 }), fc.constantFrom(...SKY_PRESET_IDS), (objects, sky) => {
        const scene = normalizeScene({ ...DEFAULT_SCENE, sky: { ...DEFAULT_SCENE.sky, preset: sky }, objects });
        const u = buildSceneUniforms(scene);
        expect(u.objCount).toBe(scene.objects.length);
        expect(u.objCount).toBeLessThanOrEqual(OBJECT_COUNT_MAX);
        for (const v of Object.values(u)) {
          const arr = typeof v === 'number' ? [v] : Array.from(v as ArrayLike<number>);
          for (const x of arr) expect(Number.isFinite(x)).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
    expect(buildSceneUniforms(DEFAULT_SCENE).objCount).toBe(0);
  });

  it('the objects program declares at most the 224 fragment uniform vectors WebGL2 guarantees', () => {
    /** Every uniform counted as one vector per element (an upper bound: scalars and vec2 pack tighter). */
    const count = (code: string) => {
      const defines = new Map([...code.matchAll(/#define (\w+) (\d+)\s*$/gm)].map((m) => [m[1], Number(m[2])]));
      let n = 0;
      for (const m of code.matchAll(/^\s*uniform\s+\w+\s+\w+(?:\[([^\]]+)\])?\s*;/gm)) {
        // An array size is a product of numbers and injected defines (OBJ_MAX * 3).
        const size = (m[1] ?? '1')
          .split('*')
          .map((term) => (/^\s*\d+\s*$/.test(term) ? Number(term) : (defines.get(term.trim()) ?? NaN)))
          .reduce((a, b) => a * b, 1);
        expect(Number.isInteger(size), m[0]).toBe(true);
        n += size;
      }
      return n;
    };
    for (const q of [PREVIEW_QUALITY, FINAL_QUALITY]) {
      const plain = count(sceneFragmentSource(q, false).code.replace(/#if OBJECTS[\s\S]*?#endif/g, ''));
      const objects = count(sceneFragmentSource(q, true).code);
      console.info(`[render] uniform vectors (upper bound), ${q.final ? 'final' : 'preview'}: plain ${plain}, objects ${objects}`);
      expect(objects).toBeLessThanOrEqual(224);
      // uObj, uObjMat, uObjCount, uObjSteps and uSelectY (the selection ring's plane; declared in the
      // preview only, counted for both, since this upper bound reads past #if !FINAL).
      expect(objects - plain).toBe(OBJECT_COUNT_MAX * 3 + OBJECT_MATERIAL_IDS.length * 4 + 3);
    }
  });

  it('the plain program compiles no object code; the objects program differs only in its define', () => {
    for (const q of [PREVIEW_QUALITY, FINAL_QUALITY]) {
      const plain = sceneFragmentSource(q, false).code;
      const objects = sceneFragmentSource(q, true).code;
      expect(plain.startsWith('#version 300 es\n')).toBe(true);
      expect(plain).toContain('#define OBJECTS 0');
      expect(objects).toContain('#define OBJECTS 1');
      expect(objects.replace('#define OBJECTS 1', '#define OBJECTS 0')).toBe(plain);
    }
  });

  it('every preset and material has the label the UI shows and a swatch', () => {
    expect(SKY_PRESET_IDS.map((id) => SKY_PRESETS[id].label)).toEqual(['Clear', 'Dusk', 'Storm', 'Blood Moon']);
    expect(MATERIAL_IDS.map((id) => MATERIALS[id].label)).toEqual(['Alpine', 'Sandstone', 'Basalt', 'Tundra', 'Moonstone']);
    for (const id of SKY_PRESET_IDS) expect(SKY_PRESETS[id].swatch).toMatch(/gradient\(/);
    for (const id of MATERIAL_IDS) expect(MATERIALS[id].swatch).toMatch(/radial-gradient\(/);
  });
});

describe('flipRows (sample gallery stills)', () => {
  it('flipRows turns bottom-up rows into top-down rows', () => {
    // 3 x 2: readPixels gives the bottom row first.
    const bottomUp = new Uint8Array([
      ...[1, 1, 1, 255, 2, 2, 2, 255, 3, 3, 3, 255],
      ...[7, 7, 7, 255, 8, 8, 8, 255, 9, 9, 9, 255],
    ]);
    const copy = bottomUp.slice();
    const out = flipRows(bottomUp, 3, 2);
    expect(out).toBeInstanceOf(Uint8ClampedArray);
    expect(out.length).toBe(3 * 2 * 4);
    expect([...out]).toEqual([...[7, 7, 7, 255, 8, 8, 8, 255, 9, 9, 9, 255], ...[1, 1, 1, 255, 2, 2, 2, 255, 3, 3, 3, 255]]);
    expect(bottomUp).toEqual(copy);
    expect([...flipRows(new Uint8Array([4, 5, 6, 7]), 1, 1)]).toEqual([4, 5, 6, 7]);
  });
});
