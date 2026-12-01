/**
 * The five terrain presets. Each recipe turns a seed into a raw height field over map
 * coordinates u, v in [0, 1]; generate.ts normalizes it, eases the border down to the
 * ground plane and normalizes again.
 *
 * Octave counts stop near 50 cycles per map: finer noise would alias on a 256² grid (and cost
 * time inside the 50 ms budget). Slow-varying inputs (warps, envelopes) use kit.coarse.
 */
import type { TerrainPresetId } from '../scene/types';
import type { Field, NoiseKit, TexelField } from './kit';
import { createSimplexGrad2D, erodedFbm, fbm, ridged, smoothstep } from './noise';
import { deriveSeed, randomUnit2 } from './prng';

export interface TerrainPresetDef {
  id: TerrainPresetId;
  label: string;
  description: string;
  /** Width of the soft border, as a fraction of the map, over which heights ease down to 0. */
  edge: number;
  /**
   * Height of the highest point, in heightmap units (0, 1]. Most presets use the full range;
   * a low-relief landscape (a sand sea) stays low so its slopes stay gentle and its crests
   * stay below every material's snow and peak bands.
   */
  relief: number;
  /**
   * Steepest slope allowed, as world rise over run (the tangent of the angle). When set, the
   * generator lowers crests until no slope is steeper, as sand slumps to its angle of repose.
   */
  talus?: number;
  /** Builds the raw height field for one seed. Any range: generate.ts normalizes it. */
  recipe: (kit: NoiseKit) => TexelField;
}

/** A pair of smooth domain-warp offsets, one value per texel. */
function warpFields(kit: NoiseKit, ka: number, kb: number, freq: number, octaves: number): [Float64Array, Float64Array] {
  const a = kit.noise(ka);
  const b = kit.noise(kb);
  return [
    kit.coarse((u, v) => fbm(a, u * freq, v * freq, octaves)),
    kit.coarse((u, v) => fbm(b, u * freq + 31.7, v * freq - 12.3, octaves)),
  ];
}

/**
 * A soft dome, 1 at a seed-dependent point near the middle and falling to 0 at `reach`, so
 * each landscape has a centre of mass for the orbit camera to frame.
 */
function dome(kit: NoiseKit, inner: number, reach: number): Field {
  const cx = 0.5 + (kit.rng() - 0.5) * 0.14;
  const cy = 0.5 + (kit.rng() - 0.5) * 0.14;
  return (u, v) => {
    const dx = u - cx;
    const dy = v - cy;
    return 1 - smoothstep(inner, reach, Math.sqrt(dx * dx + dy * dy));
  };
}

/**
 * Smooth terraces: flat treads joined by S-shaped risers occupying `riser` of each step. Canyon's
 * strata use it, and so does the Terraces control (src/terrain/shape.ts).
 */
export function terraceValue(x: number, steps: number, riser: number): number {
  const t = x * steps;
  const k = Math.floor(t);
  return (k + smoothstep(1 - riser, 1, t - k)) / steps;
}

const peaks: TerrainPresetDef = {
  id: 'peaks',
  label: 'Peaks',
  description: 'Knife-edged alpine summits on a central massif, cut by deep eroded valleys.',
  edge: 0.11,
  relief: 1,
  recipe(kit) {
    const body = createSimplexGrad2D(deriveSeed(kit.seed, 101));
    const crest = kit.noise(1);
    const centre = kit.coarse(dome(kit, 0.0, 0.62), 33);
    return (u, v, i) => {
      // Eroded fBm gives the massif its gullies and spurs; ridged noise adds the sharp crests.
      const e = 0.5 + 0.5 * erodedFbm(body, u * 2.6, v * 2.6, 5, 0.5, 0.25);
      const r = ridged(crest, u * 2.2, v * 2.2, 4, 2.2);
      const h = e * (0.55 + 0.72 * r) * (0.1 + 0.9 * centre[i]);
      return h * Math.sqrt(h); // steepen the summits, broaden the valley floors
    };
  },
};

const mesa: TerrainPresetDef = {
  id: 'mesa',
  label: 'Mesa',
  description: 'Flat-topped tablelands and lone buttes over a desert floor, ringed by cliffs and scree.',
  edge: 0.1,
  relief: 1,
  recipe(kit) {
    const n = kit.noise(11);
    const jitter = kit.noise(12);
    const [warpX, warpY] = warpFields(kit, 13, 14, 1.6, 3);
    const tierNoise = kit.noise(15);
    // Each tableland gets its own summit height, so the skyline steps.
    const tops = kit.coarse((u, v) => 0.6 + 0.4 * (0.5 + 0.5 * fbm(tierNoise, u * 1.5, v * 1.5, 2)), 33);
    const centre = kit.coarse(dome(kit, 0.1, 0.65), 33);
    return (u, v, i) => {
      const px = u * 2.5 + 0.45 * warpX[i];
      const py = v * 2.5 + 0.45 * warpY[i];
      // Biased towards the middle so the tablelands gather where the camera looks, and kept
      // off the border so each one ends in its own cliff rather than in the border ramp.
      const edge = smoothstep(0.08, 0.2, Math.min(u, 1 - u, v, 1 - v));
      const l = 0.5 + 0.5 * fbm(n, px, py, 5, 0.45) + 0.12 * centre[i] - 0.3 * (1 - edge) + 0.012 * jitter(u * 26, v * 26);
      const plain = 0.05 * smoothstep(0.2, 0.6, l);
      const scree = smoothstep(0.5, 0.64, l);
      const cliff = smoothstep(0.635, 0.675, l);
      const upper = smoothstep(0.74, 0.78, l);
      const summit = tops[i];
      return plain + summit * (0.3 * scree * scree + 0.42 * cliff + 0.28 * upper) + 0.015 * l;
    };
  },
};

const dunes: TerrainPresetDef = {
  id: 'dunes',
  label: 'Dunes',
  description: 'A sand sea of sinuous wind-built ridges: long gentle windward slopes, sharp lee faces.',
  edge: 0.12,
  // Low and gentle: crests stay below 0.2, under every material's snow and peak bands (the
  // lowest, Tundra's drifted snow, starts near 0.24), and slip faces slump to about 29 degrees,
  // short of every material's cliff band. The dunes are the ridges, not one tall mound.
  relief: 0.18,
  talus: 0.55,
  recipe(kit) {
    const [wx, wy] = randomUnit2(kit.rng);
    const meanderNoise = kit.noise(21);
    const meander = kit.coarse((u, v) => fbm(meanderNoise, u * 1.3, v * 1.3, 3));
    const ampNoise = kit.noise(22);
    const amplitude = kit.coarse((u, v) => 0.55 + 0.45 * (0.5 + 0.5 * fbm(ampNoise, u * 2.4, v * 2.4, 2)), 33);
    const swellNoise = kit.noise(23);
    const centre = dome(kit, 0.15, 0.75);
    const swell = kit.coarse((u, v) => 0.5 + 0.5 * fbm(swellNoise, u * 1.2, v * 1.2, 2), 33);
    // The sand sea thins out towards its margins instead of ending in a bank.
    const fade = kit.coarse((u, v) => 0.65 + 0.35 * centre(u, v), 33);
    const fine = kit.noise(24);
    // Rounded windward slope up to a sharp brink, then a short steep slip face.
    const profile = (s: number, crest: number): number => {
      const f = s - Math.floor(s);
      if (f < crest) {
        const t = f / crest;
        return t * t * (3 - 2 * t);
      }
      const g = (1 - f) / (1 - crest);
      return g * g;
    };
    return (u, v, i) => {
      const along = u * wx + v * wy;
      const across = v * wx - u * wy;
      const m = meander[i];
      const sw = swell[i];
      // Three scales, as in real sand seas: great draa ridges, dunes riding on them, and a
      // faint cross-wind set.
      const draa = profile(along * 2.2 + 0.5 * m, 0.72);
      const dune = profile(along * 6.5 + 1.2 * m + 0.18 * fbm(fine, u * 5, v * 5, 2), 0.72);
      const cross = profile(across * 5 + along * 2 + 0.8 * m, 0.6);
      return (0.12 * sw + 0.3 * draa + 0.45 * amplitude[i] * dune + 0.05 * cross) * fade[i];
    };
  },
};

const archipelago: TerrainPresetDef = {
  id: 'archipelago',
  label: 'Archipelago',
  description: 'A shallow sea scattered with rugged islands; raise the water to drown the lowlands.',
  edge: 0.1,
  relief: 1,
  recipe(kit) {
    const n = kit.noise(31);
    const detail = kit.noise(32);
    const [warpX, warpY] = warpFields(kit, 33, 34, 1.6, 3);
    const threshold = 0.12;
    return (u, v, i) => {
      const px = u * 3.3 + 0.32 * warpX[i];
      const py = v * 3.3 + 0.32 * warpY[i];
      const b = fbm(n, px, py, 5, 0.5);
      const shelf = 0.3 * smoothstep(-0.7, threshold, b);
      if (b <= threshold) return shelf;
      const land = (b - threshold) / (1 - threshold);
      return shelf + land * (2.2 + 1.8 * ridged(detail, px * 2.2, py * 2.2, 4, 2));
    };
  },
};

const canyon: TerrainPresetDef = {
  id: 'canyon',
  label: 'Canyon',
  description: 'A high desert plateau cut by winding, stepped gorges and their side canyons.',
  edge: 0.12,
  relief: 1,
  recipe(kit) {
    const main = kit.noise(41);
    const side = kit.noise(42);
    const rimNoise = kit.noise(43);
    const rough = kit.noise(44);
    const [warpX, warpY] = warpFields(kit, 45, 46, 1.7, 3);
    const centre = dome(kit, 0.0, 0.78);
    // Flat tableland with an irregular rim, falling to a low apron near the border.
    const plateau = kit.coarse((u, v) => {
      const rim = centre(u, v) + 0.22 * fbm(rimNoise, u * 2.5, v * 2.5, 3);
      return 0.22 + 0.73 * smoothstep(0.28, 0.6, rim);
    }, 49);
    return (u, v, i) => {
      const wu = u + 0.1 * warpX[i];
      const wv = v + 0.1 * warpY[i];
      const c1 = Math.abs(main(wu * 2.2, wv * 2.2));
      const c2 = Math.abs(side(wu * 4.2, wv * 4.2));
      const gorge = 1 - smoothstep(0.08, 0.4, c1);
      const tributary = (1 - smoothstep(0.05, 0.24, c2)) * (1 - smoothstep(0.25, 0.7, c1));
      const h = plateau[i] * (1 - 0.8 * Math.max(gorge, 0.8 * tributary));
      // Horizontal strata: every wall, gorge or rim, steps at the same absolute heights.
      const strata = 0.75 * terraceValue(h, 7, 0.45) + 0.25 * h;
      return strata + 0.012 * ridged(rough, u * 13, v * 13, 3, 2);
    };
  },
};

export const TERRAIN_PRESETS: Record<TerrainPresetId, TerrainPresetDef> = {
  peaks,
  mesa,
  dunes,
  archipelago,
  canyon,
};
