# Implementation Plan: Primitive objects

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3"] },
    { "id": 1, "tasks": ["1.4", "1.5", "1.6"] },
    { "id": 2, "tasks": ["2.1", "2.2", "2.3", "3.1"] },
    { "id": 3, "tasks": ["3.2", "3.3"] },
    { "id": 4, "tasks": ["4.1", "4.2", "4.3", "4.4"] },
    { "id": 5, "tasks": ["4.5", "4.6", "5.1", "5.2"] },
    { "id": 6, "tasks": ["5.3", "5.4", "6.1", "6.2", "6.3", "6.4"] },
    { "id": 7, "tasks": ["6.5", "6.6"] },
    { "id": 8, "tasks": ["7.1", "7.2", "7.3", "7.4"] }
  ]
}
```

Tick a task only when its code is in and its tests or checks pass.

- [ ] 1. Scene model: types, constants and normalization
  - [ ] 1.1 Add `ObjectKind`, `OBJECT_KINDS`, `ObjectMaterialId`, `OBJECT_MATERIAL_IDS` and `SceneObject` to `src/scene/types.ts`; add `objects: SceneObject[]` to the `Scene` interface
    - _Requirements: 1.1, 3.1, 4.1, 8.1_
  - [ ] 1.2 Add `OBJECT_COUNT_MAX`, `OBJECT_SIZE_MIN`, `OBJECT_SIZE_MAX`, `OBJECT_LIFT_MIN`, `OBJECT_LIFT_MAX` to `src/scene/constants.ts`
    - _Requirements: 1.1, 2.3, 6.3_
  - [ ] 1.3 Add `objects: []` to `DEFAULT_SCENE` in `src/scene/defaults.ts`
    - _Requirements: 8.2_
  - [ ] 1.4 Add `normalizeObjects` to `src/scene/validate.ts`: fills missing field with `[]`, normalizes each object (kind, material, `gridNumber` for u/v/lift/size, `wrappedAngle` for yaw), drops non-objects, trims to `OBJECT_COUNT_MAX`; update `normalizeUnchecked` to call it
    - _Requirements: 8.2, 8.3, 8.4_
  - [ ] 1.5 Update `src/scene/validate.test.ts`: absent `objects` field normalizes to `[]`; unknown kind and material fall back to defaults; out-of-range fields are clamped; more than 12 objects are trimmed to 12; normalization is idempotent
    - _Requirements: 8.2, 8.3, 8.4, 8.5_
  - [ ] 1.6 Confirm `src/scene/serialize.test.ts` still passes (P1 and `GOLDEN_PAYLOAD`); no changes to the test file are needed if `DEFAULT_SCENE` encodes identically with the new empty field
    - _Requirements: 8.5_

- [ ] 2. CPU SDF module and picking
  - [ ] 2.1 Create `src/objects/sdf.ts` with `sdfSphere`, `sdfCube`, `sdfCylinder`, `sdfCone`, `sdfTorus`, `sdfCairn`, `sdfObject` (applies yaw, dispatches by kind) and `pickObject` (AABB pre-rejection, SDF march, returns nearest hit index or −1)
    - _Requirements: 2.1, 3.2_
  - [ ] 2.2 Create `src/objects/sdf.test.ts`: known-value tests for each SDF (surface = 0, outside > 0, inside < 0, three positions each); `pickObject` hits and misses; `pickObject` on empty list returns −1; nearest-of-two objects returns the correct index
    - _Requirements: 3.2_
  - [ ] 2.3 Write **P5** property test in `src/objects/sdf.test.ts`: for arbitrary `SceneObject` values across all kinds, materials and field ranges, `decodeScene(encodeScene(normalizeScene(scene)))` deep-equals `normalizeScene(scene)`; normalization is idempotent
    - _Requirements: 8.1, 8.5_

- [ ] 3. Object materials table and renderer uniforms
  - [ ] 3.1 Create `src/objects/materials.ts` with `ObjectMaterialDef` and `OBJECT_MATERIALS` table (id, label, CSS swatch for all six materials)
    - _Requirements: 4.1, 4.5_
  - [ ] 3.2 Create `src/render/objectUniforms.ts` with `ObjectUniforms` interface and `buildObjectUniforms(objects, heightmap)`: resolves world-space bases via `sampleHeight`, packs 3 vec4 per object into a `Float32Array`, respects `OBJECT_COUNT_MAX`
    - _Requirements: 6.3_
  - [ ] 3.3 Update `src/render/render.test.ts`: `buildObjectUniforms` with an empty list produces `count = 0`; with 12 objects every float is finite; every kind × material combination at boundary sizes produces finite values
    - _Requirements: 5.6, 6.3_

- [ ] 4. GLSL SDF and material integration
  - [ ] 4.1 Create `src/render/shaders/objects.glsl`: `sdfObject(vec3 p, int i)` dispatching by kind index; `sdfAllObjects(vec3 p)` with AABB pre-rejection per object; combined `sdfScene(vec3 p)` = `min(terrainSDF(p), sdfAllObjects(p))`; uniforms `uObjCount` (int) and `uObjData` (array of vec4 with count `OBJECT_COUNT_MAX * 3`)
    - _Requirements: 5.1, 5.6_
  - [ ] 4.2 Add `mirrorChrome` shading branch: reflect view ray, re-march `sdfScene`, shade the hit; add `clearGlass` shading branch: Snell's law refraction (IOR 1.5), march through, exit refraction; add `checker` material: checkerboard from object-local XOR of floor coordinates
    - _Requirements: 4.2, 4.3, 4.4_
  - [ ] 4.3 Wire shadow rays through `sdfScene` so objects cast and receive shadows; wire the water reflection ray through `sdfScene` so objects appear in water reflections; wire haze to include object hits by total distance
    - _Requirements: 5.2, 5.3, 5.4_
  - [ ] 4.4 Update the shader assembly in `src/render/shaders.ts` to include `objects.glsl` and pass the new uniforms; replace the direct `terrainSDF` call in the primary march with `sdfScene`; update `buildSceneUniforms` to call `buildObjectUniforms` and set `uObjCount` and `uObjData`
    - _Requirements: 5.1, 5.5_
  - [ ] 4.5 Add a guard in `main.glsl`: when `uObjCount == 0` the `sdfAllObjects` branch is dead; verify with `npm run smoke -- --page render-test.html --out shots/objects-empty.png` that a scene with no objects produces a clean render with no console errors
    - _Requirements: 5.6_
  - [ ] 4.6 Update `src/render/render.test.ts`: `buildSceneUniforms` with an empty object list produces only finite values for every sky, material, sun and haze combination
    - _Requirements: 5.5_

- [ ] 5. Objects panel UI
  - [ ] 5.1 Create `src/ui/ObjectsPanel.tsx` and its styles: add-object buttons (one per kind with a Cairn-drawn SVG icon), scrollable object list (kind icon + material swatch per row, selected row highlighted), per-object controls (material swatch row of six, size/lift/yaw sliders); hide per-object controls when no object is selected; disable add buttons and show a reason when at the limit
    - _Requirements: 1.1, 1.2, 2.3, 2.5, 2.6, 3.1, 3.3, 4.5, 7.4_
  - [ ] 5.2 Draw SVG icons for all six kinds in Cairn's own style (sphere, cube, cylinder, cone, torus, cairn); no icons copied from any other program
    - _Requirements: 3.1, 3.3_
  - [ ] 5.3 Wire `ObjectsPanel` into `StudioModel` / `StudioActions` in `src/ui/types.ts` with `ObjectsModel` and `ObjectsActions`
    - _Requirements: 7.1_
  - [ ] 5.4 Place the Objects panel in the left rack in `src/app/Studio.tsx`: below Sculpt and above Material in the three-column layout, appended below in the stacked layout; verify the panel is usable at all height tiers (890 px down to 541 px) and hidden in the phone viewer
    - _Requirements: 7.1, 7.2, 7.3_

- [ ] 6. App wiring: objectSync
  - [ ] 6.1 Create `src/app/objectSync.ts`: `addObject(kind)`, `deleteObject(index)`, `duplicateObject(index)` wired to `updateScene`; `setObjectMaterial(index, material)`, `setObjectSize`, `setObjectLift`, `setObjectYaw` wired to `updateScene` with `coalesceKey`; `endObjectSlider()` calling `endCoalesce()`
    - _Requirements: 1.1, 1.5, 1.6, 2.4, 2.5, 7.4_
  - [ ] 6.2 Add viewport click-to-select: on pointer-down in the viewport with no sculpt tool active, call `pickObject` with the ray from `screenRay` + `getFrameFit().fovScale`; select or deselect the hit index in local state
    - _Requirements: 2.1, 2.2_
  - [ ] 6.3 Add viewport drag-to-move for a selected object: use `pickTerrain` to resolve the terrain point under the pointer, update `u` and `v` with `coalesceKey`; commit on pointer-up with `endCoalesce()`
    - _Requirements: 1.3, 1.4_
  - [ ] 6.4 Wire Delete-key handling for the selected object in `src/app/shortcuts.ts`; wire Escape to deselect
    - _Requirements: 1.5_
  - [ ] 6.5 Pass the live heightmap to `buildObjectUniforms` on every scene change and call `setScene` on `CairnRenderer` so the renderer re-packs object uniforms whenever the object list or any object field changes
    - _Requirements: 1.7, 5.1_
  - [ ] 6.6 Create `src/app/objectSync.test.ts`: add increments array; delete at valid index removes correct element; duplicate copies fields with UV offset clamped; slider updates coalesce into one undo entry; `endObjectSlider` splits two drags; add at limit is a no-op; delete on empty list is a no-op
    - _Requirements: 1.1, 1.5, 1.6, 2.4_

- [ ] 7. Verification
  - [ ] 7.1 Run `npm run smoke -- --page render-test.html --out shots/objects-kinds.png` with all six kinds placed at different positions on the default scene; review screenshot for correct shapes, correct shadows and no console errors
    - _Requirements: 3.2, 5.1, 5.2_
  - [ ] 7.2 Run `npm run smoke -- --page "render-test.html#final" --out shots/objects-final.png` with 12 spheres placed; confirm elapsed time is reported and under 20 s; review the PNG for correct shapes in the final render
    - _Requirements: 5.5, 6.1, 6.2_
  - [ ] 7.3 Update `scripts/e2e.mjs`: add a sphere at the default position, render 1280 × 720, compare the PNG pixel checksum against a no-objects baseline to verify the render changed; verify elapsed time under 20 s with 12 spheres; test Delete-key removal and undo restores the object; test that link round-trip reopens the scene with the same objects
    - _Requirements: 1.5, 1.7, 5.1, 6.1, 6.2, 8.1_
  - [ ] 7.4 Run `npm test` and confirm all 18 existing test files continue to pass and the two new test files (`src/objects/sdf.test.ts`, `src/app/objectSync.test.ts`) pass; total test time must stay under 20 s
    - _Requirements: 8.5_
