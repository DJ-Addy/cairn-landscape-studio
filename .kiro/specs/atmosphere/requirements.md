# Requirements: Atmosphere

## Introduction

The Atmosphere feature extends Cairn's sky system with two classic landscape-studio controls absent from the existing haze slider: a user-controllable cloud deck and low-lying ground fog that pools in valleys. Both effects run in the same shared fragment shader used for preview and final render, so preview and final always agree. This closes the stretch-goal cloud layer noted in the PRD (until now fixed per-preset data with no user controls) and adds ground fog as a companion effect.

## Glossary

- **Cloud deck**: the procedural layer of clouds already drawn by each sky preset. The Coverage slider scales how dense that deck appears, from clear (0) through the preset's natural deck (0.5, the neutral default) up to fully overcast (1): a closed sheet, under which the sun on the land is dimmed. At the neutral default every existing scene renders exactly as it did before this feature.
- **Coverage**: the user-facing slider value in [0, 1] that drives cloud density. 0 = no clouds, 0.5 = the preset's own deck unchanged, 1 = fully overcast (a closed sheet).
- **Cloud height**: the user-facing slider value in [0, 1] that controls the apparent height of the cloud deck. It maps on the CPU to the projection scale passed in the existing `uCloud` uniform; it does not move a world-space slab.
- **Ground fog**: low-lying atmospheric scattering applied as a single analytic height-fog integral along the ray, in `applyAtmosphere` (`sky.glsl`), the one place where both the ground fog and the aerial haze are applied. It is distinct from the aerial haze controlled by the Haze slider.
- **Fog density**: how opaque the ground fog is, in [0, 1]; 0 = no fog.
- **Fog height**: the world height up to which the ground fog is concentrated, in heightmap units [0, 1]; 0 = at ground level only, 1 = extends to the top of the terrain scale. It is on the same scale as the water level, not a share of the current terrain's own height: the low Dunes preset tops out at 0.18.
- **AtmosphereState**: the sub-object on `SkyState` holding `clouds` (`coverage`, `altitude`) and `fog` (`density`, `height`). It is always present in memory (`normalizeScene` fills it for a link that has none) and left out of the encoded share link while all four values equal `DEFAULT_ATMOSPHERE`, so existing links are unaffected.
- **DEFAULT_ATMOSPHERE**: `{ clouds: { coverage: 0.5, altitude: 0.5 }, fog: { density: 0, height: 0.3 } }`. At these values every existing scene renders exactly as today.
- **Sky preset**: a named atmosphere (`SkyPresetId`: `clear`, `dusk`, `storm`, `bloodMoon`); each now also carries suggested `clouds` and `fog` values in its `suggested` block.
- **Paged slab**: a rack panel whose body holds several pages behind a selector switch in its head (`PagedSlab` in `src/ui/controls.tsx`), the reusable way to hold more controls in a rack that cannot grow (decisions.md item 4). Sky & light is the first: its pages are Sun and Air.

## Requirements

### Requirement 1: Cloud deck controls

**User Story:** As a user, I want to adjust how dense the sky's cloud cover is and how high the deck sits, so that I can dial from a clear sky to a dramatic overcast without changing the whole sky preset.

_Traces to PRD: Stretch goal "Cloud layer: one procedural cloud deck with coverage and height controls."_

#### Acceptance Criteria

1. THE SYSTEM SHALL expose a Clouds slider (testid `clouds`) that sets `sky.atmosphere.clouds.coverage` within [`CLOUD_COVERAGE_MIN`, `CLOUD_COVERAGE_MAX`] = [0, 1] and updates the live preview within one frame.
2. THE SYSTEM SHALL expose a Cloud height slider (testid `cloud-height`) that sets `sky.atmosphere.clouds.altitude` within [`CLOUD_ALTITUDE_MIN`, `CLOUD_ALTITUDE_MAX`] = [0, 1] and updates the live preview within one frame.
3. WHEN the user finishes one Clouds or Cloud height slider drag THE SYSTEM SHALL record it as one undo step.
4. WHEN `coverage` is 0 THE SYSTEM SHALL draw no clouds in the sky, with no visible artefact on terrain or water.
5. WHEN `coverage` increases from 0 to 1 THE SYSTEM SHALL show a visibly denser cloud deck in the sky region of both the preview and the final render, relative to the preset's natural deck at the neutral default of 0.5.
6. WHEN `altitude` changes THE SYSTEM SHALL move the apparent cloud deck higher or lower in the scene in a way that is visually distinct at different values.
7. WHEN `coverage` rises above 0.5 THE SYSTEM SHALL dim the sun's direct light on the land (and the light it bounces off the ground) and raise the sky light in proportion to the share of the sky the deck closes beyond the preset's own, so cast shadows soften under an overcast; at or below 0.5 the light SHALL be exactly the preset's, and at 1 the sky SHALL show no clear holes.

### Requirement 2: Ground fog controls

**User Story:** As a user, I want to add low-lying fog that pools in valleys, so that I can give the scene a moody, atmospheric depth without thickening the air everywhere.

_Traces to PRD: Atmosphere controls beyond the existing haze slider._

#### Acceptance Criteria

1. THE SYSTEM SHALL expose a Fog slider (testid `fog`) that sets `sky.atmosphere.fog.density` within [`FOG_DENSITY_MIN`, `FOG_DENSITY_MAX`] = [0, 1] and updates the live preview within one frame.
2. THE SYSTEM SHALL expose a Fog height slider (testid `fog-height`) that sets `sky.atmosphere.fog.height` within [`FOG_HEIGHT_MIN`, `FOG_HEIGHT_MAX`] = [0, 1] and updates the live preview within one frame.
3. WHEN the user finishes one Fog or Fog height slider drag THE SYSTEM SHALL record it as one undo step.
4. WHEN `density` is 0 THE SYSTEM SHALL draw no ground fog, leaving the lower terrain identical to the same scene with fog absent.
5. WHEN `density` is greater than 0 THE SYSTEM SHALL concentrate the fog effect below `fog.height` in world space, fading it out above that height so that mountain peaks remain visible while valleys fill.
6. WHEN `density` is greater than 0 THE SYSTEM SHALL tint the fog with the active sky preset's haze colour, so the fog reads as atmospheric rather than opaque.
7. WHEN fog density changes THE SYSTEM SHALL produce a detectable pixel-level difference in the preview, verifiable by the e2e fog check in `scripts/e2e.mjs`.

### Requirement 3: Atmosphere controls in the Sky & Light panel

**User Story:** As a user, I want the cloud and fog controls grouped in the Sky & Light panel, so that all atmosphere-related settings are in one place without navigating away.

_Traces to PRD: Interface rules, "no placeholder panels and no dead buttons"; "plain words in the interface."_

#### Acceptance Criteria

1. THE SYSTEM SHALL turn Sky & light into a paged slab with a "Sun | Air" switch in its head; the Sun page shows the existing sky dome and sun readout; the Air page shows the Haze slider and the four atmosphere sliders (Clouds, Cloud height, Fog, Fog height). The sky preset tiles remain visible at all times regardless of the active page, and flipping the switch does not move the panels below. In the stacked editor (which scrolls) both pages show at once, without the switch, and assistive technology meets them as two named groups (Sun, Air), never as tab panels without tabs.
2. WHILE a fine-pointer window is wider than 900 px and taller than 540 px THE SYSTEM SHALL keep every Atmosphere control, the Haze slider and the Render button on screen and unobstructed with no rack overflow (consistent with app-shell R2.2). The layout must pass e2e probes at 1280×900, 1280×720, 1280×630, 1280×541, 1093×551 and 1024×768, and the Sky & light title SHALL stay on one line beside its switch at every one of them.
3. WHILE the app shows the phone viewer layout THE SYSTEM SHALL not render the Atmosphere controls (PhoneStudio renders no SkyPanel), and a shared link's clouds and fog SHALL still render in the preview.
4. Each Atmosphere slider SHALL have a plain-words `hint` for the hint strip and announce its value through `aria-valuetext` (the existing Slider component), with no keyboard shortcut.
5. THE SYSTEM SHALL label the controls with plain words matching the Glossary: "Clouds", "Cloud height", "Fog", "Fog height". Tab switch testids: `sky-tab-sun`, `sky-tab-air`.

### Requirement 4: Sky presets suggest atmosphere values

**User Story:** As a user, I want picking a sky preset to also set sensible clouds and fog, so that one click gives me a fully composed atmosphere without manual tuning.

_Traces to PRD: Sky and light, "switch the whole atmosphere with one click"; sky spec Requirement 2._

#### Acceptance Criteria

1. WHEN the user picks a sky preset THE SYSTEM SHALL apply its suggested `clouds.coverage`, `clouds.altitude`, `fog.density` and `fog.height` values together with its sun, haze and sky colours, all in one undo step.
2. THE SYSTEM SHALL define suggested atmosphere values for all four presets as follows: `clear` suggests coverage=0.5 (the preset's natural deck), altitude=0.5, density=0 (no fog); `dusk` suggests coverage=0.5 (neutral deck), altitude=0.4, density=0.2 (light valley mist), height=0.25; `storm` suggests coverage=0.9 (near-total overcast), altitude=0.3, density=0.4 (moderate valley fog), height=0.35; `bloodMoon` suggests coverage=0.3 (thin high cloud), altitude=0.6, density=0 (no fog), height=0.3. For each preset, coverage=0.5 is the neutral value that reproduces the preset's current fixed cloud deck unchanged.
3. WHEN a preset has been applied THE SYSTEM SHALL let the user adjust Clouds, Cloud height, Fog and Fog height freely without changing the preset id.
4. THE SYSTEM SHALL ensure every sky preset's suggested `clouds` and `fog` values are within their defined ranges and already normalized, verified by `src/sky/presets.test.ts`.
5. WHEN each preset is rendered at 1280 x 720 THE SYSTEM SHALL produce a visually distinct atmosphere consistent with the preset's mood, confirmed by the smoke-test screenshot of each preset.
6. WHEN a sky preset with fog is picked on a terrain preset lower than full height, or a terrain preset is picked while fog is on, THE SYSTEM SHALL scale the fog height by the terrain preset's relief (its highest point before sculpting), so the fog keeps its share of the land: Storm over Dunes (relief 0.18) gives fog height 0.063, mist in the troughs rather than fog over every dune. Fog that is off SHALL be left alone, so a default atmosphere stays default.

### Requirement 5: Scene model extension and normalization

**User Story:** As a developer, I want clouds and fog in the scene model with safe defaults, so that old share links open correctly and new links round-trip exactly.

_Traces to PRD: Export and share, "a link that reopens the same scene"; tech rule, `normalizeScene` never throws._

#### Acceptance Criteria

1. THE SYSTEM SHALL add `atmosphere: AtmosphereState` as a required field of `SkyState` in `src/scene/types.ts`, present in `DEFAULT_SCENE` (decisions.md item 2), where `AtmosphereState = { clouds: { coverage: number; altitude: number }; fog: { density: number; height: number } }`.
2. WHEN `normalizeScene` receives a scene object whose `sky.atmosphere` field is absent or partially absent THE SYSTEM SHALL fill every missing sub-field from `DEFAULT_ATMOSPHERE` (`coverage`: 0.5, `altitude`: 0.5, `density`: 0, `height`: 0.3) rather than throwing.
3. WHEN `normalizeScene` receives `clouds.coverage`, `clouds.altitude`, `fog.density` or `fog.height` outside their defined ranges THE SYSTEM SHALL clamp each value into its range.
4. THE SYSTEM SHALL keep `normalizeScene` idempotent: calling it twice on any input produces the same `sky.atmosphere` as calling it once.
5. WHEN a scene's atmosphere equals `DEFAULT_ATMOSPHERE` THE SYSTEM SHALL omit the `atmosphere` key from the encoded payload, so that `encodeScene(DEFAULT_SCENE)` produces the same string as before this feature (51 characters) and `GOLDEN_PAYLOAD` in `serialize.test.ts` is unchanged.
6. THE SYSTEM SHALL add range constants `CLOUD_COVERAGE_MIN`, `CLOUD_COVERAGE_MAX`, `CLOUD_ALTITUDE_MIN`, `CLOUD_ALTITUDE_MAX`, `FOG_DENSITY_MIN`, `FOG_DENSITY_MAX`, `FOG_HEIGHT_MIN`, `FOG_HEIGHT_MAX` to `src/scene/constants.ts`.
7. WHEN `normalizeScene` is called with any input, including inputs with no atmosphere fields, hostile types or non-finite numbers, THE SYSTEM SHALL not throw, verified by the normalization property tests in `src/scene/validate.test.ts`.

### Requirement 6: Shader integration within GPU budget

**User Story:** As a user, I want clouds and ground fog to appear the same in the live preview and in the final render, so that the preview is a reliable guide to the final image.

_Traces to PRD: Live preview ≥ 30 fps on integrated GPU; Final render 1280 x 720 under 20 s; shaders.md one-shader rule._

#### Acceptance Criteria

1. THE SYSTEM SHALL implement the cloud deck coverage and cloud height adjustments entirely on the CPU in `buildSceneUniforms`, passing the results through the existing `uCloud` uniform; no new cloud-related GLSL is needed.
2. THE SYSTEM SHALL implement ground fog as a new `groundFog(ro, rd, t)` function in the existing shared fragment shader (`src/render/shaders/sky.glsl`), applied only through `applyAtmosphere` (which replaces `applyHaze`): once for the eye ray, whatever it meets (terrain, the water surface or the sky), and once for the water's reflection, so the same code path runs in preview and final and water, and any surface added later, receive it (decisions.md item 6). The lake bed's own shading and the underwater view get no fog.
3. WHILE rendering the live preview with clouds and fog enabled at their maximum values THE SYSTEM SHALL maintain at least 30 fps on a mid-range integrated GPU at the default preview scale.
4. WHILE rendering a final 1280 x 720 frame with clouds and fog enabled at their maximum values THE SYSTEM SHALL complete within 20 seconds.
5. WHEN the cloud and fog uniforms are assembled by `buildSceneUniforms` THE SYSTEM SHALL produce finite values for every combination of sky preset, `coverage`, `altitude`, `density` and `height`, verified by `src/render/render.test.ts`.
6. THE SYSTEM SHALL compute the effective cloud cover and scale in `buildSceneUniforms` (TypeScript: `effectiveCloudCover`, `cloudAltitudeScale`) and pass them through the existing `uCloud` uniform; the fog's GLSL constants (`FOG_DECAY`, `FOG_EXTINCTION`, `FOG_MAX_OPACITY`) are named once in `sky.glsl`.
7. THE SYSTEM SHALL maintain the first-lit-frame budget of within 3 s on a warm cache; shader compile cost before and after this feature SHALL be recorded in `renderer/design.md` using `render-test.html#compile`.

### Requirement 7: Atmosphere state travels with the scene

**User Story:** As a user who shares a link, I want the clouds and fog I set to come with the link, so that the person who opens it sees the same atmosphere.

_Traces to PRD: Export and share, "a link that reopens the same scene"; sky spec Requirement 5._

#### Acceptance Criteria

1. WHEN a scene containing non-default `atmosphere` values is saved to a link and loaded back THE SYSTEM SHALL restore `clouds.coverage`, `clouds.altitude`, `fog.density` and `fog.height` exactly, covered by the P1 property in `src/scene/serialize.test.ts`.
2. IF a loaded scene holds an `atmosphere` field with out-of-range or missing sub-fields THEN THE SYSTEM SHALL normalize it (clamp, fill defaults) instead of failing, as covered by the normalization property tests in `src/scene/validate.test.ts`.
3. WHEN a scene's atmosphere equals `DEFAULT_ATMOSPHERE` THE SYSTEM SHALL omit the `atmosphere` key from the encoded link, preserving backward compatibility with every existing shared link. The `LINK_DICTIONARY` in `src/scene/serialize.ts` SHALL NOT be edited.
