# Spec review: across the four new specs

Findings about how the sample-gallery, objects, atmosphere and terrain-shaping specs interact with each other and with the existing app. Reviewed on Nov 28, 2026 by a Claude Code review agent; these cross-spec findings were not separately verified.

## X1 (blocker)

**Where:** .kiro/specs/atmosphere/ (tasks.md missing)

**Issue:** The atmosphere spec has no tasks.md. Kiro implements task by task, so this spec cannot be implemented, verified task by task, or ordered against the other three specs. R6.6 also requires a CPU mirror of the cloud and fog maths, but the design names no TypeScript module for it.

**Evidence:** `ls .kiro/specs/atmosphere/` lists only `.config.kiro`, `design.md` and `requirements.md`, while objects, terrain-shaping and sample-gallery each have a tasks.md with a wave graph. R6.6 says: "IF any new blending or density calculation for clouds or fog appears in GLSL THEN THE SYSTEM SHALL provide a matching TypeScript function". No file is given for that function anywhere in design.md.

**Suggested spec edit:** Add .kiro/specs/atmosphere/tasks.md with waves, each task naming its test: (1) AtmosphereState in types.ts, constants, DEFAULT_SCENE, normalizeSky, scene.arb.ts, then validate.test.ts. (2) SkyPresetDef.suggested.atmosphere, then presets.test.ts. (3) uClouds and uFogAtm in uniforms.ts, plus the finite-uniform property in render.test.ts. (4) Fog in applyHaze and coverage/altitude in cloudLayer, checked with smoke and `render-test.html#bench`. (5) A separate, cuttable task for the cloud-shadow function. (6) App.tsx onSkyPreset writes atmosphere, plus the Air controls, plus mockData.ts. (7) The e2e pixel-diff and layout checks. (8) A CPU mirror in `src/sky/atmosphere.ts` (effectiveCoverage, groundFogAmount) with a test, or delete R6.6 if nothing on the CPU uses it.

## X2 (blocker)

**Where:** terrain-shaping design.md §New types / §New export in defaults.ts; objects design.md §Scene types; atmosphere design.md §Scene model

**Issue:** The three model specs extend the Scene in incompatible ways. terrain-shaping makes `shape?` optional and keeps it out of DEFAULT_SCENE. objects and atmosphere add required fields that DEFAULT_SCENE carries. With an optional `shape`, DEFAULT_SCENE stops being normalized, which turns tests red. TypeScript also stops flagging the hand-built TerrainState literals that silently drop `shape`.

**Evidence:** terrain-shaping: "`DEFAULT_SCENE.terrain` does not include a `shape` field; normalizeScene fills it" and "shape?: TerrainShapeState; // absent in old links". This contradicts validate.test.ts:101, `expect(normalizeScene(DEFAULT_SCENE)).toEqual(DEFAULT_SCENE)`, and the defaults.ts header: "Every value must already be normalized ... which validate.test.ts checks". Literals that would drop `shape` with no type error: App.tsx onRandomize `terrain: { seed: randomSeed(), preset: s.terrain.preset, strokes: [] }`, presetViews.ts withTerrainPreset `terrain: { seed: s.terrain.seed, preset: id, strokes: [] }`, and renderTest.ts sceneFrom. sample-gallery R1.1 (`normalizeScene(s)` deep-equals `s`) would then fail for every sample that omits `shape`. The atmosphere design also names a path that does not exist: "`src/app/skySun.ts` ... `withSkyPreset(id)`". skySun.ts only exports suggestedSun, and the preset is applied inline in App.tsx onSkyPreset as `sky: { preset: id, sun: suggestedSun(id, s.camera), haze: ... }`.

**Suggested spec edit:** Adopt one rule, written in all three specs: every new field is required in types.ts, present in DEFAULT_SCENE, and filled by normalizeScene for old JSON. normalizeScene takes `unknown`, so old links need no optional types. terrain-shaping should make `shape: TerrainShapeState` required and add `shape: DEFAULT_SHAPE` to DEFAULT_SCENE.terrain. Each spec's model task should list the literals it must update: App.tsx onRandomize and onSkyPreset (atmosphere: write `atmosphere` there, not in skySun.ts), presetViews.ts withTerrainPreset, renderTest.ts sceneFrom, src/ui/lab/mockData.ts, serialize.test.ts GOLDEN_SCENE, presets.test.ts, and samples.ts once it exists.

## X3 (blocker)

**Where:** objects tasks.md 1.6 + design §Data Models; terrain-shaping tasks.md Notes + 2.2; atmosphere design §Testing (Link round-trip)

**Issue:** The new default blocks are always encoded. Their keys are not in the frozen LINK_DICTIONARY, so every share link grows about 4x and two existing serialize tests fail. GOLDEN_SCENE is a literal without the new fields, so the frozen-format test also fails after each spec lands. The specs claim the opposite.

**Evidence:** I measured with shots/spec-review/cross-links.ts, using a copy of the frozen dictionary. The default scene link goes from 51 to 211 chars once `objects: []`, the default `atmosphere` and the default `shape` are present. GOLDEN_SCENE goes from 162 to 311 chars. The tests that fail: serialize.test.ts:123 `expect(encoded.length).toBeLessThanOrEqual(64)`, :129 `toBeLessThanOrEqual(200)`, and :133 `expect(decodeScene(GOLDEN_PAYLOAD)).toEqual(GOLDEN_SCENE)` (the decoded scene gains `objects: []` and the other blocks). The specs say: objects 1.6, "no changes to the test file are needed"; objects design, "no change to `GOLDEN_PAYLOAD`"; terrain-shaping Notes, "will compress slightly less ... acceptable within the 400 kB gzipped bundle budget", which confuses link length with bundle size.

**Suggested spec edit:** The first model spec to land adds a shared serialize rule, and the other two reference it. `encodeScene` writes sparse JSON: it omits `objects` when empty, `terrain.shape` when it equals DEFAULT_SHAPE, and `sky.atmosphere` when it equals its default. normalizeScene refills them on decode, so P1 holds and unchanged scenes encode byte-identically to today. Pin that with a test: `encodeScene(DEFAULT_SCENE)` equals the pre-feature payload string. Update the GOLDEN_SCENE literal with the default blocks, but never GOLDEN_PAYLOAD. Keep the 64- and 200-char link tests. Add a length test for a scene with 12 objects (I measured 390 chars).

## X4 (blocker)

**Where:** atmosphere design.md §Shader uniforms, §Sky preset extension, §Error Handling; requirements R5.2

**Issue:** Default coverage is 0, and coverage is applied as a multiplier on the preset's own cloud cover. That removes the clouds from DEFAULT_SCENE, from every link already shared and from every authored gallery sample. All the model specs promise that old links render as before, so this breaks that promise.

**Evidence:** Design: "the effective coverage used for the threshold becomes `uCloud.x × uClouds.x`", with default `coverage: 0`, and "The defaults equal the `clear` preset's suggested values, so the visual output for any existing link is unchanged." Code: src/sky/presets.ts sets clear `cover: 0.38`, dusk 0.4, storm 0.88 and bloodMoon 0.28. sky.glsl cloudLayer returns `vec4(0.0)` when cover <= 0. defaults.ts describes the opening shot as "under a clear sky with drifting cloud". The preset table ("`clear` | 0 | ... Clear day, no clouds") also changes today's Clear look.

**Suggested spec edit:** Make the neutral atmosphere reproduce today's pixels. Store `clouds.coverage` as absolute coverage. When it is missing, normalizeSky fills it from `SKY_PRESETS[sky.preset].clouds.cover`; when a preset is picked, write that preset's cover. Set the shader threshold from `uClouds.x` directly. Make the default `altitude` equal today's implicit projection, so altitude at its default changes nothing. Change the preset table so Clear keeps 0.38. Add a smoke check that compares a default-scene `render-test.html` screenshot before and after the change; the gallery spec relies on it.

## X5 (blocker)

**Where:** terrain-shaping R4.1 + design §Shape section UI; objects R7.1-7.2 + tasks 5.4; atmosphere R3.1-3.2 + design §UI section

**Issue:** With the Shape section, the Objects panel and the Atmosphere section all present, both racks overflow at every three-column size. That breaks app-shell R2.2 (no panel scrolling above 900x540) and the existing 1280x630 e2e check. The two specs that discuss layout also cite the wrong tiers.

**Evidence:** I measured with shots/spec-review/cross-layout.mjs. Free space in the left rack today: 21 px at 1440x900, 29 px at 1280x630, 16 px at 1093x551. In the right rack about 56 px is free above Render at 1280x630 (slabs 302+101+64 px in a 545 px rack). One slider row is 39 px at 630 px tall and 53 px at 900. Estimated additions: Shape is 3 to 4 sliders plus a label, about 133 to 172 px. Objects is about 310 px: a head, 6 add sockets, the list, 6 material spheres, 3 sliders and the actions row. Atmosphere is 4 sliders plus a label, about 172 px. At 1280x630 that leaves the left rack about 420 px over and the right rack about 116 px over. The e2e check that fails: "1280 x 630 desktop: the water Level slider and the View controls are on screen and unobstructed" with `rackScroll.every((t) => t === 0)`. The binding rule is app-shell R2.2: "wider than 900 px and taller than 540 px ... without scrolling the page or a panel". Objects R7.2 says "at or below 540 px tall (the stacked-editor tiers)". Atmosphere R3.2 calls 760 px "the stacked-editor tightening tier". Objects task 5.4 names `src/app/Studio.tsx`; the real file is `src/ui/Studio.tsx`.

**Suggested spec edit:** Write one shared layout decision into all three specs, with height budgets per tier. A feasible arrangement: (a) The Sculpt slab head gets a "Brush | Shape" switch. The Shape page swaps out the brush body and holds Roughness, Erosion, and Terraces with Strength sharing one row: 3 rows, about 117 px, which fits the Sculpt body (about 128 px at 551). (b) The Terrain slab head gets a "Land | Objects" switch. Objects replaces the Terrain and Sculpt slabs (309 px at 630, 262 px at 551) with: kind sockets, material spheres, Size, Lift and Yaw, Duplicate and Delete as head buttons, and no scrolling list (select in the viewport). (c) The Sky slab head gets a "Sun | Air" switch. Air replaces the dome and readout (about 190 px at 630) with Coverage, Altitude, Fog density and Fog height (156 px). Any other arrangement must pass the same check. Rewrite the tier wording to cite app-shell R2.2. Extend e2e layoutChecks so that at 1280x630, 1093x551 and 1440x900 it switches to every page and asserts each new testid is 'ok' with rackScroll 0. Fix the Studio.tsx path.

## X6 (blocker)

**Where:** objects design.md §Shader SDF march + §GLSL integration; objects R6; atmosphere R6.3-6.4

**Issue:** The objects design evaluates object SDFs inside every terrain march step and every shadow step. A lower-bound prototype (12 spheres, the cheapest kind) already sits on the 30 fps line, and adding atmosphere-like work crosses it. The chrome and glass secondary marches would add more. The specs' final-render checks cannot catch this.

**Evidence:** The design says: "The primary march loop in `main.glsl` currently calls `terrainSDF(p)` ... it calls `sdfScene(p)`". There is no terrainSDF. marchTerrain in terrain.glsl uses vertical clearance `d = p.y - terrainH(p.xz)`, and softShadow uses `float d = q.y - terrainH(q.xz)`. I measured with shots/spec-review/stack-bench.mjs, which patches the shader at shaderSource time: 12 spheres with an AABB reject inside every marchTerrain and softShadow step, `render-test.html#bench`, 1440x900, scale 0.75, AMD Radeon iGPU. Results over two runs, base / objects / objects plus a cloud-shadow fbm and a fog exp: 7.96 / 32.6 / 34.9 ms per frame in run 1, and 11.9 / 31.2 / 29.4 ms in run 2. The budget is 33 ms. Final 1280x720 rose from 4.0-4.3 s to 5.8-9.5 s, still with 32 samples. FinalJob "Refinement stops early if the time budget would be exceeded", so the specs' "under 20 s" checks always pass. The terrain box top `uMaxHeight` (heightBound of the heightmap) would also clip objects lifted above the peaks.

**Suggested spec edit:** objects design: leave marchTerrain and softShadow unchanged. Add a per-ray object pass. Test the 12 packed bounding spheres analytically once per ray. Sphere-trace only the candidates inside their [tIn, tOut], with named OBJ_STEPS and OBJ_SHADOW_STEPS in PREVIEW_QUALITY and FINAL_QUALITY. Take the nearer of the terrain hit and the object hit. Shadow rays do the same. Objects are bounded by their own spheres, not by uMaxHeight. In objects R6 and atmosphere R6, define one stacked worst-case scene: 12 objects including 2 mirrorChrome and 1 clearGlass, storm coverage 1, fog density 1, water on, erosion at max. Acceptance: `render-test.html#bench` on it stays under 33 ms per frame, and `#final&w=1280&h=720` completes with `samples === 32`, not merely under 20 s. Record the numbers in the tech.md budgets table.

## X7 (major)

**Where:** atmosphere design.md §Shader implementation (Ground fog, Cloud shadows); objects design.md §GLSL integration

**Issue:** The new atmosphere effects are attached to terrain-only code paths, and objects are shaded in a separate path. Objects would get no ground fog and no cloud shadows, and the water surface gets no ground fog. The fog is also applied twice, and the proposed cloud shadow is not positional, so it would dim every pixel uniformly instead of casting shadows.

**Evidence:** Atmosphere: "In `shade.glsl`'s `shadeGround`, after `lightSurface`, the terrain colour is blended towards `uHazeColor` by `groundFogAmount(p.y)` before `applyHaze` runs" and "In `sky.glsl`'s `applyHaze`, the fog contribution along the ray is integrated": that is two fog applications. The water surface is shaded by `applyHaze(col, ro, rd, tw)` in renderScene, outside shadeGround. The cloud shadow is "computed from one `cloudLayer` evaluation looking straight up from the hit point". But `vec4 cloudLayer(vec3 rd)` depends only on direction (`vec2 p = rd.xz / (rd.y + 0.1) * uCloud.z`), so it returns the same value for every hit point. Objects: "Index 0 (`mirrorChrome`): reflects the view ray and re-runs `sdfScene`", shaded outside shadeGround. objects R5.3 requires haze to apply to objects "exactly as it does to terrain".

**Suggested spec edit:** atmosphere: apply ground fog in one place only, inside applyHaze, integrated over [0, t]. Every hit (terrain, lake bed, reflections, water surface, objects) already passes through applyHaze. Add a positional `cloudShadow(vec3 p)`: project p along uSunDir onto the deck plane and run a short fbm (2 octaves in preview and final, the same uniform). Multiply it into a shared `sunShadow(p, n)` helper used by every surface. objects: shade object hits with `lightSurface(Surface, ...)`, `sunShadow` and `applyHaze`, so fog, cloud shadows and haze reach objects automatically. Whichever spec lands second states that it calls these hooks.

## X8 (major)

**Where:** objects design.md §Uniform budget / buildObjectUniforms + tasks 4.4, 6.5; terrain-shaping design.md §Debounce wiring

**Issue:** Object base heights are resolved on the CPU from the heightmap only when the scene changes. The heightmap changes without a scene change during sculpt drags, and terrain-shaping's debounced rebuild lands after the store update. Objects would float or sink until the next unrelated edit. The objects tasks also wire the packing through a function that has no heightmap parameter.

**Evidence:** Objects task 6.5: "Pass the live heightmap to `buildObjectUniforms` on every scene change". Task 4.4: "update `buildSceneUniforms` to call `buildObjectUniforms`". In the code, `export function buildSceneUniforms(scene: Scene): SceneUniforms` (uniforms.ts) takes no heightmap. During a stroke, engine.ts frame() calls `this.renderer.updateHeightmap(this.sync.heights, rect)` with no store change. terrain-shaping 7.2 schedules "a debounced terrain rebuild (150 ms)" after the store update. FinalJob freezes `new Float32Array(this.heights), this.uniforms` separately (renderer.ts:322).

**Suggested spec edit:** objects design: make CairnRenderer own the object packing. It re-packs base heights in setHeightmap, in updateHeightmap (only objects inside the dirty rect), and in setScene when objects change, always from the renderer's own heights, so the final job freezes consistent data. A simpler alternative: pack only u, v, lift and size, and compute the base y in the shader with `terrainH(center.xz)` once per ray in the object pass (see X6). Keep `buildSceneUniforms(scene)` unchanged. terrain-shaping design: state that objects re-seat when the debounced rebuild calls setHeightmap. pickObject uses the same live heights through the same base-height function.

## X9 (major)

**Where:** terrain-shaping tasks.md 5.1, 8.1 + design §Extended buildHeightmap; sample-gallery R5.2-5.3 + design getSampleThumbnail

**Issue:** Three caches key terrain on seed and preset only. With terrain-shaping, shape changes would hit the stale base memo (the sliders would appear to do nothing), and both thumbnail paths would show unshaped relief.

**Evidence:** heightfield.ts baseFor: `if (!lastBase || lastBase.seed !== seed || lastBase.preset !== preset)`. thumbnails.ts: `const key = (seed, preset) => `${seed >>> 0}:${preset}`` and `makeThumbnail` calls `generateBase(seed, preset)`. sample-gallery R5.2 uses `generateBase(sample.scene.terrain.seed, sample.scene.terrain.preset)`, with no shape. terrain-shaping 5.1 only says "Update `buildHeightmap` ... to pass `terrain.shape` ... to `generateBase`", and 8.1 says "pass the current `terrain.shape` to `buildHeightmap` (or its equivalent)", although the thumbnails never call buildHeightmap.

**Suggested spec edit:** terrain-shaping 5.1: key the baseFor memo on (seed, preset, shapeKey(shape)), and add a heightfield.test.ts case: two buildHeightmap calls that differ only in shape return different maps. terrain-shaping 8.1: thumbnails.ts keys and generates with shape. sample-gallery: do not add a second thumbnail generator. Reuse one shape-aware module, or better, use baked images (X14).

## X10 (major)

**Where:** terrain-shaping design.md §Erosion budget analysis + §Timing; requirements R2.6, R4.5

**Issue:** The terrain-shaping timing claims leave out the base generation and are about 3 to 5 times optimistic for an iterative erosion pass. At max erosion, generation would break the 50 ms budget and likely the test's 100 ms fail line. The cost then repeats wherever terrain is generated: preset thumbnails, sample thumbnails and undo/redo/link rebuilds.

**Evidence:** Under `npm test` load today, generateBase is already at the budget (fastest of 7, in ms): peaks 50.5, mesa 47.9, archipelago 42.2, canyon 42.7. A minimal deterministic 8-neighbour steepest-descent kernel on 256² (shots/spec-review/erosion-bench.mjs, Node) costs 46-63 ns per texel per pass: 20 passes 71 ms, 32 passes 97 ms. The design claims "32 passes ... measured at 20–30 ms" and also "With 20 passes ... approximately 30–40 ms", which contradict each other, and that this was "measured ... on the target AMD Radeon integrated GPU", although the pass runs on the CPU. It then says "Combined at maximums: approximately 30–40 ms" without the 17-50 ms base. R4.5 also rebuilds 5 preset thumbnails on every shape change.

**Suggested spec edit:** Replace iterative erosion with an analytic, derivative-damped octave layer: src/terrain/noise.ts already has `erodedFbm` (one extra noise layer, about 5-8 ms). Otherwise, cap the pass count so that base plus shape at max stays under 50 ms, measured by the existing fastest-of-7 test, and record the measured number. Restate the budget as generateBase plus applyShape at max under 50 ms. Drop R4.5 or limit it to the active preset. Note in the sample-gallery spec that shaped samples must not be generated on first paint.

## X11 (major)

**Where:** objects tasks.md 1.5/2.3; atmosphere design §Testing; terrain-shaping tasks.md 1.4/2.1 (all omit src/scene/scene.arb.ts)

**Issue:** No spec extends the shared scene arbitraries or the invariant checker. The checker fails as soon as an `objects` key exists, and the P1 property (500 runs) never generates non-default objects, atmosphere or shape, so every "P1 extended" claim goes untested.

**Evidence:** scene.arb.ts sceneProblems: `check(keys(s) === 'camera,material,sky,terrain,v,water', ...)`. This runs inside validate.test.ts "always returns a scene with every field in range and on the grid". plausibleRawScene and arbRawScene have no objects, atmosphere or shape fields, so `arbScene` always normalizes them to defaults. `grep` for scene.arb, sceneProblems or arbScene across the four new specs finds no matches.

**Suggested spec edit:** Add to each model spec's first test task: extend scene.arb.ts with (a) wild values for the new field in arbRawScene; (b) plausible, slightly out-of-range values in plausibleRawScene (objects: 0 to 14 entries of all kinds and materials; shape: all four fields; atmosphere: all four fields); (c) sceneProblems range and grid checks for the new fields, plus the updated key list. The existing P1 tests in serialize.test.ts then cover all three features without new round-trip tests.

## X12 (major)

**Where:** sample-gallery design §Components (types.ts additions) + tasks 4.3/5.4; objects design §View model extension + tasks 5.3; terrain-shaping tasks 7.1; atmosphere design §Architecture

**Issue:** Each spec extends the UI view model and actions in its own way, some pieces are missing, and none updates the UI lab. Adding required StudioModel fields breaks `npm run typecheck`, and therefore build and deploy.

**Evidence:** ScenesButton takes `onToggle`, but sample-gallery adds only `onOpenSample` and `onDismissGallery` to StudioActions, so there is no toggle action and nowhere for `panelOpen` state to live. Objects: "ObjectsModel ... Added to StudioModel and StudioActions respectively", with no field name, and its own `onObjectSliderCommit()`. terrain-shaping adds `onShapeCommit()`. App.tsx already shares one `onSliderCommit: endCoalesce` for all sliders. Atmosphere uses `onAtmosphere(a)` (mermaid) but never extends SkyModel. src/ui/lab/mockData.ts `export function mockModel(): StudioModel` and UiLab.tsx's `StudioActions` object are named in no spec.

**Suggested spec edit:** Give each spec an exact ui/types.ts diff. sample-gallery: `StudioModel.gallery: GalleryModel` and `onToggleGallery()`. objects: `StudioModel.objects: ObjectsModel`. atmosphere: `SkyModel.atmosphere: AtmosphereState` and `onAtmosphere(patch: Partial<...>)`. terrain-shaping: `TerrainModel.shape` and `onShape(patch)`. All new sliders reuse `onSliderCommit`. Put the mockData.ts and UiLab.tsx updates in the same task, so typecheck passes after every task.

## X13 (major)

**Where:** objects tasks.md 7.1-7.2; atmosphere design §Testing (Smoke); terrain-shaping tasks.md 9.2

**Issue:** The verification tasks run smoke and final renders "with objects placed" or with atmosphere values, but render-test.html cannot express any of the new fields. Its scene literal also stops compiling once the fields are required.

**Evidence:** renderTest.ts lists its hash options: "sky, mat, preset, seed, water, level, haze, az, el, yaw, pitch, dist, fov, scale". It has nothing for objects, coverage, fog or shape, and sceneFrom returns a hand-built `Scene` literal. Objects 7.1 says "Run `npm run smoke -- --page render-test.html ...` with all six kinds placed", and 7.2 says "with 12 spheres placed". Atmosphere asks for a "Screenshot of each preset with its suggested atmosphere values". terrain-shaping 9.2 smokes index.html, where shape cannot be set either.

**Suggested spec edit:** The first spec to land gets a shared task: build renderTest.ts sceneFrom through `normalizeScene({...})`, and add hash keys `cov, alt, fog, fogh, rough, erosion, terraces, tstr`, `objs=kind,u,v,size,lift,yaw,mat;...` and `stack` (the X6 worst case). Each later spec's verification task then cites exact URLs, such as `render-test.html#bench&stack` and `render-test.html#final&w=1280&h=720&stack`, with pass criteria (ms per frame, samples).

## X14 (major)

**Where:** sample-gallery requirements R1.3, R5; design §Data Models + §Components (getSampleThumbnail)

**Issue:** The gallery as written showcases none of the new features and would fail its own normalization test once they land. Its thumbnails are 32 px heightfield reliefs, which cannot show sky, material, fog or objects. Two of the six samples are archipelagos and would look nearly the same. The thumbnail type and the test environment are also wrong.

**Evidence:** The sample table has no objects, atmosphere or shape columns, and the design says "All scenes have `v: 1`, `terrain.strokes: []`". R1.3 restricts samples to "terrain presets, sky presets, materials and value ranges". Samples 3 and 6 are both `archipelago`. R5.2 says it "use[s] `reliefThumbnail(h, 32)`" to return an `ImageData`, but thumbnail.ts:30 is `reliefThumbnail(h, size): Uint8ClampedArray`, and Vitest runs in Node (tech.md), where `ImageData` does not exist, so test 3.2 cannot run.

**Suggested spec edit:** Implement the gallery against today's features, then add a final task to each later spec: "refresh one or two samples to showcase this feature, and rebake thumbnails". Target set: Peaks shore with a cairn and one chrome sphere; Mesa with terraces 6 at 0.8 under dusk with light fog; Archipelago in a storm (coverage 0.9, fog 0.4); Canyon with erosion and sandstone; Dunes under blood moon with a glass torus; Basalt peaks with a high deck and three cairns. Limit each sample to 4 objects and at most 1 glass, and check each one's preview ms in e2e. Replace relief thumbnails with baked 160x90 JPEG/WebP data URLs, generated by a script from `render-test.html#final` into `src/scene/sampleThumbs.ts`. At about 5 kB each that is about 30 kB of JS, against 131.7 of 400 kB gzipped. Tests then check that each id has a thumbnail string, not ImageData.

## X15 (major)

**Where:** sample-gallery R2.1, R3.1-3.2, R4.1; design §Architecture; tasks 5.1-5.4, 6.1

**Issue:** Several interactions with the existing app are unspecified: the first-visit strip and every existing e2e check, the phone viewer, opening a shared link, and the water/camera guard.

**Evidence:** Every e2e run uses a fresh context (`openApp` → `browser.newContext`), so `cairn.gallery.dismissed` is never set and the strip is visible in all 61 checks, including the 1280x630 no-scroll probe and frame-guide alignment. PhoneStudio (src/ui/Studio.tsx) renders `<header className="phone-top">` and no TopBar, so the "Scenes button in the top bar" does not exist on phones. The spec says nothing about a visit that opens with `#scene=`. R2.1 uses `setScene(sample.scene, { history: 'push' })`, but tech.md requires: "Any UI change to the water or the camera goes through `keepEyeAboveWater` ... in the same update".

**Suggested spec edit:** Place the strip in the screen band below the 16:9 frame guides, using `model.frame`, never over the frame rect. The band is about 80 px at 1280x630 and about 72 px at 1093x551; give the strip a height budget per tier. Hide the strip when the page opened with a `#scene=` link. On the phone viewer, either add a Scenes button to the phonebar or state that phones get no gallery. Use `updateScene(() => keepEyeAboveWater(sample.scene))`. e2e sets the dismissed key with `addInitScript`, except in the gallery check.

## X16 (major)

**Where:** all four specs (no shared order); .kiro/steering/product.md §Scope, §Non-goals

**Issue:** No spec states the cross-spec implementation order or cut lines. The combined scope also contradicts the always-included product steering, with feature freeze in three days.

**Evidence:** product.md: "Feature freeze is Dec 1, end of day"; Non-goals: "Feature parity with the original program"; Scope row "Primitive objects | Stretch | Spheres and stacked stones"; no row for terrain shaping or ground fog. objects expands the scope to "a classic set of six kinds ... with six object-specific materials". The tasks total 73 subtasks (16 + 32 + 25), plus atmosphere's unwritten tasks.

**Suggested spec edit:** Add an "Order and cut lines" note to each spec's tasks.md. (0) Shared groundwork, done in the first spec: X2 rule, X3 sparse encode, X11 arbitraries, X13 render-test keys, X20 README filter. (1) sample-gallery with today's features: no shader work, visible to judges, PRD stretch. (2) atmosphere: closes the PRD "Cloud layer" stretch and creates the fog and cloud-shadow hooks objects reuse. (3) objects with a cut line: sphere, cairn, polishedStone, matteClay and mirrorChrome first (the PRD's "spheres and stacked stones"), the rest only if the X6 bench holds. (4) terrain-shaping, CPU only and not in the PRD, cut first. Specs 2-4 each end with the X14 sample refresh. Update product.md's scope table, the Non-goals wording (closer parity of function, still no copied names, icons, layouts or presets) and the status line in the same change.

## X17 (major)

**Where:** objects design.md §App wiring (Click-to-select, Keyboard); sample-gallery R4.3/R4.5

**Issue:** Pointer and keyboard ownership collide across the new features. In the default Orbit tool, a pointer-down on an object would select and drag it instead of orbiting. Escape now has four candidate meanings with no precedence defined.

**Evidence:** Objects: "Click-to-select: on a viewport pointer-down without a sculpt tool active". But the default tool is 'orbit' (App.tsx `useState<Tool>('orbit')`), and engine.ts onPointerDown sets `this.orbitDrag = true` whenever not sculpting. Objects says "Escape deselects". App.tsx escape is `if (linkFallback) setLinkFallback(null); else engine.backToEdit();`. The gallery panel also needs a close key. shortcuts.ts maps '1'–'4' to TOOLS.

**Suggested spec edit:** objects: select and move objects only in an explicit mode: either a 'place' Tool (TOOLS gains it, key '5') or the Objects page from X5, which sets that tool. Orbit stays orbit. Define Escape precedence once in shortcuts.ts and App.tsx: close the gallery panel, then dismiss the link fallback, then leave the render, then deselect the object. Add appLogic.test.ts cases for that order and for Delete only acting when an object is selected.

## X18 (minor)

**Where:** objects design.md §GLSL integration; atmosphere design.md §Shader implementation; tech.md budgets (First lit frame)

**Issue:** Neither shader spec tracks shader compile time. The first-lit-frame budget is already marginal, and both designs add new inlined call sites that the shade.glsl structure note warns against.

**Evidence:** tech.md: "First lit frame | Within 3 s on a warm cache | ... 2.7 s on a fresh browser profile". `render-test.html#compile` (blocking compile, unique source) on this GPU: preview 2.7-4.0 s and final 3.0-3.3 s across runs. shade.glsl says: "the D3D shader compiler behind WebGL on Windows inlines every call, so the expensive pieces (ground shading and the sky) each appear exactly once below". Objects adds a chrome re-march and shade, and a glass refraction march. Atmosphere adds a cloudLayer evaluation in shade.glsl. My patch, which added no new call sites, stayed within the run-to-run noise (2.7-5.4 s), so the risk lies in the new call sites.

**Suggested spec edit:** In both shader specs, add a rule and a check. No new call site of shadeGround, lightSurface, skyColor, cloudLayer or marchTerrain. Chrome and glass secondary rays reuse renderScene's existing reflection slot (slot 1) and its single sky lookup. The cloud shadow is a new small function. Acceptance: the `render-test.html#compile` preview number stays within +15% of the pre-feature number measured in the same session, recorded in the renderer design.md.

## X19 (minor)

**Where:** objects design §Testing (P5 in sdf.test.ts) + tasks 7.4; atmosphere design §Correctness Properties; terrain-shaping design §Correctness Properties + tasks 9.1

**Issue:** Property ids, test placement and steering updates are inconsistent across the specs. New modules fall outside the hooks and steering file matches that enforce the mirror and property rules.

**Evidence:** Objects puts a link round-trip property "**P5** ... `src/objects/sdf.test.ts`" in an SDF test file, while atmosphere and terrain-shaping put their P1 extensions in serialize.test.ts. Atmosphere and terrain-shaping number local "Property 1..7", which collides with tech.md's rule "Put the property id first in the test name, e.g. 'P2: ...'". Objects 7.4 and terrain-shaping 9.1 say "all 18 existing test files", which is wrong after the first spec lands. shaders.md `fileMatchPattern: ["src/render/**", "src/materials/blend.ts"]` and the property-tests hook matchers (terrain, scene, materials) do not cover `src/objects/sdf.ts`, the new CPU mirror. No spec updates tech.md's P table, the "Where tests live" table, structure.md or docs/architecture.md.

**Suggested spec edit:** Assign global ids and register them in the tech.md P table: P5 objects normalize and round-trip (in serialize.test.ts or validate.test.ts), P6 shape pass is a no-op at neutral and keeps heights in [0, 1] (shape.test.ts), P7 every sample is pre-normalized (samples.test.ts). Rename the local "Property N" labels. Add `src/objects/**` to the shaders.md fileMatchPattern and to the property-tests hook. In each spec's last task, update the tech.md and structure.md tables and architecture.md. Replace "18" with "every test file".

## X20 (minor)

**Where:** atmosphere requirements.md line 1; terrain-shaping requirements.md line 1; scripts/readme-features.mjs (used by spec-readme hook)

**Issue:** The generated README would title two features by their folder names. It would also advertise all four unbuilt features as soon as the spec-readme hook fires.

**Evidence:** Both files start with "# Requirements Document". readme-features.mjs takes the first H1 and strips `^requirements(\s+document)?`, which leaves "" and falls back to the folder names "atmosphere" and "terrain-shaping". `node scripts/readme-features.mjs --check` already exits 1. The generator lists every `.kiro/specs/*/requirements.md`, whether or not the feature is built.

**Suggested spec edit:** Change the H1s to "# Requirements: Atmosphere" and "# Requirements: Terrain shaping", and drop the duplicate heading. In the first spec implemented, add a task: readme-features.mjs skips a spec whose tasks.md has unticked top-level tasks (or one without a tasks.md), with `--check` covering the skip.

## X21 (minor)

**Where:** terrain-shaping R4.6 + design §Preset looks reset; objects R1 (no rule); sample-gallery R2

**Issue:** The specs do not say what Randomize, a preset pick or opening a sample does to shape and objects. The current literals decide implicitly and differently.

**Evidence:** terrain-shaping resets shape on preset pick only (R4.6). App.tsx onRandomize rebuilds `terrain: { seed, preset, strokes: [] }`, which drops shape. withTerrainPreset keeps `...s`, so objects survive and silently re-seat on new ground, possibly under water. The Randomize hint reads "Clears sculpting; Undo brings it back." with no mention of shape or objects.

**Suggested spec edit:** Define the semantics once in presetViews.ts (`withFreshTerrain(s, {seed?, preset?})`), cited by terrain-shaping and objects. Preset pick: reset shape, keep objects. Randomize: keep shape and objects. Sample open: replace everything. Update the Randomize and preset hint text. Test it in appLogic.test.ts.

