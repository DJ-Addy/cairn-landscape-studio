# Design: Atmosphere

## Overview

The Atmosphere feature is data plus two pairs of controls. `src/sky/presets.ts` gains suggested `AtmosphereState` values on each `SkyPresetDef`; `src/scene/types.ts` gains an `atmosphere` sub-object on `SkyState`; and `src/render/uniforms.ts` turns the new fields into two new uniforms — `uClouds` and `uFogAtm` — that the existing shared fragment shader reads to modulate the cloud deck coverage and add height-based ground fog. The UI adds a four-slider Atmosphere section to the Sky & Light panel; each slider writes through `updateScene` → scene store → `CairnRenderer.setScene` → shader uniforms, exactly as the existing haze slider does.

## Architecture

```mermaid
flowchart LR
  AC["Atmosphere sliders<br/>(Coverage, Altitude,<br/>Fog Density, Fog Height)<br/>src/ui/SkyPanel.tsx"] -- "onAtmosphere(a)" --> APP["src/app"]
  SP["Sky preset tiles<br/>(src/ui)"] -- "onSkyPreset(id)" --> APP
  APP -- "updateScene(..., coalesceKey)" --> STORE["Scene store<br/>sky.atmosphere: AtmosphereState"]
  STORE --> R["CairnRenderer.setScene"]
  PRESETS["SKY_PRESETS<br/>src/sky/presets.ts"] --> R
  R -- "buildSceneUniforms" --> U["src/render/uniforms.ts"]
  U -- "uClouds: vec4\nuFogAtm: vec3" --> SHADER["Fragment shader\nsky.glsl / shade.glsl"]
```

Picking a sky preset calls `updateScene` once, writing `sky.preset`, `sky.sun`, `sky.haze` and `sky.atmosphere` together as one undo step, exactly as the existing preset path does for `sun` and `haze`.

## Components and Interfaces

### Scene model

`src/scene/types.ts` gains a new `AtmosphereState` interface and a new `atmosphere` field on `SkyState`:

```ts
export interface AtmosphereState {
  clouds: {
    /** Fraction of the sky covered by the cloud deck, in [CLOUD_COVERAGE_MIN, CLOUD_COVERAGE_MAX]. */
    coverage: number;
    /** Cloud deck base height in heightmap units, in [CLOUD_ALTITUDE_MIN, CLOUD_ALTITUDE_MAX]. */
    altitude: number;
  };
  fog: {
    /** Ground fog opacity, in [FOG_DENSITY_MIN, FOG_DENSITY_MAX]. */
    density: number;
    /** World height up to which fog is concentrated, in heightmap units, in [FOG_HEIGHT_MIN, FOG_HEIGHT_MAX]. */
    height: number;
  };
}

// Extended SkyState (replace the existing definition):
export interface SkyState {
  preset: SkyPresetId;
  sun: SunState;
  haze: number;
  atmosphere: AtmosphereState;
}
```

`src/scene/defaults.ts` sets the default atmosphere to `{ clouds: { coverage: 0, altitude: 0.5 }, fog: { density: 0, height: 0.3 } }`, matching the `clear` preset's suggested values so `DEFAULT_SCENE` is unchanged in visual output.

### Constants

`src/scene/constants.ts` gains eight new range constants:

```ts
export const CLOUD_COVERAGE_MIN = 0;
export const CLOUD_COVERAGE_MAX = 1;
export const CLOUD_ALTITUDE_MIN = 0;
export const CLOUD_ALTITUDE_MAX = 1;
export const FOG_DENSITY_MIN = 0;
export const FOG_DENSITY_MAX = 1;
export const FOG_HEIGHT_MIN = 0;
export const FOG_HEIGHT_MAX = 1;
```

All four fields use `UNIT_STEPS = 1000` (0.001 precision) in `normalizeScene`, matching haze and water level.

### `normalizeScene` extension

`src/scene/validate.ts` extends `normalizeSky` to read the `atmosphere` sub-object using the same `gridNumber` helper used for haze. The new block, inside `normalizeSky`, reads:

```ts
const atm = recordOrEmpty(s.atmosphere);
const clouds = recordOrEmpty(atm.clouds);
const fog = recordOrEmpty(atm.fog);
const da = DEFAULT_SCENE.sky.atmosphere;

atmosphere: {
  clouds: {
    coverage: gridNumber(clouds.coverage, da.clouds.coverage, CLOUD_COVERAGE_MIN, CLOUD_COVERAGE_MAX, UNIT_STEPS),
    altitude:  gridNumber(clouds.altitude,  da.clouds.altitude,  CLOUD_ALTITUDE_MIN,  CLOUD_ALTITUDE_MAX,  UNIT_STEPS),
  },
  fog: {
    density: gridNumber(fog.density, da.fog.density, FOG_DENSITY_MIN, FOG_DENSITY_MAX, UNIT_STEPS),
    height:  gridNumber(fog.height,  da.fog.height,  FOG_HEIGHT_MIN,  FOG_HEIGHT_MAX,  UNIT_STEPS),
  },
},
```

Default fill values when a sub-field is absent or non-finite: `coverage=0`, `altitude=0.5`, `density=0`, `height=0.3`.

### Sky preset extension

`src/sky/presets.ts` widens `SkyPresetDef.suggested` so it carries an `atmosphere` field alongside `sun` and `haze`:

```ts
suggested: {
  sun: SunState;
  haze: number;
  atmosphere: AtmosphereState;
};
```

Concrete suggested values for each preset:

| Preset | coverage | altitude | density | height | Rationale |
| --- | --- | --- | --- | --- | --- |
| `clear` | 0 | 0.5 | 0 | 0.3 | Clear day — no clouds, no fog |
| `dusk` | 0.3 | 0.4 | 0.2 | 0.25 | Scattered clouds low on the horizon; light valley mist |
| `storm` | 0.9 | 0.3 | 0.4 | 0.35 | Near-total overcast; heavy ground fog fills valleys |
| `bloodMoon` | 0.15 | 0.6 | 0 | 0.3 | Thin high cloud; no fog (the night air is still) |

When the user picks a preset, `src/app/skySun.ts` (the same path that already applies `sun` and `haze`) writes `sky.atmosphere` from `preset.suggested.atmosphere` in the same `updateScene` call, keeping the undo step atomic.

After a preset is applied the user may move any slider freely without leaving the preset id, which is not changed by slider adjustments.

### Shader uniforms

`src/render/uniforms.ts` adds two new uniforms to `SceneUniforms` and to `buildSceneUniforms`:

**`uClouds: [number, number, number, number]` (vec4)**
- `x` = `sky.atmosphere.clouds.coverage` (0–1, passed through directly)
- `y` = `sky.atmosphere.clouds.altitude × HEIGHT_SCALE` (heightmap units → world y)
- `z`, `w` = 0 (reserved)

The existing `uCloud` uniform (cover, softness, scale, stretch) continues to carry the preset's fixed cloud character. `uClouds.x` acts as a user-facing multiplier on `uCloud.x` inside the shader so the preset's softness, scale and stretch still govern the cloud texture's character.

**`uFogAtm: [number, number, number]` (vec3)**
- `x` = `sky.atmosphere.fog.density` (0–1)
- `y` = `sky.atmosphere.fog.height × HEIGHT_SCALE` (heightmap units → world y)
- `z` = 0 (reserved)

The name `uFogAtm` avoids colliding with the existing `uFog` uniform, which carries the haze density and scale height used in `hazeAmount` and `skyColor` in `sky.glsl`.

Both uniforms are added to the uniform name table in `applySceneUniforms` via `gl.uniform4fv(p.loc('uClouds'), u.clouds)` and `gl.uniform3fv(p.loc('uFogAtm'), u.fogAtm)`, and declared in `common.glsl` alongside the existing sky uniforms.

### Shader implementation

**Cloud deck** (`src/render/shaders/sky.glsl`):

Inside `cloudLayer`, the coverage threshold calculation currently uses `uCloud.x` directly. With the new uniform, the effective coverage used for the threshold becomes `uCloud.x × uClouds.x` (clamped to [0, 1]). When `uClouds.x` is 0, this product is 0 and the threshold condition (`uCloud.x <= 0.0` guard at the top of `cloudLayer`) exits immediately — no noise samples, no cloud colour, no alpha. The cloud deck altitude `uClouds.y` replaces the implicit constant used for the cloud plane projection: rays are projected onto a horizontal slab at world y = `uClouds.y` rather than a fixed height. The projection point is `rd.xz / (rd.y + 0.1) × uCloud.z` unchanged; only the slab height matters for the user-visible altitude. Because the altitude uniform is in world units, it integrates naturally with the existing `HEIGHT_SCALE`-based world.

Cloud shadows on the terrain: when `uClouds.x > 0.0` and terrain is being shaded in `shade.glsl`, a cheap vertical lookup evaluates the cloud coverage at the terrain hit point's projected sky position. In the preview (`FINAL == 0`) this is a single sample with no soft shadow ray, adding negligible cost. In the final render (`FINAL == 1`), `softShadow` already runs for sunlight; the cloud shadow is a second scalar multiplier computed from one `cloudLayer` evaluation looking straight up from the hit point, blended onto the shadow term. The shadow step budget comes from `uSteps.y` and is not increased — the cloud shadow uses one of the existing bisection passes. This keeps the final render within the 20 s budget.

**Ground fog** (`src/render/shaders/sky.glsl` and `src/render/shaders/shade.glsl`):

A new function `groundFogAmount(worldY)` computes a height-based extinction factor: `uFogAtm.x × exp(-max(0.0, worldY - uFogAtm.y) × FOG_DECAY)`, where `FOG_DECAY` is a constant (~8.0) tuned so that at `fog.height = 0.3` and `density = 1.0` the fog fills the bottom quarter of the terrain's height range and is invisible above mid-slope. When `uFogAtm.x` is 0 the factor is 0 everywhere and the entire expression evaluates to 0 — no cost to the branch, no regression.

The fog is applied in two places:
1. In `shade.glsl`'s `shadeGround`, after `lightSurface`, the terrain colour is blended towards `uHazeColor` by `groundFogAmount(p.y)` before `applyHaze` runs. This keeps the haze and fog as independent, additive layers.
2. In `sky.glsl`'s `applyHaze`, the fog contribution along the ray is integrated the same way as haze but using the new density and scale height, so distant terrain seen through fog accumulates the effect correctly.

**Zero-cost guarantee at default values**: both `uClouds.x == 0.0` (the cloud early-exit guard) and `uFogAtm.x == 0.0` (multiplication by zero) are tested before any noise or blending work. A scene with `coverage=0` and `density=0` — which includes all existing scenes opened from links that predate this feature, whose `atmosphere` fields are filled with defaults by `normalizeScene` — executes no new shader work and produces bit-for-bit identical output to the unmodified shader for the same scene.

### UI section

The Atmosphere controls live in a new collapsible "Atmosphere" section at the bottom of the Sky & Light panel, below the Haze slider, in `src/ui/SkyPanel.tsx` (or its equivalent component file). The section contains four sliders rendered by the existing shared slider component:

| Label | Field written | `coalesceKey` |
| --- | --- | --- |
| Coverage | `sky.atmosphere.clouds.coverage` | `'atm-coverage'` |
| Altitude | `sky.atmosphere.clouds.altitude` | `'atm-altitude'` |
| Fog Density | `sky.atmosphere.fog.density` | `'atm-fog-density'` |
| Fog Height | `sky.atmosphere.fog.height` | `'atm-fog-height'` |

Each slider calls `endCoalesce()` on pointer up, `change` and blur, so each distinct drag is one undo step. At the 760 px height tier (the existing tightening tier from app-shell spec R2.2), the four sliders use the same compact height as the haze slider does at that tier. The phone viewer (`src/ui/useMediaQuery.ts`: coarse pointer at ≤ 940 px wide or ≤ 500 px tall) hides the Atmosphere section and includes "Coverage, Altitude, Fog Density and Fog Height" in the existing "editing needs a wider screen" notice.

Each slider's tooltip includes its current value and shortcut (or "no shortcut" for sliders without one), and the value is exposed via `aria-valuenow` / `aria-valuetext` for assistive technology, following the same pattern as the haze slider.

### App wiring

`src/app/skySun.ts` (the existing module that handles preset application) is extended: when `withSkyPreset(id)` builds the new scene, it reads `SKY_PRESETS[id].suggested.atmosphere` and writes `sky.atmosphere` in the same `updateScene` call. No additional module is needed.

`src/app/urlSync.ts` requires no change: `atmosphere` is a sub-field of `sky`, which is already serialized by `encodeScene`.

## Data Models

```ts
// src/scene/types.ts

export interface AtmosphereState {
  clouds: { coverage: number; altitude: number };
  fog: { density: number; height: number };
}

export interface SkyState {
  preset: SkyPresetId;
  sun: SunState;
  haze: number;
  atmosphere: AtmosphereState; // new
}

// src/scene/constants.ts (new additions)

export const CLOUD_COVERAGE_MIN = 0;
export const CLOUD_COVERAGE_MAX = 1;
export const CLOUD_ALTITUDE_MIN = 0;
export const CLOUD_ALTITUDE_MAX = 1;
export const FOG_DENSITY_MIN    = 0;
export const FOG_DENSITY_MAX    = 1;
export const FOG_HEIGHT_MIN     = 0;
export const FOG_HEIGHT_MAX     = 1;

// src/sky/presets.ts (extended SkyPresetDef.suggested)

suggested: {
  sun: SunState;
  haze: number;
  atmosphere: AtmosphereState;
};

// src/render/uniforms.ts (new fields in SceneUniforms)

clouds: [number, number, number, number]; // uClouds: x=coverage, y=altitudeWorld, z=0, w=0
fogAtm: [number, number, number];         // uFogAtm: x=density, y=heightWorld, z=0
```

Quantization: all four atmosphere fields use `UNIT_STEPS = 1000` (0.001) in `normalizeScene`, giving three decimal places of precision — matching haze and water level. This keeps links compact and normalization idempotent.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Normalization fills missing atmosphere fields with defaults

*For any* input object whose `sky.atmosphere` field is absent, partially absent, or contains non-finite values, `normalizeScene` SHALL return a scene whose `sky.atmosphere` fields are all in their defined ranges and equal to the declared defaults where inputs were absent.

**Validates: Requirements 5.2, 5.7, 7.2**

### Property 2: Normalization clamps out-of-range atmosphere values

*For any* input with `clouds.coverage`, `clouds.altitude`, `fog.density`, or `fog.height` outside their defined ranges, `normalizeScene` SHALL return a scene where each value is clamped to `[MIN, MAX]`.

**Validates: Requirements 5.3, 7.2**

### Property 3: Normalization is idempotent for atmosphere

*For any* input, `normalizeScene(normalizeScene(input)).sky.atmosphere` deep-equals `normalizeScene(input).sky.atmosphere`.

**Validates: Requirements 5.4**

### Property 4: Link round-trip preserves non-default atmosphere values (P1 extension)

*For any* normalized scene with `sky.atmosphere` values that differ from the defaults, `decodeScene(encodeScene(scene)).sky.atmosphere` deep-equals `scene.sky.atmosphere`.

**Validates: Requirements 5.5, 7.1**

### Property 5: Sky preset suggested atmosphere values are within defined ranges

*For every* `SkyPresetId`, `SKY_PRESETS[id].suggested.atmosphere.clouds.coverage` is in [0, 1], `.clouds.altitude` is in [0, 1], `.fog.density` is in [0, 1], and `.fog.height` is in [0, 1].

**Validates: Requirements 4.2, 4.4**

### Property 6: `buildSceneUniforms` produces finite values for all atmosphere inputs

*For any* combination of `SkyPresetId`, `MaterialId`, sun azimuth in [0, 360), sun elevation in [-4, 89], haze in [0, 1], `clouds.coverage` in [0, 1], `clouds.altitude` in [0, 1], `fog.density` in [0, 1], and `fog.height` in [0, 1], every value in the object returned by `buildSceneUniforms` SHALL be a finite number.

**Validates: Requirements 6.5**

## Error Handling

- **Missing `atmosphere` on a loaded scene**: `normalizeScene` fills every missing sub-field with its default value (`coverage: 0`, `altitude: 0.5`, `density: 0`, `height: 0.3`), so old share links — which carry no `atmosphere` field — open with no visible clouds and no fog. The defaults equal the `clear` preset's suggested values, so the visual output for any existing link is unchanged.
- **Out-of-range values**: `gridNumber` in `normalizeSky` clamps before snapping to the grid, so a link that somehow carries `coverage: 5` becomes `coverage: 1`.
- **NaN / Infinity from bad inputs**: `gridNumber` checks `isFiniteNumber` before operating and returns the declared default for non-finite inputs, so hostile or corrupted payloads cannot inject NaN into the shader.
- **NaN in GLSL**: both new shader expressions — the coverage product and the fog exponential — clamp and guard their inputs. The coverage product is `clamp(uCloud.x * uClouds.x, 0.0, 1.0)`. The fog exponential is `exp(-max(0.0, worldY - uFogAtm.y) * FOG_DECAY)`, where `max(0.0, ...)` prevents a negative exponent from growing without bound. Neither can produce NaN when uniforms are finite, which Property 6 guarantees.
- **Zero-cost default**: when `uClouds.x == 0.0` the existing `cloudLayer` early-exit guard (`if (uCloud.x <= 0.0) return vec4(0.0)`) is extended to `if (uCloud.x * uClouds.x <= 0.0)`, preserving the guard for the common case. When `uFogAtm.x == 0.0` the entire fog contribution multiplies to 0 with no branch needed. Scenes without atmosphere controls set retain their exact current output.
- **Performance**: the fog exponential is a single `exp` call per shaded pixel (cheap). The cloud shadow in the final render reuses an existing `cloudLayer` evaluation with no extra march steps. The preview budget is not increased. If the 30 fps budget is threatened by a future platform measurement, the fog and cloud shadow can be downgraded in the preview by existing `PREVIEW_QUALITY` / `FINAL_QUALITY` mechanisms (fewer cloud octaves, skip the cloud shadow term).

## Testing Strategy

| Test | File | What it checks |
| --- | --- | --- |
| Normalization — missing fields filled | `src/scene/validate.test.ts` | Property 1: `normalizeScene` with absent/partial `atmosphere` returns in-range defaults for all four fields |
| Normalization — clamping | `src/scene/validate.test.ts` | Property 2: out-of-range `coverage`, `altitude`, `density`, `height` are clamped into their ranges |
| Normalization — idempotence | `src/scene/validate.test.ts` | Property 3: calling `normalizeScene` twice on any input gives the same `sky.atmosphere` as calling it once |
| Normalization — never throws | `src/scene/validate.test.ts` | Property 1 / 5.7: `normalizeScene` never throws for any atmosphere input, including hostile values |
| Preset suggested values in range | `src/sky/presets.test.ts` | Property 5: every `SkyPresetId`'s suggested atmosphere values are finite and within [0, 1] |
| Preset suggested values normalized | `src/sky/presets.test.ts` | Property 5: `normalizeScene` applied to a scene built from each preset's suggested atmosphere is a no-op (already normalized) |
| Link round-trip — atmosphere preserved (P1 extension) | `src/scene/serialize.test.ts` | Property 4: `decodeScene(encodeScene(scene)).sky.atmosphere` deep-equals `scene.sky.atmosphere` for scenes with non-default atmosphere values; `GOLDEN_PAYLOAD` is unaffected |
| Uniforms finite for all atmosphere inputs | `src/render/render.test.ts` | Property 6: extend the existing `builds finite uniforms` fast-check property to also vary `clouds.coverage`, `clouds.altitude`, `fog.density`, `fog.height` across [0, 1]; all values in `buildSceneUniforms` output remain finite |
| In the app — fog pixel change | `scripts/e2e.mjs` | Increasing `fog.density` from 0 to 0.5 on the Storm preset produces a detectable pixel-level difference in the preview canvas (Requirements 2.7, 6.2) |
| In the app — cloud coverage pixel change | `scripts/e2e.mjs` | Increasing `clouds.coverage` from 0 to 1 produces a detectable pixel-level difference in both the preview and the rendered frame (Requirements 1.5, 6.2) |
| In the app — layout | `scripts/e2e.mjs` | Atmosphere section is visible at 1280 × 720 and compact at 760 px height; it is hidden in the phone viewer layout (Requirements 3.2, 3.3) |
| Smoke — preset moods | smoke test (`npm run smoke`) | Screenshot of each preset with its suggested atmosphere values; confirmed by eye for distinct cloud and fog character, no console errors from the new uniforms (Requirements 4.5, 6.1) |
