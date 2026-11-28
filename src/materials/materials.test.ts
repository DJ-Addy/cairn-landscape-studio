/** The material table (materials spec, design "Testing Strategy": Material table). */
import { describe, expect, it } from 'vitest';
import { MATERIAL_IDS } from '../scene/types';
import { MATERIALS } from './materials';

const finiteUnit = (c: readonly number[]) => c.length === 3 && c.every((v) => Number.isFinite(v) && v >= 0 && v <= 1);

describe('material table', () => {
  it('defines exactly the five materials, each under its own id', () => {
    expect(MATERIAL_IDS).toHaveLength(5);
    expect(Object.keys(MATERIALS).sort()).toEqual([...MATERIAL_IDS].sort());
    for (const id of MATERIAL_IDS) {
      expect(MATERIALS[id].id).toBe(id);
      expect(MATERIALS[id].label.length).toBeGreaterThan(0);
      expect(MATERIALS[id].swatch.length).toBeGreaterThan(0);
    }
  });

  it('has finite colours in [0, 1] and sane specular terms on all four layers', () => {
    for (const id of MATERIAL_IDS) {
      const m = MATERIALS[id];
      expect(m.layers).toHaveLength(4);
      for (const l of m.layers) {
        expect(finiteUnit(l.color), `${id} color`).toBe(true);
        expect(finiteUnit(l.alt), `${id} alt`).toBe(true);
        expect(l.spec).toBeGreaterThanOrEqual(0);
        expect(l.spec).toBeLessThanOrEqual(1);
        expect(l.gloss).toBeGreaterThan(0);
      }
      for (const v of Object.values(m.look)) expect(Number.isFinite(v)).toBe(true);
    }
  });

  it('orders its blend thresholds: each band rises, and the shore band starts below the peak band', () => {
    for (const id of MATERIAL_IDS) {
      const { shore, peak, cliff } = MATERIALS[id].blend;
      for (const [lo, hi] of [shore, peak, cliff]) {
        expect(Number.isFinite(lo) && Number.isFinite(hi)).toBe(true);
        expect(lo).toBeLessThan(hi);
      }
      expect(shore[0]).toBeLessThan(peak[0]);
      expect(shore[1]).toBeLessThanOrEqual(peak[1]);
      expect(cliff[0]).toBeGreaterThanOrEqual(0);
      expect(cliff[1]).toBeLessThanOrEqual(1);
    }
  });
});
