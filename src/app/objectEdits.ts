/**
 * Pure scene recipes for the Objects page (objects spec R7): add, remove, duplicate and change
 * one placed object. Every object goes through normalizeObject, so an edit lands on the share
 * link's grid and a link reopens exactly what is on screen. Each recipe returns the very same
 * scene when nothing would change (a bad index, the 12-object cap, a value already set), so
 * the store records no empty undo step.
 */
import { OBJECT_COUNT_MAX } from '../scene/constants';
import type { Scene, SceneObject } from '../scene/types';
import { normalizeObject } from '../scene/validate';
import { duplicateSpot } from '../objects';

function sameObject(a: SceneObject, b: SceneObject): boolean {
  return (
    a.kind === b.kind &&
    a.material === b.material &&
    a.u === b.u &&
    a.v === b.v &&
    a.lift === b.lift &&
    a.size === b.size &&
    a.yaw === b.yaw
  );
}

/**
 * Whether `next` is `prev` with only the object at `i` edited (one drag, slider or finish change,
 * or the undo of one): as many objects, the same kind at `i`, every other object unchanged. The
 * engine keeps the selection on index `i` only then (a sample opened or a link pasted is not an
 * edit in place, even when an object of the same kind lands at that index).
 */
export function editedInPlace(prev: readonly SceneObject[], next: readonly SceneObject[], i: number): boolean {
  if (prev.length !== next.length || !Number.isInteger(i) || i < 0 || i >= next.length) return false;
  if (next[i].kind !== prev[i].kind) return false;
  return next.every((o, j) => j === i || sameObject(o, prev[j]));
}

const validIndex = (s: Scene, index: number): boolean => Number.isInteger(index) && index >= 0 && index < s.objects.length;

/** The scene with `obj` (normalized) appended; the same scene at OBJECT_COUNT_MAX. */
export function withObjectAdded(s: Scene, obj: SceneObject): Scene {
  if (s.objects.length >= OBJECT_COUNT_MAX) return s;
  const next = normalizeObject(obj);
  if (!next) return s;
  return { ...s, objects: [...s.objects, next] };
}

/** The scene without object `index`; the same scene for an index that is not there. */
export function withObjectRemoved(s: Scene, index: number): Scene {
  if (!validIndex(s, index)) return s;
  return { ...s, objects: s.objects.filter((_, i) => i !== index) };
}

/**
 * The scene with a copy of object `index` appended, moved by duplicateSpot (0.03 in u and v,
 * -0.03 on an axis where +0.03 would leave the tile); the same scene at the cap or for a bad index.
 */
export function withObjectDuplicated(s: Scene, index: number): Scene {
  if (!validIndex(s, index)) return s;
  const obj = s.objects[index];
  return withObjectAdded(s, { ...obj, ...duplicateSpot(obj) });
}

/**
 * The scene with fields of object `index` changed, clamped and snapped like a link
 * (normalizeObject); the same scene for a bad index or when the object would not change.
 */
export function withObjectChanged(s: Scene, index: number, patch: Partial<SceneObject>): Scene {
  if (!validIndex(s, index)) return s;
  const prev = s.objects[index];
  // A field the patch leaves undefined keeps its value (normalizeObject would reset it).
  const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  const next = normalizeObject({ ...prev, ...defined });
  if (!next || sameObject(next, prev)) return s;
  const objects = s.objects.slice();
  objects[index] = next;
  return { ...s, objects };
}
