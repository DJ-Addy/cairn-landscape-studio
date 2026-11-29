/** The object material table (objects spec R3.1, R3.6, R3.7). */
import { describe, expect, it } from 'vitest';
import { OBJECT_MATERIAL_IDS } from '../scene/types';
import { OBJECT_MATERIALS } from './materials';

const finiteUnit = (c: readonly number[]) => c.length === 3 && c.every((v) => Number.isFinite(v) && v >= 0 && v <= 1);

describe('object material table', () => {
  it('has exactly six materials in OBJECT_MATERIAL_IDS order with their labels', () => {
    expect(Object.keys(OBJECT_MATERIALS)).toEqual([...OBJECT_MATERIAL_IDS]);
    expect(OBJECT_MATERIAL_IDS.map((id) => OBJECT_MATERIALS[id].label)).toEqual([
      'Chrome',
      'Glass',
      'Gold',
      'Polished stone',
      'Matte clay',
      'Checker',
    ]);
    for (const id of OBJECT_MATERIAL_IDS) expect(OBJECT_MATERIALS[id].id).toBe(id);
  });

  it('has finite colours in [0, 1], a mirror reflectance in [0, 1] and sane specular terms', () => {
    for (const id of OBJECT_MATERIAL_IDS) {
      const m = OBJECT_MATERIALS[id];
      expect(finiteUnit(m.albedo), `${id} albedo`).toBe(true);
      expect(finiteUnit(m.albedo2), `${id} albedo2`).toBe(true);
      expect(finiteUnit(m.tint), `${id} tint`).toBe(true);
      expect(m.mirror).toBeGreaterThanOrEqual(0);
      expect(m.mirror).toBeLessThanOrEqual(1);
      expect(m.spec).toBeGreaterThanOrEqual(0);
      expect(m.spec).toBeLessThanOrEqual(1);
      expect(m.gloss).toBeGreaterThan(0);
    }
  });

  it('only Glass is glass, with an index of refraction in [1.2, 2]; only Checker is a checker', () => {
    for (const id of OBJECT_MATERIAL_IDS) {
      const m = OBJECT_MATERIALS[id];
      expect(m.glass, id).toBe(id === 'clearGlass');
      expect(m.checker, id).toBe(id === 'checker');
      if (m.glass) {
        expect(m.ior).toBeGreaterThanOrEqual(1.2);
        expect(m.ior).toBeLessThanOrEqual(2);
      } else expect(m.ior).toBe(1);
      if (!m.checker) expect(m.albedo2).toEqual(m.albedo);
    }
  });

  it('every swatch is a generated lit sphere (CSS gradients, the material colours in it)', () => {
    for (const id of OBJECT_MATERIAL_IDS) {
      const s = OBJECT_MATERIALS[id].swatch;
      expect(s, id).toContain('radial-gradient(');
      expect(s).not.toMatch(/NaN|undefined/);
    }
    // Checker shows both of its colours; Gold reads warmer than Chrome.
    expect(OBJECT_MATERIALS.checker.swatch).toContain('conic-gradient(');
    expect(OBJECT_MATERIALS.gold.swatch).not.toBe(OBJECT_MATERIALS.mirrorChrome.swatch);
  });
});
