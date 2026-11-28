import { describe, expect, it } from 'vitest';
import { HEIGHTMAP_SIZE } from '../scene/constants';
import { generateBase } from './generate';
import { reliefThumbnail } from './thumbnail';

const N = HEIGHTMAP_SIZE;

describe('reliefThumbnail', () => {
  const h = generateBase(11, 'peaks');

  it('returns opaque RGBA pixels at the requested size', () => {
    for (const size of [1, 48, 96, 256, 300]) {
      const px = reliefThumbnail(h, size);
      expect(px.length).toBe(size * size * 4);
      let opaque = true;
      for (let i = 3; i < px.length; i += 4) opaque &&= px[i] === 255;
      expect(opaque).toBe(true);
    }
  });

  it('lights slopes that face the upper left and shades those that face away', () => {
    // A ridge along the anti-diagonal: its upper-left flank faces the light.
    const ridge = new Float32Array(N * N);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) ridge[y * N + x] = Math.max(0, 1 - Math.abs(x + y - N) / 60);
    }
    const s = 64;
    const px = reliefThumbnail(ridge, s);
    const lum = (x: number, y: number) => px[(y * s + x) * 4] + px[(y * s + x) * 4 + 1] + px[(y * s + x) * 4 + 2];
    expect(lum(26, 26)).toBeGreaterThan(lum(38, 38) + 60);
  });

  it('is deterministic', () => {
    expect(reliefThumbnail(h, 72)).toEqual(reliefThumbnail(h, 72));
  });
});
