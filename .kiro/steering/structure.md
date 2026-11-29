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
│   ├── steering/          product, tech, structure (always), shaders (src/render/**),
│   │                      look (auto), submission (manual)
│   ├── specs/             one spec per feature: requirements.md, design.md, tasks.md
│   │   ├── terrain/       generator, presets, sculpt brush, picking
│   │   ├── sky/           sky presets, sun dome control, haze
│   │   ├── materials/     five materials, height/slope blend, water
│   │   ├── renderer/      shared ray-march shader, live preview, progressive final render
│   │   ├── export/        PNG download, share links
│   │   ├── app-shell/     layout, interaction, history, keyboard, mobile view
│   │   ├── atmosphere/    cloud deck controls, ground fog, the paged Sky & light slab
│   │   └── objects/, sample-gallery/, terrain-shaping/   specced parity features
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
│   └── readme-features.mjs  README feature list from the specs
├── src/
│   ├── scene/             the Scene model: types, constants, math (shared contract),
│   │                      defaults, validate, serialize (share links), store (undo/redo)
│   ├── terrain/           presets, generate, brush, heightfield, pick, thumbnail (pure, no DOM)
│   ├── sky/               sky presets (UI swatches + shader parameters)
│   ├── materials/         material definitions, blend.ts (CPU mirror of the GLSL blend)
│   ├── render/            CairnRenderer, colour helpers, shaders/ (GLSL)
│   ├── ui/                presentational React components, styles, icons (no renderer imports)
│   ├── app/               wiring: store ↔ renderer ↔ UI, preview loop, keyboard, render jobs,
│   │                      preset framing and looks, water guard, toasts, link notices, URL sync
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
render                          ← imports scene, terrain types, sky, materials; never ui or app
ui                              ← imports scene types and its own view-model types; never render
app, main.tsx, export           ← wire everything together; the only place with side effects
```

- `src/ui` components take props and callbacks. They do not import the renderer, the store or
  the terrain module; `src/app` maps state into the view-model types in `src/ui/types.ts`.
- `src/terrain`, `src/materials/blend.ts` and `src/scene/serialize.ts` are pure and run in
  Node, which is what makes them property-testable.
- The GLSL in `src/render/shaders/` and `src/materials/blend.ts` are two copies of one blend:
  change both together (see `shaders.md`).

## Module ownership

Each folder has one owner at a time and one spec. Edit another module only through its public
API in `docs/architecture.md`; if that API must change, change the spec's design.md first.

| Folder | Spec | Public entry points |
| --- | --- | --- |
| `src/terrain/` | `terrain` | `generateBase`, `applyDab`, `applyStroke`, `dabWork`, `strokeWork`, `buildHeightmap`, `pickTerrain`, `reliefThumbnail`, `TERRAIN_PRESETS` |
| `src/sky/` | `sky`, `atmosphere` (suggested clouds and fog) | `SKY_PRESETS` |
| `src/materials/` | `materials` | `MATERIALS`, `blendWeights` |
| `src/render/` | `renderer` | `CairnRenderer` (incl. `getFrameFit`), `RenderJob`, `RenderResult` |
| `src/scene/` | `export` (serialize), `app-shell` (store, defaults), `renderer` (math: `frameFit`, `screenRay`), `atmosphere` (the `sky.atmosphere` block) | `normalizeScene`, `isDefaultAtmosphere`, `capStrokes`, `encodeScene`, `decodeScene`, `readSceneLink`, `sceneToUrl`, `sceneFromLocation`, `updateScene`, `endCoalesce`, `undo`, `redo`, `listenForSceneLinks`, `DEFAULT_ATMOSPHERE` |
| `src/ui/`, `src/app/`, `src/main.tsx` | `app-shell` (`atmosphere` for `SkyPanel`'s Air page, `PagedSlab` and `skySun.ts`'s `withSkyPreset` / `withAtmosphere` / `withFogForTerrain`) | components (incl. the reusable `PagedSlab`), view-model types, boot |
| `src/export/` | `export` | PNG download, copy link |

## Tests live beside their modules

`npm test` runs 18 files (195 tests on Nov 29). The four PRD properties are marked **P1** to
**P4**; each test name starts with its id.

| File | Spec | Covers |
| --- | --- | --- |
| `src/scene/serialize.test.ts` | export, atmosphere | **P1** link round-trip (also with trailing punctuation and with clouds and fog), the frozen link format (`GOLDEN_PAYLOAD`), the atmosphere left out of the link at its default, garbage and cut links, `readSceneLink`, link length, deflate bombs |
| `src/scene/validate.test.ts` | export, terrain, atmosphere | `normalizeScene` ranges, grids and idempotence (the atmosphere block included), the 60 000-point and replay-work stroke caps, `scenesEqual` |
| `src/scene/store.test.ts` | app-shell | undo and redo, coalescing and `endCoalesce`, camera never an undo step, pasted links and `onInvalid` |
| `src/scene/math.test.ts` | renderer | `frameFit` and `screenRay` with `fovScale`: the preview's frame rect shoots the final render's rays |
| `src/terrain/generate.test.ts` | terrain | **P2** determinism, range and relief, preset character, Dunes as a low sand sea, generation time |
| `src/terrain/brush.test.ts` | terrain | **P3** brush bounds, dirty rects, falloff, smoothing, dab spacing, `dabWork` |
| `src/terrain/heightfield.test.ts` | terrain | `buildHeightmap` replay, `sampleHeight`, `randomSeed` |
| `src/terrain/pick.test.ts` | terrain | `pickTerrain` hits and misses |
| `src/terrain/thumbnail.test.ts` | terrain | preset relief thumbnails |
| `src/materials/blend.test.ts` | materials | **P4** blend weights, band behaviour |
| `src/materials/materials.test.ts` | materials | the material table: five ids, finite colours, ordered thresholds |
| `src/sky/presets.test.ts` | sky, atmosphere | the sky preset table, suggested sun, haze, clouds and fog normalized, Clear in step with the default scene |
| `src/render/render.test.ts` | renderer, atmosphere | half-float packing, shader assembly, uniforms for every preset and every cloud and fog setting, the neutral cloud tuple, the light under a closing deck, sample jitter |
| `src/render/finalJob.test.ts` | renderer | the render job against a simulated GPU: tiles cover each pass once, time budget, hidden-tab time, progress never goes back |
| `src/ui/domeMath.test.ts` | sky, app-shell | sky dome geometry and compass, readout formats |
| `src/app/sculptSync.test.ts` | terrain, app-shell | live sculpting replays exactly, terrain sync, the per-session sculpt budget |
| `src/app/framing.test.ts` | terrain, sky, atmosphere | `PRESET_VIEWS` framing, `suggestedSun`, `withSkyPreset` and `withAtmosphere` (one undo step each), fog keeping its share of the land on Dunes |
| `src/app/appLogic.test.ts` | app-shell, materials | the camera-above-water guard, keyboard shortcuts, the Dunes look and its water |

GPU behaviour is covered by `npm run smoke` and `npm run e2e` (`scripts/e2e.mjs`, 77 checks
through the real interface).

## Naming

- Modules use short lowercase names (`generate.ts`, `brush.ts`, `serialize.ts`); follow the
  pattern already used in a folder. Spec folders, hooks and scripts use `kebab-case`.
- Ids in the scene are short camelCase strings (`bloodMoon`, `archipelago`); labels shown to
  users live next to them in the preset/material tables, never in the scene.
