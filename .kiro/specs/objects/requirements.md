# Requirements: Primitive objects

## Introduction

Primitive objects put simple shapes in the landscape: six kinds (sphere, cube, cylinder, cone, an upright ring and a stacked-stone cairn) in six finishes (chrome, glass, gold, polished stone, matte clay and checker). They are drawn by the same ray-march shader as the terrain, so they cast and catch shadows, show in the water, fade into the haze and fog, and look the same in the live preview and the final render. They are placed, selected and moved on an Objects page of the left rack, and they travel in the share link. This closes the PRD stretch item **Primitive objects** ("Spheres and stacked stones placed on the terrain and included in the render") with closer parity of function to the classic studios, in Cairn's own names, icons and layout.

Property test from this spec: **P5** (a scene's objects survive the link round trip, in order, and normalizing them is idempotent), in `src/scene/serialize.test.ts`.

This is the second of the four parity specs (`docs/reviews/spec-review/decisions.md` item 1: atmosphere, objects, sample gallery, terrain shaping). The order and cut lines are in tasks.md. Revised on Nov 28, 2026 from the review in `docs/reviews/spec-review/objects.md` and `cross-spec.md`; the design ends with the response to every finding.

## Glossary

- **Object**: one entry of `Scene.objects`, a `SceneObject` with the fields `kind`, `material`, `u`, `v`, `lift`, `size` and `yaw`.
- **Object kind**: the shape: `sphere`, `cube`, `cylinder`, `cone`, `torus` (shown as "Ring") or `cairn`.
- **Object material**: the finish: `mirrorChrome` ("Chrome"), `clearGlass` ("Glass"), `gold` ("Gold"), `polishedStone` ("Polished stone"), `matteClay` ("Matte clay") or `checker` ("Checker"). Separate from the terrain material.
- **Base point**: the terrain surface under the object's (u, v), as the shader's `terrainH` gives it (heightmap times `HEIGHT_SCALE`, with the tile's edge fade). It follows every change of the heightmap.
- **Lift**: world units added to the base point. 0 rests the object on the ground, a negative lift sinks it in, a positive one floats it.
- **Size**: the object's scale in world units (a sphere's radius, a cube's half-width; see the shape table in the design).
- **Turn**: the `yaw` field, degrees about the vertical axis.
- **Land page / Objects page**: the two pages of the left rack. Land holds the Terrain and Sculpt slabs (today's rack, the default); Objects holds the Objects slab in their place. Material and Water stay below on both.
- **Selection**: the index of the object being edited. UI state held by the engine, never stored in the scene.
- **Plain program / objects program**: the scene shader compiled with `#define OBJECTS 0` or `1`. Same source, so preview and final cannot drift; the plain program is what a scene with no objects uses.
- **Secondary ray**: the one extra ray an eye ray may trace: the water reflection, a chrome or gold reflection, or the exit ray of glass.
- **Environment fallback**: the cheap colour used where a further ray would be needed: the sky gradient along the reflected direction times the material's tint, with no clouds and no march.
- **Per-ray culling**: testing a ray once against every object's bounding sphere before marching, so the march only evaluates the objects the ray can hit, only inside their span.
- **Surface kind**: the int that tells the shading slot what it is shading: terrain, the ground plane or object `i`.

## Requirements

### Requirement 1: Objects travel with the scene

**User Story:** As a user who shares a link, I want my placed objects to come with it, so that the recipient sees the same composed scene, and links made before objects existed keep opening as they did.

_Traces to PRD: Export and share, "a link that reopens the same scene"; property P1. Binding rule: decisions.md item 2._

#### Acceptance Criteria

1. THE SYSTEM SHALL hold placed objects in `Scene.objects`, a required array of at most `OBJECT_COUNT_MAX` (12) `SceneObject` values with exactly the keys `kind`, `material`, `u`, `v`, `lift`, `size` and `yaw`, and `DEFAULT_SCENE.objects` SHALL be `[]`.
2. WHEN a normalized scene is encoded with `encodeScene` and decoded with `decodeScene` THE SYSTEM SHALL return every object with the same fields in the same order. **(P5, `src/scene/serialize.test.ts`)**
3. WHEN a scene has no objects THE SYSTEM SHALL leave the `objects` key out of the link JSON, so `encodeScene(DEFAULT_SCENE)` stays the 51-character payload it is today and every payload in `PRE_ATMOSPHERE_PAYLOADS` and `GOLDEN_PAYLOAD` still encodes and decodes exactly.
4. WHEN a link without an `objects` key is opened THE SYSTEM SHALL open it with `objects: []`.
5. WHEN a decoded `objects` value is not an array THE SYSTEM SHALL treat it as empty; WHEN an element is not a plain object THE SYSTEM SHALL skip it; WHEN more than `OBJECT_COUNT_MAX` valid elements remain THE SYSTEM SHALL keep the first 12 in their order and read no further.
6. WHEN an element has an unknown kind or material, or a missing, non-finite or out-of-range number THE SYSTEM SHALL take that field from `DEFAULT_OBJECT`, clamp numbers into range, snap `u`, `v`, `lift` and `size` to 0.001 and wrap `yaw` into [0, 360) on 0.1°, and drop any other key, so `normalizeScene` stays idempotent.
7. WHEN a scene holds 12 objects THE SYSTEM SHALL encode it in at most 700 characters.
8. THE SYSTEM SHALL keep `LINK_DICTIONARY` unchanged, and a frozen payload with objects (`GOLDEN_OBJECTS_PAYLOAD`) SHALL keep decoding to the same scene, so the object key names can never change.

### Requirement 2: Six object kinds

**User Story:** As a user, I want a small set of classic shapes, so that I can dress a scene with balls, blocks, pillars, peaks, arches and stone cairns.

_Traces to PRD: Primitive objects, "Spheres and stacked stones placed on the terrain."_

#### Acceptance Criteria

1. THE SYSTEM SHALL offer six kinds with Cairn-drawn icons and the labels "Sphere", "Cube", "Cylinder", "Cone", "Ring" (`torus`) and "Cairn".
2. THE SYSTEM SHALL define every kind in object-local space with its lowest point at local y = 0 and the dimensions of the shape table in design.md, so that WHEN lift is 0 the object touches the terrain at its base point.
3. THE SYSTEM SHALL scale every kind uniformly by `size`, in [`OBJECT_SIZE_MIN`, `OBJECT_SIZE_MAX`] = [0.02, 0.4] world units, default 0.08, and turn it by `yaw` about the vertical axis through its base point.
4. THE SYSTEM SHALL make the ring stand upright (its axis horizontal) and offset the cairn's stones slightly, so that turning a cube, a ring or a cairn visibly changes it.
5. THE SYSTEM SHALL keep a CPU copy of every shape's signed distance function in `src/objects/sdf.ts`, with the same formulas and constants as `src/render/shaders/objects.glsl`, and every point where a shape's distance is negative SHALL lie inside that shape's bounding sphere. **(property test, `src/objects/sdf.test.ts`)**
6. WHEN the user clicks the projected centre of a placed object's bounding sphere on the Objects page THE SYSTEM SHALL select that object, and a click inside the silhouette the shader draws SHALL select it while one 10 px outside it SHALL not, which shows that the CPU copy and the shader agree on where it is. **(`scripts/e2e.mjs`: the projected centre, and the drawn silhouettes of a sphere, a ring and a cairn)**
7. THE SYSTEM SHALL draw no icon, shape arrangement, label or default object copied from another program.

### Requirement 3: Six object materials

**User Story:** As a user, I want finishes that terrain cannot have, so that I can stand a chrome ball or a glass ring in my landscape.

_Traces to PRD: Primitive objects, "included in the render"; Look and feel (glossy sphere swatches, mirror water)._

#### Acceptance Criteria

1. THE SYSTEM SHALL offer six materials, each with a swatch that reads as a lit sphere and is generated from the same parameters the shader uses (`OBJECT_MATERIALS` in `src/objects/materials.ts`): Chrome, Glass, Gold, Polished stone, Matte clay and Checker.
2. WHEN an eye ray hits a Chrome or Gold object above the water THE SYSTEM SHALL trace one secondary ray along the mirror direction and show the terrain, sky, water, haze and other objects it meets, tinted by the material (Gold warm).
3. WHEN an eye ray hits a Glass object above the water THE SYSTEM SHALL bend the ray into the object (index of refraction 1.5), march to the far side, bend it out and trace that exit ray once, and add a Fresnel reflection from the environment fallback.
4. IF the ray leaving glass is totally internally reflected THEN THE SYSTEM SHALL reflect it once inside the object and use the environment fallback along that direction, never normalizing a zero vector.
5. WHEN a Chrome, Gold or Glass surface is met by a secondary ray (seen in the water, in another chrome object or through glass), or seen through the water THE SYSTEM SHALL shade it with the environment fallback and trace no further ray.
6. WHEN Checker is applied THE SYSTEM SHALL colour the surface by the parity of the 3D cell (cell size half the object's size) in the object's turned local space, with no texture, so every face and every kind shows checks rather than stripes.
7. WHEN Polished stone, Matte clay or Checker is applied THE SYSTEM SHALL light it with the same sun, sky, bounce and specular model as the terrain (`lightSurface`), with the material's own specular strength and gloss; Polished stone also gets a faint Fresnel sheen from the environment fallback.

### Requirement 4: Objects in the render

**User Story:** As a user, I want objects to belong to the scene, so that my image shows them with shadows, reflections, haze and fog like the mountains around them.

_Traces to PRD: Primitive objects, "included in the render"; Progressive render, "with shadows, haze and reflections". Binding rule: decisions.md items 3 and 6._

#### Acceptance Criteria

1. THE SYSTEM SHALL draw objects in the live preview and the final render from the same fragment shader source, with no object-only pass and no shading branch for one mode only.
2. WHEN the light is above the horizon THE SYSTEM SHALL let every object cast a soft shadow on the terrain, the ground plane, the water surface and the other objects, and let the terrain shade objects.
3. WHEN haze or ground fog is set THE SYSTEM SHALL fade an object by the same `applyAtmosphere` as terrain at the same distance.
4. WHEN the water is on THE SYSTEM SHALL show the objects above it in the water reflection, and show the parts below the surface through the water like the lake bed.
5. WHEN the heightmap changes (a frame of a sculpt stroke, a rebuild after undo, redo, an opened link, a preset or seed change, or a terrain-shape rebuild) THE SYSTEM SHALL draw every object on the new surface in that same frame, and picking SHALL use the same live heightmap.
6. WHEN an object rises above the highest terrain or reaches past the tile's edge THE SYSTEM SHALL still draw it whole, with its full shadow and reflection.
7. IF the eye is inside an object's surface THEN THE SYSTEM SHALL leave that object out of the eye rays instead of drawing a dark frame.
8. WHILE a scene has no objects THE SYSTEM SHALL draw it with the plain program, and the preview and a final render of `DEFAULT_SCENE` SHALL differ from a reference captured before this feature on the same machine by at most 1/255 in any channel.
9. WHEN a final render starts THE SYSTEM SHALL freeze the objects with the rest of the scene and the heightmap, so edits during the render cannot change it.
10. THE SYSTEM SHALL keep every pixel finite: a final render of the worst-case scene SHALL hold no non-finite value in its accumulation buffer.

### Requirement 5: Performance with objects

**User Story:** As a user who fills a scene with objects, I want the studio to stay fast, so that adding shapes never costs me the live preview or the 20-second render.

_Traces to PRD: Performance budgets (`.kiro/steering/tech.md`). Binding rule: decisions.md item 6._

#### Acceptance Criteria

1. WHEN 12 objects of the largest size are placed (`render-test.html#bench&objs=worst`) THE SYSTEM SHALL draw a preview frame in at most 33 ms at 1440 x 900 at the default preview scale on the integrated AMD Radeon GPU, and also with the storm sky at full cloud coverage and dense ground fog (`#bench&objs=worst&sky=storm&cover=1&fog=1&fogh=0.5`), and in a larger or high-DPI window, where the preview's pixel cap sets the cost (`#bench&objs=worst&scale=1`).
2. WHEN the six-object demo scene is placed (`render-test.html#bench&objs=demo`) THE SYSTEM SHALL draw a preview frame in at most 16 ms on the same machine (two times headroom).
3. WHEN the worst-case scene is opened from a link in the app THE SYSTEM SHALL keep orbiting at 30 fps or better (the existing e2e orbit check).
4. WHEN the worst-case scene is rendered at 1280 x 720 (`render-test.html#final&w=1280&h=720&objs=worst`) THE SYSTEM SHALL finish with all 32 samples (none dropped by the 18 s budget) in under 20 s; the time SHALL be recorded, target under 10 s.
5. WHILE the scene has no objects THE SYSTEM SHALL keep the first lit frame budget (within 3 s on a warm cache) and compile no object code before the first frame; the objects programs SHALL compile in the background after it.
6. WHEN a link with objects is opened THE SYSTEM SHALL show the lit terrain first and the objects as soon as the objects program is ready, within 3 s of the first frame on a warm cache; the compile times of all four scene programs SHALL be recorded (`render-test.html#compile`).
7. THE SYSTEM SHALL keep the objects program within the 224 fragment uniform vectors WebGL2 guarantees. **(`src/render/render.test.ts`)**
8. WHEN `pickObject` runs against 12 objects THE SYSTEM SHALL return in under 0.5 ms (timed in `src/objects/sdf.test.ts`), and `npm test` SHALL stay under about 20 s.
9. THE SYSTEM SHALL keep the production bundle under 400 kB of JS gzipped and make no runtime network request.
10. WHILE the live preview draws a scene without its objects because their program is still compiling THE SYSTEM SHALL say so in the viewport ("Preparing objects"); IF an objects program cannot be built THEN THE SYSTEM SHALL draw the scene without its objects and SHALL NOT keep redrawing it while nothing changes.
11. WHEN Render is pressed while the render's program is still compiling THE SYSTEM SHALL show the frozen preview of the frame where the render will resolve, with the stage "Preparing" and the render's clock running, and that wait SHALL NOT count against the time budget that decides how many samples are drawn.

### Requirement 6: The Objects page in the studio

**User Story:** As a desktop user, I want the object controls in the studio's own racks, so that I can place and tune shapes without the layout overflowing or the core flow moving.

_Traces to PRD: Interface rules; app-shell R2.2. Binding rule: decisions.md item 4._

#### Acceptance Criteria

1. THE SYSTEM SHALL add a two-page switch, "Land" and "Objects" (testids `rack-page-land`, `rack-page-objects`), to the head of the left rack's first slab, built with the reusable rack tab mechanism the atmosphere spec introduced; Land (the default) shows the Terrain and Sculpt slabs as today, Objects shows the Objects slab in their place, and Material and Water stay below on both pages.
2. WHILE a fine-pointer window is wider than 900 px and taller than 540 px (app-shell R2.2) THE SYSTEM SHALL keep every Objects page control, and the Material and Water controls, on screen and unobstructed with no rack scrolling, with 12 objects placed and one selected, at 1280 x 630, 1093 x 551, 1366 x 768 and 1440 x 900.
3. WHILE the studio is the stacked editor (700 x 900 and 1280 x 500 mouse windows) THE SYSTEM SHALL let every Objects control be reached by scrolling the page, with none clipped or covered and no sideways scroll; the Objects slab sits where the Terrain and Sculpt slabs are in the page order.
4. WHILE the studio is the phone viewer THE SYSTEM SHALL draw objects but show no Objects page, and a tap SHALL never select or move an object.
5. THE SYSTEM SHALL show on the Objects page: six add sockets (testids `object-add-<kind>`), a row of chips for the placed objects (`object-chip-<i>`, scrolling sideways inside its row when needed, the selected chip lit), and, only while an object is selected, six material spheres (`object-material-<id>`), the Size, Lift and Turn sliders (`object-size`, `object-lift`, `object-turn`) and Duplicate and Delete buttons (`object-duplicate`, `object-delete`). With nothing selected it SHALL show a one-line hint in their place instead of disabled controls.
6. WHEN the selected object's kind looks the same at every turn (sphere, cylinder, cone) and its material is not Checker THE SYSTEM SHALL hide the Turn slider.
7. WHEN `OBJECT_COUNT_MAX` objects are placed THE SYSTEM SHALL disable the add sockets and Duplicate and say why ("12 of 12 objects placed"); the slab head SHALL always show the count.
8. THE SYSTEM SHALL give every Objects control a plain-words hint for the hint strip, and WHILE the Objects page is active the viewport hint SHALL say that a click selects an object, a drag on it moves it and a drag elsewhere orbits.
9. THE SYSTEM SHALL render the Objects page in the UI lab (`ui-lab.html`) from mock data.

### Requirement 7: Adding, editing and removing objects

**User Story:** As a user, I want to add a shape where I am looking and tune it, so that composing a scene takes a few clicks and every change can be undone.

_Traces to PRD: Primitive objects; Interface rules, "every edit is one undo step"._

#### Acceptance Criteria

1. WHEN the user clicks an add socket THE SYSTEM SHALL add one object of that kind with `DEFAULT_OBJECT`'s material, size, lift and turn, at the point where the ray through the centre of the 1280 x 720 frame meets the terrain, or at (0.5, 0.5) when that ray misses it, select it and record one undo step.
2. IF that point is under the water THEN THE SYSTEM SHALL set the lift that puts the base at the water surface (at most `OBJECT_LIFT_MAX`).
3. WHEN that point lies within 0.02 (in u, v) of an object already placed THE SYSTEM SHALL step it out along a spiral in 0.04 steps until it is clear (at most 12 steps), so repeated adds never stack unseen.
4. WHEN the user clicks Duplicate THE SYSTEM SHALL add a copy of the selected object moved 0.03 in u and in v, moved −0.03 instead on an axis where +0.03 would leave [0, 1], select the copy and record one undo step.
5. WHEN the user clicks Delete, or presses Delete or Backspace (Requirement 9) THE SYSTEM SHALL remove the selected object, clear the selection and record one undo step.
6. WHEN the user drags the Size, Lift or Turn slider THE SYSTEM SHALL update the selected object within one frame, with lift in [`OBJECT_LIFT_MIN`, `OBJECT_LIFT_MAX`] = [−0.1, 0.5] world units and turn in [0, 360), and record the whole gesture as one undo step, however long it pauses.
7. WHEN the user picks a material sphere THE SYSTEM SHALL apply it to the selected object within one frame as one undo step.
8. WHEN the user undoes or redoes an object edit THE SYSTEM SHALL restore the objects and keep the live camera, like every other edit.

### Requirement 8: Selecting and moving objects in the viewport

**User Story:** As a user, I want to click an object to select it and drag it across the land, without losing the ability to orbit.

_Traces to PRD: Primitive objects, "placed on the terrain". Binding rule: decisions.md item 7._

#### Acceptance Criteria

1. WHILE the Objects page is active and the studio is not the phone viewer WHEN the user presses the primary button without Alt on the viewport and the nearest object hit by the pointer's ray is nearer than the terrain hit THE SYSTEM SHALL select that object and start moving it.
2. WHEN the pointer then moves THE SYSTEM SHALL move the object so that the point grabbed on the horizontal plane through its base keeps under the pointer, re-seat it on the terrain at every position, keep u and v on the 0.001 grid, and record the whole drag as one undo step, however long it pauses; WHEN the selection is cleared or moves to another object during the drag (Escape, Delete), or anything else changes the dragged object (undo, a pasted link), THE SYSTEM SHALL end the drag, so it never moves another object.
3. WHEN the press misses every object, or uses the right button or Alt THE SYSTEM SHALL orbit as today.
4. WHEN a click (released within 4 px and 300 ms of the press) hits no object THE SYSTEM SHALL clear the selection; an orbit drag SHALL keep it.
5. WHILE the Land page is active THE SYSTEM SHALL never select or move an object from the viewport: an orbit drag that starts on an object orbits, and a sculpt stroke over an object sculpts the terrain under it.
6. WHEN the user leaves the Objects page THE SYSTEM SHALL clear the selection.
7. WHEN undo, redo, an opened or pasted link, or any other scene change leaves the selected index at or past the end of `objects` THE SYSTEM SHALL clear the selection.
8. WHILE an object is selected THE SYSTEM SHALL mark it with a ring around its base, on the horizontal plane through its base and hidden by whatever stands in front of it, in the live preview only (never in the final render or the PNG), and light its chip.
9. THE SYSTEM SHALL let the chips be reached and chosen from the keyboard (a radio group with arrow keys), so an object can be selected without a pointer.

### Requirement 9: Keyboard

**User Story:** As a keyboard user, I want the usual delete and escape keys to work on objects, without breaking the shortcuts the studio already has.

_Traces to PRD: Interface rules. Binding rule: decisions.md item 7._

#### Acceptance Criteria

1. WHEN Delete or Backspace is pressed while an object is selected on the Objects page and the focus is not in a text field THE SYSTEM SHALL delete the object; key repeats, presses with Ctrl, Cmd, Alt or Shift, and presses with nothing selected SHALL do nothing.
2. WHEN Escape is pressed THE SYSTEM SHALL do the first of these that applies: dismiss the link fallback, leave a running or finished render, clear the object selection.
3. WHEN a tool key (1 to 4) is pressed THE SYSTEM SHALL pick that tool and switch the left rack to the Land page.
4. WHEN Delete (the button or the key) or Escape removes the control that holds the keyboard focus THE SYSTEM SHALL move the focus to the chip that takes the deleted object's place (or the one that was selected), or to the first add socket when no object is left, never back to the page.

### Requirement 10: Objects when the terrain changes

**User Story:** As a user, I want my objects to stay put when I change the land under them, so that I can try another terrain without rebuilding the composition.

_Traces to PRD: Terrain generator, Sculpt brush. Cross-spec finding X21._

#### Acceptance Criteria

1. WHEN the user picks a terrain preset or presses Randomize THE SYSTEM SHALL keep every object at its (u, v), seated on the new ground, in the same undo step as the terrain change, and the preset and Randomize hints SHALL say that objects stay.
2. WHEN the user sculpts under an object THE SYSTEM SHALL move the object with the surface on every frame of the stroke (Requirement 4.5).
3. WHEN the terrain-shaping spec's rebuild replaces the heightmap THE SYSTEM SHALL re-seat the objects through the same `setHeightmap` path, with no object-specific code.
