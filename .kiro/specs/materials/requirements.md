# Requirements: Materials and water

## Introduction

Materials give the terrain its character. Each of Cairn's five terrain materials paints the landscape in four layers, shore, mid, high and cliff, blended by height and slope, so one click turns the same mountain from alpine meadows and snow into red sandstone or black basalt. A water plane with an adjustable level floods the valleys and mirrors the terrain and sky.

This spec covers the PRD must-have **Materials and water**, done when: "5 terrain materials blended by height and slope; a water plane with adjustable level and reflections."

Property test from this spec: **P4** (blend weights sum to 1).

## Glossary

- **Layer**: one of the four looks inside a material: shore (low ground), mid (the body of the terrain), high (peaks), cliff (steep faces at any height).
- **Blend weights**: four non-negative numbers, one per layer, that say how much each layer contributes at a given height and slope.
- **Height**: terrain height in heightmap units [0, 1]. **Slope**: `1 - normal.y` in [0, 1].
- **Water level**: in heightmap units, within [`WATER_LEVEL_MIN`, `WATER_LEVEL_MAX`] = [0.02, 0.8] (below that the plane would meet the flat tile border; above it the default view would be underwater); world height `level · HEIGHT_SCALE`.

## Requirements

### Requirement 1: Five terrain materials

**User Story:** As a user, I want a handful of distinct, good-looking terrain materials, so that I can change the whole character of a landscape without painting it.

_Traces to PRD: Materials and water, "5 terrain materials"._

#### Acceptance Criteria

1. THE SYSTEM SHALL offer exactly five materials, `alpine`, `sandstone`, `basalt`, `tundra` and `moonstone`, each with a label, a one-line description and four layers (shore, mid, high, cliff).
2. WHEN the same scene is rendered with each material THE SYSTEM SHALL produce five clearly different looks.
3. THE SYSTEM SHALL define every material's colours and textures procedurally in Cairn's own code; no image textures are loaded.

### Requirement 2: Blending by height and slope (P4)

**User Story:** As a user, I want materials to follow the shape of the land, so that beaches sit by the water, rock shows on cliffs and snow caps the peaks.

_Traces to PRD: Materials and water, "blended by height and slope"; PRD property "Material blend weights sum to 1 at every height and slope."_

#### Acceptance Criteria

1. WHEN `blendWeights(height, slope, id)` is called with any height and slope, including values outside [0, 1] and including extremes, THE SYSTEM SHALL return four weights, each at least 0, that sum to 1 within ±1e-6. **(Property P4, `src/materials/blend.test.ts`.)**
2. WHEN height rises through a material's shore band and then its peak band THE SYSTEM SHALL move the weight from shore to mid and then from mid to high, smoothly and without visible seams.
3. WHEN slope rises through a material's cliff band THE SYSTEM SHALL move the weight towards the cliff layer at any height.
4. IF a material's band thresholds are equal or inverted THEN THE SYSTEM SHALL still return valid weights (no NaN, no negative weight).

### Requirement 3: Pick a material from spheres

**User Story:** As a user, I want to pick a material by looking at it, so that I know what I will get before I click.

_Traces to PRD: Materials and water; Design, "a tactile interface in the spirit of the original"._

#### Acceptance Criteria

1. THE SYSTEM SHALL show each material as a shaded sphere swatch drawn from the material's own layer colours.
2. WHEN the user picks a material THE SYSTEM SHALL apply it to the terrain in the live preview within one frame and record one undo step.
3. WHILE a material is selected THE SYSTEM SHALL mark its sphere as active.

### Requirement 4: Preview and final agree with the CPU mirror

**User Story:** As the builder, I want one definition of the blend, so that the preview, the final render and the tests can never disagree.

_Traces to PRD: Technical approach, "the preview and the final frame cannot drift apart"._

#### Acceptance Criteria

1. THE SYSTEM SHALL compute blend weights in the shader with the same formulas, clamping and layer order as `blendWeights` in `src/materials/blend.ts`.
2. WHEN the blend changes in either place THE SYSTEM SHALL change the other in the same change and pass P4.
3. WHEN the preview and the final render show the same scene THE SYSTEM SHALL show the same material layout.

### Requirement 5: Water on and off

**User Story:** As a user, I want to switch water on and off, so that I can choose between a lake landscape and a dry one.

_Traces to PRD: Materials and water, "a water plane"._

#### Acceptance Criteria

1. WHEN the user switches water on THE SYSTEM SHALL draw a flat water plane across the whole terrain at the current water level within one frame; IF that level would cover the whole terrain (at or above the preset's highest point, as with the Dunes sand sea under the default level) THEN the water SHALL come in at the preset's lagoon level instead (Dunes: 0.08), so the land still shows.
2. WHEN the user switches water off THE SYSTEM SHALL remove the water from the preview and the final render, keeping the level for when it comes back on.
3. WHEN the water toggle changes THE SYSTEM SHALL record one undo step.

### Requirement 6: Adjustable water level

**User Story:** As a user, I want to raise and lower the water, so that I can turn hills into islands or drain a lake into a valley.

_Traces to PRD: Materials and water, "adjustable level"._

#### Acceptance Criteria

1. WHEN the user moves the water level control THE SYSTEM SHALL set the level within [`WATER_LEVEL_MIN`, `WATER_LEVEL_MAX`] (0.02 to 0.8), switch the water on, and move the water plane in the preview within one frame.
2. WHEN the user finishes one drag of the level control THE SYSTEM SHALL record one undo step.
3. WHEN the water level, the water switch or the camera changes from the interface THE SYSTEM SHALL keep the camera's eye at least 0.05 above the water, raising the tilt (and the distance if needed) in the same update, so the view never goes under water from the UI.
4. IF a scene places the eye under the water (for example a shared link) THEN THE SYSTEM SHALL render a lit, tinted underwater view with the terrain fading into it, never a black or blank frame.

### Requirement 7: Water reflections

**User Story:** As a user, I want the water to mirror the mountains and the sky, so that the scene looks like a real lake at golden hour.

_Traces to PRD: Materials and water, "reflections"; Progressive render, "with shadows, haze and reflections"._

#### Acceptance Criteria

1. WHEN a camera ray hits the water THE SYSTEM SHALL reflect it about the water surface and shade the reflected ray against the terrain and the sky.
2. WHEN the view angle grows shallower THE SYSTEM SHALL make the water more reflective (Fresnel), and more transparent towards a deep-water colour when looking straight down.
3. WHEN terrain meets the water THE SYSTEM SHALL draw a clear, stable shoreline at every level in the range, with no water outline along the flat tile border and shoreline foam only where the shore is close, not across a shallow sea.
4. WHEN a final render is made with water on THE SYSTEM SHALL include the reflections in every pass.

### Requirement 8: Material and water travel with the scene

**User Story:** As a user who shares a link, I want the material and the water to come with it, so that the scene reopens as I left it.

_Traces to PRD: Export and share, "a link that reopens the same scene"._

#### Acceptance Criteria

1. WHEN a scene is saved to a link and loaded back THE SYSTEM SHALL restore the material id, the water toggle and the water level exactly (covered by property P1 in the export spec).
2. IF a loaded scene holds an unknown material id or an out-of-range water level THEN THE SYSTEM SHALL normalize it instead of failing.
