import fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';
import { OBJECT_COUNT_MAX, OBJECT_LIFT_MAX, OBJECT_SIZE_MIN } from '../scene/constants';
import { DEFAULT_OBJECT, DEFAULT_SCENE } from '../scene/defaults';
import { __resetStoreForTests, endCoalesce, getHistory, getScene, undo, updateScene } from '../scene/store';
import type { Scene, SceneObject } from '../scene/types';
import { normalizeScene } from '../scene/validate';
import { duplicateSpot } from '../objects';
import { editedInPlace, withObjectAdded, withObjectChanged, withObjectDuplicated, withObjectRemoved } from './objectEdits';

const obj = (patch: Partial<SceneObject> = {}): SceneObject => ({ ...DEFAULT_OBJECT, ...patch });
const withObjects = (objects: SceneObject[]): Scene => ({ ...DEFAULT_SCENE, objects });
const three = withObjects([obj({ kind: 'sphere', u: 0.2 }), obj({ kind: 'cube', u: 0.4 }), obj({ kind: 'cairn', u: 0.6 })]);
const full = withObjects(Array.from({ length: OBJECT_COUNT_MAX }, (_, i) => obj({ u: i / 20 })));

describe('object edits', () => {
  it('add appends a normalized object, and is a no-op at the cap', () => {
    const s = withObjectAdded(DEFAULT_SCENE, obj({ kind: 'torus', u: 0.12345, size: 9 }));
    expect(s.objects).toEqual([obj({ kind: 'torus', u: 0.123, size: 0.4 })]);
    expect(s.terrain).toBe(DEFAULT_SCENE.terrain);
    expect(withObjectAdded(s, obj()).objects).toHaveLength(2);
    expect(withObjectAdded(full, obj())).toBe(full);
  });

  it('remove takes out the right object and ignores a bad index', () => {
    expect(withObjectRemoved(three, 1).objects.map((o) => o.kind)).toEqual(['sphere', 'cairn']);
    for (const bad of [-1, 3, 1.5, Number.NaN]) expect(withObjectRemoved(three, bad)).toBe(three);
  });

  it('duplicate appends a moved copy, flips at the tile edge, and is a no-op at the cap', () => {
    const s = withObjectDuplicated(three, 2);
    expect(s.objects).toHaveLength(4);
    expect(s.objects[3]).toEqual({ ...three.objects[2], ...duplicateSpot(three.objects[2]) });
    expect(s.objects[3].u).toBe(0.63);
    const edge = withObjects([obj({ u: 1, v: 0.5 })]);
    expect(withObjectDuplicated(edge, 0).objects[1]).toMatchObject({ u: 0.97, v: 0.53 });
    expect(withObjectDuplicated(full, 0)).toBe(full);
    expect(withObjectDuplicated(three, 7)).toBe(three);
  });

  it('change lands on the link grid and clamps, and keeps fields the patch leaves out', () => {
    const s = withObjectChanged(three, 0, { size: 0.12349, lift: 3, yaw: 359.97, material: 'gold' });
    expect(s.objects[0]).toEqual({ ...three.objects[0], size: 0.123, lift: OBJECT_LIFT_MAX, yaw: 0, material: 'gold' });
    expect(s.objects[1]).toBe(three.objects[1]);
    expect(withObjectChanged(three, 0, { size: -1 }).objects[0].size).toBe(OBJECT_SIZE_MIN);
    expect(withObjectChanged(three, 0, { size: undefined }).objects[0]).toBe(three.objects[0]);
  });

  it('each recipe returns the same scene when nothing changes', () => {
    expect(withObjectChanged(three, 1, { ...three.objects[1] })).toBe(three);
    expect(withObjectChanged(three, 1, { u: 0.40004 })).toBe(three);
    expect(withObjectChanged(three, 5, { u: 0.1 })).toBe(three);
    expect(withObjectRemoved(DEFAULT_SCENE, 0)).toBe(DEFAULT_SCENE);
  });

  it('editedInPlace: one object edited keeps the index; a new set of objects never does', () => {
    // A drag, a slider, a finish, and the undo of each: the selection stays on index 1.
    for (const patch of [{ u: 0.5 }, { size: 0.2 }, { lift: 0.1 }, { yaw: 90 }, { material: 'gold' as const }]) {
      const edited = withObjectChanged(three, 1, patch);
      expect(editedInPlace(three.objects, edited.objects, 1)).toBe(true);
      expect(editedInPlace(edited.objects, three.objects, 1)).toBe(true);
    }
    // A sample opened over a selected sphere: a sphere of the sample's lands at index 0, the
    // other objects differ, so it is not the object the user picked (sample-gallery review G2).
    const mine = [obj({ kind: 'sphere', u: 0.59, v: 0.448 })];
    const sample = [obj({ kind: 'sphere', material: 'mirrorChrome', u: 0.885, v: 0.779 }), obj({ kind: 'torus', material: 'clearGlass' })];
    expect(editedInPlace(mine, sample, 0)).toBe(false);
    expect(editedInPlace(sample, mine, 0)).toBe(false);
    // Same length, another object changed too (a pasted link), a kind change, a bad index.
    const two = withObjects([obj({ kind: 'sphere', u: 0.1 }), obj({ kind: 'cube', u: 0.3 })]).objects;
    expect(editedInPlace(two, [obj({ kind: 'sphere', u: 0.2 }), obj({ kind: 'cube', u: 0.4 })], 0)).toBe(false);
    expect(editedInPlace(two, [obj({ kind: 'cone', u: 0.1 }), two[1]], 0)).toBe(false);
    for (const bad of [-1, 2, 0.5, Number.NaN]) expect(editedInPlace(two, two, bad)).toBe(false);
  });

  it('every edit leaves a scene that a link reopens exactly', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ u: fc.double({ min: -0.5, max: 1.5, noNaN: true }), size: fc.double({ min: 0, max: 1, noNaN: true }) }), { maxLength: 14 }),
        fc.double({ min: -1, max: 2, noNaN: true }),
        (adds, lift) => {
          let s: Scene = DEFAULT_SCENE;
          for (const a of adds) s = withObjectAdded(s, obj(a));
          expect(s.objects.length).toBe(Math.min(adds.length, OBJECT_COUNT_MAX));
          if (s.objects.length > 0) s = withObjectDuplicated(withObjectChanged(s, 0, { lift }), 0);
          expect(normalizeScene(s)).toEqual(s);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('object edits through the store', () => {
  beforeEach(() => __resetStoreForTests(three));

  it('a coalesced run of changes is one undo step, and endCoalesce splits two gestures', () => {
    for (const size of [0.1, 0.12, 0.14]) updateScene((s) => withObjectChanged(s, 1, { size }), { coalesceKey: 'object-size' });
    expect(getScene().objects[1].size).toBe(0.14);
    endCoalesce();
    for (const size of [0.2, 0.22]) updateScene((s) => withObjectChanged(s, 1, { size }), { coalesceKey: 'object-size' });
    undo();
    expect(getScene().objects[1].size).toBe(0.14);
    undo();
    expect(getScene().objects[1].size).toBe(three.objects[1].size);
    expect(getHistory().canUndo).toBe(false);
  });

  it('an edit that changes nothing records no undo step', () => {
    updateScene((s) => withObjectChanged(s, 1, { u: three.objects[1].u }));
    updateScene((s) => withObjectRemoved(s, 9));
    expect(getHistory().canUndo).toBe(false);
  });
});
