# Implementation Plan: Sample gallery

## Overview

Fourteen tasks take the gallery from data to a verified build: a baseline (0), the sample data and its look-dev (1), pure app logic (2), the offscreen still in the renderer, the terrain memo and the engine (3), the interface in three shippable steps: the Samples button and strip, the first visit, the thumbnails (4), the two showcase refreshes (5), and docs and the built-app check (6). Each task names its test and leaves the app typechecking, passing `npm test` and working; from 4.1 on it also passes `npm run e2e`. Requirement numbers refer to requirements.md; names and files are those in design.md.

## Order and cut lines

- This spec is third of four (`docs/reviews/spec-review/decisions.md` item 1: atmosphere, objects, sample gallery, terrain shaping). It needs the atmosphere scene model (atmosphere tasks 1 to 3; tasks 1 to 5.1 were in the working tree on Nov 29); it does not need objects. If objects is not in yet, do tasks 0 to 4 and 6, create `escapeTarget` in 2.1 without `selection`, and leave 5.2 until objects lands or is cut.
- PRD feature freeze is the end of Dec 1 (`.kiro/steering/product.md`): whatever is not done and verified by then is cut.
- Cut first: 5.2 (objects showcase), then 5.1 (atmosphere showcase). Tasks 0.1 to 4.3, 6.1 and 6.2 are the feature. If 4.3 cannot meet its budgets, stop and ask the builder whether to ship with sky-swatch placeholders or cut the gallery: decisions.md item 8 asks for thumbnails that show the scene.
- After 4.1 the gallery works but shows sky-swatch placeholders, and only from the Samples button; 4.2 adds the first-visit strip and 4.3 the thumbnails. Each is safe to push on its own; push 4.1 to 4.3 together if time allows, since the placeholders alone are not the finished look.

## Rules for every task

- Finish with `npm run typecheck` and `npm test` green; from 4.1 on, also `npm run e2e`. Never tick a task whose check was not run.
- Keep screenshots and throwaway scripts under `shots/gallery/` and open every screenshot you take.
- Add the task's row to `KIRO_TOOLS.md` ("Parity features, built after the limit"): the Kiro tool that would run it (spec task execution from this tasks.md, plus any steering it loads), the hooks that would fire, and what actually ran.
- Hooks that fire inside Kiro: `property-tests-scene` on saves in `src/scene/` (runs `npx vitest run src/scene --passWithNoTests`), `property-tests-terrain` on saves in `src/terrain/` (`npx vitest run src/terrain --passWithNoTests`), and `spec-readme-on-save` on saves of a requirements.md (`node scripts/readme-features.mjs`). `shader-smoke` does not fire: no file under `src/render/shaders/` and not `src/render/shaders.ts` changes in this spec. Outside Kiro, run the same commands by hand.
- Steering that loads: `product.md`, `tech.md` and `structure.md` always; `shaders.md` while editing `src/render/**` (tasks 1.2 and 3.1); `look.md` while styling (task 4.1).
- No runtime dependency is added.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["0.1"] },
    { "id": 1, "tasks": ["1.1", "3.2"] },
    { "id": 2, "tasks": ["1.2", "2.1"] },
    { "id": 3, "tasks": ["3.1"] },
    { "id": 4, "tasks": ["3.3"] },
    { "id": 5, "tasks": ["4.1"] },
    { "id": 6, "tasks": ["4.2"] },
    { "id": 7, "tasks": ["4.3"] },
    { "id": 8, "tasks": ["5.1"] },
    { "id": 9, "tasks": ["5.2"] },
    { "id": 10, "tasks": ["6.1"] },
    { "id": 11, "tasks": ["6.2"] }
  ]
}
```

1.1 (`src/scene`) and 3.2 (`src/terrain/heightfield.ts`) touch different files; so do 1.2 (`src/render/renderTest.ts`) and 2.1 (`src/app`). 3.1 waits for 1.2 because both edit `renderTest.ts`. The interface tasks run one at a time because each extends `App.tsx`, `src/ui` and `scripts/e2e.mjs`, and because two e2e runs at once would share the GPU and spoil each other's timings.

## Tasks

Tick a task only when its code is in and its tests or checks pass.

- [ ] 0. Baseline
  - [ ] 0.1 Before any gallery code, measure and write into design.md ("Thumbnail timeline and budgets"): the gzipped JS size from `npm run build`; the median of three first-lit-frame runs on the built app (`npm run preview` in the background, then `node scripts/smoke.mjs --url http://127.0.0.1:4173/ --settle 0 --eval "performance.now()" --out shots/gallery/ready-before-<n>.png`, a fresh profile each run); and the check count `npm run e2e` prints. Open the three shots
    - _Requirements: 5.2, 8.1, 8.3_
    - _Test: `npm run e2e` passes (the baseline every later task compares against); the three smoke runs exit 0_

- [ ] 1. Sample data
  - [ ] 1.1 Export `deepFreeze` from `src/scene/defaults.ts` unchanged; create `src/scene/samples.ts` with `SampleId`, `SAMPLE_IDS`, `Overrides`, `SceneOverrides`, `SampleDef`, `SampleScene`, `SAMPLE_DEFS` (the six rows and descriptions in design.md, Data Models), `withOverrides`, `buildSample`, `SAMPLE_SCENES` (built and deep-frozen at module load), `sampleById` and `matchingSample`, with a header comment saying samples are overrides on `DEFAULT_SCENE` and never full `Scene` literals; create `src/scene/samples.test.ts` with the eleven tests marked 1.1 in design.md (Testing Strategy), including "P1: every sample survives the link round trip" and "every value a sample does not set equals DEFAULT_SCENE's"
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 2.5, 7.1_
    - _Test: `npx vitest run src/scene` (also run by the property-tests-scene hook on save); `npm run typecheck`_
  - [ ] 1.2 Look-dev and budgets for every sample. Add the `sample=<id>` hash option to `src/render/renderTest.ts` (the page's scene comes from `sampleById`; update the header comment). On a quiet machine (no other GPU work: no e2e or smoke run by anyone else), for each id run `node scripts/smoke.mjs --page "render-test.html#sample=<id>" --out shots/gallery/<id>-preview.png`, `--page "render-test.html#final&w=1280&h=720&sample=<id>" --out shots/gallery/<id>-final.png` and `--page "render-test.html#bench&sample=<id>" --out shots/gallery/<id>-bench.png`, and open every shot. Each sample must read at tile size (view the final scaled to 160 x 90), match its description, reach `stats.final.samples === 32` with `stats.final.elapsedMs` under 20 000 (target under 10 000) and `stats.msPerFrame` at most 33; retune any row that misses (Squall Peaks and Moon Spires were the costly ones in the Nov 28 look-dev), keeping its combination unique and its authored values on the grids. Then the originality check: every name, description, seed and view was written or chosen for Cairn and has its shot; a case-insensitive search of `src/` for the inspiring program's name finds nothing. Update the Data Models table and the measured numbers in design.md
    - _Requirements: 1.5, 1.8, 1.11_
    - _Test: the eighteen smoke runs exit 0 with the numbers above; `npx vitest run src/scene` after any retune; `npm run typecheck`_

- [ ] 2. App logic (pure, no interface yet)
  - [ ] 2.1 Create `src/app/gallery.ts` (`SAMPLES_DISMISSED_TOAST`, `sampleOpenedToast`, `sampleHint`, `withSample`, `stripShownAtStart`, `gallerySamples`; it may import the view-model types from `src/ui/types.ts`, so this task also adds `GallerySample` there, which nothing else uses yet); add `GALLERY_DISMISSED_KEY`, `loadGalleryDismissed` and `saveGalleryDismissed` to `src/app/prefs.ts`; add `EscapeTarget` and `escapeTarget` to `src/app/shortcuts.ts` (extend the objects spec's version with `galleryOpen` and `'gallery'` last if it exists, otherwise create it without `selection`). Nothing calls them yet. Tests: new `src/app/gallery.test.ts` (withSample, stripShownAtStart's four cases, the exact toast and hint texts, gallerySamples, reopening the open sample adds no undo step), new `src/app/prefs.test.ts` (the dismissed flag with a working, a missing and a throwing storage via `vi.stubGlobal`), and in `src/app/appLogic.test.ts` "every sample opens with the eye above the water" and the `escapeTarget` order for every combination of inputs, the strip last
    - _Requirements: 1.7, 2.1, 2.4, 2.6, 3.3, 3.9, 3.11, 3.12, 4.1, 4.2, 4.4, 4.5, 5.4_
    - _Test: `npx vitest run src/app`; `npm run typecheck`_

- [ ] 3. The offscreen still
  - [ ] 3.1 Add `flipRows` to `src/render/gl.ts`, and `StillResult` and `CairnRenderer.renderStill` to `src/render/renderer.ts` as specified in design.md: the preview-quality program `renderPreview` would use for the scene (`gpu.preview`, or the objects spec's `sceneProgram(gpu, PREVIEW_QUALITY, scene.objects.length > 0)` if objects is in, a null program reported as `busy`), one centred sample, fovScale 1, no brush, its own lazily created height texture and RGBA8 target in `Gpu` (deleted in `deleteGpu`, dropped with the `Gpu` on context loss), uniforms from `buildSceneUniforms(scene)` and the box top from `heightBound(heights)`, `readPixels` then `flipRows`, `previewUniformsVersion` set to -1 afterwards, and `busy` in any state but a job-free `preview` with the context up. Add the `still=<id>` hash option to `src/render/renderTest.ts` (with `w`, `h`; the live preview keeps the page's own scene; waits out `busy`; reports `stats.stillMs`, `stats.stillWaitMs`, `stats.stillStd` and `stats.previewUnchanged`; shows the still and its 256 x 144 reduction). Add "flipRows turns bottom-up rows into top-down rows" to `src/render/render.test.ts`. Run `node scripts/smoke.mjs --page "render-test.html#still=<id>" --out shots/gallery/<id>-still.png` for all six and open the shots: each still frames and looks like that sample's final from 1.2
    - _Requirements: 5.1, 5.6, 5.9_
    - _Test: `npx vitest run src/render`; the six still smokes exit 0 with `stats.previewUnchanged === true`, `stats.stillStd` above 8 and `stats.stillMs` at most 8; `npm run typecheck`_
  - [ ] 3.2 Add `BuildOptions` (`remember`) and the `__rememberedBaseKey` test hook to `buildHeightmap` in `src/terrain/heightfield.ts` (with `remember: false`, use the remembered base when it matches, never replace it), with the case "buildHeightmap with remember: false keeps the remembered base" in `src/terrain/heightfield.test.ts`. Every existing caller keeps the default
    - _Requirements: 5.6_
    - _Test: `npx vitest run src/terrain` (also run by the property-tests-terrain hook on save; P2 and P3 still pass); `npm run typecheck`_
  - [ ] 3.3 Add `Engine.isQuiet()`, `Engine.renderStill(...)` (returning `{ status: 'busy' }` while the view is not quiet, counting `ok` results) and `Engine.stillsDrawn()` to `src/app/engine.ts`; export the existing `idle` from `src/app/thumbnails.ts`; create `src/app/sampleThumbnails.ts` with the constants and `useSampleThumbnails`, following the four-step schedule in design.md (heightmaps through `buildHeightmap(sample.scene.terrain, { remember: false })`, a module cache keyed by sample id, `console.warn` once per failing sample). Nothing calls the hook yet, so the app is unchanged
    - _Requirements: 5.3, 5.5, 5.7_
    - _Test: `npm run typecheck`; `npm test`; `npm run e2e` still passes unchanged_

- [ ] 4. Interface
  - [ ] 4.1 The Samples button and the strip, hidden at start. Add `GalleryModel`, `StudioModel.gallery` and the actions `onOpenSample`, `onToggleGallery` and `onDismissGallery` to `src/ui/types.ts` exactly as in design.md. Add `ref?: Ref<HTMLButtonElement>` to `GelButtonProps` in `src/ui/controls.tsx`; draw the `samples` icon in `src/ui/icons.tsx`; add the Samples button to `src/ui/TopBar.tsx` (first in `.topbar__actions`, then a divider; `aria-expanded`, `aria-controls` while shown, its hint); create `src/ui/GalleryStrip.tsx` (tiles `sample-<id>` with `data-thumb`, the placeholder, the hint, the hidden description and `aria-current`; the close control `samples-dismiss`; focus into the strip when opened from the button and back to the button when it closes holding focus); in `src/ui/Studio.tsx` render the strip as the first child of the stage with `stage--samples` in `DesktopStudio` only, and make `sceneTitle` use `gallery.openedId`; create `src/ui/styles/gallery.css` with the Layout rules in design.md (the stage as a column, the tile sizes per height tier, the row scrolling inside the strip, the stacked editor keeping the screen's height, the top bar wrapping at ≤ 900 px in the stacked editor, the latched `[aria-expanded='true']` look) and import it in `src/ui/styles/index.css` after `studio.css`. In `src/app/App.tsx`: `galleryOpen` state starting at `false`, `closeGallery`, `matchingSample`, the `gallery` model from `gallerySamples({})` (no thumbnails yet), the three actions (opening writes the key and shows its toast), and the `escape` handler through `escapeTarget` with `galleryOpen && !narrow`. UI lab: `mockModel()` gains `gallery`, `UiLab` gains the three no-op actions and the `samples` state. In `scripts/e2e.mjs`, add `galleryChecks` (called through `section` after the layout checks) with the checks marked 4.1 in design.md, and update the file's header comment. Smoke `ui-lab.html#samples`, and the app at 1280 x 630 and 420 x 800 with `--eval` pressing `samples-button` and waiting 600 ms; look at all three
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 3.12, 3.13, 7.3, 8.3_
    - _Test: `npm run e2e` passes, with every pre-existing check unchanged (the strip starts hidden) and the new 4.1 checks passing; `npm run typecheck`; `npm test`; the three smokes exit 0_
  - [ ] 4.2 The first visit. In `src/main.tsx` read `arrivedOnLink` before `checkBootLink()` and pass it through `mount` to `App`; `App` takes the prop and starts `galleryOpen` at `stripShownAtStart({ arrivedOnLink, dismissed: loadGalleryDismissed() })`. In `scripts/e2e.mjs`: `run()` and `openApp` write the dismissed key with `addInitScript` before the page loads, `openApp` gains `{ gallery: true }` to skip it, and `galleryChecks` gains the checks marked 4.2 in design.md (the strip at `ready` from the first layout, persistence after an open and after Dismiss, link arrivals, throwing storage, the phone first visits, a sample's link on a phone). Smoke the app on a first visit at 1440 x 900 (the strip shows) and on `index.html#scene=<a sample's payload>` at 390 x 844 (no strip); look at both
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 6.1, 6.2, 6.3, 6.4, 7.1, 7.2, 8.3_
    - _Test: `npm run e2e` passes, with every pre-existing check unchanged and the new 4.2 checks passing; `npm run typecheck`; `npm test`; the smokes exit 0_
  - [ ] 4.3 Thumbnails. In `App.tsx` call `useSampleThumbnails(engine, ready && !narrow && galleryOpen)` and pass the result to `gallerySamples`; in `src/main.tsx` add the `readyAt` and `stills` test hooks to `window.__cairn`. Add the e2e checks marked 4.3 in design.md (all six ready within 5 s of `readyAt`, recorded as `metrics.sampleThumbsMs`; six distinct, non-flat 256 x 144 images and exactly six stills; an orbit drag at 30 fps or better with no still during it; the canvas unchanged by the stills; no still on a phone; no request outside the app's origin). Then on the built app (`npm run build`, `npm run preview` in the background): `node scripts/smoke.mjs --url http://127.0.0.1:4173/ --wait "document.querySelectorAll('[data-thumb=ready]').length === 6" --eval "performance.now() - window.__cairn.readyAt" --out shots/gallery/thumbs-built.png`, three runs; record the median in design.md and look at the strip in the shots
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 6.1, 8.2_
    - _Test: `npm run e2e` passes with the new 4.3 checks; `npm test`; the built-app median is under 3000 ms_

- [ ] 5. Showcase refreshes (cuttable; cut 5.2 first)
  - [ ] 5.1 Atmosphere. Needs the atmosphere spec's tasks through 5.2 ticked (fog in the shader and the Air tab). Add `sky.atmosphere` overrides to Squall Peaks and Frost Table (starting values in design.md, Showcase plan) and the test "at least two samples use a non-default atmosphere" (with `isDefaultAtmosphere`) to `src/scene/samples.test.ts`. Re-run 1.2's three smokes and 3.1's still smoke for both samples on a quiet machine, look at the shots, retune, and update the table, the descriptions if the look changed, and the numbers in design.md
    - _Requirements: 1.3, 1.8, 1.9, 5.1_
    - _Test: `npx vitest run src/scene`; the smokes meet 1.2's numbers; `npm run e2e` passes (the thumbnail checks see the new looks)_
  - [ ] 5.2 Objects. Needs the objects spec implemented; cut with it. Add `objects` overrides to Frost Table and Obsidian Shore (design.md, Showcase plan; at most four objects and one `clearGlass` each) and the test "at least two samples place objects, at most four and one glass in any sample" to `src/scene/samples.test.ts`. Check that `renderStill` uses the objects program for these samples and seats the objects on the still's own heightmap: `render-test.html#still=frostTable` must show the cairn on the summit (record `stats.stillWaitMs`). Re-run 1.2's three smokes and the still smokes for both samples, look at the shots, retune, and update design.md. Measure the time until all six thumbnails are ready on the built app with a fresh profile (as in 4.3): if the object samples miss 3 s because their program is still compiling, record the numbers and ask the builder whether to accept it or have the objects preview program compile first
    - _Requirements: 1.3, 1.8, 1.10, 5.1, 5.5, 5.7_
    - _Test: `npx vitest run src/scene`; the still shots show the objects; the smokes meet 1.2's numbers; `npm run e2e` passes; the thumbnail time is recorded_

- [ ] 6. Docs and verification
  - [ ] 6.1 Update the docs listed in design.md ("Docs touched"): `docs/architecture.md`, `.kiro/steering/tech.md` (test table, e2e count, measured budgets), `.kiro/steering/structure.md` (layout tree, ownership row for `src/scene/samples.ts`, test table and counts, "every test file" wording), `.kiro/steering/product.md` (the Scope status line), `.kiro/specs/renderer/design.md`, `.kiro/specs/terrain/design.md` and `.kiro/specs/app-shell/design.md`; record the gzipped JS size against 0.1's; check that `KIRO_TOOLS.md` has a row for every task done; once 4.1 to 4.3 are ticked, run `node scripts/readme-features.mjs`
    - _Requirements: 8.1_
    - _Test: `node scripts/readme-features.mjs --check` exits 0; `npm test`; `npm run build` (JS under 400 kB gzipped)_
  - [ ] 6.2 Built-app check. `npm run build` and `npm run preview`, then: three first-lit-frame runs as in 0.1 (median under 3 s, compared with 0.1's, plus `readyAt`), the time until all six thumbnails are ready (median under 3 s after `ready`), a request log with no request outside the app's origin through boot, opening a sample, Copy link and reopening the link, and screenshots of the first visit and of each sample opened, all looked at. After the builder pushes (the agent does not push), on the Pages site in a private window: the strip appears, a sample opens, Copy link reopens it in a second private window, and the link opens on a phone with no gallery and the sample's name as the title
    - _Requirements: 4.1, 5.2, 5.5, 6.2, 7.1, 7.2, 8.1, 8.2_
    - _Test: the measurements meet the numbers above; the deployed-site check is recorded in `KIRO_LOG.md` with the date_
