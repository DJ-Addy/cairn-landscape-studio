/**
 * The scene store: one module-level Scene, immutable updates, snapshot undo/redo, and
 * React bindings through useSyncExternalStore.
 *
 * The store already holds initialScene() when this module loads (the #scene= link, else
 * DEFAULT_SCENE), so the app does not need to seed it.
 *
 * The store does not normalize what it is given (that would rebuild the stroke arrays on
 * every slider tick and defeat reference checks). Callers keep values in range using
 * src/scene/constants.ts; anything that leaves the app goes through normalizeScene.
 *
 * The camera is not part of undo: looking around is not an edit. An update that changes only
 * the camera never records an undo entry, and undo and redo restore everything in a snapshot
 * except the camera, which keeps its live value.
 */
import { useRef, useSyncExternalStore } from 'react';
import { DEFAULT_SCENE } from './defaults';
import { readSceneLink, sceneFromLocation } from './serialize';
import type { CameraState, Scene } from './types';
import { normalizeScene, scenesEqual } from './validate';

/** Most undo entries kept; older ones are forgotten. */
export const HISTORY_LIMIT = 200;
/** Updates with the same coalesceKey at most this far apart merge into one undo entry. */
export const COALESCE_WINDOW_MS = 800;

export interface UpdateOptions {
  /**
   * 'push' (default) records an undo entry; 'skip' changes the scene without touching history
   * (camera moves). An update that changes nothing but the camera is always a 'skip'.
   */
  history?: 'push' | 'skip';
  /**
   * Consecutive pushes with the same key share one undo entry while each comes within
   * COALESCE_WINDOW_MS of the last, until endCoalesce() closes the group (end of the gesture).
   */
  coalesceKey?: string;
  /**
   * With coalesceKey: this update belongs to a gesture whose end always calls endCoalesce() (a
   * slider drag, a sun drag, an object drag). It merges with the open group of its key however
   * long ago that group's last update came, so a drag that pauses to judge the result is still
   * one undo step. Only endCoalesce(), an update with another key or none, undo and redo close it.
   */
  gesture?: boolean;
}

export interface HistoryState {
  canUndo: boolean;
  canRedo: boolean;
}

/** The scene to start a session with: the one in the page's #scene= link, else the default. */
export function initialScene(): Scene {
  return sceneFromLocation() ?? DEFAULT_SCENE;
}

let current: Scene = initialScene();
let past: Scene[] = [];
let future: Scene[] = [];
/** The open coalescing group: its key and when it last received an update. */
let group: { key: string; at: number } | null = null;
let historyState: HistoryState = { canUndo: false, canRedo: false };
const listeners = new Set<() => void>();

/** Swaps in a new HistoryState object only when a flag changed, so the hook snapshot stays stable. */
function refreshHistoryState(): void {
  const canUndo = past.length > 0;
  const canRedo = future.length > 0;
  if (canUndo !== historyState.canUndo || canRedo !== historyState.canRedo) {
    historyState = { canUndo, canRedo };
  }
}

/** Calls every listener even if one throws, then rethrows the first error. */
function emit(): void {
  refreshHistoryState();
  let failed = false;
  let firstError: unknown;
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (error) {
      if (!failed) {
        failed = true;
        firstError = error;
      }
    }
  }
  if (failed) throw firstError;
}

export function getScene(): Scene {
  return current;
}

export function getHistory(): HistoryState {
  return historyState;
}

/** True when a and b differ in nothing but the camera. */
function onlyCameraDiffers(a: Scene, b: Scene): boolean {
  return scenesEqual(a, { ...b, camera: a.camera });
}

function sameCamera(a: CameraState, b: CameraState): boolean {
  return a === b || (a.yaw === b.yaw && a.pitch === b.pitch && a.distance === b.distance && a.fov === b.fov);
}

/** A history snapshot as it is restored: everything from the snapshot, the camera from live. */
function withLiveCamera(snapshot: Scene, live: Scene): Scene {
  return sameCamera(snapshot.camera, live.camera) ? snapshot : { ...snapshot, camera: live.camera };
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Applies recipe to the current scene. The recipe must return a new object for anything it
 * changes (and may share untouched parts). Returning the same object, or an equal scene
 * (say, re-picking the selected preset), is a no-op: no notification, no undo entry.
 */
export function updateScene(recipe: (s: Scene) => Scene, opts: UpdateOptions = {}): void {
  const next = recipe(current);
  if (next === current || scenesEqual(next, current)) return;

  // A skipped update leaves the open group alone: the camera easing on during a slider drag
  // must not split the drag into two undo steps.
  if (opts.history !== 'skip' && !onlyCameraDiffers(next, current)) {
    const now = Date.now();
    const key = opts.coalesceKey;
    const recent = opts.gesture === true || (group !== null && now - group.at <= COALESCE_WINDOW_MS);
    const merges = key !== undefined && group !== null && group.key === key && recent && past.length > 0;
    if (!merges) {
      past.push(current);
      if (past.length > HISTORY_LIMIT) past.splice(0, past.length - HISTORY_LIMIT);
    }
    group = key === undefined ? null : { key, at: now };
    future = [];
  }
  current = next;
  emit();
}

export function setScene(scene: Scene, opts?: UpdateOptions): void {
  updateScene(() => scene, opts);
}

/**
 * Closes the open coalescing group, so the next update with the same coalesceKey starts a new
 * undo entry. Call it when a drag or slider gesture ends (pointerup, change, blur): two sun
 * drags in quick succession are then two undo steps.
 */
export function endCoalesce(): void {
  group = null;
}

/**
 * Moves the newest entry of `from` onto the scene (the camera keeps its live value) and the
 * current scene onto `to`. Entries that would change nothing once the live camera is kept
 * are dropped on the way. Returns whether anything changed, history flags included.
 */
function step(from: Scene[], to: Scene[]): boolean {
  const before = from.length;
  for (let entry = from.pop(); entry !== undefined; entry = from.pop()) {
    const restored = withLiveCamera(entry, current);
    if (restored === current || scenesEqual(restored, current)) continue;
    to.push(current);
    current = restored;
    return true;
  }
  return from.length !== before;
}

/** Steps back one edit. The camera stays where it is. */
export function undo(): void {
  group = null;
  if (step(past, future)) emit();
}

/** Steps forward one undone edit. The camera stays where it is. */
export function redo(): void {
  group = null;
  if (step(future, past)) emit();
}

export function useScene(): Scene {
  return useSyncExternalStore(subscribe, getScene, getScene);
}

/** Object.is, or same keys with Object.is values for two arrays or two plain objects. */
function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const protoA: unknown = Object.getPrototypeOf(a);
  if (protoA !== Object.getPrototypeOf(b) || (protoA !== Object.prototype && protoA !== Array.prototype)) return false;
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  const keys = Object.keys(ra);
  if (keys.length !== Object.keys(rb).length) return false;
  return keys.every((k) => Object.prototype.hasOwnProperty.call(rb, k) && Object.is(ra[k], rb[k]));
}

/**
 * Subscribes to a slice of the scene. The component re-renders only when the selected value
 * changes: compared with Object.is, or shallowly when the selector returns a plain object or
 * array, so `s => ({ az: s.sky.sun.azimuth, el: s.sky.sun.elevation })` is fine.
 */
export function useSceneSelector<T>(selector: (s: Scene) => T): T {
  const cache = useRef<{ scene: Scene; selector: (s: Scene) => T; value: T } | null>(null);
  const getSnapshot = (): T => {
    const scene = current;
    const hit = cache.current;
    if (hit !== null && hit.scene === scene && hit.selector === selector) return hit.value;
    const fresh = selector(scene);
    const value = hit !== null && shallowEqual(hit.value, fresh) ? hit.value : fresh;
    cache.current = { scene, selector, value };
    return value;
  };
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useHistory(): HistoryState {
  return useSyncExternalStore(subscribe, getHistory, getHistory);
}

/**
 * Opens the scene from a #scene= link pasted into an already open tab (a hash change does
 * not reload the page). The load is one undo entry. A hash that holds the current scene,
 * such as one the app wrote itself, is ignored. A #scene= link that cannot be read leaves the
 * scene as it is and calls onInvalid, so the app can say so. Returns a function that stops
 * listening.
 */
export function listenForSceneLinks(onInvalid?: () => void): () => void {
  const target = (globalThis as { window?: Window }).window;
  if (target === undefined) return () => {};
  const onHashChange = (): void => {
    const link = readSceneLink();
    if (link.status === 'invalid') {
      onInvalid?.();
    } else if (link.status === 'ok' && !scenesEqual(link.scene, normalizeScene(current))) {
      setScene(link.scene);
    }
  };
  target.addEventListener('hashchange', onHashChange);
  return () => target.removeEventListener('hashchange', onHashChange);
}

/** Test helper: replaces the scene and forgets all history. */
export function __resetStoreForTests(scene: Scene = DEFAULT_SCENE): void {
  current = scene;
  past = [];
  future = [];
  group = null;
  emit();
}
