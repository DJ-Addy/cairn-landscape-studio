# Spec review: sample-gallery

Independent review of the Kiro-written spec, done on Nov 28, 2026 by Claude Code review agents (one reviewer and one adversarial verifier per spec). Only findings the verifier confirmed are listed. Each has the evidence and a suggested spec edit; the spec owner decides how to apply it.

## SG-1 (blocker)

**Where:** requirements.md Glossary 'Thumbnail', R5.2, R5.4; design.md getSampleThumbnail, GalleryEntry, Error Handling; tasks.md 3.1, 3.2

**Issue:** The thumbnail contract is built on ImageData, which the real code does not return and the unit-test environment cannot construct. As written, task 3.2 cannot pass, and the UI type does not follow the existing thumbnail convention.

**Evidence:** Glossary: "Thumbnail: a 32 × 32 `ImageData` produced by `reliefThumbnail`". The real signature is src/terrain/thumbnail.ts:102 `export function reliefThumbnail(h: Float32Array, size: number): Uint8ClampedArray` (measured: `[object Uint8ClampedArray]`, 4096 bytes at 32 px). vite.config.ts sets `test: { environment: 'node' }`, and under Node `typeof ImageData` is 'undefined' (measured in shots/spec-review/gallery-samples.ts). So task 3.2 ("`getSampleThumbnail(id)` returns an `ImageData`", placed in src/scene/samples.test.ts) throws a ReferenceError, and so would the design's fallback "blank 32 × 32 `ImageData`". The existing convention is src/ui/types.ts `TerrainPresetOption.thumbnail?: string` (a data URL), produced by src/app/thumbnails.ts `makeThumbnail` at `THUMB_SIZE = 128`. The design's fallback "all pixels transparent" also contradicts R5.4 "full opacity on every pixel". Testing src/app from src/scene/samples.test.ts also breaks structure.md's dependency direction and the `npx vitest run src/scene` hook.

**Suggested spec edit:** 1. Glossary: "Thumbnail: a PNG data URL made in src/app/thumbnails.ts from `reliefThumbnail(buildHeightmap(sample.scene.terrain), THUMB_SIZE)` (128 px, like the preset tiles)".
2. Design: `GalleryEntry.thumbnail?: string`, undefined while it is being generated.
3. Replace `getSampleThumbnail(id): ImageData` with `useSampleThumbnails(enabled: boolean): Partial<Record<string, string>>` in src/app/thumbnails.ts. It reuses that file's `idle()`, `makeThumbnail` and `cache`.
4. R5.4 and task 3.2: drop the ImageData assertions. Pixel count and opacity are already covered by src/terrain/thumbnail.test.ts. If a custom pixel function is added, test it in a new src/app/sampleThumbnails.test.ts on its Uint8ClampedArray (length size*size*4, every alpha 255).
5. Error table: an unknown id yields `undefined` (a placeholder tile), not a transparent image.

**Verifier:** Confirmed. reliefThumbnail returns Uint8ClampedArray (signature is at src/terrain/thumbnail.ts:30, not :102; the line number in the finding is wrong but the claim holds). vite.config.ts sets test.environment 'node'. Re-running shots/spec-review/gallery-samples.ts under vite-node printed imageDataDefined:'undefined' and thumbType '[object Uint8ClampedArray]' with 4096 bytes. So task 3.2's `getSampleThumbnail(id)` returning a real ImageData throws a ReferenceError in vitest. A structurally faked ImageData would pass tsc but then fail putImageData in the browser, so the contract cannot hold in both places. The existing convention is TerrainPresetOption.thumbnail?: string (a data URL, src/ui/types.ts:16), built by src/app/thumbnails.ts makeThumbnail at THUMB_SIZE 128. The transparent fallback contradicts R5.4's opacity rule. Blocker is defensible because task 3.2 cannot pass as written. The suggested edits are correct and use real names (idle, makeThumbnail, cache are private to thumbnails.ts, so they must be reused inside that file, as suggested).

## SG-2 (major)

**Where:** tasks.md 4.1-4.3, 5.4 and the wave JSON; design.md 'src/ui/types.ts (additions)'

**Issue:** Task 4.3 adds a required `gallery` field to StudioModel and two required StudioActions. No task updates the UI lab, which also implements these types, so `npm run typecheck` and `npm run build` (and therefore the deploy) fail permanently. App.tsx is only wired in wave 3, so the build is also broken between waves 2 and 3. Tasks 4.1 and 4.2 run in the same wave as 4.3, although they import 4.3's GalleryEntry type.

**Evidence:** Task 4.3: "add `gallery: GalleryModel` to `StudioModel`; add `onOpenSample(id: string): void` and `onDismissGallery(): void` to `StudioActions`". src/ui/lab/mockData.ts:100 `export function mockModel(): StudioModel {` returns no gallery. src/ui/lab/UiLab.tsx:66 `const actions = useMemo<StudioActions>(...)`. tsconfig.json has `"include": ["src", ...]`. package.json has `"build": "tsc --noEmit && vite build"`, and deploy.yml runs `npm run build`. Wave 2 is `["4.1", "4.2", "4.3"]`, while App.tsx gets `gallery` only in 5.4 (wave 3).

**Suggested spec edit:** Reorder the tasks.
- New 4.1 adds the types together with stubs in App.tsx (`gallery: { panelOpen: false, stripVisible: false, entries: [] }`, no-op actions) and in src/ui/lab/mockData.ts and UiLab.tsx, so the build stays green. Alternatively, make `gallery?: GalleryModel` optional until 5.4.
- 4.2 and 4.3 build the components, and the UI lab gains states that show the strip and the open panel (architecture.md: "ui-lab.html renders every component with mock data").
- Every task ends with `npm run typecheck && npm test` passing.
- Fix the wave JSON: types alone in wave 2, components in wave 3, wiring in wave 4.

**Verifier:** Confirmed. src/ui/lab/mockData.ts:100 `mockModel(): StudioModel` and src/ui/lab/UiLab.tsx:66 `useMemo<StudioActions>` both implement these types. tsconfig includes 'src', build is 'tsc --noEmit && vite build', and deploy.yml runs npm run build. No task touches the lab, and App.tsx gets `gallery` only in 5.4 (wave 3) although 4.3 adds it as required in wave 2. 4.1 and 4.2 use GalleryEntry from 4.3 in the same parallel wave. Downgraded from blocker: 'permanently' is overstated. The first `npm run typecheck` names the two lab files, the fix is mechanical, and the Vite dev app keeps running because esbuild strips types. It is still a real ordering and coverage gap that leaves typecheck and build red between tasks. The suggested reorder and the 'every task ends green' rule are sound.

## SG-3 (major)

**Where:** design.md Components and Interfaces (GalleryModel, ScenesButtonProps, StudioActions additions); tasks.md 5.3

**Issue:** The panel's open state lives in the app-owned model, but no action can change it, so the Scenes button has no way to open or close the panel.

**Evidence:** `GalleryModel.panelOpen` is documented as "Whether the gallery panel (opened via Scenes button) is currently visible". `ScenesButtonProps` has `onToggle: () => void`. The StudioActions additions are only `onOpenSample(id: string): void; onDismissGallery(): void;`. Task 5.3 mentions "closing the gallery panel via the Scenes button toggle", but that toggle is never wired to anything.

**Suggested spec edit:** Add `onToggleGallery(open?: boolean): void` to StudioActions. App.tsx holds `const [panelOpen, setPanelOpen] = useState(false)`. Escape, a click outside the panel and opening a sample all call `onToggleGallery(false)`. Alternatively, drop `panelOpen` from GalleryModel and keep it as local state in ScenesButton. Pick one and state it in the design.

**Verifier:** Confirmed in design.md. GalleryModel.panelOpen is app-owned, ScenesButtonProps.onToggle exists, but the StudioActions additions are only onOpenSample and onDismissGallery. Nothing maps onToggle to a state change, so R4.2 and R4.3 cannot be wired through the designed interfaces. Task 5.3 mentions the toggle without wiring it. Either of the suggested fixes (an onToggleGallery action, or local state in ScenesButton) resolves it.

## SG-4 (major)

**Where:** requirements.md R3.2; tasks.md 4.1, 5.4; design.md (no layout section)

**Issue:** Where the first-visit strip goes is undefined, and R3.2 contradicts itself. A full-width row under the top bar would clip the right rack (the sky dome, View and Render) on short laptop windows. That breaks the layout rule and the existing 1280 x 630 e2e check. Placing the strip in the stage column would cost nothing at that size.

**Evidence:** R3.2: "SHALL not block the viewport canvas ... the live preview SHALL remain fully visible and interactive behind it" (a strip cannot both not block the viewport and sit in front of it). Task 4.1: "a horizontally scrollable row ... below the top bar". studio.css:8 has `grid-template-rows: 50px minmax(0, 1fr) 32px`, and its comment says every tier keeps controls on screen "down to 541 px". The stacked editor (max-width 900 / max-height 540) has its own grid-template-areas. Measured at 1280x630 (smoke --eval): the right rack has 6 px spare and the left 29 px. e2e layoutChecks requires `rackScroll.every(t => t === 0)` and no control "clipped by its rack". The same measurement shows the viewport is 644x509, but the 1280x720 frame is width-limited (644x362 at y=73), leaving ~73 px of dimmed letterbox above and below.

**Suggested spec edit:** Add a Layout section to design.md.
- The strip is a child of `.stage` above `.screen` (the stage becomes a flex column), so only the viewport shrinks and the racks are untouched. The frame re-fits through the existing ResizeObserver.
- Strip height: at most 72 px, and at most 56 px under `@media (max-height: 700px)`. Its own row scrolls horizontally, never the page.
- In the stacked editor (`max-width: 900px, max-height: 540px`), the strip sits between the hint strip and the screen.
- Rewrite R3.2: "WHILE the strip is visible THE SYSTEM SHALL keep the top bar, both racks and Render on screen, unclipped and uncovered, and SHALL not overlap the viewport."
- Add e2e checks with the strip visible: the same control probe at 1280x630, and at 700x900 (`scrollWidth <= 700`, strip reachable).

**Verifier:** Confirmed in substance, but the numbers need correcting. R3.2's 'not block ... remain fully visible and interactive behind it' contradicts itself, and the spec has no layout section. Task 4.1 says 'below the top bar'. I measured 1280x630 with smoke --eval: grid rows are '42px 537px 28px'; the left rack has ~23 px spare (not 29) and the right rack ~56 px (render margin-top auto = 55.8 px, not 6). The viewport is 644x509 at y=67, so the width-limited 16:9 frame (644x362) leaves ~73 px above and below. Conclusion: a full-width strip row of any realistic height (>23 px) shrinks the racks, and the water-level controls at the bottom of the left rack become 'clipped by its rack', so e2e layoutChecks (scripts/e2e.mjs:981, 1005) fails. A strip inside .stage costs nothing at that size. The suggested Layout section, the R3.2 rewrite and the e2e checks are appropriate. Fix the quoted measurements in the evidence.

## SG-5 (major)

**Where:** requirements.md R3.1, R4.1; design.md; tasks.md 4.x, 6.1

**Issue:** The phone viewer is not addressed. It has no top bar, so a Scenes button that is "visible at all times" cannot exist there. A first-visit strip on a phone would also break the tight phone layout that protects opening shared links.

**Evidence:** R4.1: "show a **Scenes** button in the top bar, visible at all times". src/ui/Studio.tsx `PhoneStudio` renders `<header className="phone-top">` with only Wordmark and the title, with no TopBar. e2e '844 x 390 touch (a phone on its side) gets the phone viewer' requires `scrollHeight <= 390` and `canvas.h >= 300`. App.tsx disables thumbnails there: `usePresetThumbnails(scene.terrain.seed, ready && !narrow)`. product.md non-goal: "Editing on a phone. Opening a shared scene on a phone must still work."

**Suggested spec edit:** Add R3.7: "WHILE the phone viewer is shown (NARROW_QUERY) THE SYSTEM SHALL show neither the strip nor the Scenes button and SHALL not generate sample thumbnails." Reword R4.1 to say "in the desktop studio and the stacked editor". Add an assertion to the 390x844 and 844x390 e2e phone checks that `[data-testid="gallery-strip"]` is absent.

**Verifier:** Confirmed. PhoneStudio (src/ui/Studio.tsx:135-170) renders header.phone-top with only Wordmark and the title, and no TopBar, so R4.1 'in the top bar, visible at all times' cannot hold there. The e2e phone-landscape check requires scrollHeight <= 390 and canvas.h >= 300 (e2e.mjs:954-957), so a strip in the phone viewer would break it. App.tsx:83 already disables preset thumbnails when narrow. product.md: 'Editing on a phone' is a non-goal and shared links must open there. The spec makes no phone decision. The suggested R3.7, the R4.1 rewording and the e2e assertions are concrete and correct.

## SG-6 (major)

**Where:** tasks.md 6.1; design.md Testing Strategy

**Issue:** Every e2e browser context starts with empty storage, so the strip appears in all existing checks, and the spec does not say how to keep them valid. Task 6.1 covers only the panel path with a weak assertion. Nothing covers first-visit persistence, undo, layouts or test ids.

**Evidence:** scripts/e2e.mjs `openApp`: `browser.newContext({ acceptDownloads: true, ...contextOptions })`, a fresh profile, so this is always a first visit for R3.1. Existing checks sculpt at `vp.y + vp.height * 0.6`, compare frame guides with the render box within 2 px, and probe 1280x630. Task 6.1 checks only "confirm the scene's seed or preset differs from the default scene". The first sample is `peaks`, the same preset as DEFAULT_SCENE. tech.md says e2e "drives the real app ... through its `data-testid`s", but the spec names none.

**Suggested spec edit:** Name the test ids: `scenes-button`, `gallery-panel`, `gallery-strip`, `gallery-dismiss`, `sample-<id>`. Decide and state that `openApp` pre-dismisses the strip (`ctx.addInitScript(() => localStorage.setItem('cairn.gallery.dismissed', '1'))`) for the older sections, and that the new gallery and layout sections run without it. Expand 6.1 into these checks:
(a) A fresh context shows the strip with 6 entries. Dismiss hides it, and `page.reload()` in the same context keeps it hidden (R3.3, R3.6).
(b) Opening `sample-rustPlateau` from the strip makes `window.__cairn.scene()` deep-equal `(await import('/src/scene/samples.ts')).SAMPLE_SCENES[1].scene`, changes `heights()`, and removes the strip.
(c) Ctrl+Z restores the previous terrain, sky, material and water.
(d) Scenes toggles the panel, and Escape closes it and returns focus to the button.
(e) The layout checks from SG-4 and SG-5 pass.
Update the e2e check count (61) in tech.md and structure.md.

**Verifier:** Confirmed. openApp (e2e.mjs:530-531) and run() (line 176) each create a fresh browser context, so every existing check is a first visit under R3.1 and sees the strip. The spec says nothing about this interaction. Task 6.1's 'seed or preset differs from the default' passes only on seed (DEFAULT_SCENE seed 1234 and peaks; sample 1 is peaks too), and it covers neither persistence (R3.3, R3.6), undo (R6.3) nor layouts. No data-testids are named, although tech.md says e2e drives the app through them. The 61-check count appears in tech.md:34 and structure.md:115. The suggested ids, the pre-dismiss decision and checks (a)-(e) are actionable.

## SG-7 (major)

**Where:** requirements.md R2.1, R2.4, R6.3; tasks.md 5.2

**Issue:** The undo behaviour in the spec contradicts the store and product rules: undo keeps the live camera. Opening a sample also skips the mandatory water guard.

**Evidence:** R6.3: "WHEN the user opens a sample and then presses Undo THE SYSTEM SHALL return to the scene that was open before the sample was loaded." R2.4: "with the sample as the first undo state in that group". The src/scene/store.ts header says "undo and redo restore everything in a snapshot except the camera, which keeps its live value" (`withLiveCamera`), and product.md says "Camera moves are not edits: undo and redo leave the view where the user put it." So after undo, the user sees the previous terrain from the sample's camera. tech.md: "Any UI change to the water or the camera goes through `keepEyeAboveWater` ... in the same update", but R2.1 and task 5.2 call `setScene(sample.scene, { history: 'push' })` without it.

**Suggested spec edit:** Reword R6.3: "... SHALL restore the previous scene's terrain, sky, material and water; the camera stays at the sample's view (store rule), lifted clear of the water by `undoKeepingView`." Replace R2.4 with: "Opening a sample is one undo step. Re-opening the sample already open (equal apart from the camera) adds no undo step and only re-frames the view." Task 5.2: `updateScene(() => keepEyeAboveWater(sample.scene))`. Add a test that `eyeAboveWater(s.scene)` holds for every sample (measured true for all six rows today).

**Verifier:** Confirmed. The store.ts header and withLiveCamera (lines 12-14, 103-105) restore everything except the camera, and product.md says undo leaves the view where the user put it. So R6.3 'return to the scene that was open before' is false for the camera, and a deep-equal test of it would fail. App's undoKeepingView already applies keepEyeAboveWater after undo. tech.md requires keepEyeAboveWater on any water or camera change, but R2.1 and task 5.2 use a bare setScene. It is harmless for today's six rows (the review script shows eyeGuardNoop true for all), but it breaks the steering rule and would fail once values are retuned. Re-opening the same sample is already a no-op or camera-only skip in updateScene (scenesEqual / onlyCameraDiffers), so the R2.4 rewording matches the store.

## SG-8 (major)

**Where:** requirements.md R5.3, R5.5; design.md getSampleThumbnail; tasks.md 3.1

**Issue:** Thumbnail cost is misjudged. Generating the terrain, not drawing the relief, dominates, and a synchronous burst of six is a ~300 ms long task right when a first-time visitor starts orbiting. Thumbnails also arrive seconds after the first frame, yet the spec defines no placeholder.

**Evidence:** R5.5: "a quick synchronous burst during idle time, since `reliefThumbnail` is fast". The design calls the function synchronously ("Generates and caches it on first call"). Measured with vite-node on this machine for the six sample seeds: `generateBase` takes 41-100 ms each on the cold call, and generation plus thumbnails take 260-370 ms per pass of all six. `reliefThumbnail` at 32 px takes 2.4-15.6 ms. tech.md's budget is "Terrain generation | Under 50 ms" (17-36 ms fastest-of-7, warm). The preview budget is 33 ms per frame. Smoke screenshots taken after `ready` (shots/spec-review/s2-s6) still show three or four of the five preset tiles blank, because src/app/thumbnails.ts generates one per idle slot.

**Suggested spec edit:** Rewrite R5.5: "THE SYSTEM SHALL generate sample thumbnails only after the first lit frame (`ready`), one sample per idle callback (`requestIdleCallback`, timeout 600 ms, as `usePresetThumbnails` does), only while the strip or the panel is shown, and never in the phone viewer. Until its thumbnail arrives, each entry SHALL show a placeholder tile (its sky preset's swatch), never a blank box." Task 3.1 implements this inside src/app/thumbnails.ts, sharing its `idle()` and cache.

**Verifier:** Confirmed. I re-ran the script: generateBase took 40.7-76.3 ms per sample cold in Node (genTotal 297.9 ms for six), against reliefThumbnail at 32 px taking 2.4-14.9 ms (total 30 ms). So R5.5's premise 'since reliefThumbnail is fast' ignores the dominant cost. The design's synchronous 'Generates and caches it on first call', plus GalleryEntry.thumbnail being required, forces all six on the first render of a first visit: a ~200-370 ms long task during boot, which contends with the 3 s first-lit-frame budget. The s1/s4/s5 smoke shots show the existing preset tiles still blank after ready (one per idle slot), which supports the need for a placeholder. The suggested R5.5 rewrite matches the existing usePresetThumbnails pattern.

## SG-9 (major)

**Where:** requirements.md R5.1, R5.2; design.md Overview

**Issue:** A 32 px height-only relief map does not preview a sample. It shows no sky, water or material, so the six entries look like similar sage-and-ochre maps, and the user story's goal of choosing by look fails.

**Evidence:** R5 user story: "I want to see a visual preview of each sample before I open it, so that I can choose". R5.2 uses `reliefThumbnail(h, 32)`. `reliefThumbnail` tints by height only (the `TINT` stops in src/terrain/thumbnail.ts, with no water level and no sky or material input). Samples 3 and 6 are both `archipelago`, and samples 2 and 5 are both `sandstone`. The existing preset tiles use 128 px (`THUMB_SIZE = 128`), whereas 32 px is upscaled 4x or more on HiDPI tiles.

**Suggested spec edit:** Pick one and state it.
(a) Cheap option: a 128 px relief in which texels at or below `water.level` are tinted a water colour when `water.enabled`. It is drawn on the sky preset's `SKY_PRESETS[id].swatch` with the material's `MATERIALS[id].swatch` as a small sphere badge. The pixels come from a pure `sampleThumbnailPixels(scene, size): Uint8ClampedArray` in src/app, unit-tested in Node.
(b) Best for judges: a 320x180 still per sample, rendered by a script (Playwright, like scripts/smoke.mjs) from `index.html#scene=<encodeScene(sample)>` and committed under public/samples/<id>.webp. These are same-origin assets, outside the 400 kB JS budget, at ~10-20 kB each, and an e2e check confirms each file loads.
Update R5.1 and R5.2 to match.

**Verifier:** Confirmed. reliefThumbnail tints by height only (the TINT stops in thumbnail.ts) and takes no water, sky or material input. Samples 3 and 6 are both archipelago, and the sample thumbnails would look identical in style to the Terrain panel's preset tiles (same function, smaller). At 32 px against the existing 128 px THUMB_SIZE, the tiles would be blurry upscales. The R5 user story's goal of choosing by look is not met. The severity is borderline (the feature still works, with names and descriptions), but the thumbnails are the feature's main visual, so major is acceptable. Option (a) is cheap and unit-testable in Node.

## SG-10 (major)

**Where:** design.md Data Models (the six-row table and descriptions); tasks.md 1.1, 7.1

**Issue:** The sample values were never rendered, and no task renders them before release. Rendered in the real app, two of the six read poorly, and the first contradicts its description while nearly duplicating the default scene.

**Evidence:** look.md: "Any change to `DEFAULT_SCENE`, the sky presets or the materials should be checked with a smoke-test screenshot of the app before it lands." The spec's only visual check is task 7.1 "On the deployed site". I rendered each design row with `node scripts/smoke.mjs --page "index.html#scene=<payload>"` at 1440x900 (shots/spec-review/s1-spires.png ... s6-moonstone.png):
- Tundra Storm (haze 0.72): an almost uniform grey frame with the canyon as a faint block.
- Crimson Dunes (pitch 6, dist 2.0): the dune field is a dim, low-contrast smear.
- Spires at Dawn: the sun at az 68 against camera yaw 220 is 28° off the view axis and inside the frame. The peaks are backlit silhouettes, contradicting "Snow-capped peaks catch the first light". Its peaks/clear/alpine, water 0.19, pitch 8, dist 2.4, fov 42 nearly repeat DEFAULT_SCENE (peaks/clear/alpine, 0.2, 7, 2.2, 42).
Rust Plateau, Obsidian Shore and Moonstone Archipelago read well.

**Suggested spec edit:** Add task 1.0 (look-dev). For each sample, smoke-render `index.html#scene=<encodeScene(sample.scene)>` at 1440x900 plus one 1280x720 final, saved as shots/gallery-<id>.png. Retune until each reads at tile size, and make descriptions match the lighting. Front-lit means the sun azimuth is within about ±60° of the camera yaw (types.ts: `sun.azimuth === camera.yaw` puts the sun behind the camera).
Suggested starting retunes:
- Tundra Storm: haze ≤ 0.45 (the storm preset's suggested value), pitch about 20.
- Crimson Dunes: `PRESET_VIEWS.dunes` (pitch 8, distance 1.9) with haze ≤ 0.15, or water on at 0.08 for lagoons.
- Spires at Dawn: make it clearly unlike DEFAULT_SCENE (another sky or preset), with the sun behind or beside the camera.
Update the table from the retuned values.

**Verifier:** Confirmed with the shots. s4-tundra.png is a low-contrast grey frame with a hazy block (haze 0.72 against the storm preset's suggested 0.45 at presets.ts:157). s5-dunes.png is a dim red low-contrast dune smear (pitch 6 / dist 2.0 against PRESET_VIEWS.dunes 8 / 1.9). s1-spires.png has the sun inside the frame (script: sunOffViewDeg 28, sunInFrame true), so the peaks are backlit, which contradicts 'catch the first light'. It is also peaks/clear/alpine, water 0.19, pitch 8, dist 2.4, fov 42, nearly the DEFAULT_SCENE look. 'Almost uniform grey' slightly overstates Tundra, but the point stands. The spec has no look-dev step before task 7.1, and look.md asks for smoke screenshots of look-affecting content.

## SG-11 (major)

**Where:** design.md Data Models ('Shape of one sample entry', `scene: Scene`); requirements.md R1.1, R5.2

**Issue:** Hand-written Scene literals will break once the already-specced objects, atmosphere or terrain-shaping features land: typecheck fails and the R1.1 equality test fails. The thumbnail recipe would also ignore terrain shaping.

**Evidence:** objects/design.md: `objects: SceneObject[];   // NEW — normalizeScene fills [] when absent` (a required field). atmosphere/design.md: `export interface SkyState { ... atmosphere: AtmosphereState; }`. terrain-shaping/design.md: "`normalizeScene` always writes a full `TerrainShapeState`". The gallery design has `scene: { v: 1, terrain: { seed: 7421, preset: 'peaks', strokes: [] }, sky: {...}, material, water, camera }`, and R1.1 says "`normalizeScene` ... SHALL return a scene that deep-equals `s`". R5.2 uses `generateBase(sample.scene.terrain.seed, sample.scene.terrain.preset)`, which ignores `terrain.shape`. None of the three other specs mentions samples.

**Suggested spec edit:** Author samples as partials and build them with normalization: `SAMPLE_SCENES = SPECS.map(s => deepFreeze({ ...s, scene: normalizeScene(s.scene) }))`, exporting `deepFreeze` from src/scene/defaults.ts. Replace R1.1 with: "Every authored leaf value survives normalizeScene unchanged (no clamping or snapping), and each built scene is a fixed point of normalizeScene." Make thumbnails use `buildHeightmap(sample.scene.terrain)`. Add a note: whichever of objects, atmosphere or terrain-shaping lands after the gallery shows its feature in at least one sample (for example fog in Tundra Storm, clouds over Rust Plateau) and re-runs src/scene/samples.test.ts.

**Verifier:** Confirmed. objects/design.md:51 adds a required `objects: SceneObject[]` to Scene. atmosphere/design.md:49 adds a required `atmosphere: AtmosphereState` to SkyState. terrain-shaping/design.md:254 says normalizeScene always writes a full shape, and line 298 changes generateBase to take shape. Hand-written Scene literals in samples.ts would then fail typecheck (objects, atmosphere), R1.1's normalizeScene deep-equality would fail (shape added), and R5.2's two-argument generateBase would ignore shape. Building samples through normalizeScene, testing on authored leaf values, and using buildHeightmap(terrain) is the right fix. deepFreeze is currently module-private in defaults.ts, so exporting it is a needed edit, as suggested.

## SG-12 (minor)

**Where:** requirements.md R4; design.md Architecture (GalleryPanel) and ScenesButton; tasks.md 4.2

**Issue:** Behaviour, accessibility and look of the panel are unspecified: Escape, focus, ARIA, its icon at narrow widths and where it sits. The diagram's GalleryPanel component also does not exist in the interfaces or tasks.

**Evidence:** In App.tsx, Escape is handled as `escape: () => { if (linkFallback) setLinkFallback(null); else engine.backToEdit(); }`, so with the panel open, Escape would cancel a render instead. The app-shell requirements say "make every control reachable by keyboard with a visible focus ring". studio.css `@media (max-width: 420px)` visually hides `.topbar__actions .gel--pill .gel__label`, which leaves a label-only Scenes pill empty, and icons.tsx has no gallery glyph. look.md says "no card grids". R4.5 ("not block the top-bar controls or prevent camera interaction with the viewport") cannot hold for an unplaced drop-down. The mermaid diagram has `GP["GalleryPanel\noverlay opened by ScenesButton"]`, but task 4.2 folds the panel into ScenesButton.

**Suggested spec edit:** Add R4.6 to R4.9:
- Escape closes the panel before any other Escape action and returns focus to Scenes. A click outside closes it.
- Scenes is a `GelButton` with `testId="scenes-button"`, `aria-expanded` and `aria-controls`, a new Cairn-drawn icon in icons.tsx, and a `hint`.
- The panel is a bevelled slab anchored under the button, over the right rack and not over the frame rect. Tiles are styled like the terrain preset tiles, with no white card grid. Each tile is a button named after its sample, with the description as its hint.
Either add src/ui/GalleryPanel.tsx to the interfaces and tasks, or remove it from the diagram.

**Verifier:** Confirmed. App.tsx's escape handler (lines 177-180) knows only linkFallback and backToEdit, so Escape would not close the panel. icons.tsx has no gallery glyph. studio.css:1856-1863 visually hides .gel__label for pills at max-width 420px, which leaves a label-only pill blank. The mermaid diagram's GalleryPanel has no interface or task, since 4.2 folds it into ScenesButton. GelButton already supports testId and hint but sets only aria-pressed, so aria-expanded would need adding. These are real behaviour and accessibility gaps. Minor is right.

## SG-13 (minor)

**Where:** requirements.md R3.1

**Issue:** A first-time visitor who arrives on a shared link (for example a judge following the README or Devpost link) gets a strip inviting them to replace the scene they were sent.

**Evidence:** R3.1 shows the strip whenever the `cairn.gallery.dismissed` key is missing. `initialScene()` in store.ts opens `#scene=` links. product.md: "Nothing on the path asks a question"; the judge path starts from a link.

**Suggested spec edit:** Add R3.8: "IF the page opened on a #scene= link (`readSceneLink().status !== 'none'` at boot) THE SYSTEM SHALL not show the strip in that session and SHALL not write the dismissed key." Add an e2e check in linkChecks that a page opened on `shared.link` has no `gallery-strip`.

**Verifier:** Confirmed. R3.1 keys only on the localStorage flag, and initialScene() opens #scene= links, so a first-time visitor on a shared link (the judge path) gets a strip inviting them to swap the scene they were sent. A strip is not a modal or a question, so this is a UX and edge-case gap rather than a breakage. Minor is right. readSceneLink exists (store.ts imports it), so the suggested R3.8 is implementable.

## SG-14 (minor)

**Where:** requirements.md R2

**Issue:** After a sample opens, nothing names it: the top-bar readout shows the preset names, and sculpted work is replaced without a word.

**Evidence:** src/ui/Studio.tsx `sceneTitle` returns `${terrain} · ${sky}`. The smoke shot of Spires at Dawn (shots/spec-review/s1-spires.png) shows "PEAKS · CLEAR" in the top bar.

**Suggested spec edit:** Add R2.6: "WHEN a sample opens THE SYSTEM SHALL show a toast 'Opened <name>. Ctrl Z returns to your scene.' (`showToast`) and show the sample's name in the top-bar readout until the next edit." App keeps `openedSampleId` and clears it when the scene, compared without the camera via `scenesEqual`, no longer matches the sample.

**Verifier:** Partly an enhancement, but it rests on a real gap. sceneTitle (Studio.tsx:41-45) shows 'PEAKS · CLEAR' after opening Spires at Dawn (visible in s1-spires.png), and opening a sample replaces sculpted work with no confirmation except via undo. A toast with an undo hint is cheap with showToast. One caveat for the spec edit: scenesEqual compares cameras, so a 'without the camera' comparison needs the onlyCameraDiffers pattern (store.ts:94-96), not plain scenesEqual.

## SG-15 (minor)

**Where:** tasks.md 1.2, 2.x, 3.2, 5.2, 7.1, wave JSON; design.md Error Handling and Testing Strategy

**Issue:** Task hygiene: some tasks are vague or unverifiable, several design rows are wrong, design and tasks disagree in places, and steering-doc updates are missing.

**Evidence:** - Task 1.2: "running `normalizeScene` over each entry during the module's own type-time construction (or leave this to the test)".
- Wave 1 runs 2.1 (which creates samples.test.ts) in parallel with 3.2 (which appends to it).
- Task 2.2 is called a "property test" but runs over six fixed entries.
- Error table: "`setScene` called while a final render is in progress | The existing store handles this". In fact Engine.onStore runs `if (this.status.phase !== 'idle') this.backToEdit();`.
- Task 5.2 writes the dismissed key on every open, while the design writes it "on dismissal or on opening any sample from the strip".
- No task adds samples.test.ts to tech.md "Where tests live" or to structure.md, which says "`npm test` runs 18 files (175 tests on Nov 28)".
- Task 7.1 is "On the deployed site", which needs a push to main.

**Suggested spec edit:** Delete 1.2. Merge 2.1-2.3 into one task that creates src/scene/samples.test.ts, with test names such as 'P1: every sample survives the link round-trip'. Put thumbnail tests after it in their own file (see SG-1). Fix the two error-table rows (engine, not store, cancels the render; there is no transparent fallback). Align 5.2 with the design. Add a final docs task: add the new test files to the steering tables, update the test and e2e counts, and run `node scripts/readme-features.mjs`. Change 7.1 to `npm run build && npm run preview` with per-sample screenshots, and do the deployed-site check after the user pushes.

**Verifier:** Each item checks out:
- Task 1.2 says '(or leave this to the test)'.
- Wave 1 runs 2.1 (creates samples.test.ts) in parallel with 3.2 (appends to it).
- Task 2.2 is labelled a property test but runs over six fixed entries.
- The error-table row credits the store, but engine.ts:381 `if (this.status.phase !== 'idle') this.backToEdit();` in onStore does the cancel.
- Task 5.2 writes the dismissed key on every open, while design.md:173 says only on dismissal or an open from the strip.
- structure.md:91 has '18 files (175 tests)' and the tech.md test table needs the new file.
- Task 7.1 depends on a push to main.
All are small hygiene fixes.

## SG-16 (minor)

**Where:** requirements.md Introduction, R1.5

**Issue:** The originality criterion cannot be tested and no task performs it. Separately, the Introduction is copied verbatim into the public README as if the gallery had already shipped.

**Evidence:** R1.5: "WHEN `src/scene/samples.ts` is audited THE SYSTEM SHALL contain only original content". Only task 1.1 lists R1.5, and it does no audit. README.md:153-164 already has a "### Sample gallery" feature section repeating "This spec covers the PRD stretch goal ... It tests the property that ...", generated by scripts/readme-features.mjs from requirements.md, while product.md says "There is no sample gallery".

**Suggested spec edit:** Make R1.5 a checklist step in the look-dev or verification task: names, descriptions and seeds are written or chosen for Cairn, and each has a recorded look-dev shot. Nothing is taken from the original program's bundled scenes, and its name appears nowhere in samples.ts or in test names. Reword the Introduction as product copy (what the user gets), not spec-speak. Also add a task, or a readme-features rule, so the README marks the gallery as planned until its tasks are ticked.

**Verifier:** Confirmed. R1.5 ('WHEN samples.ts is audited ... SHALL contain only original content') is not machine-testable, and no task performs an audit. README.md:153-164 already lists 'Sample gallery' with the spec-speak intro ('This spec covers ... It tests the property ...'), while product.md says there is no sample gallery. The README problem is generator-wide: atmosphere and objects are listed the same way by scripts/readme-features.mjs. The 'planned' marking therefore belongs in that script, not only in this spec. Minor.

