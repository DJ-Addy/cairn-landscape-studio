# Spec review: atmosphere

Independent review of the Kiro-written spec, done on Nov 28, 2026 by Claude Code review agents (one reviewer and one adversarial verifier per spec). Only findings the verifier confirmed are listed. Each has the evidence and a suggested spec edit; the spec owner decides how to apply it.

## B1 (blocker)

**Where:** design.md > Shader implementation / Cloud deck; requirements.md R4.2, R5.2; design.md > Error Handling

**Issue:** Coverage is a multiplier on the preset's own cloud cover, but its default is 0. That deletes the clouds from DEFAULT_SCENE and from every link already shared, and it caps how cloudy a preset can get. This directly contradicts the spec's claim that old links render unchanged.

**Evidence:** Design: "the effective coverage used for the threshold becomes `uCloud.x × uClouds.x`" with the default "coverage: 0", and it claims "The defaults equal the `clear` preset's suggested values, so the visual output for any existing link is unchanged" and "bit-for-bit identical output". The code disagrees: every preset has cover > 0 today (src/sky/presets.ts clear 0.38, dusk 0.4, storm 0.88, bloodMoon 0.28), and sky.glsl draws them through `threshold = 0.72 - 0.46 * uCloud.x`. normalizeScene fills missing fields from DEFAULT_SCENE (validate.ts header), so every old link gets coverage 0 and an effective cover of 0, which means no clouds at all. src/scene/defaults.ts says the opening shot sits "under a clear sky with drifting cloud", and look.md says the default scene "sells the product". R4.2's "`clear` suggests no clouds" removes those clouds on purpose. With the multiplier, the design's own table also shrinks every preset: bloodMoon 0.15×0.28=0.04, dusk 0.3×0.4=0.12, storm 0.9×0.88=0.79 (less than today's 0.88). And at coverage 1 the clear sky can never pass 0.38, so the glossary's "1 = fully overcast" cannot be reached.

**Suggested spec edit:** Make the scene default neutral, meaning it reproduces today's preset look exactly. Compute the effective cloud values on the CPU in buildSceneUniforms and write them into the existing `cloud` uniform (uCloud.x cover, uCloud.z scale), so no new cloud uniform and no GLSL change are needed for clouds. For example: `cover = c <= 0.5 ? preset.cover * (c / 0.5) : preset.cover + (1 - preset.cover) * ((c - 0.5) / 0.5)`, with the default coverage at 0.5, so 0 = clear sky, 0.5 = the preset's own deck and 1 = overcast. Rewrite R5.2's defaults and the Error Handling bullet to match. Change R4.2 so `clear` keeps its drifting cloud (suggested coverage = the neutral value), and add a renderer example test in src/render/render.test.ts: for every SkyPresetId, buildSceneUniforms with the default atmosphere returns exactly today's `cloud` tuple [cover, softness, scale, stretch]. Fix the glossary: 1 = fully overcast for every preset.

**Verifier:** Confirmed. In design.md the effective cover is `uCloud.x × uClouds.x`, with the default coverage 0 (R5.2, the Error Handling bullet). src/sky/presets.ts sets clear cover 0.38, dusk 0.4, storm 0.88 and bloodMoon 0.28. uniforms.ts passes `cloud: [sky.clouds.cover, ...]`, and sky.glsl uses `threshold = 0.72 - 0.46 * uCloud.x`. DEFAULT_SCENE.sky (defaults.ts) has no atmosphere, so normalizeScene would fill coverage 0, and every old link and the opening shot ('clear sky with drifting cloud') would lose its clouds. That contradicts design line 157 ('bit-for-bit identical output') and line 266 ('visual output for any existing link is unchanged'). The arithmetic on the shrunken presets is right (storm 0.9×0.88=0.79; clear can never pass 0.38), so 'fully overcast' cannot be reached. Blocker is justified: it changes how already-shared links render. The suggested CPU-side remap into the existing `cloud` tuple, with a neutral default, is a sound fix.

## B2 (blocker)

**Where:** design.md > Shader implementation / Cloud deck; requirements.md Glossary 'Altitude', R1.6; design.md > Shader uniforms uClouds.y

**Issue:** Altitude cannot be implemented as written. The existing cloud deck is a projection by ray direction only: it has no world height and no camera position. The design gives two contradictory formulas, and its world-height range puts the deck below the camera.

**Evidence:** Design: "rays are projected onto a horizontal slab at world y = `uClouds.y` rather than a fixed height. The projection point is `rd.xz / (rd.y + 0.1) × uCloud.z` unchanged; only the slab height matters". sky.glsl `cloudLayer(vec3 rd)` takes no ray origin: `if (rd.y <= 0.0 || uCloud.x <= 0.0) return vec4(0.0); vec2 p = rd.xz / (rd.y + 0.1) * uCloud.z;`. No "implicit constant" height exists to replace, and if the projection is unchanged, the slab height has no effect. The glossary range is "heightmap units [0, 1]; 0 = ground level", and uClouds.y is `altitude × HEIGHT_SCALE`, which is world y 0 to 0.42. The default camera sits at y = 0.12 + 2.2·sin 7° = 0.39, so almost the whole slider range puts the deck below the eye. cloudLayer only runs for rd.y > 0 inside skyColor, so it can never draw a deck below the camera or hide terrain behind it.

**Suggested spec edit:** Redefine Altitude as the deck's apparent height in the sky, with no world-space slab. The deck stays a direction-only projection, so it does not swim as the camera orbits. Map it on the CPU to the projection scale: `cloud[2] = preset.clouds.scale * mix(1.6, 0.6, altitude)`, because a higher deck looks smaller and further away. Set the default to the value that gives a factor of exactly 1 (or use a curve that passes through 1 at the default). Delete `uClouds.y = altitude × HEIGHT_SCALE`, the slab text and the glossary's "0 = ground level". Rename the label (see M7). Add an example test: the default altitude leaves `cloud[2]` equal to the preset's scale.

**Verifier:** Confirmed. sky.glsl `vec4 cloudLayer(vec3 rd)` takes no origin and projects `p = rd.xz / (rd.y + 0.1) * uCloud.z`. There is no implicit plane height to replace. The design both keeps that projection 'unchanged' and says 'only the slab height matters', so as written altitude has no effect. In math.ts the eye is at CAMERA_TARGET_Y 0.12 + sin(pitch)·distance = 0.12 + 2.2·sin 7° ≈ 0.388. A world-space slab at altitude×0.42 (0 to 0.42) would sit below the eye for almost the whole range, and cloudLayer only runs for rd.y > 0 inside skyColor. One could argue major, since an implementer could reinterpret the knob. But as specified it cannot be implemented without inventing a new model, so blocker stands.

## B3 (blocker)

**Where:** requirements.md R3.2; design.md > UI section

**Issue:** Four more sliders do not fit in the right rack at any common laptop height. They push Render out of the rack and break app-shell R2.1/R2.2 and the existing e2e 1280 x 630 check. R3.2 also cites the wrong layout tier and the wrong constraint.

**Evidence:** R3.2: "WHILE the window height is at or below 760 px (the stacked-editor tightening tier from the app-shell spec) ... without sideways scrolling". The stacked editor is actually `@media (max-width: 900px), (max-height: 540px)` (studio.css:1694); 760 is one of the three-column height tiers (890/760/700/620/600). App-shell R2.2 requires every control "on screen and unobstructed without scrolling the page or a panel" for fine-pointer windows taller than 540 px. Measured with shots/spec-review/atm-layout2.mjs, which clones the Haze slider into Sky & light: 4 extra sliders overflow the right rack by 153 px at 1280x900, 80 px at 1280x800, 150 px at 1280x720, 101 px at 1280x630 and 144 px at 1280x541, and Render is clipped in every case. Even 2 extra sliders clip Render at 720, 630 and 541. The rack is full today (1280x720: slabs 344+120+102 px in 622 px), and the left rack has only 6 to 29 px free. The objects and terrain-shaping specs also add panels there.

**Suggested spec edit:** Replace R3.2 with: "WHILE a fine-pointer window is wider than 900 px and taller than 540 px THE SYSTEM SHALL keep every Atmosphere control, the Haze slider and Render on screen and unobstructed with no rack overflow (app-shell R2.2)." In design.md, choose a layout that frees real space and state its pixel budget. Option 1: turn Sky & light into two views with a switch in the slab head, 'Sun' (dome and readout) and 'Air' (Haze, Clouds, Cloud height, Fog, Fog height), with the preset tiles always visible. Option 2: a 2-column slider grid, with the dome shrinking at the 890 and 760 tiers. Drop the unspecified "collapsible" section, or state its default state and a testid. Do not use 2D drag thumbnails (the original program's sky palette pattern; see product.md guardrails). Testing: add the four atmosphere testids and `render` to the e2e probe at 1280x900, 1280x720, 1280x630, 1280x541 and 1093x551, and require `rack.scrollHeight === rack.clientHeight`.

**Verifier:** Reproduced by re-running shots/spec-review/atm-layout2.mjs: 4 cloned sliders overflow the right rack by 153/80/150/101/144 px at 1280x900/800/720/630/541, with Render clipped every time. 2 sliders clip Render at 720, 630 and 541. The existing e2e 1280x630 probe (scripts/e2e.mjs ~969-1004) requires `render` to be 'ok' (not clipped by its rack), so it would fail. App-shell R2.2 requires no panel scrolling above 540 px. The stacked editor is `@media (max-width: 900px), (max-height: 540px)` (studio.css:1694). 760 is one of the three-column height tiers (app-shell design.md line 59), so R3.2 cites the wrong tier. The 'collapsible' section in the design is undefined (no default state). Blocker is justified because an existing e2e check and an app-shell requirement break.

## B4 (blocker)

**Where:** design.md > Data Models 'Quantization', Testing Strategy (serialize row); requirements.md R5.1, R5.5

**Issue:** An atmosphere object that is always present makes every share link much longer and fails two existing link-length tests. LINK_DICTIONARY is frozen, so it cannot absorb the new keys. The spec claims links stay compact.

**Evidence:** Design: "This keeps links compact" and "`GOLDEN_PAYLOAD` is unaffected". Measured with fflate and the frozen dictionary copied into shots/spec-review/atm-linklen.mjs: the default scene payload grows from 51 to 144 chars, and serialize.test.ts `encodes the default scene into a short link` requires `toBeLessThanOrEqual(64)`. GOLDEN_SCENE grows from 162 to 251 chars (262 with non-default values), and `keeps an edited, lightly sculpted scene link short` requires <= 200. Even a compact `atm:[c,a,d,h]` array takes the default scene to 74 chars. The objects and terrain-shaping specs add more always-present fields on top.

**Suggested spec edit:** Make `atmosphere` canonical-optional: `atmosphere?: AtmosphereState` on SkyState. normalizeSky omits the key when all four values equal DEFAULT_ATMOSPHERE, otherwise it emits all four on the grid (idempotent). buildSceneUniforms and the UI read `sky.atmosphere ?? DEFAULT_ATMOSPHERE`. App updates go through a helper `withAtmosphere(sky, atm)` in src/app/skySun.ts that also drops the key at defaults, so the store's scene equals the normalized link scene. Otherwise e2e 'the link reopens exactly the same scene' (deepEqual) would fail. The default link stays at 51 chars, and GOLDEN_SCENE, the readSceneLink tests and the existing presets and validate expectations keep passing unchanged. Add tests to serialize.test.ts: 'P1: atmosphere round-trips' (arbitraries per M4), 'a default-atmosphere scene encodes byte-identically to the same scene without the key', and the 64/200 limits unchanged. If the field must stay required instead, the spec must say so explicitly and move the limits, with GOLDEN_SCENE gaining the default atmosphere while GOLDEN_PAYLOAD stays untouched.

**Verifier:** Confirmed by running the real tests: the default link is 51 chars and GOLDEN_SCENE is 162 chars today (vitest log). The review script's dictionary matches LINK_DICTIONARY in serialize.ts byte for byte, and with a required atmosphere object it gives 144 chars for the default scene and 251 for golden plus default atmosphere. That fails serialize.test.ts 'encodes the default scene into a short link' (<= 64) and 'keeps an edited, lightly sculpted scene link short' (<= 200). The design's 'This keeps links compact' is false. 'GOLDEN_PAYLOAD is unaffected' is true only for the payload string: the GOLDEN_SCENE literal must change. Existing tests go red and the spec does not acknowledge it, so blocker is reasonable. It could be argued as major, since old links still open. The canonical-optional fix is well founded.

## M1 (major)

**Where:** design.md > Shader implementation, paragraph 'Cloud shadows on the terrain'; Error Handling 'Performance'

**Issue:** Cloud shadows are not in any requirement or in the PRD. As designed they would be one constant value for the whole terrain, they shade the preview and the final render differently, and they cite a step budget that does not exist. They also change the look of every storm, dusk and blood-moon link.

**Evidence:** Design: "one `cloudLayer` evaluation looking straight up from the hit point". cloudLayer with rd = (0,1,0) gives `p = rd.xz / (rd.y + 0.1) * uCloud.z = (0,0)`, the same value for every ground point, so the result is a uniform darkening, not a shadow. "In the preview (FINAL == 0) this is a single sample ... In the final render (FINAL == 1) ... blended onto the shadow term" and "skip the cloud shadow term" in the preview both violate shaders.md: "never add a branch that changes shading for one mode only". "the cloud shadow uses one of the existing bisection passes": bisection steps are `uTaps.y` in the primary terrain march, not shadows, and `softShadow` uses `uSteps.y`. shade.glsl's renderScene comment says expensive pieces must appear "exactly once" because D3D inlines every call, and a cloudLayer inside shadeGround is a second inlined copy of two fbm loops.

**Suggested spec edit:** Delete the cloud-shadow paragraph and its Performance mentions. If cloud shadows are wanted, add a requirement (for example R1.7 'cloud shadows drift across the terrain, the same in preview and final') and specify a world-space lookup shared with cloudLayer, such as `cloudCoverAt(p.xz + uSunDir.xz / max(uSunDir.y, 0.05) * DECK_H)`. It must use the same code in both modes, with only the octave count from PREVIEW/FINAL_QUALITY differing. It must be zero when the atmosphere is at its default, so old links are unchanged. Back it with a render-test `#compile` before/after number.

**Verifier:** Confirmed. Cloud shadows appear in no requirement. cloudLayer with rd=(0,1,0) gives p=(0,0)·scale for every ground point, so the result is a uniform darkening, not a shadow. 'uses one of the existing bisection passes' is wrong: bisection is `uTaps.y` in marchTerrain (terrain.glsl:60), and shadows use `uSteps.y`. The renderScene comment requires the expensive pieces to appear exactly once, and a second cloudLayer call inside shadeGround breaks that. One caveat: shadeGround already has `if (full || FINAL == 1)` (final-only shadows on reflections and the lake bed), so a mode branch has precedent. The preview 'skip the cloud shadow term' fallback is still a clear one-mode shading change. Also, the claim that it changes every storm, dusk and blood-moon link holds only after B1's fix: as written, default coverage 0 gates it off for old links.

## M2 (major)

**Where:** design.md > Shader implementation / Ground fog; requirements.md R2.5, R2.6

**Issue:** The fog model is under-specified and partly wrong. It adds fog twice, fogs the lake bed, reflections and underwater views, turns solid at density 1, its decay constant does not produce the behaviour it claims, and sky pixels get no fog at all.

**Evidence:** Design: fog is applied "1. In `shade.glsl`'s `shadeGround`, after `lightSurface` ... blended towards `uHazeColor` by `groundFogAmount(p.y)`" and also "2. In `sky.glsl`'s `applyHaze`". That counts the fog twice. shadeGround also shades the lake bed (p0 when onWater), the reflected terrain (p1) and the underwater ground (`under` branch), so all three get fogged. `groundFogAmount = uFogAtm.x × exp(-max(0, worldY - uFogAtm.y) × FOG_DECAY)` is exactly 1 below the fog height at density 1, so `mix` gives the flat haze colour: a solid wall, against R2.6 "atmospheric rather than opaque". With FOG_DECAY 8 and height 0.3 (world 0.126), the factor is still 0.51 at mid-slope (world 0.21) and 0.095 at the summit (0.42), against the claim "invisible above mid-slope". renderScene returns the sky with no haze pass at all (`return seeGround ? applyHaze(c0, ro, rd, tg) : sky;`), so with the camera inside the fog layer (default eye y 0.39, fog height up to 0.42) fogged silhouettes sit against a clear sky.

**Suggested spec edit:** Specify one model: an analytic exponential height-fog integral along the eye ray, in a new `groundFog(ro, rd, t)` in sky.glsl, applied inside applyHaze. applyHaze already covers the ground, the water surface and the reflections. Add a sky-ray term for rays that leave through the layer (`t` to the layer top) in the `!seeGround` sky return and in the reflection sky. Skip it on the `under` path. Cap opacity at density 1 (for example `FOG_MAX_OPACITY = 0.85`). Derive FOG_DECAY from the stated target, for example under 5% of the density at 0.1 world above `fog.height`, which gives about 30. Write the numbers in the design. Remove the shadeGround blend. Add an example test on the TS side of the uniforms: density 0 gives `groundFog` uniform x = 0.

**Verifier:** Confirmed. The design applies fog in shadeGround and again in applyHaze, so it counts twice. shadeGround is the single call shared by the lake bed (p0 when onWater), the reflected terrain (p1) and the underwater `seeGround` path, so all of them get fogged. Fogging the bed under water and the dive view is clearly wrong; a reflection being fogged is arguable. At density 1 below the height the factor is exactly 1, so `mix` returns the flat haze colour. The FOG_DECAY 8 numbers check out: exp(-0.084·8)=0.51 at world 0.21 and exp(-0.294·8)=0.095 at 0.42, against the claim 'invisible above mid-slope'. renderScene returns `seeGround ? applyHaze(c0, ...) : sky`, so sky rays get no ground-fog term.

## M3 (major)

**Where:** design.md > Sky preset extension, App wiring, Architecture diagram

**Issue:** The wiring names a function that does not exist and the wrong file, and it leaves out every UI and lab file that has to change. If the real preset path is not updated, a preset click writes a sky without atmosphere into the store.

**Evidence:** Design: "`src/app/skySun.ts` (the existing module that handles preset application) is extended: when `withSkyPreset(id)` builds the new scene". skySun.ts only exports `suggestedSun`, and no `withSkyPreset` exists anywhere in src. The preset path is src/app/App.tsx:137-141, `onSkyPreset: (id) => updateScene((s) => ({ ...s, sky: { preset: id, sun: suggestedSun(id, s.camera), haze: SKY_PRESETS[id].suggested.haze } }))`, which rebuilds `sky` from scratch. store.ts says "The store does not normalize what it is given", so a required `scene.sky.atmosphere.clouds` read in buildSceneUniforms would throw after a preset click. Also missing from the design: src/ui/types.ts (`SkyModel` has only preset/presets/sun/haze/cameraYaw, and `StudioActions` has no onAtmosphere), src/ui/Studio.tsx:206-212 (passes SkyPanel props), the SkyPanel `Props`, the App.tsx skyModel memo (line 210), and src/ui/lab/mockData.ts:104 plus UiLab.tsx:75-77, which would stop typechecking. The design hedges with "`src/ui/SkyPanel.tsx` (or its equivalent component file)", but that file exists.

**Suggested spec edit:** Replace the App wiring section with: add a pure `withSkyPreset(scene, id)` to src/app/skySun.ts that returns the scene with preset, suggestedSun, haze and `withAtmosphere(..., SKY_PRESETS[id].suggested.atmosphere)`. Call it from App.tsx `onSkyPreset`. Test it in src/app/framing.test.ts ('preset pick applies suggested atmosphere in one step; Clear restores the default'). Add `onAtmosphere(patch: Partial<...>)` to StudioActions, add the resolved atmosphere to SkyModel, add `onAtmosphere`/`onAtmosphereCommit` to SkyPanel Props, wire them in Studio.tsx (commit = actions.onSliderCommit), and update mockData.ts and UiLab.tsx. Remove 'or its equivalent component file'.

**Verifier:** Confirmed. skySun.ts exports only `suggestedSun`, and `withSkyPreset` exists nowhere in src (grep). App.tsx:137-141 `onSkyPreset` rebuilds `sky: { preset, sun, haze }` without a spread. SkyModel in src/ui/types.ts has only preset/presets/sun/haze/cameraYaw. Studio.tsx:206-212 passes SkyPanel only onSun/onSunCommit/onPreset/onHaze/onHazeCommit. ui/lab/mockData.ts:104 and UiLab.tsx:75-77 implement the same model and actions. src/ui/SkyPanel.tsx exists, so 'or its equivalent component file' is a needless hedge. Small nuance: with a required field, the App.tsx literal fails typecheck rather than throwing at runtime. The gap is real either way.

## M4 (major)

**Where:** design.md > Testing Strategy; requirements.md R5.5, R5.7, R7.1

**Issue:** The properties the spec relies on would never see a non-default atmosphere, because the shared arbitraries and the invariant checker do not know the field exists. Several existing tests also fail once the field exists, and the spec mentions none of them.

**Evidence:** P1 runs on `arbScene = plausibleRawScene.map(normalizeScene)` and `arbRawScene` in src/scene/scene.arb.ts. Their `sky` records contain only preset/sun/haze, so every generated scene gets the default atmosphere and Property 4, "scenes with non-default atmosphere values", is never exercised. `sceneProblems` checks no atmosphere ranges or grid. Tests that break if the field is always present: presets.test.ts `suggests a sun and haze that are in range and already normalized` (`expect(normalized, id).toEqual(sky)` with sky = {preset, sun, haze}); validate.test.ts `drops unknown extra keys` (`expect(Object.keys(s.sky).sort()).toEqual(['haze', 'preset', 'sun'])`); serialize.test.ts `still opens links made with the frozen link format` (`toEqual(GOLDEN_SCENE)`), lines 230 and 313-315 (readSceneLink toEqual GOLDEN_SCENE), and the `GOLDEN_SCENE: Scene` literal (typecheck); render.test.ts:73's `sky:` literal; e2e.mjs:339-345 checks only sun and haze for presets.

**Suggested spec edit:** Add to Testing Strategy: (a) scene.arb.ts gets `atmosphere` in arbRawScene (`loose(fc.record({clouds: loose(...), fog: loose(...)}, {requiredKeys: []}))` with nearDouble(-0.5, 1.5) and wild values) and in plausibleRawScene (present about half the time), and sceneProblems checks all four values for range, the 1000-step grid and no -0, plus key omission at defaults if B4 is adopted. (b) List every existing test above with its new expectation. Under B4's optional form most stay unchanged, which is an argument for it. (c) e2e: extend `sky preset ${id} applies its sun and haze` to compare atmosphere. (d) The render.test.ts property passes atmosphere through `withAtmosphere`. Name the new tests with their property ids.

**Verifier:** Confirmed. In scene.arb.ts, arbRawScene's sky record (lines 82-90) and plausibleRawScene's sky (127-131) have only preset/sun/haze, so arbScene never produces a non-default atmosphere and Property 4 is never exercised. sceneProblems checks only sun and haze (183-186). The listed breakages are all real: presets.test.ts:21-27 `toEqual(sky)` with sky={preset,sun,haze}; validate.test.ts:234 keys equal ['haze','preset','sun']; serialize.test.ts GOLDEN_SCENE literal (typecheck) and its toEqual uses at 133, 230 and 313-315; render.test.ts:73 sky literal; e2e.mjs:335-345 compares only sun and haze.

## M5 (major)

**Where:** design.md > Testing Strategy (Smoke row), requirements.md R4.5, R6.3, R6.4

**Issue:** The look-dev page cannot set the atmosphere, so the smoke screenshots, the preview budget and the final-render budget the spec cites cannot be measured at the maximum values. If the field is required, the page also stops typechecking.

**Evidence:** shaders.md: "Look development happens on `/render-test.html`", and tech.md says the budgets are measured with `render-test.html#bench` and `render-test.html#final&w=1280&h=720`. src/render/renderTest.ts `sceneFrom` builds `sky: { preset, sun, haze }` from the hash options `sky, mat, preset, seed, water, level, haze, az, el, yaw, pitch, dist, fov, scale`, with no atmosphere option, and that literal is a typecheck error once `atmosphere` is required. R6.3 and R6.4 require the budgets 'with clouds and fog enabled at their maximum values', but the e2e orbit check only measures the app's current scene at the display rate (59.8 fps).

**Suggested spec edit:** Add to the design: renderTest.ts accepts `cover`, `cloudh`, `fog`, `fogh` hash options (documented in its header comment) through `withAtmosphere`. Testing rows: `npm run smoke -- --page "render-test.html#sky=storm&cover=1&fog=1&fogh=1" --out shots/atm-max.png`; `render-test.html#bench&sky=storm&cover=1&cloudh=1&fog=1&fogh=1` must stay at or under 33 ms/frame; `#final&w=1280&h=720` with the same options must finish under 20 s; and `#compile` before and after. Record the numbers in the renderer design.md, as shaders.md requires. Add a default-equivalence check: each preset at the default atmosphere gives a pixel-identical screenshot to the pre-change build.

**Verifier:** Confirmed. renderTest.ts `sceneFrom(o): Scene` returns `sky: { preset, sun, haze }` from the documented options (sky, mat, preset, seed, water, level, haze, az, el, yaw, pitch, dist, fov, scale), with no atmosphere option, and the literal stops typechecking once the field is required. tech.md lists `render-test.html#bench` and `#final&w=1280&h=720` as the budget measurements, and shaders.md says look-dev happens on render-test.html. So R6.3/R6.4's 'at their maximum values' budgets and the smoke screenshots cannot be produced as specified.

## M6 (major)

**Where:** tasks.md (missing)

**Issue:** tasks.md does not exist, so Kiro has no ordered, independently verifiable plan. The order matters here: the scene type change breaks typecheck in about 10 files at once, and the shader and UI work depend on decisions B1 to B4.

**Evidence:** `ls .kiro/specs/atmosphere` lists only design.md and requirements.md. Required `atmosphere` literals are missing at App.tsx:140, renderTest.ts:54, render.test.ts:73, serialize.test.ts:37, ui/lab/mockData.ts:104, and the sample-gallery spec's SAMPLE_SCENES (sample-gallery design: 'Invariant: normalizeScene(scene) deep-equals scene').

**Suggested spec edit:** Write tasks.md in the objects/tasks.md format (waves JSON, _Requirements_ lines, every task naming its test). Each task must leave the app working. 1) Scene model: DEFAULT_ATMOSPHERE, the optional `atmosphere` and the 8 constants; normalizeSky with omission at defaults; scene.arb.ts and sceneProblems; validate.test.ts (fills, clamps, grid, idempotent, never throws, omitted at defaults); serialize.test.ts P1 with atmosphere, and the GOLDEN_PAYLOAD and 64/200-char tests still passing. Verify with `npx vitest run src/scene` and `npm run typecheck`. 2) Presets: `suggested.atmosphere`; presets.test.ts checks range, normalization and Clear == default; architecture.md SkyPresetDef. 3) Uniforms: the CPU mapping of coverage/altitude into `cloud`, plus a `groundFog` uniform; render.test.ts finite property extended, plus the example test 'default atmosphere = today's cloud tuple'. 4) GLSL fog (common.glsl uniform, applySceneUniforms, applyHaze/groundFog and the sky term); renderTest.ts hash options; smoke screenshots and the default pixel-identity check. 5) Budgets: bench, final and compile at max values, recorded in renderer/design.md. 6) App wiring: withSkyPreset/withAtmosphere in skySun.ts with framing.test.ts; App.tsx actions with coalesce keys; types.ts, Studio.tsx and UiLab/mockData. 7) SkyPanel layout per B3, with the e2e layout probe at 900/720/630/541 and 1093x551. 8) e2e: the preset applies atmosphere; one slider drag = one undo step; cloud and fog pixel diffs in the preview and in the 1280x720 render; a non-default atmosphere link round-trip; the phone viewer opens a fogged link. 9) Docs: tech.md and structure.md e2e and test counts and test tables, sky/design.md ('there are no cloud controls in the interface' becomes stale), the product.md status line, `node scripts/readme-features.mjs`, and SAMPLE_SCENES if sample-gallery has landed.

**Verifier:** Confirmed. .kiro/specs/atmosphere has only design.md and requirements.md, while every other spec (app-shell, export, materials, objects, renderer, sample-gallery, sky, terrain, terrain-shaping) has a tasks.md, and structure.md:18 says each spec has one. The literals that break when the field becomes required are real (App.tsx:140, renderTest.ts:54, render.test.ts:73, serialize.test.ts GOLDEN_SCENE). mockData.ts breaks only if SkyModel/StudioActions change. SAMPLE_SCENES is not in src yet, and the finding correctly makes it conditional. Major, not blocker: Kiro's workflow can generate tasks after design, but none exist now.

## m1 (minor)

**Where:** requirements.md R6.6

**Issue:** R6.6 cites a general CPU-mirror rule that shaders.md does not have. It names no TS function and no test, so it cannot be verified.

**Evidence:** R6.6: "IF any new blending or density calculation for clouds or fog appears in GLSL THEN THE SYSTEM SHALL provide a matching TypeScript function ... following the CPU-mirror rule in `shaders.md`". shaders.md's mirror section is titled "The TypeScript mirror rule for `blendWeights`" and covers only src/materials/blend.ts, plus the math.ts space conventions. Nothing on the CPU (picking, the dome, the UI) consumes fog or cloud density, and the design never names a mirror.

**Suggested spec edit:** Replace R6.6 with: "THE SYSTEM SHALL compute the effective cloud cover and scale in `buildSceneUniforms` (TypeScript) and pass them through the existing `uCloud` uniform, so no cloud formula is duplicated in GLSL; the fog's GLSL constants (FOG_DECAY, FOG_MAX_OPACITY) are named once in sky.glsl." Verify it with the render.test.ts example tests in B1 and B2.

**Verifier:** Confirmed. shaders.md's only mirror section is 'The TypeScript mirror rule for `blendWeights`' (src/materials/blend.ts), plus the math.ts space conventions. Nothing on the CPU consumes cloud or fog density, and the design names no mirror function or test, so R6.6 cannot be verified as written.

## m2 (minor)

**Where:** requirements.md R6; design.md Error Handling 'Performance'

**Issue:** The requirements leave out the first-lit-frame budget, which has the least headroom of all the budgets and depends on how long the scene shader takes to compile.

**Evidence:** tech.md: 'First lit frame | Within 3 s on a warm cache | ... 2.7 s on a fresh browser profile'. shade.glsl: 'the D3D shader compiler behind WebGL on Windows inlines every call, so the expensive pieces ... each appear exactly once'. A prototype of the design (a cloudLayer per ground point plus fog in applyHaze, added in memory through a Vite plugin by shots/spec-review/atm-perf.mjs) measured `#compile` at preview 2717 ms to 3339 ms and final 2490 ms to 3290 ms in the first back-to-back pair. Later pairs were too noisy under concurrent load to confirm (baseline 1.9-4.2 s, prototype 2.7-4.4 s). Runtime cost is not the problem: storm `#bench` measured 9.4-13.0 ms/frame with the prototype against 9.1-38 ms baseline, and the final 1280x720 at 32 samples took 3.9-5.7 s against 4.5-6.6 s baseline, both under contention.

**Suggested spec edit:** Add R6.7: "THE SYSTEM SHALL keep the first lit frame within 3 s on a warm cache (tech.md), with the scene shader's compile time measured by `render-test.html#compile` before and after the change and recorded in renderer/design.md." Keep the new GLSL to one analytic fog function and no new cloudLayer call sites (see M1).

**Verifier:** tech.md does list 'First lit frame | Within 3 s on a warm cache', measured at 2.7 s on a fresh profile, and shade.glsl explains the D3D inlining cost. A changed shader invalidates cached compiled programs, so first visits after deploy are compile-bound. R6 omits this budget. The finding itself says its compile measurements are noisy, so treat them as indicative only. Minor is correct.

## m3 (minor)

**Where:** requirements.md R3.3, R3.4; design.md UI section

**Issue:** The phone and tooltip criteria describe UI the app does not have.

**Evidence:** R3.3 asks to "include them in the 'editing needs a wider screen' notice", and the design says to list "Coverage, Altitude, Fog Density and Fog Height" in it. In fact Studio.tsx `PhoneStudio` never renders SkyPanel, and its note is the generic "Sculpting and editing need a wider screen: a desktop, or a tablet turned sideways." R3.4/design: "Each slider's tooltip includes its current value and shortcut (or 'no shortcut')". The app has no tooltips: Slider shows `hint` in the HintStrip through `data-hint`, `keyHint` through `data-key`, and the value through `aria-valuetext={format(value)}`.

**Suggested spec edit:** R3.3: "WHILE the app shows the phone viewer THE SYSTEM SHALL not render the Atmosphere controls (PhoneStudio renders no SkyPanel), and a shared link's clouds and fog SHALL still render." Leave the phone note unchanged. R3.4: "Each Atmosphere slider SHALL have a plain-words `hint` for the hint strip and announce its value through `aria-valuetext` (the existing Slider), with no keyboard shortcut."

**Verifier:** Confirmed. PhoneStudio (Studio.tsx:135-166) renders no SkyPanel, and its note is the generic 'Sculpting and editing need a wider screen...'. Sliders (controls.tsx:172-195) carry `data-hint`/`data-key` for the HintStrip and `aria-valuetext`, not tooltips. Slight overstatement: 'no tooltips' is not quite true, since the sun readout uses an <abbr title>. Sliders have none, which is what R3.4 is about.

## m4 (minor)

**Where:** requirements.md R3.5, Glossary; design.md Shader uniforms

**Issue:** The labels are ambiguous in the Sky & light panel, and the new uniform names are one letter away from existing ones.

**Evidence:** R3.5 labels: "Coverage", "Altitude". The same panel shows the sun readout "el 12°" ('Elevation above the horizon'), so "Altitude" reads as the sun's height. product.md: "Plain words in the interface". Uniforms: the new `uClouds`/`clouds` sit next to the existing `uCloud`/`cloud` in common.glsl and SceneUniforms. A typo compiles to a different, never-set uniform, which shaders.md calls a bug ('a uniform that is declared but never set ... is a bug').

**Suggested spec edit:** Use the labels "Clouds", "Cloud height", "Fog" and "Fog height" (testids `clouds`, `cloud-height`, `fog`, `fog-height`). Under B1 and B2, drop `uClouds` entirely, because the cloud values travel in `uCloud`. Name the fog uniform `uGroundFog` (vec2: density, height in world units) and the SceneUniforms field `groundFog`.

**Verifier:** Confirmed. SkyPanel.tsx:42 shows `<abbr title="Elevation above the horizon">el</abbr>`, so a nearby 'Altitude' label reads as the sun's height. The new `uClouds`/`clouds` sit one letter from the existing `uCloud`/`cloud` in common.glsl and SceneUniforms, and shaders.md calls a declared-but-unset uniform a bug, so a typo here would compile silently. Minor.

## m5 (minor)

**Where:** design.md > Sky preset extension table; requirements.md R4.2

**Issue:** The preset table contradicts the requirement it implements, and the spec never says which other docs it makes stale.

**Evidence:** R4.2: "`storm` suggests heavy cloud cover and moderate fog". The design's storm row gives density 0.4 with the rationale "heavy ground fog fills valleys". sky/design.md line 43: "there are no cloud controls in the interface". product.md status: "with no coverage or height controls in the interface". architecture.md: `suggested: { sun: SunState; haze: number }`. None of these are listed for update.

**Suggested spec edit:** Make the storm rationale match R4.2 ('moderate valley fog'). Add a 'Docs touched' list to the design: sky/design.md Clouds bullet, the product.md status line, architecture.md SkyPresetDef and SkyState, the tech.md and structure.md test tables and e2e count, and the README feature list through `node scripts/readme-features.mjs`.

**Verifier:** Confirmed. R4.2 says storm gets 'moderate fog', but the design table's storm rationale says 'heavy ground fog fills valleys'. These docs go stale and the spec does not list them: sky/design.md:43 ('there are no cloud controls in the interface'), product.md:70 ('no coverage or height controls'), and docs/architecture.md:138 (`suggested: { sun: SunState; haze: number }`).

