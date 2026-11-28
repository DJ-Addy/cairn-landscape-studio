# Design: Terrain generator and sculpt brush

## Overview

`src/terrain/` is a pure TypeScript module with no DOM and no WebGL. It turns a `TerrainState` (seed, preset, strokes) into a 256 x 256 `Float32Array`, applies brush dabs in place, and intersects camera rays with the heightfield for brush placement. Purity is what makes P2 and P3 testable in Node and what lets a phone rebuild a shared terrain from a few bytes.

## Architecture

```mermaid
flowchart LR
  subgraph scene["Scene (src/scene)"]
    T["TerrainState<br/>seed · preset · strokes"]
  end
  subgraph terrain["src/terrain"]
    P["presets.ts<br/>TERRAIN_PRESETS"]
    G["generate.ts<br/>generateBase"]
    B["brush.ts<br/>applyDab · applyStroke"]
    H["heightfield.ts<br/>buildHeightmap · sampleHeight"]
    K["pick.ts<br/>pickTerrain"]
    N["noise.ts · prng.ts · kit.ts<br/>seeded simplex, fBm, warps"]
  end
  R["CairnRenderer<br/>setHeightmap · updateHeightmap"]
  A["src/app<br/>pointer events"]

  T --> H
  H --> G --> P
  G --> N
  H --> B
  A -- "ray from screenRay" --> K
  K -- "texel under cursor" --> A
  A -- "dab on the live map" --> B
  B -- "DirtyRect" --> A
  A -- "patch upload" --> R
  H -- "full rebuild" --> R
```

Two paths reach the GPU:

- **Rebuild** (seed or preset changed, undo, redo, link loaded): `buildHeightmap(terrain)` → `setHeightmap(h)`.
- **Live sculpt** (pointer drag): `pickTerrain` → `applyDab` on the app's live map → `updateHeightmap(h, rect)` → preview this frame. On pointer up the app appends the recorded stroke with `updateScene` and marks it as already applied, so it is not rebuilt.

## Components and Interfaces

```ts
// presets.ts
export interface TerrainPresetDef { id: TerrainPresetId; label: string; description: string; /* noise recipe */ }
export const TERRAIN_PRESETS: Record<TerrainPresetId, TerrainPresetDef>;

// generate.ts: pure and deterministic, no Math.random, no globals
export function generateBase(seed: number, preset: TerrainPresetId): Float32Array;

// brush.ts: mutates h in place; every value stays in [0, 1]
export function applyDab(h: Float32Array, mode: BrushMode, cx: number, cy: number, radius: number, strength: number): DirtyRect;
export function applyStroke(h: Float32Array, stroke: BrushStroke): DirtyRect | null;
export function dabSpacing(radius: number): number;
export function unionRect(a: DirtyRect | null, b: DirtyRect | null): DirtyRect | null;

// heightfield.ts
export function buildHeightmap(terrain: TerrainState): Float32Array;
export function sampleHeight(h: Float32Array, u: number, v: number): number;
export function randomSeed(): number; // UI only

// pick.ts
export interface TerrainHit { u: number; v: number; texelX: number; texelY: number; position: Vec3 }
export function pickTerrain(h: Float32Array, origin: Vec3, dir: Vec3): TerrainHit | null;
```

`index.ts` re-exports all of the above. The app and the renderer import only from the index.

### Generation

- **Randomness.** `prng.ts` provides `mulberry32` and seed derivation with integer ops only. `noise.ts` builds seeded 2D simplex noise and fractal sums (fBm, ridged multifractal, domain warp) from exactly-rounded operations (`+ - * /`, `Math.sqrt`, `Math.floor`, `Math.imul`). No `Math.sin`, `Math.exp` or `Math.pow`, whose last bit may differ between engines.
- **Recipes.** Each preset is a recipe over a `NoiseKit` (independent noise channels per seed, plus cheap low-resolution fields for slow inputs such as warps). For example: ridged peaks with a radial falloff for `peaks`; terraced plateaus for `mesa`; anisotropic ridges along a seeded wind direction for `dunes`; a sea-level cut with island masks for `archipelago`; a warped river channel carved into a plateau for `canyon`.
- **Normalization.** Each recipe ends by remapping into [0, 1] and clamping, so the range holds even for extreme seeds.

### Brush

- **Falloff.** A smooth radial kernel, 1 at the centre and 0 at `radius`, so strokes have no visible rim.
- **Raise and lower.** `h += ±strength · k · falloff`, then clamp to [0, 1]; `k` scales strength so one drag at full strength makes a clear change without spiking.
- **Smooth.** Blend each texel towards the 3 x 3 average of a snapshot of the dab's region, weighted by falloff and strength, so the result does not depend on the order texels are visited.
- **Clipping.** The dab's bounding box is intersected with [0, 256)² before the loop; the returned `DirtyRect` is that clipped box.
- **Spacing.** While dragging, the app records a new dab only when the pointer has moved at least `dabSpacing(radius)` texels from the last recorded dab, so live sculpting and replay apply identical dabs.

### Picking

`pickTerrain` marches the ray against the terrain's bounding box (x, z in [-1, 1], y in [0, `HEIGHT_SCALE`]), steps in texel-sized increments using `sampleHeight`, and refines the crossing by bisection. It uses the same camera conventions as the shader (`cameraBasis`, `screenRay` in `src/scene/math.ts`).

## Data Models

```ts
interface TerrainState { seed: number; preset: TerrainPresetId; strokes: BrushStroke[] }
interface BrushStroke  { mode: BrushMode; radius: number; strength: number; points: number[] } // [x0, y0, x1, y1, ...]
interface DirtyRect    { x0: number; y0: number; x1: number; y1: number }                     // inclusive min, exclusive max
```

- Heightmap: `Float32Array(256 * 256)`, index `y * 256 + x`, x along world +x, y along world +z, values in [0, 1], world height `h · HEIGHT_SCALE` (0.42).
- Strokes are quantized by `normalizeScene`: integer points and radius, strength to 0.01, at most 60 000 points in total.

## Error Handling

- Non-integer, negative or non-finite seeds are coerced with `toSeed` (NaN and Infinity become 0); generation never throws.
- Unknown preset ids cannot reach `generateBase`: `normalizeScene` replaces them with the default preset.
- Dabs with centres outside the map are clipped; a dab entirely outside returns an empty rect and changes nothing.
- `pickTerrain` returns `null` for rays that miss, including rays parallel to the ground and rays starting below the surface.

## Testing Strategy

| Test | File | What it checks |
| --- | --- | --- |
| **P2** determinism | `src/terrain/generate.test.ts` | For arbitrary seeds (uint32) and every preset, two calls to `generateBase` are equal value for value; also equal after generating other presets in between |
| Range | `src/terrain/generate.test.ts` | Every value is finite and in [0, 1] for arbitrary seeds and presets |
| **P3** brush bounds | `src/terrain/brush.test.ts` | For arbitrary heightmaps in [0, 1] and arbitrary strokes (mode, radius in range, strength in range, points anywhere including off-map), every value stays in [0, 1] |
| Dirty rects | `src/terrain/brush.test.ts` | Every changed texel lies inside the returned rect; the rect lies inside the map |
| Replay | `src/terrain/heightfield.test.ts` | Applying dabs one by one equals `applyStroke` of the recorded stroke, and `buildHeightmap` equals base + strokes |
| Picking | `src/terrain/pick.test.ts` | A ray aimed at a known texel from several camera angles hits within one texel of it; rays into the sky return `null` |
| Budget | timing check in a test or `vite-node` script | `generateBase` under 50 ms for each preset on the dev machine |

P2 runs with a modest `numRuns`, because each run generates a full 256² map.
