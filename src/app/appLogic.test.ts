import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CAMERA_DISTANCE_MAX,
  CAMERA_DISTANCE_MIN,
  CAMERA_PITCH_MAX,
  CAMERA_PITCH_MIN,
  WATER_LEVEL_MAX,
  WATER_LEVEL_MIN,
} from '../scene/constants';
import { DEFAULT_SCENE } from '../scene/defaults';
import { TERRAIN_PRESET_IDS } from '../scene/types';
import { normalizeScene } from '../scene/validate';
import { BENCH_OBJECTS } from '../objects/benchScenes';
import { PRESET_LOOKS, PRESET_VIEWS, withTerrainPreset, withTerrainSeed, withWaterSwitched } from './presetViews';
import { escapeTarget, shortcutFor } from './shortcuts';
import { eyeAboveWater, eyeHeight, keepEyeAboveWater, minEyeHeight } from './waterGuard';

const key = (k: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'repeat', boolean>> = {}, altGraph = false) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  repeat: false,
  ...mods,
  getModifierState: (m: string) => m === 'AltGraph' && altGraph,
});

describe('keepEyeAboveWater', () => {
  it('lifts any camera clear of any water, on the share-link grid, and leaves good views alone', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: Math.round(WATER_LEVEL_MIN * 1000), max: Math.round(WATER_LEVEL_MAX * 1000) }),
        fc.integer({ min: CAMERA_PITCH_MIN * 10, max: CAMERA_PITCH_MAX * 10 }),
        fc.integer({ min: CAMERA_DISTANCE_MIN * 1000, max: CAMERA_DISTANCE_MAX * 1000 }),
        fc.boolean(),
        (levelK, pitchT, distK, enabled) => {
          const scene = {
            ...DEFAULT_SCENE,
            water: { enabled, level: levelK / 1000 },
            camera: { ...DEFAULT_SCENE.camera, pitch: pitchT / 10, distance: distK / 1000 },
          };
          const out = keepEyeAboveWater(scene);
          expect(eyeAboveWater(out)).toBe(true);
          if (eyeAboveWater(scene)) expect(out).toBe(scene);
          else {
            // Only as much as needed: a tenth of a degree less would put the eye back under.
            expect(out.camera.pitch).toBeGreaterThan(scene.camera.pitch);
            expect(eyeHeight({ ...out.camera, pitch: out.camera.pitch - 0.1 })).toBeLessThan(minEyeHeight(scene.water) + 1e-9);
          }
          expect(out.camera.yaw).toBe(scene.camera.yaw);
          expect(normalizeScene(out).camera).toEqual(out.camera);
        },
      ),
      { numRuns: 400 },
    );
  });

  it('keeps the default view as it is, and lifts it at the highest water', () => {
    expect(keepEyeAboveWater(DEFAULT_SCENE)).toBe(DEFAULT_SCENE);
    const high = { ...DEFAULT_SCENE, camera: { ...DEFAULT_SCENE.camera, distance: CAMERA_DISTANCE_MIN, pitch: CAMERA_PITCH_MIN }, water: { enabled: true, level: WATER_LEVEL_MAX } };
    const lifted = keepEyeAboveWater(high);
    expect(lifted.camera.pitch).toBeGreaterThan(CAMERA_PITCH_MIN);
    expect(eyeAboveWater(lifted)).toBe(true);
    expect(keepEyeAboveWater({ ...high, water: { ...high.water, enabled: false } }).camera).toBe(high.camera);
  });
});

describe('terrain presets', () => {
  it('give Dunes its sand-sea look (sandstone, no water) and leave the others alone', () => {
    const from = { ...DEFAULT_SCENE, material: { id: 'basalt' as const }, water: { enabled: true, level: 0.31 } };
    const dunes = withTerrainPreset(from, 'dunes');
    expect(dunes.material.id).toBe('sandstone');
    expect(dunes.water).toEqual({ enabled: false, level: 0.31 });
    expect(dunes.terrain).toEqual({ seed: from.terrain.seed, preset: 'dunes', strokes: [] });
    expect(dunes.camera).toEqual({ ...from.camera, ...PRESET_VIEWS.dunes });
    for (const id of TERRAIN_PRESET_IDS) {
      if (PRESET_LOOKS[id]) continue;
      const s = withTerrainPreset(from, id);
      expect(s.material).toBe(from.material);
      expect(s.water).toBe(from.water);
    }
  });

  it('a preset pick and Randomize keep the placed objects, and Randomize clears only the terrain', () => {
    const from = { ...DEFAULT_SCENE, objects: BENCH_OBJECTS.demo, terrain: { ...DEFAULT_SCENE.terrain, strokes: [{ mode: 'raise' as const, radius: 12, strength: 0.5, points: [10, 10] }] } };
    for (const id of TERRAIN_PRESET_IDS) expect(withTerrainPreset(from, id).objects).toBe(from.objects);
    const rolled = withTerrainSeed(from, 777);
    expect(rolled.objects).toBe(from.objects);
    expect(rolled.terrain).toEqual({ seed: 777, preset: from.terrain.preset, strokes: [] });
    expect({ ...rolled, terrain: from.terrain }).toEqual(from);
  });

  it('switching the water on over the dunes floods the troughs instead of drowning the whole field', () => {
    const dunes = withTerrainPreset({ ...DEFAULT_SCENE, water: { enabled: true, level: 0.2 } }, 'dunes');
    expect(withWaterSwitched(dunes, true).water).toEqual({ enabled: true, level: PRESET_LOOKS.dunes!.waterLevel });
    // A level the user chose below the crests is kept, and switching off never changes the level.
    const low = { ...dunes, water: { enabled: false, level: 0.12 } };
    expect(withWaterSwitched(low, true).water).toEqual({ enabled: true, level: 0.12 });
    expect(withWaterSwitched({ ...dunes, water: { enabled: true, level: 0.5 } }, false).water).toEqual({ enabled: false, level: 0.5 });
    // Other presets rise above any water level the slider allows, so their level is always kept.
    for (const id of TERRAIN_PRESET_IDS) {
      if (id === 'dunes') continue;
      const s = { ...withTerrainPreset(DEFAULT_SCENE, id), water: { enabled: false, level: 0.8 } };
      expect(withWaterSwitched(s, true).water).toEqual({ enabled: true, level: 0.8 });
    }
    // The suggested level is a valid, normalized one.
    const suggested = withWaterSwitched(dunes, true);
    expect(normalizeScene(suggested).water).toEqual(suggested.water);
  });
});

describe('shortcuts', () => {
  it('maps the documented keys', () => {
    expect(shortcutFor(key('r'), true)).toEqual({ kind: 'render' });
    expect(shortcutFor(key('R', { shiftKey: true }), true)).toEqual({ kind: 'render' });
    expect(shortcutFor(key('2'), true)).toEqual({ kind: 'tool', tool: 'raise' });
    expect(shortcutFor(key('2'), false)).toBeNull();
    expect(shortcutFor(key('z', { ctrlKey: true }), true)).toEqual({ kind: 'undo' });
    expect(shortcutFor(key('Z', { metaKey: true, shiftKey: true }), true)).toEqual({ kind: 'redo' });
    expect(shortcutFor(key('y', { ctrlKey: true }), true)).toEqual({ kind: 'redo' });
    expect(shortcutFor(key('Escape'), true)).toEqual({ kind: 'escape' });
    expect(shortcutFor(key('r', { repeat: true }), true)).toBeNull();
    expect(shortcutFor(key('r', { altKey: true }), true)).toBeNull();
  });

  it('Delete and Backspace delete the selected object while editing, never held down or with a modifier', () => {
    for (const k of ['Delete', 'Backspace']) {
      expect(shortcutFor(key(k), true)).toEqual({ kind: 'deleteObject' });
      expect(shortcutFor(key(k), false)).toBeNull();
      expect(shortcutFor(key(k, { repeat: true }), true)).toBeNull();
      for (const mod of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey'] as const) expect(shortcutFor(key(k, { [mod]: true }), true)).toBeNull();
    }
  });

  it('Escape closes the link fallback, then leaves the render, then clears the selection', () => {
    const idle = { linkFallback: false, renderPhase: 'idle' as const, selection: null };
    expect(escapeTarget(idle)).toBeNull();
    expect(escapeTarget({ ...idle, selection: 0 })).toBe('selection');
    expect(escapeTarget({ ...idle, selection: 3, renderPhase: 'rendering' })).toBe('render');
    expect(escapeTarget({ ...idle, selection: 3, renderPhase: 'result' })).toBe('render');
    expect(escapeTarget({ linkFallback: true, renderPhase: 'rendering', selection: 3 })).toBe('linkFallback');
  });

  it('takes [ and ] however the layout types them, AltGr included, and while held', () => {
    expect(shortcutFor(key(']'), true)).toEqual({ kind: 'brushSize', delta: 2 });
    expect(shortcutFor(key('['), true)).toEqual({ kind: 'brushSize', delta: -2 });
    expect(shortcutFor(key(']', { repeat: true }), true)).toEqual({ kind: 'brushSize', delta: 2 });
    // German, French and Nordic layouts on Windows: AltGr arrives as Ctrl+Alt.
    expect(shortcutFor(key(']', { ctrlKey: true, altKey: true }, true), true)).toEqual({ kind: 'brushSize', delta: 2 });
    expect(shortcutFor(key('[', { ctrlKey: true, altKey: true }), true)).toEqual({ kind: 'brushSize', delta: -2 });
    expect(shortcutFor(key(']', { altKey: true }), true)).toBeNull();
    expect(shortcutFor(key(']', { ctrlKey: true }), true)).toBeNull();
    expect(shortcutFor(key(']'), false)).toBeNull();
  });
});
