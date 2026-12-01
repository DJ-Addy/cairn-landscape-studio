# Cairn architecture and module contracts

Cairn is a static web app (TypeScript, Vite, React, WebGL2) with no backend. Its renderer is a
heightfield ray marcher in one fragment shader, used both for the live preview (fewer steps,
one sample) and for the progressive final render (more steps, jittered samples), so the
preview and the final frame cannot drift apart.

This file is the contract between modules. The shared types and maths live in code and are
the source of truth:

- `src/scene/types.ts`: the `Scene` model and id unions
- `src/scene/constants.ts`: world dimensions and value ranges
- `src/scene/math.ts`: vectors, `cameraBasis`, `frameFit`, `screenRay`, `sunDirection`, texel/world mapping

Do not change those three files casually. If a change is unavoidable, keep it backwards
compatible and say so in your report.

## World conventions

- Heightmap: `Float32Array` of `HEIGHTMAP_SIZE²` (256 x 256) values in [0, 1].
  Index of texel (x, y) is `y * 256 + x`. x runs along world +x, y along world +z.
- Terrain covers world x, z in [-1, 1]. World height y = h · `HEIGHT_SCALE` (0.42).
- Texel centre (x, y) ↔ uv ((x + 0.5)/256, (y + 0.5)/256) ↔ world ((2u - 1), (2v - 1)).
  The GL texture is uploaded row 0 first, so texture coordinate t = v.
- Sun direction (towards the sun) = (sin az · cos el, sin el, cos az · cos el), degrees.
- Orbit camera: target (0, `CAMERA_TARGET_Y`, 0); position = target + d · (sin yaw · cos pitch,
  sin pitch, cos yaw · cos pitch). Ray for ndc (x, y) in [-1, 1]:
  `normalize(forward + right·x·t·aspect + up·y·t)` with `t = tanHalfFov · fovScale`. `fov` is the
  vertical field of view of the final 1280 x 720 frame at every aspect. The final render uses
  `fovScale = 1`; the live preview uses `frameFit(viewW, viewH, 1280/720).fovScale`, so the
  centred 16:9 rect inside the preview shows exactly what the final render shows, and a wider,
  taller or portrait viewport just shows more around it (see `frameFit` and `screenRay`).
- Slope is `1 - normal.y`, in [0, 1] (0 = flat, 1 = vertical).

## Modules and their public APIs

### `src/terrain/` (terrain generator, brush, picking)

```ts
// presets.ts
export interface TerrainPresetDef {
  id: TerrainPresetId; label: string; description: string;
  edge: number;    // soft border width (fraction of the map) over which heights ease down to 0
  relief: number;  // highest point in heightmap units: 1 for most presets, 0.18 for Dunes (a low sand sea)
  talus?: number;  // steepest world rise over run; crests slump to it (Dunes: 0.55, sand's angle of repose)
  /* noise recipe … */
}
export const TERRAIN_PRESETS: Record<TerrainPresetId, TerrainPresetDef>;

// generate.ts: pure and deterministic, no Math.random, no globals. Pipeline: recipe -> normalize to
// [0, 1] -> applyShape -> × border mask -> peak to the preset's relief -> limitSlope (Dunes) -> clamp
export interface UnshapedBase { preset: TerrainPresetId; field: Float64Array; mask: Float64Array; flat: boolean }
export function generateUnshaped(seed: number, preset: TerrainPresetId): UnshapedBase; // recipe and border mask only
export function finishBase(base: UnshapedBase, shape: TerrainShapeState): Float32Array; // reads base, never changes it
export function generateBase(seed: number, preset: TerrainPresetId, shape = DEFAULT_SHAPE): Float32Array;
// = finishBase(generateUnshaped(seed, preset), shape); 256², values in [0, relief]

// shape.ts (terrain-shaping spec): the shape pass, CPU only, exactly-rounded operations, ties by index
export function applyShape(h: Float64Array, n: number, shape: TerrainShapeState): void;
// in place on an n x n field in [0, 1]: roughness (fine detail around a radius-4 two-pass box blur,
// rescaled, back to [0, 1]), erosion (erodeField), terraces (terraceValue bands blended by Flatten),
// then a clamp; returns at once for a neutral shape (roughness 1, erosion 0, terraces 0 or Flatten 0)
export function erodeField(h: Float64Array, n: number, amount: number): void;
// priority-flood drainage (heap by (level, index), every texel drains to the edge, hollows lifted by
// EROSION_FLOOD_EPSILON) + one implicit stream-power incision, receivers first:
// h = (h + F h_r) / (1 + F), F = amount × EROSION_K (1.5) × sqrt(upstream area) / step; then a 3 x 3 blur of the change
export function boxBlur(src: Float64Array, n: number, radius: number, passes: number): Float64Array;
export function shapesEqual(a: TerrainShapeState, b: TerrainShapeState): boolean;
export function shapeKey(s: TerrainShapeState): string; // "roughness:erosion:terraces:terraceStrength", for cache keys
export function isNeutralShape(s: TerrainShapeState): boolean;
// presets.ts also exports terraceValue(x, steps, riser), shared by Canyon's strata and Terraces

// brush.ts: mutates h in place, every value stays in [0, 1]
export function applyDab(h: Float32Array, mode: BrushMode, cx: number, cy: number, radius: number, strength: number): DirtyRect;
export function applyStroke(h: Float32Array, stroke: BrushStroke): DirtyRect | null; // dabs in point order
export function dabSpacing(radius: number): number; // min texel distance between recorded dab centres
export function unionRect(a: DirtyRect | null, b: DirtyRect | null): DirtyRect | null;
export function dabWork(mode: BrushMode, radius: number): number; // replay cost of one dab (units of one raise texel update)
export function strokeWork(stroke: BrushStroke): number;           // dabWork × dab count

// heightfield.ts
export function buildHeightmap(terrain: TerrainState, opts?: { remember?: boolean }): Float32Array; // the shaped base + every stroke in order;
// two memos: the unshaped base by (seed, preset) and the finished base by (seed, preset, shape), so a
// Shape change costs only the shape pass; remember: false (the gallery's stills) reads either memo
// when it matches but never replaces them
export function __rememberedBaseKey(): string | null; // test hook: "seed:preset" of the remembered unshaped base
export function __rememberedShapedKey(): string | null; // test hook: "seed:preset:<shapeKey>" of the finished one
export function sampleHeight(h: Float32Array, u: number, v: number): number; // bilinear, uv clamped
export function randomSeed(): number; // uint32 from Math.random (UI only, never inside generation)

// pick.ts: CPU ray vs heightfield, for placing the brush under the cursor
export interface TerrainHit { u: number; v: number; texelX: number; texelY: number; position: Vec3 }
export function pickTerrain(h: Float32Array, origin: Vec3, dir: Vec3): TerrainHit | null;

// index.ts re-exports the public names above (erodeField, terraceValue and the test hooks are
// imported from their modules directly by test files; the __remembered*Key hooks are from heightfield.ts)
```

Live sculpting and replay must agree: a stroke is recorded as the list of dab centres actually
applied while dragging, and `applyStroke` replays exactly those dabs in order.

### `src/scene/` (defaults, validation, share links, store)

```ts
// defaults.ts
export const DEFAULT_SCENE: Scene; // the scene a first-time visitor sees: already lit, already pretty
export const DEFAULT_ATMOSPHERE: AtmosphereState; // { clouds: { coverage: 0.5, altitude: 0.5 }, fog: { density: 0, height: 0.3 } }:
// neutral (each sky preset's own cloud deck, no ground fog); DEFAULT_SCENE.sky.atmosphere is this
export const DEFAULT_OBJECT: SceneObject; // a Polished stone sphere of size 0.08 at the tile's centre, lift 0, turn 0:
// what Add places (at the frame-centre hit); DEFAULT_SCENE.objects is []
export const DEFAULT_SHAPE: TerrainShapeState; // { roughness: 1, erosion: 0, terraces: 0, terraceStrength: 1 }:
// neutral (the preset as designed); DEFAULT_SCENE.terrain.shape is this (terrain-shaping spec)

// validate.ts: never throws
export function normalizeScene(input: unknown): Scene; // fills gaps from DEFAULT_SCENE, clamps ranges
// (water level to [WATER_LEVEL_MIN, WATER_LEVEL_MAX] = [0.02, 0.8]), wraps angles into [0, 360),
// rounds quantized fields (stroke points/radius to integers, strength to 0.01), drops malformed
// strokes, and keeps the newest strokes that fit both caps below (capStrokes); sky.atmosphere is
// filled field by field from DEFAULT_ATMOSPHERE (older links have none), clamped to [0, 1] and
// snapped to the 0.001 grid
export function isDefaultAtmosphere(a: AtmosphereState): boolean; // all four values at the default
export function normalizeShape(x: unknown): TerrainShapeState; // each field from DEFAULT_SHAPE when missing or
// non-finite, clamped (roughness [0, 2], erosion and Flatten [0, 1], terraces [0, 12]), 0.01 grid, terraces an integer, never -0
export function isDefaultShape(s: TerrainShapeState): boolean;
export function normalizeObject(x: unknown): SceneObject | null; // null for a non-record; otherwise exactly the seven
// keys (kind, material, u, v, lift, size, yaw), each defaulted from DEFAULT_OBJECT, clamped and snapped to the link grid
// (0.001; yaw wrapped on 0.1°). normalizeScene keeps the first OBJECT_COUNT_MAX (12) valid objects in order.
export const MAX_STROKE_POINTS = 60_000;     // dab centres across all strokes (bounds link size)
export const MAX_STROKE_WORK = 20_000_000;   // strokeWork across all strokes (bounds replay time, ~100 ms)
export function capStrokes(strokes: readonly BrushStroke[]): BrushStroke[];
export function scenesEqual(a: Scene, b: Scene): boolean;

// serialize.ts: #scene=base64url(deflateRaw(JSON, LINK_DICTIONARY))
export function encodeScene(scene: Scene): string; // the JSON leaves out every newer block that holds its
// default (terrain.shape, sky.atmosphere, and objects while it is []), each on its own, so such a scene keeps exactly the payload it had
// before the block existed; decodeScene's normalizeScene fills it back in
export function decodeScene(encoded: string): Scene | null; // null for garbage; result is normalized.
// Characters outside the base64url alphabet at either end (the '.', ')', '>', quotes and spaces
// chat apps glue onto links) are ignored; a payload character is never dropped.
export function sceneToUrl(scene: Scene, base?: string): string; // base defaults to location.href without hash
export type SceneLink = { status: 'none' } | { status: 'ok'; scene: Scene } | { status: 'invalid'; reason: string };
export function readSceneLink(loc?: { hash: string }): SceneLink; // 'none' when there is no scene= param; never throws
export function sceneFromLocation(loc?: { hash: string }): Scene | null; // readSceneLink, 'ok' only

// store.ts: tiny external store (useSyncExternalStore), immutable updates, undo/redo
export function getScene(): Scene;
export function subscribe(listener: () => void): () => void;
export function useScene(): Scene;
export function useSceneSelector<T>(selector: (s: Scene) => T): T;
export interface UpdateOptions { history?: 'push' | 'skip'; coalesceKey?: string; gesture?: boolean }
export function updateScene(recipe: (s: Scene) => Scene, opts?: UpdateOptions): void;
// coalesceKey: consecutive updates with the same key, each within 800 ms of the last, merge into one
// undo entry until endCoalesce() closes the group. With gesture: true (a slider, sun or object drag,
// whose end always calls endCoalesce) the age does not matter: a drag held still is one entry.
// An update that changes only the camera never records history; camera moves use
// { history: 'skip' }, which leaves an open group open.
export function setScene(scene: Scene, opts?: UpdateOptions): void;
export function endCoalesce(): void; // the UI calls it when a drag or slider gesture ends
export function undo(): void; // restores everything but the camera, which keeps its live value
export function redo(): void; // likewise; entries that would differ only in camera are skipped
export function useHistory(): { canUndo: boolean; canRedo: boolean };
export function initialScene(): Scene; // sceneFromLocation() ?? DEFAULT_SCENE
export function listenForSceneLinks(onInvalid?: () => void): () => void; // a #scene= link pasted into an
// open tab loads as one undo entry; an unreadable one keeps the scene and calls onInvalid
```

Round-trip law (property-tested): for every normalized scene `s`, `decodeScene(encodeScene(s))`
deep-equals `s` (P1), objects included, in order (P5).

```ts
// samples.ts (sample-gallery spec): six ready-made scenes, authored as overrides on DEFAULT_SCENE
export type SampleId = 'squallPeaks' | 'rustPlateau' | 'obsidianShore' | 'frostTable' | 'duneLagoons' | 'moonSpires';
export const SAMPLE_IDS: readonly SampleId[];                 // display order
export const SAMPLE_SCENES: readonly SampleScene[];           // { id, name, description, scene }, deep-frozen:
// scene = normalizeScene(withOverrides(DEFAULT_SCENE, overrides)), so a field a later spec adds takes its default
export function withOverrides(base: Scene, overrides: SceneOverrides): Scene; // objects merge, arrays replace
export function sampleById(id: string): SampleScene | undefined;
export function matchingSample(scene: Scene): SampleScene | null; // the sample this scene shows, whatever its camera
```

A sample is an ordinary scene: opening one is one undo step, and its link is an ordinary link
(no sample id travels in it). `samples.test.ts` checks every sample against P1.

Link compatibility: `LINK_DICTIONARY` in serialize.ts is the preset dictionary for deflate and
is frozen. Editing one byte of it breaks every link already shared, so it is never changed;
`GOLDEN_PAYLOAD` in serialize.test.ts pins it. Payloads deflated without the dictionary still
decode. While editing, src/app/urlSync.ts rewrites the address bar's #scene= with
`history.replaceState` 700 ms after the last change, so the URL always reopens the open scene.

### `src/objects/` (primitive objects; pure, runs in Node)

```ts
// shapes.ts: six kinds, written in object-local space (origin at the base point plus lift, y up,
// turned by yaw) with the lowest point at local y = 0, in units of the object's size
export interface ObjectShapeDef { kind: ObjectKind; label: string; turns: boolean; bound: { y: number; r: number } }
export const OBJECT_SHAPES: Record<ObjectKind, ObjectShapeDef>; // Sphere, Cube, Cylinder, Cone, Ring (torus), Cairn

// sdf.ts: the CPU mirror of src/render/shaders/objects.glsl, line for line (shaders.md)
export function sdfShape(kind: ObjectKind, q: Vec3, s: number): number; // and sdfSphere ... sdfCairn
export function terrainHeightAt(h: Float32Array, x: number, z: number): number; // terrainH in terrain.glsl, edge fade included
export function objectOrigin(h: Float32Array, obj: SceneObject): Vec3;          // (2u - 1, terrain height + lift, 2v - 1)
export function sdfObject(obj: SceneObject, origin: Vec3, p: Vec3): number;
export function objectBound(obj: SceneObject, origin: Vec3): { centre: Vec3; radius: number };
export interface ObjectHit { index: number; t: number; position: Vec3 }
export function pickObject(objects: readonly SceneObject[], h: Float32Array, origin: Vec3, dir: Vec3): ObjectHit | null;
// per-ray culling on the bounding spheres, then sphere tracing (at most 128 steps); objects whose
// surface holds the ray origin are skipped; the caller compares t with pickTerrain to see what is in front

// materials.ts: the six finishes (Chrome, Glass, Gold, Polished stone, Matte clay, Checker)
export const OBJECT_MATERIALS: Record<ObjectMaterialId, ObjectMaterialDef>; // shading fields + a swatch generated from them

// place.ts: where Add and Duplicate put an object, on the 0.001 grid
export function dropSpot(objects: readonly SceneObject[], at: { u: number; v: number }): { u: number; v: number };
export function duplicateSpot(obj: SceneObject): { u: number; v: number }; // +0.03 in u and v, -0.03 where that would leave the tile
export function liftToWater(baseY: number, waterY: number): number;        // the lift that puts a base on the water surface

// benchScenes.ts (render-test.html and scripts/e2e.mjs only, never the app): BENCH_OBJECTS.one | demo | worst | tall
```

### `src/sky/`, `src/materials/`, `src/render/` (the look and the renderer)

```ts
// sky/presets.ts
export interface SkyPresetDef {
  id: SkyPresetId; label: string;
  swatch: string;                      // CSS background for a small dome tile in the UI
  suggested: { sun: SunState; haze: number; atmosphere: AtmosphereState }; // applied together, one undo step, when the user picks the preset
  framed?: boolean;                    // the light is composed to sit inside the frame (blood moon)
  /* shader params: zenith/horizon colours, sun colour and size, ambient, haze colour … */
}
// `suggested.sun` is composed for the default camera. Picking a preset applies its sun, haze and
// atmosphere in one scene update (withSkyPreset in src/app/skySun.ts). The app keeps its
// azimuth at the same offset from the current camera yaw, and lowers a framed light as the
// camera tilts down, so a preset looks composed from any view. The sky dome control
// (src/ui/SkyDome.tsx, src/ui/domeMath.ts) is drawn heading-up from the camera; its labels and
// readout use the compass bearing, bearing = -azimuth (mod 360), so N, E, S, W run clockwise
// seen from above. Only the labels follow the bearing; the scene stores the azimuth.
export const SKY_PRESETS: Record<SkyPresetId, SkyPresetDef>;

// materials/materials.ts
export interface MaterialDef {
  id: MaterialId; label: string;
  swatch: string;                      // CSS background that reads as a shaded sphere in the UI
  /* four layers (colours, roughness …) + blend thresholds used by blend.ts and the shader */
}
export const MATERIALS: Record<MaterialId, MaterialDef>;

// materials/blend.ts: CPU mirror of the GLSL blend, line for line
export function blendWeights(height: number, slope: number, id: MaterialId): [number, number, number, number];
// every weight ≥ 0 and they sum to 1 (±1e-6) for any input, including out-of-range input (clamped)

// render/renderer.ts
export class CairnRenderer {
  static isSupported(): boolean;
  constructor(canvas: HTMLCanvasElement); // throws Error with a human-readable message without WebGL2
  readonly mode: 'preview' | 'rendering' | 'result';
  setHeightmap(h: Float32Array): void;                     // full upload
  updateHeightmap(h: Float32Array, rect: DirtyRect): void; // patch upload (texSubImage2D)
  setScene(scene: Scene): void;                            // cheap; call on every change (seats the objects)
  setBrushCursor(c: { u: number; v: number; radius: number /* texels */; mode: BrushMode | 'select'; y?: number } | null): void;
  // the ring in the live preview only: a brush on the ground, or the selected object's ('select'),
  // on the horizontal plane at world y (its base) in the objects program
  setPreviewScale(scale: number): void;                    // 0.25 to 1, fraction of device pixels
  resize(): void;                                          // canvas client size × devicePixelRatio
  getFrameFit(): FrameFit;                                 // the 1280 x 720 frame's rect in CSS px relative to
                                                           // the canvas, and the fovScale the preview renders with
  renderPreview(opts?: { scale?: number }): void;          // draw one preview frame; no-op unless mode === 'preview'
                                                           // opts.scale overrides the scale for this frame (untimed)
  startFinalRender(opts?: FinalRenderOptions): RenderJob;  // mode → 'rendering', then 'result'
  showPreview(): void;                                     // leave the render view, mode → 'preview'
  getStats(): { previewMs: number };
  prepareObjects(): void;     // the Objects page is open: compile both objects programs now
  objectsPending(): boolean;  // the scene has objects but the latest preview frame was drawn without them
                              // because their program is still compiling (false once it failed to build)
  pollObjects(): boolean;     // non-blocking: the objects program can draw them now, so draw a frame
  compilesPending(): boolean; // a scene program is still compiling in the background (render-test waits)
  // The sample gallery's thumbnails: a still of another scene over its own heights, drawn with the
  // preview program that scene needs into its own target (never the canvas, the live heightmap or
  // the live uniforms), at fovScale 1, then read back asynchronously (a pixel-pack buffer and a fence)
  startStill(scene: Scene, heights: Float32Array, width: number, height: number): 'started' | 'busy' | 'failed';
  readStill(): StillResult | { status: 'pending' }; // 'pending' until the GPU has drawn it
  renderStill(scene: Scene, heights: Float32Array, width: number, height: number): StillResult; // blocking (render-test)
  dispose(): void;
}
export type StillResult = { status: 'ok'; width: number; height: number; pixels: Uint8ClampedArray } // top-down sRGB
  | { status: 'busy' }    // a render, a lost context, or the scene's objects program not linked yet (never started by a still)
  | { status: 'failed' };
export interface FinalRenderOptions {
  width?: number; height?: number; samples?: number; onProgress?: (p: RenderProgress) => void;
  timeBudgetMs?: number; // default 18 000: refinement samples that would not fit are dropped
  checkFinite?: boolean; // render-test only: RenderResult.nonFinite counts non-finite accumulated values
}
export interface RenderProgress {
  stage: 'preparing' | 'coarse' | 'medium' | 'full' | 'refine' | 'done' | 'cancelled';
  // 'preparing': the scene program is still compiling; the canvas shows the frozen preview's frame
  progress: number;      // 0..1 over the whole job, never decreases
  samples: number; targetSamples: number;
  elapsedMs: number;     // active render time: time in a hidden tab is not counted, and a stalled
                         // gap between frames counts at most 250 ms; the 'preparing' wait counts
                         // here but not against timeBudgetMs (it never costs samples)
}
export interface RenderJob { readonly done: Promise<RenderResult | null>; cancel(): void } // null when cancelled
export interface RenderResult {
  width: number; height: number; samples: number; elapsedMs: number;
  prepareMs: number;     // of elapsedMs, the wait for the scene program
  nonFinite?: number;    // with checkFinite
  toBlob(): Promise<Blob>; // PNG
}
```

While `mode` is `rendering` or `result`, the canvas shows the render in exactly the frame rect
the preview marks (`getFrameFit()`, no margin), so pressing Render keeps the subject the same
size in the same place. The job advances itself with `requestAnimationFrame` in small tiles, so
the interface stays responsive and Cancel works. Cancel returns to `preview`. A WebGL context
loss mid-render cancels to the preview; one while a result is shown keeps the result and shows
the kept frame again on restore.

Atmosphere: the Clouds and Cloud height values are turned into the deck's cover and projection
scale on the CPU (`effectiveCloudCover`, `cloudAltitudeScale` in src/render/uniforms.ts) and
travel in the existing `uCloud`; Clouds at 100 % is a closed sheet (`OVERCAST_COVER` 1.35), and
past the preset's own deck `overcastLight` dims the direct sun and its bounce and raises the sky
light (exactly 1 at or below 0.5, so old links keep their light); ground fog is `uGroundFog`
(density, top of the layer in world y, on the water level's scale). In the shader, `applyAtmosphere` (sky.glsl: ground fog, then aerial haze) is the one place
either is applied, called once for the eye ray whatever it met (terrain, water surface or sky)
and once for the water reflection, so any new surface gets both by leaving through the same call.

Objects: each mode has two programs from one source, the plain one (`#define OBJECTS 0`, every
scene without objects, compiled at start-up as before) and the objects one (`#define OBJECTS 1`,
compiled in the background after the first frame: while the scene has objects or the Objects
page has been opened (`prepareObjects()`) the two objects programs compile together, otherwise
after the plain final, one at a time, so a render soon after load is not slowed by them; a scene
with objects shows the lit terrain first and its
objects as soon as that program is linked, `objectsPending` / `pollObjects`, and the studio says
"Preparing objects" meanwhile). A render whose program is still compiling shows the frozen
preview's frame with its clock running (the `'preparing'` stage) and starts its time budget when
the program is ready. An objects program that fails to build is logged and the plain program
stands in for it (drawn once, not every frame). While the objects program draws, the preview is
capped at 0.75 M pixels instead of 1.15 M, so a large or high-DPI window keeps its frame rate. A
scene's preview and its final render always use the same value. Object data travels in
`uObjCount`, `uObj` (`packObjects` in src/render/objectUniforms.ts) and `uObjMat`; the renderer
fills in each object's base height from the live heightmap (`seatObjects`, with
`terrainHeightAt`) in `setScene`, `setHeightmap` and `updateHeightmap`, so objects ride every
sculpt frame and rebuild, and a final render freezes them with its copy of the heights. Every
object ray of a pixel goes through one `objectQuery` call (shaders.md, "Compile time and the
object call sites").

Quality settings (src/render/shaders.ts) are shared by both programs: `PREVIEW_QUALITY` and
`FINAL_QUALITY` differ only in step counts, octaves and shadow precision. Both cap the march's
horizontal advance per step at `marchCap` (1.25 texels), so thin spires are never stepped over
and the preview predicts the final; the final also jitters each sample's march start.

Final render pipeline: freeze the scene, upload the heightmap; draw in tiles at 1/16 linear
resolution (16 px blocks), then 1/4 (4 px blocks), then full; then add jittered samples per
pixel into a float accumulation buffer until the sample target is met; read back and offer PNG.

### `src/ui/` (presentational components, styles, icons)

Components take props and callbacks; they do not import the renderer. Dev-only `ui-lab.html`
renders every component with mock data for visual checks.

```ts
// controls.tsx: the racks never grow, so a slab with more controls than fit gets pages
export interface PagerTab<T extends string> { id: T; label: string; hint: string; testId: string; controls?: string }
export function SlabPager<T extends string>(props: {
  label: string; tabs: readonly PagerTab<T>[]; value: T; onChange: (id: T) => void;
  tabId?: (id: T) => string; focusCarry?: { current: boolean };
}): JSX.Element;
// The page switch in a slab head (role tablist, arrow keys): PagedSlab's switch, and the left rack's
// Land | Objects switch, which each page draws in the head of its first slab (focusCarry hands the
// focus to the copy on the new page).
export interface SlabPage<T extends string> { id: T; label: string; hint: string; testId: string; content: ReactNode }
export function PagedSlab<T extends string>(props: {
  title: string; icon: IconName; pages: readonly SlabPage<T>[]; page: T; onPage: (id: T) => void;
  children?: ReactNode; // always in view under the pages
}): JSX.Element;
// A selector switch in the slab head (role tablist) picks the page; every page shares one grid
// cell, so the slot is as tall as the tallest page and switching never moves the panels below.
// In the stacked editor (STACKED_QUERY in useMediaQuery.ts, the same query as studio.css's
// stacked block) all pages show, the switch is not rendered and each page is a named group
// (role group, aria-label), never a tab panel without its tab. Sky & light uses it (Sun: the
// dome; Air: Haze, Clouds, Cloud height, Fog, Fog height, testids sky-tab-sun / sky-tab-air).
```

The Sculpt slab is a `PagedSlab` too (terrain-shaping spec R4): Brush (`sculpt-tab-brush`: the four
tool sockets, Brush size, Strength) and Shape (`sculpt-tab-shape`: Roughness `shape-roughness`, Erosion
`shape-erosion`, and a `.slider-pair` row of Terraces `shape-terraces` and Flatten
`shape-terrace-strength`, Flatten disabled while Terraces is Off). Every visit opens on Brush, and a
tool key (or `SculptModel.toolKey`, which the app bumps on each one) brings it back. The Brush page
sets the slab's height, as before the feature, and the Shape page fits inside it at every size.

The left rack has two pages (objects spec R6): Land (the Terrain and Sculpt slabs) and Objects
(`ObjectsPanel`: six add sockets, a sideways-scrolling tray of chips for the placed objects with
Duplicate and Delete, and for the selected object its finish spheres and the Size, Lift and Turn
sliders, or a one-line hint when nothing is selected). The rack is a CSS grid in which every slab
of both pages keeps its place, the Objects slab spanning the Terrain and Sculpt rows, and the page
that is not showing is only hidden (`Slab`'s `hidden`: visibility hidden and `inert`), so the
rack is exactly as tall on either page and Material and Water never move. The switch
(`rack-page-land`, `rack-page-objects`) sits in the head of the first slab; the Objects slab's
head shows the count ("3/12"). In the stacked editor the switch stays (the pages are modes of the
viewport) and the page that is not showing leaves the layout; the phone viewer has no racks.

The sample gallery (sample-gallery spec): `GalleryStrip` is a recessed strip of six sample tiles
(`sample-<id>`, `data-thumb` ready or pending, the sky swatch until the still arrives) and a close
control (`samples-dismiss`), the first child of the stage above the screen (`stage--samples`), so it
takes its height from the stage, never from a rack: at most 84, 68 or 54 px by height tier, which
the 16:9 frame's letterbox absorbs at 1440 x 900, 1280 x 630 and 1093 x 551 (the frame keeps its
size). The tile row scrolls inside the strip when six 72 px tiles do not fit, and a caption on a
tile 100 px wide or less drops its capitals and tracking so the name fits whole (a container
query). The Samples button (`samples-button`, `aria-expanded`, latched while the strip shows) leads
the top bar's actions. In the stacked editor the screen keeps its height and the page grows by the
strip (whose tiles keep 72 px there, the height tiers being the desktop studio's), up to 900 px
wide the top bar puts the scene readout on its own row, and up to 560 px the Samples pill shows its
icon only, so the wordmark and the actions keep one row. The phone viewer shows neither.

### `src/app/`, `src/main.tsx`, `src/export/` (wiring)

- Boot: `initialScene()` → store; create `CairnRenderer` on the viewport canvas; build the
  heightmap; first preview frame; then `window.__cairn = { ready: true }`.
  Without WebGL2: a friendly message and `window.__cairn = { ready: false, error }`.
- Preview loop: `requestAnimationFrame`; render only when something changed (scene, heightmap,
  camera drag, resize, brush cursor), plus continuously while the pointer is interacting. Once
  the view has been still for 160 ms with no button held, draw one frame at full resolution
  (`renderPreview({ scale: 1 })`), so the resting image is sharp at any preview scale.
- Sky: `withSkyPreset(scene, id)` (src/app/skySun.ts) applies a sky preset's colours, its
  suggested sun turned with the view, its haze and its clouds and fog in one undo step (a
  preset's fog lowered to the terrain preset's relief, `fogHeightFor`, so Storm over Dunes is
  mist in the troughs); `withAtmosphere(sky, patch)` changes Air slider values, clamped and
  snapped like a link, each slider with its own coalesce key so one drag is one undo step.
- Presets: picking a terrain preset also sets the camera pitch and distance from
  `PRESET_VIEWS` (src/app/presetViews.ts; yaw kept) and the preset's suggested look from
  `PRESET_LOOKS` (Dunes: Sandstone with the water off; other presets keep the current material
  and water), all in one undo step (`withTerrainPreset`). Switching the water on never drowns a
  whole terrain: when the level is at or above the preset's relief (the Dunes sand sea under the
  default sea level), the water comes in at the preset's `waterLevel` (Dunes: 0.08, lagoons in
  the troughs; `withWaterSwitched`). Fog that is on keeps its share of the land across a
  terrain change (`withFogForTerrain` in src/app/skySun.ts). Reset view returns to the default yaw
  and fov with the current preset's framing. A preset pick also resets the terrain shape to
  `DEFAULT_SHAPE` in the same step; Randomize (`withTerrainSeed`) keeps it. A Shape slider goes
  through `withShape(scene, patch)` (src/app/presetViews.ts, snapped by `normalizeShape`, the same
  scene when nothing changes) with a `shape:<field>` coalesce key and `gesture: true`.
- Objects (src/app/objectEdits.ts, src/app/engine.ts): `withObjectAdded`, `withObjectRemoved`,
  `withObjectDuplicated` and `withObjectChanged` are pure recipes through `normalizeObject` that
  return the same scene when nothing changes. The engine owns the selection
  (`subscribeSelection`, `getSelection`, `setSelection`; UI state, never in the scene or a link)
  and object mode (`setObjectMode`, on while the Objects page shows outside the phone viewer;
  turning it off clears the selection). `addObject(kind)` drops `DEFAULT_OBJECT` where the ray
  through the frame's centre meets the land (`pickTerrain`, `dropSpot`, `liftToWater`) and
  selects it. In object mode a primary press without Alt picks with `pickObject` and
  `pickTerrain` through one `screenRay`; an object nearer than the land is selected and dragged
  on the horizontal plane through its base (u, v on the link grid, one undo step,
  `coalesceKey: 'object-move'`, a gesture however long it pauses); any other press orbits, and a
  click (within 4 px and 300 ms) there clears the selection. A drag ends when the selection leaves
  its object (Escape, Delete) or anything else changes that object (undo, a pasted link), so it
  never moves another one. On the Land page a drag always orbits or sculpts. The selection
  follows its object through undo and redo (found again unchanged elsewhere, or edited in place:
  `editedInPlace` in src/app/objectEdits.ts, as many objects, the same kind at the index and every
  other object unchanged) and clears otherwise, so a whole new set of objects (a sample opened, a
  pasted link, the undo of either) never inherits it. While an object is selected the preview draws a ring around its base on
  the horizontal plane through it (`setBrushCursor` mode `'select'` with `y`). The engine
  publishes whether the preview still lacks the objects (`subscribeObjectsPreparing`,
  `getObjectsPreparing`) for the viewport badge. Keys: Delete or Backspace (without Ctrl, Cmd, Alt
  or Shift) delete the selected object on the Objects page; Escape closes the link fallback, then
  leaves a render, then clears the selection (`escapeTarget` in src/app/shortcuts.ts); a tool key
  (1 to 4) brings back the Land page. When Delete or Escape removes the control holding the
  keyboard focus, the Objects slab moves the focus to a chip (or the first Add socket). A terrain preset or Randomize (`withTerrainSeed`) keeps the objects, which sit on the new
  ground.
- Sample gallery (src/app/gallery.ts, sampleThumbnails.ts, prefs.ts): `App` owns `galleryOpen`,
  shown at start on a first visit that did not arrive on a link (`stripShownAtStart`; main.tsx reads
  `arrivedOnLink = readSceneLink().status !== 'none'` before `checkBootLink`), hidden by the
  Samples button (no toast), the close control or Escape ("Samples stay in the top bar."); hiding it
  or opening a sample writes `localStorage['cairn.gallery.dismissed']`. Opening a sample clears the
  object selection, then is `updateScene(() => withSample(sample))` (one undo step; `keepEyeAboveWater`) with the toast
  "Opened <name>. Undo returns to your scene."; the scene readout and the phone title show the
  sample's name while `matchingSample` finds it. `useSampleThumbnails(engine, ready && !narrow &&
  galleryOpen)` makes each still once per page load, one step per idle callback (the heightmap with
  `buildHeightmap(..., { remember: false })`, `Engine.startStill`, then `Engine.readStill`), and a
  heightmap or a still starts only while `Engine.isQuiet()` (no render, no pointer held, no input
  pending, the resting frame drawn and 160 ms old); a sample whose objects program is still
  compiling waits at the back of the queue, and its tile meanwhile shows a provisional still of the
  sample without its objects (the plain preview program draws it; `data-thumb="partial"`), which the
  full still replaces. Both thumbnail encoders (the preset tiles' PNGs, the samples' JPEGs) use 2D
  canvases kept in main memory (`willReadFrequently`), so they never wait on the GPU process while
  it compiles the final program after the first frame. Escape does the first of: the link fallback, the render,
  the object selection, the strip (`escapeTarget`; never the strip in the phone viewer).
- Camera and undo: camera moves (orbit, wheel, keys, trackball, Reset view) are not undo steps
  (`history: 'skip'`). Slider, sun-dome and object-drag gestures update with `gesture: true` and
  call `endCoalesce()` when they end, so a drag held still is one undo step and two separate
  drags are two.
- Water guard: src/app/waterGuard.ts `keepEyeAboveWater` raises the pitch (and the distance if
  needed) so the eye stays `EYE_WATER_MARGIN` (0.05) above the water, in the same update as any
  water or camera change made from the UI (and as a history-skip follow-up after undo/redo).
- Frame guides: src/ui/FrameGuides.tsx dims the preview outside `getFrameFit()` and marks its
  corners with a "1280 × 720" tag; picking under the cursor passes the same `fovScale` to
  `screenRay`.
- Notices: src/app/toasts.ts is the toast store. src/app/linkNotice.ts shows
  `BAD_LINK_AT_BOOT` when the page opens on an unreadable #scene= link (and clears the hash),
  and `BAD_LINK_PASTED` when one is pasted into an open tab (the scene is kept).
- Sculpt budget: a stroke stops growing once the scene would pass `MAX_STROKE_POINTS` or
  `MAX_STROKE_WORK` (src/app/strokeRecorder.ts `strokeBudget`), with a notice, so a session
  never holds more sculpting than its share link carries.
- Layouts (src/ui/useMediaQuery.ts, src/ui/styles): the phone viewer for a coarse pointer at
  ≤ 940 px wide or ≤ 500 px tall (phones in either orientation); otherwise the editor, stacked
  in one scrolling column at ≤ 900 px wide or ≤ 540 px tall, and in three columns above that.
  The three-column studio tightens in height tiers (890, 760, 700, 620 and 600 px) so every
  control stays on screen without rack scrolling down to 541 px tall, and from 1500 x 1000 up
  the racks widen (zoomed 1.3x from 2200 x 1300).
- Terrain sync: keep one live `Float32Array`. When `terrain.seed`, `terrain.preset` or
  `terrain.shape` change, or the stroke list changes in a way that is not "append the stroke we
  just drew" (undo, redo, loading a link), rebuild with `buildHeightmap` and `setHeightmap`
  (which re-seats the objects). A change of the shape alone (`onlyShapeChanged`) waits for the
  next animation frame, so a Shape drag rebuilds at most once a frame; render, a pointer press,
  `addObject` and the `heights()` and `objectCentres()` hooks flush it first. While dragging a sculpt
  tool: `pickTerrain` → `applyDab` on the live map → `updateHeightmap(h, rect)` → preview this
  frame. On pointer up, append the recorded stroke with `updateScene` (one undo entry), and mark
  it as already applied so it is not rebuilt.
- Export: `RenderResult.toBlob()` → download `cairn-<seed>.png`. Share: `sceneToUrl` → clipboard,
  and the page also reads `#scene=` on load.

## Dev pages and the smoke test

- `index.html`: the app. `render-test.html`: renderer look-dev page (renders a scene preview and,
  with `#final`, a small final render; hash options for every scene field, including `cover`,
  `cloudh`, `fog`, `fogh` and `atm=<sky id>` for the atmosphere, `rough`, `erosion`, `terraces`
  and `tstr` for the terrain shape, `objs=none|one|demo|worst|tall`
  or a list of objects, `sample=<id>` to start from a gallery sample, `still=<id>` for a gallery
  still beside the live preview (`stillMs`, `previewUnchanged`), with `compile`, `bench`, `nancheck` and `patch`, are listed in
  src/render/renderTest.ts). `ui-lab.html`: component gallery with mock data (`#objects`,
  `#selected` and `#full` show the Objects page).
  Only `index.html` is part of the production build.
- Every page sets `window.__cairn = { ready: true, ... }` when it has drawn, or `{ error }`.
  The app adds functions for tests: `scene()`, `status()`, `previewMs()`, `heights()` (a
  checksum of the live heightmap), `frames()` (preview frames drawn), `frame()` (the
  `getFrameFit()` rect), `lastToast()` (the text of the latest toast, kept after it fades),
  `selection()` (the selected object or null), `objectCentres()` (each object's bounding-sphere
  centre on the live heightmap), `objectsPending()` (the preview still lacks the scene's objects),
  `readyAt` (the `performance.now()` of the first lit frame), `readyCanvas` (the canvas's CSS size
  that frame was drawn at), `stills()` (gallery stills read back) and `partialStills()` (of those, the
  provisional ones without a sample's objects).
- `node scripts/e2e.mjs [--shots]` (`npm run e2e`) drives the PRD's core flow through the real
  interface with the `data-testid`s (see the header comment), then the review fixes on fresh
  pages (frame guides, undo and the camera, water extremes, Dunes, damaged links, the sculpt
  cap, phone and short or narrow windows) and the atmosphere (Sun and Air pages, fog and cloud
  pixel checks, a fogged link on desktop and phone, both rack pages at six sizes with every slab
  title on one line, the Sky & light accessibility tree on the desktop and stacked) and the objects
  (the Objects page and its controls, picking, dragging, Delete, Escape, the tool keys, sculpting
  under an object, links with objects on desktop and phone, the worst-case link's orbit and render,
  the Objects page at four laptop sizes and in the stacked editor, and the objects verification
  round: gestures held still, Delete and Escape during a drag, the keyboard focus, picking against
  the drawn silhouettes, a compile failure, a render waiting for its program) and terrain shaping
  (the Brush and Shape pages at seven sizes, one undo step per Shape drag with the heightmap restored,
  shaped links on desktop and phone, the link at every maximum, preset and Randomize rules, Flatten,
  the tool keys, the frame rate while Roughness and Erosion are dragged, Brush and Shape as named
  groups in the stacked editor) and the sample gallery (with its verification round: opening a sample
  clears the selection, the strip's accessibility snapshot and focus ring, whole captions, more stacked
  sizes, a live switch to the phone viewer, a render at once on a first visit, and on a browser of its
  own a still on every tile within 5 s on a cold shader cache): 163 checks on Nov 29, non-zero exit on
  any failure.
- Unit and property tests sit next to their modules (`src/**/*.test.ts`, Node only); the list
  of files and the spec each serves is in `.kiro/steering/structure.md`. The PRD properties:
  P1 `src/scene/serialize.test.ts`, P2 `src/terrain/generate.test.ts`, P3
  `src/terrain/brush.test.ts`, P4 `src/materials/blend.test.ts`; the objects spec's P5
  `src/scene/serialize.test.ts`; and terrain shaping's P6 (the shape pass is a no-op at neutral
  and keeps heights in [0, 1]) `src/terrain/shape.test.ts` and `src/terrain/generate.test.ts`.
- `node scripts/smoke.mjs --page <path> --out shots/<name>.png [--eval <js>]` starts Vite,
  opens the page in headless Chrome on the real GPU, waits for `__cairn.ready`, fails on console
  errors (shader compile errors), and saves a screenshot you can open and look at.

## Budgets

Measured on the dev machine's AMD Radeon integrated GPU on Nov 28 (how each is checked is in
`.kiro/steering/tech.md`):

- Live preview: 30 fps or better on an integrated GPU at the default preview scale. Measured
  120-135 fps on `render-test.html#bench` at 1440 x 900, and 59.8 fps (the display's rate)
  while orbiting in the app. With objects (Nov 29): 14.6-14.8 ms a frame for the six-object
  demo and 24.8-25.0 ms for twelve of the largest on `#bench`, and the worst-case link still
  orbits at 59.2 fps in the app.
- Final render: 1280 x 720 with shadows, haze and reflections, coarse to fine, in under 20 s.
  Measured 3.9-4.1 s with all 32 samples; the worst-case objects link 4.9 s in the app.
- Terrain generation: under 50 ms for 256² (measured 17-36 ms per preset); a brush dab and its
  patch upload well under 4 ms (measured at most 0.15 ms and 0.6 ms). With every Shape control at
  its maximum (Nov 29, quiet machine, fastest of 7): the shape pass from a cached base
  (`finishBase`) 17.5-19.1 ms (budget 30) and a full `generateBase` 35.1-50.4 ms (budget 80); the
  first, cold call in the browser 70-89 ms quiet (budget 120; 40-52 ms unshaped); a Shape drag keeps the display
  rate with Erosion at 0 and 34.8 fps with it.
- Production bundle: under 400 kB of JS gzipped (measured 131.5 kB on Nov 28; on Nov 29 134.7 kB
  with the atmosphere, 152.4 kB with objects, and 159.45 kB with the sample gallery and
  terrain shaping after their verification round; confirmed 159.45 kB / 479.24 kB raw on Nov 30),
  no external network requests at runtime
  (measured: none, also with objects and the gallery's six samples).

## Originality guardrails

Cairn is an original homage to classic 1990s landscape software. The original program's name
never appears in the product name, logo, interface, page titles, file names or console output
(see `.kiro/steering/product.md`). No copied icons, textures, presets, sample scenes or
screenshots. Credit the inspiration only in the README and the submission text, in plain words.
