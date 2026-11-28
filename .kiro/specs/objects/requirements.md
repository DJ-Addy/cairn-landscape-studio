# Requirements: Primitive objects

## Introduction

Primitive objects place geometric shapes directly in the landscape and render them through the same ray marcher as the terrain, so they cast shadows, appear in water reflections and fade into haze alongside the mountains. This spec covers the PRD stretch item **Primitive objects**: "Spheres and stacked stones placed on the terrain and included in the render," expanded to a classic set of six kinds — sphere, cube, cylinder, cone, torus, and a stacked-stones cairn — with six object-specific materials and an Objects panel in the studio.

Property test from this spec: **P5** (objects survive the link round-trip and normalize idempotently).

## Glossary

- **Object kind**: the shape of a placed object; one of `sphere`, `cube`, `cylinder`, `cone`, `torus`, `cairn`.
- **Object material**: a surface finish applied to objects; one of `mirrorChrome`, `clearGlass`, `gold`, `polishedStone`, `matteClay`, `checker`. Separate from the terrain material.
- **SDF (signed distance function)**: a function that returns the signed distance from a point to a surface; negative inside, zero on the surface, positive outside. Used both in the GLSL shader and in the CPU picking mirror.
- **AABB (axis-aligned bounding box)**: an axis-aligned box enclosing an object, used to skip objects whose bounding volume a ray misses.
- **UV position**: terrain-space coordinates `(u, v)` in [0, 1], where (0, 0) is one corner of the tile and (1, 1) the opposite.
- **Lift**: extra world-space height added above the terrain surface, so an object can float or be half-buried.
- **Objects panel**: the studio panel where objects are added, listed, selected, edited and deleted.

## Requirements

### Requirement 1: Place and arrange objects

**User Story:** As a user, I want to add primitive shapes to my landscape and position them, so that I can dress a scene with rocks, pillars, arches or the eponymous stone cairn.

_Traces to PRD: Primitive objects, "Spheres and stacked stones placed on the terrain."_

#### Acceptance Criteria

1. WHEN the user clicks an add button for a kind THE SYSTEM SHALL add one object of that kind near the centre of the terrain (u = 0.5, v = 0.5), with default size, zero lift, zero yaw and the `polishedStone` material, up to the limit of `OBJECT_COUNT_MAX` (12) objects.
2. WHEN `OBJECT_COUNT_MAX` objects are already placed THE SYSTEM SHALL disable the add buttons and SHALL NOT add further objects.
3. WHEN the user drags a selected object in the viewport THE SYSTEM SHALL move it across the terrain surface, updating `u` and `v` as the pointer moves, coalescing the drag into one undo step, and committing the step when the pointer is released.
4. WHEN an object is placed or moved THE SYSTEM SHALL set its world-space base at the terrain height at `(u, v)` plus `lift`, so it rests on the terrain surface by default.
5. WHEN the user presses the Delete key while an object is selected THE SYSTEM SHALL remove it and record the removal as one undo step.
6. WHEN the user clicks Duplicate THE SYSTEM SHALL add a copy of the selected object offset slightly in `u` and `v` (by 0.03 each) and record it as one undo step.
7. WHEN the user adds, deletes, duplicates or moves an object THE SYSTEM SHALL update the live preview within one frame.

### Requirement 2: Select and edit objects

**User Story:** As a user, I want to click an object in the viewport to select it and change its look, so that I can tune each shape individually without leaving the preview.

_Traces to PRD: Primitive objects, "placed on the terrain and included in the render."_

#### Acceptance Criteria

1. WHEN the user clicks in the viewport and a CPU ray from that click hits an object THE SYSTEM SHALL select the nearest hit object and show its properties in the Objects panel.
2. WHEN the user clicks in the viewport and no object is hit THE SYSTEM SHALL deselect any currently selected object.
3. WHEN an object is selected THE SYSTEM SHALL show size, lift and yaw sliders for it, each within its defined range: size in [`OBJECT_SIZE_MIN`, `OBJECT_SIZE_MAX`] (0.02 to 0.4 world units), lift in [`OBJECT_LIFT_MIN`, `OBJECT_LIFT_MAX`] (0 to 0.5 world units), yaw in [0, 360).
4. WHEN the user changes a slider THE SYSTEM SHALL update the object in the scene and reflect the change in the preview within one frame, coalescing the drag into one undo step per gesture.
5. WHEN the user picks an object material THE SYSTEM SHALL apply it to the selected object, update the preview within one frame and record it as one undo step.
6. WHEN no object is selected THE SYSTEM SHALL hide the per-object controls (sliders, material picker) rather than showing them disabled.

### Requirement 3: Six object kinds

**User Story:** As a user, I want a range of primitive shapes, so that I can build varied scenes from simple geometry.

_Traces to PRD: Primitive objects, "Spheres and stacked stones placed on the terrain."_

#### Acceptance Criteria

1. THE SYSTEM SHALL offer the following object kinds with Cairn-drawn icons in the add panel: `sphere` (a round ball), `cube` (a box), `cylinder` (a column), `cone` (a pointed peak), `torus` (a ring), `cairn` (three stacked rounded stones, an homage to the product's name and imagery).
2. WHEN each kind is rendered THE SYSTEM SHALL use its signed distance function both in the GLSL shader and in the CPU picking mirror (`src/objects/sdf.ts`), and the two must agree to within floating-point precision.
3. THE SYSTEM SHALL draw no icons, shapes or labels copied from any other program; all icons are Cairn's own.

### Requirement 4: Six object materials

**User Story:** As a user, I want special surface finishes for objects that go beyond terrain materials, so that I can place a chrome sphere or glass ring in my landscape.

_Traces to PRD: Primitive objects, "included in the render."_

#### Acceptance Criteria

1. THE SYSTEM SHALL offer these six object materials, each with a swatch that reads as a lit sphere: `mirrorChrome` (perfect mirror reflection), `clearGlass` (one refraction bounce), `gold` (warm metallic), `polishedStone` (cool matte with a soft sheen), `matteClay` (flat warm diffuse), `checker` (two-tone procedural checkerboard on the object surface).
2. WHEN `mirrorChrome` is applied THE SYSTEM SHALL reflect the terrain and sky in the object surface using a single reflected ray in the shader.
3. WHEN `clearGlass` is applied THE SYSTEM SHALL compute one refraction bounce through the object surface in the shader.
4. WHEN `checker` is applied THE SYSTEM SHALL compute the two-tone pattern from the object-local surface coordinates, with no external textures.
5. THE SYSTEM SHALL show swatches for all six materials in the Objects panel; each swatch is a CSS gradient that reads as a lit sphere in that material, consistent with how terrain material swatches are drawn.

### Requirement 5: Objects in the render

**User Story:** As a user, I want objects to look like they belong in the scene, so that my composed image shows shadows, reflections and haze on and around them.

_Traces to PRD: Primitive objects, "included in the render"; Progressive render, "with shadows, haze and reflections."_

#### Acceptance Criteria

1. WHEN the scene is rendered THE SYSTEM SHALL include all placed objects in both the live preview and the final 1280 x 720 render, via the same fragment shader, with no separate object-only pass.
2. WHEN the sun is above the horizon THE SYSTEM SHALL cast a shadow from each object onto the terrain and onto other objects, using the same shadow ray march as terrain shadows.
3. WHEN haze is non-zero THE SYSTEM SHALL apply distance-based haze to objects exactly as it does to terrain, so a distant object fades the same way.
4. WHEN water is enabled THE SYSTEM SHALL include objects in the water reflection ray, so objects above the water line appear mirrored in the water surface.
5. WHEN the preview and the final render show the same scene THE SYSTEM SHALL produce the same objects, materials and shadows in both, because they share one shader.
6. WHEN no objects are placed THE SYSTEM SHALL produce a render identical to one rendered before this feature existed, so the terrain-only path has zero overhead when the object list is empty.

### Requirement 6: Performance with 12 objects

**User Story:** As a user who has filled the scene with objects, I want the preview and render to remain fast, so that the experience does not degrade as I add shapes.

_Traces to PRD: Performance budgets; Primitive objects._

#### Acceptance Criteria

1. WHEN 12 objects are placed THE SYSTEM SHALL maintain a live preview of at least 30 fps on the integrated AMD Radeon GPU at the default preview scale.
2. WHEN 12 objects are placed THE SYSTEM SHALL complete a 1280 x 720 final render in under 20 seconds on the integrated AMD Radeon GPU (target: under 10 s with 12 objects of any size, allowing headroom from the current 3.9–4.1 s baseline).
3. THE SYSTEM SHALL not exceed the WebGL2 minimum guaranteed uniform count when uploading 12 objects' parameters.

### Requirement 7: Objects panel layout

**User Story:** As a user at a desktop, I want an Objects panel that fits into the studio layout at every size, so that adding and editing objects does not break the interface.

_Traces to PRD: Interface rules; app-shell spec layout._

#### Acceptance Criteria

1. THE SYSTEM SHALL show the Objects panel in the left rack, below Sculpt and above Material in the three-column studio, and appended below the other panels in the stacked single-column layout.
2. WHEN the viewport is at or below 540 px tall (the stacked-editor tiers) THE SYSTEM SHALL keep the Objects panel usable without the panel scrolling off screen.
3. WHEN a coarse-pointer device at most 940 px wide or 500 px tall is detected (the phone viewer) THE SYSTEM SHALL show objects in the render but hide the Objects panel editing controls, consistent with how sculpting is hidden on phones.
4. THE SYSTEM SHALL present the add-object buttons, the object list and the per-object controls without any dead buttons; a control that cannot act in the current state is hidden or disabled with a visible reason.

### Requirement 8: Objects travel with the scene

**User Story:** As a user who shares a link, I want my placed objects to come with it, so that the recipient sees the same composed scene.

_Traces to PRD: Export and share, "a link that reopens the same scene"; property P1._

#### Acceptance Criteria

1. WHEN a scene with objects is encoded and decoded THE SYSTEM SHALL restore every object's kind, position, lift, size, yaw and material exactly. **(Property P5, `src/objects/sdf.test.ts`.)**
2. WHEN a share link created before this feature is opened THE SYSTEM SHALL open with an empty object list (`objects: []`), because `normalizeScene` fills the missing field.
3. WHEN a decoded scene contains more than `OBJECT_COUNT_MAX` objects THE SYSTEM SHALL keep only the first `OBJECT_COUNT_MAX` and discard the rest.
4. WHEN a decoded object has an unknown kind, unknown material, or any field outside its valid range THE SYSTEM SHALL normalize it (default kind, clamp ranges, default material) rather than discarding or crashing.
5. WHEN the objects field is present and valid THE SYSTEM SHALL keep property P1 intact: `decodeScene(encodeScene(s))` deep-equals `s` for any normalized scene `s` including its objects.
