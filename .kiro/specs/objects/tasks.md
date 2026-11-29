# Implementation Plan: Primitive objects

## Overview

Eighteen tasks in eleven waves. Each task leaves the app typechecking, `npm test` green and the studio working and deployable, and names the test that proves it. The scene model and the link format come first (tasks 1.x), then the pure `src/objects` module (2.x), then the shader in small visible steps (3.x: plumbing with no visible change, geometry and matte finishes, shadows, water), then the traced chrome and gold reflections (4.1) and glass (5.1). The interface (6.x) starts once objects can be seen, and the last two tasks verify the whole feature in the real app and update the docs.

Tick a task only when its code is in and its tests and checks pass. Leave a measured number in the task's notes (or in `.kiro/specs/renderer/design.md`, as shaders.md asks) whenever a task says "record".

## Order and cut lines

- This is the second of the four parity specs (decisions.md item 1): atmosphere, **objects**, sample gallery, terrain shaping. It builds on atmosphere's `linkJson`, its render-test options and its rack tab mechanism; start task 6.2 only once atmosphere task 5.2 is in.
- Feature freeze is Dec 1, end of day (product.md). If time runs out, cut from the end of the shader chain: first 5.1 (glass keeps the environment-fallback look of task 3.2), then 4.1 (chrome and gold keep the fallback look too). Every task before them leaves a complete feature: placing, editing, shadows, water, links. Tasks 7.1 and 7.2 are never cut; run them on whatever has landed.
- Never ship a material in the picker whose look the shader does not have: with the fallback look every material is drawn, so nothing is dead.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "2.3"] },
    { "id": 2, "tasks": ["2.2", "2.4"] },
    { "id": 3, "tasks": ["3.1", "6.1"] },
    { "id": 4, "tasks": ["3.2"] },
    { "id": 5, "tasks": ["3.3", "6.2"] },
    { "id": 6, "tasks": ["3.4", "6.3"] },
    { "id": 7, "tasks": ["4.1", "6.4"] },
    { "id": 8, "tasks": ["5.1"] },
    { "id": 9, "tasks": ["7.1"] },
    { "id": 10, "tasks": ["7.2"] }
  ]
}
```

Tasks in one wave touch different files (the shader chain 3.x, 4.1 and 5.1 runs in order; 6.x edits the app and interface).

## Tasks

- [ ] 1. Scene model and links
  - [ ] 1.1 Add `Scene.objects` end to end, so the app compiles and every link keeps its bytes
    - `src/scene/types.ts`: `ObjectKind`, `OBJECT_KINDS`, `ObjectMaterialId`, `OBJECT_MATERIAL_IDS`, `SceneObject` (keys in the order kind, material, u, v, lift, size, yaw) and the required `objects: SceneObject[]` on `Scene`.
    - `src/scene/constants.ts`: `OBJECT_COUNT_MAX`, `OBJECT_SIZE_MIN`, `OBJECT_SIZE_MAX`, `OBJECT_LIFT_MIN`, `OBJECT_LIFT_MAX`, `TERRAIN_EDGE_FADE` (0.035, used by the shader from task 3.1).
    - `src/scene/defaults.ts`: `DEFAULT_OBJECT`; `DEFAULT_SCENE.objects = []`.
    - `src/scene/validate.ts`: exported `normalizeObject`, internal `normalizeObjects` (skip non-records, stop after `OBJECT_COUNT_MAX` valid objects), called last in `normalizeUnchecked`.
    - `src/scene/serialize.ts`: `linkJson` also leaves out `objects` while it is empty.
    - Literals that break: `GOLDEN_SCENE` in `src/scene/serialize.test.ts` gains `objects: []`; `sceneFrom` in `src/render/renderTest.ts` gains `objects: []`; `sceneProblems` in `src/scene/scene.arb.ts` accepts the key list `'camera,material,objects,sky,terrain,v,water'`.
    - `src/scene/validate.test.ts` examples: absent or non-array `objects` → `[]`; non-records skipped; the first 12 valid objects kept in order (invalid ones before the cap do not count); unknown kind and material fall back to `DEFAULT_OBJECT`; out-of-range and non-finite numbers clamped or defaulted; `u`, `v`, `lift`, `size` on 0.001; `yaw` wrapped on 0.1° (359.97 → 0); no `-0`; extra keys dropped; normalizing twice changes nothing.
    - `src/scene/serialize.test.ts`: `encodeScene(DEFAULT_SCENE)` still the 51-char payload; `PRE_ATMOSPHERE_PAYLOADS` and `GOLDEN_PAYLOAD` still pass unchanged.
    - _Requirements: 1.1, 1.3, 1.4, 1.5, 1.6_
    - _Tests: `npm run typecheck`; `npx vitest run src/scene` (every existing test, including P1, `GOLDEN_PAYLOAD`, `PRE_ATMOSPHERE_PAYLOADS` and the 64 and 200 char link tests); `npm test`_
  - [ ] 1.2 Generate objects in the shared arbitraries and add P5
    - `src/scene/scene.arb.ts`: `rawObject` (every key optional and `loose`, unknown kind `'pyramid'` and material `'marble'`, numbers just outside their ranges and any double, sometimes an extra key); `arbRawScene` gains `objects: loose(fc.array(fc.oneof(rawObject, wildValue), { maxLength: 15 }))`; `plausibleRawScene` gains `objects` (absent, or 0 to 14 plausible objects of every kind and material, a little out of range); `sceneProblems` checks every object's keys, kind, material, ranges, grids, `-0` and the count.
    - `src/scene/serialize.test.ts`: `P5: a scene's objects survive the link round trip, in order` (`arbScene`, 300 runs) and `P5: normalizing objects is idempotent and keeps at most 12 in range` (`arbRawScene`, 300 runs); `GOLDEN_OBJECTS_PAYLOAD` with `GOLDEN_OBJECTS_SCENE` (a Chrome sphere, a Polished stone cairn and a Checker ring: encode it once, paste the payload as a literal with a "never edit" comment like `GOLDEN_PAYLOAD`'s); a 12-object scene encodes in at most 700 chars (log the length with `console.info`).
    - _Requirements: 1.2, 1.7, 1.8_
    - _Tests: `npx vitest run src/scene` (P1 and P5 now draw objects; `sceneProblems` is empty for every normalized `arbRawScene`); `npm test` still finishes in about 20 s (lower `numRuns` if not)_

- [ ] 2. `src/objects`: shapes, picking, materials and placement (pure, Node)
  - [ ] 2.1 Shape table and the CPU SDFs
    - `src/objects/shapes.ts` (`ObjectShapeDef`, `OBJECT_SHAPES` with labels, `turns` and bounds from the design's shape table); `src/objects/sdf.ts` (`sdfSphere`, `sdfCube`, `sdfCylinder`, `sdfCone`, `sdfTorus`, `sdfCairn`, `sdfShape`, `terrainHeightAt`, `objectOrigin`, `sdfObject`, `objectBound`); `src/objects/index.ts`.
    - `src/objects/sdf.test.ts`: each SDF is 0 at known surface points (top and side), negative at an inside point and positive outside; the lowest surface point is at local y = 0 for every kind; property `every point with negative distance lies inside the bound` (every kind, sizes over the whole range, 2 000 random points per run); a turned cube and ring give different distances at the same point while a sphere does not; `terrainHeightAt` equals `sampleHeight × HEIGHT_SCALE` inside the tile and falls to 0 over the last `TERRAIN_EDGE_FADE` at the edge.
    - _Requirements: 2.2, 2.3, 2.4, 2.5_
    - _Tests: `npx vitest run src/objects`; `npm run typecheck`_
  - [ ] 2.2 `pickObject`
    - `src/objects/sdf.ts`: `ObjectHit`, `pickObject` (per-ray culling on the bounding spheres, sphere tracing of the candidates within their spans, at most 128 steps, eye-inside objects skipped).
    - `src/objects/sdf.test.ts`: a ray straight down onto a sphere hits it at the expected t (to 1e-4); a ray beside it misses; of two objects in line the nearer wins; an origin inside an object skips that object and finds the one behind; empty list, zero or NaN direction and NaN origin return null; 12 `worst`-sized objects picked in under 0.5 ms (fastest of 7, logged).
    - _Requirements: 4.7, 5.8, 8.1_
    - _Tests: `npx vitest run src/objects`_
  - [ ] 2.3 Object material table
    - `src/objects/materials.ts`: `ObjectMaterialDef`, `OBJECT_MATERIALS` with the design's starting values, `objectSwatch(def)` built from the fields (body, highlight and shade layers as `sphereSwatch`; tinted sky band for mirrors; rim for glass; quarters for Checker).
    - `src/objects/materials.test.ts`: six ids in `OBJECT_MATERIAL_IDS` order with the labels Chrome, Glass, Gold, Polished stone, Matte clay, Checker; colours finite and in [0, 1]; `mirror` in [0, 1]; `glass` only for `clearGlass`, with `ior` in [1.2, 2]; `checker` only for `checker`; every swatch contains `radial-gradient(`.
    - _Requirements: 3.1, 3.6, 3.7_
    - _Tests: `npx vitest run src/objects`_
  - [ ] 2.4 Placement rules and the bench scenes
    - `src/objects/place.ts`: `dropSpot`, `duplicateSpot`, `liftToWater`; `src/objects/benchScenes.ts`: `BENCH_OBJECTS.one`, `.demo`, `.worst`, `.tall`.
    - `src/objects/place.test.ts`: `dropSpot` returns `at` when clear, steps out of a placed object in 0.04 steps, never stacks within 0.02 of any of 11 placed objects, stays in [0, 1], stops after 12 steps; `duplicateSpot` adds 0.03 and flips to −0.03 at u = 1 and v = 1 separately; `liftToWater` is 0 above the water, clamps at `OBJECT_LIFT_MAX`, lands on the grid; every `BENCH_OBJECTS` entry equals its own `normalizeObject`, `worst` has 12 objects of size 0.4 with four Chrome and four Glass.
    - _Requirements: 7.1, 7.2, 7.3, 7.4_
    - _Tests: `npx vitest run src/objects`_

- [ ] 3. Objects in the scene shader
  - [ ] 3.1 Plumbing with no visible change
    - Before editing anything, capture the references on this machine: `npm run smoke -- --page render-test.html --out shots/objects/before-default.png`, `npm run smoke -- --page "render-test.html#final" --out shots/objects/before-final.png`, and three runs each of `render-test.html#bench` and `render-test.html#compile` (record).
    - `scripts/e2e-image.mjs`: `diffStats(a, b, box)` (max channel difference, mean absolute luminance difference, pixels that differ); `scripts/image-diff.mjs a.png b.png` prints it as JSON and exits 1 when the max difference is over `--max` (default 1).
    - `src/render/objectUniforms.ts`: `packObjects`, `OBJECT_MATERIAL_DATA`; `SceneUniforms` gains `objCount`, `obj`, `objMat`; `applySceneUniforms` sets `uObjCount`, `uObj`, `uObjMat`.
    - `src/render/shaders.ts`: `Quality` gains `objSteps`, `objShadowSteps`, `glassSteps` (the design's starting values); `header(q, objects)` gains `OBJECTS`, `OBJ_MAX`, `OBJ_MATS`, `EDGE_FADE`; `sceneFragmentSource(q, objects = false)` assembles `objects.glsl` after `material.glsl`; `setupSceneProgram` sets `uObjSteps`. `terrain.glsl` drops its `const float EDGE_FADE`.
    - `src/render/shaders/objects.glsl`: everything inside `#if OBJECTS`: the uniforms, the globals and `seatObjects`, `sdfObject`, `cullObjects`, `traceObjects`, `objectShadow`, `objectNormal`, `objectSurface`, `objectEnv` (not called yet).
    - `src/render/shaders/shade.glsl`: `shadeGround` becomes `shadeSurface(p, rd, dist, surf, full, envMirror, n)` with `SURF_TERRAIN` and `SURF_PLANE` (declared outside `#if OBJECTS`); the plain program's behaviour is unchanged.
    - `src/render/renderTest.ts`: `objs=none|one|demo|worst|tall` or a list `kind,u,v,size,lift,yaw,material;...`, through `normalizeScene` (header comment updated); `#compile` compiles and times all four programs (`compile_preview_objects_ms`, `compile_final_objects_ms`), so the objects source is compiled from this task on.
    - `src/render/render.test.ts`: `packObjects` layout (x = 2u − 1, z = 2v − 1, kind and material indices, cos and sin of yaw, bound times size) and finite values for every kind, material and boundary value; the finite-uniforms property also draws 0 to 12 objects; `sceneFragmentSource(q, true)` declares at most 224 uniform vectors for both qualities.
    - _Requirements: 4.1, 4.8, 5.5, 5.7_
    - _Tests: `npm run typecheck`; `npx vitest run src/render`; `npm test`; `npm run smoke -- --page render-test.html --out shots/objects/after-default.png` (no console errors) and `node scripts/image-diff.mjs shots/objects/before-default.png shots/objects/after-default.png` (max ≤ 1), the same for `#final`; `render-test.html#compile`: all four programs compile, the plain ones within run-to-run noise of the references (record); `#bench` within noise (record)_
  - [ ] 3.2 Draw objects: geometry, matte finishes and the fallback look
    - `src/render/renderer.ts`: `Gpu` gains `previewObjects`, `previewObjectsPending`, `finalObjects`, `finalObjectsPending`; `startSceneCompile(q, objects)` and `sceneProgram(gpu, q, objects)` replace `startFinalCompile` and `finalProgram`; after the first preview frame the final, objects-preview and objects-final programs compile in the background; `renderPreview` uses the objects program when the scene has objects and it is linked; `objectsPending()` and `pollObjects()`; the final render picks its program by the frozen scene; `deleteGpu` and context restore cover all four; `FinalRenderOptions.checkFinite` and `FinalJobOptions.checkFinite` with `RenderResult.nonFinite` (`src/render/finalJob.ts`).
    - `src/render/shaders/shade.glsl` (`#if OBJECTS`): `seatObjects()` at the top of `renderScene`; the primary `traceObjects`; the nearest solid fills slot 0 with its surface kind; water tests use the solid's distance; `groundT` −1 behind an object; the object branch of `shadeSurface` (`objectNormal`, `objectSurface`, `lightSurface`, the environment fallback for every mirror and glass material); `applyHaze` as for terrain.
    - `src/render/renderTest.ts`: with objects, wait until `objectsPending()` is false before `#bench`, `#final`, `#patch` and the screenshot, and report `objectsReadyMs`; `nancheck`; `#patch&objs=one` reports `objectMovedPx`.
    - _Requirements: 2.2, 3.5, 3.6, 3.7, 4.1, 4.3, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 5.1, 5.2, 5.4, 5.5, 5.6, 10.3_
    - _Tests: `npm run typecheck`; `npm test`; smoke screenshots, each opened and looked at: `render-test.html#objs=demo` (six kinds resting on the ground, checks on the checker, no seams), `#objs=one`, `#objs=worst`, `#objs=demo&final`; `image-diff` of the default scene against the 3.1 reference still ≤ 1; `#patch&objs=one`: `patchVsFullDiffBytes` 0 and `objectMovedPx` > 0; record `#bench` for none, demo and worst (worst ≤ 33 ms, demo ≤ 16 ms); `#final&w=1280&h=720&objs=worst&nancheck`: `samples` 32, `elapsedMs` < 20 000, `nonFinite` 0 (record); `#compile` (record)_
  - [ ] 3.3 Shadows from and onto objects
    - `src/render/shaders/shade.glsl` (`#if OBJECTS`): `objectShadow` multiplies the shadow in `shadeSurface` for terrain, plane and object points (same `full || FINAL == 1` rule and budgets as `softShadow`) and `wShadow` on the water surface; glass shadows at half strength.
    - _Requirements: 4.2, 4.6, 5.1, 5.4_
    - _Tests: smoke `render-test.html#objs=demo&el=25` (soft shadows on the land and between objects, opened and looked at); smoke `render-test.html#objs=tall` (`BENCH_OBJECTS.tall`: a Polished stone sphere of size 0.4 and lift 0.5 on the default terrain's highest texel, uv (0.619, 0.541) at world y 0.42, so it rises far above the terrain box; round top and whole shadow, opened and looked at); `image-diff` default scene still ≤ 1; record `#bench` worst and `#final&w=1280&h=720&objs=worst&nancheck` (same pass marks as 3.2)_
  - [ ] 3.4 Objects in and under the water
    - `src/render/shaders/shade.glsl` (`#if OBJECTS`): the water reflection's secondary trace also calls `traceObjects`; reflected objects fill slot 1 with `envMirror` set; objects below the surface are shaded as the lake bed (absorption along the path).
    - _Requirements: 4.4, 3.5_
    - _Tests: smoke `render-test.html#objs=demo&water=1&level=0.3` (objects mirrored in the lake; a half-sunk object shows the water line; opened and looked at); smoke `render-test.html#objs=worst&sky=storm&cover=1&fog=1&fogh=0.5&water=1` and its `#bench` (≤ 33 ms, record); `image-diff` default scene still ≤ 1; `#final&w=1280&h=720&objs=worst&nancheck` (same pass marks)_

- [ ] 4. Chrome and gold: traced reflections
  - [ ] 4.1 Spend the secondary ray on a Chrome or Gold primary hit
    - `src/render/shaders/shade.glsl` (`#if OBJECTS`): when the eye ray's solid is a Chrome or Gold object above the water, `objectNormal` before the secondary ray, then the existing reflection `marchTerrain` call and the second `traceObjects` along `reflect(rd, n)` from `p + n·0.002`; a downward mirror ray meets the ground plane or the flat water look; compose by Schlick reflectance times `tint`, the reflected colour hazed along the secondary ray; mirror objects met by the secondary ray keep the fallback.
    - _Requirements: 3.2, 3.5, 4.4, 5.1, 5.4, 5.6_
    - _Tests: smoke `render-test.html#objs=demo` and `render-test.html#objs=sphere,0.59,0.448,0.12,0,0,mirrorChrome&water=1` (the terrain, sky and lake in the ball, gold warm; opened and looked at); `#bench` worst and the storm-and-fog worst case ≤ 33 ms (record); `#final&w=1280&h=720&objs=worst&nancheck` (`samples` 32, < 20 s, `nonFinite` 0; record); `#compile` objects programs (record); `image-diff` default scene still ≤ 1_

- [ ] 5. Glass: refraction (first to cut)
  - [ ] 5.1 Spend the secondary ray on a Glass primary hit
    - `src/render/shaders/objects.glsl` and `shade.glsl` (`#if OBJECTS`): `refract` into the object (ior from `uObjMat`), `glassInterior` (at most `uObjSteps.z` steps on `-sdfObject`), `objectNormal` at the exit, `refract` out with the `dot(t, t) > 0.0` guard (total internal reflection: reflect once inside, then the environment fallback), the exit ray through the secondary trace, transmitted colour times `tint`, plus the Fresnel reflection from `objectEnv`.
    - _Requirements: 3.3, 3.4, 3.5, 4.10, 5.1, 5.4_
    - _Tests: smoke `render-test.html#objs=torus,0.59,0.448,0.12,0,90,clearGlass&water=1` and `#objs=worst` (the land seen bent through the glass, no black or speckled pixels; opened and looked at); `#final&w=1280&h=720&objs=worst&nancheck` (`samples` 32, < 20 s, `nonFinite` 0; record); `#bench` worst and storm-and-fog worst ≤ 33 ms (record); `#compile` (record)_

- [ ] 6. App and interface
  - [ ] 6.1 Pure object edits and terrain changes that keep objects
    - `src/app/objectEdits.ts`: `withObjectAdded`, `withObjectRemoved`, `withObjectDuplicated`, `withObjectChanged` (through `normalizeObject`; the same scene back when nothing changes).
    - `src/app/presetViews.ts`: `withTerrainSeed(s, seed)`; App.tsx `onRandomize` uses it; the Randomize hint in `src/ui/TerrainPanel.tsx` and the preset hint's default note say that objects stay.
    - `src/app/objectEdits.test.ts`: add appends and is a no-op at 12; remove takes the right element and ignores a bad index; duplicate offsets with `duplicateSpot` and is a no-op at the cap; change lands on the grid and clamps; each returns the same scene when nothing changes; through the store, a coalesced run of `withObjectChanged` updates is one undo entry and `endCoalesce` splits two.
    - `src/app/appLogic.test.ts`: `withTerrainPreset` and `withTerrainSeed` keep `objects`.
    - _Requirements: 7.4, 7.6, 7.7, 7.8, 10.1_
    - _Tests: `npx vitest run src/app`; `npm run typecheck`; `npm test`_
  - [ ] 6.2 The Objects page
    - In this order, in one task, so typecheck holds: `src/ui/types.ts` (the design's exact diff); `src/app/engine.ts` (`setObjectMode`, `subscribeSelection`, `getSelection`, `setSelection`, stale selection cleared in `onStore`, `addObject`, the selection ring through `setBrushCursor` mode `'select'`); `src/render/uniforms.ts` and `renderer.ts` (`'select'` in `BRUSH_COLORS` and the cursor type); `src/app/App.tsx` (`leftPage` state, `OBJECT_KIND_OPTIONS`, `OBJECT_MATERIAL_OPTIONS`, the model and the actions, `setTool` forced to orbit on the Objects page, `setObjectMode`); `src/ui/lab/mockData.ts` and `src/ui/lab/UiLab.tsx`; the rack tab control (reuse atmosphere's; move it into `src/ui/controls.tsx` as `SlabTabs` first if it lives only in `SkyPanel.tsx`); `SocketButton` gains `disabled`; `src/ui/ObjectsPanel.tsx`; `src/ui/icons.tsx` (`objects`, `sphere`, `cube`, `cylinder`, `cone`, `ring`, `cairn`, `duplicate`, `remove`); `src/ui/Studio.tsx` (Land and Objects pages, `viewportHint`); `src/ui/styles/studio.css` (the Objects slab in every height tier).
    - `scripts/e2e.mjs`: `objects: Add drops a sphere at the frame centre, selected, one undo step` (`object-add-sphere`; `objects.length` 1, `selection()` 0, chip lit, preview pixels changed in the frame, Ctrl+Z removes it, Ctrl+Y restores it); `objects: chips, sliders, material and Duplicate edit the selected object` (`object-size`, `object-lift`, `object-material-gold`, `object-duplicate`; one undo step each); `objects: the Objects page fits at 1280 x 630, 1093 x 551, 1366 x 768 and 1440 x 900` (12 objects from a link, one selected: every Objects testid and `water-level`, `water-toggle`, `material-sandstone` 'ok', `rackScroll` all 0, the Objects slab no taller than the Land page's Terrain and Sculpt); `objects: the stacked editor reaches every Objects control` (700 x 900 and 1280 x 500, no sideways scroll); the existing 1280 x 630 and 700 x 900 checks unchanged on the Land page.
    - _Requirements: 2.1, 2.7, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 7.1, 7.2, 7.3, 7.4, 7.6, 7.7, 8.6, 8.7, 8.8, 8.9_
    - _Tests: `npm run typecheck`; `npm test`; `npm run smoke -- --page ui-lab.html --out shots/objects/ui-lab.png` (the Objects page with and without a selection, opened and looked at); `npm run smoke -- --page index.html --out shots/objects/app.png --eval "document.querySelector('[data-testid=rack-page-objects]').click(); document.querySelector('[data-testid=object-add-cairn]').click()"` (opened and looked at); `npm run e2e` (every check, old and new)_
  - [ ] 6.3 Select and move objects in the viewport
    - `src/app/engine.ts`: in object mode, `onPointerDown` picks with `pickObject` and `pickTerrain` through one `screenRay`, selects and starts a drag only when the object is nearer; `onPointerMove` moves on the grab plane with `coalesceKey: 'object-move'`; `onPointerUp` calls `endCoalesce()` and clears the selection on a click that hit nothing; right, Alt and view-only always orbit; `frame()` redraws when `pollObjects()` says so; `objectCentres()` and `objectsPending()`.
    - `src/main.tsx`: the hooks `selection`, `objectCentres`, `objectsPending`.
    - `scripts/e2e.mjs`: `objects: clicking the projected centre of an object selects it` (project `objectCentres()` with `cameraBasis` and `project` from e2e-image.mjs and the frame's `fovScale`; R2.6); `objects: dragging an object moves it as one undo step` (u, v change, Ctrl+Z restores them exactly, the object's centre y follows the terrain); `objects: a click on empty ground clears the selection, an orbit drag keeps it`; `objects: on the Land page a drag that starts on an object orbits` (camera changes, u, v and selection unchanged); `objects: sculpting under an object lifts it in the same frame` (Raise stroke under it: `objectCentres()[0][1]` rises and the preview changes in its box); `objects: the phone viewer draws objects and a tap does not select`.
    - _Requirements: 2.6, 4.5, 8.1, 8.2, 8.3, 8.4, 8.5, 10.2_
    - _Tests: `npm run typecheck`; `npm test`; `npm run e2e`_
  - [ ] 6.4 Delete, Escape and the tool keys
    - `src/app/shortcuts.ts`: `{ kind: 'deleteObject' }` for Delete and Backspace (editing, no modifiers, no repeat), `ShortcutHandlers.deleteObject`, `escapeTarget`; `src/app/App.tsx`: the handlers (delete only on the Objects page with a selection; Escape by `escapeTarget`; a tool key also switches to the Land page).
    - `src/app/appLogic.test.ts`: `shortcutFor` maps Delete and Backspace to `deleteObject` only when editing and not on repeat, and never with Ctrl, Cmd or Alt; `escapeTarget` picks link fallback, then render, then selection, then null.
    - `scripts/e2e.mjs`: `objects: Delete removes the selected object and Ctrl+Z restores it`; `objects: Escape leaves a render first, then clears the selection`; `objects: a tool key switches back to the Land page`.
    - _Requirements: 7.5, 9.1, 9.2, 9.3_
    - _Tests: `npx vitest run src/app`; `npm test`; `npm run e2e`_

- [ ] 7. Verification and docs
  - [ ] 7.1 The worst case and the link through the real app
    - `scripts/e2e.mjs`: build the worst-case link in Node with Vite's `server.ssrLoadModule('/src/scene/serialize.ts')` and `/src/objects/benchScenes.ts` (`encodeScene` of `DEFAULT_SCENE` with `BENCH_OBJECTS.worst`), not by clicking Add; checks `objects: the worst-case link keeps orbiting at >= 30 fps`; `objects: the worst-case link renders 1280 x 720 with all 32 samples in under 20 s` (status `samples` 32, and `diffStats` against a render of the same scene without objects shows the objects in the frame); `objects: copy link reopens the same objects` (deep-equal); `objects: on a second load of an objects link the objects show within 3 s of ready` (`objectsPending()`; record both loads); update the header comment and the check count.
    - _Requirements: 1.2, 4.9, 5.3, 5.4, 5.6, 5.9_
    - _Tests: `npm run e2e` (every check passes); `npm test`; `npm run build`_
  - [ ] 7.2 Budgets and docs
    - Measure on the integrated GPU and write into tech.md's budgets table and `.kiro/specs/renderer/design.md`: `#bench` none, demo, worst and storm-and-fog worst; `#final&w=1280&h=720&objs=worst`; `#compile` for the four programs; the first lit frame of the built app (`npm run build`, `npm run preview`, time to `__cairn.ready` on a warm cache, and once on a fresh profile); the objects-shown time from 7.1; `pickObject` time; the bundle size.
    - Docs, as listed in the design's "Docs touched": `docs/architecture.md`, `.kiro/steering/structure.md`, `.kiro/steering/tech.md` (P5 row, "Where tests live", commands, e2e count), `.kiro/steering/shaders.md` (object SDF mirror rule, `fileMatchPattern` gains `src/objects/sdf.ts`, the `OBJECTS` define and the call-site rule), `.kiro/hooks/property-tests.json` (an `src/objects/` matcher running `npx vitest run src/objects`), `.kiro/steering/product.md` (scope row and status line); then tick the tasks that passed and run `node scripts/readme-features.mjs`.
    - _Requirements: 5.5, 5.9 (and the docs the steering requires)_
    - _Tests: `npm run build` (JS under 400 kB gzipped); `node scripts/readme-features.mjs --check` exits 0; `npm test`; `npm run e2e`_

## Notes

- Measuring: run before and after interleaved, three runs each, in one session, and say in the record if another process was using the GPU (the review and this revision both saw run-to-run noise of about 2x on a shared GPU). Pass marks are the budgets in requirements R5; "record" numbers go in renderer/design.md.
- Every shader save fires the shader-smoke hook (`npm run smoke -- --page render-test.html`), which compiles only the plain program; from task 3.1 on, also smoke a page with `objs=` so the objects program is compiled and looked at.
- `render-test.html` with objects reports ready only after the objects program is drawn (`objectsReadyMs`), so screenshots and benchmarks never measure the plain program by mistake.
- Smoke-test pages go without a leading slash under Git Bash (`--page "render-test.html#objs=demo"`), as tech.md says.
