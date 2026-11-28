# Requirements: Terrain generator and sculpt brush

## Introduction

The terrain is the ground every Cairn scene stands on: a 256 x 256 heightmap grown from fractal noise, chosen from five presets or rerolled with a new seed, then shaped by hand with a raise, lower and smooth brush. The terrain is stored as a recipe (seed, preset and the brush strokes in order), so a share link can rebuild exactly the same landscape on any device.

This spec covers two PRD must-haves:

- **Terrain generator**, done when: "A 256 x 256 heightmap from fractal noise, with 5 presets and a randomize button; the same seed always gives the same terrain."
- **Sculpt brush**, done when: "Raise, lower and smooth with adjustable size; edits show in the preview within one frame."

Property tests from this spec: **P2** (determinism) and **P3** (brush bounds).

## Glossary

- **Heightmap**: `Float32Array` of `HEIGHTMAP_SIZE²` (256 x 256) values in [0, 1]; texel (x, y) is at index `y * 256 + x`.
- **Base heightmap**: the output of `generateBase(seed, preset)`, before any strokes.
- **Dab**: one application of the brush at one texel centre.
- **Stroke**: the dabs of one pointer drag, recorded as a `BrushStroke` (mode, radius, strength, dab centres).
- **Dirty rect**: the `DirtyRect` of texels a dab or stroke changed (inclusive min, exclusive max).

## Requirements

### Requirement 1: Fractal heightmap from a seed

**User Story:** As a hobbyist, I want a believable landscape the moment the page opens, so that I start from something worth rendering instead of a flat plane.

_Traces to PRD: Terrain generator, "A 256 x 256 heightmap from fractal noise"._

#### Acceptance Criteria

1. WHEN `generateBase(seed, preset)` is called THE SYSTEM SHALL return a `Float32Array` of length 65 536 laid out as `y * 256 + x`.
2. WHEN a base heightmap is generated THE SYSTEM SHALL keep every value finite and within [0, 1], peaking at the preset's `relief` (1 for every preset except Dunes).
3. WHEN a base heightmap is generated THE SYSTEM SHALL build it from multi-octave fractal noise, so that it shows large landforms and fine detail at the same time.
4. WHEN a base heightmap is generated on the target hardware THE SYSTEM SHALL finish in under 50 ms.
5. IF the seed is not a finite unsigned 32-bit integer THEN THE SYSTEM SHALL coerce it to one instead of throwing.

### Requirement 2: Five terrain presets

**User Story:** As a user, I want to choose between distinct kinds of landscape, so that I can pick a starting point that suits the image I have in mind.

_Traces to PRD: Terrain generator, "with 5 presets"._

#### Acceptance Criteria

1. THE SYSTEM SHALL offer exactly five presets, `peaks`, `mesa`, `dunes`, `archipelago` and `canyon`, each with a label and a one-line description in `TERRAIN_PRESETS`.
2. WHEN the user picks a preset THE SYSTEM SHALL rebuild the terrain from the current seed and the new preset and show it in the preview on the next frame after the rebuild.
3. WHEN two different presets are generated with the same seed THE SYSTEM SHALL produce visibly different landforms (for example sharp ridges, flat-topped mesas, wind-shaped dunes, islands in open water, a cut canyon).
4. WHEN the user picks a preset THE SYSTEM SHALL record the change as one undo step, starting afresh at the current seed (no strokes).
5. WHEN the user picks a preset THE SYSTEM SHALL frame the camera for it in the same undo step (tilt and distance from `PRESET_VIEWS`, yaw kept), so spires are seen low over the water, tablelands and gorges from higher up, and the dunes from low and close.
6. WHEN the Dunes preset is generated THE SYSTEM SHALL produce a sand sea: gentle relief (highest point 0.18), slopes no steeper than sand's angle of repose (`talus` 0.55, about 30°), so no material shows a snowline or cliff walls on it.
7. WHEN the user picks the Dunes preset THE SYSTEM SHALL also apply its suggested look in the same undo step (material Sandstone, water off, from `PRESET_LOOKS`); every other preset SHALL keep the current material and water.

### Requirement 3: Randomize

**User Story:** As a user, I want a Randomize button, so that I can roll new landscapes of the same kind until one looks right.

_Traces to PRD: Terrain generator, "a randomize button"._

#### Acceptance Criteria

1. WHEN the user presses Randomize THE SYSTEM SHALL pick a new unsigned 32-bit seed with `randomSeed()`, keep the current preset, and rebuild the terrain.
2. WHEN the user undoes a randomize THE SYSTEM SHALL restore the previous seed and the exact previous heightmap.
3. THE SYSTEM SHALL use `Math.random` only inside `randomSeed()`, never inside terrain generation.

### Requirement 4: Same seed, same terrain (P2)

**User Story:** As a user who shares a link, I want the person who opens it to see exactly my terrain, so that the link is a faithful copy of my scene.

_Traces to PRD: Terrain generator, "the same seed always gives the same terrain"; PRD property "The same seed and preset always produce the same heightmap."_

#### Acceptance Criteria

1. WHEN `generateBase` is called twice with the same seed and preset THE SYSTEM SHALL return heightmaps that are equal value for value. **(Property P2, `src/terrain/generate.test.ts`.)**
2. WHEN generation runs THE SYSTEM SHALL not depend on time, global mutable state, previous calls or the call order of presets.
3. WHEN the same seed and preset are generated in different JavaScript engines (desktop Chrome, Firefox, Safari on a phone) THE SYSTEM SHALL produce the same values, by using only exactly-rounded arithmetic in generation.

### Requirement 5: Raise, lower and smooth brush

**User Story:** As a user, I want to push up hills, carve valleys and soften rough spots by dragging on the terrain, so that the landscape becomes mine and not just a preset.

_Traces to PRD: Sculpt brush, "Raise, lower and smooth with adjustable size"._

#### Acceptance Criteria

1. WHEN the user drags on the terrain with the Raise tool THE SYSTEM SHALL lift the heights under the brush, most at the centre and fading smoothly to nothing at the radius.
2. WHEN the user drags on the terrain with the Lower tool THE SYSTEM SHALL lower the heights under the brush with the same falloff.
3. WHEN the user drags on the terrain with the Smooth tool THE SYSTEM SHALL move each height under the brush towards the average of its neighbours, weighted by the same falloff.
4. WHEN the user changes the brush size THE SYSTEM SHALL keep the radius an integer within [`BRUSH_RADIUS_MIN`, `BRUSH_RADIUS_MAX`] texels (2 to 48).
5. WHEN the user changes the brush strength THE SYSTEM SHALL keep it a multiple of 0.01 within [`BRUSH_STRENGTH_MIN`, `BRUSH_STRENGTH_MAX`].
6. WHILE a sculpt tool is active and the pointer is over the terrain THE SYSTEM SHALL show a brush ring of the current radius on the terrain under the pointer.
7. IF the pointer is not over the terrain THEN THE SYSTEM SHALL apply no dabs and hide the brush ring.

### Requirement 6: Sculpt edits show within one frame

**User Story:** As a user, I want the terrain to respond under the brush as I drag, so that sculpting feels like modelling clay rather than submitting a form.

_Traces to PRD: Sculpt brush, "edits show in the preview within one frame"._

#### Acceptance Criteria

1. WHEN a dab is applied during a drag THE SYSTEM SHALL draw the changed terrain in the same animation frame.
2. WHEN a dab is applied THE SYSTEM SHALL upload only the dab's dirty rect to the GPU (`updateHeightmap(h, rect)`), not the whole heightmap.
3. WHEN a dab and its patch upload run on the target hardware THE SYSTEM SHALL complete them in well under 4 ms.

### Requirement 7: Heights stay within 0 to 1 (P3)

**User Story:** As a user, I want sculpting to never break the terrain, however hard I push, so that I cannot create spikes through the sky or holes through the world.

_Traces to PRD property "No brush stroke pushes a height outside 0 to 1."_

#### Acceptance Criteria

1. WHEN any stroke (any mode, radius, strength and dab centres) is applied to any heightmap whose values are in [0, 1] THE SYSTEM SHALL leave every value in [0, 1]. **(Property P3, `src/terrain/brush.test.ts`.)**
2. WHEN a dab lies partly or wholly outside the heightmap THE SYSTEM SHALL clip it to the heightmap and never write outside the array.
3. WHEN `applyDab` changes texels THE SYSTEM SHALL return a dirty rect that contains every changed texel and lies within [0, 256) on both axes.

### Requirement 8: Strokes are recorded and replayed exactly

**User Story:** As a user, I want undo, redo and share links to reproduce my sculpting exactly, so that nothing I made is lost or altered.

_Traces to PRD: Export and share, "a link that reopens the same scene", applied to sculpted terrain._

#### Acceptance Criteria

1. WHEN the user releases the pointer after a drag THE SYSTEM SHALL commit the stroke as one `BrushStroke` holding the dab centres actually applied, as integer texel coordinates, and as one undo step.
2. WHEN `buildHeightmap(terrain)` replays the strokes over the base heightmap THE SYSTEM SHALL produce exactly the heightmap the user saw at the end of sculpting.
3. WHEN dabs are recorded during a drag THE SYSTEM SHALL space consecutive dab centres at least `dabSpacing(radius)` texels apart, so long drags stay small in a share link.
4. IF a scene's strokes hold more than 60 000 dab centres in total (`MAX_STROKE_POINTS`) or would cost more than `MAX_STROKE_WORK` (20 000 000 units of `strokeWork`) to replay THEN THE SYSTEM SHALL drop the oldest strokes during normalization until both caps hold, so links stay a usable length and replay in about 100 ms.
5. WHILE the user sculpts THE SYSTEM SHALL stop a stroke at the same caps and say so in a notice, so a session never holds more sculpting than its share link carries.

### Requirement 9: The brush lands under the cursor

**User Story:** As a user, I want the brush to act exactly where I point, from any camera angle, so that I can sculpt precisely.

_Traces to PRD: Sculpt brush._

#### Acceptance Criteria

1. WHEN the pointer moves over the viewport THE SYSTEM SHALL intersect the camera ray (`screenRay` with the preview's frame-fit `fovScale`, the same conventions as the shader) with the heightfield on the CPU using `pickTerrain`.
2. WHEN the ray hits the terrain THE SYSTEM SHALL return the hit's uv, texel coordinates and world position, and the dab SHALL be centred on that texel.
3. WHEN the ray misses the terrain (sky, beyond the edge) THE SYSTEM SHALL return `null`.
