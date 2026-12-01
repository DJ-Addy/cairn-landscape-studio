---
inclusion: always
---

# Structure: folders, modules and who owns what

`docs/architecture.md` is the full module contract (world conventions, every public API, the
dev pages, the budgets). This file is the map. When the two disagree, the architecture doc and
the code in `src/scene/` win; fix this file.

## Layout

```text
.
├── .kiro/
│   ├── steering/          product, tech, structure (always), shaders (src/render/** and
│   │                      the CPU mirrors), look (auto), submission (manual)
│   ├── specs/             one spec per feature: requirements.md, design.md, tasks.md
│   │   ├── terrain/       generator, presets, sculpt brush, picking
│   │   ├── sky/           sky presets, sun dome control, haze
│   │   ├── materials/     five materials, height/slope blend, water
│   │   ├── renderer/      shared ray-march shader, live preview, progressive final render
│   │   ├── export/        PNG download, share links
│   │   ├── app-shell/     layout, interaction, history, keyboard, mobile view
│   │   ├── atmosphere/    cloud deck controls, ground fog, the paged Sky & light slab
│   │   ├── objects/       primitive objects: shapes, finishes, the Objects page, selection
│   │   ├── terrain-shaping/  roughness, erosion and terraces: the Sculpt slab's Shape page
│   │   └── sample-gallery/   six ready scenes on the start screen
│   ├── hooks/             shader-smoke, spec-readme, property-tests
│   └── settings/mcp.json  browser automation MCP server (Chrome DevTools)
├── .github/workflows/deploy.yml   test, build and deploy to GitHub Pages
├── docs/
│   ├── architecture.md    module contracts (source of truth with src/scene/*)
│   ├── screenshot.png, render.png   README images (the studio, a 1280 x 720 render)
│   └── kiro-sessions/     saved output of the headless Kiro review sessions in KIRO_LOG.md
├── public/                static files copied as-is (favicon)
├── scripts/
│   ├── smoke.mjs          headless render smoke test on the real GPU
│   ├── e2e.mjs            the core flow and the review fixes through the real interface
│   ├── e2e-image.mjs      PNG decoding and image checks for e2e.mjs
│   ├── image-diff.mjs     compare two PNGs exactly (max channel difference, pixels that differ)
│   └── readme-features.mjs  README feature list from the specs
├── src/
│   ├── scene/             the Scene model: types, constants, math (shared contract),
│   │                      defaults, validate, serialize (share links), store (undo/redo),
│   │                      samples (the gallery's six scenes, overrides on the default)
│   ├── terrain/           presets, generate, shape (roughness, erosion, terraces), brush,
│   │                      heightfield, pick, thumbnail (pure, no DOM)
│   ├── sky/               sky presets (UI swatches + shader parameters)
│   ├── materials/         material definitions, blend.ts (CPU mirror of the GLSL blend)
│   ├── objects/           object shapes, sdf.ts (CPU mirror of objects.glsl, picking), finishes,
│   │                      placement rules, bench scenes (pure, no DOM)
│   ├── render/            CairnRenderer, colour helpers, shaders/ (GLSL)
│   ├── ui/                presentational React components, styles, icons (no renderer imports)
│   ├── app/               wiring: store ↔ renderer ↔ UI, preview loop, keyboard, render jobs,
│   │                      preset framing and looks, water guard, toasts, link notices, URL sync,
│   │                      object edits, object selection and dragging (engine.ts), the sample
│   │                      gallery's rules, thumbnails and dismissed flag
│   ├── export/            PNG download and clipboard helpers
│   └── main.tsx           boot
├── index.html             the app (the only page in the production build)
├── render-test.html       renderer look-dev page (dev only)
├── ui-lab.html            component gallery with mock data (dev only)
├── README.md, LICENSE (MIT), KIRO_LOG.md (daily build log)
└── shots/                 git-ignored screenshots and throwaway scripts
```

## Dependency direction

```text
scene/types, constants, math   ← everyone may import these
terrain, sky, materials        ← pure data and maths; import only scene/* (and render/color)
objects                         ← pure; imports scene/*, terrain/heightfield and render/color
render                          ← imports scene, terrain types, sky, materials, objects; never ui or app
ui                              ← imports scene types and its own view-model types; never render
app, main.tsx, export           ← wire everything together; the only place with side effects
```

- `src/ui` components take props and callbacks. They do not import the renderer, the store or
  the terrain or objects modules; `src/app` maps state into the view-model types in
  `src/ui/types.ts` (the object kinds and finishes arrive as `ObjectsModel` options).
- `src/terrain`, `src/materials/blend.ts` and `src/scene/serialize.ts` are pure and run in
  Node, which is what makes them property-testable.
- The GLSL in `src/render/shaders/` and `src/materials/blend.ts` are two copies of one blend,
  and `objects.glsl` and `src/objects/sdf.ts` two copies of the object shapes: change each pair
  together (see `shaders.md`).

## Module ownership

Each folder has one owner at a time and one spec. Edit another module only through its public
API in `docs/architecture.md`; if that API must change, change the spec's design.md first.

| Folder | Spec | Public entry points |
| --- | --- | --- |
| `src/terrain/` | `terrain` (`terrain-shaping` for `shape.ts`, the `generateUnshaped` / `finishBase` split and the two base memos) | `generateBase`, `generateUnshaped`, `finishBase`, `applyShape`, `erodeField`, `shapesEqual`, `shapeKey`, `applyDab`, `applyStroke`, `dabWork`, `strokeWork`, `buildHeightmap`, `pickTerrain`, `reliefThumbnail`, `TERRAIN_PRESETS` |
| `src/sky/` | `sky`, `atmosphere` (suggested clouds and fog) | `SKY_PRESETS` |
| `src/materials/` | `materials` | `MATERIALS`, `blendWeights` |
| `src/objects/` | `objects` | `OBJECT_SHAPES`, `OBJECT_MATERIALS`, `sdfObject`, `objectOrigin`, `objectBound`, `terrainHeightAt`, `pickObject`, `dropSpot`, `duplicateSpot`, `liftToWater` (and `BENCH_OBJECTS` for render-test and e2e, never the app) |
| `src/render/` | `renderer` | `CairnRenderer` (incl. `getFrameFit`), `RenderJob`, `RenderResult` |
| `src/scene/` | `export` (serialize), `app-shell` (store, defaults), `renderer` (math: `frameFit`, `screenRay`), `atmosphere` (the `sky.atmosphere` block), `objects` (`Scene.objects`, `normalizeObject`, `DEFAULT_OBJECT`), `terrain-shaping` (the `terrain.shape` block, `normalizeShape`, `isDefaultShape`, `DEFAULT_SHAPE`) | `normalizeScene`, `normalizeObject`, `normalizeShape`, `isDefaultAtmosphere`, `isDefaultShape`, `capStrokes`, `encodeScene`, `decodeScene`, `readSceneLink`, `sceneToUrl`, `sceneFromLocation`, `updateScene`, `endCoalesce`, `undo`, `redo`, `listenForSceneLinks`, `DEFAULT_ATMOSPHERE`, `DEFAULT_OBJECT` |
| `src/ui/`, `src/app/`, `src/main.tsx` | `app-shell` (`sample-gallery` for `GalleryStrip`, the Samples button, `gallery.ts`, `sampleThumbnails.ts` and the gallery's flag in `prefs.ts`; `atmosphere` for `SkyPanel`'s Air page, `PagedSlab` and `skySun.ts`'s `withSkyPreset` / `withAtmosphere` / `withFogForTerrain`; `objects` for `ObjectsPanel`, the left rack's Land and Objects pages, `objectEdits.ts`, `withTerrainSeed` and the engine's selection and object mode; `terrain-shaping` for `SculptPanel`'s Shape page, `withShape`, `onlyShapeChanged` and the engine's one-per-frame shape rebuild) | components (incl. the reusable `SlabPager` and `PagedSlab`), view-model types, boot |
| `src/scene/samples.ts` | `sample-gallery` | `SAMPLE_IDS`, `SAMPLE_SCENES`, `withOverrides`, `sampleById`, `matchingSample` (pure; imports only `src/scene`) |
| `src/export/` | `export` | PNG download, copy link |

## Tests live beside their modules

`npm test` runs every test file below (26 files, 324 tests on Nov 29, with terrain shaping, the sample gallery and the gallery's verification round). The PRD properties are
marked **P1** to **P4**, the objects spec adds **P5** and terrain shaping **P6**; each test name starts with its id.

| File | Spec | Covers |
| --- | --- | --- |
| `src/scene/serialize.test.ts` | export, atmosphere, objects, terrain-shaping | **P1** link round-trip (also with trailing punctuation, clouds and fog, objects and terrain shapes; a default shape left out of the link), **P5** objects survive the link in order and normalize idempotently, the frozen link formats (`GOLDEN_PAYLOAD`, `GOLDEN_OBJECTS_PAYLOAD`), the atmosphere and an empty `objects` left out of the link, garbage and cut links, `readSceneLink`, link length (12 objects in 700 chars), deflate bombs |
| `src/scene/validate.test.ts` | export, terrain, atmosphere, objects, terrain-shaping | `normalizeScene` ranges, grids and idempotence (the atmosphere block and the objects included), the 60 000-point and replay-work stroke caps, `scenesEqual` |
| `src/scene/store.test.ts` | app-shell, objects | undo and redo, coalescing and `endCoalesce`, a gesture held still is one undo step, camera never an undo step, pasted links and `onInvalid` |
| `src/scene/math.test.ts` | renderer | `frameFit` and `screenRay` with `fovScale`: the preview's frame rect shoots the final render's rays |
| `src/terrain/generate.test.ts` | terrain, terrain-shaping | **P6** the pinned pre-feature terrain, **P2** determinism (with shapes), range, relief and border (with shapes), preset character, Dunes as a low sand sea, generation time (also at every Shape maximum) |
| `src/terrain/shape.test.ts` | terrain-shaping | **P6** neutral no-op and [0, 1] range on 64² fields, determinism, Roughness detail and landforms, Terraces mean, flooding and treads, Erosion carving, monotonicity and a filling bowl |
| `src/terrain/brush.test.ts` | terrain | **P3** brush bounds, dirty rects, falloff, smoothing, dab spacing, `dabWork` |
| `src/terrain/heightfield.test.ts` | terrain, sample-gallery, terrain-shaping | `buildHeightmap` replay and `remember: false`, the shaped memo following a shape change, `sampleHeight`, `randomSeed` |
| `src/terrain/pick.test.ts` | terrain | `pickTerrain` hits and misses |
| `src/terrain/thumbnail.test.ts` | terrain | preset relief thumbnails |
| `src/materials/blend.test.ts` | materials | **P4** blend weights, band behaviour |
| `src/materials/materials.test.ts` | materials | the material table: five ids, finite colours, ordered thresholds |
| `src/objects/sdf.test.ts` | objects | every shape's distance function on known points, the lowest point at y = 0, the bound property, turning, `terrainHeightAt` and its edge fade, `pickObject` hits, misses and time |
| `src/objects/materials.test.ts` | objects | the six finishes: ids and labels, colours in range, glass and checker flags, generated swatches |
| `src/objects/place.test.ts` | objects | `dropSpot`, `duplicateSpot`, `liftToWater`, the bench object sets normalized |
| `src/sky/presets.test.ts` | sky, atmosphere | the sky preset table, suggested sun, haze, clouds and fog normalized, Clear in step with the default scene |
| `src/render/render.test.ts` | renderer, atmosphere, objects, sample-gallery | half-float packing, shader assembly (the plain and objects sources differ only in `OBJECTS`), uniforms for every preset, every cloud and fog setting and 0 to 12 objects, `packObjects` and `seatObjects`, the objects program within 224 uniform vectors, the neutral cloud tuple, the light under a closing deck, sample jitter |
| `src/render/finalJob.test.ts` | renderer, objects | the render job against a simulated GPU: tiles cover each pass once, time budget, hidden-tab time, progress never goes back, a program still compiling (the preparing stage, no samples lost to the wait) |
| `src/ui/domeMath.test.ts` | sky, app-shell, objects, terrain-shaping | sky dome geometry and compass, readout formats (the Shape readouts too) |
| `src/app/sculptSync.test.ts` | terrain, app-shell, terrain-shaping | live sculpting replays exactly, terrain sync (a shape-only change rebuilds, `onlyShapeChanged`), the per-session sculpt budget |
| `src/app/framing.test.ts` | terrain, sky, atmosphere | `PRESET_VIEWS` framing, `suggestedSun`, `withSkyPreset` and `withAtmosphere` (one undo step each), fog keeping its share of the land on Dunes |
| `src/app/appLogic.test.ts` | app-shell, materials, objects, terrain-shaping, sample-gallery | the camera-above-water guard, keyboard shortcuts (Delete and Backspace without modifiers, the Escape order), the Dunes look and its water, a preset pick and Randomize keeping the objects, a preset pick resetting the shape and Randomize keeping it, `withShape`, `thumbKey` |
| `src/scene/samples.test.ts` | sample-gallery | the six samples: overrides kept, defaults elsewhere, fixed points, **P1**, unique looks, the showcase rules, `matchingSample` |
| `src/app/gallery.test.ts` | sample-gallery | `withSample`, the strip at start, the toast and hint texts, the tiles' view model, one undo step per open, `stillKey` (a still keyed by sample id and terrain shape) |
| `src/app/prefs.test.ts` | sample-gallery | the gallery's dismissed flag with working, missing and throwing storage |
| `src/app/objectEdits.test.ts` | objects, sample-gallery | `editedInPlace` (a sample's objects never inherit the selection); add, remove, duplicate and change an object: cap and bad-index no-ops return the same scene, edits land on the link grid, one undo step per coalesced gesture |

GPU behaviour is covered by `npm run smoke` and `npm run e2e` (`scripts/e2e.mjs`, 163 checks
through the real interface).

## Naming

- Modules use short lowercase names (`generate.ts`, `brush.ts`, `serialize.ts`); follow the
  pattern already used in a folder. Spec folders, hooks and scripts use `kebab-case`.
- Ids in the scene are short camelCase strings (`bloodMoon`, `archipelago`); labels shown to
  users live next to them in the preset/material tables, never in the scene.
