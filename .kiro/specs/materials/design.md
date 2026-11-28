# Design: Materials and water

## Overview

`src/materials/` holds two things: a data table, `MATERIALS`, describing five materials as four layers plus blend thresholds and procedural "look" parameters; and `blendWeights`, a pure CPU mirror of the GLSL blend. The shader does the real work per pixel; the TypeScript mirror exists so the blend can be property-tested (P4) and reasoned about in Node. Water is a horizontal plane handled inside the same ray marcher: one reflected ray, Fresnel, and haze.

## Architecture

```mermaid
flowchart LR
  M["MATERIALS<br/>(src/materials/materials.ts)"] -- "layers, blend bands, look" --> R["CairnRenderer<br/>uniforms"]
  M -- "sphere swatch" --> UI["Material spheres<br/>(src/ui)"]
  BW["blendWeights<br/>(src/materials/blend.ts)"] -. "line-for-line mirror" .- GL["GLSL blend<br/>(src/render/shaders)"]
  T["blend.test.ts<br/>P4"] --> BW
  R --> GL
  W["Scene.water<br/>enabled · level"] --> R
  R --> WS["Water shading<br/>reflect · Fresnel · haze"]
```

## Components and Interfaces

```ts
// src/materials/materials.ts
export interface MaterialLayer { color: RGB; alt: RGB; spec: number; gloss: number }
export interface MaterialBlend { shore: [number, number]; peak: [number, number]; cliff: [number, number] }
export interface MaterialDef {
  id: MaterialId; label: string; description: string;
  swatch: string;                                  // CSS background that reads as a shaded sphere
  layers: [MaterialLayer, MaterialLayer, MaterialLayer, MaterialLayer]; // shore, mid, high, cliff
  blend: MaterialBlend;
  look: MaterialLook;                              // strata, speckle, breakup, snow, sheen, wobble, bump
}
export const MATERIALS: Record<MaterialId, MaterialDef>;

// src/materials/blend.ts: CPU mirror of the GLSL blend, line for line
export function blendWeights(height: number, slope: number, id: MaterialId): [number, number, number, number];
```

### Blend

Weights are built so they sum to 1 by construction, with a guarded `band` in place of raw `smoothstep` (GLSL leaves `smoothstep` undefined when the edges are equal or inverted; `band` floors the width):

```text
h, s = clean01(height), clean01(slope)        // clamp to [0, 1], NaN → 0
up   = band(shore.lo, shore.hi, h)            // shore → mid
top  = band(peak.lo,  peak.hi,  h)            // mid → high
c    = band(cliff.lo, cliff.hi, s)            // any → cliff
w    = [(1-c)(1-up), (1-c)·up·(1-top), (1-c)·up·top, c] / sum
```

Every factor is in [0, 1], so every weight is non-negative, and the four expand to exactly 1; the division by the sum only removes rounding error. The GLSL `blendWeights` in `src/render/shaders/material.glsl` is the same code line for line. The "look" parameters (strata, speckle, snow …) perturb colour and the shading normal after the blend; they never change the weights, which keeps P4 meaningful for what the user sees.

### Material spheres

Swatches are CSS radial gradients built from the layer colours, designed for a round element so they read as lit spheres in the material picker. Selecting one calls `onMaterial(id)`; the app records one undo step.

### Water

- The plane sits at world `y = level · HEIGHT_SCALE` across the whole terrain when `water.enabled`.
- Primary ray: intersect the plane analytically and compare with the terrain hit distance; the nearer wins.
- On a water hit: reflect the ray about the (slightly perturbed) normal and march it once against the terrain, else shade the sky; mix with a deep-water colour by Schlick's Fresnel; apply haze by the total distance.
- The shoreline is where terrain height crosses the level; a thin wet-sand band from the shore layer may soften it.
- Preview and final use the same code; the preview gives the reflected march a smaller step budget.

## Data Models

```ts
interface MaterialState { id: MaterialId }              // 'alpine' | 'sandstone' | 'basalt' | 'tundra' | 'moonstone'
interface WaterState    { enabled: boolean; level: number } // level in [0, 1]
```

## Error Handling

- `blendWeights` clamps its inputs, so NaN-free finite inputs always give valid weights; equal or inverted thresholds fall back to a hard step through the guarded ramp instead of dividing by zero.
- Unknown material ids and out-of-range levels are fixed by `normalizeScene` before they reach the renderer.
- Water planes at level 0 or 1 are valid (a dry map, a flooded map) and must not produce artefacts at the map edges.

## Testing Strategy

| Test | File | What it checks |
| --- | --- | --- |
| **P4** blend weights | `src/materials/blend.test.ts` | For arbitrary doubles for height and slope (including out of range) and every material, four weights each ≥ 0 that sum to 1 within ±1e-6 |
| Band behaviour | `src/materials/blend.test.ts` | Low flat ground is mostly shore, high flat ground mostly high, vertical faces mostly cliff, for every material |
| Material table | `src/materials/materials.test.ts` | Five materials, every id defined, colours finite and in range, thresholds ordered |
| GLSL mirror | review rule in `.kiro/steering/shaders.md` | `blend.ts` and the GLSL blend change together; P4 runs on every save of `src/materials/` via the property-tests hook |
| Look | smoke-test screenshots | Each material on the default scene, water on and off, reflections visible in the final render |
