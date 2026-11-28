# Requirements Document

# Requirements: Atmosphere

## Introduction

The Atmosphere feature extends Cairn's sky system with two classic landscape-studio controls absent from the existing haze slider: a procedural cloud deck with coverage and altitude knobs, and low-lying ground fog that pools in valleys and over water. Both effects are driven by the same fragment shader used for preview and final render, so preview and final always agree. This closes the stretch-goal cloud layer noted in the PRD (which today exists only as fixed per-preset data with no user controls) and adds ground fog as a companion effect.

## Glossary

- **Cloud deck**: a procedural layer of clouds at a configurable altitude, characterised by its coverage (how much sky is covered) and altitude (how high the base sits).
- **Coverage**: the fraction of the sky covered by the cloud deck, in [0, 1]; 0 = clear sky, 1 = fully overcast.
- **Altitude**: the height of the cloud deck base above the terrain origin, in heightmap units [0, 1]; 0 = ground level, 1 = maximum height.
- **Ground fog**: low-lying atmospheric scattering that pools in valleys and over water, distinct from the existing uniform haze.
- **Fog density**: how opaque the ground fog is, in [0, 1]; 0 = no fog, 1 = maximum fog.
- **Fog height**: the world height up to which the ground fog is concentrated, in heightmap units [0, 1]; 0 = at ground level only, 1 = extends to the top of the terrain scale.
- **AtmosphereState**: the new sub-object on `SkyState` holding `clouds` (`coverage`, `altitude`) and `fog` (`density`, `height`).
- **Sky preset**: a named atmosphere (`SkyPresetId`: `clear`, `dusk`, `storm`, `bloodMoon`); each now also carries suggested `clouds` and `fog` values.

## Requirements

### Requirement 1: Cloud deck controls

**User Story:** As a user, I want to adjust how much cloud covers the sky and how high it sits, so that I can set a dramatic overcast scene or a clear day without changing the whole sky preset.

_Traces to PRD: Stretch goal "Cloud layer: one procedural cloud deck with coverage and height controls."_

#### Acceptance Criteria

1. THE SYSTEM SHALL expose a Coverage slider that sets `sky.atmosphere.clouds.coverage` within [`CLOUD_COVERAGE_MIN`, `CLOUD_COVERAGE_MAX`] = [0, 1] and updates the live preview within one frame.
2. THE SYSTEM SHALL expose an Altitude slider that sets `sky.atmosphere.clouds.altitude` within [`CLOUD_ALTITUDE_MIN`, `CLOUD_ALTITUDE_MAX`] = [0, 1] and updates the live preview within one frame.
3. WHEN the user finishes one Coverage or Altitude slider drag THE SYSTEM SHALL record it as one undo step.
4. WHEN `coverage` is 0 THE SYSTEM SHALL draw no clouds in the sky, with no visible artefact on terrain or water.
5. WHEN `coverage` increases from 0 to 1 THE SYSTEM SHALL show a visibly denser cloud deck in the sky region of both the preview and the final render.
6. WHEN `altitude` changes THE SYSTEM SHALL move the cloud deck base higher or lower in the scene in a way that is visually distinct at different values.

### Requirement 2: Ground fog controls

**User Story:** As a user, I want to add low-lying fog that pools in valleys, so that I can give the scene a moody, atmospheric depth without thickening the air everywhere.

_Traces to PRD: Atmosphere controls beyond the existing haze slider._

#### Acceptance Criteria

1. THE SYSTEM SHALL expose a Fog Density slider that sets `sky.atmosphere.fog.density` within [`FOG_DENSITY_MIN`, `FOG_DENSITY_MAX`] = [0, 1] and updates the live preview within one frame.
2. THE SYSTEM SHALL expose a Fog Height slider that sets `sky.atmosphere.fog.height` within [`FOG_HEIGHT_MIN`, `FOG_HEIGHT_MAX`] = [0, 1] and updates the live preview within one frame.
3. WHEN the user finishes one Fog Density or Fog Height slider drag THE SYSTEM SHALL record it as one undo step.
4. WHEN `density` is 0 THE SYSTEM SHALL draw no ground fog, leaving the lower terrain identical to the same scene with the fog absent.
5. WHEN `density` is greater than 0 THE SYSTEM SHALL concentrate the fog effect below `fog.height` in world space, fading it out above that height so that mountain peaks remain visible while valleys fill.
6. WHEN `density` is greater than 0 THE SYSTEM SHALL tint the fog with the active sky preset's haze colour, so the fog reads as atmospheric rather than opaque.
7. WHEN fog density changes THE SYSTEM SHALL produce a detectable pixel-level difference in the preview, verifiable by the e2e fog check in `scripts/e2e.mjs`.

### Requirement 3: Atmosphere section in the Sky & Light panel

**User Story:** As a user, I want the cloud and fog controls grouped in the Sky & Light panel, so that all atmosphere-related settings are in one place without navigating away.

_Traces to PRD: Interface rules, "no placeholder panels and no dead buttons"; "plain words in the interface."_

#### Acceptance Criteria

1. THE SYSTEM SHALL add an "Atmosphere" section to the Sky & Light panel containing the Coverage, Altitude, Fog Density and Fog Height sliders.
2. WHILE the window height is at or below 760 px (the stacked-editor tightening tier from the app-shell spec) THE SYSTEM SHALL keep every Atmosphere control visible and reachable without sideways scrolling, using the same compact layout rules that govern the existing Sky & Light controls.
3. WHILE the app shows the phone viewer layout THE SYSTEM SHALL hide the Atmosphere editing controls and include them in the "editing needs a wider screen" notice.
4. THE SYSTEM SHALL show each slider's shortcut or value in its tooltip and expose the current value to assistive technology.
5. THE SYSTEM SHALL label the controls with plain words matching the Glossary: "Coverage", "Altitude", "Fog Density", "Fog Height".

### Requirement 4: Sky presets suggest atmosphere values

**User Story:** As a user, I want picking a sky preset to also set sensible clouds and fog, so that one click gives me a fully composed atmosphere without manual tuning.

_Traces to PRD: Sky and light, "switch the whole atmosphere with one click"; sky spec Requirement 2._

#### Acceptance Criteria

1. WHEN the user picks a sky preset THE SYSTEM SHALL apply its suggested `clouds.coverage`, `clouds.altitude`, `fog.density` and `fog.height` values together with its sun, haze and sky colours, all in one undo step.
2. THE SYSTEM SHALL define suggested atmosphere values for all four presets (`clear`, `dusk`, `storm`, `bloodMoon`): `clear` suggests no clouds and no fog; `dusk` suggests light cloud cover and light low fog; `storm` suggests heavy cloud cover and moderate fog; `bloodMoon` suggests thin high cloud and no fog.
3. WHEN a preset has been applied THE SYSTEM SHALL let the user adjust Coverage, Altitude, Fog Density and Fog Height freely without leaving the preset.
4. THE SYSTEM SHALL ensure every sky preset's suggested `clouds` and `fog` values are within their defined ranges and already normalized, verified by `src/sky/presets.test.ts`.
5. WHEN each preset is rendered at 1280 x 720 THE SYSTEM SHALL produce a visually distinct atmosphere consistent with the preset's mood, confirmed by the smoke-test screenshot of each preset.

### Requirement 5: Scene model extension and normalization

**User Story:** As a developer, I want clouds and fog in the scene model with safe defaults, so that old share links open correctly and new links round-trip exactly.

_Traces to PRD: Export and share, "a link that reopens the same scene"; tech rule, `normalizeScene` never throws._

#### Acceptance Criteria

1. THE SYSTEM SHALL add `atmosphere: { clouds: { coverage: number; altitude: number }; fog: { density: number; height: number } }` to `SkyState` in `src/scene/types.ts`.
2. WHEN `normalizeScene` receives a scene object whose `sky.atmosphere` field is absent or partially absent THE SYSTEM SHALL fill every missing sub-field with its default value (`coverage`: 0, `altitude`: 0.5, `density`: 0, `height`: 0.3) rather than throwing.
3. WHEN `normalizeScene` receives `clouds.coverage`, `clouds.altitude`, `fog.density` or `fog.height` outside their defined ranges THE SYSTEM SHALL clamp each value into its range.
4. THE SYSTEM SHALL keep `normalizeScene` idempotent: calling it twice on any input produces the same result as calling it once.
5. FOR ALL normalized scenes with non-default atmosphere values, THE SYSTEM SHALL encode then decode the scene to exactly the same scene (P1 link round-trip), without editing `LINK_DICTIONARY`.
6. THE SYSTEM SHALL add range constants `CLOUD_COVERAGE_MIN`, `CLOUD_COVERAGE_MAX`, `CLOUD_ALTITUDE_MIN`, `CLOUD_ALTITUDE_MAX`, `FOG_DENSITY_MIN`, `FOG_DENSITY_MAX`, `FOG_HEIGHT_MIN`, `FOG_HEIGHT_MAX` to `src/scene/constants.ts`.
7. WHEN `normalizeScene` is called with any input, including inputs that contain no atmosphere fields, THE SYSTEM SHALL not throw, verified by the normalization property tests in `src/scene/validate.test.ts`.

### Requirement 6: Shader integration within GPU budget

**User Story:** As a user, I want clouds and ground fog to appear the same in the live preview and in the final render, so that the preview is a reliable guide to the final image.

_Traces to PRD: Live preview ≥ 30 fps on integrated GPU; Final render 1280 x 720 under 20 s; shaders.md one-shader rule._

#### Acceptance Criteria

1. THE SYSTEM SHALL implement the cloud deck and ground fog in the existing shared fragment shader, never in a separate shader, so the same code path runs in preview and final.
2. WHEN cloud coverage changes THE SYSTEM SHALL produce a detectable pixel-level difference in both the preview and the final render, verified by the e2e cloud check in `scripts/e2e.mjs`.
3. WHILE rendering the live preview with clouds and fog enabled at their maximum values THE SYSTEM SHALL maintain at least 30 fps on a mid-range integrated GPU at the default preview scale.
4. WHILE rendering a final 1280 x 720 frame with clouds and fog enabled at their maximum values THE SYSTEM SHALL complete within 20 seconds.
5. WHEN the cloud and fog uniforms are assembled by `buildSceneUniforms` THE SYSTEM SHALL produce finite values for every combination of sky preset, `coverage`, `altitude`, `density` and `height`, verified by `src/render/render.test.ts`.
6. IF any new blending or density calculation for clouds or fog appears in GLSL THEN THE SYSTEM SHALL provide a matching TypeScript function in the CPU codebase, following the CPU-mirror rule in `shaders.md`.

### Requirement 7: Atmosphere state travels with the scene

**User Story:** As a user who shares a link, I want the clouds and fog I set to come with the link, so that the person who opens it sees the same atmosphere.

_Traces to PRD: Export and share, "a link that reopens the same scene"; sky spec Requirement 5._

#### Acceptance Criteria

1. WHEN a scene containing non-default `atmosphere` values is saved to a link and loaded back THE SYSTEM SHALL restore `clouds.coverage`, `clouds.altitude`, `fog.density` and `fog.height` exactly, covered by the P1 property in `src/scene/serialize.test.ts`.
2. IF a loaded scene holds an `atmosphere` field with out-of-range or missing sub-fields THEN THE SYSTEM SHALL normalize it (clamp, fill defaults) instead of failing, as covered by the normalization property tests in `src/scene/validate.test.ts`.
3. THE SYSTEM SHALL not edit `LINK_DICTIONARY` in `src/scene/serialize.ts`; backward compatibility with existing links is preserved by `normalizeScene` filling defaults for absent fields.
