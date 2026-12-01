---
inclusion: always
---

# Tech: stack, commands, tests, budgets, hosting

## Stack

| Layer | Choice | Notes |
| --- | --- | --- |
| Language | TypeScript 5.7, `strict` | No `any` unless unavoidable, and then with a comment saying why |
| App | React 19 + Vite 6 | Static output, `base: './'` so the build works under any path |
| Graphics | WebGL2, one ray-march fragment shader | Heightfield ray marcher shared by preview and final render, plus two display-only programs (blocks, composite); see `shaders.md` |
| Terrain data | `Float32Array` heightmap, 256 x 256 | Edited on the CPU, uploaded to the GPU in patches |
| Share links | `fflate` deflate (with a frozen preset dictionary) + base64url in `#scene=` | Runtime dependencies are React, fflate and the two bundled fonts (`@fontsource/saira`, `@fontsource/michroma`, SIL OFL 1.1; see app-shell design) |
| Tests | Vitest 3 + fast-check 4 | Property-based tests for P1 to P6 |
| Smoke test | `playwright-core` driving the installed Chrome or Edge | Real GPU, no bundled browser download |

Node 20 or newer, npm 10. Do not add runtime dependencies without a reason written in the
spec's design.md; the bundle budget is tight.

## Commands

| Command | What it does |
| --- | --- |
| `npm install` | Install dependencies (CI uses `npm ci`) |
| `npm run dev` | Vite dev server: `/` (the app), `/render-test.html` (renderer look-dev, add `#final` for a small final render), `/ui-lab.html` (component gallery with mock data) |
| `npm test` | Run every unit and property test once (`vitest run`) |
| `npx vitest run src/terrain` | Run one folder's tests (the test files and the spec each serves are listed in `structure.md`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | Type-check, then build the production app into `dist/` (only `index.html` ships) |
| `npm run preview` | Serve `dist/` locally |
| `npm run smoke -- --page <path> --out shots/<name>.png` | Start Vite, open the page in headless Chrome on the real GPU, wait for `window.__cairn.ready`, fail on console errors (shader compile errors land there), save a screenshot. Extra flags: `--eval "<js>"`, `--width`, `--height` (default 1440 x 900, mouse only: no touch emulation, so a 390 x 844 smoke run shows the stacked editor, not the phone viewer) |
| `npm run e2e` | `scripts/e2e.mjs`: starts its own Vite server and drives the real app in the installed Chrome or Edge through its `data-testid`s (163 checks on Nov 29: the core flow, the review fixes, phone and layout cases; the atmosphere: Sun and Air pages and what a screen reader meets on the desktop and stacked, fog and cloud pixel checks, a fogged link on desktop and phone, both rack pages at six sizes with every slab title on one line; and the objects: the Land and Objects pages, Add and its render, the selected object's controls with one undo step each, picking and dragging in the viewport, Delete, Escape, the tool keys, sculpting under an object, links with objects on desktop and phone, the worst-case link's orbit and render, and the Objects page at four laptop sizes and two stacked ones; and the objects verification round: gestures held still, Delete and Escape during a drag, the keyboard focus, picking against the drawn silhouettes, a compile failure, and a render that waits for its program; and terrain shaping: the Brush and Shape pages of the Sculpt slab at seven sizes, one undo step per Shape drag with the heightmap restored, shaped links on desktop and phone, the link at every Shape maximum within 3 s, the preset and Randomize rules, Flatten, the tool keys, and the frame rate while Roughness and Erosion are dragged; and the sample gallery, last, every earlier context a returning visitor: the Samples button and the strip, opening a sample as one undo step, Escape's order, the strip at five laptop and seven stacked sizes (whole captions, a two-row top bar), the first visit and its key, link arrivals, a storage that throws, the phone viewer and a live switch to it and back, six distinct thumbnails with the live canvas untouched, an orbit at 30 fps with no still drawn, a render pressed at once on a first visit, opening a sample clearing the object selection, what a screen reader meets in the strip and the focus ring, and no request off the origin; and, with a browser of its own, the stills on a cold shader cache); `--shots` saves screenshots to `shots/e2e-*.png` |
| `node scripts/image-diff.mjs a.png b.png [--max N]` | Compares two PNGs pixel by pixel and prints the largest channel difference, the mean luminance difference and how many pixels differ; exits 1 when the largest difference is over `--max` (default 1). Used to show a change leaves a frame as it was |
| `node scripts/readme-features.mjs` | Regenerate the README feature list from `.kiro/specs/*/requirements.md`; `--check` exits 1 when the list is stale |

`shots/` is git-ignored: put screenshots and throwaway scripts there, never in `src/`.

Pass smoke-test pages without a leading slash (`--page render-test.html`,
`--page "render-test.html#final"`): Git Bash on Windows rewrites arguments that start with `/`
into Windows paths (`/render-test.html` becomes `C:/Program Files/Git/render-test.html`). The
script accepts both forms; only the slash-free one works in every shell.

## Page contract

Every page (`index.html`, `render-test.html`, `ui-lab.html`) sets
`window.__cairn = { ready: true, ... }` once it has drawn its first frame, or
`{ ready: false, error }` when it cannot (no WebGL2, shader failure). The smoke test and the
browser MCP server both wait on this flag.

## Browser MCP server

`.kiro/settings/mcp.json` registers the Chrome DevTools MCP server (an isolated, temporary
Chrome profile). Start `npm run dev`, then use it to open `http://localhost:5173/` (or
`/render-test.html`, `/ui-lab.html`), read shader errors with `list_console_messages`, capture
renders with `take_screenshot`, and confirm there are no external requests with
`list_network_requests`. For a quick pass or fail without a dev server, prefer
`npm run smoke`.

**Node version requirement:** `chrome-devtools-mcp@1.14.0` requires Node 20.19.0 or newer.
Node 20.12.1 (the version on the dev machine as of Nov 30) is too old to start the server;
`npx -y chrome-devtools-mcp@1.14.0` exits immediately with an unsatisfied engine error.
Upgrade to Node 20.19.0 or newer (or Node 22+) before using the MCP server. The app itself,
the tests and the smoke test run fine on 20.12.1.

## Testing conventions

- Test files sit next to the module they test: `src/**/<module>.test.ts`. Vitest runs in the
  `node` environment, so unit tests never touch the DOM or WebGL. GPU behaviour is covered by
  the smoke test and screenshots, not by unit tests.
- Property tests use fast-check: `fc.assert(fc.property(arbitraries, (...) => { ... }))`.
  Put the property id first in the test name, e.g.
  `it('P2: same seed and preset give the same heightmap', ...)`, so a failure traces straight
  back to the spec criterion.
- The PRD properties (P1 to P4), the objects spec's P5 and terrain shaping's P6, their specs and their files:

| Id | Property | Spec | Test file |
| --- | --- | --- | --- |
| P1 | Saving a scene to a link and loading it back gives the same scene | export, R2 | `src/scene/serialize.test.ts` |
| P2 | The same seed, preset and shape always produce the same heightmap | terrain, R4; terrain-shaping, R7 | `src/terrain/generate.test.ts` |
| P3 | No brush stroke pushes a height outside 0 to 1 | terrain, R7 | `src/terrain/brush.test.ts` |
| P4 | Material blend weights sum to 1 at every height and slope | materials, R2 | `src/materials/blend.test.ts` |
| P5 | A scene's objects survive the link round trip, in order, and normalizing them is idempotent | objects, R1 | `src/scene/serialize.test.ts` |
| P6 | The terrain shape pass is a no-op at a neutral shape (the pinned pre-feature terrain) and keeps every height finite and in [0, 1] | terrain-shaping, R7 | `src/terrain/shape.test.ts`, `src/terrain/generate.test.ts` |

- When a property fails, fast-check prints the seed and a shrunk counterexample. Fix the code,
  not the property. Then add the counterexample as a plain example test so it stays fixed.
- Keep `npm test` under about 20 s: tune `numRuns` for expensive properties (a full 256²
  generation per run) instead of skipping them.
- Determinism matters across browsers, because a phone rebuilds the terrain from the seed in a
  share link. Terrain generation uses only exactly-rounded operations (`+ - * /`, `Math.sqrt`,
  `Math.floor`, `Math.imul`, integer ops): no `Math.sin`, `Math.exp`, `Math.pow` or
  `Math.random` inside generation. `randomSeed()` is the only place `Math.random` may appear.

## Performance budgets

| What | Budget | How it is checked | Measured (AMD Radeon integrated GPU, Nov 28) |
| --- | --- | --- | --- |
| Live preview | 30 fps or better on an integrated GPU at the default preview scale | `render-test.html#bench` (120 GPU-synced frames); `npm run e2e` orbit check; `getStats().previewMs` | 120-135 fps on `#bench` at 1440 x 900 (7.4-8.3 ms a frame); 59.8 fps while orbiting in the app (the display's rate). Nov 29, clouds and fog at their maximum (`#bench&sky=storm&cover=1&cloudh=1&fog=1&fogh=1`): best 7.6 ms, median 9.2 ms, worst 16.5 ms on a shared machine. Objects (Nov 29): `#bench&objs=demo` (6 objects) 14.6-14.8 ms, `#bench&objs=worst` (12 of the largest, chrome and glass) 24.8-25.0 ms, also with storm, full cloud and dense fog (pass mark 33 ms); the worst-case link orbits at 59.2 fps in the app (e2e). Verification round (Nov 29): in a large or high-DPI window, where the preview's pixel cap sets the cost (`#bench&objs=worst&scale=1`), 25.4-25.5 ms with the 0.75 M pixel cap the preview has while objects draw (36.6-36.8 ms at the 1.15 M cap before); demo 14.7 ms and worst 24.9-25.0 ms with the round's GLSL |
| Final render | 1280 x 720 with shadows, haze and reflections, coarse to fine, under 20 s | `npm run e2e` (render through the UI); `render-test.html#final&w=1280&h=720` | 3.9-4.1 s with all 32 samples; Nov 29 with clouds and fog at their maximum, 3.4-3.6 s with all 32; the worst-case objects link 4.9 s with all 32 in the app (e2e), 11.0-11.5 s in render-test, 6.6-7.1 s of which is compiling the objects final program at load. Verification round: a render pressed while its program still compiles shows the frozen preview with its clock running ("Preparing") and its 18 s budget starts with the program, so the wait costs no samples; render-test's worst case 5.5 s with 32 samples (0.6 s of it the wait, the objects programs now compiling together); a demo link rendered right after a cold load 10.8-11.5 s, 6.4-7.1 s of it the compile; the judge path (default scene, R 2 s after a cold load, built app) 4.39-4.50 s against 4.31-4.45 s before objects |
| First lit frame | Within 3 s on a warm cache | time to `window.__cairn.ready` on the built app | 2.7 s on a fresh browser profile, 0.3 s once Chrome has cached the compiled shaders; Nov 29 with objects in the build, alternated with the build before them: cold 2.33-2.51 s (2.28-2.42 s before), warm 0.18-0.33 s (0.17-0.29 s). A link with objects shows them 6.5-6.8 s after the first frame on a fresh profile (the objects program compiling) and 11-108 ms after it warm (objects spec R5.6: within 3 s). Verification round: with the Objects page opened 1 s after a cold load (it starts both objects programs) and a sphere added at once, the sphere shows 7.4-7.5 s after Add, the preview saying "Preparing objects…" meanwhile, and a Render then waits 0.6-0.9 s. Sample gallery (Nov 29, a machine shared with another engineer's builds and tests, so every number is slower than the morning's): a first visit with the strip, fresh profile, 3909-4029 ms (median 3911 ms) against 4098-4413 ms (median 4398 ms) for the same measure just before the gallery; the gallery's thumbnails start only after the first lit frame: the four samples without objects 2.6-2.7 s after it, the two with objects 11.1-15.1 s on a cold profile (their objects preview program compiles after the plain final) and all six 1.5 s warm. Verification round (Nov 29 afternoon, quiet machine, built app, fresh profile): first lit frame 2.29-2.42 s on a first visit with the strip; every tile shows a still 2.08-2.28 s after it (the two samples with objects as provisional stills without them, their full stills 8.4-8.9 s); the long task after the first lit frame 0.06-0.28 s, down from 0.75-1.07 s once the thumbnail encoders use main-memory canvases (`willReadFrequently`); the judge path 4.29-4.48 s |
| Terrain generation | Under 50 ms for 256²; with every Shape control at its maximum, the shape pass from a cached base (`finishBase`) under 30 ms and a full `generateBase` under 80 ms (both fastest of 7, warm), and the one cold call in the browser under 120 ms (the brief's allowance for a measured erosion pass) | `src/terrain/generate.test.ts` logs the fastest of 7 runs per preset and fails past 100 ms (other test files share the CPU), and at every Shape maximum past 60 and 150 ms; `render-test.html` `stats.heightmapMs` (one cold call in the browser, `#preset=<id>&rough=2&erosion=1&terraces=12`) | 17-36 ms per preset; Nov 29 at every Shape maximum, quiet machine: `finishBase` 17.5-19.1 ms and `generateBase` 35.1-50.4 ms (fastest of 7; the parallel test run logs about 20 % more, and up to twice that while other browser runs share the machine); the first, cold call in the browser 77-89 ms (40-52 ms unshaped; in the verification round 70-118 ms on a loaded machine and 70-78 ms quiet); a link at every maximum is ready in 0.62 s (e2e) |
| Object picking | `pickObject` under 0.5 ms for 12 objects | `src/objects/sdf.test.ts` logs the fastest of 7 | 0.033 ms |
| Brush dab and patch upload | Well under 4 ms | patch upload: `render-test.html#patch` (`patchUploadMs`); dab: `src/terrain/brush.test.ts` ("one dab (CPU) stays within the 4 ms budget", logs fastest of 7 at smooth r=48) | patch 0.3-0.6 ms; dab 0.005-0.15 ms (radius 16 to 48, smooth is the slowest) |
| Production bundle | Under 400 kB of JS gzipped | `npm run build` output | 458.3 kB raw, 152.4 kB gzipped (Nov 29, with objects after their verification round; 150.6 kB before the round, 134.7 kB before objects); 159.18 kB with the sample gallery and the terrain-shaping work in the tree (the gallery's new modules about 6.9 kB of minified JS); 159.45 kB (479.24 kB raw) after their verification round (provisional stills, the selection rule, the strip fixes) |
| Network | No external requests at runtime: no CDNs, no externally hosted fonts, no analytics (the two fonts are bundled) | request log of the built app (browser MCP `list_network_requests`, or Playwright) | 0 external requests through boot, copy link, reopen link, render and download; Nov 29 with objects (boot on an objects link, Add, render, download, copy link): 9 requests, all to the app's own origin; Nov 29 with the sample gallery (boot, the six thumbnails, opening all six samples, copy link, reopen): none outside the app's origin |

The target machine class is a mid-range laptop with an integrated GPU (the dev machine has an
AMD Radeon integrated GPU). Measure there, not on a discrete card.

## Scene model rules

- `src/scene/types.ts` holds the `Scene` type; `constants.ts` the ranges; `math.ts` the shared
  camera, sun and texel maths. These three files are the contract between modules: change them
  only in a backwards-compatible way.
- A `Scene` is an immutable JSON value. Never mutate one in place; build a new object.
- `normalizeScene` never throws: it fills gaps from `DEFAULT_SCENE`, clamps, wraps angles and
  snaps quantized fields. Anything loaded from outside (a link, a pasted object) goes through it.
- Share link: JSON, deflated with fflate against `LINK_DICTIONARY` (a frozen preset
  dictionary in `src/scene/serialize.ts`: never edit it, or every link already shared stops
  opening; `GOLDEN_PAYLOAD` in serialize.test.ts pins it), base64url-encoded, in the URL hash
  as `#scene=...`. Characters outside base64url at either end of the payload are ignored, so a
  link with a trailing `.` or `)` still opens. Read links with `readSceneLink` (`none`, `ok` or
  `invalid`), never by parsing the hash by hand. `src/app/urlSync.ts` keeps the address bar's
  hash on the open scene (`history.replaceState`, 700 ms after the last change).
  Nothing about a scene is ever sent to a server.
- Undo history (`src/scene/store.ts`): every edit is one entry; a gesture's updates share a
  `coalesceKey` and the UI calls `endCoalesce()` when the gesture ends. Camera moves are never
  entries (`history: 'skip'`), and undo and redo keep the live camera.
- Water: the level is clamped to [`WATER_LEVEL_MIN`, `WATER_LEVEL_MAX`] = [0.02, 0.8]. Any UI
  change to the water or the camera goes through `keepEyeAboveWater` (`src/app/waterGuard.ts`)
  in the same update, so the eye stays 0.05 above the water.

## Hosting and deploy

- GitHub Pages via `.github/workflows/deploy.yml`: on push to `main` (the workflow also
  accepts `master`) or a manual run, it runs `npm ci`, `npm test`, `npm run build` and deploys
  `dist/`. One-time setup: Settings → Pages → Source "GitHub Actions". The local branch is
  `main`; on Nov 28 it holds one initial commit, later work is uncommitted and there is no
  remote yet (see the git check in `submission.md`). Cloudflare Pages also works unchanged
  because the build is relocatable.
- No backend, no accounts, no environment secrets. The app must work in a private window with
  nothing cached.

## Code quality

- Small focused modules with a short header comment that says what the module is for.
- Comments explain why, not what.
- Pure functions for terrain, materials and serialization; side effects live in `src/app`.

## Where tests live

Test files are not always next to the module whose behaviour they check. The table below maps
every test file to the spec(s) it covers and the main behaviour it verifies, so a failure can
be traced to the right spec without reading every file.

| Test file | Spec(s) | Main behaviour checked |
| --- | --- | --- |
| `src/scene/serialize.test.ts` | export, atmosphere, objects, terrain-shaping | **P1** link round-trip (encode → decode gives the same scene), `sceneToUrl` / `sceneFromLocation`, bad input safety (garbage, bombs, truncated links), trailing-punctuation tolerance, `readSceneLink` status values, `GOLDEN_PAYLOAD` format stability; AtmLinkOmitAtDefaults (a default-atmosphere scene encodes byte for byte as before, the default link stays 51 characters) and AtmLinkRoundTrip (P1 with clouds and fog, every slider value); **P5** (objects round-trip in order, normalizing objects is idempotent), `GOLDEN_OBJECTS_PAYLOAD` (the object key names can never change), a scene without objects keeps the old payload, 12 objects in at most 700 characters; a default terrain shape stays out of the link whatever the other blocks hold, a shaped default scene round-trips in at most 128 characters (116) |
| `src/scene/validate.test.ts` | export, terrain, atmosphere, objects, terrain-shaping | `normalizeScene`: never throws, all fields in range, idempotent, fills missing fields, rejects bad ids/types/NaN; stroke quantization and drop rules; `capStrokes` point and work caps; worst-case replay time; `scenesEqual`; AtmNorm-fill, AtmNorm-clamp, AtmNorm-idempotent and never-throws for `sky.atmosphere`; objects: absent or non-array gives `[]`, non-records skipped, the first 12 valid kept in order, unknown kind and finish fall back, ranges, grids and the yaw wrap, extra keys dropped |
| `src/scene/store.test.ts` | app-shell, objects | Undo/redo order and stack limits; coalescing and `endCoalesce`; a `gesture` held still (updates 1.2 s and 5 s apart) stays one entry until `endCoalesce`; camera moves never recorded; undo restores non-camera fields but keeps live camera; `initialScene`; `listenForSceneLinks` (pasted links, `onInvalid`, stop); React hooks (`useScene`, `useHistory`) |
| `src/scene/math.test.ts` | renderer | `frameFit`: largest centred rect, correct `fovScale`, no NaN on bad input; `screenRay`: vertical fov at every aspect, widened by `fovScale`; WYSIWYG law: frame-rect preview rays match final render rays exactly |
| `src/terrain/generate.test.ts` | terrain, terrain-shaping | **P6** pinned terrain (FNV-1a checksums of every preset at seeds 1234 and 918273645, captured before terrain shaping, also through `DEFAULT_SHAPE` and a neutral shape); **P2** determinism, with any shape too; heights in [0, 1] and the border with any shape (a shaped Dunes crest at or under its relief); preset relief and character (Dunes as a low sand sea, Archipelago islands); border fade; generation time under 100 ms, and `finishBase` / `generateBase` at every Shape maximum (fails past 60 / 150 ms) |
| `src/terrain/shape.test.ts` | terrain-shaping | **P6** a neutral shape leaves any 64² field bit-identical, any in-range shape keeps it finite and in [0, 1]; determinism; `shapesEqual`, `shapeKey`, `isNeutralShape`, `boxBlur`; Roughness weakens and strengthens the fine detail and keeps the landforms (R1.3, R1.4); Terraces keep the mean within 10 % of the relief and flood at most 20 points more, Dunes gets 4 treads at 6 steps, Flatten blends (R2.6 to R2.8); Erosion a no-op at 0, carving at 1 (R3.4), monotone in 0.1 steps (R3.5), a closed bowl filling |
| `src/terrain/brush.test.ts` | terrain | **P3** no dab or stroke pushes height outside [0, 1]; dirty rect never leaks outside changed texels; `applyStroke` replays exactly as individual dabs; raise/lower falloff; smooth behaviour; dab spacing; `dabWork` / `strokeWork` pricing; `unionRect`; one dab (smooth r=48, the worst case) under 4 ms on the CPU (GPU patch upload is measured at `render-test.html#patch`) |
| `src/terrain/heightfield.test.ts` | terrain, sample-gallery, terrain-shaping | `buildHeightmap` replays base + strokes in order; fresh array on every call; `remember: false` (the gallery's stills) keeps the remembered base; it follows a shape change after a cached build, and `remember: false` leaves both memos (`__rememberedShapedKey`); `sampleHeight` bilinear interpolation and UV clamping; `randomSeed` uint32 range |
| `src/terrain/pick.test.ts` | terrain | Vertical ray hits the correct texel and height; oblique camera ray finds the first surface crossing; miss cases (upward, outside tile, degenerate direction, NaN); unnormalized direction gives the same result; pick time under 0.5 ms |
| `src/terrain/thumbnail.test.ts` | terrain | Correct pixel count and full opacity at every size; upper-left lit slopes brighter than lower-right; deterministic output |
| `src/materials/blend.test.ts` | materials | **P4** blend weights non-negative, sum to 1 at every height and slope; out-of-range inputs clamp correctly; each layer dominant in its zone; `band` monotone and matches smoothstep |
| `src/materials/materials.test.ts` | materials | Exactly five material ids; finite colours in [0, 1] on all four layers; blend thresholds ordered; specular and gloss terms sane |
| `src/objects/sdf.test.ts` | objects | Each shape's distance is 0 on known surface points, negative inside, positive outside; the lowest point at y = 0; property: every point inside a shape lies inside its bounding sphere; turning shows on a cube and a ring, not a sphere; `terrainHeightAt` matches `sampleHeight` × `HEIGHT_SCALE` and fades at the edge; `pickObject` hits, misses, the nearer of two, the eye inside an object, bad input, 12 objects under 0.5 ms |
| `src/objects/materials.test.ts` | objects | Six finishes in `OBJECT_MATERIAL_IDS` order with their labels; colours finite and in [0, 1]; mirror in [0, 1]; glass only for Glass (ior in [1.2, 2]); checker only for Checker; every swatch a CSS gradient |
| `src/objects/place.test.ts` | objects | `dropSpot` steps clear of placed objects and stays in [0, 1]; `duplicateSpot` flips at the tile edge; `liftToWater` clamps and lands on the grid; every `BENCH_OBJECTS` set is normalized, `worst` is 12 objects of size 0.4 |
| `src/sky/presets.test.ts` | sky, atmosphere | Every `SkyPresetId` present; suggested sun, haze and atmosphere in range and already normalized (AtmPresetRange); each preset's suggested clouds and fog; Clear preset matches the default scene |
| `src/render/render.test.ts` | renderer, atmosphere, objects, sample-gallery | `flipRows` (a still's bottom-up readback rows to top-down); `toHalf` encoding and round-trip; `assembleShader` chunk mapping; `jitter` pixel coverage; `buildSceneUniforms` produces finite values for every sky preset, material, sun and haze, for every cloud and fog setting (AtmUniformsFinite) and with 0 to 12 objects; the default atmosphere gives each preset its own cloud tuple and no fog; the Clouds and Cloud height mappings; `overcastLight` (the light untouched at or below the preset's deck, the sun dimmed and the sky light raised as Clouds closes it); `packObjects` layout and `seatObjects`; the plain and objects shader sources differ only in `OBJECTS`; the objects program declares at most 224 uniform vectors |
| `src/render/finalJob.test.ts` | renderer, objects | Tile coverage (each pass covers every pixel exactly once); progress never goes backwards; fast GPU gets all 32 samples; slow GPU cuts target once and holds the budget; hidden-tab time excluded from render time; frozen-tab stall capped; GPU-bound frames; a program still compiling for 8 s: the `'preparing'` stage with the clock running, no samples lost to the wait, `prepareMs`; `FinalJob` cleans up its visibility listener |
| `src/ui/domeMath.test.ts` | sky, app-shell, objects, terrain-shaping | Dome geometry (zenith at centre, horizon on rim, heading-up orientation); sun round-trip through dome to 0.1°; `domeToSun` clamps to scene ranges; compass clockwise; `azimuthToBearing` / `bearingToAzimuth` round-trip; `overheadSky` swatch transform; stage labels ("Preparing objects" while a render waits for its program); seed and bearing formatters; `formatMultiplier` and `formatCount` (the Shape readouts) |
| `src/app/sculptSync.test.ts` | terrain, app-shell, terrain-shaping | **Live sculpt replay**: dabs recorded by `StrokeRecorder` replay to exactly the live heightmap (the property that is in `src/app`, not `src/terrain`); dab spacing along a drag; sculpt budget stops a stroke at the share-link cap; `TerrainSync` skips a rebuild when the recorded stroke is appended (also under a shape), rebuilds on seed/preset change and on a shape-only change to the shaped heightmap; `onlyShapeChanged` |
| `src/app/framing.test.ts` | terrain, sky, atmosphere | `suggestedSun` sinks framed lights as the camera tilts down, keeps the angle from the view, stays in range; `PRESET_VIEWS` cameras survive `normalizeScene` unchanged; `withSkyPreset` applies sun, haze, clouds and fog in one undo step and Clear restores the default; `withAtmosphere` changes one field on the link grid; one slider drag is one undo step; a preset's fog on Dunes and fog across a terrain change keep their share of the land (`fogHeightFor`, `withFogForTerrain`) |
| `src/app/appLogic.test.ts` | app-shell, materials, objects, terrain-shaping, sample-gallery | every gallery sample opens with the eye above its water; `escapeTarget` for every combination (the link fallback, the render, the selection, then the samples strip); `keepEyeAboveWater`: lifts any camera above any water level on the link grid, leaves good views unchanged; Dunes preset applies its sand-sea look (sandstone, water off) in one step; `withWaterSwitched` floods Dunes troughs; a preset pick and Randomize (`withTerrainSeed`) keep the objects; a preset pick resets the shape and Randomize keeps it; `withShape` snaps, clamps and adds no step for no change; `thumbKey` by seed, preset and shape; keyboard shortcuts (`R`, `[`, `]`, `z`, `Z`, `y`, `Escape`, `1`–`3`, Delete and Backspace only while editing and never held or with Ctrl, Cmd, Alt or Shift)|
| `src/app/objectEdits.test.ts` | objects, sample-gallery | `editedInPlace` (the engine keeps a selected index only for an edit in place: one object changed, as many objects, the same kind; never for a sample's or a pasted link's objects); `withObjectAdded`, `withObjectRemoved`, `withObjectDuplicated`, `withObjectChanged`: the cap and a bad index return the same scene, Duplicate's offset flips at the edge, changes clamp and land on the link grid, every edit reopens exactly from a link (property); through the store, a coalesced run of changes is one undo step and `endCoalesce` splits two |
| `src/scene/samples.test.ts` | sample-gallery | six samples in `SAMPLE_IDS` order with unique ids, names and descriptions; every authored override survives `normalizeScene`; every value a sample does not set equals `DEFAULT_SCENE`'s (walked over the default's own leaves, so a field added later is covered); each sample a fixed point; **P1** for every sample (links of at most 260 characters); no strokes; unique (terrain, sky, material) combinations, none the default's; `withOverrides` merges, replaces arrays, never mutates; `matchingSample` ignores the camera only; `sampleById`; deep-frozen; at least two atmospheres and two samples with objects (at most four, one glass); every sky preset, terrain preset and material shown |
| `src/app/gallery.test.ts` | sample-gallery | `withSample` (unchanged for the shipped samples, lifts a drowned camera); `stripShownAtStart` for all four cases; the exact toast and hint texts; `gallerySamples` (order, sky-swatch placeholders, hints, thumbnails passed through with the provisional flag); opening a sample is one undo step and reopening it at another camera adds none; `stillKey` keys a still by sample id and terrain shape |
| `src/app/prefs.test.ts` | sample-gallery | the gallery's dismissed flag with a working, a missing, a throwing storage and a `localStorage` getter that throws |
| `scripts/e2e.mjs` | all specs | Core flow end-to-end on a real GPU (163 checks on Nov 29): preset pick, randomize, sculpt, sky dome drag, sky presets (sun, haze, clouds and fog), haze, material, water level, render (coarse-to-fine, 1280 × 720, under 20 s), PNG download, share link round-trip, cancel; undo/redo; preview frame rate while orbiting; frame-guide alignment; water-level edge cases; Dunes look; garbage/truncated/trailing-dot links; sculpt-cap notice; phone and layout cases; atmosphere: the Sun and Air pages, Storm's clouds and fog on the sliders, fog and cloud pixel diffs in the preview, one undo step per slider drag, a fogged link on desktop and in the phone viewer, both Sky & light pages fitting the rack at six laptop sizes with every slab title on one line, the Sky & light accessibility tree (tabs on the desktop, named groups in the stacked editor); objects: the Land and Objects pages (the focus stays on the switch), Add at the frame centre (selected, drawn, its render differs where it stands, one undo step), Size, Lift, a finish and Duplicate (one undo step each), a click on an object's projected centre selects it (the CPU and GPU agree), a drag moves it on the land as one undo step, a click on empty ground clears the selection and an orbit drag keeps it, Delete and Ctrl+Z, Escape (the render, then the selection), a tool key back to Land, a drag on the Land page orbits, sculpting under an object lifts it during the stroke, a copied link reopens the objects, the worst-case link (orbit at 30 fps or better, 1280 × 720 with all 32 samples in under 20 s), the objects showing within 3 s on a second load, the phone viewer drawing a link's objects with no Objects controls and a tap that selects nothing, the Objects page at 1280 × 630, 1093 × 551, 1366 × 768 and 1440 × 900 with 12 objects and one selected, and in the stacked editor at 700 × 900 and 1280 × 500; the objects verification round: a drag and a Size slider held still 1.2 s are one undo step each, Delete and Escape during a drag end it (the other objects stay, one undo step), the keyboard focus stays in the Objects slab after Delete and Escape, picking agrees with the silhouettes the GPU draws for a sphere, a ring and a cairn, an objects program that cannot be built (an injected `#error`) leaves the preview at rest and the render falls back with 32 samples, and with the compiles held back the preview says "Preparing objects" and a render shows the frozen preview with its clock running, then all 32 samples; terrain shaping: the Sculpt slab opens on Brush and Shape shows Roughness, Erosion, Terraces and Flatten, both Sculpt pages fit the rack at seven sizes (the slab as tall on either page, labels clear of their readouts), a Roughness drag held still is one undo step and Undo restores `heights()` exactly, Flatten disabled at Terraces Off, the preview at 30 fps or better while Roughness is dragged and 20 fps while Erosion is, a shaped, eroded and sculpted link reopens within 3 s with the same `heights()` (and in the phone viewer with no Shape controls), a link at every Shape maximum within 3 s, Randomize keeps the shape, a preset pick resets it, a tool key brings back the Brush page; the sample gallery (run last, every earlier section as a returning visitor with the strip hidden): the Samples button and the strip (named, described tiles, the focus), opening a sample (one undo step, its name, the lit tile), Undo, Redo and reopening after an orbit, Escape's order with a render, the strip at 1440 x 900, 1280 x 630, 1093 x 551 and 901 x 700 (controls unobstructed, no rack scroll, the frame's size kept, a render on the guides) and stacked at 700 x 900, 800 x 900, 600 x 800 and 420 x 800, the first visit and its key, Dismiss, link arrivals, a storage that throws, the phone viewer and a sample's link on a phone, six distinct 256 x 144 thumbnails within 5 s of the first lit frame, the live canvas untouched by the stills, an orbit at 30 fps with no still drawn, and no request outside the app's origin; the gallery's verification round: opening a sample over a selected object clears the selection, the strip's accessibility snapshot (six tiles and "Hide samples", no description text) and a whole focus ring, 1024 x 768, whole captions at every laptop size, stacked 480 x 800, 360 x 740 and 1280 x 500 (a two-row top bar, full-size tiles), the canvas's size at the first lit frame (`readyCanvas`), six full stills plus at most two provisional ones, a live switch to the phone viewer and back, R pressed at once on a first visit, and on a cold shader cache (a browser of its own) a still on every tile within 5 s |
