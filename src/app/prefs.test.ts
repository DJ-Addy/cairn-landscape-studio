/**
 * Per-browser conveniences in localStorage: the sample gallery's dismissed flag (sample-gallery
 * spec R4.3 to R4.5) with a working, a missing and a throwing storage.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GALLERY_DISMISSED_KEY, loadGalleryDismissed, saveGalleryDismissed } from './prefs';

afterEach(() => vi.unstubAllGlobals());

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
  };
}

describe('gallery dismissed flag', () => {
  it('round-trips through a working storage', () => {
    const storage = memoryStorage();
    vi.stubGlobal('window', { localStorage: storage });
    expect(loadGalleryDismissed()).toBe(false);
    saveGalleryDismissed();
    expect(storage.map.get(GALLERY_DISMISSED_KEY)).toBe('1');
    expect(loadGalleryDismissed()).toBe(true);
    storage.map.set(GALLERY_DISMISSED_KEY, 'yes');
    expect(loadGalleryDismissed()).toBe(false);
  });

  it('is a first visit when storage is missing, and saving does not throw', () => {
    vi.stubGlobal('window', {});
    expect(loadGalleryDismissed()).toBe(false);
    expect(() => saveGalleryDismissed()).not.toThrow();
  });

  it('survives a storage that throws on every access', () => {
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    vi.stubGlobal('window', { localStorage: throwing });
    expect(loadGalleryDismissed()).toBe(false);
    expect(() => saveGalleryDismissed()).not.toThrow();
    vi.stubGlobal('window', {
      get localStorage(): Storage {
        throw new Error('denied');
      },
    });
    expect(loadGalleryDismissed()).toBe(false);
    expect(() => saveGalleryDismissed()).not.toThrow();
  });
});
