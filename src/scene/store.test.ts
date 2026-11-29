import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SCENE } from './defaults';
import { encodeScene } from './serialize';
import {
  COALESCE_WINDOW_MS,
  HISTORY_LIMIT,
  __resetStoreForTests,
  endCoalesce,
  getHistory,
  getScene,
  initialScene,
  listenForSceneLinks,
  redo,
  setScene,
  subscribe,
  undo,
  updateScene,
  useHistory,
  useScene,
  useSceneSelector,
} from './store';
import type { Scene } from './types';
import { normalizeScene } from './validate';

const withHaze = (haze: number) => (s: Scene): Scene => ({ ...s, sky: { ...s.sky, haze } });
const withYaw = (yaw: number) => (s: Scene): Scene => ({ ...s, camera: { ...s.camera, yaw } });
const withLevel = (level: number, pitch: number) => (s: Scene): Scene => ({
  ...s,
  water: { enabled: true, level },
  camera: { ...s.camera, pitch },
});
const withAzimuth = (azimuth: number) => (s: Scene): Scene => ({ ...s, sky: { ...s.sky, sun: { ...s.sky.sun, azimuth } } });
const haze = (): number => getScene().sky.haze;

/** Subscribes for the duration of one test. */
const cleanups: (() => void)[] = [];
function listen(listener: () => void): () => void {
  const unsubscribe = subscribe(listener);
  cleanups.push(unsubscribe);
  return unsubscribe;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-28T12:00:00Z'));
  __resetStoreForTests();
});

afterEach(() => {
  cleanups.splice(0).forEach((unsubscribe) => unsubscribe());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('scene store', () => {
  it('starts on the default scene with empty history', () => {
    expect(getScene()).toBe(DEFAULT_SCENE);
    expect(getHistory()).toEqual({ canUndo: false, canRedo: false });
  });

  it('undoes and redoes in order', () => {
    updateScene(withHaze(0.1));
    updateScene(withHaze(0.2));
    updateScene(withHaze(0.3));
    expect(haze()).toBe(0.3);

    undo();
    expect(haze()).toBe(0.2);
    undo();
    expect(haze()).toBe(0.1);
    undo();
    expect(getScene()).toBe(DEFAULT_SCENE);
    expect(getHistory()).toEqual({ canUndo: false, canRedo: true });
    undo(); // nothing left: no-op
    expect(getScene()).toBe(DEFAULT_SCENE);

    redo();
    expect(haze()).toBe(0.1);
    redo();
    expect(haze()).toBe(0.2);
    redo();
    expect(haze()).toBe(0.3);
    expect(getHistory()).toEqual({ canUndo: true, canRedo: false });
    redo(); // nothing left: no-op
    expect(haze()).toBe(0.3);
  });

  it('restores the exact snapshots (same object references)', () => {
    updateScene(withHaze(0.1));
    const first = getScene();
    updateScene(withHaze(0.2));
    const second = getScene();
    undo();
    expect(getScene()).toBe(first);
    redo();
    expect(getScene()).toBe(second);
  });

  it('clears the redo stack on a new edit', () => {
    updateScene(withHaze(0.1));
    updateScene(withHaze(0.2));
    undo();
    expect(getHistory().canRedo).toBe(true);

    updateScene(withHaze(0.9));
    expect(getHistory()).toEqual({ canUndo: true, canRedo: false });
    redo();
    expect(haze()).toBe(0.9);
    undo();
    expect(haze()).toBe(0.1);
  });

  it('merges updates with the same coalesceKey 100 ms apart into one undo entry', () => {
    updateScene(withHaze(0.4), { coalesceKey: 'haze' });
    vi.advanceTimersByTime(100);
    updateScene(withHaze(0.5), { coalesceKey: 'haze' });
    vi.advanceTimersByTime(100);
    updateScene(withHaze(0.6), { coalesceKey: 'haze' });
    expect(haze()).toBe(0.6);

    undo();
    expect(getScene()).toBe(DEFAULT_SCENE);
    expect(getHistory().canUndo).toBe(false);
    redo();
    expect(haze()).toBe(0.6);
  });

  it('keeps a long drag in one entry as long as each step is within the window', () => {
    for (let i = 1; i <= 40; i++) {
      updateScene(withAzimuth(100 + i), { coalesceKey: 'sun' });
      vi.advanceTimersByTime(50); // 2 s in total, but never more than 50 ms between updates
    }
    undo();
    expect(getScene()).toBe(DEFAULT_SCENE);
  });

  it(`does not merge updates ${COALESCE_WINDOW_MS + 200} ms apart`, () => {
    updateScene(withHaze(0.4), { coalesceKey: 'haze' });
    vi.advanceTimersByTime(1000);
    updateScene(withHaze(0.5), { coalesceKey: 'haze' });

    undo();
    expect(haze()).toBe(0.4);
    undo();
    expect(getScene()).toBe(DEFAULT_SCENE);
  });

  it('closes a group on a different key, an uncoalesced update or an undo', () => {
    updateScene(withHaze(0.4), { coalesceKey: 'haze' });
    vi.advanceTimersByTime(100);
    updateScene(withAzimuth(10), { coalesceKey: 'sun' }); // different key
    vi.advanceTimersByTime(100);
    updateScene(withHaze(0.5), { coalesceKey: 'haze' }); // new group, not merged with the first
    vi.advanceTimersByTime(100);
    updateScene(withHaze(0.55)); // no key
    vi.advanceTimersByTime(100);
    updateScene(withHaze(0.6), { coalesceKey: 'haze' });

    undo();
    expect(haze()).toBe(0.55);
    undo();
    expect(haze()).toBe(0.5);
    undo();
    expect(getScene().sky.sun.azimuth).toBe(10);
    expect(haze()).toBe(0.4);

    // After an undo, the next update with the same key starts a fresh entry.
    updateScene(withHaze(0.7), { coalesceKey: 'haze' });
    undo();
    expect(haze()).toBe(0.4);
  });

  it('a gesture stays one undo entry however long it pauses, until endCoalesce closes it', () => {
    // A slider or object drag held still to judge the result (objects spec R7.6, R8.2).
    updateScene(withHaze(0.4), { coalesceKey: 'haze', gesture: true });
    vi.advanceTimersByTime(1200);
    updateScene(withHaze(0.5), { coalesceKey: 'haze', gesture: true });
    vi.advanceTimersByTime(5000);
    updateScene(withHaze(0.6), { coalesceKey: 'haze', gesture: true });
    endCoalesce(); // pointerup
    updateScene(withHaze(0.7), { coalesceKey: 'haze', gesture: true });

    undo();
    expect(haze()).toBe(0.6);
    undo();
    expect(getScene()).toBe(DEFAULT_SCENE);
    // Another key still closes a gesture's group.
    updateScene(withHaze(0.3), { coalesceKey: 'haze', gesture: true });
    updateScene(withAzimuth(10), { coalesceKey: 'sun', gesture: true });
    vi.advanceTimersByTime(2000);
    updateScene(withHaze(0.2), { coalesceKey: 'haze', gesture: true });
    undo();
    expect(haze()).toBe(0.3);
  });

  it('endCoalesce closes the group: two drags in quick succession are two undo steps', () => {
    updateScene(withAzimuth(100), { coalesceKey: 'sun' });
    vi.advanceTimersByTime(50);
    updateScene(withAzimuth(110), { coalesceKey: 'sun' });
    endCoalesce(); // pointerup
    vi.advanceTimersByTime(200); // well inside the coalescing window
    updateScene(withAzimuth(200), { coalesceKey: 'sun' });
    vi.advanceTimersByTime(50);
    updateScene(withAzimuth(210), { coalesceKey: 'sun' });
    endCoalesce();
    endCoalesce(); // harmless when nothing is open

    undo();
    expect(getScene().sky.sun.azimuth).toBe(110);
    undo();
    expect(getScene()).toBe(DEFAULT_SCENE);
  });

  it('does not split a drag when a camera update lands in the middle of it', () => {
    updateScene(withHaze(0.4), { coalesceKey: 'haze' });
    vi.advanceTimersByTime(50);
    updateScene(withYaw(30), { history: 'skip' }); // the view eases on while the slider moves
    vi.advanceTimersByTime(50);
    updateScene(withHaze(0.5), { coalesceKey: 'haze' });
    undo();
    expect(haze()).toBe(DEFAULT_SCENE.sky.haze);
    expect(getHistory().canUndo).toBe(false);
  });

  it('never records a camera move as an undo step, even without history: skip', () => {
    const listener = vi.fn();
    listen(listener);
    updateScene(withYaw(10));
    updateScene(withYaw(20), { coalesceKey: 'camera' });
    setScene({ ...getScene(), camera: { ...getScene().camera, pitch: 30 } });
    expect(listener).toHaveBeenCalledTimes(3);
    expect(getScene().camera).toEqual({ ...DEFAULT_SCENE.camera, yaw: 20, pitch: 30 });
    expect(getHistory()).toEqual({ canUndo: false, canRedo: false });
  });

  it('undo and redo restore everything but the camera, which keeps its live value', () => {
    updateScene(withHaze(0.1));
    updateScene((s) => ({ ...s, material: { id: 'basalt' } }));
    updateScene(withYaw(250), { history: 'skip' }); // the user looks around

    undo();
    expect(getScene().material.id).toBe(DEFAULT_SCENE.material.id);
    expect(haze()).toBe(0.1);
    expect(getScene().camera.yaw).toBe(250);

    updateScene(withYaw(40), { history: 'skip' });
    undo();
    expect(haze()).toBe(DEFAULT_SCENE.sky.haze);
    expect(getScene().camera.yaw).toBe(40);
    expect(getScene()).toEqual({ ...DEFAULT_SCENE, camera: { ...DEFAULT_SCENE.camera, yaw: 40 } });

    updateScene(withYaw(90), { history: 'skip' });
    redo();
    expect(haze()).toBe(0.1);
    expect(getScene().camera.yaw).toBe(90);
    redo();
    expect(getScene().material.id).toBe('basalt');
    expect(getScene().camera.yaw).toBe(90);
    expect(getHistory()).toEqual({ canUndo: true, canRedo: false });
  });

  it('undo of an edit that also moved the camera keeps the live camera', () => {
    // Raising the water lifts the camera in the same update (one undo step).
    updateScene(withLevel(0.7, 30), { coalesceKey: 'water-level' });
    endCoalesce();
    undo();
    expect(getScene().water).toEqual(DEFAULT_SCENE.water);
    expect(getScene().camera.pitch).toBe(30);
    redo();
    expect(getScene().water).toEqual({ enabled: true, level: 0.7 });
    expect(getScene().camera.pitch).toBe(30);
  });

  it('skips history entries that differ only in the camera', () => {
    updateScene(withHaze(0.1));
    // An edit made and reverted inside one coalesced group, with a camera move in between.
    updateScene((s) => withYaw(77)(withHaze(0.2)(s)), { coalesceKey: 'haze' });
    vi.advanceTimersByTime(50);
    updateScene(withHaze(0.1), { coalesceKey: 'haze' });
    const listener = vi.fn();
    listen(listener);
    undo(); // the 'haze' entry would only move the camera back: skipped, straight to the start
    expect(getScene()).toEqual({ ...DEFAULT_SCENE, camera: { ...DEFAULT_SCENE.camera, yaw: 77 } });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("does not record updates with history: 'skip', but still applies and announces them", () => {
    const listener = vi.fn();
    const unsubscribe = listen(listener);
    updateScene(withHaze(0.42), { history: 'skip' });
    expect(haze()).toBe(0.42);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getHistory()).toEqual({ canUndo: false, canRedo: false });
    unsubscribe();

    updateScene(withHaze(0.5));
    updateScene(withHaze(0.6), { history: 'skip' });
    undo();
    expect(haze()).toBe(0.42); // the snapshot taken before the recorded edit
  });

  it('ignores a recipe that returns the same object: no notification, no entry', () => {
    const listener = vi.fn();
    listen(listener);
    updateScene((s) => s);
    setScene(getScene());
    expect(listener).not.toHaveBeenCalled();
    expect(getHistory().canUndo).toBe(false);
  });

  it('ignores an update that builds an equal scene (re-picking the current preset)', () => {
    const listener = vi.fn();
    listen(listener);
    updateScene((s) => ({ ...s, sky: { ...s.sky, preset: s.sky.preset } }));
    setScene(JSON.parse(JSON.stringify(getScene())) as Scene);
    expect(listener).not.toHaveBeenCalled();
    expect(getHistory().canUndo).toBe(false);
    expect(getScene()).toBe(DEFAULT_SCENE);
  });

  it('notifies subscribers on update, undo and redo, and stops after unsubscribe', () => {
    const listener = vi.fn();
    const unsubscribe = listen(listener);
    updateScene(withHaze(0.1));
    undo();
    redo();
    undo(); // back at the start
    undo(); // no-op: nothing to undo, no notification
    expect(listener).toHaveBeenCalledTimes(4);
    unsubscribe();
    redo();
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it('setScene replaces the scene as one undo entry', () => {
    const other = normalizeScene({ ...DEFAULT_SCENE, material: { id: 'moonstone' } });
    setScene(other);
    expect(getScene()).toBe(other);
    undo();
    expect(getScene()).toBe(DEFAULT_SCENE);
  });

  it(`keeps at most ${HISTORY_LIMIT} undo entries, forgetting the oldest`, () => {
    for (let i = 1; i <= HISTORY_LIMIT + 50; i++) updateScene(withHaze(i / 1000));
    let undos = 0;
    while (getHistory().canUndo) {
      undo();
      undos++;
    }
    expect(undos).toBe(HISTORY_LIMIT);
    expect(haze()).toBe(50 / 1000); // entries for the first 49 edits and the start were dropped
    for (let i = 0; i < HISTORY_LIMIT; i++) redo();
    expect(haze()).toBe((HISTORY_LIMIT + 50) / 1000);
    expect(getHistory()).toEqual({ canUndo: true, canRedo: false });
  });

  it('returns a stable history object until a flag changes', () => {
    const before = getHistory();
    updateScene(withHaze(0.1), { history: 'skip' });
    expect(getHistory()).toBe(before);
    updateScene(withHaze(0.2));
    const after = getHistory();
    expect(after).not.toBe(before);
    updateScene(withHaze(0.3));
    expect(getHistory()).toBe(after);
  });

  it('still notifies every listener when one throws, then rethrows', () => {
    const good = vi.fn();
    listen(() => {
      throw new Error('listener failed');
    });
    listen(good);
    expect(() => updateScene(withHaze(0.1))).toThrow('listener failed');
    expect(good).toHaveBeenCalledTimes(1);
    expect(haze()).toBe(0.1);
  });
});

describe('initialScene', () => {
  it('uses the scene in the page link when there is one', () => {
    const shared = normalizeScene({ ...DEFAULT_SCENE, sky: { ...DEFAULT_SCENE.sky, preset: 'bloodMoon' } });
    vi.stubGlobal('location', { href: 'https://cairn.example/', hash: `#scene=${encodeScene(shared)}` });
    expect(initialScene()).toEqual(shared);
  });

  it('falls back to the default scene for a missing or broken link', () => {
    expect(initialScene()).toBe(DEFAULT_SCENE);
    vi.stubGlobal('location', { href: 'https://cairn.example/', hash: '#scene=broken!' });
    expect(initialScene()).toBe(DEFAULT_SCENE);
  });
});

describe('listenForSceneLinks', () => {
  it('opens a link pasted into the open tab as one undo entry, and ignores the current scene', () => {
    const fakeWindow = new EventTarget();
    const fakeLocation = { href: 'https://cairn.example/', hash: '' };
    vi.stubGlobal('window', fakeWindow);
    vi.stubGlobal('location', fakeLocation);
    const stop = listenForSceneLinks();
    const listener = vi.fn();
    listen(listener);

    const shared = normalizeScene({ ...DEFAULT_SCENE, terrain: { ...DEFAULT_SCENE.terrain, preset: 'mesa' } });
    fakeLocation.hash = `#scene=${encodeScene(shared)}`;
    fakeWindow.dispatchEvent(new Event('hashchange'));
    expect(getScene()).toEqual(shared);
    expect(listener).toHaveBeenCalledTimes(1);

    // The app writing the current scene into the hash must not add an entry.
    updateScene(withHaze(0.123456)); // unquantized, as a slider would leave it
    fakeLocation.hash = `#scene=${encodeScene(getScene())}`;
    fakeWindow.dispatchEvent(new Event('hashchange'));
    expect(haze()).toBe(0.123456);
    expect(listener).toHaveBeenCalledTimes(2);

    // Broken links are ignored.
    fakeLocation.hash = '#scene=garbage!';
    fakeWindow.dispatchEvent(new Event('hashchange'));
    expect(listener).toHaveBeenCalledTimes(2);

    undo();
    undo();
    expect(getScene()).toBe(DEFAULT_SCENE);

    stop();
    fakeLocation.hash = `#scene=${encodeScene(shared)}`;
    fakeWindow.dispatchEvent(new Event('hashchange'));
    expect(getScene()).toBe(DEFAULT_SCENE);
  });

  it('calls onInvalid for a pasted link it cannot read, and opens one with trailing punctuation', () => {
    const fakeWindow = new EventTarget();
    const fakeLocation = { href: 'https://cairn.example/', hash: '' };
    vi.stubGlobal('window', fakeWindow);
    vi.stubGlobal('location', fakeLocation);
    const onInvalid = vi.fn();
    const stop = listenForSceneLinks(onInvalid);
    const paste = (hash: string): void => {
      fakeLocation.hash = hash;
      fakeWindow.dispatchEvent(new Event('hashchange'));
    };

    const shared = normalizeScene({ ...DEFAULT_SCENE, terrain: { ...DEFAULT_SCENE.terrain, preset: 'canyon' } });
    const encoded = encodeScene(shared);
    paste(`#scene=${encoded.slice(0, -6)}`); // cut short by a chat app
    expect(onInvalid).toHaveBeenCalledTimes(1);
    expect(getScene()).toBe(DEFAULT_SCENE);

    paste('#scene=garbage!!');
    expect(onInvalid).toHaveBeenCalledTimes(2);

    paste(''); // the app clearing the hash is not an invalid link
    paste('#other=1');
    expect(onInvalid).toHaveBeenCalledTimes(2);

    paste(`#scene=${encoded}).`); // pasted at the end of a sentence in brackets
    expect(getScene()).toEqual(shared);
    expect(onInvalid).toHaveBeenCalledTimes(2);

    stop();
    paste('#scene=garbage!!');
    expect(onInvalid).toHaveBeenCalledTimes(2);
  });

  it('is a harmless no-op outside a browser', () => {
    expect(() => listenForSceneLinks()()).not.toThrow();
    expect(() => listenForSceneLinks(() => {})()).not.toThrow();
  });
});

describe('React hooks (server render)', () => {
  it('useScene, useSceneSelector and useHistory read the store', () => {
    updateScene(withHaze(0.25));
    function Probe(): string {
      const scene = useScene();
      const sun = useSceneSelector((s) => ({ az: s.sky.sun.azimuth, el: s.sky.sun.elevation }));
      const { canUndo, canRedo } = useHistory();
      return `haze=${scene.sky.haze} sun=${sun.az}/${sun.el} undo=${canUndo} redo=${canRedo}`;
    }
    const html = renderToString(createElement(Probe));
    const { azimuth, elevation } = DEFAULT_SCENE.sky.sun;
    expect(html).toBe(`haze=0.25 sun=${azimuth}/${elevation} undo=true redo=false`);
  });
});
