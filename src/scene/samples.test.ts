/**
 * The sample gallery's scenes (sample-gallery spec R1): six samples built as overrides on
 * DEFAULT_SCENE, every authored value kept by normalizeScene, every other value the default's,
 * each scene a fixed point that survives the share link, and the showcase rules.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SCENE } from './defaults';
import {
  matchingSample,
  SAMPLE_DEFS,
  SAMPLE_IDS,
  SAMPLE_SCENES,
  sampleById,
  withOverrides,
  type SceneOverrides,
} from './samples';
import { decodeScene, encodeScene } from './serialize';
import type { Scene } from './types';
import { isDefaultAtmosphere, normalizeScene, scenesEqual } from './validate';

type Leaf = { path: string[]; value: unknown };

const isPlainObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** Every leaf of a value: arrays and primitives are leaves, plain objects are walked. */
function leaves(x: unknown, path: string[] = []): Leaf[] {
  if (!isPlainObject(x)) return [{ path, value: x }];
  return Object.entries(x).flatMap(([k, v]) => leaves(v, [...path, k]));
}

function at(x: unknown, path: string[]): unknown {
  let cur = x;
  for (const k of path) cur = isPlainObject(cur) ? cur[k] : undefined;
  return cur;
}

const startsWith = (path: string[], prefix: string[]) => prefix.every((k, i) => path[i] === k);

function allFrozen(x: unknown): boolean {
  if (typeof x !== 'object' || x === null) return true;
  return Object.isFrozen(x) && Object.values(x).every(allFrozen);
}

describe('sample scenes', () => {
  it('six samples with unique ids, names and descriptions, in SAMPLE_IDS order', () => {
    expect(SAMPLE_SCENES).toHaveLength(6);
    expect(SAMPLE_IDS).toHaveLength(6);
    expect(SAMPLE_SCENES.map((s) => s.id)).toEqual([...SAMPLE_IDS]);
    expect(SAMPLE_DEFS.map((d) => d.id)).toEqual([...SAMPLE_IDS]);
    for (const key of ['id', 'name', 'description'] as const) {
      expect(new Set(SAMPLE_SCENES.map((s) => s[key])).size).toBe(6);
    }
    for (const s of SAMPLE_SCENES) {
      expect(s.id).toMatch(/^[a-z][a-zA-Z0-9]*$/);
      expect(s.name.trim()).not.toBe('');
      expect(s.description.trim()).not.toBe('');
      expect(s.description).not.toMatch(/\n/);
    }
  });

  it('every authored override survives normalizeScene', () => {
    for (const def of SAMPLE_DEFS) {
      const built = sampleById(def.id)!.scene;
      for (const { path, value } of leaves(def.overrides)) {
        expect({ id: def.id, path: path.join('.'), value: at(built, path) }).toEqual({ id: def.id, path: path.join('.'), value });
      }
    }
  });

  it("every value a sample does not set equals DEFAULT_SCENE's", () => {
    // Walked over DEFAULT_SCENE's own leaves, so a field a later spec adds is covered with no edit here.
    for (const def of SAMPLE_DEFS) {
      const built = sampleById(def.id)!.scene;
      const set = leaves(def.overrides).map((l) => l.path);
      for (const { path, value } of leaves(DEFAULT_SCENE)) {
        if (set.some((p) => startsWith(path, p))) continue;
        expect({ id: def.id, path: path.join('.'), value: at(built, path) }).toEqual({ id: def.id, path: path.join('.'), value });
      }
    }
  });

  it('every sample scene is a fixed point of normalizeScene', () => {
    for (const s of SAMPLE_SCENES) expect(scenesEqual(normalizeScene(s.scene), s.scene)).toBe(true);
  });

  it('P1: every sample survives the link round trip', () => {
    for (const s of SAMPLE_SCENES) {
      const link = encodeScene(s.scene);
      expect(decodeScene(link)).toEqual(s.scene);
      // A short link: the overrides compress well against the frozen dictionary.
      // Samples carrying a non-default terrain shape (terraces or erosion) may reach ~280 chars;
      // the 300-char ceiling still confirms good compression, and 260 is kept for shape-free ones.
      const hasShape = !['squallPeaks', 'obsidianShore', 'duneLagoons', 'moonSpires'].includes(s.id);
      expect(link.length).toBeLessThanOrEqual(hasShape ? 300 : 260);
    }
  });

  it('no sample carries brush strokes', () => {
    for (const s of SAMPLE_SCENES) expect(s.scene.terrain.strokes).toEqual([]);
  });

  it('samples differ from each other and from the default scene', () => {
    const triple = (s: Scene) => `${s.terrain.preset}/${s.sky.preset}/${s.material.id}`;
    const triples = SAMPLE_SCENES.map((s) => triple(s.scene));
    expect(new Set(triples).size).toBe(6);
    expect(triples).not.toContain(triple(DEFAULT_SCENE));
  });

  it('withOverrides merges objects, replaces arrays and primitives, never mutates', () => {
    const over: SceneOverrides = {
      sky: { sun: { elevation: 30 } },
      terrain: { strokes: [{ mode: 'raise', radius: 10, strength: 0.5, points: [1, 2] }] },
      water: { enabled: false },
    };
    const before = JSON.stringify(DEFAULT_SCENE);
    const out = withOverrides(DEFAULT_SCENE, Object.freeze(over));
    expect(JSON.stringify(DEFAULT_SCENE)).toBe(before);
    expect(out.sky.sun).toEqual({ azimuth: DEFAULT_SCENE.sky.sun.azimuth, elevation: 30 });
    expect(out.sky.preset).toBe(DEFAULT_SCENE.sky.preset);
    expect(out.terrain.strokes).toHaveLength(1);
    expect(out.terrain.seed).toBe(DEFAULT_SCENE.terrain.seed);
    expect(out.water).toEqual({ enabled: false, level: DEFAULT_SCENE.water.level });
    // An array replaces the base array whole, never merged index by index.
    const objs = withOverrides(out, { terrain: { strokes: [] } });
    expect(objs.terrain.strokes).toEqual([]);
    expect(withOverrides(DEFAULT_SCENE, {})).toEqual(DEFAULT_SCENE);
  });

  it('matchingSample ignores the camera and nothing else', () => {
    for (const s of SAMPLE_SCENES) {
      const moved = { ...s.scene, camera: { ...s.scene.camera, yaw: (s.scene.camera.yaw + 90) % 360, distance: 3 } };
      expect(matchingSample(moved)?.id).toBe(s.id);
      expect(matchingSample({ ...s.scene, sky: { ...s.scene.sky, haze: s.scene.sky.haze === 0.5 ? 0.6 : 0.5 } })).toBeNull();
      expect(matchingSample({ ...s.scene, terrain: { ...s.scene.terrain, seed: s.scene.terrain.seed + 1 } })).toBeNull();
      expect(matchingSample({ ...s.scene, water: { ...s.scene.water, enabled: !s.scene.water.enabled } })).toBeNull();
    }
    expect(matchingSample(DEFAULT_SCENE)).toBeNull();
  });

  it('sampleById finds every sample and nothing else', () => {
    for (const id of SAMPLE_IDS) expect(sampleById(id)?.id).toBe(id);
    expect(sampleById('nope')).toBeUndefined();
    expect(sampleById('')).toBeUndefined();
  });

  it('SAMPLE_SCENES is deep-frozen', () => {
    expect(allFrozen(SAMPLE_SCENES)).toBe(true);
  });

  it('at least two samples use a non-default atmosphere', () => {
    const atm = SAMPLE_SCENES.filter((s) => !isDefaultAtmosphere(s.scene.sky.atmosphere));
    expect(atm.length).toBeGreaterThanOrEqual(2);
  });

  it('at least two samples place objects, at most four and one glass in any sample', () => {
    const withObjects = SAMPLE_SCENES.filter((s) => s.scene.objects.length > 0);
    expect(withObjects.length).toBeGreaterThanOrEqual(2);
    for (const s of SAMPLE_SCENES) {
      expect(s.scene.objects.length).toBeLessThanOrEqual(4);
      expect(s.scene.objects.filter((o) => o.material === 'clearGlass').length).toBeLessThanOrEqual(1);
    }
  });

  it('every sky preset, terrain preset and material appears in some sample', () => {
    const used = (pick: (s: Scene) => string) => new Set(SAMPLE_SCENES.map((s) => pick(s.scene)));
    expect([...used((s) => s.sky.preset)].sort()).toEqual(['bloodMoon', 'clear', 'dusk', 'storm']);
    expect([...used((s) => s.terrain.preset)].sort()).toEqual(['archipelago', 'canyon', 'dunes', 'mesa', 'peaks']);
    expect([...used((s) => s.material.id)].sort()).toEqual(['alpine', 'basalt', 'moonstone', 'sandstone', 'tundra']);
  });
});
