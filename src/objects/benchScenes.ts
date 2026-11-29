/**
 * Object sets for measuring and looking at the renderer (render-test.html's objs= option and
 * scripts/e2e.mjs, through Vite's ssrLoadModule). Never imported by the app, so they stay out
 * of the bundle. Every entry is already normalized (place.test.ts checks it), on the default
 * scene's terrain and camera:
 *
 *   one    a polished-stone sphere where the default frame's centre ray meets the land
 *   demo   one object of each kind, each in a different finish: five in a row along the near
 *          shore (the sphere half in the lake), the cairn on the summit
 *   worst  twelve objects of the largest size (four Chrome, four Glass, two Gold, a Checker and
 *          a Polished stone) whose bounds all project inside the default frame: the preview
 *          and render budget case (review finding OBJ-02)
 *   tall   a large sphere lifted high over the default terrain's highest texel, far above the
 *          terrain box (review finding OBJ-04)
 */
import type { SceneObject } from '../scene/types';

type Bench = 'one' | 'demo' | 'worst' | 'tall';

export const BENCH_OBJECTS: Record<Bench, SceneObject[]> = {
  one: [{ kind: 'sphere', material: 'polishedStone', u: 0.59, v: 0.448, lift: 0, size: 0.08, yaw: 0 }],
  demo: [
    // A row along the island's near shore (the sphere half in the lake), the cairn on the summit.
    { kind: 'sphere', material: 'mirrorChrome', u: 0.874, v: 0.602, lift: 0, size: 0.09, yaw: 0 },
    { kind: 'cube', material: 'gold', u: 0.819, v: 0.506, lift: 0, size: 0.07, yaw: 25 },
    { kind: 'cylinder', material: 'checker', u: 0.764, v: 0.411, lift: 0, size: 0.065, yaw: 20 },
    { kind: 'cone', material: 'matteClay', u: 0.709, v: 0.316, lift: 0, size: 0.08, yaw: 0 },
    { kind: 'torus', material: 'clearGlass', u: 0.654, v: 0.221, lift: 0, size: 0.075, yaw: 35 },
    { kind: 'cairn', material: 'polishedStone', u: 0.619, v: 0.541, lift: -0.004, size: 0.06, yaw: 15 },
  ],
  worst: [
    { kind: 'sphere', material: 'mirrorChrome', u: 0.35, v: 0.3, lift: 0, size: 0.4, yaw: 0 },
    { kind: 'cube', material: 'clearGlass', u: 0.5, v: 0.3, lift: 0, size: 0.4, yaw: 20 },
    { kind: 'cylinder', material: 'mirrorChrome', u: 0.65, v: 0.3, lift: 0, size: 0.4, yaw: 0 },
    { kind: 'cone', material: 'clearGlass', u: 0.8, v: 0.3, lift: 0, size: 0.4, yaw: 0 },
    { kind: 'torus', material: 'gold', u: 0.35, v: 0.5, lift: 0, size: 0.4, yaw: 45 },
    { kind: 'cairn', material: 'mirrorChrome', u: 0.5, v: 0.5, lift: 0, size: 0.4, yaw: 10 },
    { kind: 'sphere', material: 'clearGlass', u: 0.65, v: 0.5, lift: 0, size: 0.4, yaw: 0 },
    { kind: 'cube', material: 'checker', u: 0.8, v: 0.5, lift: 0, size: 0.4, yaw: 35 },
    { kind: 'cylinder', material: 'gold', u: 0.35, v: 0.7, lift: 0, size: 0.4, yaw: 0 },
    { kind: 'cone', material: 'mirrorChrome', u: 0.5, v: 0.7, lift: 0, size: 0.4, yaw: 0 },
    { kind: 'torus', material: 'clearGlass', u: 0.65, v: 0.7, lift: 0, size: 0.4, yaw: 100 },
    { kind: 'cairn', material: 'polishedStone', u: 0.8, v: 0.7, lift: 0, size: 0.4, yaw: 70 },
  ],
  tall: [{ kind: 'sphere', material: 'polishedStone', u: 0.619, v: 0.541, lift: 0.5, size: 0.4, yaw: 0 }],
};
