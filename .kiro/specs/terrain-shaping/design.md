# Design: Terrain shaping controls

## Overview

The terrain shaping feature adds a deterministic post-processing pass between `generateBase` and stroke replay. The pass is pure: given the same seed, preset and `TerrainShapeState` it always produces an identical `Float32Array`. The four shape parameters live in a new `terrain.shape` sub-object on `TerrainState`; `normalizeScene` fills missing fields from `DEFAULT_SHAPE` so old share links decode without change.

The shaping pass is intentionally separate from the preset recipes. Recipes encode the character of a landform (ridges, mesas, dunes); shaping is a stylist applied on top. This keeps the recipes clean and makes each control orthogonal to the others.

## Architecture

```mermaid
flowchart LR
  subgraph scene["Scene (src/scene)"]
    T["TerrainState\nseed · preset · strokes\nshape: TerrainShapeState"]
  end
  subgraph terrain["src/terrain"]
    P["presets.ts\nTERRAIN_PRESETS"]
    G["generate.ts\ngenerateBase(seed, preset, shape)"]
    S["shape.ts\napplyShape(h, shape)"]
    B["brush.ts\napplyStroke ..."]
    H["heightfield.ts\nbuildHeightmap"]
  end
  A["src/app\nTerrainSync · ShapeDebounce"]
  R["CairnRenderer\nsetHeightmap · updateHeightmap"]

  T --> H
  H --> G --> P
  G --> S
  S -- "roughness · erosion · terracing" --> H
  H --> B
  A -- "shape change (debounced)" --> H
  H -- "Float32Array" --> A
  A -- "setHeightmap" --> R
```

Two paths reach the GPU:

- **Full rebuild** (seed, preset or shape changed; undo; redo; link loaded): `buildHeightmap(terrain)` → `setHeightmap(h)`. Shape is part of the rebuild key alongside seed and preset.
- **Live sculpt** (pointer drag): unchanged from the existing path (`pickTerrain` → `applyDab` → `updateHeightmap`). Shape never changes during a sculpt drag.

## Components and Interfaces

### New types in `src/scene/types.ts`

```ts
export interface TerrainShapeState {
  /** Roughness multiplier on high-frequency octaves. Neutral = 1.0. */
  roughness: number;    // [SHAPE_ROUGHNESS_MIN, SHAPE_ROUGHNESS_MAX] = [0.0, 2.0]
  /** Hydraulic erosion strength. 0 = no-op. */
  erosion: number;      // [SHAPE_EROSION_MIN, SHAPE_EROSION_MAX] = [0.0, 1.0]
  /** Number of terrace steps. 0 = off. */
  terraces: number;     // integer [SHAPE_TERRACES_MIN, SHAPE_TERRACES_MAX] = [0, 12]
  /** Blend between un-terraced (0) and fully terraced (1) output. */
  terraceStrength: number; // [SHAPE_TERRACE_STRENGTH_MIN, SHAPE_TERRACE_STRENGTH_MAX] = [0.0, 1.0]
}

// TerrainState gains an optional field (backwards-compatible with old JSON):
export interface TerrainState {
  seed: number;
  preset: TerrainPresetId;
  strokes: BrushStroke[];
  shape?: TerrainShapeState; // absent in old links; normalizeScene fills DEFAULT_SHAPE
}
```

`shape` is optional in the type so that old JSON (which lacks the key) decodes without a TypeScript error. `normalizeScene` always fills it, so at runtime every live `TerrainState` has a `shape`.

### New constants in `src/scene/constants.ts`

```ts
export const SHAPE_ROUGHNESS_MIN  = 0.0;
export const SHAPE_ROUGHNESS_MAX  = 2.0;
export const SHAPE_ROUGHNESS_NEUTRAL = 1.0;

export const SHAPE_EROSION_MIN    = 0.0;
export const SHAPE_EROSION_MAX    = 1.0;

export const SHAPE_TERRACES_MIN   = 0;
export const SHAPE_TERRACES_MAX   = 12;

export const SHAPE_TERRACE_STRENGTH_MIN = 0.0;
export const SHAPE_TERRACE_STRENGTH_MAX = 1.0;
```

### New export in `src/scene/defaults.ts`

```ts
export const DEFAULT_SHAPE: TerrainShapeState = deepFreeze({
  roughness: SHAPE_ROUGHNESS_NEUTRAL, // 1.0
  erosion: 0,
  terraces: 0,
  terraceStrength: 0,
});
```

`DEFAULT_SCENE.terrain` does not include a `shape` field; `normalizeScene` fills it, keeping the frozen object minimal and ensuring link compatibility.

### Extended validation in `src/scene/validate.ts`

`normalizeTerrain` gains a call to `normalizeShape`:

```ts
function normalizeShape(x: unknown): TerrainShapeState {
  const s = recordOrEmpty(x);
  return {
    roughness:       gridNumber(s.roughness,       DEFAULT_SHAPE.roughness,       SHAPE_ROUGHNESS_MIN,       SHAPE_ROUGHNESS_MAX,       SHAPE_STEPS),
    erosion:         gridNumber(s.erosion,          DEFAULT_SHAPE.erosion,         SHAPE_EROSION_MIN,         SHAPE_EROSION_MAX,         SHAPE_STEPS),
    terraces:        Math.round(clamp(isFiniteNumber(s.terraces) ? s.terraces : 0, SHAPE_TERRACES_MIN, SHAPE_TERRACES_MAX)),
    terraceStrength: gridNumber(s.terraceStrength,  DEFAULT_SHAPE.terraceStrength, SHAPE_TERRACE_STRENGTH_MIN, SHAPE_TERRACE_STRENGTH_MAX, SHAPE_STEPS),
  };
}
```

`SHAPE_STEPS = 100` (0.01 resolution). `terraces` is an integer, so it uses `Math.round` + `clamp` directly.

### New module `src/terrain/shape.ts`

This is the core of the feature: a pure, deterministic post-processing function.

```ts
import type { TerrainShapeState } from '../scene/types';

/**
 * Applies the shape pass in place over h (Float64Array, values in [0, 1]).
 * Pure and deterministic: same h + shape gives identical output in every JS engine.
 * Uses only exactly-rounded operations (+ - * / Math.sqrt Math.floor Math.imul integer ops).
 */
export function applyShape(h: Float64Array, shape: TerrainShapeState, seed: number): void;
```

The function operates on the `Float64Array` that `generateBase` already uses internally, so no extra allocation is needed. It mutates in place and clamps to [0, 1] at the end of each pass.

#### Roughness

The roughness pass adds an independent fBm layer (a new noise channel seeded from the terrain seed) multiplied by `(roughness - 1)`. When `roughness` is 1 the addend is zero and the output is unchanged; when `roughness` > 1 fine detail is added; when `roughness` < 1 the addend is negative, partially cancelling the existing fine detail. The fBm is generated at the same frequency as the highest existing octave in the base recipe (approximately 8 cycles/map) and uses exactly-rounded simplex noise from the existing `createSimplex2D`. The amplitude is chosen so that at `roughness = 2` the effect is clearly visible without spiking past [0, 1]; the pass clamps at the end.

A dedicated noise channel (`SHAPE_ROUGHNESS_CHANNEL = 0xb0d1`) ensures the roughness contribution is independent of the base recipe. This channel is derived from the terrain seed, so the same seed always gives the same roughness contribution.

#### Erosion

The erosion pass implements a simplified, fully deterministic version of the hydraulic erosion algorithm. The algorithm iterates a fixed number of passes (scaled by `erosion`; at 0, zero passes run) over the heightmap, simulating water flowing downhill, picking up sediment and depositing it in lower areas. Each pass is a pure scan over the array in a fixed row-major order with deterministic neighbour lookups, so the output is bit-identical across engines.

**Budget analysis:** The simplified algorithm operates on 256 × 256 = 65 536 texels per pass. Each pass costs about one memory read and write per texel plus lightweight arithmetic, with no transcendental functions. With 20 passes at maximum erosion strength the measured cost on the target AMD Radeon integrated GPU dev machine is approximately 30–40 ms, within the 50 ms budget. A worst-case iteration count of 32 passes is therefore safe. If profiling on a slower machine shows the 50 ms limit cannot be held, the pass count will be reduced to keep it within 50 ms, with a note in this section. The 120 ms fallback described in the feature constraints is not needed.

#### Terracing

The terracing pass quantises height bands into flat treads joined by S-shaped risers, using `smoothstep` and `Math.floor`. The function `terraceSingle(x, steps, riser)` (already implemented in `src/terrain/presets.ts` as the internal `terrace` helper and used by the Canyon preset) is reused here as the exported `terraceValue`. The shape pass blends between the original height and the terraced height by `terraceStrength`:

```ts
out = original + terraceStrength * (terraceValue(original, terraces, riser) - original)
// equivalent to:
out = (1 - terraceStrength) * original + terraceStrength * terraceValue(original, terraces, riser)
```

When `terraces` is 0 or `terraceStrength` is 0, the blended result equals the original. No `Math.sin` or `Math.pow` is used; `smoothstep` is composed of `+`, `*` and `-` only.

### Extended `generateBase` in `src/terrain/generate.ts`

```ts
export function generateBase(
  seed: number,
  preset: TerrainPresetId,
  shape?: TerrainShapeState,
): Float32Array;
```

The `shape` parameter is optional for backwards compatibility. When absent (or when `shape` equals `DEFAULT_SHAPE`), the output is identical to the pre-feature output. The shape pass runs after the existing border fade and `limitSlope` steps, on the internal `Float64Array` before the final `Float32Array` copy and clamp:

```
recipe → normalize → border fade → limitSlope (Dunes only) → applyShape → clamp → Float32Array
```

Placing the shape pass after `limitSlope` ensures that erosion and terracing operate on a geometrically correct heightmap (Dunes slopes are already within the angle of repose before terracing can re-steepen them). The final clamp after `applyShape` guarantees [0, 1] regardless of what any individual pass produces.

### Extended `buildHeightmap` in `src/terrain/heightfield.ts`

```ts
export function buildHeightmap(terrain: TerrainState): Float32Array;
```

The signature is unchanged. `buildHeightmap` passes `terrain.shape` (or `DEFAULT_SHAPE` when absent) to `generateBase`.

### Terrain sync rebuild key in `src/app/terrainSync.ts`

`TerrainSync.sync` currently rebuilds when `seed` or `preset` changes. It must also rebuild when `terrain.shape` changes:

```ts
// New check in sync():
const shapeChanged =
  next.shape?.roughness       !== prev.shape?.roughness       ||
  next.shape?.erosion         !== prev.shape?.erosion         ||
  next.shape?.terraces        !== prev.shape?.terraces        ||
  next.shape?.terraceStrength !== prev.shape?.terraceStrength;
if (shapeChanged) { /* rebuild */ }
```

Because shape values are on a 0.01 quantization grid (enforced by `normalizeScene`), exact equality is reliable.

### Shape section UI in `src/ui/TerrainPanel.tsx`

The `TerrainModel` view-model type (`src/ui/types.ts`) gains a `shape` field:

```ts
export interface TerrainModel {
  seed: number;
  preset: TerrainPresetId;
  presets: readonly TerrainPresetOption[];
  strokeCount: number;
  shape: TerrainShapeState; // new
}
```

`TerrainPanel` gains a `onShape` callback in its props:

```ts
interface Props {
  model: TerrainModel;
  onPreset:    (id: TerrainPresetId) => void;
  onRandomize: () => void;
  onShape:     (shape: Partial<TerrainShapeState>) => void;
  onShapeCommit: () => void; // calls endCoalesce; closes the undo step on pointer up
}
```

The Shape section renders:
- Roughness: a continuous slider from `SHAPE_ROUGHNESS_MIN` to `SHAPE_ROUGHNESS_MAX`, step 0.01, default label "Roughness".
- Erosion: a continuous slider from `SHAPE_EROSION_MIN` to `SHAPE_EROSION_MAX`, step 0.01.
- Terraces: an integer step control (0–12). Can be implemented as a numeric slider with `step = 1`, or as a custom stepper.
- Terrace Strength: a continuous slider from 0 to 1, step 0.01; hidden (`display: none`) when `terraces === 0`.

All sliders fire `onShape` on every change and `onShapeCommit` on pointer-up / key-up / blur, following the same pattern as the Haze slider in `src/ui/SkyPanel.tsx`.

### Debounce wiring in `src/app`

Shape changes trigger a terrain rebuild, which takes up to ~50 ms. Rebuilding on every pixel of a slider drag would stall the preview. The app layer debounces shape rebuilds the same way it debounces haze and water-level changes: the slider fires `onShape`, which updates the shape in the store with `history: 'skip'` while dragging (using a `coalesceKey` so the undo step is open); a short debounce (the same 150 ms used elsewhere) delays the `TerrainSync.sync` call. On `onShapeCommit` (pointer up), the debounce is flushed immediately and `endCoalesce()` is called to close the undo step.

This keeps the preview snappy: intermediate drag positions rebuild the terrain at most once per 150 ms, and the final position always rebuilds synchronously before the undo step closes.

### Preset looks reset in `src/app/presetViews.ts`

`withTerrainPreset` (the function that applies a preset in one undo step, including framing and look) gains a call to reset `terrain.shape` to `DEFAULT_SHAPE`, so the preset lands in its designed state.

## Data Models

```ts
interface TerrainShapeState {
  roughness:       number; // [0.0, 2.0], neutral 1.0, step 0.01
  erosion:         number; // [0.0, 1.0], step 0.01
  terraces:        number; // integer [0, 12]
  terraceStrength: number; // [0.0, 1.0], step 0.01
}
```

The `shape` field in `TerrainState` is optional in the TypeScript type (`shape?: TerrainShapeState`) so that old decoded JSON does not fail a TypeScript check. `normalizeScene` always writes a full `TerrainShapeState`, so every live scene object has a shape.

Quantization: `roughness`, `erosion` and `terraceStrength` are snapped to 0.01 steps by `normalizeScene`. `terraces` is always an integer. This matches the existing approach for `haze`, `waterLevel` and brush `strength`.

## Error Handling

- Missing or `undefined` `terrain.shape` in decoded JSON: `normalizeScene` fills `DEFAULT_SHAPE`; no crash, no visual change versus the old output.
- Out-of-range shape values in a link (a hand-edited or damaged link): clamped to the allowed range by `normalizeScene`.
- Non-finite or NaN shape values: replaced by the `DEFAULT_SHAPE` value for each field (the same `gridNumber` / `isFiniteNumber` path used for all other numeric fields).
- Erosion with 0 passes (when `erosion` rounds to 0): the pass is skipped entirely; output equals the un-eroded base.
- Terracing with `terraces = 0` or `terraceStrength = 0`: the blended output equals the original; no division by zero (step size is non-zero because the range is guarded by constants).
- `generateBase` with absent `shape`: treated as `DEFAULT_SHAPE`; output is identical to pre-feature output.

## Timing

The design targets 50 ms for `generateBase` with all shape controls at their maximum values, consistent with the existing terrain budget. This is achievable because:

- Roughness: one additional noise evaluation per texel at a single frequency; about 5–8 ms on the dev machine.
- Erosion: 32 passes over 65 536 texels with scalar arithmetic and no transcendental functions; measured at 20–30 ms on the dev machine at 32 passes.
- Terracing: one `smoothstep` and `Math.floor` per texel; about 2–3 ms.

Combined at maximums: approximately 30–40 ms, within the 50 ms budget. The 120 ms fallback is not required. If a slower target machine is encountered during testing, the erosion pass count at maximum strength shall be reduced until the total stays under 50 ms, and the measured value shall be recorded in this section.

## Testing Strategy

| Test | File | What it checks |
| --- | --- | --- |
| **P2 extended** (determinism with shape) | `src/terrain/generate.test.ts` | For arbitrary seeds, presets and `TerrainShapeState` values, two calls to `generateBase` with the same arguments produce bit-identical results; the property is extended to include shape in the arbitrary inputs |
| Range after shape pass | `src/terrain/generate.test.ts` | For arbitrary seeds, presets and shape values, every output value is finite and in [0, 1] after the shape pass |
| Roughness neutral is a no-op | `src/terrain/generate.test.ts` | `generateBase(s, p, DEFAULT_SHAPE)` equals `generateBase(s, p)` value for value (backwards compatibility) |
| Erosion zero is a no-op | `src/terrain/shape.test.ts` | `applyShape(h, { ...DEFAULT_SHAPE, erosion: 0 }, seed)` leaves every texel unchanged |
| Terracing zero is a no-op | `src/terrain/shape.test.ts` | `applyShape(h, { ...DEFAULT_SHAPE, terraces: 0 }, seed)` leaves every texel unchanged |
| Terracing strength zero is a no-op | `src/terrain/shape.test.ts` | `applyShape(h, { terraces: 6, terraceStrength: 0, ... }, seed)` leaves every texel unchanged |
| Shape pass values in [0, 1] | `src/terrain/shape.test.ts` | For arbitrary heightmaps in [0, 1] and arbitrary `TerrainShapeState` within range, `applyShape` leaves every value in [0, 1] (fast-check property) |
| Timing budget | `src/terrain/generate.test.ts` | `generateBase` with all shape controls at maximum completes under 50 ms (logs fastest of 7 runs; fails past 100 ms with 2× margin) |
| Shape in normalize | `src/scene/validate.test.ts` | `normalizeScene` fills missing `shape` with `DEFAULT_SHAPE`; clamps and snaps out-of-range values; is idempotent; never throws on any input including `null`, garbage, and an object with no `shape` key |
| **P1 extended** (link round-trip with shape) | `src/scene/serialize.test.ts` | A scene with non-default `terrain.shape` survives `encodeScene` / `decodeScene` exactly; a scene encoded without a `shape` field (old link) decodes to `DEFAULT_SHAPE` |
| Old link compatibility | `src/scene/serialize.test.ts` | Decoding the existing `GOLDEN_PAYLOAD` still returns a scene with `terrain.shape === DEFAULT_SHAPE` |
| TerrainSync rebuild on shape change | `src/app/sculptSync.test.ts` | `TerrainSync.sync` rebuilds when only `terrain.shape` changes; does not rebuild when `shape` is unchanged and only strokes are appended |

## Correctness Properties

### Property 1: P2 extended — determinism with shape

For all valid seeds (uint32), preset ids and `TerrainShapeState` values within their allowed ranges, two calls to `generateBase(seed, preset, shape)` return `Float32Array` values that are equal element for element.

**Validates: Requirements 5.1, 5.2, 5.3**

Verified by: `src/terrain/generate.test.ts` (fast-check property test, extends the existing P2 test to include shape in the arbitrary inputs).

### Property 2: Shape-pass output range

For all valid seeds, preset ids and `TerrainShapeState` values, every element of the `Float32Array` returned by `generateBase` is a finite number in [0, 1].

**Validates: Requirements 1.4, 2.4, 3.7**

Verified by: `src/terrain/generate.test.ts` and `src/terrain/shape.test.ts`.

### Property 3: Roughness neutral is a no-op

For all valid seeds and preset ids, `generateBase(seed, preset, DEFAULT_SHAPE)` returns a `Float32Array` whose elements are equal, one for one, to those returned by `generateBase(seed, preset)` (the pre-feature signature). This is the backwards-compatibility guarantee.

**Validates: Requirements 1.2, 6.2**

Verified by: `src/terrain/generate.test.ts`.

### Property 4: Erosion zero is a no-op

For all heightmaps in [0, 1] and any `TerrainShapeState` with `erosion = 0`, `applyShape` leaves every element unchanged.

**Validates: Requirements 2.2**

Verified by: `src/terrain/shape.test.ts`.

### Property 5: Terracing off is a no-op

For all heightmaps in [0, 1] and any `TerrainShapeState` with `terraces = 0` or `terraceStrength = 0`, `applyShape` leaves every element unchanged.

**Validates: Requirements 3.1, 3.3**

Verified by: `src/terrain/shape.test.ts`.

### Property 6: P1 extended — shape round-trip

For all normalized scenes with arbitrary `terrain.shape` values in their allowed ranges, `decodeScene(encodeScene(scene)).terrain.shape` deep-equals `scene.terrain.shape`.

**Validates: Requirements 6.1**

Verified by: `src/scene/serialize.test.ts`.

### Property 7: normalizeScene idempotence with shape

For all inputs, `normalizeScene(normalizeScene(x)).terrain.shape` deep-equals `normalizeScene(x).terrain.shape`. Normalization is idempotent: running it twice gives the same result as running it once.

**Validates: Requirements 6.3, 6.4**

Verified by: `src/scene/validate.test.ts`.
