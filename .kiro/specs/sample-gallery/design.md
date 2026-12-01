# Design: Sample gallery

## Overview

Six samples live in `src/scene/samples.ts`. Each is authored as overrides on `DEFAULT_SCENE` and built through `normalizeScene`, so every field a sample leaves alone, including the ones later specs add (`objects`, `terrain.shape`), takes its default and nothing has to be rewritten when they land. One surface shows them: a strip of six tiles at the top of the stage, above the viewport's screen. It is shown on a first visit that did not arrive on a link, and the Samples button in the top bar shows and hides it at any time. Opening a sample is one ordinary undo step (`updateScene(() => withSample(sample))`), so links, undo and P1 behave exactly as for any other scene.

Each tile shows a 256 x 144 still of the sample itself, rendered by the live `CairnRenderer` with the scene shader's preview program into an offscreen target and read back asynchronously (`startStill`, then `readStill` once the GPU is done), so it shows the sky, sun, haze, water, material, atmosphere and objects, with no second shader, no second WebGL context and no main-thread wait for the GPU. Stills are made only after the first lit frame, only while the strip is shown outside the phone viewer, one step per idle callback, and a heightmap or a still starts only while the view is quiet; until then a tile shows its sky preset's swatch. The phone viewer shows no gallery at all.

No runtime dependency is added and no network request is made: the samples are a few kilobytes of overrides and text in the bundle, and the thumbnails are rendered on the visitor's GPU.

Built on Nov 29 (after atmosphere and objects). Where the code differs from the revised design, this file now describes the code; the differences are listed under "Implementation notes" at the end, before the Review response.

## Decisions this design follows

- `docs/reviews/spec-review/decisions.md` item 1: the gallery is third (after atmosphere and objects) and every task leaves the app typechecking, tested and working. Item 2: new scene blocks are required in memory and left out of links at their defaults; samples are built from `DEFAULT_SCENE`, so they inherit those blocks. Item 4: the racks cannot grow; the strip takes height from the stage, never from a rack, so it does not compete with the atmosphere's Sun | Air tab or the objects' Objects page. Item 7: Escape leaves a render first, then clears an object selection, then closes the gallery. Item 8: samples from `DEFAULT_SCENE` with overrides; thumbnails that show sky, water and material within the first-lit-frame budget; samples refreshed to show atmosphere and objects once those exist (tasks 5.1 and 5.2).
- The atmosphere spec as being implemented on Nov 29 (read from the working tree, its tasks 1 to 5.1 ticked): `SkyState.atmosphere: AtmosphereState` is required, `DEFAULT_ATMOSPHERE` is exported from `src/scene/defaults.ts` and is neutral (coverage 0.5 is the preset's own deck, fog density 0), `linkJson` in `src/scene/serialize.ts` leaves the block out of a link at its default, `isDefaultAtmosphere` is exported from `src/scene/validate.ts`, `buildSceneUniforms` reads the block, the ground fog is in the shader (`groundFog` and `applyAtmosphere` in `sky.glsl`, pixel-identical at the default), and `withSkyPreset` in `src/app/skySun.ts` applies a preset's sun, haze and atmosphere in one step. Its reusable rack mechanism, `PagedSlab` in `src/ui/controls.tsx` (a switch in a slab head that pages the slab's body), and the Air page built with it (its task 5.2) are in progress. The gallery is not a rack page and takes no rack height, so it neither uses nor competes with `PagedSlab`; it needs nothing from atmosphere until task 5.1, which only adds overrides.
- The objects spec as built on Nov 29: `Scene.objects` is a required array of at most 12 `SceneObject` (`kind`, `material`, `u`, `v`, `lift`, `size`, `yaw`), `DEFAULT_SCENE.objects` is `[]`, `buildSceneUniforms` packs the objects and the renderer seats them on the CPU (`seatObjects` over the heights it is given), scenes with objects use a second program (`#define OBJECTS 1`) that compiles in the background after the first frame in a fixed order (`warmPrograms`: the plain final first, then the objects preview, then the objects final, unless the Objects page or a scene with objects asks for them first), and `escapeTarget` in `src/app/shortcuts.ts` already ordered Escape as link fallback, render, object selection. The gallery appended an optional `galleryOpen` and `'gallery'` last. A still of a sample with objects uses the objects preview program once that background compile has finished, and never starts it itself (`stillObjectsProgram`), so the order that protects a render pressed soon after load is unchanged.
- The terrain-shaping spec as revised (working tree) relies on two names from this design and keeps them working: `buildHeightmap(terrain, { remember: false })` with the `__rememberedBaseKey()` test hook, and stills cached by sample id in `src/app/sampleThumbnails.ts`; it cites Requirement 1.8 as the per-sample render budget.

## Architecture

```mermaid
flowchart LR
  subgraph scene["src/scene (pure)"]
    DF["defaults.ts\nDEFAULT_SCENE, deepFreeze"]
    SD["samples.ts\nSAMPLE_DEFS -> SAMPLE_SCENES\nwithOverrides, sampleById, matchingSample"]
    DF --> SD
  end
  subgraph terrain["src/terrain"]
    HF["heightfield.ts\nbuildHeightmap(terrain, { remember: false })"]
  end
  subgraph render["src/render"]
    RS["renderer.ts\nCairnRenderer.startStill, readStill"]
    GL["gl.ts\nflipRows"]
    RS --> GL
  end
  subgraph app["src/app"]
    TH["sampleThumbnails.ts\nuseSampleThumbnails"]
    EN["engine.ts\nisQuiet, startStill, readStill, stillsDrawn"]
    GA["gallery.ts\nwithSample, gallerySamples,\nstripShownAtStart, toasts, hints"]
    PR["prefs.ts\ncairn.gallery.dismissed"]
    SC["shortcuts.ts\nescapeTarget"]
    AP["App.tsx\ngalleryOpen, arrivedOnLink"]
  end
  subgraph ui["src/ui (presentational)"]
    TB["TopBar.tsx\nSamples button"]
    GS["GalleryStrip.tsx"]
    ST["Studio.tsx\nsceneTitle, stage--samples"]
  end
  MT["main.tsx\narrivedOnLink = readSceneLink() before checkBootLink()"] --> AP
  SD --> GA
  SD --> TH
  HF --> TH
  TH --> EN --> RS
  GA --> AP
  PR --> AP
  SC --> AP
  AP -- "StudioModel.gallery" --> ST
  ST --> TB
  ST --> GS
  TB -- "onToggleGallery()" --> AP
  GS -- "onOpenSample(id), onDismissGallery()" --> AP
  AP -- "updateScene(() => withSample(sample))" --> STORE["scene store"]
```

Dependency direction is unchanged (`structure.md`): `src/scene/samples.ts` imports only `src/scene`; `src/ui` imports only its own view-model types (sample ids are plain strings there); `src/app` wires the rest.

## Components and Interfaces

### `src/scene/defaults.ts`

`deepFreeze` (today module-private) is exported unchanged, so `samples.ts` freezes the built samples the same way `DEFAULT_SCENE` is frozen.

```ts
export function deepFreeze<T>(value: T): T;
```

### `src/scene/samples.ts` (new)

```ts
/**
 * The sample gallery's six ready-made scenes. Each is authored as overrides on DEFAULT_SCENE
 * and built through normalizeScene, so fields added by later specs take their defaults and a
 * sample never has to be rewritten when the Scene grows. Never write a full Scene literal here.
 */
import { DEFAULT_SCENE, deepFreeze } from './defaults';
import type { Scene } from './types';
import { normalizeScene, scenesEqual } from './validate';

export type SampleId = 'squallPeaks' | 'rustPlateau' | 'obsidianShore' | 'frostTable' | 'duneLagoons' | 'moonSpires';
/** Display order. */
export const SAMPLE_IDS: readonly SampleId[];

/** A deep partial of T in which arrays (strokes, objects) replace the base array whole. */
export type Overrides<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { readonly [K in keyof T]?: Overrides<T[K]> }
    : T;
/** What a sample changes on DEFAULT_SCENE. The version field is never overridden. */
export type SceneOverrides = Overrides<Omit<Scene, 'v'>>;

export interface SampleDef {
  readonly id: SampleId;
  readonly name: string;
  readonly description: string;
  readonly overrides: SceneOverrides;
}

export interface SampleScene {
  readonly id: SampleId;
  readonly name: string;
  readonly description: string;
  /** normalizeScene(withOverrides(DEFAULT_SCENE, overrides)); deep-frozen. */
  readonly scene: Scene;
}

/** The authored table (Data Models below), in SAMPLE_IDS order. */
export const SAMPLE_DEFS: readonly SampleDef[];

/**
 * base with overrides applied: plain objects merge key by key, arrays and primitives replace.
 * Pure; never mutates base or overrides (both may be frozen).
 */
export function withOverrides(base: Scene, overrides: SceneOverrides): Scene;

/** One built sample: normalizeScene(withOverrides(DEFAULT_SCENE, def.overrides)), deep-frozen. */
export function buildSample(def: SampleDef): SampleScene;

/** Every sample, built once at module load (six normalizeScene calls, well under 1 ms). */
export const SAMPLE_SCENES: readonly SampleScene[];

export function sampleById(id: string): SampleScene | undefined;

/**
 * The sample this scene shows, whatever its camera (the store's onlyCameraDiffers rule:
 * scenesEqual({ ...scene, camera: s.scene.camera }, s.scene)), or null.
 */
export function matchingSample(scene: Scene): SampleScene | null;
```

There is deliberately no hand-written `Scene` literal: `SceneOverrides` is checked by TypeScript (a misspelt key or a wrong id fails `npm run typecheck`), and any field a later spec adds is filled from `DEFAULT_SCENE` by `withOverrides` and `normalizeScene`. When objects land, `SceneOverrides` gains `objects?: SceneObject[]` by itself, because it is derived from `Scene`.

### `src/terrain/heightfield.ts`

`buildHeightmap` gains an optional second parameter, so a sample's heightmap can be built without evicting the remembered base of the open scene (the memo `lastBase` that turns undo, redo and link rebuilds into a copy plus stroke replay). The terrain spec owns this module; task 3.2 makes the change and task 6.1 records it in `docs/architecture.md` and the terrain design.

```ts
export interface BuildOptions {
  /**
   * false: use the remembered base when it matches this terrain, but never replace it
   * (sample stills). Default true.
   */
  remember?: boolean;
}
export function buildHeightmap(terrain: TerrainState, opts?: BuildOptions): Float32Array;

/** Test hook: "seed:preset" of the remembered base, or null. */
export function __rememberedBaseKey(): string | null;
```

Stills go through `buildHeightmap`, the path the live app uses, so when terrain shaping makes it shape-aware the stills follow with no change here (X9).

### `src/render/gl.ts` and `src/render/renderer.ts`

```ts
// gl.ts
/** readPixels rows run bottom-up; image rows run top-down. Returns a new top-down copy. */
export function flipRows(pixels: Uint8Array, width: number, height: number): Uint8ClampedArray;
```

```ts
// renderer.ts
export type StillResult =
  | { status: 'ok'; width: number; height: number; pixels: Uint8ClampedArray } // top-down, display-ready sRGB RGBA
  | { status: 'busy' }   // a render job exists, the mode is not 'preview', the context is lost, or the
                         // objects program this scene needs has not finished compiling yet: try again later
  | { status: 'failed' }; // disposed, or the upload, draw or readback threw

// new public methods of CairnRenderer
/**
 * Draws one still of `scene` over `heights` into an offscreen width x height RGBA8 target with the
 * preview-quality scene program renderPreview would use for that scene (the same shader source as
 * every frame; one centred sample; fovScale 1, so it frames exactly what a final render of that
 * scene frames; no brush ring), then queues its readback into a pixel-pack buffer with a fence and
 * flushes. The main thread never waits for the GPU. A still started while another is in flight
 * replaces it. Width and height are clamped to [16, 1024].
 */
startStill(scene: Scene, heights: Float32Array, width: number, height: number): 'started' | 'busy' | 'failed';
/** The started still's pixels: 'pending' until its fence has signalled (ask again in a later task). */
readStill(): StillResult | { status: 'pending' };
/** startStill and a blocking readback in one call (render-test.html#still=, which times both paths). */
renderStill(scene: Scene, heights: Float32Array, width: number, height: number): StillResult;
```

`Gpu` gains `stillHeightTex`, `stillTarget` and `stillBuffer` (created on first use, deleted in `deleteGpu`, dropped with the `Gpu` on context loss; a readback in flight on a lost context reads as `busy` and the still is drawn again). Every per-scene GPU input of a still comes from its two arguments, through the functions the live path uses: `buildSceneUniforms(scene)` and `applySceneUniforms` (the objects packed by them and seated with `seatObjects(u.obj, u.objCount, heights)`), the still's own height texture uploaded with `uploadHeights`, and the terrain-box top `heightBound(heights)`. The per-frame uniforms are set as `renderPreview` sets them, with `uTanHalfFov = tanHalfFov` (fovScale 1), `uImageSize = (w, h)`, `uPixelScale = 1`, `uJitter = (0.5, 0.5)`, `uSeed = 0`, and `applyBrushUniforms(p, null)`. Afterwards the program's entry in `programVersions` (the per-program record of which live uniforms it holds) is deleted, so the next preview frame applies the live uniforms again; the live height texture is bound back on unit 0. The program is `gpu.preview` for a scene without objects; for one with objects it is the objects preview program once it is linked (`stillObjectsProgram`: `busy` while the background compile has not finished; the plain program if that compile failed, or without the parallel-compile extension until the live scene has linked it, so the thumbnail then lacks its objects rather than blocking the page for seconds).

Why the preview program and not the final one: the final program is compiled in the background after the first preview frame (a blocking compile takes 1.9-3.3 s on this GPU on `render-test.html#compile`), so stills from it would wait that long after the first lit frame on a cold profile, while the preview program is linked before the first lit frame. Both compile the same source (`shaders.md`); a 512 x 288 preview-quality still reduced to 256 x 144 matches the look of the sample's final render (task 1.2 and 3.1 shots, `shots/gallery/<id>-final.png` and `<id>-still.png`, looked at side by side on Nov 29).

Why the readback is asynchronous: a blocking `readPixels` of a 512 x 288 still waits for the GPU to draw it. On Nov 29 that cost 7.8-15.6 ms of main-thread time per still (`stats.stillSyncMs`, median of five, the six samples) and 21 ms for Obsidian Shore with its chrome and glass, against the 8 ms of Requirement 5.9. Drawing in one idle callback and reading the pixel-pack buffer in a later one costs 1.7-2.7 ms (median; at most 3.3 ms) for every sample, objects included.

`render-test.html` (`src/render/renderTest.ts`) gains two hash options (and its header comment lists them):

- `sample=<id>`: the page's scene starts from `sampleById(id).scene` instead of the default scene or a `scene=` link; the other scene keys still override it, which is how the look-dev variants were tried (`#sample=frostTable&fog=0.6&el=7`). Used for the per-sample budgets: `render-test.html#sample=<id>`, `#bench&settle&sample=<id>` and `#final&w=1280&h=720&sample=<id>`.
- `still=<id>` (with `w` and `h`, default 512 x 288; an unknown or missing id means the first sample; `settle` waits until no scene program compiles before timing): the live preview shows the page's own scene, and the still is of the named sample over its own `buildHeightmap(sample.scene.terrain, { remember: false })`, so a still that leaked state into the live frame would show. The page draws the preview and reads a checksum of the canvas, calls `renderStill` until it is not `busy` (up to 60 s, keeping the background compiles moving), then five times makes a still the app's way (`startStill`, then `readStill` on later frames) and once more with the blocking `renderStill`, draws the preview again and reads it back, and shows the still at 512 x 288 with its 256 x 144 reduction beside it over the canvas. It reports `stats.stillMs` (median main-thread time of the app's two calls), `stats.stillSyncMs` (median of the blocking call), `stats.stillWaitMs` (time spent `busy` first), `stats.stillStd` (luma standard deviation of the still, a not-blank check) and `stats.previewUnchanged` (the two checksums match).

### `src/app/engine.ts`

```ts
/**
 * True when nothing is moving: no final render job, status idle, renderer in 'preview', no
 * pointer held on the viewport, no sculpt stroke or object drag, no orbit, pinch or zoom input
 * pending, nothing waiting to be drawn (dirty false), the resting frame already sharpened
 * (settled true), and no preview frame drawn in the last SETTLE_MS (160 ms).
 */
isQuiet(): boolean;

/** renderer.startStill(...) while isQuiet(); 'busy' otherwise. Does not mark the view dirty. */
startStill(scene: Scene, heights: Float32Array, width: number, height: number): 'started' | 'busy' | 'failed';

/** renderer.readStill(); counts the 'ok' results (stillsDrawn). */
readStill(): StillResult | { status: 'pending' };

/** Test hook: stills read back since boot (provisional ones included). */
stillsDrawn(): number;
```

The engine's selection rule (objects spec) matters here too: `followSelection` keeps the selected index only when the objects were edited in place (`editedInPlace` in `src/app/objectEdits.ts`: as many objects, the same kind at the index, every other object unchanged), so a whole new set of objects, such as a sample's, never inherits the selection; and `onOpenSample` clears it first anyway (verification round, G2).

### `src/app/thumbnails.ts` and `src/app/sampleThumbnails.ts` (new)

`thumbnails.ts` exports its existing `idle(fn)` helper unchanged (`requestIdleCallback` with a 600 ms timeout, or a 30 ms timer), so preset tiles and sample tiles are scheduled the same way and interleave. Both encode on 2D canvases created with `{ willReadFrequently: true }`, which Chrome keeps in main memory: an accelerated canvas made `putImageData` and `toDataURL` wait on the GPU process, which is busy compiling the plain final program in the first seconds after the first lit frame, and the first preset tile's encode was a 0.8-1.1 s long task there on a cold profile (verification round, N1); with main-memory canvases that task is 0.06-0.28 s.

```ts
// sampleThumbnails.ts
/** Size of the rendered still (2x supersampled) and of the thumbnail it is reduced to. */
export const STILL_WIDTH = 512;
export const STILL_HEIGHT = 288;
export const THUMB_WIDTH = 256;
export const THUMB_HEIGHT = 144;
/** Failed attempts (a 'failed' still or an encoding error) after which a sample keeps its placeholder. */
export const MAX_STILL_ATTEMPTS = 3;

/**
 * JPEG data URLs (quality 0.85) of the samples' stills, filling in while `enabled`, each with
 * `partial` true while it is the provisional still of a sample without its objects. Cached for
 * the page load in module-level Maps keyed by stillKey(sample) (gallery.ts: the sample id and its
 * terrain shape, added by terrain shaping), so hiding and showing the strip, or
 * switching layouts, never renders a still again.
 */
export function useSampleThumbnails(engine: Engine, enabled: boolean): Partial<Record<SampleId, SampleThumb>>;
/** Test hook (window.__cairn.partialStills): provisional stills read back this page load. */
export function partialStillsDrawn(): number;
```

The schedule, one step per `idle()` callback, in `SAMPLE_IDS` order (a busy sample moves to the back of the queue), for samples not yet cached and not given up:

1. If `enabled` is false, stop (the effect runs again when it turns true; cached thumbnails stay).
2. If a still is waiting for its readback, call `engine.readStill()`: on `pending` schedule the next idle callback; on `ok`, put the pixels on a 512 x 288 canvas, draw that onto a 256 x 144 canvas (`imageSmoothingQuality = 'high'`), take `toDataURL('image/jpeg', 0.85)` (6-12 kB each), cache it, drop the heightmap and publish; on `failed`, or an exception while encoding, count a failed attempt (`console.warn` once per sample, never `console.error`; at `MAX_STILL_ATTEMPTS` give up on that sample for the page load); on `busy` (the context was lost meanwhile) the sample is simply drawn again. The two canvases are created once per module.
3. Otherwise, if `engine.isQuiet()` is false, look again after 120 ms and the next idle callback, without counting an attempt, so neither a heightmap build nor a still starts during a drag.
4. If the first sample in the queue has no heightmap yet, build it with `buildHeightmap(sample.scene.terrain, { remember: false })` (50-86 ms on Nov 29) and schedule the next step.
5. Otherwise call `engine.startStill(sample.scene, heights, STILL_WIDTH, STILL_HEIGHT)`. On `started` the next step reads it back. On `busy` (its objects program is still compiling, or a render is shown) move the sample to the back of the queue and try again after 250 ms and the next idle callback, without counting an attempt, so the samples without objects are not held up and a sample with objects waits for its program instead of giving up. On `failed` count a failed attempt.
6. A sample with objects that is `busy` and has no provisional still yet gets one at once: `engine.startStill({ ...sample.scene, objects: [] }, ...)`, which the plain preview program draws (always linked); its readback goes to the provisional cache, the heightmap is kept and the sample stays in the queue, so the full still replaces it when the objects program is linked. A render shown or a lost context makes that call `busy` too, and nothing is drawn. So on a cold shader cache every tile shows its sky, land, water and material within the 3 s, and the objects arrive with the full still (verification round, G1).

### `src/app/gallery.ts` (new, pure)

```ts
export const SAMPLES_DISMISSED_TOAST = 'Samples stay in the top bar.';
/** "Opened <name>. Undo returns to your scene." */
export function sampleOpenedToast(name: string): string;
/** "<name>: <description> One click opens it; Undo returns to your scene." */
export function sampleHint(sample: Pick<SampleScene, 'name' | 'description'>): string;
/** The scene after opening a sample: the sample itself, with the eye kept clear of its water. */
export function withSample(sample: SampleScene): Scene; // keepEyeAboveWater(sample.scene)
/** Whether the strip is shown when the page loads: not after a link, not once dismissed. */
export function stripShownAtStart(s: { arrivedOnLink: boolean; dismissed: boolean }): boolean;
/** A sample's thumbnail: a JPEG data URL, and whether it is the provisional still without its objects. */
export interface SampleThumb { url: string; partial: boolean }
/** The view-model tiles, in SAMPLE_IDS order, with placeholders and any thumbnails ready so far. */
export function gallerySamples(thumbs: Partial<Record<SampleId, SampleThumb>>): GallerySample[];
```

### `src/app/prefs.ts`

The same guarded `localStorage` pattern as `loadPrefs` and `savePrefs`:

```ts
export const GALLERY_DISMISSED_KEY = 'cairn.gallery.dismissed';
/** True when the key holds '1'; false when it is missing, or storage is unavailable or throws. */
export function loadGalleryDismissed(): boolean;
/** Writes '1'; a storage that throws is ignored. */
export function saveGalleryDismissed(): void;
```

### `src/app/shortcuts.ts`

Escape precedence is one pure function, used by `App.tsx`'s `escape` handler (decisions.md item 7). The objects spec had already added it, so the gallery appended an optional `galleryOpen` and `'gallery'` last (optional, so callers that know nothing of the strip keep their meaning).

```ts
export type EscapeTarget = 'linkFallback' | 'render' | 'selection' | 'gallery';
export function escapeTarget(state: {
  linkFallback: boolean;
  renderPhase: RenderStatus['phase'];
  selection: number | null; // objects spec
  galleryOpen?: boolean;    // the strip is on screen (never in the phone viewer)
}): EscapeTarget | null;
// The first that applies: the link fallback, a running or finished render, an object selection, the strip.
```

### `src/main.tsx`

`boot()` starts with `const arrivedOnLink = readSceneLink().status !== 'none'`, before `checkBootLink()` (which clears an unreadable hash) and before `syncUrlWithScene()` can rewrite the address, and passes it to `App` on both mounts: `mount(root, engine, ready, arrivedOnLink)` renders `<App engine={engine} ready={ready} arrivedOnLink={arrivedOnLink} />`. In `onFirstFrame`, `window.__cairn` gains four test hooks: `readyAt` (the `performance.now()` of the first lit frame), `readyCanvas` (the canvas's CSS size that frame was drawn at, read in the same callback, so e2e can tell whether the canvas resized after it), `stills: () => engine.stillsDrawn()` and `partialStills: () => partialStillsDrawn()`.

### `src/app/App.tsx`

- Props: `{ engine: Engine; ready: boolean; arrivedOnLink?: boolean }` (false when left out).
- State: `galleryOpen`, initialised with `stripShownAtStart({ arrivedOnLink, dismissed: loadGalleryDismissed() })`, so the strip is part of the first layout; a ref mirrors it for the memoised actions.
- `closeGallery(withToast: boolean)`: `setGalleryOpen(false)`, `saveGalleryDismissed()`, and `showToast(SAMPLES_DISMISSED_TOAST)` when `withToast`.
- `const sampleThumbs = useSampleThumbnails(engine, ready && !narrow && galleryOpen)`.
- `const opened = useMemo(() => matchingSample(scene), [scene])`.
- `gallery: GalleryModel = { samples: gallerySamples(sampleThumbs), open: galleryOpen, openedId: opened?.id ?? null }` (memoised on its inputs, so a camera move rebuilds nothing but `matchingSample`).
- Actions:
  - `onOpenSample(id)`: `sampleById(id)`, unknown ids ignored; `engine.setSelection(null)` (as `onDeleteObject` does first: the sample's objects are not the one the user picked); `updateScene(() => withSample(sample))` (one undo step; `Engine.onStore` leaves any render on the store change); `saveGalleryDismissed()`; `showToast(sampleOpenedToast(sample.name))`. The strip stays open.
  - `onToggleGallery()`: `closeGallery(false)` when open, else `setGalleryOpen(true)`.
  - `onDismissGallery()`: `closeGallery(true)`.
- `escape` handler: `switch (escapeTarget({ linkFallback: linkFallback !== null, renderPhase: status.phase, galleryOpen: galleryOpen && !narrow }))`: `'linkFallback'` → `setLinkFallback(null)`, `'render'` → `engine.backToEdit()`, `'selection'` → as the objects spec wrote it, `'gallery'` → `closeGallery(true)`. Escape reaches this handler in the phone viewer too (`shortcutFor` returns it before the editing check), hence `!narrow`.
- The phone viewer never renders the strip, so `galleryOpen` simply carries over when the layout switches back (Requirement 6.3).

### `src/ui/types.ts` (exact additions)

`GallerySample` lands with task 2.1, because `gallerySamples` returns it; nothing requires it yet, so the build is unchanged. `GalleryModel`, `StudioModel.gallery` and the three actions land together with the App wiring and the UI lab in task 4.1.

```ts
export interface GallerySample {
  /** A SampleId (src/scene/samples.ts), as a plain string so src/ui does not import sample data. */
  id: string;
  name: string;
  /** One line; the tile's accessible description. */
  description: string;
  /** Hint-strip text while the pointer or focus is on the tile. */
  hint: string;
  /** CSS background shown until the thumbnail is ready: the sample's sky swatch. */
  placeholder: string;
  /** JPEG data URL of the sample's still, once rendered. */
  thumbnail?: string;
  /** The thumbnail is the provisional still without the sample's objects (their program still compiling). */
  thumbnailPartial?: boolean;
}

export interface GalleryModel {
  samples: readonly GallerySample[];
  /** The strip is shown (desktop studio and stacked editor; the phone viewer never shows it). */
  open: boolean;
  /** Id of the sample the open scene equals apart from the camera, or null. */
  openedId: string | null;
}

// StudioModel gains (required):
//   gallery: GalleryModel;
// StudioActions gains:
//   onOpenSample(id: string): void;
//   /** The Samples button: shows the strip, or hides it without a toast. */
//   onToggleGallery(): void;
//   /** The strip's close control: hides it with the "Samples stay in the top bar." toast. */
//   onDismissGallery(): void;
```

### `src/ui` components

- `GelButton` (`src/ui/controls.tsx`): `GelButtonProps` gains `ref?: Ref<HTMLButtonElement>` (React 19 passes `ref` as a prop; the existing `{...rest}` spread hands it to the `<button>`). `aria-expanded` and `aria-controls` already pass through `rest`, because `GelButtonProps` extends `ButtonHTMLAttributes`.
- `src/ui/icons.tsx`: a new `samples` glyph drawn for Cairn (three framed landscape cards stacked like prints, the front one with a peak and a sun), in the same 20 x 20 stroke style.
- `src/ui/TopBar.tsx`: new props `samplesOpen: boolean`, `samplesRef: Ref<HTMLButtonElement>`, `onToggleSamples(): void`. The Samples button is the first item in `.topbar__actions`, followed by a `.topbar__divider`: `<GelButton icon="samples" label="Samples" testId="samples-button" ref={samplesRef} aria-expanded={samplesOpen} aria-controls={samplesOpen ? 'samples-strip' : undefined} hint="Samples: six ready-made scenes to start from. One click opens one; Undo returns to your scene." onClick={onToggleSamples} />`.
- `src/ui/GalleryStrip.tsx` (new): `GalleryStrip({ samples, openedId, returnFocusTo, onOpen, onDismiss })`, memoised. `<section id="samples-strip" className="gallery-strip" data-testid="samples-strip" aria-label="Samples">` holding an engraved vertical "Samples" label (`aria-hidden`), a row of six tiles, and a close `GelButton` (`shape="round"`, `size="sm"`, `icon="close"`, `testId="samples-dismiss"`, `aria-label="Hide samples"`, hint "Hide samples. The Samples button in the top bar brings them back."). Tiles: `<button className="tile tile--sample">` with `data-testid="sample-<id>"`, `data-thumb="ready"`, `"partial"` (the provisional still) or `"pending"`, `data-hint={hint}`, `aria-describedby` pointing at a span with the description (the spans sit together after the row, outside the buttons, so each button is named by its sample's name alone, in a container with the `hidden` attribute: `aria-describedby` still reads hidden text, and the region then exposes only the tiles and the close control instead of the six descriptions a second time as one run-on text, verification round G4), and `aria-current="true"` plus `is-active` on the tile whose id equals `openedId`. Inside: `.tile__img` with the thumbnail as `background-image`, or with `is-pending` and the placeholder as an inline `background` until it is ready; `.tile__caption` with the name. On mount (a layout effect), when focus is on `returnFocusTo.current` (the strip was opened from the button), focus moves to the first tile; when it unmounts while it holds the focus (checked in the layout effect's cleanup, before the nodes leave the document), focus moves to `returnFocusTo.current`. It handles no keys itself: Escape goes through `escapeTarget`.
- `src/ui/Studio.tsx`: `sceneTitle(model)` returns the name of the sample whose id is `model.gallery.openedId` when there is one. `DesktopStudio` holds `const samplesRef = useRef<HTMLButtonElement>(null)`, passes it to `TopBar` and `GalleryStrip`, renders the stage as `<main className={model.gallery.open ? 'stage stage--samples' : 'stage'}>` and `{model.gallery.open && <GalleryStrip ... />}` as its first child, before `Screen`. `PhoneStudio` renders neither.
- `src/ui/styles/gallery.css` (new), imported by `src/ui/styles/index.css` right after `studio.css`. Rules in Layout below.
- UI lab: `src/ui/lab/mockData.ts` `mockModel()` gains a `gallery` with six mock samples (mock names and sky-swatch placeholders, two of them with a painted SVG data-URL "thumbnail", `mockGallery()`, never the real table), `open: false`, `openedId: null`; `src/ui/lab/UiLab.tsx` gains no-op `onOpenSample`, `onToggleGallery` and `onDismissGallery` and a state `samples` (`STATES` and `modelFor`) with the strip open and the second mock sample current.

## Layout

The strip takes no rack height (decisions.md item 4). Measured on Nov 29 with `node scripts/smoke.mjs --width W --height H --eval ...` (shots in `shots/sample-gallery-revision/`): the space the 16:9 frame leaves above and below itself inside the canvas.

| Window | Canvas (CSS px) | Frame | Spare height | Strip + gap at that tier | Frame keeps its size |
| --- | --- | --- | --- | --- | --- |
| 1440 x 900 | 796 x 752 | 796 x 448 | 304 | at most 84 + 8 | yes |
| 1280 x 630 | 644 x 509 | 644 x 362 | 147 | at most 68 + 8 | yes |
| 1093 x 551 | 537 x 435 | 537 x 302 | 133 | at most 54 + 8 | yes |
| 1280 x 541 | 644 x 425 | 644 x 362 | 63 | at most 54 + 8 | yes, by 1 px (not a tested size) |

A window much wider than 16:9 in the stage (for example 1600 x 700) has little spare height and the frame shrinks by up to the strip's height while the strip shows; that is allowed (Requirement 3.6 names the sizes that must not change).

| Layout | Strip |
| --- | --- |
| Desktop studio (three columns) | `.stage` becomes a flex column with an 8 px gap (a single `.screen` child lays out as before). The strip is its first child, full stage width; the screen keeps `flex: 1` and loses the strip's height; the canvas re-fits through the engine's existing `ResizeObserver`, and the frame guides follow `getFrameFit()`. |
| Stacked editor (fine pointer, ≤ 900 px wide or ≤ 540 px tall) | The stage's fixed height (`clamp(200px, calc((100vw - 52px) * 0.5625 + 28px), 62vh)`) moves to `.screen` while `.stage--samples` is set, and the stage's height becomes `auto`, so the screen keeps its size and the page (which scrolls in this layout) grows by the strip. At ≤ 560 px the stage keeps its `order: 2`, so the strip stays directly above the screen. |
| Phone viewer | Not rendered. |

The strip: a recessed well (the `.tile` well colours, bevelled like the rack slabs) with 6 px padding; a 16 px vertical engraved label; the tile row (`flex: 1; min-width: 0; display: flex; gap: 6px; overflow-x: auto`, with 5 px padding and a -5 px vertical margin, so a tile's 2 px focus ring at its 3 px offset is drawn whole inside the scrolling row while the strip keeps its height, verification round G3); the close button. Tiles are `flex: 1 1 0` at `aspect-ratio: 16 / 9`, at least 72 px wide and at most `--sample-tile-h * 16 / 9` wide, where `--sample-tile-h` is 72 px, and in the desktop studio only (`(min-width: 901px) and (min-height: 541px)`) 56 px under `max-height: 700px` and 42 px under `max-height: 600px`; so the strip is at most 84, 68 and 54 px tall there. The stacked editor grows the page by the strip, so its tiles keep 72 px and its label shows even in a short window such as 1280 x 500 (verification round G5). The first and last tiles have auto side margins, so tiles at their widest share the spare room on both sides, and a row that scrolls still starts at its first tile. When six 72 px tiles do not fit (a stage narrower than about 540 px, such as 901 x 700, where the stage is 365 px wide, or 1024 x 768), the row scrolls inside the strip, never the page. `.tile--sample .tile__caption` is the existing overlaid caption, slimmed (6 px top padding, 8.5 px type) so a 42 px tile keeps most of its picture; each tile is a size container (`container-type: inline-size`), and on a tile 100 px wide or less the caption drops the capitals and the tracking, so every name fits whole down to the 72 px minimum (it was cut to "OBSIDIAN SH…" at 1093 x 551 and to four cut names at 1024 x 768, verification round G7). Under `max-height: 600px` in the desktop studio the engraved label is not shown: written upright it is about 51 px tall, taller than a 42 px tile, and it made the strip 63 px at 1093 x 551 (the region keeps its name, "Samples").

The Samples button: `.gel[aria-expanded='true']` gets the latched look of `.gel[aria-pressed='true']` (in `gallery.css`). The top bar gains about 125 px (the pill, a divider and two gaps). Measured on Nov 29, the scene readout's area is 431 px at 901 px wide (306 px after the button, against the 300 px its "Scene" label and 240 px readout need) and 326 px at 800 px wide (too little). So, in the stacked editor up to 900 px wide, the top bar wraps the way it already does at ≤ 560 px: `flex-wrap: wrap`, the scene readout on its own row (`order: 3; flex: 1 0 100%`) and the actions pushed right (`margin-left: auto`), in `@media (max-width: 900px)` for `.studio:not(.studio--narrow)`. At ≤ 420 px the existing rule hides every top-bar pill label. The Samples pill hides its label already at ≤ 560 px in the stacked editor, where the wordmark and the actions share a row: with the label, the actions wrapped to a row of their own and the top bar took three rows (113 px instead of 75 px) at 480-560 px; at ≤ 500 px the actions drop their dividers and close up to 6 px gaps, and at ≤ 380 px the top bar's gap is 8 px and the actions' 4 px, so the top bar keeps two rows at 480, 420 and 360 px (verification round G6; between about 421 and 470 px and below about 355 px it takes three rows, as it did before the gallery). The 901 x 700 check found the readout at 240 px, so the Samples label stays there (measured with the strip shown: the readout is 240 px at 1280 x 630, 1093 x 551 and 901 x 700).

## Data Models

### The six samples

All values are on the `normalizeScene` grids (0.1° for angles, 0.001 for haze, level, distance and the atmosphere, 0.1 for fov), within `src/scene/constants.ts`, and authored as overrides; every field not in the table (strokes, the atmosphere values a row does not set, objects where a row has none, and `terrain.shape`, which terrain shaping added) comes from `DEFAULT_SCENE`. `DEFAULT_SCENE` is peaks / clear / alpine, seed 1234, water 0.2, camera 120 / 7 / 2.2 / 42. Final values after the task 1.2, 5.1 and 5.2 look-dev on Nov 29, with Squall Peaks and Frost Table retuned again in the verification round (task 7.4):

| # | id | Name | Preset | Seed | Sky | Sun az | Sun el | Haze | Air (clouds, fog) | Material | Water | Level | Yaw | Pitch | Dist | FOV | Objects |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `squallPeaks` | Squall Peaks | `peaks` | 7421 | `storm` | 230 | 12 | 0.2 | coverage 0.55; fog 0.3 to 0.25 | `tundra` | on | 0.16 | 300 | 5 | 1.8 | 38 | none |
| 2 | `rustPlateau` | Rust Plateau | `mesa` | 3307 | `dusk` | 285 | 11 | 0.35 | default | `sandstone` | off | 0.12 | 155 | 12 | 2.8 | 38 | none |
| 3 | `obsidianShore` | Obsidian Shore | `archipelago` | 9154 | `clear` | 195 | 22 | 0.08 | default | `basalt` | on | 0.26 | 40 | 9 | 2.6 | 44 | a Chrome sphere (size 0.09) on the near sea stack at (0.885, 0.779), a Glass ring (0.08, turned 310°) on the centre stack at (0.643, 0.713) |
| 4 | `frostTable` | Frost Table | `canyon` | 5512 | `clear` | 265 | 7 | 0.15 | fog 0.6 to 0.24 | `alpine` | on | 0.1 | 210 | 12 | 2.6 | 38 | a Gold cairn (0.07, turned 20°) on the front rim at (0.186, 0.213) |
| 5 | `duneLagoons` | Dune Lagoons | `dunes` | 2883 | `dusk` | 1 | 5 | 0.25 | default | `sandstone` | on | 0.08 | 85 | 8 | 1.9 | 44 | none |
| 6 | `moonSpires` | Moon Spires | `peaks` | 6671 | `bloodMoon` | 355 | 6.5 | 0.3 | default | `moonstone` | on | 0.22 | 190 | 9 | 2.4 | 42 | none |

Descriptions, written to match the renders:

1. **Squall Peaks**: "Snow-streaked peaks under a closing slate sky, mist creeping over a cold grey lake."
2. **Rust Plateau**: "Banded red buttes cast long dusk shadows across the desert floor."
3. **Obsidian Shore**: "A chrome ball and a glass ring rest on black sea stacks in a glassy, sunlit sea."
4. **Frost Table**: "Low sun on a snow-capped table mountain rising sheer from banks of mist, a gold cairn on its rim."
5. **Dune Lagoons**: "Wind-carved dunes and still lagoons under an amber and violet dusk."
6. **Moon Spires**: "Dark spires stand against a huge red moon over still water."

Together they show every terrain preset, every sky preset and every material (a test checks it), two atmospheres (an overcast storm deck with mist on the lake; valley fog round a table mountain in low sun), objects in two samples (a chrome and glass composition; a gold cairn on a summit rim), water at four levels and switched off. Each row's (terrain preset, sky preset, material) is used by no other row and not by `DEFAULT_SCENE`.

Light, relative to the camera (`sun.azimuth === camera.yaw` puts the sun behind the camera): Squall Peaks is side-lit from the left (-70°, elevation 12) under the closing deck, which models the peaks' faces and lets the lake show their reflections through a thinner mist; Frost Table is raked from the right (+55°, elevation 7), so the table glows warm above its mist; Dune Lagoons is raked from the left (-84°, elevation 5); Rust Plateau and Obsidian Shore are lit from behind and to the side (+130° and +155°), which gives the long shadows and the sun glint their descriptions name; Moon Spires has the framed moon in the frame (the Blood Moon preset is `framed`, and 355° / 6.5° is `suggestedSun('bloodMoon', camera)` for the sample's camera).

Object placement was found with look-dev helpers in `shots/gallery/` (git-ignored: `project.ts` and `rim.ts` project the summits and flat rim texels of a sample's heightmap into its 1280 x 720 frame) and checked in the renders.

Checked on Nov 29 (`npx vite-node shots/gallery/rows.ts`, no GPU, and `src/scene/samples.test.ts`): every authored value survives `normalizeScene`, each built scene is a fixed point, P1 holds, `eyeAboveWater` is true and `withSample` returns the sample unchanged; the link payloads are 72-227 characters (178, 86, 215, 227, 75, 72 after the verification round's retune; the atmosphere and object blocks make the three showcase links longer; the default scene's is 51); `generateBase` for the six rows took 50-86 ms on its first call.

Look-dev and budgets on Nov 29 (task 1.2, with the 5.1 and 5.2 refreshes; shots in `shots/gallery/`, git-ignored, every one looked at; the six finals side by side in `sheet-final.png`): all six read at tile size and match their descriptions. The machine was shared with the other engineer's work, so the numbers are an upper bound.

| id | Final 1280 x 720, all 32 samples (of it, waiting for the final program) | Preview `#bench&settle` at 1440 x 900 | Still: main-thread ms (blocking), `stillWaitMs`, `stillStd` |
| --- | --- | --- | --- |
| `squallPeaks` | 5.9 s (1.9 s), verification round | 10.0 ms/frame | 2.0 (6.4), 17 ms, 23.1 |
| `rustPlateau` | 6.6 s (2.6 s) | 9.1 ms/frame | 1.7 (7.8), 11 ms, 39.9 |
| `obsidianShore` | 4.9 s (0.6 s; its objects program ready 10.4 s after load) | 11.1 ms/frame | 2.2 (9.3), 9.9 s, 65.8 |
| `frostTable` | 4.9 s (0.8 s), verification round | 11.2 ms/frame | 2.0 (6.5), 7.7 s, 35.9 |
| `duneLagoons` | 7.0 s (3.1 s) | 5.9 ms/frame | 1.9 (12.6), 17 ms, 29.4 |
| `moonSpires` | 6.3 s (2.4 s) | 7.3 ms/frame | 1.9 (9.2), 13 ms, 23.4 |

The verification round (Nov 29 afternoon, task 7.4, a quiet machine) retuned Squall Peaks (the review found it the flattest image while it leads the strip: a grey massif in grey mist over a featureless lake) to a thinner, lower mist (fog 0.5 to 0.3, its top 0.3 to 0.25), a slightly lighter deck (coverage 0.6 to 0.55), haze 0.2 and a lower sun more to the side (230° / 12°), and Frost Table's cairn (three pale stones on snow read as a snowman) to the Gold finish at size 0.07 on the same rim spot, where it reads as a stacked marker against the sky; a Polished stone, a Matte clay and a ledge placement were tried and still read as a snowman, because the cairn shape's three rounded stones are the objects spec's (variants in `shots/integrate/look/`). Every final reached 32 samples in under 7.1 s, compile wait included (target under 10 s, budget 20 s), every preview is far inside 33 ms, and every still kept the live preview unchanged (`previewUnchanged` true). The two samples with objects wait for the objects preview program on a cold page (`stillWaitMs` about 10 s on render-test, where the plain final program compiles first).

The originality check (Requirement 1.11): every name, description, seed, view and placement above was chosen for Cairn from its own renders (the look-dev variants are in `shots/gallery/sheet-*.png`), and a case-insensitive search of `src/` for the inspiring program's name finds nothing.

### Storage

`localStorage['cairn.gallery.dismissed'] = '1'`, written when the user hides the strip (close control, Escape or the Samples button) and when a sample is opened; read once when `App` mounts. It is a per-browser convenience like `cairn.prefs.v1`; nothing else depends on it.

## Thumbnail timeline and budgets

On a first visit (built app, fresh profile): no thumbnail work runs before the first lit frame; only the strip's markup with placeholders is part of the first layout, so the canvas is sized once. After `ready`, the idle queue interleaves the five preset relief tiles (17-50 ms each, today's schedule) with the samples: per sample a 50-86 ms heightmap, then a still drawn in one idle callback and read back in a later one (1.7-2.7 ms of main-thread time together). The four samples without objects are ready within about 1 s of `ready` on the dev server. The two with objects wait for the objects preview program, which the background queue compiles after the plain final program (`warmPrograms`); on a cold shader cache that takes seconds, so they show their provisional stills (without the objects) meanwhile and their full stills later, and on a warm cache all six full stills come within the 3 s.

Verification round (Nov 29 afternoon, built app, fresh profile each run, a quiet machine; `shots/integrate/coldthumbs.mjs`): first lit frame 2317, 2423 and 2357 ms (`readyAt`); every tile showed a still 2279, 2091 and 2079 ms after it (the four full stills 1.6-2.3 s, the two provisional ones 1.9-2.1 s); the two full stills with objects 8.4-8.9 s after it; the long task after the first lit frame 140-238 ms (0.75-0.87 s before the main-memory canvases). The judge path (R 2 s after `ready`, all 32 samples) 4.29-4.48 s on a first visit and 4.33-4.45 s on a returning one.

Baseline before any gallery code (task 0.1, Nov 29): `npm run build` 458.30 kB of JS, 152.36 kB gzipped; first lit frame on the built app with a fresh profile (`node scripts/smoke.mjs --url http://127.0.0.1:4173/ --settle 0 --eval "performance.now()"`), three runs 4098, 4398 and 4413 ms (median 4398 ms; three more runs 3938-4634 ms), on a machine shared with another engineer's builds and tests, so the 3 s budget was already missed before the gallery that afternoon (it measured 2.33-2.51 s earlier on Nov 29); `npm run e2e` 113 checks before this spec (the orchestrator's baseline run).

| Budget | Requirement | How it is measured | Task |
| --- | --- | --- | --- |
| First lit frame within 3 s, first visit with the strip | 5.2 | `npm run build`, `npm run preview`, then three runs of `node scripts/smoke.mjs --url http://127.0.0.1:4173/ --settle 0 --eval "performance.now()" --out shots/gallery/ready-<n>.png` (each run a fresh profile; the value overstates by up to the 100 ms polling step, the same before and after); median before (0.1) and after (6.2), plus `window.__cairn.readyAt` after | 0.1, 6.2 |
| A still on every tile within 3 s of `ready`, view still (provisional for a sample with objects while its program compiles) | 5.5 | built app, fresh profile: `shots/integrate/coldthumbs.mjs` records when each tile first leaves `data-thumb="pending"` and when all six are `ready`; the dev-server e2e checks use 5 s as regression guards: warm (`metrics.sampleThumbsMs`) and on a browser of its own with a cold shader cache (`metrics.galleryColdShownMs`, `galleryColdFullMs`) | 4.3, 6.2, 7.3 |
| One still (render plus readback) at most 8 ms of main-thread time | 5.9 | `render-test.html#still=<id>` `stats.stillMs` | 3.1 |
| Live preview untouched by a still | 5.6 | `render-test.html#still=<id>` `stats.previewUnchanged`; e2e canvas statistics before and after the thumbnails | 3.1, 4.3 |
| Preview at 30 fps or better while orbiting right after `ready`, no still | 5.8 | e2e, the existing orbit method, with the strip showing and thumbnails pending; `__cairn.stills()` is the same 200 ms into the drag and at its end | 4.3 |
| Each sample: preview at most 33 ms per frame; final 1280 x 720 with all 32 samples under 20 s (target 10 s) | 1.8 | `render-test.html#bench&sample=<id>` `stats.msPerFrame`; `render-test.html#final&w=1280&h=720&sample=<id>` `stats.final` | 1.2, 5.1, 5.2 |
| JS under 400 kB gzipped | 8.1 | `npm run build` output, before (0.1) and after (6.1) | 0.1, 6.1 |
| No network request for samples or thumbnails | 8.2 | e2e request log of the gallery section: nothing outside the app's own origin | 4.3 |

## Error Handling

| Situation | Behaviour |
| --- | --- |
| `localStorage` missing or throws on read | `loadGalleryDismissed()` returns false: a first visit, the strip shows; nothing throws |
| `localStorage` throws on write | `saveGalleryDismissed()` swallows it; the strip stays hidden for this page load and may show again next time |
| `onOpenSample` with an unknown id | Ignored: no scene change, no toast |
| A sample is opened while a render runs or is shown | `Engine.onStore` leaves the render (`if (this.status.phase !== 'idle') this.backToEdit()`), as for any edit |
| The view is not quiet when a step is due | The step waits for a later idle callback; no attempt is counted |
| `startStill` is `busy` (a render shown, the context lost, the objects program still compiling) | The sample moves to the back of the queue and is tried again after 250 ms and an idle callback; no attempt is counted, so a sample with objects waits for its program instead of giving up, and the others are not held up. A sample with objects first gets its provisional still (the same call without its objects; `busy` too while a render is shown or the context is lost, and then nothing is drawn) |
| `readStill` is `pending` | The GPU has not finished the still: read again in the next idle callback |
| `startStill` or `readStill` is `failed` (disposed; the upload, draw or readback threw), or encoding throws | One failed attempt, `console.warn` once for that sample; after `MAX_STILL_ATTEMPTS` the tile keeps its placeholder for the page load |
| The context is lost and restored mid-queue | `busy` while lost; a readback in flight reads as `busy` and the sample is drawn again; after the restore the still's texture, target and buffer are created again on first use |
| The layout switches to the phone viewer | The strip is not rendered, the queue stops (`enabled` false), no key is written; cached thumbnails stay for when the layout switches back |
| Escape in the phone viewer with `galleryOpen` true | `galleryOpen && !narrow` is false, so Escape does what it did before (link fallback or render) |
| A sample's authored value would be changed by `normalizeScene` | `src/scene/samples.test.ts` fails ("every authored override survives normalizeScene"); it never reaches the app |
| A later spec adds a scene field | The sample takes its default; "every value a sample does not set equals DEFAULT_SCENE's" keeps passing with no edit |
| A later spec adds per-scene GPU state that `startStill` does not compute | That feature is missing from the thumbnails; task 5.2 checked that a sample with objects shows them in its thumbnail (the still shots of Obsidian Shore and Frost Table) |

## Testing Strategy

Unit and property tests (Node, Vitest; a test name starts with a property id only where one applies):

| File | Test | Checks | Task |
| --- | --- | --- | --- |
| `src/scene/samples.test.ts` (new) | six samples with unique ids, names and descriptions, in SAMPLE_IDS order | Requirement 1.1 | 1.1 |
| `src/scene/samples.test.ts` | every authored override survives normalizeScene | each leaf of each `overrides` (arrays compared whole) equals the built scene's value at that path (1.3) | 1.1 |
| `src/scene/samples.test.ts` | every value a sample does not set equals DEFAULT_SCENE's | for each leaf path of `DEFAULT_SCENE` not under an override path, the built scene has the same value (1.2); written over `DEFAULT_SCENE`'s own leaves, so a field added later is covered without editing the test | 1.1 |
| `src/scene/samples.test.ts` | every sample scene is a fixed point of normalizeScene | `scenesEqual(normalizeScene(s.scene), s.scene)` (1.3) | 1.1 |
| `src/scene/samples.test.ts` | P1: every sample survives the link round trip | `decodeScene(encodeScene(s.scene))` deep-equals `s.scene`, in a link of at most 260 characters (1.6) | 1.1 |
| `src/scene/samples.test.ts` | no sample carries brush strokes | `s.scene.terrain.strokes` is `[]` (1.4) | 1.1 |
| `src/scene/samples.test.ts` | samples differ from each other and from the default scene | unique (terrain preset, sky preset, material) triples, none equal to `DEFAULT_SCENE`'s (1.5) | 1.1 |
| `src/scene/samples.test.ts` | withOverrides merges objects, replaces arrays and primitives, never mutates | on frozen inputs (1.2) | 1.1 |
| `src/scene/samples.test.ts` | matchingSample ignores the camera and nothing else | a sample at another camera matches it; changing the haze, the seed or the water does not; `DEFAULT_SCENE` matches none (2.5) | 1.1 |
| `src/scene/samples.test.ts` | sampleById finds every sample and nothing else | each id, and `undefined` for `'nope'` and `''` | 1.1 |
| `src/scene/samples.test.ts` | SAMPLE_SCENES is deep-frozen | `Object.isFrozen` on every nested object | 1.1 |
| `src/scene/samples.test.ts` | at least two samples use a non-default atmosphere | `!isDefaultAtmosphere(s.scene.sky.atmosphere)` for two or more (1.9) | 5.1 |
| `src/scene/samples.test.ts` | at least two samples place objects, at most four and one glass in any sample | (1.10) | 5.2 |
| `src/scene/samples.test.ts` | every sky preset, terrain preset and material appears in some sample | the showcase covers the studio's presets and materials (1.5, the builder's brief) | 5.2 |
| `src/terrain/heightfield.test.ts` | buildHeightmap with remember: false keeps the remembered base | the same map as with the memo; `__rememberedBaseKey()` unchanged after building another terrain (5.6) | 3.2 |
| `src/render/render.test.ts` | flipRows turns bottom-up rows into top-down rows | 3 x 2 and 1 x 1 examples, length `w * h * 4`, input untouched (5.1) | 3.1 |
| `src/app/gallery.test.ts` (new) | withSample lifts nothing for the shipped samples and lifts a drowned camera | equals `s.scene` for all six; raises the pitch on a copy with high water (2.1, 1.7) | 2.1 |
| `src/app/gallery.test.ts` | stripShownAtStart | all four combinations of `arrivedOnLink` and `dismissed` (4.1, 4.2, 4.4) | 2.1 |
| `src/app/gallery.test.ts` | toast and hint texts | exact strings (2.4, 3.9, 3.11) | 2.1 |
| `src/app/gallery.test.ts` | gallerySamples | six tiles in order; placeholder is `SKY_PRESETS[preset].swatch`; hint from `sampleHint`; a given thumbnail passes through with its `partial` flag as `thumbnailPartial`, others are undefined (3.3, 5.4, 5.5) | 2.1, 7.3 |
| `src/app/objectEdits.test.ts` | editedInPlace: one object edited keeps the index; a new set of objects never does | a drag, size, lift, turn or finish change and its undo keep index 1; a sample's objects over a selected sphere, another object changed too, a kind change and bad indexes do not (2.1) | 7.1 |
| `src/app/gallery.test.ts` | reopening the open sample adds no undo step | with the store reset (`__resetStoreForTests`) to a sample at another camera, `updateScene(() => withSample(sample))` restores the sample's camera and leaves `getHistory().canUndo` false (2.6) | 2.1 |
| `src/app/prefs.test.ts` (new) | the dismissed flag survives missing, throwing and working storage | `vi.stubGlobal('window', ...)` with a map, no storage, a throwing `getItem` and `setItem`, and a `localStorage` getter that throws (4.3, 4.4, 4.5) | 2.1 |
| `src/app/appLogic.test.ts` | every sample opens with the eye above the water | `eyeAboveWater(s.scene)` for all six (1.7) | 2.1 |
| `src/app/appLogic.test.ts` | escapeTarget: the link fallback, the render, the selection, then the samples strip, and only the first | every combination of the inputs (36) returns the first that applies, with the strip last; without `galleryOpen` the strip is never the target (3.12) | 2.1 |

End-to-end (`scripts/e2e.mjs`, real GPU). Right after the browser is launched, `asReturningVisitors(browser)` wraps `browser.newContext` so every context writes the dismissed key before its page loads (`ctx.addInitScript`, in a `try`), unless its options say `{ gallery: true }` (taken out before Playwright sees them). That covers `run()`, `openApp` and the sections that call `browser.newContext` themselves (the phone contexts, the objects round's compile-failure and held-compile contexts, and any section another spec adds), so every section that existed before this spec runs as a returning visitor with the strip hidden (Requirement 8.3). A new `galleryChecks(browser, base, shared)` section runs last, after the objects and shape sections, so the objects programs are in the browser's shader cache as on a second visit; it closes each of its pages before opening the next, so no earlier page draws while one is measured, and reads the sample data with `import('/src/scene/samples.ts')` in the page.

| Check | Requirements | Task |
| --- | --- | --- |
| 1440 x 900: `samples-button` is in the top bar with `aria-expanded="false"`; pressing it shows `samples-strip` with six `sample-<id>` tiles in order, `aria-expanded="true"` and focus on the first tile; pressing it again hides the strip with no new toast and focus back on the button | 3.1, 3.2, 3.3, 3.9, 3.10 | 4.1 |
| Opening `sample-rustPlateau` makes `__cairn.scene()` deep-equal the sample, changes `heights()`, shows the toast, shows "Rust Plateau" in the scene readout, marks that tile `aria-current`, and keeps the strip open | 2.1, 2.2, 2.4, 2.5, 2.7 | 4.1 |
| Ctrl+Z restores the previous terrain, sky, material and water with the camera at the sample's view; Ctrl+Y reopens the sample; after an orbit, opening the same tile again restores the sample's camera and one Ctrl+Z still returns to the scene before the sample | 2.6, 7.3 | 4.1 |
| With the strip shown, R starts a render and the tiles stay enabled; Escape leaves the render and the strip stays; Escape with focus on a tile hides the strip with the toast "Samples stay in the top bar." and focus on `samples-button`; opening a sample during a render leaves the render | 2.3, 3.9, 3.10, 3.12, 3.13 | 4.1 |
| With the strip shown at 1280 x 630, 1093 x 551 and 901 x 700: the existing control probe (water level and toggle, trackball, reset view, preview scale, Render) plus `samples-button`, `undo`, `copy-link` and every tile all `ok`, `rackScroll` all 0, the strip at most 68, 54 and 68 px tall, and the scene readout at least 240 px wide; at 1440 x 900, 1280 x 630 and 1093 x 551 `__cairn.frame()` has the same width and height shown and hidden; at 1440 x 900 with the strip shown, the render's first box and the frame guides agree within 2 px | 3.4, 3.5, 3.6, 3.7 | 4.1 |
| 700 x 900 fine pointer with the strip shown: stacked editor, `scrollWidth` ≤ 700, the screen's height the same shown and hidden, the strip and every control on the existing reach list reachable; 800 x 900, 600 x 800 and 420 x 800: every top-bar control `ok` and no horizontal scroll, and at 420 x 800 the Samples label is visually hidden while the button keeps its name | 3.1, 3.7, 3.8 | 4.1 |
| A fresh 1440 x 900 first visit (`{ gallery: true }`) shows the strip at `ready`, and the canvas's size at `ready` equals its size 1 s later; no key is written by loading | 4.1 | 4.2 |
| Opening a sample writes the key; a reload of that context starts hidden and the Samples button still shows the strip | 4.3, 4.4 | 4.2 |
| In a fresh context, Dismiss hides the strip with its toast and writes the key; a reload starts hidden | 3.9, 4.3, 4.4 | 4.2 |
| Pages opened on `shared.link` and on `#scene=garbage`, both `{ gallery: true }`: no strip, and no key written | 4.2 | 4.2 |
| A first visit whose `localStorage` throws on every access (an init script that replaces the getter): the strip shows, Dismiss hides it, no console error | 4.5 | 4.2 |
| 844 x 390 and 390 x 844 touch first visits (`{ gallery: true }`): no strip, no `samples-button`, the existing phone layout limits hold, and Escape writes no key | 6.1, 6.4 | 4.2 |
| A link to Moon Spires opened at 390 x 844 touch: the scene equals the sample and the title reads "Moon Spires" | 6.2, 7.1, 7.2 | 4.2 |
| All six tiles turn `data-thumb="ready"` within 5 s of `__cairn.readyAt` (time recorded in `metrics.sampleThumbsMs`; warm shader cache, see above); each data URL decodes in the page (`Image.decode()`) to a 256 x 144 JPEG with a luma standard deviation above 8, no two are equal, and `__cairn.stills()` is 6; hiding and showing the strip leaves it at 6 | 5.1, 5.4, 5.5 | 4.3 |
| An orbit drag right after `ready` with thumbnails pending keeps 30 fps or better, and `__cairn.stills()` is the same 200 ms into the drag and at its end | 5.3, 5.8 | 4.3 |
| The live canvas after the six stills equals the same view drawn again (Preview 50 % and back to 75 % redraws and sharpens it; `diffStats` max at most 1): no still reached the canvas and the live uniforms and heightmap were intact for the next frame | 5.6 | 4.3 |
| The phone first visits from task 4.2 end with `__cairn.stills()` at 0 (checked in the same check as their layout) | 6.1 | 4.3 |
| The gallery section's request log has no request outside the app's origin | 8.2 | 4.3 |
| Verification round: on the Objects page, Add a sphere (selected), open Obsidian Shore: the selection is null, and Delete leaves both of the sample's objects | 2.1 | 7.1 |
| Verification round: the strip's `ariaSnapshot()` lists seven buttons (six tiles and "Hide samples") and no text; a tile focused from the keyboard draws its focus ring whole inside the row | 3.3, 3.10 | 7.2 |
| Verification round: 1024 x 768 joins the laptop sizes (no frame-size condition there); at every laptop size no caption is cut short; stacked 480 x 800, 360 x 740 and 1280 x 500 join the stacked sizes, every stacked size keeps the top bar in two rows (at most 80 px) with the Samples label hidden at ≤ 560 px, and 1280 x 500 has 72 px tiles and the strip's label | 3.1, 3.3, 3.8 | 7.2 |
| Verification round: the first-visit check compares the canvas's size at the first lit frame (`__cairn.readyCanvas`, recorded in that callback) with its size after the thumbnails; the thumbnail check counts six full stills and at most two provisional ones (`__cairn.partialStills()`) | 4.1, 5.5 | 7.5 |
| Verification round: a 1024 x 768 touch first visit (the studio with the strip) resized live to 900 x 768 (the phone viewer: no strip, no key, Escape changes nothing, no still) and back (the strip again, the six stills finish) | 6.3 | 7.5 |
| Verification round: R pressed at once on a first visit: all 32 samples in under 20 s with the strip shown, no still while the result is shown, the six finish once it is left | 3.13, 5.7 | 7.5 |
| Verification round, its own section with a browser of its own (a cold shader cache): every tile shows a still within 5 s of the first lit frame, and the six full stills follow | 5.5 | 7.3 |

Smoke and look-dev: `render-test.html#still=<id>` for each sample (the still frames and looks like that sample's final; `previewUnchanged` true; `stillStd` above 8; `stillMs` at most 8), `render-test.html#final&w=1280&h=720&png&sample=<id>` and `#bench&settle&sample=<id>` for the budgets, and `npm run smoke -- --page "ui-lab.html#samples"` for the component. Every screenshot is opened and looked at.

## Alternatives considered

- **A separate Samples panel over the right rack** (the first revision of this spec, and SG-12's suggestion). Declined in favour of one strip that the button shows and hides: one component instead of two, no overlay covering the sky dome and Render, no press-outside handling, no second placement per layout tier, and the frame keeps its size at the tested sizes. The strip also stays open after a sample opens, so samples can be compared.
- **Baked thumbnails** (X14; SG-9 option b): images rendered by a script and committed. Declined. They go stale with every sample retune and every change to the look (the atmosphere and objects work is changing it now); they need a GPU bake script and a staleness test; and they add about 30-40 kB gzipped to the bundle. Runtime stills cost about half a second of idle CPU after the first frame (mostly the six heightmaps) and are always current.
- **Relief map with a water tint, sky swatch and material badge** (SG-9 option a). Declined: no real sky, sun, haze or material shading, which decisions.md item 8 asks for. The sky swatch survives as the placeholder.
- **Stills with the final-quality program**. Declined: it links seconds after the first frame on a cold profile, and at 256 x 144 the preview program's still matches the final's look (see `startStill`).
- **A blocking `readPixels` per still**. Tried first (the revised design's `renderStill`): 7.8-15.6 ms of main-thread time per still, and 21 ms for a sample with chrome and glass, against Requirement 5.9's 8 ms. Replaced by the pixel-pack buffer and fence (1.7-2.7 ms).
- **A second, offscreen `CairnRenderer`**. Declined: a second WebGL context compiles the scene shader again (1.7-4.0 s on this GPU, `render-test.html#compile`, depending on load).
- **Building sample heightmaps in a Web Worker**. Not now: a worker chunk, messaging and a fallback, for work that already runs one piece per idle callback and never starts during a drag. Revisit if the e2e frame-rate check or a profile shows a hitch.
- **The strip in the letterbox band below the frame** (X15). Declined: a stage wider than 16:9 has no band, so the strip would have to cover the frame or vanish; taking height from the stage keeps the frame's size at the tested sizes.
- **A gallery in the phone viewer**. Declined: editing on a phone is a non-goal, and the phone layout's limits (no scroll at 844 x 390) leave no room; links to samples still open there with the sample's name as the title.

## Docs touched (task 6.1)

`docs/architecture.md` (`samples.ts`; `buildHeightmap`'s options; `CairnRenderer.startStill`, `readStill` and `renderStill`; `Engine.isQuiet`, `startStill`, `readStill` and `stillsDrawn`; the `readyAt` and `stills()` test hooks; the strip under Layouts and the top bar's wrap in the stacked editor; Escape precedence; the `render-test.html` options; the e2e count), `.kiro/steering/tech.md` ("Where tests live": `src/scene/samples.test.ts`, `src/app/gallery.test.ts`, `src/app/prefs.test.ts`, and the new cases in `heightfield.test.ts`, `render.test.ts` and `appLogic.test.ts`; the e2e count; the measured budgets), `.kiro/steering/structure.md` (layout tree, module ownership row for `src/scene/samples.ts`, test table and counts, with "every test file" wording), `.kiro/steering/product.md` (the Scope status line: the gallery ships), `.kiro/specs/renderer/design.md` (the gallery's stills), `.kiro/specs/terrain/design.md` (`buildHeightmap` options), `.kiro/specs/app-shell/design.md` (the Samples button, the strip, the Escape order), `KIRO_TOOLS.md` (one row per task, added as each task is done), and `README.md` through `node scripts/readme-features.mjs`.

## Implementation notes (Nov 29)

Built after atmosphere and objects, while terrain shaping was being built in the same working tree. Where the code differs from the design as revised on Nov 29, the sections above now describe the code; the differences:

- **Asynchronous readback.** `renderStill` with a blocking `readPixels` missed Requirement 5.9 (7.8-15.6 ms, 21 ms with chrome and glass). The renderer now has `startStill` (draw, `readPixels` into a pixel-pack buffer, a fence, a flush) and `readStill` (`pending` until the fence signals, then `getBufferSubData`), and the engine and the thumbnail queue use those: 1.7-2.7 ms of main-thread time per still. `renderStill` stays as the blocking convenience render-test uses.
- **The objects program is never started by a still.** A sample with objects is `busy` until the background queue (`warmPrograms`) has linked the objects preview program, and the queue moves it to the back so the other samples are not held up. Starting that compile for a thumbnail would have put it beside the plain final program right after the first frame, which the objects spec measured slowing a render pressed soon after load.
- **`programVersions`, not `previewUniformsVersion`.** The renderer keeps a per-program record of which live uniforms each scene program holds (added by the objects spec); a still deletes its program's entry instead of setting a version to -1.
- **Showcase looks in the first pass.** Atmosphere and objects existed, so tasks 5.1 and 5.2 were done with the look-dev of task 1.2; Squall Peaks and Frost Table were retuned for their fog (Frost Table to a low sun, which also suits the mist), and the descriptions of Squall Peaks, Obsidian Shore and Frost Table were rewritten to match their renders. Obsidian Shore got two objects (a chrome ball and a glass ring) instead of one, for the chrome and glass composition the builder asked for.
- **`escapeTarget`'s `galleryOpen` is optional**, so the existing callers and tests keep their meaning; the app passes `galleryOpen && !narrow`.
- **e2e returning visitors.** Instead of editing `run()` and `openApp`, `asReturningVisitors(browser)` wraps `browser.newContext`, because five sections create contexts directly (two of them at 1440 x 900, where the strip would have changed the layout). `galleryChecks` runs last, so its 5 s thumbnail check meets a warm shader cache; the cold-profile time is measured on the built app (task 6.2).
- **Strip label.** Hidden under `max-height: 600px`, where written upright it was taller than the 42 px tiles.
- **Tile descriptions** sit outside the buttons, so each tile's accessible name is its sample's name alone.

Verification round (Nov 29 afternoon, after the gallery and terrain shaping were integrated; tasks 7.1 to 7.5): three independent verifiers' findings were reproduced and fixed. Opening a sample clears the object selection (`followSelection` also tightened in the engine); the tile descriptions' container is `hidden`; the row's padding fits the focus ring; the height tiers apply to the desktop studio only; captions fit narrow tiles; the Samples label hides at ≤ 560 px in the stacked editor; a sample with objects shows a provisional still while its program compiles; both thumbnail encoders use main-memory canvases; Squall Peaks and Frost Table were retuned; and e2e gained the checks listed under Testing Strategy. The response to each finding is at the end of the Review response.

## Review response

- **SG-1**: Addressed. No `ImageData` anywhere: a thumbnail is a JPEG data URL string (`GallerySample.thumbnail?: string`, like `TerrainPresetOption.thumbnail`), made in the browser by `src/app/sampleThumbnails.ts`; Node tests cover pure code only (`flipRows` in `render.test.ts`, `gallerySamples` in `gallery.test.ts`); `src/scene/samples.test.ts` imports only `src/scene`; a missing thumbnail shows the sky-swatch placeholder, never a transparent image.
- **SG-2**: Addressed. Task 4.1 adds the required `src/ui/types.ts` fields, the App wiring and the UI lab (`mockData.ts`, `UiLab.tsx`) together, so typecheck and build stay green (`GallerySample`, which nothing requires, comes earlier with 2.1); tasks that share files run in sequence; every task ends with `npm run typecheck` and `npm test` green, and from 4.1 on with `npm run e2e` green.
- **SG-3**: Addressed. `App.tsx` owns `galleryOpen`; `onToggleGallery()` (the Samples button), `onDismissGallery()` (the strip's close control) and Escape (through `escapeTarget`) change it. There is no separate panel: the button shows and hides the strip itself.
- **SG-4**: Addressed, with the numbers measured again on Nov 29 (Layout). The strip is the first child of `.stage`, at most 84, 68 or 54 px tall by height tier against 304, 147 and 133 px of letterbox at 1440 x 900, 1280 x 630 and 1093 x 551, so the frame keeps its size and the racks are untouched; Requirements 3.4 to 3.8 replace the contradictory R3.2; e2e probes those sizes, 901 x 700 and the stacked editor with the strip shown. The verifier's corrected readings (grid rows 42 / 537 / 28 px, viewport 644 x 509, frame 644 x 362 at 1280 x 630) match ours.
- **SG-5**: Addressed. Requirement 6: no strip, no Samples button and no thumbnails in the phone viewer, Escape there unchanged; Requirement 3.1 names the desktop studio and the stacked editor; the e2e phone checks run on first visits.
- **SG-6**: Addressed. Test ids `samples-button`, `samples-strip`, `samples-dismiss` and `sample-<id>`; from task 4.2 `run()` and `openApp` write the dismissed key with `addInitScript` before the page loads (`{ gallery: true }` opts out), so no existing check sees the strip (Requirement 8.3); `galleryChecks` covers the button, opening, persistence, undo, Escape, layouts, links, phones, thumbnails and budgets; task 6.1 updates the counts.
- **SG-7**: Addressed. Opening is `updateScene(() => withSample(sample))` with `withSample = keepEyeAboveWater(sample.scene)`; Requirement 7.3 states the store's rule (the camera stays at the sample's view, lifted by `undoKeepingView`); Requirement 2.6 says reopening the open sample adds no undo step; `appLogic.test.ts` checks `eyeAboveWater` for every sample (true for all six on Nov 29).
- **SG-8**: Addressed. No thumbnail work before `ready`; one step per `idle()` callback; only while the strip shows, a heightmap or still started only while the view is quiet, never in the phone viewer; sky-swatch placeholders; the heightmap cost is measured (50-86 ms first call for the final rows) and budgeted (Requirement 5.5); the e2e orbit right after `ready` with the thumbnails pending draws no still.
- **SG-9**: Addressed with a third option: real stills of each sample from the live renderer's own scene shader (`startStill` and `readStill`, an asynchronous readback since the build), showing sky, sun, haze, water, material, fog and objects at 256 x 144 from a 2x supersampled render. Options (a) and (b) are under Alternatives considered.
- **SG-10**: Addressed. The six rows were rendered in the app and retuned before this revision (Data Models): Rust Plateau and Obsidian Shore keep the values the review found good; Squall Peaks replaces Spires at Dawn, Frost Table replaces Tundra Storm, Dune Lagoons replaces Crimson Dunes and Moon Spires replaces Moonstone Archipelago (which also removes the second archipelago); descriptions match the light; task 1.2 was the look-dev and budget pass with a 1280 x 720 final, a bench and a still per sample (Nov 29), which also retuned Squall Peaks and Frost Table for their fog and placed the objects. The machine was shared with another engineer's work then, so the numbers are upper bounds.
- **SG-11**: Addressed. Samples are `SceneOverrides` built through `normalizeScene(withOverrides(DEFAULT_SCENE, ...))` and frozen with the now-exported `deepFreeze`; tests check authored leaves, the fixed point and that every unset value equals `DEFAULT_SCENE`'s (so fields added later cannot break them); stills use `buildHeightmap`; tasks 5.1 and 5.2 refresh samples for atmosphere and objects.
- **SG-12**: Addressed, without a panel (Alternatives considered). The Samples button is a `GelButton` with a new Cairn `samples` icon, a hint, `aria-expanded` and `aria-controls` (which already pass through `rest`; only `ref` is added), latched while the strip shows, its label hidden at ≤ 420 px; Escape goes through `escapeTarget` with the strip last (Requirement 3.12); focus moves into the strip when the button opens it and back to the button when it closes with focus inside (3.10); tiles are buttons named after their samples with the description as accessible description and hint; the strip sits above the screen, never over it. The name is "Samples", not "Scenes", so it does not sit beside the top bar's "Scene" readout with a near-identical name.
- **SG-13**: Addressed. `arrivedOnLink` is read in `main.tsx` before `checkBootLink()`; any `#scene=` arrival, readable or not, starts with the strip hidden and writes no key (Requirement 4.2); e2e opens `shared.link` and a garbage link on first visits.
- **SG-14**: Addressed. The toast "Opened <name>. Undo returns to your scene." (2.4), and the sample's name in the scene readout and the phone title, plus the lit tile, while the scene matches it apart from the camera, using the store's `onlyCameraDiffers` comparison (`matchingSample`), not plain `scenesEqual` (2.5).
- **SG-15**: Addressed. Old task 1.2 is gone; the sample tests are one task (1.1) in their own file; thumbnail code is tested in its own files; the error table credits `Engine.onStore` for leaving a render; the dismissed-key rule (written on any user hide and on any open) is the same in requirements, design and tasks; task 6.1 updates the steering tables and counts and runs `readme-features.mjs`; task 6.2 checks the built app locally, and the deployed-site check waits for the builder's push.
- **SG-16**: Addressed. Requirement 1.11 is checked by a step in task 1.2 (a shot per sample and a search for the inspiring program's name); the Introduction's first paragraph is product copy. The README generator already lists a spec with no ticked task under "Planned" (commit b7e972b), so no generator change is needed; task 6.1 regenerates the README once the interface tasks are ticked.
- **X2**: Addressed for this spec. No `Scene` literals: samples are overrides on `DEFAULT_SCENE` through `normalizeScene`, so the required blocks that atmosphere (in), objects and terrain shaping add are inherited without edits, and a test pins that.
- **X4**: Relied on and checked. The atmosphere implementation in the working tree keeps the neutral default (coverage 0.5 is the preset's own deck, no fog), and on Nov 29 every built sample carried that default, so the samples look as in the look-dev until task 5.1 adds atmosphere on purpose. The fog shader that landed on Nov 29 is pixel-identical at the default (`.kiro/specs/renderer/design.md`), so it does not change the look-dev; task 1.2 renders with it in.
- **X9**: Addressed. No second relief generator: sample heightmaps come from `buildHeightmap` (the live path, shape-aware once terrain shaping lands) with `remember: false`, so the open scene's memo is never evicted; the terrain-shaping design keeps the option working with its two memos.
- **X10**: Addressed. Stills never run before the first lit frame and build one heightmap per idle callback, only while the view is quiet; a shaped sample's generation cost lands there and in the click that opens it, never on first paint.
- **X12**: Addressed. Exact `src/ui/types.ts` additions (`GallerySample`, `GalleryModel`, `StudioModel.gallery`, `onOpenSample`, `onToggleGallery`, `onDismissGallery`); the required ones and the UI lab updates land in the same task (4.1). The gallery adds no slider, so the shared `onSliderCommit` is untouched.
- **X14**: Partly adopted. The gallery is built against today's features, with separate, cuttable refresh tasks for atmosphere (5.1) and objects (5.2), at most four objects and one glass object per sample, and per-sample budget checks. Baked thumbnails are declined in favour of runtime stills (Alternatives considered).
- **X15**: Addressed except the placement. Link arrivals start with the strip hidden; the phone viewer has no gallery; opening uses `keepEyeAboveWater`; e2e pre-dismisses in the existing sections. The strip goes in the stage above the screen rather than the band below the frame (Alternatives considered).
- **X16**: Addressed. tasks.md has an "Order and cut lines" section: the gallery is third (decisions.md item 1), its showcase tasks are cut first, and every task leaves the app shippable.
- **X17**: Addressed for the gallery. Escape precedence lives in one pure, tested function (`escapeTarget`, shared with the objects spec) in the order of decisions.md item 7; the strip claims no pointer input in the viewport.
- **X19**: Declined in part. No new global property id (P7): the sample checks are example tests over six fixed entries, not a property over generated input, and the one id-tagged test is P1 applied to the samples. The steering updates it asks for are in task 6.1, with "every test file" wording instead of a count.
- **X21**: Addressed. Opening a sample replaces everything (terrain, sky, material, water, camera, and every later block, from the sample or `DEFAULT_SCENE`), as X21 proposes.

### Verification round (Nov 29 afternoon)

- **G1** (task 4.3 ticked although its 3 s check failed for the two samples with objects): Addressed in code. A sample with objects whose objects program is still compiling shows a provisional still of itself without the objects, drawn by the plain preview program, until the full still replaces it; Requirement 5.5 now asks for a still on every tile within 3 s (the provisional one counts while the program compiles), task 4.3's check says so, and it was measured: every tile 2.08-2.28 s after the first lit frame, the two full stills 8.4-8.9 s (built app, fresh profile). The compile order is unchanged, so a render pressed soon after load is not slowed (judge path 4.29-4.48 s on a first visit). A cold-cache e2e section now checks it on every run.
- **G2** (opening a sample moved the selection onto the sample's object): Addressed. `onOpenSample` clears the selection first, and the engine keeps an index only for an edit in place (`editedInPlace`), which also covers a pasted link and the undo of a sample open; a unit test and an e2e check (Add a sphere, open Obsidian Shore, the selection null, Delete removes nothing).
- **G3** (the focus ring cut off by the scrolling row): Addressed. The row's padding is 5 px with a -5 px margin; e2e checks the ring's box against the row.
- **G4** (the descriptions read twice): Addressed. Their container is `hidden`; e2e checks the strip's accessibility snapshot.
- **G5** (42 px tiles in short stacked windows): Addressed. The height tiers apply to the desktop studio only; the stacked editor keeps 72 px tiles and its label; the tiles at their widest are centred (auto margins). e2e checks 1280 x 500.
- **G6** (a third top-bar row at 480-560 and 360 px): Addressed. The Samples label hides at ≤ 560 px in the stacked editor, the dividers at ≤ 500 px, and the gaps close up at ≤ 380 px; e2e checks 480 x 800 and 360 x 740 with a two-row top bar. The narrow bands where the top bar takes three rows (about 421-470 px and under 355 px) took three before the gallery too.
- **G7** (names cut short at laptop sizes): Addressed. On a tile 100 px wide or less (a container query) the caption drops the capitals and the tracking, and every name fits down to 72 px; e2e checks every caption at five laptop sizes. The verifier's optional edge fade for a scrolling row was not added: the half-shown sixth tile already says the row goes on.
- **G8** (Squall Peaks flat; the cairn read as a snowman): Addressed by look-dev (task 7.4, Data Models): Squall Peaks has a thinner mist, a lighter deck and a lower side light, and its lake shows the reflections; the cairn is Gold, which reads as a stacked marker; other finishes and a ledge placement still read as a snowman, because the cairn shape itself is three rounded stones (objects spec; not changed here). Still a matter of taste for the builder.
- **G9** (e2e checks that could not see their failures): Addressed. (a) the canvas's size at the first lit frame is recorded in that callback (`readyCanvas`); (b) a section with its own browser checks the cold-cache stills; (c) the live switch to the phone viewer and back is checked; (d) a render pressed at once on a first visit is checked for 32 samples under 20 s, and for no still while the result shows.
- **N1** (a 0.8-1.1 s long task after the first lit frame on cold profiles, not caused by the gallery): Addressed. A CPU profile put it in the preset tiles' first PNG encode (`putImageData` and `toDataURL` on an accelerated 2D canvas waiting on the GPU process, which compiles the plain final program then); both thumbnail encoders now use main-memory canvases (`willReadFrequently`), and the task is 0.06-0.28 s on a cold profile.
