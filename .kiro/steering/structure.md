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
│   │   └── app-shell/     layout, interaction, history, keyboard, mobile view
│   ├── hooks/             shader-smoke, spec-readme, property-tests
│   └── settings/mcp.json  browser automation MCP server (Chrome DevTools)
├── .github/workflows/deploy.yml   test, build and deploy to GitHub Pages
├── docs/architecture.md   module contracts (source of truth with src/scene/*)
├── public/                static files copied as-is (favicon)
├── scripts/
│   ├── smoke.mjs          headless render smoke test on the real GPU
│   └── readme-features.mjs  README feature list from the specs
├── src/
│   ├── scene/             the Scene model: types, constants, math (shared contract),
│   │                      defaults, validate, serialize (share links), store (undo/redo)
│   ├── terrain/           presets, generate, brush, heightfield, pick (pure, no DOM)
│   ├── sky/               sky presets (UI swatches + shader parameters)
│   ├── materials/         material definitions, blend.ts (CPU mirror of the GLSL blend)
│   ├── render/            CairnRenderer, colour helpers, shaders/ (GLSL)
│   ├── ui/                presentational React components, styles, icons (no renderer imports)
│   ├── app/               wiring: store ↔ renderer ↔ UI, preview loop, keyboard, render jobs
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
| `src/terrain/` | `terrain` | `generateBase`, `applyDab`, `applyStroke`, `buildHeightmap`, `pickTerrain`, `TERRAIN_PRESETS` |
| `src/sky/` | `sky` | `SKY_PRESETS` |
| `src/materials/` | `materials` | `MATERIALS`, `blendWeights` |
| `src/render/` | `renderer` | `CairnRenderer`, `RenderJob`, `RenderResult` |
| `src/scene/` | `export` (serialize), `app-shell` (store, defaults) | `normalizeScene`, `encodeScene`, `decodeScene`, `sceneToUrl`, `sceneFromLocation`, `updateScene`, `undo`, `redo` |
| `src/ui/`, `src/app/`, `src/main.tsx` | `app-shell` | components, view-model types, boot |
| `src/export/` | `export` | PNG download, copy link |

## Tests live beside their modules

| File | Covers |
| --- | --- |
| `src/scene/serialize.test.ts` | P1 link round-trip |
| `src/terrain/generate.test.ts` | P2 determinism |
| `src/terrain/brush.test.ts` | P3 brush bounds |
| `src/materials/blend.test.ts` | P4 blend weights |
| other `*.test.ts` | example-based unit tests (validation, dirty rects, picking …) |

## Naming

- Modules use short lowercase names (`generate.ts`, `brush.ts`, `serialize.ts`); follow the
  pattern already used in a folder. Spec folders, hooks and scripts use `kebab-case`.
- Ids in the scene are short camelCase strings (`bloodMoon`, `archipelago`); labels shown to
  users live next to them in the preset/material tables, never in the scene.
