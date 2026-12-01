/**
 * The sample gallery's app rules (sample-gallery spec R1.7, R2, R3, R4, R5.4): opening a sample,
 * the strip at start, the tiles' view model and the texts.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { SAMPLE_IDS, SAMPLE_SCENES } from '../scene/samples';
import { __resetStoreForTests, getHistory, getScene, updateScene } from '../scene/store';
import { SKY_PRESETS } from '../sky/presets';
import { gallerySamples, sampleHint, sampleOpenedToast, SAMPLES_DISMISSED_TOAST, stillKey, stripShownAtStart, withSample } from './gallery';
import { eyeAboveWater } from './waterGuard';

afterEach(() => __resetStoreForTests());

describe('gallery', () => {
  it('withSample lifts nothing for the shipped samples and lifts a drowned camera', () => {
    for (const s of SAMPLE_SCENES) expect(withSample(s)).toBe(s.scene);
    const s = SAMPLE_SCENES[0];
    const flooded = { ...s, scene: { ...s.scene, water: { enabled: true, level: 0.8 }, camera: { ...s.scene.camera, pitch: 3 } } };
    const opened = withSample(flooded);
    expect(eyeAboveWater(opened)).toBe(true);
    expect(opened.camera.pitch).toBeGreaterThan(3);
    expect(opened.terrain).toBe(flooded.scene.terrain);
  });

  it('stillKey: a sample still is keyed by its id and its terrain shape (terrain-shaping R6.5)', () => {
    const s = SAMPLE_SCENES[0];
    const reshaped = { ...s, scene: { ...s.scene, terrain: { ...s.scene.terrain, shape: { ...s.scene.terrain.shape, terraces: s.scene.terrain.shape.terraces + 3 } } } };
    expect(stillKey(s)).toBe(stillKey({ ...s, scene: { ...s.scene } }));
    expect(stillKey(reshaped)).not.toBe(stillKey(s));
    expect(new Set(SAMPLE_SCENES.map(stillKey)).size).toBe(SAMPLE_SCENES.length);
  });

  it('stripShownAtStart: only on a first visit that did not arrive on a link', () => {
    expect(stripShownAtStart({ arrivedOnLink: false, dismissed: false })).toBe(true);
    expect(stripShownAtStart({ arrivedOnLink: true, dismissed: false })).toBe(false);
    expect(stripShownAtStart({ arrivedOnLink: false, dismissed: true })).toBe(false);
    expect(stripShownAtStart({ arrivedOnLink: true, dismissed: true })).toBe(false);
  });

  it('toast and hint texts', () => {
    expect(SAMPLES_DISMISSED_TOAST).toBe('Samples stay in the top bar.');
    expect(sampleOpenedToast('Rust Plateau')).toBe('Opened Rust Plateau. Undo returns to your scene.');
    expect(sampleHint({ name: 'Rust Plateau', description: 'Banded red buttes.' })).toBe(
      'Rust Plateau: Banded red buttes. One click opens it; Undo returns to your scene.',
    );
  });

  it('gallerySamples: six tiles in order with sky placeholders, hints and the thumbnails ready so far', () => {
    const tiles = gallerySamples({
      rustPlateau: { url: 'data:image/jpeg;base64,AAAA', partial: false },
      frostTable: { url: 'data:image/jpeg;base64,BBBB', partial: true },
    });
    expect(tiles.map((t) => t.id)).toEqual([...SAMPLE_IDS]);
    tiles.forEach((t, i) => {
      const s = SAMPLE_SCENES[i];
      expect(t.name).toBe(s.name);
      expect(t.description).toBe(s.description);
      expect(t.hint).toBe(sampleHint(s));
      expect(t.placeholder).toBe(SKY_PRESETS[s.scene.sky.preset].swatch);
      expect(t.thumbnail).toBe(s.id === 'rustPlateau' ? 'data:image/jpeg;base64,AAAA' : s.id === 'frostTable' ? 'data:image/jpeg;base64,BBBB' : undefined);
      // Frost Table's still without its cairn, shown while the objects program compiles.
      expect(t.thumbnailPartial).toBe(s.id === 'frostTable' ? true : undefined);
    });
  });

  it('opening a sample is one undo step; reopening the open sample adds none and brings its view back', () => {
    const s = SAMPLE_SCENES[1];
    updateScene(() => withSample(s));
    expect(getScene()).toBe(s.scene);
    expect(getHistory().canUndo).toBe(true);

    // The store holds the sample at another camera with no history: reopening restores the view only.
    __resetStoreForTests({ ...s.scene, camera: { ...s.scene.camera, yaw: (s.scene.camera.yaw + 40) % 360 } });
    updateScene(() => withSample(s));
    expect(getScene().camera).toEqual(s.scene.camera);
    expect(getHistory().canUndo).toBe(false);
  });
});
