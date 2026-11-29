# Design: Atmosphere

## Overview

The Atmosphere feature adds two pairs of user controls to the Sky & light panel: a Clouds slider and a Cloud height slider (which modulate the existing preset cloud deck on the CPU, and dim the sun on the land as the deck closes past the preset's own), and a Fog slider and a Fog height slider (which add an analytic height-fog integral to the shared fragment shader). The only new GLSL is the ground fog (`fogColumn`, `groundFog`) and `applyAtmosphere`, which replaces `applyHaze` as the one place haze and fog are applied; the cloud controls need no shader change at all.

The scene model gains a required `atmosphere` block on `SkyState`, present in `DEFAULT_SCENE` and filled by `normalizeScene` for links that have none (decisions.md item 2). `encodeScene` leaves it out of the share link while it equals `DEFAULT_ATMOSPHERE`, so default scenes and every link already shared keep their exact payload. At the neutral default every existing scene renders exactly as before: measured pixel-identical, preview and 1280 x 720 final, for every sky preset.

The panel's extra controls come from a reusable paged slab (decisions.md item 4): a selector switch in the slab head flips between pages that share one slot, so the rack never grows. Sky & light is the first paged slab (Sun and Air); the objects and terrain-shaping specs reuse it.

## Architecture

```mermaid
flowchart LR
  AC["Air page sliders<br/>(Haze, Clouds, Cloud height,<br/>Fog, Fog height)<br/>src/ui/SkyPanel.tsx"] -- "onAtmosphere(patch)" --> APP["src/app/App.tsx"]
  SP["Sky preset tiles<br/>(src/ui)"] -- "onSkyPreset(id)" --> APP
  APP -- "withSkyPreset / withAtmosphere\n(src/app/skySun.ts) → updateScene" --> STORE["Scene store<br/>sky.atmosphere: AtmosphereState"]
  STORE --> R["CairnRenderer.setScene"]
  PRESETS["SKY_PRESETS\nsrc/sky/presets.ts"] --> R
  R -- "buildSceneUniforms" --> U["src/render/uniforms.ts"]
  U -- "uCloud: vec4 (cover, scale from the sliders)\nuGroundFog: vec2 (new)" --> SHADER["Fragment shader\nsky.glsl, shade.glsl"]
  STORE -- "encodeScene (linkJson leaves the\nblock out at its default)" --> LINK["#scene= link"]
```

Picking a sky preset calls `updateScene` once with `withSkyPreset`, writing `sky.preset`, `sky.sun`, `sky.haze` and `sky.atmosphere` together as one undo step.

## Components and Interfaces

### Scene model

**`src/scene/types.ts`** gains the `AtmosphereState` interface and a required `atmosphere` field on `SkyState`:

```ts
export interface AtmosphereState {
  clouds: {
    /** Cloud cover relative to the preset's deck: 0 clear, 0.5 the preset's own deck, 1 overcast. */
    coverage: number;
    /** Apparent height of the deck: 0 low and close (big clouds), 0.5 the preset's, 1 high and far. */
    altitude: number;
  };
  fog: {
    /** Ground fog thickness: 0 none, 1 dense (never fully opaque). */
    density: number;
    /** Top of the fog layer in heightmap units (world y = height * HEIGHT_SCALE). */
    height: number;
  };
}

export interface SkyState {
  preset: SkyPresetId;
  sun: SunState;
  haze: number;
  atmosphere: AtmosphereState; // always present in memory; the link leaves it out at its default
}
```

**`src/scene/defaults.ts`** exports the deep-frozen neutral value and uses it in `DEFAULT_SCENE.sky`:

```ts
export const DEFAULT_ATMOSPHERE: AtmosphereState = deepFreeze({
  clouds: { coverage: 0.5, altitude: 0.5 },
  fog: { density: 0, height: 0.3 },
});
// DEFAULT_SCENE.sky = { preset: 'clear', sun: { azimuth: 170, elevation: 12 }, haze: 0.2, atmosphere: DEFAULT_ATMOSPHERE }
```

The scene's top-level keys stay `'camera,material,sky,terrain,v,water'`; the sky's keys become `'atmosphere,haze,preset,sun'`.

### Constants

**`src/scene/constants.ts`** gains eight range constants, all [0, 1]: `CLOUD_COVERAGE_MIN/MAX`, `CLOUD_ALTITUDE_MIN/MAX`, `FOG_DENSITY_MIN/MAX`, `FOG_HEIGHT_MIN/MAX`. All four fields use the 0.001 grid (`UNIT_STEPS = 1000`) in `normalizeScene`, like haze and the water level.

### `normalizeScene` extension

**`src/scene/validate.ts`** adds `normalizeAtmosphere`, called from `normalizeSky`. Each of the four fields is read on its own with the same `gridNumber` helper as haze: a missing, non-numeric or non-finite value falls back to its `DEFAULT_ATMOSPHERE` value, anything else is clamped into range and snapped to the grid (never `-0`). A block that is not an object, or a `clouds` / `fog` that is not an object, counts as missing. The result always has all four fields, so `normalizeScene` stays idempotent and never throws.

`isDefaultAtmosphere(a)` (exported) is true when all four values equal `DEFAULT_ATMOSPHERE`'s.

### `encodeScene` / `decodeScene` behaviour

`encodeScene` in `src/scene/serialize.ts` builds the link JSON through `linkJson(scene)`: the normalized scene, with `sky.atmosphere` dropped while `isDefaultAtmosphere` holds. Key order is kept (`preset, sun, haze`), so a default-atmosphere scene encodes to exactly the bytes the previous encoder produced: `encodeScene(DEFAULT_SCENE)` is still the same 51-character payload, `GOLDEN_PAYLOAD` decodes to `GOLDEN_SCENE` (which now carries the default atmosphere), and the 64- and 200-character link tests are unchanged. `decodeScene` runs the payload through `normalizeScene`, which fills the omitted block back in, so P1 still holds. A scene with a set atmosphere carries all four values (the two-stroke golden scene with a foggy storm atmosphere: 252 characters). `LINK_DICTIONARY` is not touched. Later blocks (objects, terrain shape) follow the same rule in `linkJson`.

**`src/app/urlSync.ts`** needs no change: it encodes through `sceneToUrl`.

### Sky preset extension

**`src/sky/presets.ts`** widens `SkyPresetDef.suggested`:

```ts
suggested: { sun: SunState; haze: number; atmosphere: AtmosphereState };
```

| Preset | coverage | altitude | density | height | Rationale |
|--------|----------|----------|---------|--------|-----------|
| `clear` | 0.5 | 0.5 | 0 | 0.3 | Neutral (equals `DEFAULT_ATMOSPHERE`): the preset's own drifting deck, no fog; picking Clear restores the opening shot |
| `dusk` | 0.5 | 0.4 | 0.2 | 0.25 | Its own streaky deck, a little lower; light valley mist |
| `storm` | 0.9 | 0.3 | 0.4 | 0.35 | Near-total overcast on a low deck; moderate valley fog |
| `bloodMoon` | 0.3 | 0.6 | 0 | 0.3 | Thin high cloud; no fog (the night air is still) |

For every preset coverage 0.5 reproduces its fixed cloud deck unchanged.

### Shader uniforms

**No new GLSL for the cloud deck.** `buildSceneUniforms` (`src/render/uniforms.ts`) reads `scene.sky.atmosphere` (falling back to `DEFAULT_ATMOSPHERE` for a scene built by hand) and writes the effective cover and scale into the existing `uCloud` slots 0 and 2, and the light under the deck into the existing `uLight`, `uBounce` and `uAmbient`, through three exported functions:

```ts
/** 0 clears the sky, 0.5 is the preset's own deck exactly, 1 is a closed sheet for every preset. */
export const OVERCAST_COVER = 1.35;
export function effectiveCloudCover(presetCover: number, coverage: number): number {
  const c = clamp(coverage, 0, 1);
  return c <= 0.5 ? presetCover * (c / 0.5) : presetCover + (OVERCAST_COVER - presetCover) * ((c - 0.5) / 0.5);
}

/** The deck is a projection by ray direction, so its height shows as the size of its features:
 *  a higher deck shows smaller, farther clouds, i.e. a larger projection scale. Exactly 1 at 0.5;
 *  about 0.62x at 0 (low, big clouds) to 1.62x at 1 (high, small clouds). */
export function cloudAltitudeScale(altitude: number): number {
  return Math.pow(2, 1.4 * (clamp(altitude, 0, 1) - 0.5));
}

/** The light under the deck: `closed` is the share of the sky covered beyond the preset's own
 *  deck, 0 at or below 0.5 (every preset keeps the light it was composed with) up to 1 - cover. */
export function overcastLight(presetCover: number, coverage: number): { direct: number; sky: number } {
  const closed = Math.max(0, (clamp(coverage, 0, 1) - 0.5) / 0.5) * (1 - clamp(presetCover, 0, 1));
  return { direct: 1 - 0.9 * closed, sky: 1 + 0.5 * closed }; // OVERCAST_DIRECT_LOSS, OVERCAST_SKY_GAIN
}

cloud: [effectiveCloudCover(preset.clouds.cover, c), preset.clouds.softness, preset.clouds.scale * cloudAltitudeScale(a), preset.clouds.stretch],
light: ... * overcastLight(...).direct, bounce: ... * direct, ambient: ... * sky,
groundFog: [density, height * HEIGHT_SCALE],   // new: uGroundFog, vec2 (density, top of the layer in world y)
```

At a cover of 1.35 the shader's threshold (`0.72 - 0.46 * cover` in `cloudLayer`) is 0.10, so with the presets' edge softness the deck is opaque wherever the fbm passes about 0.2: it closes into one sheet whose shading alone shows the cloud shapes. `OVERCAST_COVER` was 1 at first (threshold 0.26); verification found blue holes in about 4 % of the Clear sky at Clouds 100 % (3.5 % measured here, 0.5 % at 1.2, 0.1 % at 1.25, none at 1.35), which did not read as the "full overcast" the slider promises (finding LOOK-1).

A closing deck also takes the sun off the land (R1.7): `overcastLight` scales the direct light and its ground bounce by `direct` and the sky light by `sky`, so cast shadows soften and glints dim. At 100 % Clear keeps 44 % of its sun (the island's mean level in the default view drops from 110 to 91), Dusk 46 %, Blood Moon 35 %, and Storm, whose own deck is already 0.88, 89 % (91 % at its suggested 0.9, a barely visible change). At or below 0.5 both factors are exactly 1, so every existing link keeps its uniforms bit for bit. With coverage 0 the existing `uCloud.x <= 0.0` early exit in `cloudLayer` skips the noise entirely. `SceneUniforms` gains `groundFog`; `applySceneUniforms` sets `uGroundFog` with `uniform2fv`; `common.glsl` declares `uniform vec2 uGroundFog;`. The name avoids the existing `uFog` (the haze) and `uCloud`.

### Shader implementation

**Cloud deck** (`sky.glsl`): no GLSL change; `cloudLayer(vec3 rd)` reads the CPU-computed `uCloud.x` and `uCloud.z`.

**Ground fog** (`sky.glsl`): a layer of even density up to `uGroundFog.y`, thinning out exponentially above it, integrated exactly along the ray segment `ro + rd * [0, t]`:

```glsl
const float FOG_DECAY = 30.0;        // above the top the density falls under 5 % within 0.1 world units
const float FOG_EXTINCTION = 6.0;    // extinction per world unit inside the layer at density 1
const float FOG_MAX_OPACITY = 0.85;  // fog never hides what lies behind it completely

// Height integral of the profile, measured from the layer top (branch-free: the D3D compiler
// behind WebGL on Windows inlines every call, and flow control costs it time).
float fogColumn(float y) {
  float d = y - uGroundFog.y;
  return min(d, 0.0) + (1.0 - exp(-FOG_DECAY * max(d, 0.0))) * (1.0 / FOG_DECAY);
}

float groundFog(vec3 ro, vec3 rd, float t) {
  float y1 = ro.y + rd.y * t;
  // A nearly level segment loses precision in the difference: use the density at its middle.
  float level = exp(-FOG_DECAY * max(0.5 * (ro.y + y1) - uGroundFog.y, 0.0)) * t;
  float optical = abs(y1 - ro.y) > 1e-4 ? (fogColumn(y1) - fogColumn(ro.y)) / rd.y : level;
  return min(1.0 - exp(-max(optical * uGroundFog.x * FOG_EXTINCTION, 0.0)), FOG_MAX_OPACITY);
}

// The one place haze and fog are applied: ground fog, then aerial haze weighted by `haze`.
vec3 applyAtmosphere(vec3 col, vec3 ro, vec3 rd, float t, float haze) {
  vec3 air = hazeColorAlong(rd);
  col = mix(col, air, groundFog(ro, rd, t));
  return mix(col, air, hazeAmount(ro, rd, t) * haze);
}
```

At density 0 the optical depth is exactly 0, so `groundFog` returns 0 and `mix(col, air, 0.0)` is `col`: the default renders bit for bit as before (verified, see Testing). The fog takes the preset's haze colour seen along the ray (`hazeColorAlong`), so fog and haze read as one air (R2.6).

**Where it is applied** (`shade.glsl`, `renderScene`): `applyAtmosphere` replaces `applyHaze` and is called exactly twice, so the D3D inlining cost stays at two copies:

- the eye ray, once, whatever it met: the ground at `tg` (haze weight 1), the water surface at `tw` (weight 1), or the sky over `SKY_T = 1e4` (weight 0, because `skyColor` already carries the sky's haze). The sky term is what puts fog in front of the sky when the eye is inside or under the layer;
- the water's reflection: reflected terrain over its path `tr` (weight 1), or the reflected sky over `SKY_T` (weight 0).

`shadeGround` and the lake bed's shading are untouched, and the underwater (`under`) path returns before either call, so a dive gets no fog. Because objects (objects spec) will be shaded in the same slots and leave through the same eye-ray call, they get fog and haze with no new call site (decisions.md item 6).

**No cloud shadows.** No requirement asks for them, and a lookup straight up from a ground point gives one value for the whole terrain. They remain out of scope.

### Paged slab (the reusable rack mechanism)

**`src/ui/controls.tsx`** adds `PagedSlab<T>` and `SlabPage<T>` (`id`, `label`, `hint`, `testId`, `content`), plus `onTabListKeyDown`, which shares the roving-focus keys with `onRadioGroupKeyDown`:

- The head's aside holds a selector switch: a recessed track (`.pager`, `role="tablist"`) with one engraved position per page (`.pager__tab`, `role="tab"`, `aria-selected`, `aria-controls`, a hint for the hint strip). The selected position is a raised key with a lit amber indicator. Arrow keys, Home and End move between pages.
- Every page is a `role="tabpanel"` in one grid cell (`.pages > .page { grid-area: 1 / 1 }`), so the slot is as tall as the tallest page whichever is showing, and flipping the switch never moves the panels below. Inactive pages are `visibility: hidden` (out of the tab order and the accessibility tree); a shorter page is centred in the slot.
- `children` stay in view under the pages.
- In the stacked editor (`max-width: 900px` or `max-height: 540px`, fine pointer), which scrolls, every page shows one after another and the switch is left out. `PagedSlab` reads the same media query (`STACKED_QUERY` in `src/ui/useMediaQuery.ts`, kept in step with the stacked block in `studio.css`) and then renders no tab list and each page as a named group (`role="group"`, `aria-label` = the page label, class `pages--all`), so a screen reader never meets tab panels whose tabs are missing (finding A11Y-1; the first build hid the switch with CSS and left `role="tabpanel"` pages pointing at hidden tabs).
- In the 244 px racks (windows up to 1100 px wide) the head is 230-234 px: "Sky & light" (106.5 px set in one line) and the switch (88 px) only fit without the slab icon, so there the paged slab's icon steps aside and its title does not wrap (`studio.css`; the lit bead still marks the slab; the stacked editor, which has no switch, keeps the icon through `.slab--stacked`). Without this the title broke into two lines on the head's bottom edge from 901 to 1100 px wide (finding LAYOUT-1).

The page shown is local UI state (`useState` in the panel), not part of the scene or its undo history.

### Sky & light panel

**`src/ui/SkyPanel.tsx`** is a `PagedSlab` with two pages and the preset tiles as children:

- **Sun** (`sky-tab-sun`, shown first): the existing `SkyDome` and sun readout, unchanged.
- **Air** (`sky-tab-air`): five sliders, Haze (moved here) then the atmosphere sliders.

| Label | testid | Field written | Hint (hint strip) | coalesce key |
|-------|--------|---------------|-------------------|--------------|
| Haze | `haze` | `sky.haze` | Haze: how much the air softens and tints distant terrain. | `haze` |
| Clouds | `clouds` | `sky.atmosphere.clouds.coverage` | Clouds: from a clear sky, through this sky's own deck in the middle, to full overcast. | `atmosphere:clouds.coverage` |
| Cloud height | `cloud-height` | `sky.atmosphere.clouds.altitude` | Cloud height: a low deck brings big clouds close overhead; a high one leaves small, far ones. | `atmosphere:clouds.altitude` |
| Fog | `fog` | `sky.atmosphere.fog.density` | Fog: ground fog that pools in the valleys and over the water. None at 0%. | `atmosphere:fog.density` |
| Fog height | `fog-height` | `sky.atmosphere.fog.height` | Fog height: how high the fog reaches, as a share of the tallest a peak can be (the low Dunes top out under 20%). Peaks above it stay clear. | `atmosphere:fog.height` |

Fog height is an absolute height on the same scale as the water level (world y = height × `HEIGHT_SCALE`), not a share of the current terrain's own tallest point: Dunes tops out at 0.18. The first hint said "as a share of the tallest peak", which was wrong for Dunes (finding LOOK-2); the hint now says what the slider does, and the app keeps preset fog on low land in proportion (see App Wiring).

Every slider is the existing `Slider` (step 0.01, percent readout, `aria-valuetext`, no keyboard shortcut) with its own icon (`cloud`, `cloudHeight`, `fog`, `fogHeight`, drawn in `src/ui/icons.tsx` on the 20 x 20 grid). Each calls `onCommit` on pointer up, the native `change` event, key up and blur, which the app maps to `endCoalesce()`, so each gesture is one undo step. The four atmosphere callbacks are `useCallback`s, because the panel re-renders on every camera frame and a new callback would repaint the memoized sliders during an orbit. The sky preset tiles (`tiles--4`) are the paged slab's children, visible on both pages; the head's preset note gives way to the switch (the top bar still names the sky).

**Layout budget** (measured, right rack, Sky & light slab height before → after, both pages the same):

| Window | Before | After | Rack overflow after |
|--------|--------|-------|---------------------|
| 1440 x 900 / 1280 x 900 | 403 px | 373 px | none |
| 1280 x 720 | 344 px | 327 px | none |
| 1280 x 630 | 302 px | 277 px | none |
| 1280 x 541 | 275 px | 268 px | none |
| 1093 x 551 | 277 px | 268 px | none |

The five Air sliders take about the space of the dome plus the old Haze row, so the slab gets shorter at every tier and Render keeps its place. e2e also probes 1024 x 768 (the narrow-rack tier) and fails any slab title that wraps or any head whose contents spill out of it.

**Phone viewer** (`PhoneStudio`, coarse pointer at ≤ 940 px wide or ≤ 500 px tall): no `SkyPanel` is rendered, so the controls are absent. Shared links with clouds and fog still render, because the renderer reads the scene, not the UI.

## App Wiring

**`src/app/skySun.ts`** gains two pure functions:

```ts
/** The sky with some atmosphere values changed: merged, then clamped and snapped exactly as a
 *  link would be (normalizeScene), so the store holds the scene a copied link reopens. */
export function withAtmosphere(sky: SkyState, patch: AtmospherePatch): SkyState;

/** Picks a preset: its colours, its suggested sun turned with the current view (suggestedSun),
 *  its haze and a copy of its atmosphere, in one scene (one undo step). A preset's fog (density
 *  above 0) is lowered to the current terrain's relief; Clear restores the default on any terrain. */
export function withSkyPreset(scene: Scene, id: SkyPresetId): Scene;

/** A fog top moved from land of one relief to another, keeping its share of the land, snapped
 *  to the link grid (Storm's 0.35 over Peaks is 0.063 over Dunes, relief 0.18). */
export function fogHeightFor(height: number, fromRelief: number, toRelief: number): number;

/** The sky after a terrain preset change: fog that is on keeps its share of the land; fog that
 *  is off is left alone, so a default atmosphere stays default and out of the link. */
export function withFogForTerrain(sky: SkyState, from: TerrainPresetId, to: TerrainPresetId): SkyState;
```

The block always stays in the scene (decisions.md item 2); only the link drops it at its default.

**Fog on low land** (R4.6, finding LOOK-2): the presets' fog heights (0.25 to 0.35) are composed for terrain that reaches 1, but Dunes tops out at its preset `relief` of 0.18, so Storm's suggested fog buried every dune. `withSkyPreset` multiplies a fogged preset's height by the current terrain preset's relief, and `withTerrainPreset` (`src/app/presetViews.ts`) passes the sky through `withFogForTerrain`, so the fog keeps its share of the land in either order (Storm then Dunes, or Dunes then Storm) and comes back when the user returns to full-height land. Relief is the preset's own (`TERRAIN_PRESETS[id].relief`), not the sculpted heightmap's maximum, so the functions stay pure and a brush stroke never moves the fog. Fog that is off is never moved, so Clear and the default atmosphere stay out of the link on Dunes too.

**`src/app/App.tsx`**: `onSkyPreset: (id) => updateScene((s) => withSkyPreset(s, id))`; `onAtmosphere: (patch) => updateScene((s) => ({ ...s, sky: withAtmosphere(s.sky, patch) }), { coalesceKey: atmosphereKey(patch) })`, one key per field so a Fog drag never merges with a Clouds drag; the gesture end reuses the existing `onSliderCommit` (`endCoalesce`). The `skyModel` memo passes `atmosphere: sky.atmosphere`.

**`src/ui/types.ts`**:

```ts
export interface SkyModel { /* preset, presets, sun, haze, cameraYaw, */ atmosphere: AtmosphereState }
export interface AtmospherePatch { clouds?: Partial<AtmosphereState['clouds']>; fog?: Partial<AtmosphereState['fog']> }
export interface StudioActions { /* … */ onAtmosphere(patch: AtmospherePatch): void }
```

**`src/ui/SkyPanel.tsx`** `Props` gain `onAtmosphere` and `onAtmosphereCommit`; **`src/ui/Studio.tsx`** passes `actions.onAtmosphere` and `actions.onSliderCommit`.

**`src/ui/lab/mockData.ts`** gives the mock sky an atmosphere (dusk's suggestion) and **`src/ui/lab/UiLab.tsx`** implements `onAtmosphere`, so the lab keeps typechecking.

**`src/render/renderTest.ts`** gains the hash options `cover`, `cloudh`, `fog`, `fogh` (each 0 to 1) and `atm=<sky id>` (start from that preset's suggestion), clamped through `normalizeScene`. The render module may not import `src/app`, so it does not use `withAtmosphere`. The header comment lists them.

## Correctness Properties

The properties below are spec-local invariants with descriptive names; the PRD's P1 to P4 keep their ids (the link round trip is P1 extended).

### AtmNorm-fill
For any input whose `sky.atmosphere` is absent, partially absent, of the wrong type or holds non-finite values, `normalizeScene` returns a scene with all four fields present, in range, and equal to `DEFAULT_ATMOSPHERE`'s value wherever the input had no readable number.

**Validates: Requirements 5.2, 5.7, 7.2**

### AtmNorm-clamp
For any input, each of the four fields of the normalized atmosphere is the input value clamped to `[MIN, MAX]` and snapped to the 0.001 grid (never `-0`).

**Validates: Requirements 5.3, 7.2**

### AtmNorm-idempotent
For any input, `normalizeScene(normalizeScene(input)).sky.atmosphere` deep-equals `normalizeScene(input).sky.atmosphere`, and survives a JSON round trip unchanged.

**Validates: Requirement 5.4**

### AtmLinkRoundTrip (P1)
For any normalized scene, including every atmosphere the sliders can set, `decodeScene(encodeScene(scene))` deep-equals `scene`; changing any one atmosphere value from its default puts the block in the link.

**Validates: Requirements 5.5, 7.1**

### AtmLinkOmitAtDefaults
A scene at the default atmosphere encodes to exactly the payload the previous encoder produced (the default scene, `GOLDEN_SCENE` and a storm scene), and the default link stays 51 characters.

**Validates: Requirement 5.5, R7.3**

### AtmPresetRange
For every `SkyPresetId`, the suggested atmosphere's four values are finite, in [0, 1] and already normalized.

**Validates: Requirements 4.2, 4.4**

### AtmUniformsFinite
For any sky preset, material, sun azimuth in [0, 360), elevation in [-4, 89], haze in [0, 1] and the four atmosphere values in [0, 1], every value `buildSceneUniforms` returns is finite, the cover is in [0, `OVERCAST_COVER`], the scale is positive, and `groundFog` is `[density, height * HEIGHT_SCALE]`.

**Validates: Requirement 6.5**

## Error Handling

- **Missing `atmosphere` on a loaded scene** (every link made before this feature): `normalizeScene` fills `DEFAULT_ATMOSPHERE`. Those links render exactly as before.
- **Out-of-range or unreadable values**: `gridNumber` clamps before snapping, and falls back to the field's default for non-finite or non-numeric input; a hostile getter on the block cannot throw (the existing `recordOrEmpty` guard).
- **NaN in GLSL**: the fog's optical depth is clamped at 0 before `exp`, the level-segment branch avoids dividing by a tiny `rd.y`, and the opacity is capped at `FOG_MAX_OPACITY`, so every pixel stays finite. `effectiveCloudCover` and `cloudAltitudeScale` clamp their input and have no division.
- **At the neutral default**: `effectiveCloudCover(cover, 0.5) === cover`, `cloudAltitudeScale(0.5) === 1` and the fog's optical depth is exactly 0, so every existing link renders as before.
- **Performance**: two inlined copies of a few exponentials per pixel; no new march, no new `cloudLayer`, `skyColor` or `shadeGround` call site. Measured in renderer/design.md: no change in preview fps, final time or compile time beyond the machine's noise.

## Testing Strategy

| Test | File | What it checks |
|------|------|----------------|
| AtmNorm-fill: an older scene gets the neutral default; each missing or unreadable field filled | `src/scene/validate.test.ts` | Absent, partial and wrong-type blocks; NaN, Infinity, null |
| AtmNorm-clamp (1000 runs) | `src/scene/validate.test.ts` | Each field clamped and on the grid, `sceneProblems` empty |
| AtmNorm-idempotent (1000 runs) | `src/scene/validate.test.ts` | Twice equals once; JSON-safe |
| AtmNorm-fill: never throws on hostile input | `src/scene/validate.test.ts` | A throwing getter, `fc.anything` blocks |
| Sky keys | `src/scene/validate.test.ts` | `['atmosphere', 'haze', 'preset', 'sun']` |
| Shared arbitraries | `src/scene/scene.arb.ts` | Wild atmosphere blocks in `arbRawScene`, plausible ones (absent, default, set, mixed) in `plausibleRawScene`; `sceneProblems` checks the keys, ranges and grid, so P1 and every scene property see non-default atmosphere |
| AtmLinkOmitAtDefaults | `src/scene/serialize.test.ts` | Default, golden and storm scenes encode to the previous commit's payloads; the default link is 51 characters |
| AtmLinkRoundTrip (P1), two tests | `src/scene/serialize.test.ts` | A foggy storm link, every slider value (300 runs); one changed field puts the block in the link |
| AtmPresetRange and the R4.2 table | `src/sky/presets.test.ts` | Suggested values in range and normalized; the table; Clear equals `DEFAULT_SCENE.sky.atmosphere` |
| AtmUniformsFinite (300 runs) | `src/render/render.test.ts` | Finite uniforms for every combination |
| Default atmosphere gives today's cloud tuple and no fog | `src/render/render.test.ts` | For each preset, `cloud` equals `[cover, softness, scale, stretch]`, `groundFog[0] === 0` |
| Density 0, any height, no fog | `src/render/render.test.ts` | `groundFog[0] === 0` |
| Clouds and Cloud height mappings | `src/render/render.test.ts` | 0 → none, 0.5 → preset, 1 → overcast, monotone; altitude scale 1 at 0.5, increasing |
| The light under a closing deck (R1.7) | `src/render/render.test.ts` | `overcastLight` exactly `{1, 1}` at coverage 0, 0.25 and 0.5, and the light, ambient and bounce uniforms equal there; past 0.5 less direct sun and more sky light at every step; at 100 % the light below the neutral, Storm above 0.85 of its sun, Clear under 0.5 |
| Preset pick applies sun, haze, clouds and fog in one undo step | `src/app/framing.test.ts` | Storm through the store; a copy of the preset's object; undo restores the sky |
| Every preset gives a normalized scene; Clear restores the default and its link | `src/app/framing.test.ts` | `withSkyPreset` for all four presets |
| `withAtmosphere` changes only the patched field, on the grid (300 runs) | `src/app/framing.test.ts` | Clamped and snapped like a link |
| A slider drag on one field is one undo step | `src/app/framing.test.ts` | Coalesced updates and `endCoalesce` |
| Preset fog on low land (R4.6) | `src/app/framing.test.ts` | Every preset on Dunes: normalized, fog below the relief (Storm `{0.4, 0.063}`), fog-free presets keep the default height, Clear restores the default |
| Fog keeps its share of the land on a terrain change (R4.6) | `src/app/framing.test.ts` | Storm over Peaks → Dunes 0.063 → Peaks 0.35; same relief or fog off: the very same sky object; `fogHeightFor` there and back within 0.0035 (300 runs) |
| Presets apply their atmosphere in the app | `scripts/e2e.mjs` | `sky preset <id> applies its sun, haze, clouds and fog` |
| Sun and Air pages | `scripts/e2e.mjs` | The Sun page first; the Air switch shows the five sliders instead of the dome |
| Storm on the Air sliders | `scripts/e2e.mjs` | The sliders show Storm's suggestion |
| Fog pixel diff on Storm | `scripts/e2e.mjs` | Fog 0 → 50 % changes the low frame (mean > 4 levels) but not the sky (under a quarter of that) |
| Cloud height and Clouds pixel diffs | `scripts/e2e.mjs` | 0 → 100 % each changes the sky |
| One undo step per Fog drag | `scripts/e2e.mjs` | Undo and redo through the top bar |
| Link round trip with clouds and fog | `scripts/e2e.mjs` | Same scene, same slider positions after reopening |
| Phone viewer opens a fogged link | `scripts/e2e.mjs` | Same scene, no Air controls, the fog visible against the same link without fog |
| Rack pages at 6 sizes | `scripts/e2e.mjs` | Both pages at 1280 x 900, 720, 630, 541, 1093 x 551 and 1024 x 768: core-flow controls, the page's own controls and Render on screen and unobstructed, no rack scrolling or overflow, every slab title on one line inside its head |
| What a screen reader meets | `scripts/e2e.mjs` | 1440 x 900: a tab list with Air selected and exactly one tab panel, Air's; 700 x 900 stacked editor: groups "Sun" and "Air", no tab, tab list or tab panel, no dangling `aria-labelledby` / `aria-controls` (Playwright `ariaSnapshot`) |
| Neutral default | `render-test.html`, by hand | Each preset (with its suggested sun and haze), Archipelago at dusk and a low camera over the water: preview and 1280 x 720 final pixel-identical to the previous commit |
| Smoke and look | `npm run smoke`, `render-test.html` | Each preset with its suggested atmosphere, thick valley fog at dusk, a heavy overcast storm, a clear day with a high thin deck, the eye inside the fog, a dive; no console errors |
| Budgets | `render-test.html#bench`, `#final&w=1280&h=720`, `#compile` | Recorded in renderer/design.md |

## Docs Touched

- **`.kiro/specs/sky/design.md`**: the Clouds bullet (cloud controls now exist), `SkyPresetDef.suggested`, `SkyState`.
- **`.kiro/specs/renderer/design.md`**: the atmosphere measurements (preview, final, compile, first lit frame).
- **`.kiro/steering/product.md`**: the status line (the cloud layer stretch goal is done).
- **`.kiro/steering/shaders.md`**: `applyAtmosphere` in the naming table.
- **`docs/architecture.md`**: `SkyPresetDef.suggested`, the atmosphere block in validate and serialize, the shader's single atmosphere pass, the paged slab, the e2e count, render-test options.
- **`.kiro/steering/tech.md`** and **`.kiro/steering/structure.md`**: the test tables, test and e2e counts, budgets measured.
- **`README.md`**: regenerated with `node scripts/readme-features.mjs` (a spec with ticked tasks moves out of "Planned"); the e2e count.

Made stale but not edited here, because another engineer owns it while this spec ships:

- **`.kiro/specs/objects/`** still describes the first atmosphere draft (finding ATM-CC-1): design.md line 19 ("`applyHaze` now calls `applyAtmosphere` and the sky lookup is followed by `fogSky`"), line 302 ("`applyHaze(col, ro, rd, t)` as for terrain ... Atmosphere's `fogSky` after the one sky lookup"), the X7 row at line 531, requirements.md R5.3 ("the same `applyHaze` as terrain") and tasks.md line 93. There is no `applyHaze` and there never was a `fogSky`. What objects should say instead: object hits fill the existing slots and leave through the one eye-ray `applyAtmosphere(col, ro, rd, tEye, 1.0)` in `renderScene`, with no new call site (shaders.md, "Haze and ground fog"); a secondary ray that ends in the sky uses `applyAtmosphere(sky, origin, dir, SKY_T, 0.0)`, as the water reflection does; R5.3 becomes "the same `applyAtmosphere` as terrain". The owner of the objects spec makes that edit before its shader task starts.

## Review response

One line per finding in `docs/reviews/spec-review/atmosphere.md`:

- **B1** Addressed: coverage is relative to the preset's deck with the neutral default 0.5 (`effectiveCloudCover`: 0 clear, 0.5 the preset's cover exactly, 1 overcast for every preset), written into the existing `uCloud.x`; the render test checks the default gives each preset today's exact cloud tuple, and the default renders were measured pixel-identical.
- **B2** Addressed: altitude is the deck's apparent height, mapped on the CPU to the `uCloud.z` projection scale with no world-space slab; we used `2^(1.4·(altitude − 0.5))` (exactly 1 at 0.5) rather than the suggested `mix(1.6, 0.6, altitude)`, because a larger scale gives smaller features, so a higher deck needs a larger scale, not a smaller one; tested at 0.5 and for monotonicity, and checked by eye (low deck: few big clouds; high deck: many small ones).
- **B3** Addressed: Sky & light became a paged slab with a Sun | Air switch (option 1, as the reusable mechanism of decisions.md item 4); R3.2 now cites app-shell R2.2; the slab got shorter at every tier (table above), and e2e probes both pages at 1280 x 900, 720, 630, 541 and 1093 x 551 with no rack overflow.
- **B4** Addressed through decisions.md item 2 rather than the optional field: the block is required in memory and present in `DEFAULT_SCENE`, and `encodeScene` leaves it out of the link at its default (`linkJson`), so the default link stays 51 characters, `GOLDEN_PAYLOAD` and the 64/200-character tests are unchanged, and `GOLDEN_SCENE` gained the default atmosphere.
- **M1** Addressed: no cloud shadows; the paragraph and its performance notes are gone.
- **M2** Addressed: one analytic height-fog integral in `groundFog`, applied only in `applyAtmosphere`, once for the eye ray (ground, water surface or sky over `SKY_T`) and once for the reflection; nothing in `shadeGround`, so the lake bed is not fogged twice, and the dive skips it; capped at `FOG_MAX_OPACITY = 0.85`; `FOG_DECAY = 30` from the stated target (under 5 % within 0.1 world units above the top); the density-0 uniform test is in render.test.ts.
- **M3** Addressed: `withSkyPreset` and `withAtmosphere` are pure functions in `src/app/skySun.ts`, called from `App.tsx`; `SkyModel.atmosphere`, `AtmospherePatch` and `StudioActions.onAtmosphere` in `src/ui/types.ts`; `SkyPanel` props, `Studio.tsx`, `mockData.ts` and `UiLab.tsx` updated; the commit reuses `onSliderCommit`; tested in framing.test.ts.
- **M4** Addressed: `scene.arb.ts` generates wild and plausible atmosphere blocks and `sceneProblems` checks their keys, ranges and grid, so P1 and the other scene properties see non-default atmosphere; the broken expectations were updated in the task that broke them (validate sky keys, presets, `GOLDEN_SCENE`, render.test literal, e2e preset check); render.test.ts passes the atmosphere directly (the render module cannot import `withAtmosphere` from `src/app`).
- **M5** Addressed: render-test.html takes `cover`, `cloudh`, `fog`, `fogh` and `atm`; the bench, final and compile numbers at the maximum (`sky=storm&cover=1&cloudh=1&fog=1&fogh=1`) are in renderer/design.md; the default-equivalence check was done by hand against the previous commit's build (pixel-identical), not automated, because e2e has no pre-change build to compare with.
- **M6** Addressed: tasks.md exists in the objects format (waves, requirements and tests per task), each task left the app working, and every task is ticked only after its check passed; the sample-gallery's `SAMPLE_SCENES` does not exist yet, so nothing there to update.
- **m1** Addressed: R6.6 now says the cloud cover and scale are computed in TypeScript (`effectiveCloudCover`, `cloudAltitudeScale`) and the fog constants are named once in sky.glsl; no CPU mirror is needed because nothing on the CPU consumes fog density.
- **m2** Addressed: R6.7 keeps the first lit frame within 3 s on a warm cache; `#compile` before and after (median preview 1794 → 1731 ms, final 2173 → 1935 ms) and the first lit frame on the built app (warm 0.16-0.90 s; cold, on a fresh profile that must compile the shaders, 2.3-3.2 s against HEAD's 2.2-2.4 s) are recorded in renderer/design.md.
- **m3** Addressed: R3.3 says the phone viewer renders no Sky panel and still renders a link's clouds and fog (e2e checks it); R3.4 says plain-words hint-strip hints and `aria-valuetext`, no keyboard shortcut; the phone note is unchanged.
- **m4** Addressed: the labels are Clouds, Cloud height, Fog and Fog height (testids `clouds`, `cloud-height`, `fog`, `fog-height`); there is no `uClouds`; the fog uniform is `uGroundFog` and its field `groundFog`.
- **m5** Addressed: the storm rationale says moderate valley fog, matching R4.2. The Docs Touched list first claimed to name every doc this spec makes stale and missed the objects spec (ATM-CC-1 below); it now lists that spec separately, as stale but owned elsewhere.

The cross-spec findings that name this spec (`cross-spec.md`), as settled by `decisions.md`:

- **X1** Addressed with M6 and m1. **X2** Addressed: the block is required and in `DEFAULT_SCENE` (decisions.md item 2), and the onSkyPreset literal was replaced by `withSkyPreset`. **X3** Addressed: sparse `linkJson` encoding, pinned by AtmLinkOmitAtDefaults. **X4** Addressed as B1 (relative coverage with a neutral 0.5, not absolute coverage filled from the preset), the decision in decisions.md item 3. **X5** Addressed: the Sun | Air paged slab, reusable by the Land | Objects and Brush | Shape switches. **X7** Addressed as M2; cloud shadows declined (no requirement asks for them). **X11** Addressed as M4. **X12** Addressed as M3. **X13** Addressed: render-test keys `cover`, `cloudh`, `fog`, `fogh`, `atm` (the spec's names, not `cov`/`alt`); objects and terrain-shaping add theirs. **X18** Addressed: two `applyAtmosphere` call sites replacing two `applyHaze` ones, no new `shadeGround`, `skyColor`, `cloudLayer` or `marchTerrain` call; the preview compile stayed within +15 % (it measured 4 % faster, inside the noise). **X19** Addressed: descriptive property names; the round trip is P1 extended, so no new global id. **X20** Addressed: the duplicate H1 is gone, and `scripts/readme-features.mjs` already lists a spec under "Planned" until a task is ticked.


The findings of the two independent verifications of the build (Nov 29), each reproduced before it was fixed (tasks 7.1 to 7.4):

- **ATM-CC-1** (objects spec names `applyHaze` and `fogSky`) Real, reproduced with a search: neither exists in `src/`. Not fixed in the objects spec, which another engineer is editing; recorded under Docs Touched above with the exact replacement wording, and in the build report for the orchestrator. shaders.md and architecture.md already describe the built code.
- **LAYOUT-1** (the "Sky & light" title wraps at 960-1100 px wide) Real, reproduced from 901 to 1100 px wide on both pages: the 244 px racks leave 88 px for a 106.5 px title. Fixed in `studio.css` (the paged slab's icon steps aside and its title does not wrap in that tier, which leaves about 2.5 px to spare at 1024 x 768); e2e now probes 1024 x 768 and fails any wrapped slab title or spilling head at all six sizes.
- **LOOK-1** (Clouds 100 % leaves the land in full sun and blue holes in the sky) Real, reproduced: in the default view the island's level did not move (109.8 → 110.8) and 3.5 % of the Clear sky stayed open. Fixed on the CPU with no GLSL change: `OVERCAST_COVER` 1 → 1.35 closes the sheet (0.0 % open), and `overcastLight` dims the direct sun and bounce and raises the sky light by the share of sky closed past the preset's deck (Clear's island 110 → 91). Both are exactly neutral at or below 0.5, re-checked pixel-identical against the previous commit; new example tests in render.test.ts; R1.5 and R1.7.
- **LOOK-2** (Fog height is not a share of the tallest peak; preset fog buries Dunes) Real, reproduced: Storm's fog (0.4 at 0.35) over Dunes (relief 0.18) left the dunes barely visible. The hint now says what the slider measures (the tallest a peak can be, Dunes under 20 %), and the app keeps preset fog in proportion to the terrain preset's relief, in both orders (`withSkyPreset`, `withFogForTerrain`): Storm over Dunes is 0.063, mist in the troughs; new framing.test.ts cases; R4.6.
- **A11Y-1** (the stacked editor exposes tab panels with no tabs) Real, reproduced with Playwright's `ariaSnapshot` at 700 x 900 and 1280 x 520. Fixed in `PagedSlab`: it reads `STACKED_QUERY` and, in the stacked editor, renders no tab list and each page as a named group; the CSS-only stacked rule moved to `.pages--all`. e2e checks the accessibility tree at 1440 x 900 (one tab list, one panel) and 700 x 900 (groups Sun and Air, no tab roles, no dangling references).
