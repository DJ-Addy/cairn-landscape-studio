# Spec review: terrain-shaping

Independent review of the Kiro-written spec, done on Nov 28, 2026 by Claude Code review agents (one reviewer and one adversarial verifier per spec). Only findings the verifier confirmed are listed. Each has the evidence and a suggested spec edit; the spec owner decides how to apply it.

## TS-01 (blocker)

**Where:** design.md §New export in defaults.ts / §Data Models; tasks.md Overview + 1.3, 2.1, 2.2

**Issue:** The design always writes a full `terrain.shape` from `normalizeScene` but keeps `DEFAULT_SCENE.terrain` without one. Task 1.3 therefore breaks about 10 existing tests and both link-length limits. That contradicts the tasks.md claim that groups 1-2 leave all existing tests green.

**Evidence:** design.md:96 says "`DEFAULT_SCENE.terrain` does not include a `shape` field; `normalizeScene` fills it". Tests that then fail on the extra key: validate.test.ts:101 `expect(normalizeScene(DEFAULT_SCENE)).toEqual(DEFAULT_SCENE)`, :117, :127 `expect(s.terrain).toEqual(DEFAULT_SCENE.terrain)`, :318-320; serialize.test.ts:133 `expect(decodeScene(GOLDEN_PAYLOAD)).toEqual(GOLDEN_SCENE)` (GOLDEN_SCENE has no shape), :205, :255-256, :355-357. Measured with shots/spec-review/shape-bench.ts and golden-len.ts against the real LINK_DICTIONARY: the default scene payload goes from 51 to 108 chars, over the `toBeLessThanOrEqual(64)` limit at serialize.test.ts:123. GOLDEN_SCENE goes from 162 to 226 chars, over the 200-char limit at :128. The sample-gallery spec's normalization property `scenesEqual(normalizeScene(s.scene), s.scene)` also fails for its `terrain: { seed, preset, strokes: [] }` literals. The rationale at design.md:66 ("optional ... so that old JSON decodes without a TypeScript error") is wrong: decoded JSON is `unknown` and always goes through normalizeScene (serialize.ts:149-158).

**Suggested spec edit:** Make the canonical form omit a neutral shape. `normalizeTerrain` writes `shape` only when the normalized shape differs from DEFAULT_SHAPE in at least one field; otherwise the key is absent. Keep `shape?: TerrainShapeState` optional. Add `terrainShape(t: TerrainState): TerrainShapeState` (returns `t.shape ?? DEFAULT_SHAPE`) next to DEFAULT_SHAPE, and route every reader through it: generateBase/buildHeightmap callers, TerrainSync, the view-model. In the app, a `withShape` helper drops the key when the result is neutral, so no undo step changes nothing. DEFAULT_SCENE, GOLDEN_SCENE and the sample scenes stay unchanged. The default link stays 51 chars and every old link stays byte-identical. Rewrite task 2.2 to assert `decodeScene(GOLDEN_PAYLOAD).terrain.shape === undefined` and `terrainShape(...)` deep-equals DEFAULT_SHAPE. Add to task 1.4: "an explicit neutral shape normalizes to no key; a shape with one non-default field normalizes to all four keys". Delete the design.md:66 rationale. Correct the tasks.md Overview claim once this holds.

**Verifier:** Confirmed. design.md:96 keeps DEFAULT_SCENE.terrain without `shape`, while design.md:66/254 say normalizeScene always writes a full shape. validate.test.ts:101 (`normalizeScene(DEFAULT_SCENE)).toEqual(DEFAULT_SCENE)`), :117, :127, :133 and :318-320, plus serialize.test.ts:133 (GOLDEN_PAYLOAD toEqual GOLDEN_SCENE) and :255-256, would all fail on the extra defined key. toEqual ignores only undefined-valued keys. I measured with the real LINK_DICTIONARY (shots/spec-review/shape-bench.ts, golden-len.ts, verify-ts01.ts): the default link goes from 51 to 108 chars against the 64 limit at serialize.test.ts:123, and GOLDEN_SCENE from 162 to 226 against the 200 limit at :128. The design.md:66 rationale is wrong: decodeDetailed passes `unknown` to normalizeScene (serialize.ts:149-158). Omitting a neutral shape keeps every existing test and link byte-identical, so the suggested edit is sound.

## TS-02 (blocker)

**Where:** design.md §Extended buildHeightmap, §Terrain sync rebuild key; tasks.md 5.1-5.3

**Issue:** `buildHeightmap` caches the base heightmap keyed only by seed and preset. Passing `terrain.shape` through, as task 5.1 says, returns the cached unshaped base after any shape change, so every Shape slider looks dead. The proposed TerrainSync check also has no stated position, and the existing early return skips it. The task 5.3 test only checks the boolean return value, so it would pass while the feature is broken.

**Evidence:** heightfield.ts:14-20: `let lastBase: { seed; preset; h } | null` and `if (!lastBase || lastBase.seed !== seed || lastBase.preset !== preset) { lastBase = { seed, preset, h: generateBase(seed, preset) } }`. design.md:181 says only "The signature is unchanged. `buildHeightmap` passes `terrain.shape` ... to `generateBase`." terrainSync.ts:51-52: `if (next.seed === prev.seed && next.preset === prev.preset) { if (next.strokes === prev.strokes) return false;` returns before any separate `if (shapeChanged)` block like the one at design.md:194. tasks.md 5.3 says only "`TerrainSync` rebuilds when only `terrain.shape` changes".

**Suggested spec edit:** Task 5.1 should split the memo in heightfield.ts. Cache the pre-shape base (the Float64Array after relief normalization and limitSlope, from a new internal `generateUnshaped(seed, preset)`) keyed by (seed, preset). Cache the shaped Float32 base keyed by (seed, preset, roughness, erosion, terraces, terraceStrength). A shape-only change then costs `applyShape` plus stroke replay, not a full generation. `generateBase(seed, preset, shape?)` stays the pure public entry point and equals `applyShape` over `generateUnshaped`. Task 5.2: fold the comparison into the line-51 condition, i.e. `if (next.seed === prev.seed && next.preset === prev.preset && shapesEqual(terrainShape(prev), terrainShape(next)))`. Task 5.3 must assert that `sync.heights` changes and equals `generateBase(seed, preset, shape)` with strokes replayed. Add a test to heightfield.test.ts: "buildHeightmap reflects a shape change after a cached build with the same seed and preset".

**Verifier:** Confirmed. heightfield.ts:14-20 memoizes the base keyed only by seed and preset. design.md:181 says the signature is unchanged and buildHeightmap only passes shape through, with no word on the cache. Implemented literally, every shape change after the first build returns the stale base. terrainSync.ts:51-52 returns early when seed, preset and the strokes reference are unchanged, which is exactly a shape-only change. The design's 'New check' (design.md:188-194) gives no position, so placing it after that block makes it unreachable. Task 5.3 only asserts the boolean, and TerrainSync accepts an injected build function, so the test can pass while the real heightmap is stale. The two-level cache and the heights-equality assertion are the right edits.

## TS-03 (blocker)

**Where:** requirements.md R4.1-R4.3; design.md §Shape section UI; tasks.md 7.3

**Issue:** The left rack has almost no spare height on short laptop windows. A Shape section of 3-4 sliders pushes the Water panel out of view and fails the existing 1280 x 630 e2e layout check. The spec says nothing about layout. Showing and hiding Terrace Strength also makes the rack jump in height.

**Evidence:** Measured with `npm run smoke` and an eval of the rack's boxes (shots/spec-review/rack*.png). At 1280 x 630 the left rack ends at y=594, its last slab at y=565 (29 px slack, about 23 px after the 6 px rack padding), the Terrain slab body is 97 px and each slider is 35 px tall. At 1280 x 730 sliders are 41 px with about 40 px slack. At 1280 x 900 sliders are 43 px with about 21 px slack. Three sliders plus a label add about 125 px; with Terrace Strength about 160 px. scripts/e2e.mjs:1004 requires '1280 x 630 desktop: the water Level slider and the View controls are on screen and unobstructed' with `probe.rackScroll.every((t) => t === 0)`. design.md:229 makes Terrace Strength `display: none` when `terraces === 0`.

**Suggested spec edit:** Add a layout section to design.md. Do not add a fifth block to the left rack. Give the Terrain slab a two-way switch in its header aside, Presets / Shape, which swaps the 97 px preset-tile body for the Shape controls in the same box. Lay those controls out as three rows: Roughness, Erosion, and Terraces with Strength side by side as two half-width sliders. That fits in the measured 97 + 23 px at 1280 x 630. Remember the open tab in prefs.ts. Replace R4.1/R4.3 accordingly, and make Terrace Strength shown but disabled while terraces is 0 so the rack height stays fixed. Add task 7.5: extend the e2e 1280 x 630 probe with `shape-tab`, `shape-roughness`, `shape-erosion`, `shape-terraces` and `shape-terrace-strength` (Shape tab open) next to `water-level`, keeping `rackScroll` 0, and add those ids to the 700 x 900 stacked-editor reach list (e2e.mjs:1032). The phone viewer (PhoneStudio) shows no Shape controls; say so explicitly.

**Verifier:** Confirmed from shots/spec-review/rack-630.png. At 1280x630 the left rack (Terrain, Sculpt, Material, Water) ends about 30 px above its bottom edge. Sliders there are about 35-40 px tall, so 3-4 Shape sliders plus a heading (~125-160 px) overflow. The rack is `overflow-y: auto` (studio.css:18-27), so Water Level becomes 'clipped by its rack', and the existing check at e2e.mjs:1004-1005 fails. The spec says nothing about layout. R4.3's display:none toggle also changes the rack height. The tab-swap layout is one reasonable fix, but the spec must at least add a layout section and extend the 1280x630 and 700x900 probes.

## TS-04 (blocker)

**Where:** tasks.md 7.2; design.md §Debounce wiring

**Issue:** Shape drags are written with `history: 'skip'`. In the real store that records no undo entry at all, so R1.5, R2.5 and R3.8 (one undo step per drag) cannot be met. A coalesceKey on a skipped update also does not open a group.

**Evidence:** tasks.md:75: "`onShape` calls `updateScene` with `coalesceKey: 'shape'` and `history: 'skip'` while dragging". store.ts:29-31: "'skip' changes the scene without touching history (camera moves)". store.ts:123-125: "A skipped update leaves the open group alone ... if (opts.history !== 'skip' && ...)". The real slider pattern is App.tsx:142, `onHaze: (haze) => updateScene(..., { coalesceKey: 'haze' })`, with commit via `onSliderCommit: endCoalesce` (App.tsx:136, ui/types.ts:146-147).

**Suggested spec edit:** Task 7.2 should read: `onShape: (patch) => updateScene((s) => withShape(s, patch), { coalesceKey: 'terrain-shape' })` with the default 'push' history, committed by the existing `onSliderCommit` (endCoalesce). Remove `history: 'skip'` and the separate `onShapeCommit` from design.md:221-235 and task 7.1. Add an e2e check (see TS-11): one Roughness drag followed by one Undo restores the earlier heightmap checksum exactly.

**Verifier:** Confirmed. tasks.md:75 and design.md:235 call for `history: 'skip'` with a coalesceKey. store.ts:123-136 records no history at all for a skip and ignores coalesceKey under it. The real slider pattern is the default push with a coalesceKey, closed by onSliderCommit/endCoalesce (App.tsx:136, 142, 147-151). As written, a shape drag gets no undo entry of its own and is silently folded into the previous edit's step: Undo then reverts both, e.g. a haze drag plus the shape. R1.5, R2.5 and R3.8 cannot be met. The fix is trivial, but the spec as written is wrong.

## TS-05 (major)

**Where:** design.md §Debounce wiring; requirements.md R4.4; tasks.md 7.2

**Issue:** The 150 ms debounce copies a pattern the app does not have, and it is put in a layer that cannot delay the rebuild. The engine rebuilds the terrain synchronously inside its store listener. Debouncing in App.tsx therefore changes nothing, so every slider input event triggers a full rebuild (60-140 ms by TS-06) and the preview freezes during a drag. Debouncing the store update instead would freeze the controlled range input, which gets its value from the scene. R4.4's wording also describes a throttle, not a debounce.

**Evidence:** design.md:235: "debounces shape rebuilds the same way it debounces haze and water-level changes ... (the same 150 ms used elsewhere)". No such debounce exists: App.tsx:142-151 calls `updateScene` directly, and the only timers in src/app and src/ui are thumbnails.ts:21 (idle fallback), toasts.ts and urlSync.ts:18 (700 ms). engine.ts:369: `if (next.terrain !== prev.terrain && this.sync.sync(next.terrain)) {` runs synchronously on every store change. requirements.md:87: "debounce the terrain rebuild so that every intermediate value during a drag triggers a rebuild after a short delay". product.md: "Every change is visible in the preview within one frame".

**Suggested spec edit:** Move the scheduling into src/app/engine.ts. In `onStore`, when only the shape differs (seed, preset and strokes identical by reference), set `pendingTerrain = true` instead of calling `sync.sync`. `frame()` performs at most one `sync.sync(this.scene.terrain)` per animation frame. Flush it synchronously before `startRender()`, before the first dab of a sculpt stroke, in `heightChecksum()`, and after undo/redo. Drop the 150 ms timer. Reword R4.4: "WHILE a Shape slider is dragged THE System SHALL rebuild the terrain at most once per animation frame, and SHALL show the final value within one frame of the gesture ending." Add: "IF applyShape at the current erosion exceeds 25 ms THEN the Erosion slider SHALL rebuild only on commit." With TS-02's cached pre-shape base, roughness and terrace drags then cost only the shape pass plus stroke replay.

**Verifier:** Confirmed that the '150 ms debounce used for haze and water-level' does not exist. App.tsx:142-151 calls updateScene directly; the only timers are thumbnails.ts:21, toasts.ts and urlSync.ts:18. engine.ts:369 rebuilds synchronously in onStore, so an action in App.tsx (task 7.2, 'wherever StudioActions are assembled') cannot delay it without a new engine API the spec does not name. A 150 ms delay also conflicts with product.md:89 ('visible in the preview within one frame'), and R4.4's wording is self-contradictory. Downgraded from blocker: the result is a laggy drag with one rebuild per input event, not a broken app. The per-frame throttle alone does not restore frame rate; the TS-02 pre-shape cache is what makes each rebuild cheap.

## TS-06 (major)

**Where:** design.md §Erosion (Budget analysis), §Timing; requirements.md R2.6; tasks.md 4.2

**Issue:** The timing section invents measurements, measures CPU code "on the GPU", contradicts itself, cites a non-existent fallback, and leaves out the base generation cost. Real numbers put generateBase plus a visible erosion pass well over the 50 ms budget. The test is also described as both asserting under 50 ms and failing only past 100 ms, and it runs in CI before deploy.

**Evidence:** design.md:143: "With 20 passes ... the measured cost on the target AMD Radeon integrated GPU dev machine is approximately 30–40 ms" (shape.ts does not exist yet and erosion runs on the CPU). design.md:272: "measured at 20–30 ms ... at 32 passes". design.md:275: "Combined at maximums: approximately 30–40 ms" ignores generateBase itself. "The 120 ms fallback described in the feature constraints" appears nowhere else in the repo. Measured here (vite-node, fastest of 7, seed 1234; shots/spec-review/shape-bench.ts): generateBase today is peaks 48.5-50.5 ms, mesa 38.5-42.1, dunes 19.3-19.7, archipelago 33.9-35.1, canyon 33.8-45.2 (tech.md records 17-36). Prototype shape passes at 256²: 1 fBm octave 3.6-4.4 ms, 3 octaves 11.5-14.1 ms; 20 double-buffered 8-neighbour grid erosion passes 41.6-52 ms, 32 passes 65.9-87.5 ms; droplet erosion with 20 000 droplets 48-74 ms (mean |dh| only 0.00024), 50 000 droplets 99-127 ms. Peaks at maximum shape therefore lands at about 90-140 ms. The existing guard is `expect(best[id], id).toBeLessThan(100)` (generate.test.ts:171), and deploy.yml runs `npm test`, so a failure blocks the deploy.

**Suggested spec edit:** Replace §Timing with a separate shape budget. `applyShape` at maximum values must take 30 ms or less (fastest of 7, logged per preset in generate.test.ts). `generateBase` with shape must take 80 ms or less, with the test failing past 150 ms. Update tech.md's Terrain generation row to read "base under 50 ms; shape pass under 30 ms". Size erosion by measurement, not by pass count: the prototype suggests about 10-12k droplets of 32 steps or fewer fit 30 ms. Record the measured number in design.md before ticking task 3.2. Remove the GPU wording and the "120 ms fallback" sentence. State that a phone opening a shaped link pays roughly 3-5x this cost once at load, within the 3 s first-lit-frame budget.

**Verifier:** Confirmed. The timing section contradicts itself: design.md:143 gives 20 passes at 30-40 ms and calls 32 safe, while :272 gives 32 passes at 20-30 ms. It attributes CPU work to the 'integrated GPU', cites a '120 ms fallback' that appears nowhere else in the repo (grep), and :275 leaves out generateBase itself. My run (vite-node, fastest of 7) gives generateBase at peaks 34.9, mesa 29.5, dunes 15.3, archipelago 29.9 and canyon 30.1 ms (37.1/32.6/16.8/28/28.9 inside vitest). The finding's 48-50 ms for peaks was likely taken under load, but the conclusion holds: peaks base plus 20-32 grid erosion passes (39.5-51.8 ms) or 20k droplets (34.9 ms) comes to about 75-90 ms, well over 50 ms. Under parallel test load that is close to the `toBeLessThan(100)` guard, and CI runs npm test before deploy. Rated major rather than blocker: the spec has a 'reduce passes to fit' clause, but that would likely make erosion too weak for R2.3's visible channels. The budget must be restated, as suggested.

## TS-07 (major)

**Where:** design.md §Roughness; tasks.md 3.1; requirements.md R1.3

**Issue:** Below 1.0 the roughness design does not suppress detail. It adds `(roughness - 1)` times an independent noise channel, and because that noise is uncorrelated with the base, roughness 0 adds as much fine detail as roughness 2, just with the sign flipped. R1.3 ("lower values suppress them, leaving large landforms intact") cannot hold. The stated frequency is also wrong. An absolute amplitude ignores the low relief of Dunes, and the summit clips flat at 1.

**Evidence:** design.md:135: "when `roughness` < 1 the addend is negative, partially cancelling the existing fine detail" (independent noise cannot cancel). "The fBm is generated at ... the highest existing octave in the base recipe (approximately 8 cycles/map)": the recipes reach about 42 (peaks, presets.ts:78 `erodedFbm(body, u * 2.6, v * 2.6, 5, ...)`), 26 (mesa jitter, :106) and 52 (canyon, :215 `ridged(rough, u * 13, v * 13, 3, 2)`) cycles per map. Dunes relief is 0.18 (presets.ts:125), and generate.test.ts:74 requires crests below 0.2. Every preset with relief 1 has its highest texel at exactly 1 (generate.ts:64-65), so any positive addend there is clamped flat.

**Suggested spec edit:** Replace §Roughness and task 3.1 with detail scaling of the base's own high frequencies. Compute L = separable box blur of h (radius 4 texels, 2 passes; + and * only), then h' = L + roughness × (h − L). Return early when `roughness === SHAPE_ROUGHNESS_NEUTRAL` so neutral output stays bit-identical. After the whole shape pass, if max(h') exceeds the preset's relief, rescale by relief / max: the highest point stays on the relief, Dunes stay under 0.2 and summits do not clip. Drop SHAPE_ROUGHNESS_CHANNEL. Add to shape.test.ts: "mean |h − blur(h)| is lower at roughness 0.5 and higher at 1.5 than at 1, for every preset", which makes R1.3 testable. Add to generate.test.ts: "with any shape, the highest point stays at or below the preset's relief".

**Verifier:** Confirmed. Adding (roughness-1) times independent zero-mean noise cannot cancel the base's detail: roughness 0 and 2 add the same magnitude with opposite sign, so R1.3 ('suppress ... leaving large landforms intact') cannot hold. The 'approximately 8 cycles/map' claim is wrong. Octave scale is 2x per octave (ROT_A=1.6, ROT_B=1.2 in noise.ts:188-189), so peaks erodedFbm at 2.6 with 5 octaves reaches about 41.6 cycles/map, canyon ridged at 13 with 3 octaves about 52, and the mesa jitter is 26. Relief-1 presets have their peak texel at exactly 1 (generate.ts:64-65), so positive addends clip flat there. An absolute amplitude ignores Dunes' 0.18 relief. Base-relative detail scaling is the right fix.

## TS-08 (major)

**Where:** design.md §Extended generateBase (pipeline), §Erosion; tasks.md 4.1, 4.2

**Issue:** The shape pass runs after the border fade, so roughness noise and deposited sediment lift the tile's flat border above 0. That breaks the generator's border property and brings back the tile-edge ring that the water minimum and the e2e no-moat check guard against.

**Evidence:** design.md:170: "recipe → normalize → border fade → limitSlope (Dunes only) → applyShape → clamp". generate.ts:18-21: "so the outermost texels always meet the renderer's ground plane at 0". The property at generate.test.ts:99-130 requires the two outer rings to be exactly 0 and the outer 4% to stay at or below 0.3. constants.ts:31-36 says water at the ground plane outlines the tile as a square moat. e2e.mjs:732 checks 'water at the lowest level: the downloaded 1280 x 720 PNG shows no tile-border moat'. Erosion deposits sediment "at the foot of slopes" (R2.3), which on the border ramp is the flat ring.

**Suggested spec edit:** generateBase keeps the per-texel border mask computed at generate.ts:56 in a Float64Array and passes it to applyShape: `applyShape(h, shape, seed, { mask, relief })`. Every pass blends its result through the mask (h = h + mask × (shaped − h)), and erosion droplets neither start nor deposit where mask is 0. Add to task 4.2: run the existing 'eases every preset down to the ground plane at the border' property with an arbitrary in-range shape as well.

**Verifier:** Confirmed. design.md:170 puts applyShape after the border fade. A positive roughness addend lifts border texels above 0, and the final clamp only removes the negative half. Deposition on the flat ring does the same. This breaks the generator's guarantee (generate.ts:17-21; generate.test.ts:99-130 requires the two outer rings to be exactly 0) and brings back the tile-edge artifacts that WATER_LEVEL_MIN and the e2e no-moat checks (e2e.mjs:717, 732) guard against. The spec's tests would not notice, because task 4.2 does not run the border property with a shape. Terracing alone keeps 0 at 0, so roughness and erosion are the culprits.

## TS-09 (major)

**Where:** design.md §Erosion; tasks.md 3.2, 3.4; requirements.md R2.3

**Issue:** The erosion algorithm is not actually specified: no flow rule, no sediment model, no constants. So R2.3 ("visible drainage channels") cannot be tested and the budget cannot be estimated. Choices the design does make are problematic: an in-place row-major scan skews flow towards the scan direction; "no extra allocation" is incompatible with tracking water and sediment; and a pass count of round(erosion × 32) gives only 32 distinct outputs across 100 slider values.

**Evidence:** design.md:141: "simplified ... hydraulic erosion ... iterates a fixed number of passes (scaled by `erosion`) ... in a fixed row-major order". design.md:131: "no extra allocation is needed". tasks.md 3.2: "number of passes scales linearly with `erosion`". The test list (design.md:279-292, tasks 3.4) has nothing that checks R2.3 or that material is conserved.

**Suggested spec edit:** Specify one algorithm with its constants in design.md: for example, deterministic droplet erosion with start points from `mulberry32(deriveSeed(toSeed(seed), SHAPE_EROSION_CHANNEL))`, droplet count = round(erosion × EROSION_DROPLETS_MAX) (sized per TS-06), 32 steps or fewer, bilinear gradient, erode and deposit spread over the 2×2 cell, and named inertia, capacity, deposit, erode, evaporate and minSlope values. If a grid method is chosen instead, require double-buffered (Jacobi) passes. Add to shape.test.ts: "erosion conserves material: sum(h) after plus sediment carried off the map equals sum(h) before within 1e-9 relative", "mean |Δh| over texels above 0.05 increases monotonically with erosion in steps of 0.1", and "at erosion 1 on peaks seed 1234 at least 2% of land texels change by more than 0.005". Add a smoke screenshot (shots/terrain-shaping-erosion.png) to task 9.2 as the visual check for R2.3.

**Verifier:** Confirmed. design.md:141 describes erosion only as 'simplified hydraulic ... fixed passes ... row-major order', with no flow rule, sediment model or constants. design.md:131's 'no extra allocation' conflicts with tracking water and sediment, and an in-place row-major scan biases flow towards the scan direction. Nothing in the test list checks R2.3 or conservation of material. The '32 distinct outputs' point is an inference from the stated 32-pass maximum (33 counting 0) but is fair. Specifying the algorithm and its constants is needed both to size it against the budget (TS-06) and to test it.

## TS-10 (major)

**Where:** requirements.md R3.2-R3.4, R4.3; design.md §Terracing, §New export in defaults.ts

**Issue:** The Terraces control is dead by default. terraceStrength defaults to 0, so moving Terraces changes nothing until a second, previously hidden slider is also moved, which breaks the no-dead-controls rule. Terracing over a fixed [0, 1] range with treads at the bottom of each band also drowns most terrains at low step counts and barely touches Dunes. The riser value is never given.

**Evidence:** design.md:88-93: `terraceStrength: 0`. requirements.md:69: "WHEN `terrain.shape.terraceStrength` is 0 THE System SHALL produce un-terraced output regardless of the `terraces` value". product.md: "Every visible control changes the scene ... Every change is visible in the preview within one frame". The helper is `(k + smoothstep(1 - riser, 1, t - k)) / steps` (presets.ts:60-64), so each band snaps to its bottom. Measured with shots/spec-review/terrace-check.ts at strength 1 and riser 0.45: Peaks has 99% of texels below the default water level 0.2 at terraces 1 (70% before) and 89% at 2; Archipelago 99% at 1 (81% before); Dunes (max 0.18) uses 1, 1, 1, 2 and 3 bands at 1, 2, 3, 6 and 12 steps. design.md:150 uses an undefined `riser`, and design.md:147 names the helper `terraceSingle` while task 3.3 calls it `terraceValue`.

**Suggested spec edit:** Set `DEFAULT_SHAPE.terraceStrength = 1`. Neutrality is unchanged because terraces 0 is the off switch. Terrace relative to the preset's relief: out = relief × terraceValue(h / relief, steps, SHAPE_TERRACE_RISER) with SHAPE_TERRACE_RISER = 0.45 in constants.ts. Centre the treads in each band (evaluate at h + 0.5/steps, subtract 0.5/steps, clamp at 0) so mean height is preserved. Use one helper name, `terraceValue`, exported from presets.ts. Add to shape.test.ts: "at terraces 2..12 and strength 1, the share of peaks texels below 0.2 rises by at most 10 points" and "Dunes at 6 steps covers at least 4 distinct bands".

**Verifier:** Confirmed. With DEFAULT_SHAPE.terraceStrength 0 (design.md:88-93) and R3.3, moving Terraces alone changes nothing visible, which breaks product.md:86-87 ('Every visible control changes the scene'). I re-ran shots/spec-review/terrace-check.ts and the numbers match: peaks 99% below 0.2 at 1 step (70% before), archipelago 99% (81%). For Dunes it is worse than 'barely touches': with 1-3 steps every dune texel (max 0.18) is in the bottom band, below the 0.55 riser start, so the whole sand sea flattens to 0. The riser value is never given, and design.md:147 says `terraceSingle` while :150 and task 3.3 say `terraceValue`. A relief-relative, tread-centred terrace with strength defaulting to 1 is a sound fix.

## TS-11 (major)

**Where:** tasks.md 9.2-9.3; design.md §Testing Strategy

**Issue:** No task adds a real-GPU check. Undo of a shape drag, the preset reset, link round-trip of the rebuilt heightmap, and the layout are left to manual checks (9.3) and one screenshot. scripts/e2e.mjs already has the hooks needed to automate all of them.

**Evidence:** tasks.md:91: "9.3 Manually verify that picking a preset resets the Shape section ... and that undo restores shape values". e2e.mjs already uses `window.__cairn.heights()` (main.tsx:44, `engine.heightChecksum()`) for sculpt, undo and redo (e2e.mjs:206-254), and checks 'the reopened link rebuilds the same heightmap' (e2e.mjs:455). tech.md says e2e covers "Core flow end-to-end on a real GPU ... undo/redo ... share link round-trip ... phone and layout cases".

**Suggested spec edit:** Replace 9.3 with task 9.3 "extend scripts/e2e.mjs" covering: (a) dragging Roughness changes `heights()` and one Undo restores the earlier checksum exactly; (b) a copied link with Erosion 0.5 and Terraces 6 reopens in a fresh page with the same `heights()`; (c) picking Mesa resets all four Shape values and the heightmap equals the unshaped Mesa; (d) preview frames keep advancing while a Shape slider is dragged; (e) the 1280 x 630 and 700 x 900 layout probes from TS-03. Give the sliders the data-testids `shape-roughness`, `shape-erosion`, `shape-terraces` and `shape-terrace-strength`, and update the e2e count in tech.md and structure.md.

**Verifier:** Confirmed. Task 9.3 leaves undo, the preset reset and the Terrace Strength toggle to manual checks. scripts/e2e.mjs already uses `window.__cairn.heights()` (main.tsx:43, engine.heightChecksum) for sculpt, undo and redo (e2e.mjs:183-254) and the link-reopen heightmap check (:455). tech.md:168 makes e2e the real-GPU gate for undo/redo, link round-trip and layout. TS-02 and TS-04 are exactly the bugs an automated heights() check would catch and the planned unit tests would not.

## TS-12 (major)

**Where:** requirements.md R4.5, R4.6; tasks.md 8.1

**Issue:** R4.5 and R4.6 contradict each other. If picking a preset resets the shape (R4.6), thumbnails drawn with the current shape (R4.5) show a terrain that clicking will not produce. Thumbnails also call generateBase directly and cache by seed and preset only. R4.5 would mean regenerating 5 full maps on every shape change for a wrong preview.

**Evidence:** requirements.md:88: "WHEN any Shape control value changes THE System SHALL also rebuild the preset thumbnails with the new shape settings." requirements.md:89: "WHEN the user picks a terrain preset THE System SHALL reset `terrain.shape` to `DEFAULT_SHAPE`". thumbnails.ts:12 `const key = (seed, preset) => `${seed >>> 0}:${preset}``; :26 `reliefThumbnail(generateBase(seed, preset), THUMB_SIZE)`. tasks.md:83 says "pass the current `terrain.shape` to `buildHeightmap` (or its equivalent)", but thumbnails never call buildHeightmap. The tile hint says "Starts afresh at this seed." (TerrainPanel.tsx:34).

**Suggested spec edit:** Delete R4.5 and task 8.1. Tiles keep showing what a pick produces: the unshaped preset at the current seed (thumbnails.ts unchanged). Add to R4.6: the tile hint reads "Starts afresh at this seed, Shape reset."

**Verifier:** Confirmed. R4.5 (thumbnails drawn with the current shape) contradicts R4.6 (picking a preset resets the shape): tiles would preview a terrain that clicking does not produce. thumbnails.ts:12/26 caches by seed and preset and calls generateBase directly, not buildHeightmap as task 8.1 assumes. R4.5 would cost 5 full generations of about 30-90 ms each per shape change. Dropping R4.5 and task 8.1 is the right edit.

## TS-14 (major)

**Where:** design.md Property 3 / Testing Strategy row 3; tasks.md 4.2

**Issue:** The backwards-compatibility property is a tautology, so nothing actually verifies R1.2 and R6.2 ("identical to the heightmap produced before this feature was added").

**Evidence:** design.md:283 and :314: "`generateBase(seed, preset, DEFAULT_SHAPE)` returns ... equal ... to those returned by `generateBase(seed, preset)`". design.md:167 says that when `shape` is absent it is treated as DEFAULT_SHAPE, so both calls run the same code. If task 4.1 accidentally changes the pipeline (for example by moving the clamp or the relief scale), this test still passes and every shared link's terrain changes.

**Suggested spec edit:** Add task 3.0, before any change to generate.ts: "generate.test.ts pins the pre-feature output: an FNV-1a checksum over the Float32 bit patterns of generateBase(s, p) for every preset at seeds 1234 and 918273645, captured on the current code." After task 4.1, assert that both `generateBase(s, p)` and `generateBase(s, p, DEFAULT_SHAPE)` match the pinned values. Point Property 3 at that test.

**Verifier:** Confirmed. design.md:167/265 treat an absent shape as DEFAULT_SHAPE, so Property 3 (design.md:283, 314) runs the same new code on both sides and never compares against pre-feature output. No test pins generateBase output: no checksum anywhere in src tests (grep), and e2e only compares checksums within a run. A pipeline change in task 4.1, such as a moved clamp or relief scale, would silently change every shared link's terrain while Property 3 passes. Pinning checksums before touching generate.ts is the right fix.

## TS-13 (minor)

**Where:** requirements.md R4 (missing criterion); tasks.md 6.1

**Issue:** The spec never says what Randomize does with the shape. Because `shape` is optional, the existing Randomize handler silently drops it, and so does withTerrainPreset, without any type error. That undercuts R1's user story about changing the character without picking a new seed.

**Evidence:** App.tsx:129: `terrain: { seed: randomSeed(), preset: s.terrain.preset, strokes: [] }`. presetViews.ts:61: `terrain: { seed: s.terrain.seed, preset: id, strokes: [] }`. The Randomize hint at TerrainPanel.tsx:47 reads "roll a new seed for the current preset. Clears sculpting; Undo brings it back."

**Suggested spec edit:** Add R4.7: "WHEN the user presses Randomize THE System SHALL keep `terrain.shape` and roll only the seed (strokes cleared)." Add a task changing App.tsx:129 to `terrain: { ...s.terrain, seed: randomSeed(), strokes: [] }` and the hint to "... Clears sculpting, keeps Shape; Undo brings it back." Task 6.1 makes presetViews.ts:61 drop `shape` explicitly, with a comment. Task 6.2 adds both cases to src/app/appLogic.test.ts, where the Dunes-look preset test already lives, rather than leaving the file as 'framing.test.ts or appLogic.test.ts'.

**Verifier:** Confirmed gap: no requirement says what Randomize does with the shape. App.tsx:129 rebuilds terrain as `{ seed, preset, strokes: [] }`, and presetViews.ts:61 does the same, so with an optional `shape` both silently drop it with no type error. The claim that this undercuts R1's user story is weak, since that story is about not needing a new seed. Resetting on Randomize is a coherent behaviour, just an undecided one, so downgraded to minor. The spec should still choose, update the Randomize hint, and name appLogic.test.ts, where the withTerrainPreset tests live (lines 70-86).

## TS-15 (minor)

**Where:** tasks.md 7.1, 7.4; design.md §Shape section UI

**Issue:** Task 7.1 breaks the typecheck and therefore `npm run build`: the dev gallery implements `StudioActions` and builds a `TerrainModel`, and neither is in any task. `onShapeCommit` duplicates the existing `onSliderCommit`. The Slider's required `hint` and `format` props have no copy.

**Evidence:** src/ui/lab/UiLab.tsx:66 `const actions = useMemo<StudioActions>(...)`; src/ui/lab/mockData.ts:102 `terrain: { seed: 0x3a9f21c0, preset: 'peaks', presets: ..., strokeCount: 3 }`; tsconfig.json includes "src". ui/types.ts:146-147: "`onSliderCommit?()` A slider gesture on a scene value (haze, water level) ended; closes its undo step." controls.tsx:113-129: `format` and `hint` are required SliderProps.

**Suggested spec edit:** Task 7.1 also updates src/ui/lab/mockData.ts (`shape` on the mock TerrainModel) and src/ui/lab/UiLab.tsx (a mock `onShape`), and reuses `onSliderCommit` instead of adding `onShapeCommit`. Task 7.3 lists the hint and format for each slider, with formatters in src/ui/format.ts: Roughness "×1.00" ("Roughness: smooths or sharpens fine detail; 1 leaves the preset as designed."), Erosion "0.00", Terraces "Off" / "6 steps", Strength percent. Add `useMemo` deps on `terrain.shape` in App.tsx's terrainModel (task 7.4). Run `npm run typecheck` as each task's check.

**Verifier:** Confirmed. tsconfig includes `src`, and `build` is `tsc --noEmit && vite build`. A required TerrainModel.shape and StudioActions.onShape break src/ui/lab/mockData.ts:102 and UiLab.tsx:66, which no task names. onShapeCommit duplicates the existing optional onSliderCommit (ui/types.ts:146-147). Slider requires `format` and `hint` (controls.tsx:113-128), and the spec gives no copy for them. Downgraded to minor: the compiler flags all of this immediately and the fixes are mechanical.

## TS-16 (minor)

**Where:** tasks.md 1.4, 2.1

**Issue:** The shared scene arbitraries are not extended, so the existing P1, idempotence, never-throws and JSON-safety properties never see a non-default shape. The planned ad-hoc property in serialize.test.ts would cover only the encode/decode round-trip.

**Evidence:** scene.arb.ts:72-81 (arbRawScene terrain record) and :122-126 (plausibleRawScene) have no `shape` key. `sceneProblems` (scene.arb.ts:151-194) checks no shape range, grid, -0 or key set. arbScene feeds P1 at serialize.test.ts:87-104 and the validate.test.ts properties at lines 52-90.

**Suggested spec edit:** Add a task 1.4a: extend src/scene/scene.arb.ts. arbRawScene's terrain gets `shape: loose(fc.record({ roughness, erosion, terraces, terraceStrength }, { requiredKeys: [] }))` with near-range doubles plus wild values. plausibleRawScene gets a plausible shape about half the time. `sceneProblems` checks that `shape`, when present, has exactly the four keys, every value is in range and on the 0.01 grid (terraces an integer), none is -0, and it is not neutral (TS-01). Then task 2.1 needs no new property: the existing P1 tests cover it.

**Verifier:** Confirmed. arbRawScene's terrain record (scene.arb.ts:72-80) and plausibleRawScene (:122-126) have no `shape`, and sceneProblems checks no terrain key set or shape fields. So the shared P1, idempotence and never-throws properties never see wild shape input, which is how TS-17's -0 would slip through. Downgraded to minor: tasks 1.4 and 2.1 do plan normalize and round-trip tests for shape. The gap is wild-input and -0 coverage, best closed by extending the shared arbitraries.

## TS-17 (minor)

**Where:** design.md §Extended validation (normalizeShape snippet)

**Issue:** The `terraces` line can produce -0, which JSON writes as 0, so the P1 round-trip of wild input fails and sceneProblems flags it. It also hard-codes the fallback instead of using DEFAULT_SHAPE.

**Evidence:** design.md:108: `terraces: Math.round(clamp(isFiniteNumber(s.terraces) ? s.terraces : 0, SHAPE_TERRACES_MIN, SHAPE_TERRACES_MAX))`. `clamp` is `(x < lo ? lo : x > hi ? hi : x)` (math.ts:28), so clamp(-0, 0, 12) returns -0 and Math.round(-0) is -0. arbRawScene's wildValue includes -0 (scene.arb.ts:35). Stroke radius already uses the safe pattern: `noNegZero(clamp(Math.round(radius), BRUSH_RADIUS_MIN, BRUSH_RADIUS_MAX))` (validate.ts:120).

**Suggested spec edit:** Change the snippet to `terraces: isFiniteNumber(s.terraces) ? noNegZero(clamp(Math.round(s.terraces), SHAPE_TERRACES_MIN, SHAPE_TERRACES_MAX)) : DEFAULT_SHAPE.terraces`, reuse the existing `STRENGTH_STEPS` (100) instead of a new `SHAPE_STEPS`, and add a -0 example to task 1.4.

**Verifier:** Confirmed. clamp (math.ts:28) returns -0 unchanged for clamp(-0, 0, 12), and Math.round(-0) is -0 (verified in node). A link carrying `terraces: -0` would normalize to -0, and JSON then writes it as 0, so the exact P1 round-trip breaks for that input. Stroke radius already uses noNegZero (validate.ts:120). The hard-coded 0 fallback and the new SHAPE_STEPS duplicating STRENGTH_STEPS are cosmetic. Minor is correct.

## TS-18 (minor)

**Where:** tasks.md Task Dependency Graph; task order

**Issue:** The wave graph runs dependent tasks in parallel. Erosion, the riskiest part (TS-06, TS-09), sits in the middle of the chain, so the feature cannot ship without it if the Dec 1 freeze arrives first.

**Evidence:** Wave 0 holds 1.1-1.4, though 1.2 needs 1.1's type, 1.3 needs 1.2's DEFAULT_SHAPE and 1.4 tests 1.3. Wave 1 holds 3.1-3.4, though 3.1 creates shape.ts, which 3.2 and 3.3 then edit. Wave 4 holds 7.1-7.4, though 7.2-7.4 need 7.1's types. product.md: "Feature freeze is Dec 1, end of day", and it lists "Feature parity with the original program" as a non-goal with no scope row for shaping.

**Suggested spec edit:** Make the waves sequential where files or types are shared (1.1 then 1.2 then 1.3 then 1.4; 3.1 before 3.2/3.3; 7.1 before 7.2-7.4). Reorder so Roughness and Terraces ship end to end first: model, pass, generateBase/cache, engine wiring, UI, e2e. Make Erosion (3.2 plus its slider) the last independent task, with a cut line: if it misses the budget by Nov 30 it is not shown. Add a scope row to product.md stating the cut line.

**Verifier:** Confirmed. Wave 0 runs 1.1-1.4 in parallel although each depends on the previous; wave 1 runs 3.1-3.4 together although 3.1 creates shape.ts, which 3.2 and 3.3 edit; wave 4 runs 7.1-7.4 together. The feature freeze is Dec 1 (product.md:73), three days from today, and erosion is the riskiest and least specified part (TS-06, TS-09). Ordering it last with a cut line is sensible scope management.

## TS-19 (minor)

**Where:** tasks.md 9.1, Notes; requirements.md title + Introduction; steering/docs (missing task)

**Issue:** Counts and docs drift. No task updates the contract docs. The README generator renders this spec badly. The Notes confuse link length with bundle size.

**Evidence:** tasks.md:87 says "confirm all 18 test files pass" (shape.test.ts makes 19). tech.md and structure.md P2 rows read "The same seed and preset always produce the same heightmap", while requirements.md:15 renames P2. architecture.md:51 has `generateBase(seed, preset): Float32Array; // 256², values in [0, relief]`. structure.md's entry-point and test-file tables and tech.md's "Where tests live" table do not mention shape.ts or shape.test.ts. `# Requirements Document` makes scripts/readme-features.mjs fall back to "### terrain-shaping" (README.md:166), and the intro paragraph ends in a colon because the bullets are not captured. `node scripts/readme-features.mjs --check` currently exits 1. tasks.md:98: "will compress slightly less ... acceptable within the 400 kB gzipped bundle budget", but link length is limited by serialize.test.ts:123/128, not by the bundle. requirements.md:7 says "Three parameters" and :13 "The four parameters".

**Suggested spec edit:** Retitle to `# Requirements: Terrain shaping` and make the Introduction's first paragraph self-contained, without a trailing list. Add task 9.4: update docs/architecture.md (the generateBase signature, applyShape, the cache), tech.md (P2 row, budget row, "Where tests live" row for src/terrain/shape.test.ts) and structure.md (entry points, 19 files); run `node scripts/readme-features.mjs`. Fix the count in 9.1 to 19. Replace the bundle-budget note with "default and GOLDEN links stay at 51 and 162 chars (TS-01)". Reconcile three controls versus four fields in the intro.

**Verifier:** Mostly confirmed. 18 test files exist today and shape.test.ts would make 19. tech.md:74's P2 row and architecture.md:51's two-argument generateBase signature need updating. The README renders this spec as '### terrain-shaping' with an intro ending in a colon (README.md:166-170), and `node scripts/readme-features.mjs --check` exits 1 now. tasks.md:98 confuses link length with the JS bundle budget, and the spec says 'Three parameters' and then 'The four parameters'. One inaccuracy: structure.md's P2 row (line 100) does not use the quoted wording; only tech.md does.

## TS-20 (minor)

**Where:** tasks.md 3.4, 4.2

**Issue:** Adding shape to the full 256² properties (P2, range, and the border property per TS-08) multiplies `npm test` time. The spec sets no `numRuns`, even though tech.md asks to keep the suite near 20 s.

**Evidence:** generate.test.ts:20-25 (P2, numRuns 15, two generateBase calls per run), :27-46 (numRuns 20) and :99-130 (numRuns 15). At the measured 90-140 ms per call with maximum shape (TS-06), that is roughly 7-10 s extra. tech.md: "Keep `npm test` under about 20 s: tune `numRuns`".

**Suggested spec edit:** Have tasks 3.4 and 4.2 state numRuns: 8 for the shaped P2 and range properties on generateBase. Run the shape.test.ts properties on 64 x 64 synthetic heightmaps through an `applyShape` size parameter, or on cached base maps. Log the suite time in the task's check.

**Verifier:** Real but overstated. Measured here: the full suite takes 11.7 s wall clock and generate.test.ts 4.7 s, running in parallel with sculptSync.test.ts at 9.8 s. Shaped P2, range and border properties (random shapes average well below the maximum) plus a max-shape timing test add perhaps 3-5 s to generate.test.ts, not enough alone to pass 20 s. The stronger risk is shape.test.ts: its fast-check properties over 'arbitrary heightmaps' with default numRuns (100), 256² inputs and an erosion pass of about 35-50 ms could take 10 s or more on their own. The suggested explicit numRuns and smaller synthetic maps are reasonable.

