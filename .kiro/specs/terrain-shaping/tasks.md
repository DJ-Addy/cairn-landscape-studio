# Implementation Plan: Terrain shaping

## Overview

Eleven task groups take the feature from nothing to shipped. Every task leaves the app typechecking (`npm run typecheck`), `npm test` green and the studio working, and names the test or check that proves it. Task 1 pins today's terrain before generation is touched. Tasks 2 to 9 ship Roughness and Terraces end to end: scene model and links, the shape pass and its budget, the caches, the engine, the app rules, the Shape page, real-GPU checks and docs. Task 10 adds Erosion on its own. Task 11 refreshes the sample gallery if it exists.

## Order and cut lines

- This spec is implemented last of the four parity specs (after atmosphere, objects and sample-gallery) and is the first cut if time runs out (`docs/reviews/spec-review/decisions.md`, decision 1). The PRD feature freeze is the end of Dec 1.
- No control is shown before task 7.2, so every deploy before it looks exactly like today (links with a shape cannot be made yet, and the hints mention Shape only once the Shape page exists).
- **Cut line A, after task 9:** Roughness and Terraces are shipped, tested on the real GPU and documented. Stopping here leaves a complete feature with no dead control; `terrain.shape.erosion` stays in the model at 0 and no slider shows it.
- **Task 10 (Erosion)** starts only once cut line A is reached. It is dropped, with its slider never shown, if `finishBase` at every maximum measures over 30 ms on the dev machine or if it is not verified by the freeze.
- **Task 11** runs only if the sample gallery shipped.

## Task Dependency Graph

```json
{
  "waves": [
    {"id": 0, "tasks": ["1.1"]},
    {"id": 1, "tasks": ["2.1"]},
    {"id": 2, "tasks": ["2.2"]},
    {"id": 3, "tasks": ["3.1"]},
    {"id": 4, "tasks": ["3.2"]},
    {"id": 5, "tasks": ["3.3"]},
    {"id": 6, "tasks": ["4.1"]},
    {"id": 7, "tasks": ["4.2", "4.3", "4.4"]},
    {"id": 8, "tasks": ["5.1"]},
    {"id": 9, "tasks": ["6.1"]},
    {"id": 10, "tasks": ["7.1"]},
    {"id": 11, "tasks": ["7.2"]},
    {"id": 12, "tasks": ["8.1"]},
    {"id": 13, "tasks": ["9.1"]},
    {"id": 14, "tasks": ["10.1"]},
    {"id": 15, "tasks": ["10.2"]},
    {"id": 16, "tasks": ["10.3"]},
    {"id": 17, "tasks": ["10.4"]},
    {"id": 18, "tasks": ["11.1"]}
  ]
}
```

Wave 7 is the only parallel wave: 4.2, 4.3 and 4.4 touch different files (`terrainSync.ts` and `sculptSync.test.ts`; `thumbnails.ts`, `appLogic.test.ts` and the gallery's `gallery.ts` and `gallery.test.ts`; `renderTest.ts`) and need only 3.2 and 4.1.

## Tasks

Tick a task only when its code is in and its tests or checks pass.

- [ ] 1. Pin today's terrain
  - [ ] 1.1 In `src/terrain/generate.test.ts`, add a `terrainChecksum(h: Float32Array): string` helper (FNV-1a 32-bit over the little-endian bytes of the array, as 8 hex digits) and the test `'P6: generateBase is pinned for every preset at seeds 1234 and 918273645'`, with the values captured from the current code before `generate.ts` changes. Captured with the design's prototype on Nov 28 and again on Nov 29, to cross-check: peaks@1234 `b9fb2de9`, mesa@1234 `e71b1c15`, dunes@1234 `c641268e`, archipelago@1234 `69b6b189`, canyon@1234 `7e290370`, peaks@918273645 `12f025bf`, mesa@918273645 `166ca139`, dunes@918273645 `f58820de`, archipelago@918273645 `f5bfe83b`, canyon@918273645 `b360bafe`. If the code gives different values, pin what the code gives and note it here.
    - _Requirements: 7.3_
    - _Test: `npx vitest run src/terrain` (the new test passes on unchanged code)_

- [ ] 2. Scene model and links (no behaviour change yet)
  - [ ] 2.1 Add `TerrainShapeState` and the required `shape` field (last) to `TerrainState` in `src/scene/types.ts`; the eight `SHAPE_*` range constants to `src/scene/constants.ts`; `DEFAULT_SHAPE` (`{ roughness: 1, erosion: 0, terraces: 0, terraceStrength: 1 }`, `deepFreeze`d) to `src/scene/defaults.ts` and `shape: DEFAULT_SHAPE` to `DEFAULT_SCENE.terrain`; exported `normalizeShape` and `isDefaultShape` to `src/scene/validate.ts`, with `normalizeTerrain` returning `shape` last; restructure `linkJson` in `src/scene/serialize.ts` so each block is omitted on its own (design.md §Scene model), leaving `terrain.shape` out when `isDefaultShape`. In the same task, update every literal the required field breaks: `src/app/App.tsx` `onRandomize` (`terrain: { ...s.terrain, seed: randomSeed(), strokes: [] }`), `src/app/presetViews.ts` `withTerrainPreset` (`shape: DEFAULT_SHAPE`), `src/render/renderTest.ts` `sceneFrom` (`shape: DEFAULT_SHAPE`), `src/app/sculptSync.test.ts` (`BASE` and the seed-99 literal), `src/terrain/heightfield.test.ts` (both literals), `src/scene/validate.test.ts` (the `buildHeightmap` warm-up literal), `src/app/appLogic.test.ts` (the Dunes `terrain` expectation), `GOLDEN_SCENE.terrain` in `src/scene/serialize.test.ts`, and any other `TerrainState` literal `npm run typecheck` reports (objects or gallery code). Every payload string in `PRE_ATMOSPHERE_PAYLOADS` stays unchanged. Generation still ignores the shape.
    - _Requirements: 8.1, 8.2, 8.3_
    - _Test: `npm run typecheck`; `npm test` (every existing test passes, including `'still opens links made with the frozen link format'`, `AtmLinkOmitAtDefaults`, `AtmLinkRoundTrip (P1)` and the 64- and 200-character link limits)_
  - [ ] 2.2 Extend `src/scene/scene.arb.ts`: `rawShape` in `arbRawScene`'s terrain record (each field `loose(fc.oneof(nearDouble(lo − 1, hi + 1), anyDouble))`, `-0` reachable through `wildValue`), `plausibleShape` in `plausibleRawScene` (absent, `DEFAULT_SHAPE`, or four plausible values each sometimes at its default, like `plausibleAtmosphere`), and `sceneProblems` checks (terrain keys exactly `preset,seed,shape,strokes`; shape keys exactly `erosion,roughness,terraceStrength,terraces`; ranges; 0.01 grid; `terraces` an integer; no `-0`). Add examples to `src/scene/validate.test.ts`: missing or partial shape filled from `DEFAULT_SHAPE`; out-of-range and NaN values clamped or defaulted; `terraces: -0` gives `0`; `terraces: 6.6` gives `7`; normalizing twice changes nothing; the normalized shape does not alias `DEFAULT_SHAPE`; terrain keys in `'drops unknown extra keys'`. Add to `src/scene/serialize.test.ts`: `'P1: a default shape stays out of the link whatever the atmosphere holds'` (the foggy scene with and without a shape: the shape key appears only when set) and `'P1: a shaped scene round-trips in a short link'` (the default scene with shape `{ roughness: 1.35, erosion: 0.6, terraces: 7, terraceStrength: 0.8 }` round-trips exactly and encodes in at most 128 characters; measured 116).
    - _Requirements: 8.2, 8.3, 8.4, 8.5_
    - _Test: `npx vitest run src/scene` (P1, idempotence and never-throws properties now generate shapes)_

- [ ] 3. The shape pass: Roughness and Terraces
  - [ ] 3.1 Split `src/terrain/generate.ts` into `generateUnshaped(seed, preset): UnshapedBase` (recipe, normalization to [0, 1], border mask, `flat` flag) and `finishBase(base, shape): Float32Array` (copy of the field, mask, peak, relief, `limitSlope`, clamp), with `generateBase(seed, preset, shape = DEFAULT_SHAPE)` returning `finishBase(generateUnshaped(seed, preset), shape)`; `finishBase` does not call any shape code yet. Export the new names from `src/terrain/index.ts`. This is a pure refactor.
    - _Requirements: 7.3_
    - _Test: `npx vitest run src/terrain` (the 1.1 pins and every existing generator test unchanged)_
  - [ ] 3.2 Create `src/terrain/shape.ts` (pure, header comment) with `ROUGHNESS_BLUR_RADIUS`, `ROUGHNESS_BLUR_PASSES`, `TERRACE_RISER`, `boxBlur`, `applyShape(h, n, shape)` doing the roughness and terrace steps exactly as design.md §Roughness and §Terraces (erosion not yet: a non-zero `erosion` is ignored until task 10), `shapesEqual`, `shapeKey` and `isNeutralShape`. Rename the private `terrace` helper in `src/terrain/presets.ts` to the exported `terraceValue` (Canyon keeps calling it). Make `finishBase` call `applyShape(copy, HEIGHTMAP_SIZE, shape)` before the mask. Export the new names from `src/terrain/index.ts`.
    - _Requirements: 1.2, 1.3, 2.4, 2.5, 2.6, 7.2, 7.4, 7.5_
    - _Test: `npx vitest run src/terrain` (the 1.1 pins still hold, so the neutral path and Canyon are unchanged); `npm run typecheck`_
  - [ ] 3.3 Write `src/terrain/shape.test.ts`: `'P6: a neutral shape leaves any field untouched'` and `'P6: any in-range shape keeps a field finite and in [0, 1]'` (64 × 64 fields, fast-check, `numRuns: 50`); determinism on copies; roughness character (R1.3, R1.4: detail = mean |h − boxBlur(h, 256, 4, 2)| over texels 16 to 239 of `generateBase` at seed 1234; landform shift with a radius-8 two-pass blur); terrace character (R2.7 at seeds 1234 and 7 for terraces 2 to 12; R2.8 for Dunes at 6 steps). Extend `src/terrain/generate.test.ts`: the 1.1 pins also for `generateBase(s, p, DEFAULT_SHAPE)`; `'P2: same seed, preset and shape give the same heightmap'` (`numRuns: 8`); the range/relief and border properties rerun with an arbitrary on-grid shape (`numRuns: 8` each; for Dunes the shaped relief check is 0 < highest ≤ relief, R7.5); `'shapes every preset within budget at maximum (fastest of seven)'`, logging `finishBase` and `generateBase` at roughness 2, erosion 1, terraces 12, Flatten 1 and failing past 60 ms and 150 ms. Record the logged numbers in this task's note and the suite time.
    - _Requirements: 1.3, 1.4, 2.7, 2.8, 7.1, 7.3, 7.4, 7.5, 9.1, 9.2, 9.3, 9.5_
    - _Test: `npx vitest run src/terrain`; `npm test` (record the wall time; keep it near 20 s by lowering `numRuns` if needed)_

- [ ] 4. Caches, sync and the look-dev page
  - [ ] 4.1 Replace the single base memo in `src/terrain/heightfield.ts` with the two memos in design.md §Caches (`lastUnshaped` by seed and preset, `lastShaped` by seed, preset and `shapesEqual` shape), so `buildHeightmap` uses `terrain.shape`. Keep the sample gallery's `BuildOptions.remember` and `__rememberedBaseKey()` if they exist: `remember: false` reads either memo but replaces neither, `__rememberedBaseKey()` still reports the unshaped memo as `seed:preset`, and a new `__rememberedShapedKey()` reports `seed:preset:<shapeKey>` or null. Add to `src/terrain/heightfield.test.ts`: `'buildHeightmap follows a shape change after a cached build'` (build with the default shape, then the same seed and preset with terraces 6: the result equals `generateBase(seed, preset, shape)` with the strokes replayed, and differs from the first build) and, if `remember` exists, `'remember: false leaves both memos in place'`.
    - _Requirements: 6.3, 6.4_
    - _Test: `npx vitest run src/terrain` (the gallery's existing remember test, if any, still passes)_
  - [ ] 4.2 In `src/app/terrainSync.ts`, add `shapesEqual(next.shape, prev.shape)` to the first condition of `sync` and export `onlyShapeChanged(a, b)`. Add to `src/app/sculptSync.test.ts`: `'rebuilds on a shape-only change, to the shaped heightmap'` (with the default `buildHeightmap`: `sync` returns true and `heights` equals `buildHeightmap(next)`, element for element), `'still skips the rebuild for the stroke it just drew under a shape'`, and `onlyShapeChanged` true and false cases (shape only; shape and strokes; seed).
    - _Requirements: 5.2, 6.4_
    - _Test: `npx vitest run src/app/sculptSync.test.ts`_
  - [ ] 4.3 In `src/app/thumbnails.ts`, key the preset-tile cache with an exported `thumbKey(seed, preset, shape)` (using `shapeKey`), generate with `generateBase(seed, preset, shape)`, and keep `usePresetThumbnails(seed, enabled)` asking for `DEFAULT_SHAPE` (tiles show what a pick produces). If the gallery shipped, add the exported `stillKey(sample)` to `src/app/gallery.ts` and key `src/app/sampleThumbnails.ts`'s still cache with it. Add to `src/app/appLogic.test.ts`: `thumbKey` differs when only the shape differs and is equal for equal shapes; to `src/app/gallery.test.ts` (if present): `stillKey` differs when only the sample's shape differs. Afterwards `grep -rn "generateBase(\|buildHeightmap(" src --include=*.ts --include=*.tsx` shows no non-test caller outside `src/terrain` that drops the shape: `thumbnails.ts` passes one, and the gallery calls `buildHeightmap(sample.scene.terrain, ...)`, which carries it.
    - _Requirements: 6.5_
    - _Test: `npx vitest run src/app`; the grep above_
  - [ ] 4.4 In `src/render/renderTest.ts`, add `shapeFrom(o)` with hash keys `rough`, `erosion`, `terraces` and `tstr` (built like `atmosphereFrom`, through `normalizeScene`), use it in `sceneFrom`, and list the keys in the header comment.
    - _Requirements: 7.5, 9.3, 9.6_
    - _Test: `node scripts/smoke.mjs --page "render-test.html#preset=mesa&terraces=6" --out shots/ts-mesa-terraces.png` and `--page "render-test.html#preset=peaks&rough=2" --out shots/ts-peaks-rough.png`: ok, no console errors; open both PNGs and confirm benches on the mesa and sharper detail on the peaks against `render-test.html#preset=peaks`; `--page "render-test.html#bench&preset=peaks&rough=2&terraces=12" --eval "window.__cairn.stats"` against `"render-test.html#bench&preset=peaks"`: `msPerFrame` under 33 and `heightmapMs` of both, noted here_

- [ ] 5. Engine: one rebuild per frame for shape changes
  - [ ] 5.1 In `src/app/engine.ts`, add `terrainPending` and `syncTerrain()` (today's rebuild block from `onStore`); in `onStore`, defer a change where `onlyShapeChanged(prev.terrain, next.terrain)` and sync any other terrain change at once; in `frame()`, call `syncTerrain()` right after `applyPendingCamera()` when pending; flush first in `startRender()`, `onPointerDown` (after the `interactive()` check) and `heightChecksum()`.
    - _Requirements: 5.2, 5.4_
    - _Test: `npm run typecheck`; `npm test`; `npm run e2e` (every existing check passes, including sculpt, undo/redo and `'the reopened link rebuilds the same heightmap'`); `node scripts/smoke.mjs --page index.html --out shots/ts-engine.png --eval "window.__cairn.heights()"`: ok, no console errors, open the PNG_

- [ ] 6. App rules: what edits do to the shape
  - [ ] 6.1 In `src/app/presetViews.ts`, add `withShape(s, patch)` (`patch: Partial<TerrainShapeState>`, through `normalizeShape`; the same scene when nothing changes) and `withRandomSeed(s, seed)` (new seed, strokes cleared, shape and every other block kept); switch `App.tsx` `onRandomize` to `updateScene((s) => withRandomSeed(s, randomSeed()))`. Add to `src/app/appLogic.test.ts`: `withTerrainPreset` resets a non-default shape for every preset; `withRandomSeed` keeps the shape and clears strokes; `withShape` snaps `{ roughness: 0.123 }` to 0.12, clamps `{ roughness: 3 }` to 2, rounds `{ terraces: 6.4 }` to 6, keeps the fields the patch leaves out, and returns the same scene for an unchanged value. No hint text changes here (task 7.2).
    - _Requirements: 6.1, 6.2, 8.2_
    - _Test: `npx vitest run src/app`; `npm run typecheck`_

- [ ] 7. The Shape page (Roughness, Terraces, Flatten)
  - [ ] 7.1 In `src/ui/types.ts`, add `TerrainModel.shape`, `ShapePatch` (`Partial<TerrainShapeState>`) and `StudioActions.onShape(patch)`, and add "shape" to `onSliderCommit`'s doc comment; in `src/ui/format.ts`, add `formatMultiplier` ("×1.00") and `formatCount` ("Off" for 0, else the number); in `src/app/App.tsx`, add `shape: terrain.shape` (and `terrain.shape` in the dependencies) to `terrainModel`, `shapeCoalesceKey(patch)` beside `atmosphereKey`, and the `onShape` action (`updateScene((s) => withShape(s, patch), { coalesceKey: shapeCoalesceKey(patch) })`); in the same task update `src/ui/lab/mockData.ts` (`shape` on the mock terrain) and `src/ui/lab/UiLab.tsx` (an `onShape` that patches the mock). Add formatter cases to `src/ui/domeMath.test.ts` (`formatMultiplier(1)` is "×1.00", `formatMultiplier(0.5)` "×0.50"; `formatCount(0)` "Off", `formatCount(6)` "6").
    - _Requirements: 1.1, 2.1, 2.2, 5.1_
    - _Test: `npm run typecheck`; `npx vitest run src/ui src/app`_
  - [ ] 7.2 Make `src/ui/SculptPanel.tsx` render `PagedSlab` (from `src/ui/controls.tsx`, added by the atmosphere feature) with two `SlabPage<SculptPage>` entries, Brush (today's sockets and sliders, unchanged) and Shape, testids `sculpt-tab-brush` and `sculpt-tab-shape`; the switch replaces the stroke count and "1–4" keycap in the head, and the Brush tab's hint carries the stroke count. Add `initialPage?: SculptPage` (default `'brush'`, like `SkyPanel`), and set the page back to Brush whenever `model.tool` changes. The Shape page holds Roughness and a `.slider-pair` row of Terraces and Flatten (Flatten disabled at Terraces Off), with no icons, `useCallback` change handlers over `onShape`, and the props, testids, formats and hints in design.md §Interface, each `onCommit` the passed `onShapeCommit`. Pass `shape`, `onShape` and `onSliderCommit` from `src/ui/Studio.tsx`. Add `.slider-pair` (two columns, 8 px gap, readout without `min-width`) to `src/ui/styles/controls.css`. Show the Shape page in `src/ui/lab/UiLab.tsx` (`initialPage="shape"` on a second Sculpt panel, or however the lab shows the Air page). Now that the Shape page exists, change the texts: `src/ui/TerrainPanel.tsx` tile fallback "Starts afresh at this seed, Shape reset." and Randomize "Randomize: roll a new seed for the current preset. Clears sculpting, keeps Shape; Undo brings it back."; the Dunes note in `PRESET_LOOKS` "Starts afresh in Sandstone, water off, Shape reset."
    - _Requirements: 1.1, 2.1, 2.2, 2.3, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.8, 5.1, 6.1, 6.2_
    - _Test: `npm run typecheck`; `node scripts/smoke.mjs --page index.html --out shots/ts-shape-1093x551.png --width 1093 --height 551 --eval "document.querySelector('[data-testid=sculpt-tab-shape]').click(), [...document.querySelectorAll('.rack')].map((r) => r.scrollTop)"` and the same at 1280 x 630: ok, rack scroll 0; open both PNGs and check the switch, labels and readouts fit without overlap; the same smoke at 700 x 900 with `--eval "document.querySelector('[data-testid=shape-roughness]').getBoundingClientRect().height"` (non-zero: both pages show in the stacked editor); `node scripts/smoke.mjs --page ui-lab.html --out shots/ts-ui-lab.png`: ok, open it_

- [ ] 8. Real-GPU checks for the shipped subset
  - [ ] 8.1 Extend `scripts/e2e.mjs` (header comment too) with a `shapeChecks(browser, base)` section beside the atmosphere's, using its `sliderKey` and `sliderClick` helpers where they fit: (a) open the Shape page, drag `shape-roughness`: `heights()` changes, `terrain.shape.roughness` is above 1 and the camera is unchanged; one Undo restores the previous `heights()` and shape exactly, Redo returns them; (b) set Roughness 1.4 and Terraces 6, sculpt one raise stroke, copy the link, open it in a new page of the same context: it reaches `__cairn.ready` within 3 s (record the time in `metrics`) and has the same `heights()`; (c) note `heights()` of Mesa, shape it, pick Canyon then Mesa: the shape is `DEFAULT_SHAPE` and `heights()` equals the noted value; (d) with a shape set, Randomize changes the seed, keeps the shape and clears the strokes; (e) stream mouse moves along `shape-roughness`'s track for 2 s through CDP, as the orbit check does: preview frames per second at least 30 (record it); (f) Flatten is disabled while Terraces is Off and enabled at 1; (g) with the Shape page open, press `2`: the Brush page shows and `tool-raise` is pressed; (h) an 844 x 390 touch page opened on the (b) link shows the phone viewer, no `shape-*` control, and the same `heights()`. Extend the atmosphere's `rackPageChecks` (its `pages` table and `probeLayout` with `CORE_IDS`; if it is not there, a loop of the same shape in `layoutChecks`): add the pages `['sculpt-tab-brush', ['tool-raise', 'brush-size', 'brush-strength']]` and `['sculpt-tab-shape', ['shape-roughness', 'shape-terraces', 'shape-terrace-strength']]` and the size 1440 x 900, so at 1280 x 900, 1280 x 720, 1280 x 630, 1280 x 541, 1093 x 551 and 1440 x 900 every listed control, both switches and `water-level` are 'ok' with no rack overflow; add to the same probe that the Sculpt slab is the same height on both pages (within 1 px) and that in every Shape slider the label ends left of its readout; add `shape-roughness`, `shape-terraces` and `shape-terrace-strength` to the 700 x 900 reach list (no switch to press there: the stacked editor shows both pages and hides the switch).
    - _Requirements: 2.3, 4.4, 4.5, 4.6, 4.7, 5.1, 5.2, 5.3, 5.5, 6.1, 6.2, 6.3, 6.4, 8.4, 9.4_
    - _Test: `npm run e2e` (every check passes; record the new check count, the drag frame rate and the shaped link's time to ready in this task's note)_

- [ ] 9. Docs for the shipped subset (cut line A)
  - [ ] 9.1 Update `docs/architecture.md` (the `TerrainState.shape` field, `generateUnshaped`, `finishBase`, `generateBase(seed, preset, shape?)`, `applyShape`, `shapeKey`, the two memos, the shape pass in the pipeline, the engine's per-frame shape rebuild, the `render-test` keys), `.kiro/steering/tech.md` (P2 row reworded to "seed, preset and shape"; a P6 row for `src/terrain/shape.test.ts`; the Terrain generation budget row to "base under 50 ms; shape pass under 30 ms and full generation under 80 ms at maximum" with the 3.3 numbers; "Where tests live" rows for `shape.test.ts` and the new cases in the other files; the e2e check count), `.kiro/steering/structure.md` (`src/terrain/` entry points and layout line, the test-file table) and, if no earlier parity spec has, `.kiro/steering/product.md`'s scope table (a "Terrain shaping | Stretch, cut first" row). Run `node scripts/readme-features.mjs`.
    - _Requirements: 9.1, 9.5_
    - _Test: `node scripts/readme-features.mjs --check` exits 0; `npm test`; `npm run build` (record the gzipped JS size; under 400 kB)_

- [ ] 10. Erosion (last; cut on its own)
  - [ ] 10.1 Add `EROSION_K`, `EROSION_FLOOD_EPSILON` and `erodeField(h, n, amount)` to `src/terrain/shape.ts` exactly as design.md §Erosion, and call it in `applyShape` between roughness and terraces. Add to `src/terrain/shape.test.ts`: erosion 0 is a no-op; R3.4 carving thresholds on `generateUnshaped(1234, p).field` for every preset; R3.5 monotone mean change over 0.1 steps on `finishBase` output. The 3.3 timing test now includes erosion: record its `finishBase` and `generateBase` numbers in design.md §Budgets; if `finishBase` is over 30 ms on the dev machine, stop here and drop Erosion (see Order and cut lines).
    - _Requirements: 3.2, 3.3, 3.4, 3.5, 3.6, 7.1, 7.2, 7.4, 9.2, 9.3_
    - _Test: `npx vitest run src/terrain`; `npm test` (suite time logged)_
  - [ ] 10.2 Add the Erosion row (testid `shape-erosion`) between Roughness and the Terraces row on the Shape page, with the hint and format in design.md §Interface, and change the Shape tab's hint to "Shape: roughness, erosion and terraces for the whole terrain."
    - _Requirements: 3.1, 4.2, 4.5, 4.8, 9.3, 9.6_
    - _Test: `npm run typecheck`; `node scripts/smoke.mjs --page "render-test.html#preset=canyon&erosion=1" --out shots/ts-canyon-erosion.png`: ok, open it and confirm gullies on the canyon plateau against `render-test.html#preset=canyon`; the 7.2 app smoke at 1093 x 551 and 1280 x 630 with `shape-erosion` present: ok, rack scroll 0, PNGs opened; `render-test.html#bench&preset=canyon&rough=2&erosion=1&terraces=12` with `--eval "window.__cairn.stats"`: `msPerFrame` under 33 and `heightmapMs`, noted here_
  - [ ] 10.3 Extend `scripts/e2e.mjs`: a link with Erosion 0.5 and Terraces 6 reopens with the same `heights()`; a link with every Shape control at its maximum reaches `__cairn.ready` within 3 s in a new page of the same context (record the time); streaming mouse moves along `shape-erosion` for 2 s keeps at least 20 preview frames per second (record it); `shape-erosion` joins the layout probes and the 700 x 900 reach list.
    - _Requirements: 3.1, 4.5, 4.6, 5.3, 8.4, 9.4_
    - _Test: `npm run e2e` (record the erosion drag frame rate; if it is under 20 fps, apply the post-erosion memo named in design.md §App wiring before ticking)_
  - [ ] 10.4 Update the Erosion parts of `docs/architecture.md` and `.kiro/steering/tech.md` (shape-pass budget row with the 10.1 numbers, e2e count).
    - _Requirements: 9.2, 9.3_
    - _Test: `node scripts/readme-features.mjs --check` exits 0; `npm test`; `npm run build`_

- [ ] 11. Sample gallery refresh (only if the gallery shipped)
  - [ ] 11.1 In `src/scene/samples.ts`, give one sample Terraces (for example Mesa with 6 terraces at Flatten 0.8) and, if Erosion shipped, one sample Erosion (for example Canyon at 0.6), as overrides on `DEFAULT_SCENE`; their stills pick up the shape through `buildHeightmap` and the `stillKey` cache. Re-measure those samples' final render time against the gallery's own budget (sample-gallery R1.8), since a terraced or eroded scene can cost the ray marcher more steps.
    - _Requirements: 6.4, 6.5_
    - _Test: `npx vitest run src/scene src/app` (every sample still normalizes to itself); `npm run e2e` (the gallery check opens the shaped samples)_

## Notes

- `src/terrain/shape.ts`, `src/terrain/shape.test.ts` and the `src/scene` changes sit under the property-tests hook's `src/terrain` and `src/scene` matchers, so saving them runs `npx vitest run src/terrain` or `src/scene`. No task changes a shader, so the shader-smoke hook never fires for this spec. Saving this spec's `requirements.md` fires the spec-readme hook.
- `LINK_DICTIONARY` and `GOLDEN_PAYLOAD` are never edited. A default shape adds nothing to a link (51 characters for the default scene); a shaped default scene measured 111 to 116 characters.
- The throwaway prototype used for the design's measurements is `shots/terrain-shaping-spec/proto.ts` and `sp.ts` (git-ignored); run with `ER=pf2 KMAX=1.5 npx vite-node shots/terrain-shaping-spec/proto.ts identity|time|rough|terr|erode|border|img`. The Nov 29 re-checks (shaped relief and border bounds, the mask-blend experiment, the Sculpt head and pair widths) are in `shots/terrain-shaping-revise/`.
