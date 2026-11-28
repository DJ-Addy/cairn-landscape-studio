# Requirements Document

## Feature: Terrain shaping controls

## Introduction

The terrain shaping controls let users tune the character of a generated landscape before they reach for the sculpt brush. Three parameters apply to the generated base heightmap, in a deterministic post-processing pass that runs between `generateBase` and the replay of brush strokes:

- **Roughness** scales fine fractal detail in the base. At the neutral value the terrain is unchanged from today; higher values amplify high-frequency octaves; lower values suppress them.
- **Erosion** runs a deterministic hydraulic-style erosion pass that carves gullies and deposits sediment. At 0 it is a no-op; at maximum it produces visible drainage channels.
- **Terraces** quantises height bands into flat steps. The step count sets how many bands there are (0 = off); Terrace Strength blends continuously between un-terraced and fully terraced output.

The four parameters are stored as a new `terrain.shape` sub-object on `TerrainState`. All fields default to their neutral values so old share links decode correctly and render exactly as before.

This spec extends two existing PRD properties: **P1** (share-link round-trip) and **P2** (determinism). The extended P2 is renamed to reflect its new scope: "same seed, preset **and shape** give the same heightmap."

## Glossary

- **Shape pass**: the deterministic post-processing step that applies roughness, erosion and terracing to a generated base heightmap before strokes are replayed.
- **TerrainShapeState**: the four-field sub-object `{ roughness, erosion, terraces, terraceStrength }` stored at `terrain.shape`.
- **DEFAULT_SHAPE**: the neutral values for all four fields: `roughness` at its neutral (1.0), `erosion` 0, `terraces` 0, `terraceStrength` 0.
- **Roughness**: a multiplier on the high-frequency octave contribution in the shape pass, in [`SHAPE_ROUGHNESS_MIN`, `SHAPE_ROUGHNESS_MAX`] (0.0 to 2.0, neutral 1.0).
- **Erosion**: hydraulic erosion strength in [`SHAPE_EROSION_MIN`, `SHAPE_EROSION_MAX`] (0.0 to 1.0, default 0).
- **Terraces**: integer step count in [`SHAPE_TERRACES_MIN`, `SHAPE_TERRACES_MAX`] (0 to 12, default 0; 0 means off).
- **Terrace Strength**: blend between un-terraced and fully terraced output in [`SHAPE_TERRACE_STRENGTH_MIN`, `SHAPE_TERRACE_STRENGTH_MAX`] (0.0 to 1.0, default 0.0).
- **Shape section**: the "Shape" UI section in the Terrain panel, below the preset/randomize controls and above Sculpt.

## Requirements

### Requirement 1: Roughness control

**User Story:** As a user, I want to dial the roughness of my terrain up or down, so that I can make smooth rolling hills or jagged crags from the same preset without picking a new seed.

_Traces to PRD: Terrain generator, "5 presets … the same seed always gives the same terrain."_

#### Acceptance Criteria

1. WHEN the user moves the Roughness slider THE System SHALL update `terrain.shape.roughness` within [`SHAPE_ROUGHNESS_MIN`, `SHAPE_ROUGHNESS_MAX`] (0.0 to 2.0) and rebuild the heightmap.
2. WHEN `terrain.shape.roughness` equals the neutral value (1.0) THE System SHALL produce a heightmap identical, value for value, to the heightmap produced before this feature was added (the existing preset output).
3. WHEN `terrain.shape.roughness` is above the neutral value THE System SHALL add more high-frequency detail to the generated base; WHEN it is below the neutral value THE System SHALL suppress it, leaving large landforms intact.
4. WHEN the roughness shape pass runs THE System SHALL keep every output value in [0, 1].
5. WHEN the user finishes one Roughness drag THE System SHALL record one undo step.

### Requirement 2: Erosion control

**User Story:** As a user, I want to apply erosion to my terrain, so that ridges develop drainage channels and valleys look like water carved them.

_Traces to PRD: Terrain generator, "A 256 x 256 heightmap from fractal noise."_

#### Acceptance Criteria

1. WHEN the user moves the Erosion slider THE System SHALL update `terrain.shape.erosion` within [`SHAPE_EROSION_MIN`, `SHAPE_EROSION_MAX`] (0.0 to 1.0) and rebuild the heightmap.
2. WHEN `terrain.shape.erosion` is 0 THE System SHALL produce a heightmap identical, value for value, to the un-eroded base (the erosion pass is a no-op at 0).
3. WHEN `terrain.shape.erosion` is at its maximum THE System SHALL produce visible drainage channels (gullies running downslope, sediment deposited at the foot of slopes).
4. WHEN the erosion shape pass runs THE System SHALL keep every output value in [0, 1].
5. WHEN the user finishes one Erosion drag THE System SHALL record one undo step.
6. WHEN generation with erosion at maximum runs on the target hardware THE System SHALL complete within the stated timing budget (see design.md §Timing).

### Requirement 3: Terrace control

**User Story:** As a user, I want to quantise my terrain into flat steps, so that I can get a layered, stylised look or model horizontally bedded strata.

_Traces to PRD: Terrain generator, "5 presets."_

#### Acceptance Criteria

1. WHEN the user sets Terraces to 0 THE System SHALL produce a heightmap identical, value for value, to the un-terraced base (the terracing pass is a no-op when `terraces` is 0).
2. WHEN the user sets Terraces to a positive integer THE System SHALL divide the height range into that many equal bands and blend each band's output towards flat steps according to `terrain.shape.terraceStrength`.
3. WHEN `terrain.shape.terraceStrength` is 0 THE System SHALL produce un-terraced output regardless of the `terraces` value.
4. WHEN `terrain.shape.terraceStrength` is 1 and `terraces` is positive THE System SHALL produce fully quantised output: each step is a flat tread joined by an S-shaped riser.
5. THE System SHALL keep `terrain.shape.terraces` an integer within [`SHAPE_TERRACES_MIN`, `SHAPE_TERRACES_MAX`] (0 to 12).
6. THE System SHALL keep `terrain.shape.terraceStrength` within [`SHAPE_TERRACE_STRENGTH_MIN`, `SHAPE_TERRACE_STRENGTH_MAX`] (0.0 to 1.0).
7. WHEN the terracing shape pass runs THE System SHALL keep every output value in [0, 1].
8. WHEN the user finishes one Terraces or Terrace Strength gesture THE System SHALL record one undo step.

### Requirement 4: Shape section in the Terrain panel

**User Story:** As a user, I want the shaping controls in the Terrain panel alongside the preset and randomize buttons, so that I can shape a terrain in one place without switching panels.

_Traces to PRD: Interface rules, "no placeholder panels and no dead buttons."_

#### Acceptance Criteria

1. THE System SHALL show a "Shape" section in the Terrain panel, below the preset/randomize controls and above the Sculpt section.
2. THE System SHALL show a Roughness slider, an Erosion slider and a Terraces control (integer steps) in the Shape section.
3. WHILE `terrain.shape.terraces` is 0 THE System SHALL hide the Terrace Strength slider; WHEN `terrain.shape.terraces` is positive THE System SHALL show it.
4. WHEN the user moves any Shape slider or control THE System SHALL debounce the terrain rebuild so that every intermediate value during a drag triggers a rebuild after a short delay, keeping the preview responsive without rebuilding on every pixel of travel.
5. WHEN any Shape control value changes THE System SHALL also rebuild the preset thumbnails with the new shape settings.
6. WHEN the user picks a terrain preset THE System SHALL reset `terrain.shape` to `DEFAULT_SHAPE` in the same undo step as the preset change.

### Requirement 5: Same seed, preset and shape give the same heightmap (P2 extended)

**User Story:** As a user who shares a link, I want the terrain shaping settings to travel with the link, so that the recipient sees exactly my landscape.

_Traces to PRD: Terrain generator, "the same seed always gives the same terrain"; PRD property P2._

#### Acceptance Criteria

1. WHEN `generateBase` (and the shape pass) are called twice with the same seed, preset and `TerrainShapeState` THE System SHALL return heightmaps that are equal value for value. **(Property P2 extended, `src/terrain/generate.test.ts`.)**
2. WHEN generation runs THE System SHALL not depend on time, global mutable state, previous calls or call order.
3. WHEN the same seed, preset and shape are generated in different JavaScript engines THE System SHALL produce the same values, by using only exactly-rounded arithmetic (`+ - * /`, `Math.sqrt`, `Math.floor`, `Math.imul`, integer ops) in every shaping step. No `Math.sin`, `Math.exp`, `Math.pow` or `Math.random` inside generation.

### Requirement 6: Shape state travels with the scene (P1 extended)

**User Story:** As a user who shares a link, I want my shaping settings to come with it, so that the person who opens it sees the same landscape I made.

_Traces to PRD: Export and share, "a link that reopens the same scene"; PRD property P1._

#### Acceptance Criteria

1. WHEN a scene is saved to a link and loaded back THE System SHALL restore `terrain.shape.roughness`, `terrain.shape.erosion`, `terrain.shape.terraces` and `terrain.shape.terraceStrength` exactly (covered by property P1 in the export spec, `src/scene/serialize.test.ts`).
2. WHEN a scene link produced before this feature was added is opened THE System SHALL fill the missing `terrain.shape` with `DEFAULT_SHAPE` and render the terrain exactly as it looked before this feature existed.
3. IF a loaded scene holds out-of-range shape values THEN THE System SHALL normalize them (clamp, snap to grid) instead of failing.
4. WHEN `normalizeScene` is called on any input THE System SHALL fill missing or invalid `terrain.shape` fields from `DEFAULT_SHAPE` without throwing.
