# Design: Atmosphere

## Overview

The Atmosphere feature adds two pairs of user controls to the Sky & Light panel: a Clouds slider and a Cloud height slider (which modulate the existing preset cloud deck on the CPU), and a Fog slider and a Fog height slider (which add a new analytic height-fog integral to the shared fragment shader). The only new GLSL is the `groundFog(ro, rd, t)` function in `sky.glsl`; the cloud controls require no shader change at all.

The scene model gains an optional `atmosphere` field on `SkyState`. When all four values equal `DEFAULT_ATMOSPHERE`, the key is omitted from the encoded payload so existing links are unaffected. At the neutral default every existing scene renders exactly as today.

## Architecture

```mermaid
flowchart LR
  AC["Atmosphere sliders<br/>(Clouds, Cloud height,<br/>Fog, Fog height)<br/>src/ui/SkyPanel.tsx Air tab"] -- "onAtmosphere(patch)" --> APP["src/app"]
  SP["Sky preset tiles<br/>(src/ui)"] -- "onSkyPreset(id)" --> APP
  APP -- "withSkyPreset / withAtmosphere\n→ updateScene" --> STORE["Scene store<br/>sky.atmosphere?: AtmosphereState"]
  STORE --> R["CairnRenderer.setScene"]
  PRESETS["SKY_PRESETS\nsrc/sky/presets.ts"] --> R
  R -- "buildSceneUniforms" --> U["src/render/uniforms.ts"]
  U -- "uCloud: vec4 (modified)\nuGroundFog: vec2 (new)" --> SHADER["Fragment shader\nsky.glsl"]
```

Picking a sky preset calls `updateScene` once via `withSkyPreset`, writing `sky.preset`, `sky.sun`, `sky.haze` and `sky.atmosphere` together as one undo step.

## Components and Interfaces

### Scene model

**`src/scene/types.ts`** gains a new `AtmosphereState` interface and an optional `atmosphere` field on `SkyState`:

```ts
export interface AtmosphereState {
  clouds: {
    /** User coverage slider in [CLOUD_COVERAGE_MIN, CLOUD_COVERAGE_MAX].
     *  0 = no clouds, 0.5 = preset's own deck, 1 = fully overcast. */
    coverage: number;
    /** Apparent cloud deck height in [CLOUD_ALTITUDE_MIN, CLOUD_ALTITUDE_MAX].
     *  Maps on the CPU to the uCloud.z projection scale. */
    altitude: number;
  };
  fog: {
    /** Ground fog opacity in [FOG_DENSITY_MIN, FOG_DENSITY_MAX]. */
    density: number;
    /** World height up to which fog is concentrated, in heightmap units,
     *  in [FOG_HEIGHT_MIN, FOG_HEIGHT_MAX]. */
    height: number;
  };
}

// Extended SkyState (replace the existing definition):
export interface SkyState {
  preset: SkyPresetId;
  sun: SunState;
  haze: number;
  atmosphere?: AtmosphereState; // omitted when equal to DEFAULT_ATMOSPHERE
}
```

**`src/scene/defaults.ts`** exports a new constant (not on `DEFAULT_SCENE` itself — the field is omitted at defaults):

```ts
export const DEFAULT_ATMOSPHERE: AtmosphereState = {
  clouds: { coverage: 0.5, altitude: 0.5 },
  fog:    { density: 0,   height: 0.3   },
};
```

`DEFAULT_SCENE.sky` has no `atmosphere` key (the key is omitted when at defaults, so scene keys remain `'camera,material,sky,terrain,v,water'` and the GOLDEN_PAYLOAD is unchanged).

### Constants

**`src/scene/constants.ts`** gains eight new range constants:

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

All four atmosphere fields use `UNIT_STEPS = 1000` (0.001 precision) in `normalizeScene`, matching haze and water level.

### `normalizeScene` extension

**`src/scene/validate.ts`** extends `normalizeSky` using the same `gridNumber` helper used for haze. The canonical-optional contract is:

- When `sky.atmosphere` is absent or all four values equal `DEFAULT_ATMOSPHERE`, `normalizeSky` **omits** the `atmosphere` key from the returned object.
- When any value is non-default (after clamping and snapping), `normalizeSky` **includes** all four sub-fields.

```ts
// Inside normalizeSky, after the existing sun/haze lines:
const atm = recordOrEmpty(s.atmosphere);
const clouds = recordOrEmpty(atm.clouds);
const fog = recordOrEmpty(atm.fog);
const da = DEFAULT_ATMOSPHERE;

const coverage = gridNumber(clouds.coverage, da.clouds.coverage, CLOUD_COVERAGE_MIN, CLOUD_COVERAGE_MAX, UNIT_STEPS);
const altitude  = gridNumber(clouds.altitude,  da.clouds.altitude,  CLOUD_ALTITUDE_MIN,  CLOUD_ALTITUDE_MAX,  UNIT_STEPS);
const density   = gridNumber(fog.density,  da.fog.density,  FOG_DENSITY_MIN,  FOG_DENSITY_MAX,  UNIT_STEPS);
const height    = gridNumber(fog.height,   da.fog.height,   FOG_HEIGHT_MIN,   FOG_HEIGHT_MAX,   UNIT_STEPS);

const isDefault =
  coverage === da.clouds.coverage &&
  altitude  === da.clouds.altitude &&
  density   === da.fog.density &&
  height    === da.fog.height;

const atmosphere = isDefault
  ? undefined
  : { clouds: { coverage, altitude }, fog: { density, height } };

// Return:
return {
  preset: ...,
  sun: ...,
  haze: ...,
  ...(atmosphere !== undefined && { atmosphere }),
};
```

Default fill values when a sub-field is absent or non-finite: `coverage=0.5`, `altitude=0.5`, `density=0`, `height=0.3`.

### `encodeScene` / `decodeScene` behaviour

`encodeScene` in `src/scene/serialize.ts` serializes the scene to JSON, then deflates and encodes it. Because `atmosphere` is omitted at defaults, `encodeScene(DEFAULT_SCENE)` produces the same 51-character string as before this feature. `GOLDEN_PAYLOAD` in `serialize.test.ts` is unchanged.

For scenes with non-default atmosphere, the `atmosphere` key appears inside `sky` in the JSON. `decodeScene` reads it; `normalizeScene` fills or clamps it. No change to `LINK_DICTIONARY`.

**`src/app/urlSync.ts`** requires no change: `atmosphere` is a sub-field of `sky`, which is already serialized.

### Sky preset extension

**`src/sky/presets.ts`** widens `SkyPresetDef.suggested` to carry an `atmosphere` field:

```ts
suggested: {
  sun: SunState;
  haze: number;
  atmosphere: AtmosphereState;
};
```

Concrete suggested values for each preset:

| Preset | coverage | altitude | density | height | Rationale |
|--------|----------|----------|---------|--------|-----------|
| `clear` | 0.5 | 0.5 | 0 | 0.3 | Neutral — the preset's own drifting cloud deck, no fog |
| `dusk` | 0.5 | 0.4 | 0.2 | 0.25 | Neutral cloud deck; light valley mist |
| `storm` | 0.9 | 0.3 | 0.4 | 0.35 | Near-total overcast; moderate valley fog |
| `bloodMoon` | 0.3 | 0.6 | 0 | 0.3 | Thin high cloud; no fog (the night air is still) |

Note: `clear` coverage=0.5 is the neutral value and reproduces today's cloud deck unchanged.

### Shader uniforms

**No new GLSL for cloud deck.** The CPU in `buildSceneUniforms` computes the effective cloud cover and scale from `sky.atmosphere` (falling back to `DEFAULT_ATMOSPHERE` when the field is absent) and writes them into the existing `cloud[0]` and `cloud[2]` slots of the `uCloud` vec4.

**Coverage mapping** (0 = no clouds, 0.5 = preset's natural deck, 1 = fully overcast):

```ts
const a = sky.atmosphere ?? DEFAULT_ATMOSPHERE;
const c = a.clouds.coverage;
// Piecewise-linear: 0.5 → preset's own cover; below 0.5 scales toward 0; above scales toward 1.
const effectiveCover = c <= 0.5
  ? preset.clouds.cover * (c / 0.5)
  : preset.clouds.cover + (1 - preset.clouds.cover) * ((c - 0.5) / 0.5);
```

**Altitude mapping** (0.5 → scale factor 1.0, so altitude=0.5 leaves the scale unchanged):

```ts
const alt = a.clouds.altitude;
// mix(1.4, 0.6, alt): at alt=0.5 gives 1.0 exactly.
const cloudScale = preset.clouds.scale * (1.4 - 0.8 * alt);
```

The resulting `cloud` tuple written to `SceneUniforms`:

```ts
cloud: [effectiveCover, preset.clouds.softness, cloudScale, preset.clouds.stretch],
```

This means `cloud[1]` and `cloud[3]` (softness, stretch) are always taken from the preset unchanged. `cloud[0]` and `cloud[2]` vary with the sliders. When coverage=0 and altitude=0.5, `effectiveCover=0` and the existing `cloudLayer` early-exit guard (`if (uCloud.x <= 0.0) return vec4(0.0)`) fires immediately — no noise samples, identical output to no clouds.

**`uGroundFog: vec2`** (new uniform, density and world-space height):

```ts
const fogAtm = a.fog;
const groundFog: [number, number] = [
  fogAtm.density,
  fogAtm.height * HEIGHT_SCALE,
];
```

`SceneUniforms` gains `groundFog: [number, number]`. `applySceneUniforms` adds `gl.uniform2fv(p.loc('uGroundFog'), u.groundFog)`. `common.glsl` gains `uniform vec2 uGroundFog;` alongside the existing sky uniforms.

The uniform name `uGroundFog` avoids collision with the existing `uFog` uniform (haze density and scale height).

### Shader implementation

**Cloud deck** (`src/render/shaders/sky.glsl`): No GLSL change. The existing `cloudLayer(vec3 rd)` function reads `uCloud.x` for coverage and `uCloud.z` for scale; both are now CPU-computed from the atmosphere state before the uniform is uploaded.

**Zero-cost guarantee at default coverage**: when `effectiveCover == 0.0`, the existing `if (uCloud.x <= 0.0) return vec4(0.0)` guard in `cloudLayer` fires immediately — no fbm calls, no colour blending, bit-for-bit identical output to the unmodified shader for the same effective cover. At the neutral default (coverage=0.5), `effectiveCover == preset.clouds.cover` and the output is identical to today.

**Ground fog** (`src/render/shaders/sky.glsl`):

A new function `groundFog(vec3 ro, vec3 rd, float t)` computes an analytic height-fog integral along the ray segment `[0, t]`, returning a fog blend factor in [0, `FOG_MAX_OPACITY`]:

```glsl
// Named constants, defined once at the top of sky.glsl:
const float FOG_DECAY = 30.0;        // density halves every ~0.023 world units above fog.height
const float FOG_MAX_OPACITY = 0.85;  // fog never fully occludes the scene

float groundFog(vec3 ro, vec3 rd, float t) {
  if (uGroundFog.x <= 0.0) return 0.0;
  // Analytic integral of exp(-FOG_DECAY * max(y - fogHeight, 0)) along the ray.
  float fogH = uGroundFog.y;
  float startY = max(ro.y - fogH, 0.0);
  float endY   = max(ro.y + rd.y * t - fogH, 0.0);
  float optical;
  if (abs(rd.y) > 1e-5) {
    optical = abs(endY - startY) / abs(rd.y);
  } else {
    optical = exp(-FOG_DECAY * startY) * t;
  }
  optical *= uGroundFog.x * FOG_DECAY;
  return min(1.0 - exp(-optical), FOG_MAX_OPACITY);
}
```

The fog is applied in **one place only**: inside `applyHaze` in `sky.glsl`, after the existing haze blend. For terrain and water rays, `t` is the ray hit distance; for sky rays (rd.y > 0), `t` is the ray distance to the top of the fog layer (`(fogH - ro.y) / rd.y` clamped to 0 when above). The underwater path skips fog (the `under` branch already short-circuits). The fog colour is `hazeColorAlong(rd)`, tinting fog with the same colour as the haze so the two effects read as the same atmosphere.

```glsl
vec3 applyHaze(vec3 col, vec3 ro, vec3 rd, float t) {
  float fg = groundFog(ro, rd, t);
  col = mix(col, hazeColorAlong(rd), fg);
  return mix(col, hazeColorAlong(rd), hazeAmount(ro, rd, t));
}
```

**Zero-cost at default**: when `uGroundFog.x == 0.0` the guard at the top of `groundFog` returns 0.0 immediately — no exponential, no branch taken in `applyHaze`, identical output to today.

**No cloud shadows.** Cloud shadows are not in any requirement and would require a world-space cloud lookup incompatible with `cloudLayer(vec3 rd)`. They remain out of scope.

## Data Models

```ts
// src/scene/types.ts

export interface AtmosphereState {
  clouds: { coverage: number; altitude: number };
  fog:    { density: number; height: number };
}

export interface SkyState {
  preset: SkyPresetId;
  sun:    SunState;
  haze:   number;
  atmosphere?: AtmosphereState; // omitted at DEFAULT_ATMOSPHERE
}

// src/scene/defaults.ts (new export alongside DEFAULT_SCENE)
export const DEFAULT_ATMOSPHERE: AtmosphereState = {
  clouds: { coverage: 0.5, altitude: 0.5 },
  fog:    { density: 0,   height: 0.3   },
};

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
  sun:        SunState;
  haze:       number;
  atmosphere: AtmosphereState;
};

// src/render/uniforms.ts (new field in SceneUniforms)
groundFog: [number, number]; // uGroundFog: x = density, y = height in world units
```

Quantization: all four atmosphere fields use `UNIT_STEPS = 1000` (0.001) in `normalizeScene`, matching haze and water level. This keeps links compact and normalization idempotent.

## UI Section

The Sky & Light slab head gains a **"Sun | Air"** tab switch. The two tabs share the same slab slot as the existing dome area:

- **Sun tab** (testid `sky-tab-sun`): the existing `SkyDome` + `Readout` component, unchanged.
- **Air tab** (testid `sky-tab-air`): five sliders in order — Haze (existing, moved here from outside the tabs), Clouds, Cloud height, Fog, Fog height.

The sky preset tiles row (`tiles--4`) is **always visible**, outside the tab switch, so users can change presets from either tab without switching first.

| Label | testid | Field written | `coalesceKey` |
|-------|--------|---------------|---------------|
| Clouds | `clouds` | `sky.atmosphere.clouds.coverage` | `'atm-clouds'` |
| Cloud height | `cloud-height` | `sky.atmosphere.clouds.altitude` | `'atm-cloud-height'` |
| Fog | `fog` | `sky.atmosphere.fog.density` | `'atm-fog'` |
| Fog height | `fog-height` | `sky.atmosphere.fog.height` | `'atm-fog-height'` |

Each slider calls `endCoalesce()` on pointer up, `change` and blur, so each distinct drag is one undo step. Each slider uses the existing `Slider` component with `hint` and `aria-valuetext` via the component's standard props.

**Layout budget**: the Air tab replaces the dome+readout (≈190 px) with five sliders (≈195 px). The total rack height at 1280×630 and 1093×551 stays within the app-shell tightening tier's budget. The e2e layout probe at five sizes verifies `rackScroll === 0` and Render is visible.

**Phone viewer** (`src/ui/PhoneStudio.tsx`, coarse pointer at ≤940 px wide or ≤500 px tall): no `SkyPanel` is rendered, so the Atmosphere controls are absent. Shared links with non-default atmosphere still render correctly because the renderer reads uniforms from the scene, not from UI state.

## App Wiring

**`src/app/skySun.ts`** gains two new pure functions:

```ts
/** Drop atmosphere key when at defaults, keeping links minimal. */
export function withAtmosphere(
  sky: SkyState,
  patch: Partial<AtmosphereState>,
): SkyState {
  const current = sky.atmosphere ?? DEFAULT_ATMOSPHERE;
  const next: AtmosphereState = {
    clouds: { ...current.clouds, ...patch.clouds },
    fog:    { ...current.fog,    ...patch.fog    },
  };
  const isDefault =
    next.clouds.coverage === DEFAULT_ATMOSPHERE.clouds.coverage &&
    next.clouds.altitude  === DEFAULT_ATMOSPHERE.clouds.altitude &&
    next.fog.density      === DEFAULT_ATMOSPHERE.fog.density &&
    next.fog.height       === DEFAULT_ATMOSPHERE.fog.height;
  return { ...sky, ...(isDefault ? {} : { atmosphere: next }) };
}

/** Applies a sky preset: sun (adjusted for current camera), haze, and suggested atmosphere. */
export function withSkyPreset(scene: Scene, id: SkyPresetId): Scene {
  const preset = SKY_PRESETS[id];
  return {
    ...scene,
    sky: withAtmosphere(
      {
        ...scene.sky,
        preset: id,
        sun: suggestedSun(id, scene.camera),
        haze: preset.suggested.haze,
      },
      preset.suggested.atmosphere,
    ),
  };
}
```

**`src/app/App.tsx`** `onSkyPreset` changes from an inline object to `withSkyPreset(s, id)`.

**`src/ui/types.ts`** changes:

```ts
// SkyModel gains atmosphere:
export interface SkyModel {
  preset: SkyPresetId;
  presets: readonly SkyPresetOption[];
  sun: SunState;
  haze: number;
  cameraYaw: number;
  atmosphere: AtmosphereState; // new — always the resolved value (DEFAULT_ATMOSPHERE when absent)
}

// StudioActions gains onAtmosphere and onAtmosphereCommit:
export interface StudioActions {
  ...
  onAtmosphere(patch: Partial<AtmosphereState>): void;
  onAtmosphereCommit?(): void;
  ...
}
```

**`src/app/App.tsx`** `skyModel` memo reads `sky.atmosphere ?? DEFAULT_ATMOSPHERE`.

**`src/ui/SkyPanel.tsx`** `Props` gains `onAtmosphere` and `onAtmosphereCommit`.

**`src/ui/Studio.tsx`** passes `onAtmosphere` and `onAtmosphereCommit` through to `SkyPanel`.

**`src/ui/lab/mockData.ts`** `mockModel()` sky gains `atmosphere: DEFAULT_ATMOSPHERE`.

**`src/ui/lab/UiLab.tsx`** (or equivalent) `StudioActions` stub gains a no-op `onAtmosphere`.

**`src/render/renderTest.ts`** gains hash options `cover`, `cloudh`, `fog`, `fogh` in `sceneFrom`, built via `withAtmosphere` (using `normalizeScene` to clamp). Header comment is updated.

## Correctness Properties

The properties below are spec-local invariants (not new global PRD properties P1–P4; existing P1–P4 naming is preserved).

### AtmNorm-fill
For any input object whose `sky.atmosphere` field is absent, partially absent or contains non-finite values, `normalizeScene` returns a scene whose resolved atmosphere fields (read via `?? DEFAULT_ATMOSPHERE`) are all in their defined ranges and equal to the declared defaults where inputs were absent.

**Validates: Requirements 5.2, 5.7, 7.2**

### AtmNorm-clamp
For any input with `clouds.coverage`, `clouds.altitude`, `fog.density` or `fog.height` outside their defined ranges, `normalizeScene` returns a scene where each value is clamped to `[MIN, MAX]`.

**Validates: Requirements 5.3, 7.2**

### AtmNorm-idempotent
For any input, `normalizeScene(normalizeScene(input)).sky.atmosphere` deep-equals `normalizeScene(input).sky.atmosphere` (both undefined when at defaults).

**Validates: Requirement 5.4**

### AtmLinkRoundTrip
For any normalized scene with `sky.atmosphere` values that differ from `DEFAULT_ATMOSPHERE`, `decodeScene(encodeScene(scene)).sky.atmosphere` deep-equals `scene.sky.atmosphere`.

**Validates: Requirements 5.5, 7.1**

### AtmLinkOmitAtDefaults
`encodeScene(DEFAULT_SCENE)` produces the same string as the pre-feature `GOLDEN_PAYLOAD` (atmosphere key absent at defaults).

**Validates: Requirement 5.5, R7.3**

### AtmPresetRange
For every `SkyPresetId`, each of `SKY_PRESETS[id].suggested.atmosphere.clouds.coverage`, `.clouds.altitude`, `.fog.density` and `.fog.height` is a finite number in [0, 1].

**Validates: Requirements 4.2, 4.4**

### AtmUniformsFinite
For any combination of `SkyPresetId`, `MaterialId`, sun azimuth in [0, 360), sun elevation in [-4, 89], haze in [0, 1], `clouds.coverage` in [0, 1], `clouds.altitude` in [0, 1], `fog.density` in [0, 1] and `fog.height` in [0, 1], every value in the object returned by `buildSceneUniforms` is a finite number.

**Validates: Requirement 6.5**

## Error Handling

- **Missing `atmosphere` on a loaded scene**: `normalizeScene` returns the sky object without an `atmosphere` key; every consumer reads `sky.atmosphere ?? DEFAULT_ATMOSPHERE`. All existing links open with the neutral cloud deck and no fog, identical to today.
- **Out-of-range values**: `gridNumber` in `normalizeSky` clamps before snapping to the grid.
- **NaN / Infinity from bad inputs**: `gridNumber` checks `isFiniteNumber` and returns the declared default for non-finite inputs.
- **NaN in GLSL**: `groundFog` uses `max(0.0, ...)` to prevent a negative exponent, and `uGroundFog.x <= 0.0` guard prevents any work at zero density. `effectiveCover` is computed from a piecewise-linear formula with no divisions, so it cannot produce NaN when the input is in [0, 1].
- **At the neutral default (coverage=0.5)**: `effectiveCover == preset.clouds.cover` and `cloudScale == preset.clouds.scale`. Every existing link renders exactly as today.
- **Performance**: `groundFog` is a single guarded exponential per shaded pixel (effectively free on a modern GPU). No new cloud-related GLSL adds no cloud cost. If the fog exponential ever threatens the preview budget, `uGroundFog.x <= 0.0` already short-circuits it and the fog can be downgraded in the preview by existing `PREVIEW_QUALITY` mechanisms.

## Testing Strategy

| Test | File | What it checks |
|------|------|----------------|
| AtmNorm-fill: missing fields filled | `src/scene/validate.test.ts` | `normalizeScene` with absent/partial `atmosphere` returns in-range defaults for all four fields |
| AtmNorm-clamp: out-of-range clamped | `src/scene/validate.test.ts` | Out-of-range `coverage`, `altitude`, `density`, `height` are clamped into their ranges |
| AtmNorm-idempotent | `src/scene/validate.test.ts` | Calling `normalizeScene` twice on any input gives the same `sky.atmosphere` as calling it once |
| AtmNorm-fill: never throws | `src/scene/validate.test.ts` | `normalizeScene` never throws for any atmosphere input |
| Omit key at defaults | `src/scene/validate.test.ts` | `normalizeScene` with DEFAULT_ATMOSPHERE input returns a sky with no `atmosphere` key |
| AtmLinkOmitAtDefaults | `src/scene/serialize.test.ts` | `encodeScene(DEFAULT_SCENE)` equals the pre-feature GOLDEN_PAYLOAD byte-for-byte |
| AtmLinkRoundTrip (P1 extension) | `src/scene/serialize.test.ts` | `decodeScene(encodeScene(scene)).sky.atmosphere` deep-equals `scene.sky.atmosphere` for scenes with non-default atmosphere |
| AtmPresetRange: preset suggested values in range | `src/sky/presets.test.ts` | Every `SkyPresetId`'s suggested atmosphere values are finite and within [0, 1] |
| Preset suggested values already normalized | `src/sky/presets.test.ts` | `normalizeScene` applied to a scene built from each preset's suggested atmosphere is a no-op |
| AtmUniformsFinite: uniforms finite for all atmosphere inputs | `src/render/render.test.ts` | Extend existing finite-uniforms fast-check property to vary all four atmosphere fields |
| Default atmosphere produces today's cloud tuple | `src/render/render.test.ts` | For each preset, `buildSceneUniforms` with DEFAULT_ATMOSPHERE returns `cloud[0] = preset.clouds.cover` and `cloud[2] = preset.clouds.scale` |
| Density 0 → groundFog[0] = 0 | `src/render/render.test.ts` | `buildSceneUniforms` with fog.density=0 returns `groundFog[0] === 0` |
| Preset pick applies suggested atmosphere | `src/app/framing.test.ts` | `withSkyPreset(scene, id)` applies suggested atmosphere in one step; `withSkyPreset(scene, 'clear').sky.atmosphere` is undefined (matches DEFAULT_ATMOSPHERE so key is omitted) |
| Layout probe at 5 sizes | `scripts/e2e.mjs` | Air tab testids not clipped, rackScroll=0, Render visible at 1280×900, 1280×720, 1280×630, 1280×541 and 1093×551 |
| Fog pixel diff — storm preset | `scripts/e2e.mjs` | Increasing fog.density from 0 to 0.5 on Storm produces a detectable pixel-level difference |
| Cloud coverage pixel diff | `scripts/e2e.mjs` | Increasing clouds.coverage from 0 to 1 produces a detectable pixel-level difference |
| Non-default atmosphere link round-trip | `scripts/e2e.mjs` | A link with non-default atmosphere encodes and reloads with the same slider positions |
| Phone viewer opens fogged link | `scripts/e2e.mjs` | A link with fog renders without error in the phone viewport |
| Preset pick applies atmosphere in app | `scripts/e2e.mjs` | Picking Storm preset via UI shows the Air tab atmosphere sliders at storm's suggested values |
| Smoke — per-preset moods | `npm run smoke` | Screenshot of each preset at `render-test.html#sky=<id>` and of `#sky=storm&fog=1&fogh=0.5&cover=1`; no console errors from new uniforms |

## Docs Touched

The following documents outside `src/` and `.kiro/specs/atmosphere/` need updating once this feature is complete:

- **`.kiro/specs/sky/design.md`**: remove "there are no cloud controls in the interface".
- **`.kiro/steering/product.md`** (if it exists): update the Nov 28 status line to note atmosphere controls shipped.
- **`docs/architecture.md`**: update `SkyPresetDef.suggested` type (add `atmosphere`) and `SkyState` interface (add `atmosphere?`).
- **`.kiro/steering/tech.md`**: update the test table (add atmosphere-related test cases) and e2e check count.
- **`.kiro/steering/structure.md`**: update test tables for `src/scene/validate.test.ts`, `src/scene/serialize.test.ts`, `src/sky/presets.test.ts`, `src/render/render.test.ts`, `src/app/framing.test.ts`.
- **`README.md`**: regenerate features list via `node scripts/readme-features.mjs`.

## Review Response

| Finding | Status |
|---------|--------|
| B1 | Addressed — coverage neutral default is 0.5; CPU maps slider to effective cover via piecewise-linear formula; `uClouds` uniform dropped; existing cloud deck unchanged at default. |
| B2 | Addressed — altitude mapped on CPU to `uCloud.z` projection scale using `mix(1.4, 0.6, altitude)`; at altitude=0.5 the scale is unchanged; no world-space slab; `cloudLayer` signature unchanged. |
| B3 | Addressed — "Sun | Air" tab switch in Sky & Light slab head; Air tab holds Haze + 4 atmosphere sliders (≈195 px); layout e2e probe at 5 sizes stated. |
| B4 | Addressed — canonical-optional approach: `atmosphere?: AtmosphereState` on SkyState; normalizeSky omits key when at DEFAULT_ATMOSPHERE; encode omits key at defaults; GOLDEN_PAYLOAD unchanged; serialize tests listed. |
| M1 | Addressed — cloud-shadow paragraph deleted entirely; no cloud shadow in this spec. |
| M2 | Addressed — fog applied inside `applyHaze` only as a single analytic integral; `shadeGround` unchanged; sky-ray term for upward rays; underwater path skipped; FOG_MAX_OPACITY=0.85; FOG_DECAY=30. |
| M3 | Addressed — `withSkyPreset` and `withAtmosphere` added to `src/app/skySun.ts`; exact types.ts diff given; App.tsx `onSkyPreset` calls `withSkyPreset`; `onAtmosphere`/`onAtmosphereCommit` added to StudioActions; `atmosphere` added to SkyModel; mockData.ts and UiLab.tsx updated in task 5.1. |
| M4 | Addressed — scene.arb.ts extended with `atmosphere` in `arbRawScene` and `plausibleRawScene` sky records; `sceneProblems` extended to check atmosphere fields; list of breaking tests given. |
| M5 | Addressed — `renderTest.ts` gains hash options `cover`, `cloudh`, `fog`, `fogh` via `withAtmosphere`; header comment updated; `sceneFrom` typecheck fixed. |
| M6 | Addressed — tasks.md written. |
| m1 | Addressed — R6.6 rewritten: CPU computes effective cloud cover and scale in `buildSceneUniforms`; fog GLSL constants named once in sky.glsl. |
| m2 | Addressed — R6.7 added: first-lit-frame budget maintained; compile cost recorded in renderer/design.md using `#compile`. |
| m3 | Addressed — R3.3 rewritten: phone viewer renders no SkyPanel; shared links still render. R3.4 rewritten: plain-words hint strip, aria-valuetext, no keyboard shortcut. |
| m4 | Addressed — labels are "Clouds", "Cloud height", "Fog", "Fog height"; testids `clouds`, `cloud-height`, `fog`, `fog-height`; fog uniform is `uGroundFog` (vec2), SceneUniforms field is `groundFog`; no collision with `uCloud`/`cloud`. |
| m5 | Addressed — storm rationale is "moderate valley fog" (matches R4.2); docs-touched list added at end of design. |
| X1 | Addressed — tasks.md written. |
| X2 | Addressed — canonical-optional approach stated explicitly; `normalizeScene` fills from DEFAULT_ATMOSPHERE; `sceneProblems` checks key omission at defaults; all breaking Scene literals listed in task 1.1. |
| X3 | Addressed — `encodeScene` omits key at defaults; test `AtmLinkOmitAtDefaults` added to serialize.test.ts. |
| X4 | Addressed — B1 fix (neutral default 0.5 = preset's own deck). |
| X5 | Addressed — B3 fix (Sun/Air tab). |
| X7 | Addressed — M2 fix (applyHaze only). |
| X11 | Addressed — M4 fix (scene.arb.ts extended). |
| X12 | Addressed — M3 fix: exact SkyModel and StudioActions diff given; mockData.ts and UiLab.tsx in task 5.1. |
| X13 | Addressed — M5 fix: `renderTest.ts` hash options `cover`, `cloudh`, `fog`, `fogh` added in task 4.1. |
| X18 | Addressed — m2 fix: R6.7 adds `#compile` check; recorded in renderer/design.md in task 4.2. |
| X19 | Addressed — correctness properties renamed to descriptive names (AtmNorm-fill, AtmNorm-clamp, etc.) that do not collide with global P1–P4. |
| X20 | Not applicable — H1 is "Requirements: Atmosphere" in requirements.md; already correct. |
