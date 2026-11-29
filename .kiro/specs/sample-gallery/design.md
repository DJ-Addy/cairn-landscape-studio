# Design: Sample gallery

## Overview

Six samples live in `src/scene/samples.ts`. Each is authored as overrides on `DEFAULT_SCENE` and built through `normalizeScene`, so every field a sample leaves alone, including the ones later specs add (`objects`, `terrain.shape`), takes its default and nothing has to be rewritten when they land. One surface shows them: a strip of six tiles at the top of the stage, above the viewport's screen. It is shown on a first visit that did not arrive on a link, and the Samples button in the top bar shows and hides it at any time. Opening a sample is one ordinary undo step (`updateScene(() => withSample(sample))`), so links, undo and P1 behave exactly as for any other scene.

Each tile shows a 256 x 144 still of the sample itself, rendered by the live `CairnRenderer` with the scene shader's preview program into an offscreen target (`renderStill`), so it shows the sky, sun, haze, water and material, and later the atmosphere and objects, with no second shader and no second WebGL context. Stills are made only after the first lit frame, only while the strip is shown outside the phone viewer, one step per idle callback and only while the view is quiet; until then a tile shows its sky preset's swatch. The phone viewer shows no gallery at all.

No runtime dependency is added and no network request is made: the samples are a few kilobytes of overrides and text in the bundle, and the thumbnails are rendered on the visitor's GPU.

## Decisions this design follows

- `docs/reviews/spec-review/decisions.md` item 1: the gallery is third (after atmosphere and objects) and every task leaves the app typechecking, tested and working. Item 2: new scene blocks are required in memory and left out of links at their defaults; samples are built from `DEFAULT_SCENE`, so they inherit those blocks. Item 4: the racks cannot grow; the strip takes height from the stage, never from a rack, so it does not compete with the atmosphere's Sun | Air tab or the objects' Objects page. Item 7: Escape leaves a render first, then clears an object selection, then closes the gallery. Item 8: samples from `DEFAULT_SCENE` with overrides; thumbnails that show sky, water and material within the first-lit-frame budget; samples refreshed to show atmosphere and objects once those exist (tasks 5.1 and 5.2).
- The atmosphere spec as being implemented on Nov 29 (read from the working tree, its tasks 1 to 5.1 ticked): `SkyState.atmosphere: AtmosphereState` is required, `DEFAULT_ATMOSPHERE` is exported from `src/scene/defaults.ts` and is neutral (coverage 0.5 is the preset's own deck, fog density 0), `linkJson` in `src/scene/serialize.ts` leaves the block out of a link at its default, `isDefaultAtmosphere` is exported from `src/scene/validate.ts`, `buildSceneUniforms` reads the block, the ground fog is in the shader (`groundFog` and `applyAtmosphere` in `sky.glsl`, pixel-identical at the default), and `withSkyPreset` in `src/app/skySun.ts` applies a preset's sun, haze and atmosphere in one step. Its reusable rack mechanism, `PagedSlab` in `src/ui/controls.tsx` (a switch in a slab head that pages the slab's body), and the Air page built with it (its task 5.2) are in progress. The gallery is not a rack page and takes no rack height, so it neither uses nor competes with `PagedSlab`; it needs nothing from atmosphere until task 5.1, which only adds overrides.
- The objects spec as revised on Nov 28 (requirements and design in the working tree; not implemented): `Scene.objects` is a required array of at most 12 `SceneObject` (`kind`, `material`, `u`, `v`, `lift`, `size`, `yaw`), `DEFAULT_SCENE.objects` is `[]`, `buildSceneUniforms` packs the objects and the shader seats each one on the heightmap texture it samples, scenes with objects use a second program chosen by `sceneProgram(gpu, q, objects)` (null while it compiles in the background), and `escapeTarget` in `src/app/shortcuts.ts` orders Escape as link fallback, render, object selection. The gallery uses `sceneProgram` in `renderStill` once it exists and puts its strip last in `escapeTarget`. Whichever of the two specs lands second extends `escapeTarget`.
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
    RS["renderer.ts\nCairnRenderer.renderStill"]
    GL["gl.ts\nflipRows"]
    RS --> GL
  end
  subgraph app["src/app"]
    TH["sampleThumbnails.ts\nuseSampleThumbnails"]
    EN["engine.ts\nisQuiet, renderStill, stillsDrawn"]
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
                         // program this scene needs is still compiling: try again later
  | { status: 'failed' }; // disposed, or the upload, draw or readback threw

// new public method of CairnRenderer
/**
 * Renders one still of `scene` over `heights` into an offscreen width x height RGBA8 target
 * with the preview-quality scene program renderPreview would use for that scene (the same
 * shader source as every frame; one centred sample; fovScale 1, so it frames exactly what a
 * final render of that scene frames; no brush ring) and returns its pixels.
 *
 * It uses its own height texture and target (created on first use, kept in Gpu, deleted in
 * deleteGpu and dropped with the Gpu on context loss), never draws to the canvas, and leaves
 * the live heightmap texture, scene and uniforms alone: it only sets previewUniformsVersion to
 * -1 so the next preview frame uploads the live uniforms again. Width and height are clamped
 * to [16, 1024].
 */
renderStill(scene: Scene, heights: Float32Array, width: number, height: number): StillResult;
```

`Gpu` gains `stillHeightTex: WebGLTexture | null` and `stillTarget: Target | null`. Every per-scene GPU input of a still comes from its two arguments, through the functions the live path uses: `buildSceneUniforms(scene)` and `applySceneUniforms` (which, once objects exist, also pack them), the still's own height texture uploaded with `uploadHeights` (from which the objects program seats objects), and the terrain-box top `heightBound(heights)`. The per-frame uniforms are set as `renderPreview` sets them, with `uTanHalfFov = tanHalfFov` (fovScale 1), `uImageSize = (w, h)`, `uPixelScale = 1`, `uJitter = (0.5, 0.5)`, `uSeed = 0`, and `applyBrushUniforms(p, null)`. The program is `gpu.preview` today; once objects exist it is `sceneProgram(gpu, PREVIEW_QUALITY, scene.objects.length > 0)`, and a null program (still compiling) is `busy`. A later spec that adds per-scene GPU state outside these paths computes it for the still from `(scene, heights)` in the same task, or the thumbnails will not show it; task 5.2 checks this for objects.

Why the preview program and not the final one: the final program is compiled in the background after the first preview frame (a blocking compile takes 1.9-3.3 s on this GPU on `render-test.html#compile`: 3.0-3.3 s in the Nov 28 review, a median of 1.9-2.2 s in `.kiro/specs/renderer/design.md` on Nov 29), so stills from it would wait that long after the first lit frame on a cold profile, while the preview program is linked before the first lit frame. Both compile the same source (`shaders.md`); a 512 x 288 preview-quality still reduced to 256 x 144 matched the look of the sample's final render in the Nov 28 look-dev (`shots/sample-gallery-spec/still-squall.png`, `still-moon.png`).

`render-test.html` (`src/render/renderTest.ts`) gains two hash options (and its header comment lists them):

- `sample=<id>`: the page's scene is `sampleById(id).scene` instead of the one built from the other scene keys (`scale` still applies). Used for look-dev and the per-sample budgets: `render-test.html#sample=<id>`, `#bench&sample=<id>` and `#final&w=1280&h=720&sample=<id>`.
- `still=<id>` (with `w` and `h`, default 512 x 288; an unknown or missing id means the first sample): the live preview shows the page's own scene (the default scene unless other keys say otherwise), and the still is of the named sample over its own `buildHeightmap(sample.scene.terrain)`, so a still that leaked state into the live frame would show. The page draws the preview and reads back a checksum of the canvas, calls `renderStill` until it is not `busy` (up to 10 s), then five more times, draws the preview again and reads it back, and shows the still at 512 x 288 with its 256 x 144 reduction beside it over the canvas. It reports `stats.stillMs` (median wall time of the five `ok` calls, `readPixels` included), `stats.stillWaitMs` (time spent `busy` first), `stats.stillStd` (luma standard deviation of the still, a not-blank check) and `stats.previewUnchanged` (the two checksums match).

### `src/app/engine.ts`

```ts
/**
 * True when nothing is moving: no final render job, status idle, renderer in 'preview', no
 * pointer held on the viewport, no sculpt stroke, no orbit or zoom input pending, nothing
 * waiting to be drawn (dirty false), the resting frame already sharpened (settled true), and
 * no preview frame drawn in the last SETTLE_MS (160 ms).
 */
isQuiet(): boolean;

/**
 * this.renderer.renderStill(...) while isQuiet(); { status: 'busy' } otherwise. Does not mark
 * the view dirty. Counts the 'ok' results (stillsDrawn).
 */
renderStill(scene: Scene, heights: Float32Array, width: number, height: number): StillResult;

/** Test hook: stills rendered since boot. */
stillsDrawn(): number;
```

### `src/app/thumbnails.ts` and `src/app/sampleThumbnails.ts` (new)

`thumbnails.ts` exports its existing `idle(fn)` helper unchanged (`requestIdleCallback` with a 600 ms timeout, or a 30 ms timer), so preset tiles and sample tiles are scheduled the same way and interleave.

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
 * JPEG data URLs (quality 0.85) of the samples' stills, filling in while `enabled`. Cached for
 * the page load in a module-level Map keyed by sample id, so hiding and showing the strip, or
 * switching layouts, never renders a still again.
 */
export function useSampleThumbnails(engine: Engine, enabled: boolean): Partial<Record<SampleId, string>>;
```

The schedule, one step per `idle()` callback, in `SAMPLE_IDS` order, for samples not yet cached and not given up:

1. If `enabled` is false, stop (the effect runs again when it turns true; cached thumbnails stay).
2. If `engine.isQuiet()` is false, schedule the same step again without counting an attempt. Both kinds of step wait for a quiet view, so neither a heightmap build nor a still starts during a drag.
3. If the sample has no heightmap yet, build it with `buildHeightmap(sample.scene.terrain, { remember: false })` (36-107 ms, see Data Models) and schedule the next step.
4. Otherwise call `engine.renderStill(sample.scene, heights, STILL_WIDTH, STILL_HEIGHT)`. On `ok`, put the pixels on a 512 x 288 canvas, draw that onto a 256 x 144 canvas (`imageSmoothingQuality = 'high'`) and take `toDataURL('image/jpeg', 0.85)` (about 8-15 kB); the two canvases are created once per module. Cache it, drop the heightmap and publish. On `busy`, try again after a 250 ms timer and the next idle callback, without counting an attempt. On `failed`, or an exception while encoding, count a failed attempt (`console.warn` once per sample, never `console.error`); at `MAX_STILL_ATTEMPTS` give up on that sample for the page load.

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
/** The view-model tiles, in SAMPLE_IDS order, with placeholders and any thumbnails ready so far. */
export function gallerySamples(thumbs: Partial<Record<SampleId, string>>): GallerySample[];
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

Escape precedence is one pure function, used by `App.tsx`'s `escape` handler (decisions.md item 7). If the objects spec has already added it, the gallery appends `galleryOpen` and `'gallery'` last; if not, task 2.1 creates it without `selection`, and the objects spec inserts `selection` before `'gallery'` when it lands.

```ts
export type EscapeTarget = 'linkFallback' | 'render' | 'selection' | 'gallery';
export function escapeTarget(state: {
  linkFallback: boolean;
  renderPhase: RenderStatus['phase'];
  selection?: number | null; // objects spec; absent until objects lands
  galleryOpen: boolean;      // the strip is on screen (never in the phone viewer)
}): EscapeTarget | null;
// The first that applies: the link fallback, a running or finished render, an object selection, the strip.
```

### `src/main.tsx`

`boot()` starts with `const arrivedOnLink = readSceneLink().status !== 'none'`, before `checkBootLink()` (which clears an unreadable hash) and before `syncUrlWithScene()` can rewrite the address, and passes it to `App` on both mounts: `mount(root, engine, ready, arrivedOnLink)` renders `<App engine={engine} ready={ready} arrivedOnLink={arrivedOnLink} />`. In `onFirstFrame`, `window.__cairn` gains two test hooks: `readyAt` (the `performance.now()` of the first lit frame) and `stills: () => engine.stillsDrawn()`.

### `src/app/App.tsx`

- Props: `{ engine: Engine; ready: boolean; arrivedOnLink: boolean }`.
- State: `galleryOpen`, initialised with `stripShownAtStart({ arrivedOnLink, dismissed: loadGalleryDismissed() })`, so the strip is part of the first layout; a ref mirrors it for the memoised actions.
- `closeGallery(withToast: boolean)`: `setGalleryOpen(false)`, `saveGalleryDismissed()`, and `showToast(SAMPLES_DISMISSED_TOAST)` when `withToast`.
- `const sampleThumbs = useSampleThumbnails(engine, ready && !narrow && galleryOpen)`.
- `const opened = useMemo(() => matchingSample(scene), [scene])`.
- `gallery: GalleryModel = { samples: gallerySamples(sampleThumbs), open: galleryOpen, openedId: opened?.id ?? null }` (memoised on its inputs).
- Actions:
  - `onOpenSample(id)`: `sampleById(id)`, unknown ids ignored; `updateScene(() => withSample(sample))` (one undo step; `Engine.onStore` leaves any render on the store change); `saveGalleryDismissed()`; `showToast(sampleOpenedToast(sample.name))`. The strip stays open.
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
- `src/ui/icons.tsx`: a new `samples` glyph drawn for Cairn (three framed landscape cards fanned like a hand of cards), in the same 20 x 20 stroke style.
- `src/ui/TopBar.tsx`: new props `samplesOpen: boolean`, `samplesRef: Ref<HTMLButtonElement>`, `onToggleSamples(): void`. The Samples button is the first item in `.topbar__actions`, followed by a `.topbar__divider`: `<GelButton icon="samples" label="Samples" testId="samples-button" ref={samplesRef} aria-expanded={samplesOpen} aria-controls={samplesOpen ? 'samples-strip' : undefined} hint="Samples: six ready-made scenes to start from. One click opens one; Undo returns to your scene." onClick={onToggleSamples} />`.
- `src/ui/GalleryStrip.tsx` (new): `GalleryStrip({ samples, openedId, returnFocusTo, onOpen, onDismiss })`, memoised. `<section id="samples-strip" className="gallery-strip" data-testid="samples-strip" aria-label="Samples">` holding an engraved vertical "Samples" label (`aria-hidden`), a row of six tiles, and a close `GelButton` (`shape="round"`, `size="sm"`, `icon="close"`, `testId="samples-dismiss"`, `aria-label="Hide samples"`, hint "Hide samples. The Samples button in the top bar brings them back."). Tiles: `<button className="tile tile--sample">` with `data-testid="sample-<id>"`, `data-thumb="ready"` or `"pending"`, `data-hint={hint}`, `aria-describedby` pointing at a visually hidden (`sr-only`) span with the description, and `aria-current="true"` plus `is-active` on the tile whose id equals `openedId`. Inside: `.tile__img` with the thumbnail as `background-image`, or with `is-pending` and the placeholder as an inline `background` until it is ready; `.tile__caption` with the name. On mount, when focus is on `returnFocusTo.current` (the strip was opened from the button), focus moves to the first tile; while mounted it tracks whether it holds focus (`focusin` and `focusout`), and when it unmounts holding focus, focus moves to `returnFocusTo.current`. It handles no keys itself: Escape goes through `escapeTarget`.
- `src/ui/Studio.tsx`: `sceneTitle(model)` returns the name of the sample whose id is `model.gallery.openedId` when there is one. `DesktopStudio` holds `const samplesRef = useRef<HTMLButtonElement>(null)`, passes it to `TopBar` and `GalleryStrip`, renders the stage as `<main className={model.gallery.open ? 'stage stage--samples' : 'stage'}>` and `{model.gallery.open && <GalleryStrip ... />}` as its first child, before `Screen`. `PhoneStudio` renders neither.
- `src/ui/styles/gallery.css` (new), imported by `src/ui/styles/index.css` right after `studio.css`. Rules in Layout below.
- UI lab: `src/ui/lab/mockData.ts` `mockModel()` gains a `gallery` with six mock samples (mock names and sky-swatch placeholders, two of them with a painted CSS-gradient "thumbnail", never the real table), `open: false`, `openedId: null`; `src/ui/lab/UiLab.tsx` gains no-op `onOpenSample`, `onToggleGallery` and `onDismissGallery` and a state `samples` (`STATES` and `modelFor`) with the strip open and the second mock sample current.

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

The strip: a recessed well (the `.tile` well colours, bevelled like the rack slabs) with 6 px padding; a 16 px vertical engraved label; the tile row (`flex: 1; min-width: 0; display: flex; gap: 6px; overflow-x: auto`); the close button. Tiles are `flex: 1 1 0` at `aspect-ratio: 16 / 9`, at least 72 px wide and at most `--sample-tile-h * 16 / 9` wide, where `--sample-tile-h` is 72 px, 56 px under `@media (max-height: 700px)` and 42 px under `@media (max-height: 600px)`; so the strip is at most 84, 68 and 54 px tall. When six 72 px tiles do not fit (a stage narrower than about 540 px, such as 901 x 700, where the stage is 365 px wide), the row scrolls inside the strip, never the page. `.tile--sample .tile__caption` is the existing overlaid caption, slimmed (6 px top padding, 8.5 px type) so a 42 px tile keeps most of its picture.

The Samples button: `.gel[aria-expanded='true']` gets the latched look of `.gel[aria-pressed='true']` (in `gallery.css`). The top bar gains about 125 px (the pill, a divider and two gaps). Measured on Nov 29, the scene readout's area is 431 px at 901 px wide (306 px after the button, against the 300 px its "Scene" label and 240 px readout need) and 326 px at 800 px wide (too little). So, in the stacked editor up to 900 px wide, the top bar wraps the way it already does at ≤ 560 px: `flex-wrap: wrap`, the scene readout on its own row (`order: 3; flex: 1 0 100%`) and the actions pushed right (`margin-left: auto`), in `@media (max-width: 900px)` for `.studio:not(.studio--narrow)`. At ≤ 420 px the existing rule hides every top-bar pill label, the Samples label included. If the 901 x 700 check in task 4.1 finds the readout under 240 px, the Samples label is hidden below 1000 px wide as well.

## Data Models

### The six samples

All values are on the `normalizeScene` grids (0.1° for angles, 0.001 for haze, level and distance, 0.1 for fov), within `src/scene/constants.ts`, and authored as overrides; every field not in the table (strokes, `sky.atmosphere` until task 5.1, and later objects and shape) comes from `DEFAULT_SCENE`. `DEFAULT_SCENE` is peaks / clear / alpine, seed 1234, water 0.2, camera 120 / 7 / 2.2 / 42.

| # | id | Name | Preset | Seed | Sky | Sun az | Sun el | Haze | Material | Water | Level | Yaw | Pitch | Dist | FOV |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `squallPeaks` | Squall Peaks | `peaks` | 7421 | `storm` | 280 | 30 | 0.32 | `tundra` | on | 0.16 | 300 | 9 | 2.3 | 40 |
| 2 | `rustPlateau` | Rust Plateau | `mesa` | 3307 | `dusk` | 285 | 11 | 0.35 | `sandstone` | off | 0.12 | 155 | 12 | 2.8 | 38 |
| 3 | `obsidianShore` | Obsidian Shore | `archipelago` | 9154 | `clear` | 195 | 22 | 0.08 | `basalt` | on | 0.26 | 40 | 9 | 2.6 | 44 |
| 4 | `frostTable` | Frost Table | `canyon` | 5512 | `clear` | 260 | 24 | 0.18 | `alpine` | on | 0.1 | 210 | 18 | 2.8 | 40 |
| 5 | `duneLagoons` | Dune Lagoons | `dunes` | 2883 | `dusk` | 1 | 5 | 0.25 | `sandstone` | on | 0.08 | 85 | 8 | 1.9 | 44 |
| 6 | `moonSpires` | Moon Spires | `peaks` | 6671 | `bloodMoon` | 355 | 6.5 | 0.3 | `moonstone` | on | 0.22 | 190 | 9 | 2.4 | 42 |

Descriptions, written to match the renders:

1. **Squall Peaks**: "Snow-streaked peaks under a heavy slate sky, mirrored in a cold grey lake."
2. **Rust Plateau**: "Banded red buttes cast long dusk shadows across the desert floor."
3. **Obsidian Shore**: "Black sea stacks stand in a glassy sea, the sun glinting off the water."
4. **Frost Table**: "A snow-capped table mountain rises sheer from a clear blue lake."
5. **Dune Lagoons**: "Wind-carved dunes and still lagoons under an amber and violet dusk."
6. **Moon Spires**: "Dark spires stand against a huge red moon over still water."

Light, relative to the camera (`sun.azimuth === camera.yaw` puts the sun behind the camera): Squall Peaks is front-lit (the sun 20° off straight behind the camera); Frost Table side-lit from the right (+50°, like the default scene); Dune Lagoons raked from the left (-84°, elevation 5); Rust Plateau and Obsidian Shore are lit from behind and to the side (+130° and +155°), which gives the long shadows and the sun glint their descriptions name; Moon Spires has the framed moon in the frame (the Blood Moon preset is `framed`, and 355° / 6.5° is `suggestedSun('bloodMoon', camera)` for the sample's camera, checked on Nov 29).

Each row's (terrain preset, sky preset, material) is used by no other row and not by `DEFAULT_SCENE`; peaks, dusk, clear and sandstone each appear twice, in different combinations. Squall Peaks reuses the seed of the first draft's "Spires at Dawn" with another sky, material and view: the review found that row's backlit view contradicted its description and nearly repeated the default scene.

Checked against the working tree on Nov 29 with `npx vite-node shots/sample-gallery-revision/check-rows.ts` (no GPU): every authored value survives `normalizeScene`, each built scene is a fixed point, P1 holds, `eyeAboveWater` is true and `keepEyeAboveWater` returns the scene unchanged, each built scene's `sky.atmosphere` is the neutral default, and the link payloads are 67-86 characters (68, 86, 70, 67, 75, 72; the default scene's is 51). `generateBase` for the six rows took 36-71 ms on its first call (64-107 ms on Nov 28 under load; 27-54 ms best of 5).

Look-dev on Nov 28 (`shots/sample-gallery-spec/`, git-ignored; `lookdev.mjs` there opens each row in the app at 1440 x 900, presses R and saves the 1280 x 720 result; Frost Table and Moon Spires were rendered under their working names `meadowGorge` and `moonstoneNight` with the same values): all six read at tile size and match their descriptions (the four finals and the contact sheet were looked at again on Nov 29). The GPU was shared with another session's test runs then (the default scene's final took 7.1 s against its 3.9-4.1 s baseline), so these timings are relative only:

| id | Final 1280 x 720 (contended GPU) |
| --- | --- |
| `squallPeaks` | 16.2-17.0 s, 32 samples |
| `rustPlateau` | 7.8 s, 32 samples |
| `obsidianShore` | 5.1 s, 32 samples |
| `frostTable` | 4.6 s, 32 samples |
| `duneLagoons` | 4.4 s, 32 samples |
| `moonSpires` | 16.6 s with 32 samples; 18.2 s with only 15 of 32 in a second run |

Squall Peaks and Moon Spires cost about 2.3-2.6 times the default scene, and Moon Spires once hit the render time budget. Task 1.2 re-measures all six on a quiet machine against Requirement 1.8 and retunes a row that misses it.

### Showcase plan (tasks 5.1 and 5.2)

Starting values; the look-dev in each task decides. The sample list is planned so these land as overrides only: no row is added or removed, no test written before them changes, and each adds its own test.

- Atmosphere (task 5.1, once the atmosphere spec's fog and Air tab have shipped): Squall Peaks gets a heavier deck and mist on the lake (`sky.atmosphere: { clouds: { coverage: 0.8 }, fog: { density: 0.35, height: 0.2 } }`, near what picking Storm suggests: coverage 0.9, fog 0.4 at 0.35); Frost Table gets low mist round the mountain's foot (`fog: { density: 0.4, height: 0.12 }`). The other samples keep the neutral default: picking their sky preset again in the studio applies that preset's own suggestion (`withSkyPreset`), which is expected and not a bug.
- Objects (task 5.2, only if the objects spec ships; cut with it): Frost Table gets one `cairn` on its summit plateau; Obsidian Shore gets one `sphere` in `mirrorChrome` on a sea stack. At most four objects and one `clearGlass` object per sample (Requirement 1.10), with the kind and material names the objects spec ships.

### Storage

`localStorage['cairn.gallery.dismissed'] = '1'`, written when the user hides the strip (close control, Escape or the Samples button) and when a sample is opened; read once when `App` mounts. It is a per-browser convenience like `cairn.prefs.v1`; nothing else depends on it.

## Thumbnail timeline and budgets

On a first visit (built app, fresh profile): no thumbnail work runs before the first lit frame (about 2.7 s cold, 0.3 s with cached shaders); only the strip's markup with placeholders is part of the first layout, so the canvas is sized once. After `ready`, the idle queue interleaves the five preset relief tiles (17-50 ms each) with the six samples (a 36-107 ms heightmap, then a still: an estimated 1.5-2 ms of GPU at 512 x 288 from the preview's 7.4-8.3 ms at 1080 x 675 on `#bench`, the `readPixels` wait and a JPEG encode). Sample steps run only while the view is quiet, so an orbit drag never starts one (the preset relief tiles keep today's schedule). Expected: all six thumbnails about 1-1.5 s after `ready` on a quiet machine; required: within 3 s (Requirement 5.5). Once samples carry objects (task 5.2), their stills wait for the objects preview program, which the objects spec compiles in the background after the first frame; on a cold profile that can take seconds (the plain programs take 1.7-4.0 s to compile here, depending on load), so task 5.2 measures those samples against the 3 s and reports a miss instead of hiding it.

| Budget | Requirement | How it is measured | Task |
| --- | --- | --- | --- |
| First lit frame within 3 s, first visit with the strip | 5.2 | `npm run build`, `npm run preview`, then three runs of `node scripts/smoke.mjs --url http://127.0.0.1:4173/ --settle 0 --eval "performance.now()" --out shots/gallery/ready-<n>.png` (each run a fresh profile; the value overstates by up to the 100 ms polling step, the same before and after); median before (0.1) and after (6.2), plus `window.__cairn.readyAt` after | 0.1, 6.2 |
| All six thumbnails within 3 s of `ready`, view still | 5.5 | built app: smoke with `--wait "document.querySelectorAll('[data-thumb=ready]').length === 6" --eval "performance.now() - window.__cairn.readyAt"`; the dev-server e2e check uses 5 s as a regression guard and records `metrics.sampleThumbsMs` | 4.3, 6.2 |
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
| `renderStill` is `busy` (a render shown, the context lost, the objects program still compiling) | Try again after 250 ms and an idle callback; no attempt is counted, so a sample with objects waits for its program instead of giving up |
| `renderStill` is `failed` (disposed; the upload, draw or readback threw), or encoding throws | One failed attempt, `console.warn` once for that sample; after `MAX_STILL_ATTEMPTS` the tile keeps its placeholder for the page load |
| The context is lost and restored mid-queue | `busy` while lost; after the restore the queue carries on, and the still's texture and target are created again on first use |
| The layout switches to the phone viewer | The strip is not rendered, the queue stops (`enabled` false), no key is written; cached thumbnails stay for when the layout switches back |
| Escape in the phone viewer with `galleryOpen` true | `galleryOpen && !narrow` is false, so Escape does what it did before (link fallback or render) |
| A sample's authored value would be changed by `normalizeScene` | `src/scene/samples.test.ts` fails ("every authored override survives normalizeScene"); it never reaches the app |
| A later spec adds a scene field | The sample takes its default; "every value a sample does not set equals DEFAULT_SCENE's" keeps passing with no edit |
| A later spec adds per-scene GPU state that `renderStill` does not compute | That feature is missing from the thumbnails; task 5.2 checks that a sample with objects shows them in its thumbnail |

## Testing Strategy

Unit and property tests (Node, Vitest; a test name starts with a property id only where one applies):

| File | Test | Checks | Task |
| --- | --- | --- | --- |
| `src/scene/samples.test.ts` (new) | six samples with unique ids, names and descriptions, in SAMPLE_IDS order | Requirement 1.1 | 1.1 |
| `src/scene/samples.test.ts` | every authored override survives normalizeScene | each leaf of each `overrides` (arrays compared whole) equals the built scene's value at that path (1.3) | 1.1 |
| `src/scene/samples.test.ts` | every value a sample does not set equals DEFAULT_SCENE's | for each leaf path of `DEFAULT_SCENE` not under an override path, the built scene has the same value (1.2); written over `DEFAULT_SCENE`'s own leaves, so a field added later is covered without editing the test | 1.1 |
| `src/scene/samples.test.ts` | every sample scene is a fixed point of normalizeScene | `scenesEqual(normalizeScene(s.scene), s.scene)` (1.3) | 1.1 |
| `src/scene/samples.test.ts` | P1: every sample survives the link round trip | `decodeScene(encodeScene(s.scene))` deep-equals `s.scene` (1.6) | 1.1 |
| `src/scene/samples.test.ts` | no sample carries brush strokes | `s.scene.terrain.strokes` is `[]` (1.4) | 1.1 |
| `src/scene/samples.test.ts` | samples differ from each other and from the default scene | unique (terrain preset, sky preset, material) triples, none equal to `DEFAULT_SCENE`'s (1.5) | 1.1 |
| `src/scene/samples.test.ts` | withOverrides merges objects, replaces arrays and primitives, never mutates | on frozen inputs (1.2) | 1.1 |
| `src/scene/samples.test.ts` | matchingSample ignores the camera and nothing else | a sample at another camera matches it; changing the haze, the seed or the water does not; `DEFAULT_SCENE` matches none (2.5) | 1.1 |
| `src/scene/samples.test.ts` | sampleById finds every sample and nothing else | each id, and `undefined` for `'nope'` and `''` | 1.1 |
| `src/scene/samples.test.ts` | SAMPLE_SCENES is deep-frozen | `Object.isFrozen` on every nested object | 1.1 |
| `src/scene/samples.test.ts` | at least two samples use a non-default atmosphere | `!isDefaultAtmosphere(s.scene.sky.atmosphere)` for two or more (1.9) | 5.1 |
| `src/scene/samples.test.ts` | at least two samples place objects, at most four and one glass in any | (1.10) | 5.2 |
| `src/terrain/heightfield.test.ts` | buildHeightmap with remember: false keeps the remembered base | the same map as with the memo; `__rememberedBaseKey()` unchanged after building another terrain (5.6) | 3.2 |
| `src/render/render.test.ts` | flipRows turns bottom-up rows into top-down rows | 3 x 2 and 1 x 1 examples, length `w * h * 4`, input untouched (5.1) | 3.1 |
| `src/app/gallery.test.ts` (new) | withSample lifts nothing for the shipped samples and lifts a drowned camera | equals `s.scene` for all six; raises the pitch on a copy with high water (2.1, 1.7) | 2.1 |
| `src/app/gallery.test.ts` | stripShownAtStart | all four combinations of `arrivedOnLink` and `dismissed` (4.1, 4.2, 4.4) | 2.1 |
| `src/app/gallery.test.ts` | toast and hint texts | exact strings (2.4, 3.9, 3.11) | 2.1 |
| `src/app/gallery.test.ts` | gallerySamples | six tiles in order; placeholder is `SKY_PRESETS[preset].swatch`; hint from `sampleHint`; a given thumbnail passes through, others are undefined (3.3, 5.4) | 2.1 |
| `src/app/gallery.test.ts` | reopening the open sample adds no undo step | with the store reset (`__resetStoreForTests`) to a sample at another camera, `updateScene(() => withSample(sample))` restores the sample's camera and leaves `getHistory().canUndo` false (2.6) | 2.1 |
| `src/app/prefs.test.ts` (new) | the dismissed flag survives missing, throwing and working storage | `vi.stubGlobal('window', ...)` with a map, a throwing `getItem` and a throwing `setItem` (4.3, 4.4, 4.5) | 2.1 |
| `src/app/appLogic.test.ts` | every sample opens with the eye above the water | `eyeAboveWater(s.scene)` for all six (1.7) | 2.1 |
| `src/app/appLogic.test.ts` | escapeTarget order | every combination of the inputs returns the first that applies, with the strip last (3.12) | 2.1 |

End-to-end (`scripts/e2e.mjs`, real GPU). From task 4.2, `run()` and `openApp` write the dismissed key before the page loads (`ctx.addInitScript(() => { try { localStorage.setItem('cairn.gallery.dismissed', '1'); } catch {} })`), so every section that existed before this spec, and every section another spec adds through `openApp`, runs as a returning visitor with the strip hidden (Requirement 8.3); `openApp` gains a last parameter `{ gallery: true }` that skips it. A new `galleryChecks(browser, base, shared)` section runs after the layout checks; each check reads the sample data with `import('/src/scene/samples.ts')` in the page.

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
| All six tiles turn `data-thumb="ready"` within 5 s of `__cairn.readyAt` (time recorded in `metrics.sampleThumbsMs`); each data URL decodes in the page (`Image.decode()`) to 256 x 144 with a luma standard deviation above 8, no two are equal, and `__cairn.stills()` is 6; hiding and showing the strip leaves it at 6 | 5.1, 5.4, 5.5 | 4.3 |
| An orbit drag right after `ready` with thumbnails pending keeps 30 fps or better, and `__cairn.stills()` is the same 200 ms into the drag and at its end | 5.3, 5.8 | 4.3 |
| The preview canvas's statistics are the same before and after the thumbnails while the view is still | 5.6 | 4.3 |
| The phone first visits from task 4.2 end with `__cairn.stills()` at 0 | 6.1 | 4.3 |
| The gallery section's request log has no request outside the app's origin | 8.2 | 4.3 |

Smoke and look-dev: `render-test.html#still=<id>` for each sample (the still frames and looks like that sample's final; `previewUnchanged` true; `stillStd` above 8), `render-test.html#final&w=1280&h=720&sample=<id>` and `#bench&sample=<id>` for the budgets, and `npm run smoke -- --page "ui-lab.html#samples"` for the component. Every screenshot is opened and looked at.

## Alternatives considered

- **A separate Samples panel over the right rack** (the first revision of this spec, and SG-12's suggestion). Declined in favour of one strip that the button shows and hides: one component instead of two, no overlay covering the sky dome and Render, no press-outside handling, no second placement per layout tier, and the frame keeps its size at the tested sizes. The strip also stays open after a sample opens, so samples can be compared.
- **Baked thumbnails** (X14; SG-9 option b): images rendered by a script and committed. Declined. They go stale with every sample retune and every change to the look (the atmosphere and objects work is changing it now); they need a GPU bake script and a staleness test; and they add about 30-40 kB gzipped to the bundle. Runtime stills cost about half a second of idle CPU after the first frame and are always current.
- **Relief map with a water tint, sky swatch and material badge** (SG-9 option a). Declined: no real sky, sun, haze or material shading, which decisions.md item 8 asks for. The sky swatch survives as the placeholder.
- **Stills with the final-quality program**. Declined: it links seconds after the first frame on a cold profile, and at 256 x 144 the preview program's still matches the final's look (see `renderStill`).
- **A second, offscreen `CairnRenderer`**. Declined: a second WebGL context compiles the scene shader again (1.7-4.0 s on this GPU, `render-test.html#compile`, depending on load).
- **Building sample heightmaps in a Web Worker**. Not now: a worker chunk, messaging and a fallback, for work that already runs one piece per idle callback and never starts during a drag. Revisit if the e2e frame-rate check or a profile shows a hitch.
- **The strip in the letterbox band below the frame** (X15). Declined: a stage wider than 16:9 has no band, so the strip would have to cover the frame or vanish; taking height from the stage keeps the frame's size at the tested sizes.
- **A gallery in the phone viewer**. Declined: editing on a phone is a non-goal, and the phone layout's limits (no scroll at 844 x 390) leave no room; links to samples still open there with the sample's name as the title.

## Docs touched (task 6.1)

`docs/architecture.md` (`samples.ts`; `buildHeightmap`'s options; `CairnRenderer.renderStill`; `Engine.isQuiet`, `renderStill` and `stillsDrawn`; the `readyAt` and `stills()` test hooks; the strip under Layouts and the top bar's wrap in the stacked editor; Escape precedence; the `render-test.html` options; the e2e count), `.kiro/steering/tech.md` ("Where tests live": `src/scene/samples.test.ts`, `src/app/gallery.test.ts`, `src/app/prefs.test.ts`, and the new cases in `heightfield.test.ts`, `render.test.ts` and `appLogic.test.ts`; the e2e count; the measured budgets), `.kiro/steering/structure.md` (layout tree, module ownership row for `src/scene/samples.ts`, test table and counts, with "every test file" wording), `.kiro/steering/product.md` (the Scope status line: the gallery ships), `.kiro/specs/renderer/design.md` (`renderStill`), `.kiro/specs/terrain/design.md` (`buildHeightmap` options), `.kiro/specs/app-shell/design.md` (the Samples button, the strip, the Escape order), `KIRO_TOOLS.md` (one row per task, added as each task is done), and `README.md` through `node scripts/readme-features.mjs`.

## Review response

- **SG-1**: Addressed. No `ImageData` anywhere: a thumbnail is a JPEG data URL string (`GallerySample.thumbnail?: string`, like `TerrainPresetOption.thumbnail`), made in the browser by `src/app/sampleThumbnails.ts`; Node tests cover pure code only (`flipRows` in `render.test.ts`, `gallerySamples` in `gallery.test.ts`); `src/scene/samples.test.ts` imports only `src/scene`; a missing thumbnail shows the sky-swatch placeholder, never a transparent image.
- **SG-2**: Addressed. Task 4.1 adds the required `src/ui/types.ts` fields, the App wiring and the UI lab (`mockData.ts`, `UiLab.tsx`) together, so typecheck and build stay green (`GallerySample`, which nothing requires, comes earlier with 2.1); tasks that share files run in sequence; every task ends with `npm run typecheck` and `npm test` green, and from 4.1 on with `npm run e2e` green.
- **SG-3**: Addressed. `App.tsx` owns `galleryOpen`; `onToggleGallery()` (the Samples button), `onDismissGallery()` (the strip's close control) and Escape (through `escapeTarget`) change it. There is no separate panel: the button shows and hides the strip itself.
- **SG-4**: Addressed, with the numbers measured again on Nov 29 (Layout). The strip is the first child of `.stage`, at most 84, 68 or 54 px tall by height tier against 304, 147 and 133 px of letterbox at 1440 x 900, 1280 x 630 and 1093 x 551, so the frame keeps its size and the racks are untouched; Requirements 3.4 to 3.8 replace the contradictory R3.2; e2e probes those sizes, 901 x 700 and the stacked editor with the strip shown. The verifier's corrected readings (grid rows 42 / 537 / 28 px, viewport 644 x 509, frame 644 x 362 at 1280 x 630) match ours.
- **SG-5**: Addressed. Requirement 6: no strip, no Samples button and no thumbnails in the phone viewer, Escape there unchanged; Requirement 3.1 names the desktop studio and the stacked editor; the e2e phone checks run on first visits.
- **SG-6**: Addressed. Test ids `samples-button`, `samples-strip`, `samples-dismiss` and `sample-<id>`; from task 4.2 `run()` and `openApp` write the dismissed key with `addInitScript` before the page loads (`{ gallery: true }` opts out), so no existing check sees the strip (Requirement 8.3); `galleryChecks` covers the button, opening, persistence, undo, Escape, layouts, links, phones, thumbnails and budgets; task 6.1 updates the counts.
- **SG-7**: Addressed. Opening is `updateScene(() => withSample(sample))` with `withSample = keepEyeAboveWater(sample.scene)`; Requirement 7.3 states the store's rule (the camera stays at the sample's view, lifted by `undoKeepingView`); Requirement 2.6 says reopening the open sample adds no undo step; `appLogic.test.ts` checks `eyeAboveWater` for every sample (true for all six on Nov 29).
- **SG-8**: Addressed. No thumbnail work before `ready`; one step per `idle()` callback; only while the strip shows, only while the view is quiet, never in the phone viewer; sky-swatch placeholders; the heightmap cost is measured (36-71 ms first call on Nov 29) and budgeted (Requirement 5.5, within 3 s of `ready`).
- **SG-9**: Addressed with a third option: real stills of each sample from the live renderer's own scene shader (`renderStill`), showing sky, sun, haze, water and material at 256 x 144 from a 2x supersampled render. Options (a) and (b) are under Alternatives considered.
- **SG-10**: Addressed. The six rows were rendered in the app and retuned before this revision (Data Models): Rust Plateau and Obsidian Shore keep the values the review found good; Squall Peaks replaces Spires at Dawn, Frost Table replaces Tundra Storm, Dune Lagoons replaces Crimson Dunes and Moon Spires replaces Moonstone Archipelago (which also removes the second archipelago); descriptions match the light; task 1.2 is the look-dev and budget pass on a quiet machine with a shot per sample.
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
