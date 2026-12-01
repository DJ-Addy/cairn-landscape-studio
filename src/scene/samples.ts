/**
 * The sample gallery's six ready-made scenes (sample-gallery spec). Each is authored as
 * overrides on DEFAULT_SCENE and built through normalizeScene, so a field a sample leaves alone,
 * including the ones later specs add, takes its default, and a sample never has to be
 * rewritten when the Scene grows. Never write a full Scene literal here.
 *
 * Every authored value is already on the normalizeScene grids and inside the ranges in
 * constants.ts (samples.test.ts checks that normalizing changes none of them). Names,
 * descriptions, seeds and views were composed for Cairn from its own look-dev renders.
 */
import { DEFAULT_SCENE, deepFreeze } from './defaults';
import type { Scene } from './types';
import { normalizeScene, scenesEqual } from './validate';

export type SampleId = 'squallPeaks' | 'rustPlateau' | 'obsidianShore' | 'frostTable' | 'duneLagoons' | 'moonSpires';

/** Display order. */
export const SAMPLE_IDS: readonly SampleId[] = [
  'squallPeaks',
  'rustPlateau',
  'obsidianShore',
  'frostTable',
  'duneLagoons',
  'moonSpires',
];

/** A deep partial of T in which arrays (strokes, objects) replace the base array whole. */
export type Overrides<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { readonly [K in keyof T]?: Overrides<T[K]> }
    : T;

/** What a sample changes on DEFAULT_SCENE. The version field is never overridden. */
export type SceneOverrides = Overrides<Omit<Scene, 'v'>>;

export interface SampleDef {
  readonly id: SampleId;
  readonly name: string;
  readonly description: string;
  readonly overrides: SceneOverrides;
}

export interface SampleScene {
  readonly id: SampleId;
  readonly name: string;
  readonly description: string;
  /** normalizeScene(withOverrides(DEFAULT_SCENE, overrides)); deep-frozen. */
  readonly scene: Scene;
}

/** The authored table, in SAMPLE_IDS order (the spec's Data Models table holds the same values). */
export const SAMPLE_DEFS: readonly SampleDef[] = [
  {
    id: 'squallPeaks',
    name: 'Squall Peaks',
    description: 'Snow-streaked peaks under a closing slate sky, mist creeping over a cold grey lake.',
    overrides: {
      terrain: { seed: 7421, preset: 'peaks' },
      sky: {
        preset: 'storm',
        sun: { azimuth: 230, elevation: 12 },
        haze: 0.2,
        atmosphere: { clouds: { coverage: 0.55 }, fog: { density: 0.3, height: 0.25 } },
      },
      material: { id: 'tundra' },
      water: { enabled: true, level: 0.16 },
      camera: { yaw: 300, pitch: 5, distance: 1.8, fov: 38 },
    },
  },
  {
    id: 'rustPlateau',
    name: 'Rust Plateau',
    description: 'Banded red buttes with stepped benches cast long dusk shadows across the desert floor.',
    overrides: {
      terrain: { seed: 3307, preset: 'mesa', shape: { roughness: 1, erosion: 0, terraces: 6, terraceStrength: 0.8 } },
      sky: { preset: 'dusk', sun: { azimuth: 285, elevation: 11 }, haze: 0.35 },
      material: { id: 'sandstone' },
      water: { enabled: false, level: 0.12 },
      camera: { yaw: 155, pitch: 12, distance: 2.8, fov: 38 },
    },
  },
  {
    id: 'obsidianShore',
    name: 'Obsidian Shore',
    description: 'A chrome ball and a glass ring rest on black sea stacks in a glassy, sunlit sea.',
    overrides: {
      terrain: { seed: 9154, preset: 'archipelago' },
      sky: { preset: 'clear', sun: { azimuth: 195, elevation: 22 }, haze: 0.08 },
      material: { id: 'basalt' },
      water: { enabled: true, level: 0.26 },
      camera: { yaw: 40, pitch: 9, distance: 2.6, fov: 44 },
      objects: [
        { kind: 'sphere', material: 'mirrorChrome', u: 0.885, v: 0.779, lift: 0, size: 0.09, yaw: 0 },
        { kind: 'torus', material: 'clearGlass', u: 0.643, v: 0.713, lift: 0, size: 0.08, yaw: 310 },
      ],
    },
  },
  {
    id: 'frostTable',
    name: 'Frost Table',
    description: 'Low sun on a snow-capped table mountain rising sheer from banks of mist, a gold cairn on its rim.',
    overrides: {
      terrain: { seed: 5512, preset: 'canyon', shape: { roughness: 1, erosion: 0.6, terraces: 0, terraceStrength: 1 } },
      sky: {
        preset: 'clear',
        sun: { azimuth: 265, elevation: 7 },
        haze: 0.15,
        atmosphere: { fog: { density: 0.6, height: 0.24 } },
      },
      material: { id: 'alpine' },
      water: { enabled: true, level: 0.1 },
      camera: { yaw: 210, pitch: 12, distance: 2.6, fov: 38 },
      objects: [{ kind: 'cairn', material: 'gold', u: 0.186, v: 0.213, lift: 0, size: 0.07, yaw: 20 }],
    },
  },
  {
    id: 'duneLagoons',
    name: 'Dune Lagoons',
    description: 'Wind-carved dunes and still lagoons under an amber and violet dusk.',
    overrides: {
      terrain: { seed: 2883, preset: 'dunes' },
      sky: { preset: 'dusk', sun: { azimuth: 1, elevation: 5 }, haze: 0.25 },
      material: { id: 'sandstone' },
      water: { enabled: true, level: 0.08 },
      camera: { yaw: 85, pitch: 8, distance: 1.9, fov: 44 },
    },
  },
  {
    id: 'moonSpires',
    name: 'Moon Spires',
    description: 'Dark spires stand against a huge red moon over still water.',
    overrides: {
      terrain: { seed: 6671, preset: 'peaks' },
      sky: { preset: 'bloodMoon', sun: { azimuth: 355, elevation: 6.5 }, haze: 0.3 },
      material: { id: 'moonstone' },
      water: { enabled: true, level: 0.22 },
      camera: { yaw: 190, pitch: 9, distance: 2.4, fov: 42 },
    },
  },
];

const isPlainObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

function merge(base: unknown, over: unknown): unknown {
  if (over === undefined) return base;
  if (!isPlainObject(over) || !isPlainObject(base)) return over;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = merge(base[k], v);
  return out;
}

/**
 * base with overrides applied: plain objects merge key by key, arrays and primitives replace.
 * Pure; never mutates base or overrides (both may be frozen).
 */
export function withOverrides(base: Scene, overrides: SceneOverrides): Scene {
  return merge(base, overrides) as Scene;
}

/** One built sample: normalizeScene(withOverrides(DEFAULT_SCENE, def.overrides)), deep-frozen. */
export function buildSample(def: SampleDef): SampleScene {
  return deepFreeze({
    id: def.id,
    name: def.name,
    description: def.description,
    scene: normalizeScene(withOverrides(DEFAULT_SCENE, def.overrides)),
  });
}

/** Every sample, built once at module load (six normalizeScene calls, well under 1 ms). */
export const SAMPLE_SCENES: readonly SampleScene[] = deepFreeze(SAMPLE_DEFS.map(buildSample));

export function sampleById(id: string): SampleScene | undefined {
  return SAMPLE_SCENES.find((s) => s.id === id);
}

/**
 * The sample this scene shows, whatever its camera (the store's onlyCameraDiffers rule), or
 * null.
 */
export function matchingSample(scene: Scene): SampleScene | null {
  for (const s of SAMPLE_SCENES) {
    if (scenesEqual({ ...scene, camera: s.scene.camera }, s.scene)) return s;
  }
  return null;
}
