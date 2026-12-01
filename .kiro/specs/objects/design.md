# Design: Primitive objects

## Overview

Objects are plain JSON in a new required `Scene.objects` array (at most 12). The scene model follows the rule every parity spec shares (decisions.md item 2): the field is always present in memory and in `DEFAULT_SCENE` (as `[]`), `normalizeScene` fills it for old links, and `linkJson` in `src/scene/serialize.ts` (added by the atmosphere spec for `sky.atmosphere`) leaves it out of the link while it is empty, so every existing link keeps its bytes.

A new pure folder, `src/objects/`, holds the shape table, the CPU copy of the shader's signed distance functions (SDFs), object picking, the object material table and the placement rules. The renderer draws objects in its one scene shader, in a second compile of the same source with `#define OBJECTS 1`; scenes without objects keep using today's program (`#define OBJECTS 0`), so the first lit frame, the frame time and the pixels of every existing scene stay as they are. In the objects program each ray is tested once against every object's bounding sphere (per-ray culling, decisions.md item 6), the few candidates are sphere-traced in their own short pass next to the unchanged `marchTerrain`, and the hit is shaded in the existing two-slot `uSlots` loop through a surface-kind int. Chrome, gold and glass spend the one secondary ray that today serves the water reflection; anything further falls back to a cheap environment colour.

Object base heights follow the live heightmap: the renderer reads the terrain under each object on the CPU whenever the scene or the heights change (`seatObjects`, the same `terrainHeightAt` picking uses) and packs it into the object uniforms, so objects ride along with every sculpt frame, rebuild and terrain-shape change, and a final render freezes them with the heightmap it copies. (The plan was to read them in the shader per pixel; that cost 2.3 ms a frame, see the Renderer section.) In the studio the left rack gets two pages, Land (today's Terrain and Sculpt slabs) and Objects, through the rack tab mechanism the atmosphere spec introduced. Objects can be selected and dragged only while the Objects page is active (decisions.md item 7); the engine owns the selection.

## Order, scope and cut lines

- Second of the four parity specs (decisions.md item 1). It reuses atmosphere's `linkJson`, its render-test hash options (`cover`, `cloudh`, `fog`, `fogh`, `atm`) and its rack tab mechanism, and lands before the sample gallery, which then builds samples with objects (decisions.md item 8).
- The PRD's "spheres and stacked stones" come first. The tasks put geometry and the matte finishes before the traced chrome and gold reflections, and glass refraction last, so a feature freeze (Dec 1, end of day) can cut glass first, then traced reflections, and still ship a whole feature: until their tasks land, chrome, gold and glass are drawn with the environment fallback.
- Not in scope: object import, booleans, scaling along one axis, snapping, object groups, animation.

## Interplay with the other parity specs

- Atmosphere (implemented first, in progress in the working tree on Nov 28): `Scene.sky.atmosphere` is required and `linkJson` leaves it out at `DEFAULT_ATMOSPHERE`; objects extends the same function. `applyAtmosphere(col, ro, rd, t, haze)` in sky.glsl is the one place haze and ground fog are applied (it replaced `applyHaze`); object hits leave through the same eye-ray call, and a secondary ray that ends in the sky goes through `applyAtmosphere(sky, origin, dir, SKY_T, 0.0)`. Its render-test options combine with `objs=`. Its "Sun | Air" switch is the rack tab mechanism this spec reuses (decisions.md item 4).
- Sample gallery (after objects): samples are overrides on `DEFAULT_SCENE`, so they get `objects: []` for free; its task 5.2 adds objects to two samples. Its `renderStill` must pick the scene program the way `renderPreview` does (the objects program when the scene has objects and it is linked), or the stills will lack the objects; this spec's `sceneProgram(gpu, q, objects)` is the call to use. Its Escape step goes at the end of `escapeTarget`.
- Terrain shaping (last, cut first): a shape rebuild calls `setHeightmap`, so objects re-seat with no extra code (R10.3). Its Brush | Shape switch, if it lands, lives inside the Sculpt slab on the Land page; the Land | Objects switch is in the Terrain slab's head, so the two do not compete for the same head.

## Architecture

```mermaid
flowchart LR
  P["Objects page<br/>src/ui/ObjectsPanel.tsx"] -- "onAddObject, onSelectObject,<br/>onObjectSize ... onDeleteObject" --> APP["src/app/App.tsx"]
  APP -- "addObject, setSelection,<br/>setObjectMode" --> ENG["src/app/engine.ts<br/>selection, viewport pick and drag"]
  APP -- "withObjectAdded / Removed /<br/>Duplicated / Changed" --> ST["Scene store<br/>Scene.objects"]
  ENG -- "updateScene (coalesceKey 'object-move')" --> ST
  ENG -- "pickObject, objectOrigin" --> OBJ["src/objects<br/>shapes, sdf, materials, place"]
  ST --> R["CairnRenderer.setScene"]
  R -- "buildSceneUniforms (pure):<br/>packObjects, OBJECT_MATERIAL_DATA" --> U["SceneUniforms<br/>objCount, obj, objMat"]
  U --> FS["objects program<br/>objects.glsl + shade.glsl"]
  HM["live heightmap<br/>setHeightmap / updateHeightmap"] -- "seatObjects:<br/>base heights" --> U
  HM --> FS
  HM --> ENG
  OBJ -. "line-for-line SDF mirror" .- FS
  OBJ -- "OBJECT_SHAPES, OBJECT_MATERIALS" --> APP
```

Dependency direction (structure.md gains the row): `src/objects` imports `src/scene/*` and `src/terrain/heightfield` (`sampleHeight`); `src/render` and `src/app` import `src/objects`; `src/ui` never does (App maps the tables into view-model options).

## Scene model and links

### `src/scene/types.ts`

```ts
export type ObjectKind = 'sphere' | 'cube' | 'cylinder' | 'cone' | 'torus' | 'cairn';
export const OBJECT_KINDS: readonly ObjectKind[] = ['sphere', 'cube', 'cylinder', 'cone', 'torus', 'cairn'];

export type ObjectMaterialId = 'mirrorChrome' | 'clearGlass' | 'gold' | 'polishedStone' | 'matteClay' | 'checker';
export const OBJECT_MATERIAL_IDS: readonly ObjectMaterialId[] =
  ['mirrorChrome', 'clearGlass', 'gold', 'polishedStone', 'matteClay', 'checker'];

/** One placed object. Key order is the link's byte order: never reorder or rename (GOLDEN_OBJECTS_PAYLOAD). */
export interface SceneObject {
  kind: ObjectKind;
  material: ObjectMaterialId;
  u: number;    // terrain uv [0, 1], 0.001 grid; world x = 2u - 1
  v: number;    // terrain uv [0, 1], 0.001 grid; world z = 2v - 1
  lift: number; // world units above the base point [OBJECT_LIFT_MIN, OBJECT_LIFT_MAX], 0.001 grid
  size: number; // world units [OBJECT_SIZE_MIN, OBJECT_SIZE_MAX], 0.001 grid
  yaw: number;  // degrees [0, 360), 0.1 grid; same sense as the camera yaw
}

export interface Scene {
  // ...v, terrain, sky (with atmosphere), material, water, camera as today
  /** Placed objects, at most OBJECT_COUNT_MAX; [] in DEFAULT_SCENE and for older links. */
  objects: SceneObject[];
}
```

The array order is the draw order and the selection index. Adding the field is backwards compatible in the sense tech.md asks for: every reader of an old scene goes through `normalizeScene`.

### `src/scene/constants.ts`

```ts
export const OBJECT_COUNT_MAX = 12;
export const OBJECT_SIZE_MIN = 0.02;
export const OBJECT_SIZE_MAX = 0.4;
export const OBJECT_LIFT_MIN = -0.1; // sinks a small object halfway, or a large one a little
export const OBJECT_LIFT_MAX = 0.5;
/** Width of the tile's edge fade in world units; injected into the shader as EDGE_FADE (was a GLSL const). */
export const TERRAIN_EDGE_FADE = 0.035;
```

### `src/scene/defaults.ts`

```ts
export const DEFAULT_OBJECT: SceneObject = deepFreeze({
  kind: 'sphere', material: 'polishedStone', u: 0.5, v: 0.5, lift: 0, size: 0.08, yaw: 0,
});
// DEFAULT_SCENE gains objects: [] (deep-frozen like the rest).
```

### `src/scene/validate.ts`

- `export function normalizeObject(x: unknown): SceneObject | null`: `null` for anything that is not a plain object; otherwise exactly the seven keys in the order above, each from `memberOf` / `gridNumber` / `wrappedAngle` with `DEFAULT_OBJECT` as the fallback: `u`, `v` in [0, 1] and `lift`, `size` in their ranges on `UNIT_STEPS` (0.001), `yaw` with `wrappedAngle` (0.1°).
- `function normalizeObjects(x: unknown): SceneObject[]`: `[]` unless `x` is an array; walks it in order, skips elements for which `normalizeObject` returns `null`, and stops after `OBJECT_COUNT_MAX` objects, so a hostile link with a huge array costs one pass at most and keeps its first 12 valid objects.
- `normalizeUnchecked` adds `objects: normalizeObjects(s.objects)` as the last key (after `camera`), so `JSON.stringify` of a scene with objects puts them at the end of the payload.
- The app's object edits (`src/app/objectEdits.ts`) reuse `normalizeObject`, so every edit lands on the link grid and a link reopens exactly what is on screen.

### `src/scene/serialize.ts`

`linkJson(scene)` already drops `sky.atmosphere` while it equals `DEFAULT_ATMOSPHERE`. It also drops `objects` while the array is empty (`const { objects, ...rest } = s; if (objects.length === 0) use rest`). Key order is untouched, so a scene without objects produces exactly today's bytes: `encodeScene(DEFAULT_SCENE)` stays `w-l9QyNjE-p53xzV-4YgF8O8D2JT2feGRkD7oL5H8zwwZcM9DwA` (51 chars, measured with the current encoder on Nov 28), and the `PRE_ATMOSPHERE_PAYLOADS` check in `serialize.test.ts` keeps passing. `decodeScene` needs no change: `normalizeScene` fills `objects: []`. `LINK_DICTIONARY` is untouched (frozen).

Measured with the frozen dictionary (throwaway `shots/objects-spec/links.ts`): one object 220 chars, four 363, twelve 619-627. R1.7 caps twelve at 700.

A build of Cairn from before this feature opening a link with objects drops the unknown key (its `normalizeUnchecked` builds a fresh object) and shows the scene without them; nothing breaks.

### `src/scene/scene.arb.ts` (X11)

- `rawObject`: a `fc.record` with every key optional and `loose` values: kind from `OBJECT_KINDS` plus `'pyramid'`, material from `OBJECT_MATERIAL_IDS` plus `'marble'`, numbers from `nearDouble` just outside each range and `anyDouble`, plus an extra unknown key sometimes.
- `arbRawScene` gains `objects: loose(fc.array(fc.oneof(rawObject, wildValue), { maxLength: 15 }))`.
- `plausibleRawScene` gains `objects`: absent (an older link) or 0 to 14 plausible objects of every kind and material with values a little outside their ranges, so normalization trims and clamps in P1 and P5 runs.
- `sceneProblems`: the scene key list becomes `'camera,material,objects,sky,terrain,v,water'`; `objects` is an array of at most 12 whose elements have the keys `'kind,lift,material,size,u,v,yaw'`, a known kind and material, `u`, `v` in [0, 1], `lift` and `size` in range, all four on the 0.001 grid, `yaw` in [0, 359.9] on the 0.1 grid, and no `-0`.

### Scene literals that change in the same task (X2)

- `src/scene/serialize.test.ts` `GOLDEN_SCENE` gains `objects: []` (the frozen first-release payload has none). `GOLDEN_PAYLOAD` and `PRE_ATMOSPHERE_PAYLOADS` stay as they are.
- `src/render/renderTest.ts` `sceneFrom` gains `objects: objectsFrom(o)` (`[]` until the renderer task adds the `objs` option).
- Every other scene in the code is built by spreading an existing scene (`withTerrainPreset`, `onRandomize`, `onSkyPreset`, `keepEyeAboveWater`) and keeps `objects` unchanged; `src/ui/lab/mockData.ts` builds a `StudioModel`, not a `Scene`.

## `src/objects/` (new, pure, runs in Node)

### `shapes.ts`: the shape table

All shapes are written in object-local space: origin at the base point plus lift, y up, turned by yaw. s is the object's `size`. Every shape's lowest point is at local y = 0 (R2.2). The bounding sphere is centred on the local y axis.

| Kind | Label | Shape | Bound centre y, radius | Turns |
| --- | --- | --- | --- | --- |
| `sphere` | Sphere | radius s, centre (0, s, 0) | s, s | no |
| `cube` | Cube | box of half-width s centred at (0, s, 0), edges rounded by 0.06 s | s, 1.74 s | yes |
| `cylinder` | Cylinder | vertical, radius s, y from 0 to 2 s, cap edges rounded by 0.1 s | s, 1.42 s | no |
| `cone` | Cone | base radius s at y = 0, apex at y = 2 s | 0.75 s, 1.25 s | no |
| `torus` | Ring | upright, axis along local x: ring radius s, tube radius 0.25 s, centre (0, 1.25 s, 0) | 1.25 s, 1.25 s | yes |
| `cairn` | Cairn | three flattened stones joined by a smooth minimum (k = 0.08 s); centres and radii (x, y, z): bottom (0.04, 0.41, 0) s and (0.55, 0.41, 0.55) s, middle (−0.05, 1.05, 0.02) s and (0.42, 0.32, 0.42) s, top (0.03, 1.55, −0.02) s and (0.30, 0.23, 0.30) s | 0.9 s, 1.0 s | yes |

The ring standing upright reads as an arch, and the cairn's stones sit a little off-centre, so turning a cube, a ring or a cairn shows (R2.4); a sphere, cylinder and cone look the same at every turn, so their Turn slider is hidden unless the material is Checker (R6.6). Look-dev may retune the cairn's stones in the renderer task; the bound test then has to pass again.

```ts
export interface ObjectShapeDef {
  kind: ObjectKind;
  label: string;
  /** Turning it changes how it looks (the Turn slider is shown). */
  turns: boolean;
  /** Bounding sphere in units of size: centre height above the local origin, and radius. */
  bound: { y: number; r: number };
}
export const OBJECT_SHAPES: Record<ObjectKind, ObjectShapeDef>;
```

### `sdf.ts`: the CPU mirror of `objects.glsl`

Same inputs, same constants, same formulas and the same order of operations as the GLSL, changed in the same change (the mirror rule; shaders.md gains a section for it, and its `fileMatchPattern` gains `src/objects/sdf.ts`).

```ts
export function sdfSphere(q: Vec3, s: number): number;   // length(q - (0, s, 0)) - s
export function sdfCube(q: Vec3, s: number): number;     // rounded box
export function sdfCylinder(q: Vec3, s: number): number; // rounded capped cylinder
export function sdfCone(q: Vec3, s: number): number;     // exact capped cone, r1 = s, r2 = 0, height 2s
export function sdfTorus(q: Vec3, s: number): number;    // upright ring
export function sdfCairn(q: Vec3, s: number): number;    // three ellipsoids, smooth min; scaled by 0.9 so sphere tracing never oversteps
export function sdfShape(kind: ObjectKind, q: Vec3, s: number): number;

/** World position of the object's local origin: (2u - 1, terrainHeightAt + lift, 2v - 1). */
export function objectOrigin(h: Float32Array, obj: SceneObject): Vec3;
/** World terrain height at world x, z exactly as terrainH in terrain.glsl: sampleHeight × HEIGHT_SCALE × edge fade (TERRAIN_EDGE_FADE). */
export function terrainHeightAt(h: Float32Array, x: number, z: number): number;
/** World-space signed distance from p to the object (yaw turn, then sdfShape). */
export function sdfObject(obj: SceneObject, origin: Vec3, p: Vec3): number;
export function objectBound(obj: SceneObject, origin: Vec3): { centre: Vec3; radius: number };

export interface ObjectHit { index: number; t: number; position: Vec3 }
/**
 * Nearest object hit along the ray, or null. Per-ray culling against every bounding sphere,
 * then sphere tracing of the candidates (at most 128 steps). Objects whose surface contains
 * the ray origin are skipped, like the shader's eye rays. Pure: the caller compares t with
 * pickTerrain's hit to decide what is in front.
 */
export function pickObject(objects: readonly SceneObject[], h: Float32Array, origin: Vec3, dir: Vec3): ObjectHit | null;
```

The yaw turn is `local = (c·dx − s·dz, dy, s·dx + c·dz)` with `c = cos yaw`, `s = sin yaw` and `d = p − origin`, in this order on both sides; the CPU computes cos and sin once per object and the shader receives them as uniforms. (tech.md's ban on `Math.sin` applies to terrain generation, which this is not.)

### `materials.ts`

```ts
export interface ObjectMaterialDef {
  id: ObjectMaterialId;
  label: string;
  albedo: RGB;     // diffuse colour (linear)
  albedo2: RGB;    // second checker colour; equal to albedo for the other materials
  spec: number;    // specular strength for lightSurface
  gloss: number;   // specular exponent
  mirror: number;  // reflectance at normal incidence, Schlick towards 1 at grazing; 0 = none
  tint: RGB;       // colour of what is reflected (metals) or transmitted (glass)
  glass: boolean;
  ior: number;     // index of refraction, glass only (1.5); 1 otherwise
  checker: boolean;
  swatch: string;  // generated by objectSwatch(def), never hand-written (R3.1)
}
export const OBJECT_MATERIALS: Record<ObjectMaterialId, ObjectMaterialDef>;
```

Values after look-dev (linear RGB; `materials.test.ts` asserts ranges rather than exact numbers). Gold started at albedo 0.06, 0.04, 0.01, mirror 0.8 and tint 1.0, 0.76, 0.33; a flat gold face mirroring a blue sky then read olive, so it got a warm body under less mirror:

| Id | Label | albedo | spec, gloss | mirror | tint | other |
| --- | --- | --- | --- | --- | --- | --- |
| `mirrorChrome` | Chrome | 0.03, 0.03, 0.035 | 1.0, 320 | 0.9 | 0.95, 0.96, 0.98 | |
| `clearGlass` | Glass | 0, 0, 0 | 1.0, 400 | 0.04 | 0.90, 0.97, 0.95 | glass, ior 1.5 |
| `gold` | Gold | 0.32, 0.21, 0.05 | 1.0, 160 | 0.6 | 1.0, 0.72, 0.28 | |
| `polishedStone` | Polished stone | 0.33, 0.34, 0.36 | 0.45, 60 | 0.05 | 1, 1, 1 | |
| `matteClay` | Matte clay | 0.50, 0.30, 0.20 | 0.04, 4 | 0 | 1, 1, 1 | |
| `checker` | Checker | 0.80, 0.78, 0.74 and 0.07, 0.07, 0.08 | 0.3, 40 | 0.03 | 1, 1, 1 | checker |

`objectSwatch(def)` builds the CSS from these fields with the same highlight and shade layers as `sphereSwatch` in `src/materials/materials.ts`: a diffuse body from `albedo` (two-tone quarters for Checker), and for mirror materials a sky-over-horizon band tinted by `tint` and weighted by `mirror`, with a bright rim for glass. The names and finishes are generic; no preset or swatch is copied from another program.

### `place.ts`

```ts
/** Where Add puts an object: `at` (the frame-centre hit, or (0.5, 0.5)), stepped out along a spiral in 0.04 steps while within 0.02 of a placed object (at most 12 steps), clamped to [0, 1]. */
export function dropSpot(objects: readonly SceneObject[], at: { u: number; v: number }): { u: number; v: number };
/** Where Duplicate puts the copy: +0.03 in u and v, −0.03 on an axis where +0.03 would leave [0, 1]. */
export function duplicateSpot(obj: SceneObject): { u: number; v: number };
/** Lift that puts a base at baseY on the water surface at waterY: max(0, waterY − baseY), at most OBJECT_LIFT_MAX, on the 0.001 grid. */
export function liftToWater(baseY: number, waterY: number): number;
```

### `benchScenes.ts`

`BENCH_OBJECTS: Record<'one' | 'demo' | 'worst' | 'tall', SceneObject[]>`, normalized literals shared by `render-test.html` and `scripts/e2e.mjs` (through Vite's `ssrLoadModule`), never imported by the app, so they stay out of the bundle:

- `one`: one polished-stone sphere of size 0.08 at uv (0.590, 0.448), where the default camera's frame-centre ray meets the default terrain (measured in the review, `shots/spec-review/centre.ts`).
- `demo`: one object of each kind, each in a different material, size 0.06 to 0.09: five in a row along the island's near shore (the Chrome sphere half in the lake) and a Polished stone cairn on the summit.
- `worst`: 12 objects at size 0.4: four Chrome, four Glass, two Gold, one Checker and one Polished stone, spread so that all twelve project inside the default 1280 x 720 frame (checked with a screenshot in the renderer task). This is review finding OBJ-02's worst case.
- `tall`: one Polished stone sphere of size 0.4 and lift 0.5 on the default terrain's highest texel, uv (0.619, 0.541) at world y 0.42 (found with `shots/objects-spec/peak.ts`), so it rises far above the terrain box (review finding OBJ-04).

`index.ts` re-exports the public names.

## Renderer

Rewritten on Nov 29 to describe what was built (tasks 3.1-5.1). The first draft followed the earlier version of this section (separate `traceObjects`, `objectShadow`, `objectNormal` and `glassInterior`, base heights read per pixel). It drew correctly but compiled for 18-24 s per objects program and missed the demo frame mark. What changed and why is in "Build notes" at the end, and the measurements are in `.kiro/specs/renderer/design.md`.

### One source, two programs per mode

`sceneFragmentSource(q: Quality, objects = false)` assembles the same chunks for both and differs only in `#define OBJECTS 0|1`. Order: `common.glsl`, `sky.glsl`, `terrain.glsl`, `material.glsl`, **`objects.glsl`** (new; needs `Surface` from material.glsl and `hazeColorAlong` from sky.glsl), `shade.glsl`, `main.glsl`. Every line of objects.glsl and every object branch in shade.glsl sits inside `#if OBJECTS`, so the plain program compiles to today's shader: with no objects the preview and a 1280 x 720 final of the default scene are pixel-identical to the pre-objects commit (`scripts/image-diff.mjs`, max difference 0), and `render.test.ts` checks that the two sources differ only in the define.

The renderer holds four scene programs: plain preview (compiled at start-up, blocking, as before), plain final, objects preview and objects final. After the first preview frame it compiles the other three with `KHR_parallel_shader_compile`, in an order that depends on whether objects are wanted. While the scene has objects, or once the Objects page has been opened (`prepareObjects()`, from `Engine.setObjectMode`), both objects programs compile together and the plain final after them: the driver compiles programs side by side (measured in the verification round on the integrated AMD GPU, `shots/objects-fix/overlap.mjs`: the two together 7.1-7.6 s and 7.1-8.2 s, against 6.3-6.5 s and 12.5-12.8 s one after the other), so the objects final program is ready about when the objects first show instead of 6 s later (finding LOOK-1). Otherwise (the judge path, a scene without objects) the plain final compiles alone first, then the objects preview, then the objects final, one at a time, because compiles running alongside a final render slow it down: with all three started at once after the first frame, the default render pressed 2 s after load took 5.5-11.8 s instead of 4.2-4.4 s (`shots/objects-core/judge.mjs`); with this order it takes 4.39-4.50 s against 4.31-4.45 s before objects. Without the extension an objects program compiles, blocking, the first time a scene with objects needs it. A scene's preview and final always use the same `OBJECTS` value, so they cannot drift (shaders.md, decisions.md item 6).

`header(q, objects)` gains, next to `HEIGHT_SCALE` and `HMAP_SIZE`:

```ts
`#define EDGE_FADE ${f(TERRAIN_EDGE_FADE)}`, // replaces `const float EDGE_FADE` in terrain.glsl
`#define OBJECTS ${objects ? 1 : 0}`,
`#define OBJ_MAX ${OBJECT_COUNT_MAX}`,
`#define OBJ_MATS ${OBJECT_MATERIAL_IDS.length}`,
```

### Compile time is the design constraint

The D3D compiler behind ANGLE on Windows inlines every call, and each inlined copy of the six-kind distance function inside a loop costs seconds of compile time. So the objects program evaluates `sdfObject` in exactly one place, `objectQuery`, which is called once, from a short query loop in `renderScene`. Every object ray of a pixel goes through it in turn. Three more rules keep the compile at 5.3-6.5 s (the plain programs take 1.5-2.4 s):

- **The query loop stays lean.** Only cheap steps sit between the queries. The water surface is found before the loop: an object in front of it only decides whether it is seen. The secondary ray's terrain march runs after the loop. A loop that carried most of `renderScene`'s state cost 4-8 s on its own in a variant, against 3-4 s for the same code unrolled.
- **The five cheap kinds are evaluated and one is picked.** Only the cairn sits behind a branch, which saves about 1.5 s against a branch per kind. Each kind keeps the exact expressions of its `sdf.ts` mirror.
- **One call site each** for `objectSurface` and `objectEnv` (both inside `shadeSurface`, which the two-slot loop calls once). The normal at a hit comes from four more turns of the march loop (a tetrahedral gradient), so no second copy of the distance function computes it.

### `objects.glsl`

```glsl
#if OBJECTS
uniform int uObjCount;              // 0..OBJ_MAX
uniform vec4 uObj[OBJ_MAX * 3];     // per object i: [3i] x, z, lift, size; [3i+1] kind, material, cos yaw, sin yaw;
                                    //   [3i+2] bound centre height, bound radius (world units), base height, 0
uniform vec4 uObjMat[OBJ_MATS * 4]; // per material m: [4m] albedo, spec; [4m+1] albedo2, gloss;
                                    //                 [4m+2] tint, mirror; [4m+3] glass, ior, checker, 0
uniform ivec4 uObjSteps;            // x: trace steps, y: shadow steps, z: glass far-side steps, w: queries per pixel

const float OBJ_HIT = 0.0006;       // hit threshold, grown with distance as (1 + t); OBJ_HIT in sdf.ts

vec3 objectOrigin(int i);           // (x, base height + lift, z): the base height comes from the CPU (seatObjects)
vec4 objectBound(int i);            // world bounding sphere, a hair (0.002) over the shape's bound
float sdfShape(int kind, vec3 q, float s); // the six kinds; sdfSphere ... sdfCairn in sdf.ts
float sdfObject(int i, vec3 p);     // the one SDF dispatch: turn, then sdfShape
vec2 cullObject(int i, vec3 ro, vec3 rd, float tMax); // analytic ray-sphere: the span inside the bound
float objectQuery(vec3 ro, vec3 rd, float tMax, int only, bool shadow, int steps, float pen,
                  out int hit, out vec3 n);
  // shadow false: the nearest object before tMax (t or -1, its index and its normal); a ray that
  //   starts inside an object leaves it out (R4.7); only >= 0 traces that object alone.
  // shadow true: the soft shadow of the objects along the ray (1 lit), glass at half strength.
Surface objectSurface(int i, vec3 p, vec3 n); // albedo (checker parity in turned local space), spec, gloss
vec3 objectEnv(vec3 d);             // environment fallback: sky gradient and glow along d, hazed to the
                                    // horizon; below it the land, through the haze and darker straight down
#endif
```

Every loop is bounded by a uniform (`uObjCount`, `uObjSteps`) and breaks early, so the compiler keeps it a loop. With no candidate an object costs one ray-sphere test per query. Normalization and `refract` are guarded (`dot(t, t) > 0.0`) and divisions clamped, so every pixel stays finite (`nonFinite` 0 in the worst-case final render).

### `shade.glsl` and `renderScene`

`shadeGround(p, rd, dist, bool onTerrain, bool full, out n)` becomes `shadeSurface(vec3 p, vec3 rd, float dist, int surf, bool full, bool envMirror, vec3 objN, float objSh, out vec3 n)` in both programs. The surface kinds are declared at the top of shade.glsl for both: `SURF_TERRAIN = -1`, `SURF_PLANE = -2`, `SURF_WATER = -3` (a mirror or glass ray that went down to the water, with a flat, cheap water look: `waterBody` plus `objectEnv` along the mirrored direction) and `SURF_ENV = -4` (light trapped inside glass: `objectEnv` along it). An index of 0 or more is an object. For terrain and plane it does exactly what shadeGround did, and the plain program ignores `objN` and `objSh`. For an object (`#if OBJECTS`) it takes the normal from the query that found it, `objectSurface`, and `softShadow` times the objects' shadow `objSh` (same `full || FINAL == 1` rule as terrain), lights with `lightSurface` (ao 1), and adds the environment fallback with its one `objectEnv` call. Polished stone and the checker always get their faint sheen. Chrome and gold get the fallback only where no ray is traced for them (`envMirror`). Glass seen straight on gets its Fresnel reflection here and the traced light through it in `renderScene`; as a fallback it takes one lookup along the blend of the see-through and reflected directions. Terrain and plane points also multiply their shadow by `objSh`, so objects shadow the land.

As built after the verification round (finding LOOK-3: a glass ball's reflection in the lake showed the bare cloudless sky behind it, so only a stray highlight was left of it, alone in the fog with dense ground fog), glass with no traced ray (seen in the water, in a mirror or through glass) looks through itself as a ball lens: `refract` in at the hit, out where the chord leaves a sphere with that normal (its far normal is the normal reflected across the chord, exact for a sphere, an approximation for the other kinds), and `objectEnv` along that, blended with the reflection by Fresnel; so its reflection shows the inverted land and sky it shows seen straight on. And a polished object shaded with `envMirror` gets its sun highlight spread (gloss at most 60): seen in the rippled water, in a mirror or through glass, a glass ball's highlight is no longer the only thing a fogged lake leaves of its reflection.

The water-surface block is now `waterSurface(rd, pw, tSurf, fromAbove, ...)`, one function both programs call once.

`renderScene` in the objects program:

1. Primary `marchTerrain` as before (unchanged). The water surface along the eye ray (`waterSurface`, if the ray meets the water at all) before any object is known.
2. The query loop, `uObjSteps.w` = `OBJECT_QUERIES` = 5 turns, one `objectQuery` call:
   0. The eye ray, up to the ground. An object nearer than the ground becomes the primary solid at slot 0 with its surface kind, the water tests use its distance (an object above the water hides it, one below is seen through it like the lake bed), and `groundT` is -1 (the brush and selection ring never paint over an object). Then the secondary ray is chosen: the water reflection when the eye ray meets the water first, or for a Chrome or Gold object above the water its mirror ray `reflect(rd, n)` from `p + n · 0.002`. For a Glass object the ray is bent in (`refract`, ior from `uObjMat`).
   1. Glass only: the far side, traced back towards the hit from beyond the object's bound along the bent ray, that object alone. Exact for the convex kinds. For the ring and the cairn it finds the last surface along the line, so light through the ring's hole is bent once in and once out. There the ray is bent out (`refract` with the `dot(t, t) > 0.0` guard), or, totally internally reflected (or the far side not found), reflected once inside and the light trapped there takes `objectEnv` along it (slot 1 as `SURF_ENV`, R3.4).
   2. The secondary ray, against the objects (`envMirror` for what it meets, R3.5).
   3. The shadow ray of the eye ray's surface (terrain, plane, lake bed or object), when it is shaded with shadows (`full || FINAL == 1`); full surfaces get `uObjSteps.y`, others half.
   4. The shadow ray of the water surface (multiplies `wShadow`).
3. The secondary `marchTerrain` call, the one that served the water reflection (re-targeted, no new call site). The object from query 2 wins when nearer. A mirror or glass ray that meets neither and goes down meets the water first (`SURF_WATER`), else the ground plane.
4. The two-slot `uSlots` loop shades slot 0 and slot 1 through the one `shadeSurface` call. Slot 1 and any object seen in or through the water pass `envMirror = true`. Slot 1, a surface seen in a reflection or through glass, gets the terrain's shadow in the final render as before but no object shadow. That is the one place objects cast none, to keep a second copy of the distance function out of the shader.
5. Composition: a traced mirror hit mixes the reflected radiance (slot 1 or the one sky lookup, through `applyAtmosphere` along the secondary ray, the existing second call) into slot 0 by the Schlick reflectance times `tint`. Glass adds the transmitted radiance times `tint` and (1 - Fresnel) to the highlight and reflection `shadeSurface` gave it. Then the one eye-ray `applyAtmosphere(col, ro, rd, tEye, isSurface)`, as for terrain, so objects get the ground fog and the haze with no object code (X7). A secondary ray that ends in the sky uses `applyAtmosphere(sky, origin, dir, SKY_T, 0.0)`.

Call sites in the objects program (the plain program has none of these): `objectQuery` 1, `sdfObject` 1 (inside it), `objectSurface` 1, `objectEnv` 1. There is no new call site of `shadeSurface`, `lightSurface`, `skyColor`, `cloudLayer`, `applyAtmosphere` or `marchTerrain` (X18). `marchTerrain` and `softShadow` are unchanged, and so is the terrain box (`uMaxHeight`): objects are bounded by their own spheres, so ones above the peaks or past the tile edge are drawn whole, with their shadow and reflection (R4.6, checked with `objs=tall`).

### Uniforms (`src/render/uniforms.ts`, new `src/render/objectUniforms.ts`)

`buildSceneUniforms(scene)` stays a pure function of the scene. `SceneUniforms` gains:

```ts
objCount: number;      // scene.objects.length
obj: Float32Array;     // OBJECT_COUNT_MAX * 12, from packObjects(scene.objects); unused slots are 0
objMat: Float32Array;  // OBJECT_MATERIAL_IDS.length * 16, the constant OBJECT_MATERIAL_DATA
```

`packObjects(objects)` writes the layout of `uObj` above: x = 2u − 1, z = 2v − 1, the kind and material as their index in `OBJECT_KINDS` / `OBJECT_MATERIAL_IDS`, cos and sin of yaw, and `OBJECT_SHAPES[kind].bound` times size. The base height (`[3i+2].z`) is 0 there. **The renderer seats the objects** (`seatObjects(packed, count, heights)` in objectUniforms.ts): whenever the scene or the heights change (`setScene`, `setHeightmap`, `updateHeightmap`, so every sculpt frame, rebuild, undo, link and terrain change), it reads each base height from the live heightmap with `terrainHeightAt`, the same function `objectOrigin` and picking use, into a new uniforms object. A final render keeps the uniforms it started with, so its objects stay frozen with its copy of the heights (R4.9). The earlier plan read the terrain under every object in the shader per pixel (review finding OBJ-07, option A); holding those origins in per-pixel arrays cost 2.3 ms a frame on the integrated GPU. `applySceneUniforms` sets `uObjCount`, `uObj` and `uObjMat`. The plain programs have no such uniforms.

Uniform budget: `render.test.ts` counts the declared uniform vectors in the assembled source (every scalar and vector counted as one, an upper bound): 56 in the plain program, 119 in the objects program (with the selection ring's `uSelectY`), under the 224 WebGL2 guarantees.

### Quality (`src/render/shaders.ts`)

`Quality` gains `objSteps`, `objShadowSteps` and `glassSteps`, side by side in both tables, set with `OBJECT_QUERIES` as `uObjSteps` in `setupSceneProgram`:

| Field | `PREVIEW_QUALITY` | `FINAL_QUALITY` |
| --- | --- | --- |
| `objSteps` | 48 | 128 |
| `objShadowSteps` | 16 | 48 |
| `glassSteps` | 24 | 64 |

### `CairnRenderer` (`src/render/renderer.ts`) and `FinalJob`

- `Gpu` gains `previewObjects`, `previewObjectsPending`, `finalObjects`, `finalObjectsPending` and `failed`, next to `final` and `finalPending`. `startFinalCompile()` becomes `startSceneCompile(gpu, q, objects)` and `finalProgram(gpu)` becomes `sceneProgram(gpu, q, objects)` (non-blocking with the parallel extension, null while compiling). `warmPrograms` runs the background compile order. `deleteGpu` and context loss and restore handle all four. An objects program that fails to compile is logged with its info log, and the mode's plain program stands in for it, so the studio keeps drawing without objects.
- `setScene` builds the uniforms and seats the objects. `renderPreview` draws with the objects preview program when the scene has objects and that program is linked (never for the very first frame), otherwise with the plain one; each program tracks the uniforms version it last received.
- `objectsPending(): boolean`: the scene has objects but the latest preview frame was drawn without them because their program is still compiling. An objects preview program that failed to build is never pending: the frame without objects is final (verification finding OBJ-V1: it stayed pending, and the engine redrew at 60 fps for ever). `pollObjects(): boolean`: true once the objects preview program can draw them (or has failed: the next frame finds that out, once), so the engine redraws (`Engine.frame()` calls it, the one engine hook this part needed).
- The preview's pixel cap is 0.75 M pixels while the objects program draws (`MAX_PREVIEW_PIXELS_OBJECTS`), 1.15 M otherwise. The worst case costs about 34 ms per million pixels on the integrated GPU, so a large or high-DPI window at the 1.15 M cap drew it in 36.7 ms (verification finding PERF-1); at 1440 x 900 and the default scale the preview is 0.73 M pixels and unchanged. `compilesPending()`: render-test's benchmark waits on it, so no frame time is measured against a compile on the same GPU.
- `startFinalRender` picks the final program by the frozen scene's object count; `FinalJob` waits for a program that is still compiling. As built after the verification round (finding LOOK-1, a black viewport with a frozen "0% 0.0 s" for 8-9 s on a cold cache): the wait is the `'preparing'` stage (`RenderStage`), reported every frame so the chip's clock runs ("Preparing objects", or "Preparing" without objects); `startFinalRender` draws one clean preview frame (no brush or selection ring) when the program is not ready, and `present` shows that frame's frame rect, where the render will resolve, until the program is; and the job's budget clock (`renderMs`: the sample cost, the 18 s budget and the time-paced progress) starts with the first frame that has a program, so a slow compile never costs samples. `elapsedMs` still counts the wait (what the user waited, the "Done in" time), and `RenderResult.prepareMs` says how much of it was the wait.
- `FinalRenderOptions.checkFinite` and `FinalJobOptions.checkFinite`: when set (render-test only), `FinalJob.complete()` reads the float accumulation target back once and `RenderResult.nonFinite` reports how many values are not finite (R4.10).
- The selection ring is `setBrushCursor`'s `'select'` mode (task 6.2): `BrushCursor.mode` is a `CursorMode` (`BrushMode | 'select'`) and `BRUSH_COLORS` gains a pale gold for it. It is the brush ring of `main.glsl`, inside `#if !FINAL`, so it is never in a final render or a PNG. As built after the verification round (finding LOOK-4: on ridges and cliffs the ring on the ground broke into streaks away from the object, and under a lifted object it lay on the land below), the objects program draws it on the horizontal plane through the object's base: `BrushCursor.y` (the ground under the object's centre plus a positive lift) arrives as `uSelectY` (`#if !FINAL`, objects program only) with `uBrush.w` 2, and the ring point is where the eye ray meets that plane, shown when it is in front of the first solid the eye ray meets (`gSolidT`, set by `renderScene`, with a 1 % margin), so the object hides the part behind it and the land the part behind a hill. The plain program (while the objects program compiles) still draws it on the ground.

### `render-test.html` options (`src/render/renderTest.ts`, X13)

- `objs=none|one|demo|worst|tall` (from `BENCH_OBJECTS`), or a list `objs=kind,u,v,size,lift,yaw,material;...`, passed through `normalizeScene` like the atmosphere options. Stats gain `objects` and `objectsReadyMs`; with objects, the page waits until `objectsPending()` is false before `#bench`, `#final`, `#patch` and its screenshot, and `#bench` with objects also waits until no program is compiling (`settleMs`).
- `compile` times all four programs: `compile_preview_ms`, `compile_final_ms`, `compile_preview_objects_ms`, `compile_final_objects_ms`.
- `nancheck`: with `final`, passes `checkFinite` and reports `nonFinite`.
- `#patch&objs=one` also reports `objectMovedPx`: the pixels inside the object's projected box that change when the land under it is raised by a patch upload (6679 measured), next to the existing `patchVsFullDiffBytes` (0).
- `swatches` also overlays the six object finish swatches.
- `lose` with objects waits until the restored context draws them again (`objectsRestoredMs`).

## App

### `src/app/objectEdits.ts` (pure scene recipes, Node-testable)

```ts
export function withObjectAdded(s: Scene, obj: SceneObject): Scene;          // no-op at OBJECT_COUNT_MAX; obj via normalizeObject
export function withObjectRemoved(s: Scene, index: number): Scene;           // no-op for a bad index
export function withObjectDuplicated(s: Scene, index: number): Scene;        // duplicateSpot; no-op at the cap or a bad index
export function withObjectChanged(s: Scene, index: number, patch: Partial<SceneObject>): Scene; // through normalizeObject
```

Each returns the same scene object when nothing changes, so the store records no empty undo step.

### `src/app/presetViews.ts` (X21)

`withTerrainSeed(s, seed)` takes over the inline Randomize recipe from App.tsx (`terrain: { seed, preset, strokes: [] }`, everything else kept). `withTerrainPreset` already keeps `objects`. Tests pin both. The Randomize hint becomes "Randomize: roll a new seed for the current preset. Clears sculpting; objects stay. Undo brings it back." and the preset hint's default note becomes "Starts afresh at this seed; objects stay." (`PRESET_DEFAULT_NOTE`, which App maps into each preset option; Dunes' own note gains "; objects stay" too).

### `src/app/engine.ts`

- `setObjectMode(on: boolean)`: App passes `leftPage === 'objects' && !narrow`. While off, the viewport never selects or moves objects; turning it off ends a drag and clears the selection. It also swaps the canvas's `aria-label` for one that says a click selects an object and a drag moves it, and (since the verification round) turning it on calls `renderer.prepareObjects()`, so both objects programs start compiling while the user is still choosing what to add.
- Selection, the same pattern as status and frame: `subscribeSelection`, `getSelection(): number | null`, `setSelection(i | null)`. As built, `setSelection` accepts an index only in object mode and only one that exists, and it calls `endCoalesce()` whenever the selection changes (so a slider drag on one object never merges with one on the next), which App's actions therefore need not do. `onStore` makes the selection follow its object when `objects` changes (R8.7 and more): an object found again unchanged at another index (undo or redo of a delete) takes the selection along; one edited in place (a drag, a slider, the undo of either: `editedInPlace` in `src/app/objectEdits.ts`, as many objects, the same kind at the index and every other object unchanged) keeps it; anything else, an index at or past the end included, clears it. Until the sample gallery's verification round the in-place test was only "same index, same kind", so opening a sample with a sphere at index 0 over a selected sphere kept the selection on the sample's sphere (Delete then removed it); a whole new set of objects (a sample, a pasted link, the undo of either) now clears it, and `onOpenSample` clears it first as well. While object mode is on, `updateBrushCursor` produces the selection ring instead of the brush: `{ u, v, radius, mode: 'select' }` for the selected object, the radius its bound radius × 1.08 in texels plus 1.5 (recomputed when the selection, the object or the heightmap changes, and when the preview comes back from a render), or null; with object mode off it is the brush logic of today. It also tracks whether the pointer rests on an object, for the canvas cursor (`move` over an object, `grabbing` while dragging one).
- `addObject(kind)`: casts the ray through the centre of the 1280 x 720 frame (the camera's forward vector, `cameraBasis(scene.camera).forward`), takes `pickTerrain` on the live heightmap or (0.5, 0.5), applies `dropSpot` and `liftToWater` (when the water is on and the base is below it), then `updateScene(withObjectAdded(...))` and selects the new index.
- `onPointerDown`, when object mode is on, the view is not view-only, button 0, no Alt and one pointer: one `screenRay` (with `getFrameFit().fovScale`, as for the brush), `pickObject` and `pickTerrain` on the live heights. If an object is hit nearer than the terrain, select it and start an object drag: remember the plane y = origin y at grab, the grab point on it, and the start (u, v). Otherwise orbit as today and remember the press position and time. A second pointer (a pinch) ends the drag.
- `onPointerMove` during an object drag: nothing until the pointer has moved 3 px from the press (`DRAG_START_PX`, so a click selects without nudging the object), then intersect the pointer ray with the grab plane (skip rays parallel to or pointing away from it), set u and v = start + (point − grab) / 2 on the 0.001 grid and clamped, and `updateScene(withObjectChanged(...), { coalesceKey: 'object-move', gesture: true })`. `gesture` (a store option added in the verification round, finding OBJ-V2) merges the drag's updates however long it pauses, until `endObjectDrag` calls `endCoalesce()`; before it, a drag held still for over 800 ms became two undo steps. The drag remembers the object it last wrote (`last`); `setSelection` ends it when the selection leaves its index (Escape, Delete), and `onStore` ends it when anything else changes the object at its index (undo, a pasted link), so it never moves another object (finding OBJ-V3: Delete mid-drag moved the next object). The renderer re-seats the object on the terrain at every position. At a grazing camera (the default view is tilted 7°) the plane is seen almost edge-on, so a small move of the pointer moves the object far in depth; that is the rule working (the grabbed point stays under the pointer), not a bug, and tilting the view down makes fine placement easy.
- `onPointerUp`: `endCoalesce()` after an object drag; a click (within 4 px and 300 ms) in object mode that hit no object clears the selection.
- `frame()`: `if (this.renderer.pollObjects()) this.dirty = true` (already in, with the renderer tasks: a link with objects shows them as soon as the objects program is ready).
- Test hooks: `objectCentres(): Vec3[]` (bound centres from `objectOrigin` and `objectBound` on the live heights) and `objectsPending()`.
- `subscribeObjectsPreparing` / `getObjectsPreparing()`: after every preview frame the engine publishes whether it lacked the scene's objects (`renderer.objectsPending()`), for the viewport badge (verification finding LOOK-2). The render status gains `objects` (the frozen scene has objects) for the chip's "Preparing objects".

### `src/app/App.tsx`

- State `leftPage` (`'land'` by default). `engine.setTool(narrow || leftPage === 'objects' ? 'orbit' : tool)` and `engine.setObjectMode(!narrow && leftPage === 'objects')`, both in layout effects so the engine follows the page in the same commit, before it is painted; and `useSyncExternalStore(engine.subscribeSelection, engine.getSelection, engine.getSelection)`.
- `OBJECT_KIND_OPTIONS` and `OBJECT_MATERIAL_OPTIONS` built once from `OBJECT_SHAPES` and `OBJECT_MATERIALS`, like `MATERIAL_OPTIONS` (review finding OBJ-14).
- Every slider and drag gesture's update is `{ coalesceKey, gesture: true }`: Size, Lift and Turn, and as built in the verification round also the sun, Haze, the Air sliders and the water Level, whose gestures all end with `endCoalesce()` (`onSliderCommit`, `onSunCommit`, on pointer up, change, key up, blur, pointer cancel), so a slider held still is one undo step wherever it is. `objectsPreparing` (from the engine) goes into the model.
- Actions: `onLeftPage` (sets the page, `endCoalesce()`), `onAddObject` (`engine.addObject`), `onSelectObject` (`engine.setSelection`), `onDuplicateObject` and `onDeleteObject` on the current selection through the recipes, then `engine.setSelection` (the copy, or null), `onObjectMaterial` (one step), `onObjectSize`, `onObjectLift` and `onObjectTurn` with coalesce keys `'object-size'`, `'object-lift'`, `'object-turn'`; the sliders' gesture end reuses `onSliderCommit` (`endCoalesce`, X12), and a change of selection also calls `endCoalesce()`.
- `onRandomize` uses `withTerrainSeed`.

### `src/app/shortcuts.ts`

- `ShortcutAction` gains `{ kind: 'deleteObject' }` for `Delete` and `Backspace`: editing mode only, no modifiers (Ctrl, Cmd, Alt or Shift; Shift was let through until the verification round, finding OBJ-V4), not on key repeat. `ShortcutHandlers` gains `deleteObject()`; App's handler acts only with the Objects page active and an object selected. `keyBelongsToFocus` already keeps the keys for text fields.
- `escapeTarget(state: { linkFallback: boolean; renderPhase: RenderStatus['phase']; selection: number | null }): 'linkFallback' | 'render' | 'selection' | null` decides Escape in that order (decisions.md item 7, R9.2); the gallery spec adds its panel later. App's `escape` handler calls it.
- App's `tool` handler also switches the page to Land (R9.3).

### `src/main.tsx`

`window.__cairn` gains the test hooks `selection: () => engine.getSelection()`, `objectCentres: () => engine.objectCentres()` and `objectsPending: () => engine.objectsPending()`.

## Interface

### `src/ui/types.ts` (exact diff, X12)

```ts
export type LeftPage = 'land' | 'objects';
export interface ObjectKindOption { id: ObjectKind; label: string; turns: boolean }
export interface ObjectMaterialOption { id: ObjectMaterialId; label: string; swatch: string }
export interface ObjectsModel {
  objects: readonly SceneObject[];
  selected: number | null;
  kinds: readonly ObjectKindOption[];
  materials: readonly ObjectMaterialOption[];
  max: number; // OBJECT_COUNT_MAX
}
// StudioModel gains:   leftPage: LeftPage;  objects: ObjectsModel;
// StudioActions gains: onLeftPage(page: LeftPage); onAddObject(kind: ObjectKind); onSelectObject(index: number | null);
//                      onDuplicateObject(); onDeleteObject(); onObjectMaterial(id: ObjectMaterialId);
//                      onObjectSize(size: number); onObjectLift(lift: number); onObjectTurn(yaw: number);
```

`src/ui/lab/mockData.ts` `mockModel()` gains `leftPage: 'land'` and an `objects` model with three literal objects and literal options (the lab stays self-contained, as its header says), and `src/ui/lab/UiLab.tsx` gains actions that edit the mock model and three states on its switcher: `#objects` (the Objects page, nothing selected), `#selected` (a glass ring selected, so Turn shows) and `#full` (twelve objects, the cap).

### The left rack's pages

The atmosphere spec added a reusable way to switch a slab between pages (its "Sun | Air" switch, atmosphere task 5.2; decisions.md item 4). The Land | Objects switch is the same control, placed in the head of the left rack's first slab: the Terrain slab's `aside` (where the preset name was; the name stays on the selected tile and in the top bar; `TerrainPanel` gains a `pageSwitch?: ReactNode` prop shown there) on the Land page, the Objects slab's head on the Objects page, so it never moves.

As built: the switch lived inside `PagedSlab` in `src/ui/controls.tsx`, so it was lifted out of it unchanged as `SlabPager` (`label`, `tabs: { id, label, hint, testId, controls }[]`, `value`, `onChange`, `tabId`, `focusCarry`; a tab list with arrow keys, Home and End, automatic activation), and `PagedSlab` now draws its switch with it (same DOM, the atmosphere checks unchanged). Each page draws the switch in its first slab's head, so a page change unmounts one copy and mounts another; `focusCarry` (a ref shared by both copies) hands the focus to the new one when the old one had it, so the arrow keys keep working across the change. Its tabs' `aria-controls` name the slabs of their page.

`DesktopStudio` (in `src/ui/Studio.tsx`) renders `TerrainPanel` and `SculptPanel` on Land and `ObjectsPanel` on Objects, then `MaterialPanel` and `WaterPanel` on both. As built, all five slabs are always rendered and the left rack is a CSS grid (`studio.css`): Terrain in row 1, Sculpt in row 2, Objects spanning rows 1 and 2, Material and Water in rows 3 and 4, and the scroll cue spanning every row. The page that is not showing is only hidden (`Slab`'s new `hidden` prop: `visibility: hidden`, `inert`, `aria-hidden`), so the Objects slab is exactly as tall as Terrain, the gap and Sculpt at every height tier by construction, and Material and Water never move when the page changes. In the stacked editor (narrow or short windows) the switch stays, unlike `PagedSlab`'s, because the two pages are modes of the viewport and not just more controls; the page that is not showing leaves the layout there. `PhoneStudio` is unchanged (R6.4). `viewportHint` gains the Objects-page line: "Viewport: click an object to select it, drag it to move it. Drag elsewhere to orbit, scroll to zoom." and the idle hint has an Objects-page line too.

### `src/ui/ObjectsPanel.tsx`

A memoized presentational slab (accessible name "Objects: n of 12 placed", the count "n/12" in the head) holding, top to bottom:

1. Add sockets, one per kind (`SocketButton`, testid `object-add-<kind>`, hint "Add a <label> where the centre of the frame meets the land. Then drag it in the viewport, or set it up below."). At the cap they are disabled, a plate across them reads "12 of 12 objects placed" and their hint says to delete one first (`SocketButton` gains `disabled`).
2. The chip tray: one chip per object (kind icon with a bead of its finish's swatch), `object-chip-<i>`, a radio group (`onRadioGroupKeyDown`, the selected chip or else the first one in the tab order), in a recessed well that scrolls sideways when it fills (its edges fade where more chips wait, the wheel scrolls it, and the selected chip is kept in view); while something is selected it ends with Duplicate and Delete gel buttons (`object-duplicate`, `object-delete`; Duplicate disabled at the cap). With no objects the tray reads "No objects yet".
3. While an object is selected: a Finish row (an engraved label and an LCD with the finish's name) over the six finish spheres (`object-material-<id>`, the `MaterialPanel` sphere tiles), then Size, Lift and Turn (`object-size`, `object-lift`, `object-turn`; Turn hidden per R6.6). Size reads as a share of the tile's width ("4.0%"), Lift as a signed share in the same unit ("+2.5%", "−1.0%"), Turn in degrees. With nothing selected, a recessed bay with one line: "Add an object, or click one in the viewport to edit it." ("Add an object: it lands where the centre of the frame meets the land." while there are none).

As built, the head: a 244 px rack (windows 1100 px wide and under) cannot hold an engraved "Objects" title, a count and the switch on one line (measured: the title and the switch alone fill it), so the count, an amber LCD counter, stands where the title would be, the lit switch position says "Objects", and the title lives on as the heading's screen-reader text (`Slab` gains a `heading` prop). The slab icon steps aside at 1100 px and under, as paged slabs' do, and the switch's tabs get slimmer padding there, so the Terrain head ("Terrain" and the switch) fits too.

As built, the layout per tier: the six sockets share one row (32 px gels, 28-30 px on short or narrow windows) with captions in the sphere-label face ("Cylinder" must fit a sixth of the rack), dropped at 700 px tall and under; the sliders are one-row faders (label, groove, value) at every tier; at full height (891 px and taller) the finishes are two rows of three named spheres like the terrain materials and the LCD steps aside, below that one row of six bare spheres under the LCD. The groups spread down the slab evenly (it is as tall as Terrain and Sculpt together). Measured fits, with 12 objects and a Ring selected (Turn shown): the Objects slab is 493.7 px at 1440 x 900, 407.7 at 1366 x 768, 358.8 at 1280 x 720, 309 at 1280 x 630, 261.2 at 1093 x 551 and 1280 x 541, 389.4 at 1024 x 768, every time exactly the Land page's Terrain, gap and Sculpt, with nothing overflowing inside it and no rack scrolling.

As built after the verification round: Delete (the button or the key) and Escape unmount the selected object's controls, which sent the keyboard focus back to the page (finding A11Y-1). The panel remembers the control in the slab that last had the focus; when it has gone (or been disabled, as Duplicate is at the cap) and the focus with it, a layout effect moves the focus to the chip that takes the deleted object's place (or the one that was selected, or the selected copy), or to the first Add socket with no object left. That chip is the tray's tab stop while nothing is selected.

While the preview lacks the scene's objects (`objectsPreparing`), the viewport badge reads "Preparing objects…" in amber with a pulsing bead, and a polite live region says they appear in a few seconds (`RenderOverlay`, finding LOOK-2); the render chip's stage reads "Preparing objects" (`stageLabel`) while a render waits for its program.

New icons in `src/ui/icons.tsx` (drawn for Cairn, geometric, 20 x 20 like the others): `objects` (a ball and a block on the land), the six kinds as `shapeSphere`, `shapeCube`, `shapeCylinder`, `shapeCone`, `shapeRing` and `shapeCairn` (each standing on a ground line where it has a base; `sphere` was already the Material slab's glyph), `duplicate`, `remove`, and `lift` and `turn` for the sliders. Styles go in `src/ui/styles/studio.css` with the same height tiers as the Sculpt slab.

Height budget: the Objects slab gets exactly the height the Terrain and Sculpt slabs take at the same window size (309 px at 1280 x 630 and 262 px at 1093 x 551, measured in the review), so the rack never grows. The e2e layout checks are the gate.

## Data models

| Field | Type | Range | Grid | Default (`DEFAULT_OBJECT`) |
| --- | --- | --- | --- | --- |
| `kind` | `ObjectKind` | `OBJECT_KINDS` | | `'sphere'` |
| `material` | `ObjectMaterialId` | `OBJECT_MATERIAL_IDS` | | `'polishedStone'` |
| `u`, `v` | number | [0, 1] | 0.001 | 0.5, 0.5 |
| `lift` | number | [−0.1, 0.5] world | 0.001 | 0 |
| `size` | number | [0.02, 0.4] world | 0.001 | 0.08 |
| `yaw` | number | [0, 360) degrees | 0.1, wrapped | 0 |
| `Scene.objects` | `SceneObject[]` | 0 to 12 | | `[]` |

## Error handling

- Missing, non-array or hostile `objects` in a link: `normalizeObjects` returns `[]` or the first 12 valid objects; it never throws (and `normalizeScene` still falls back to the default scene for a hostile getter).
- Unknown kind or material, NaN, Infinity, out-of-range numbers, extra keys: per-field fallback to `DEFAULT_OBJECT`, clamp, snap, drop.
- `pickObject` with no objects, a zero or non-finite direction, or a non-finite origin: `null`, no work.
- Selection pointing past the end after undo, redo or a link: cleared on the next store change.
- Add or Duplicate at the cap: the recipes return the same scene and the controls are disabled with a reason.
- The objects program not linked yet: the preview draws the scene without objects, says "Preparing objects", and redraws once it is ready; a final render shows the frozen preview's frame and its running clock ("Preparing") until its program is ready, without spending its sample budget. A compile or link failure of an objects program is logged with `console.error` and the info log (shaders.md) and the app keeps drawing with the plain program: once, then it rests until something changes (it is not pending), and a render uses the plain final program.
- No `KHR_parallel_shader_compile`: the objects programs compile, blocking, when a scene with objects first needs them.
- Eye inside an object: culled from that ray. Total internal reflection in glass: one internal reflection, then the environment fallback. Every `normalize` and `refract` result is guarded.

## Testing strategy

| Test | File or command | What it checks |
| --- | --- | --- |
| **P5** objects round-trip | `src/scene/serialize.test.ts` | `P5: ...` for `arbScene` and `arbRawScene` with objects: `decodeScene(encodeScene(s))` equals `s`, objects in order; `normalizeScene` idempotent |
| P1 with objects | `src/scene/serialize.test.ts` | the existing P1 properties now generate objects through the extended arbitraries |
| Link bytes kept | `src/scene/serialize.test.ts` | `PRE_ATMOSPHERE_PAYLOADS` (with `GOLDEN_SCENE` gaining `objects: []`) still encode exactly; `encodeScene(DEFAULT_SCENE)` 51 chars; the 64 and 200 char tests unchanged |
| Frozen object format | `src/scene/serialize.test.ts` | `GOLDEN_OBJECTS_PAYLOAD` (three objects, created once in task 1.2, then never edited) decodes to `GOLDEN_OBJECTS_SCENE` |
| 12-object link length | `src/scene/serialize.test.ts` | a 12-object scene encodes in at most 700 chars (619-627 measured) |
| Object normalization | `src/scene/validate.test.ts` | absent or non-array → `[]`; non-records skipped; first 12 valid kept in order (skips before the cap count); unknown kind and material fall back; ranges, grids, yaw wrap, no `-0`; extra keys dropped; `sceneProblems` empty for every `arbRawScene` |
| SDF values and the shape table | `src/objects/sdf.test.ts` | each SDF is 0 on known surface points, negative inside, positive outside; lowest point at y = 0; property: every point with negative distance lies inside the bound; `terrainHeightAt` equals `sampleHeight × HEIGHT_SCALE` inside the tile and fades to 0 at the edge |
| Picking | `src/objects/sdf.test.ts` | a ray down onto a sphere hits it at the expected t; a ray beside it misses; the nearest of two in line wins; the eye inside an object skips it; empty list → null; 12 objects picked in under 0.5 ms (fastest of 7) |
| Material table | `src/objects/materials.test.ts` | exactly six ids in `OBJECT_MATERIAL_IDS` order; finite colours in [0, 1]; mirror in [0, 1]; glass only for `clearGlass` with ior in [1.2, 2]; every swatch a CSS gradient |
| Placement | `src/objects/place.test.ts` | `dropSpot` steps clear of a placed object and stays in [0, 1]; `duplicateSpot` flips at the bounds; `liftToWater` clamps; `BENCH_OBJECTS` are normalized and `worst` has 12 objects of size 0.4 |
| Packing and uniform budget | `src/render/render.test.ts` | `packObjects` layout and finite values for every kind, material and boundary value; `seatObjects` reads each base height as `objectOrigin` does, into a new array; the finite-uniforms property with objects; the objects program declares at most 224 uniform vectors |
| Object edits | `src/app/objectEdits.test.ts` | add, remove, duplicate and change, cap and bad-index no-ops returning the same scene; changes land on the grid; one undo entry per coalesced gesture through the store |
| Terrain changes keep objects | `src/app/appLogic.test.ts` | `withTerrainPreset` and `withTerrainSeed` keep `objects` |
| Shortcuts | `src/app/appLogic.test.ts` | `Delete` and `Backspace` → `deleteObject` only when editing, not repeated and with no Ctrl, Cmd, Alt or Shift; `escapeTarget` order |
| A gesture held still | `src/scene/store.test.ts` | updates with `gesture: true` 1.2 s and 5 s apart are one undo entry until `endCoalesce`; another key still closes the group |
| A render waiting for its program | `src/render/finalJob.test.ts` | a program that compiles for 8 s: the `'preparing'` stage with the clock running and progress 0, the same samples as without the wait on a slow GPU, `prepareMs` about 8 s |
| Shader compiles and looks right | `npm run smoke -- --page "render-test.html#objs=demo" --out shots/objects/demo.png` and the other URLs in the tasks | no console errors; screenshot opened and checked |
| Plain program unchanged | `node scripts/image-diff.mjs shots/objects/before-default.png shots/objects/after-default.png` | max channel difference at most 1 (of 255) for the preview and a small final render of the default scene |
| In the app | `npm run e2e` | the object checks listed in task 7.1, the layout checks at four sizes and the stacked editor, the verification round's checks (task 8.1), and every existing check |

## Budgets and how they are measured

Measured on the dev machine's AMD Radeon integrated GPU, in the same session before and after each shader task, and recorded in `.kiro/specs/renderer/design.md` and tech.md's budgets table (decisions.md item 6).

| Budget | Check | Pass | Measured (Nov 29, tasks 3.1-5.1) |
| --- | --- | --- | --- |
| Preview, worst case | `render-test.html#bench&objs=worst`, and with `&sky=storm&cover=1&fog=1&fogh=0.5` | ≤ 33 ms per frame at 1440 x 900, scale 0.75 | 24.8-25.0 ms; with the storm and fog 24.9-25.0 ms; verification round (task 8.1): 24.9-25.0 ms, storm and fog 24.9-25.0 ms, and in a large or high-DPI window (`&scale=1`, the pixel cap) 25.4-25.5 ms with the 0.75 M objects cap (36.6-36.8 ms before it) |
| Preview, demo | `render-test.html#bench&objs=demo` | ≤ 16 ms per frame | 14.6-14.8 ms; task 8.1: 14.7 ms |
| Preview, no objects | `render-test.html#bench` | within run-to-run noise of the number before the change | median 7.94 ms against 8.09 ms before (6 alternating runs each) |
| Orbit in the app | e2e orbit check on the worst-case link | ≥ 30 fps | 59.2 fps (the display's rate), the preview's GPU time 10.7 ms a frame at the app's canvas size (task 7.1) |
| Final render | `render-test.html#final&w=1280&h=720&objs=worst&nancheck`; e2e render of the worst-case link | `samples` 32, `elapsedMs` < 20 000 (target < 10 000), `nonFinite` 0 | render-test: 32 samples, 11.0-11.5 s, `nonFinite` 0; 6.6-7.1 s of it waits for the objects final program, which render-test compiles at load. In the app, where that program compiles in the background long before Render: 32 samples in 4.9 s (task 7.1), inside the 10 s target; task 8.1: render-test 5.5 s with 32 samples and `nonFinite` 0, 0.6 s of it the wait (`prepareMs`), since the objects final program compiles alongside the objects preview; a wait never costs samples now |
| Compile | `render-test.html#compile` | plain programs within noise of before; objects programs recorded | plain within noise; objects preview 5.3-6.1 s, objects final 5.9-6.5 s; task 8.1 (alternating with the tree before its GLSL): objects preview 5.5-6.8 s against 6.2-6.8 s, objects final 6.1-6.6 s against 6.0-6.5 s (one outlier at 10.7 s), plain programs within noise |
| First lit frame | built app, warm cache; fresh profile recorded | ≤ 3 s, unchanged for scenes without objects | cold 2.26-2.37 s (2.24-2.34 s before), warm 0.18-0.29 s (same before); with the Objects page built (tasks 6.x), alternated with the pre-objects build: cold 2.33-2.51 s (2.28-2.42 s), warm 0.18-0.33 s (0.17-0.29 s) |
| Objects shown | e2e, second load of an objects link; the built app on fresh profiles | `objectsPending()` false within 3 s of `ready` | e2e 76 ms on the second load (52 ms on the first, the programs compiled earlier in the run); built app, demo link, two fresh profiles: 6.5-6.8 s cold, 11-108 ms warm; render-test `objs=demo`: 6.4-6.7 s cold, 38-44 ms warm; task 8.1: the Objects page opened 1 s after a cold load and a sphere added at once, shown 7.4-7.5 s after Add ("Preparing objects…" on the preview meanwhile; 6.4-6.5 s in the verifier's run, without it) |
| Picking | `src/objects/sdf.test.ts` | < 0.5 ms for 12 objects | logged by the test |
| Bundle, network | `npm run build`; request log of the built app | < 400 kB JS gzipped; no external requests | 150.6 kB gzipped with the interface (144.2 kB after tasks 1.1-5.1, 134.8 kB before); boot on an objects link, Add, render, download and copy link made 9 requests, all to the app's own origin; task 8.1: 152.4 kB gzipped |

A note on the review's numbers: per-step object SDFs measured 52.7-89.1 ms per frame (11-18 fps); per-ray culling 9.9-11.6 ms against a 7.3-9.7 ms baseline, before any object shading or chrome and glass rays. During this revision the prototype was re-run (`shots/spec-review/proto.html#bench&cull`): 16.1 ms against a 13.4-16.3 ms baseline in interleaved runs, while another session was using the same GPU, so only the ratio is meaningful.

## Docs touched (task 7.2)

- `docs/architecture.md`: the `src/objects` API, `Scene.objects`, the renderer's object uniforms, the two programs per mode, `objectsPending` / `pollObjects`, `setBrushCursor`'s `'select'` mode, `checkFinite`, the engine's selection and object mode, the new test hooks.
- `.kiro/steering/structure.md`: `src/objects/` in the layout, the dependency direction and ownership tables; the new test files in "Tests live beside their modules".
- `.kiro/steering/tech.md`: the P5 row; `sdf.test.ts`, `materials.test.ts`, `place.test.ts` and `objectEdits.test.ts` in "Where tests live" (say "every test file", not a count); the measured object budgets; `scripts/image-diff.mjs` in the commands; the e2e check count.
- `.kiro/steering/shaders.md`: "The TypeScript mirror rule for object SDFs"; `src/objects/sdf.ts` in `fileMatchPattern`; the `OBJECTS` define and the call-site rule.
- `.kiro/hooks/property-tests.json`: a matcher for `src/objects/` running `npx vitest run src/objects`.
- `.kiro/steering/product.md`: the Primitive objects row and the status line.
- `.kiro/specs/renderer/design.md`: the measured step budgets and compile times.
- `README.md`: `node scripts/readme-features.mjs` once tasks are ticked.

## Review response

| Finding | Response |
| --- | --- |
| OBJ-01 | Addressed: written against `marchTerrain`, `softShadow`, `renderScene` and the `uSlots` loop; objects.glsl goes after material.glsl and before shade.glsl; `shadeGround` becomes `shadeSurface` with a surface-kind int; every call site is listed; `groundT` stays the terrain distance (−1 behind an object). Differs from the suggested `hitObj` out of `marchTerrain`: objects get their own short pass (as X6 suggests), so the terrain march and its bisection stay byte-for-byte as they are. |
| OBJ-02 | Addressed: per-ray culling against bounding spheres with per-candidate spans for eye, secondary and shadow rays; `objs=worst` bench and final checks; the worst-case link is built with `encodeScene` in e2e and orbited. The preview pass mark for the worst case is the 33 ms budget, with the 16 ms (two times headroom) mark on the demo scene, because the review's 9.9-11.6 ms had no object shading, chrome or glass in it; the worst-case number is recorded. |
| OBJ-03 | Addressed with the verifier's alternative: scenes without objects keep today's program (`#define OBJECTS 0`), so first lit frame and compile time do not move; the objects programs compile in the background (since the verification round the two together while the scene has objects or the Objects page has been opened, which the driver compiles side by side; one at a time after the plain final otherwise, which keeps the judge path's render time); all four compile times are recorded; the "zero overhead" claim is replaced by a pixel check against a reference captured before the change; one SDF dispatch function, loops bounded by uniforms, the secondary ray reuses the reflection `marchTerrain` call. |
| OBJ-04 | Addressed differently: objects are bounded by their own spheres in their own pass, so they are never clipped by the terrain box and `uMaxHeight` stays the terrain's; `render-test.html#objs=tall` (lift 0.5, size 0.4 on the highest texel) checks a round top and a whole shadow in task 3.3. |
| OBJ-05 | Addressed per decisions.md item 2 rather than the optional type: `objects` is required and `[]` in `DEFAULT_SCENE`, and `linkJson` leaves it out while empty, so links and `GOLDEN_PAYLOAD` keep their bytes; the `GOLDEN_SCENE` and `sceneFrom` literal edits are listed; the arbitraries generate objects; P5 sits in serialize.test.ts next to P1; `GOLDEN_OBJECTS_PAYLOAD` pins the key names. |
| OBJ-06 | Addressed: Land and Objects pages in the left rack through the reusable tab mechanism (`SlabPager`, lifted out of `PagedSlab`); the Objects slab spans the Terrain and Sculpt rows of the rack's grid, so it is exactly their height at every tier (309 px at 1280 x 630, 261.2 at 1093 x 551, measured), with a sideways chip tray and per-object controls only with a selection; e2e checks at four sizes with 12 objects and a selection, and in the stacked editor at 700 x 900 and 1280 x 500, all passing (Nov 29). |
| OBJ-07 | Addressed with option A, then changed in the build (Nov 29): `buildSceneUniforms` packs only u, v, lift, size, yaw, kind and material from the scene, and the renderer fills in each base height from the live heights (`seatObjects`, the same `terrainHeightAt` as `pickObject`, edge fade from the new `TERRAIN_EDGE_FADE`) on every scene and height change, because seating them in the shader per pixel cost 2.3 ms a frame; `FinalJob` freezes uniforms and heights together; `#patch&objs=one` checks that a patch under an object moves it. |
| OBJ-08 | Addressed: the engine owns the selection (`subscribeSelection`, `getSelection`, `setSelection`) and the viewport gestures; selection and moving only in object mode; click versus drag thresholds (and a 3 px start, so a click never nudges); right and Alt drags orbit; never in view-only; the grab offset is kept on the horizontal plane through the base (instead of terrain points under the pointer, so an object seen against the sky can be dragged too); `objectEdits.ts` holds the pure recipes; `viewportHint` updated. e2e: a click on an object's projected centre selects it, a drag moves it as one undo step, a click on empty ground clears the selection and an orbit drag keeps it, the phone viewer never selects (Nov 29). |
| OBJ-09 | Addressed: a stale selection never survives a store change (R8.7; as built the selection also follows its object through undo and redo of a delete, and clears when the object at its index is another kind); `deleteObject` for Delete and Backspace, not on repeat; `escapeTarget` sets the Escape order; Duplicate disabled at the cap with a reason; the duplicate offset flips at the bounds. |
| OBJ-10 | Addressed: the shape table gives every kind's dimensions with the lowest point at y = 0 and its bounding sphere; the ring stands upright and the cairn's stones are offset, so turning shows; the Turn slider is hidden for symmetric kinds unless Checker; lift may go to −0.1 and the glossary says so. |
| OBJ-11 | Addressed: at most one secondary ray per eye ray; chrome, gold and glass met by a secondary ray use the environment fallback; the total internal reflection guard; `objSteps`, `objShadowSteps` and `glassSteps` in `Quality` as `uObjSteps`; a `nancheck` final render must report 0 non-finite values. |
| OBJ-12 | Addressed: tasks re-cut so typecheck, tests and the app stay green after each one; each names its test; the view-model types, App mapping, UI lab and panel are one task in that order; render-test gains `objs=` before any screenshot needs it; e2e testids are listed. |
| OBJ-13 | Addressed: the rack lives in `src/ui/Studio.tsx`; one new chunk, `objects.glsl`, at a stated position; `buildSceneUniforms` builds the data and `applySceneUniforms` sets it; `OBJ_MAX` and `OBJ_MATS` are injected defines; `diffStats` is added to `scripts/e2e-image.mjs` in task 3.1, used by the new `scripts/image-diff.mjs` and by the e2e render check. |
| OBJ-14 | Addressed: `ObjectsModel` carries `kinds` and `materials` options built in App.tsx, so the panel imports only scene types and `./types`; the docs task updates structure.md, architecture.md, tech.md, shaders.md (with its `fileMatchPattern`), the property-tests hook and product.md. |
| OBJ-15 | Addressed: an object is picked only when nearer than the terrain hit; R2.6 checks GPU and CPU agreement by clicking the projected centre in e2e, and since the verification round (finding OBJ-V6) against the silhouettes the GPU draws for a sphere, a ring and a cairn; eye-inside objects are culled; a preview-only selection ring through `setBrushCursor`'s `'select'` mode; material parameters on the TypeScript side with a generated swatch and `uObjMat`; the checker is a 3D parity in turned object space. |
| OBJ-16 | Addressed: `DEFAULT_OBJECT` (size 0.08); normalization skips non-records and stops after 12 valid objects; Add drops at the frame-centre hit, raises the base to the water surface, and steps out along a spiral. |
| X2 | Addressed: required field, in `DEFAULT_SCENE`, filled by `normalizeScene`; the literals to update are listed (`GOLDEN_SCENE`, `sceneFrom`). |
| X3 | Addressed: `linkJson` omits `objects` while empty; `encodeScene(DEFAULT_SCENE)` stays the 51-char payload; the 64 and 200 char tests stay; a 12-object length test (≤ 700, 619-627 measured with this key set). |
| X5 | Addressed: the Land and Objects pages with per-tier height budgets and e2e checks at 1280 x 630, 1093 x 551, 1366 x 768 and 1440 x 900 (all passing, the Objects slab exactly the Land page's height); the existing six-size rack checks pass with the switch in the Terrain head; tier wording cites app-shell R2.2; the `src/ui/Studio.tsx` path is fixed. |
| X6 | Addressed: `marchTerrain` and `softShadow` unchanged; a per-ray object pass with named budgets in both quality tables; objects bounded by their own spheres; the stacked worst case (worst objects plus storm, full coverage, dense fog, water on) must hold 33 ms; the final check requires `samples === 32`, not only under 20 s. |
| X7 | Addressed: object hits go through `lightSurface`, the shared shadow terms and the one eye-ray `applyAtmosphere` (which replaced `applyHaze`), so atmosphere's ground fog and haze reach them; the atmosphere spec dropped cloud shadows, so there is no `sunShadow` hook to call yet. |
| X8 | Addressed: the renderer seats objects from the live heights in `setHeightmap` and `updateHeightmap` (and `setScene`), so sculpt frames, rebuilds and terrain-shaping's `setHeightmap` re-seat them with no object-specific code outside the renderer; `buildSceneUniforms(scene)` keeps its signature; picking uses the same live heights through `terrainHeightAt`. |
| X11 | Addressed: `scene.arb.ts` gains wild and plausible objects and the `sceneProblems` object checks in task 1.2. |
| X12 | Addressed: the exact `src/ui/types.ts` diff (`StudioModel.leftPage`, `StudioModel.objects`, the actions), built as written; sliders reuse `onSliderCommit`; `mockData.ts` and `UiLab.tsx` changed in the same task (`#objects`, `#selected`, `#full`). |
| X13 | Addressed: render-test gains `objs=` (none, one, demo, worst, tall or a list of objects) through `normalizeScene` in task 3.1; every check cites an exact URL and a pass mark. |
| X14 | Declined for this spec: the sample gallery is implemented after objects (decisions.md items 1 and 8), so the gallery spec builds its samples with objects then; this spec provides `BENCH_OBJECTS` and `objs=` for its thumbnails, and the per-sample limit (at most 4 objects, at most 1 glass) is left to that spec. |
| X16 | Addressed: tasks.md has "Order and cut lines" (second spec; glass, then traced reflections, are cut first); the docs task updates product.md's scope row and status line. |
| X17 | Addressed: selecting and moving only on the Objects page (an explicit mode); the Orbit tool always orbits (e2e: a drag that starts on an object on the Land page orbits); `escapeTarget` defines the Escape order in shortcuts.ts with tests (the link fallback, the render, the selection, as R9.2; decisions.md item 7's "render first" holds whenever no link fallback is open); Delete acts only with a selection. |
| X18 | Addressed: the plain program compiles no object code, so the first lit frame does not move; no new call site of `shadeSurface`, `lightSurface`, `skyColor`, `cloudLayer` or `marchTerrain`; `#compile` records all four programs before and after, in renderer/design.md. |
| X19 | Addressed: P5 is the global id, in serialize.test.ts, registered in tech.md's P table; test counts are written as "every test file"; `src/objects` is added to shaders.md's `fileMatchPattern` and the property-tests hook. |
| X21 | Addressed: preset pick and Randomize keep objects (`withTerrainPreset`, new `withTerrainSeed`), with tests and updated hints; opening a sample replaces everything (the gallery spec's rule). |

## Build notes (Nov 29, tasks 1.1-5.1)

Built by Claude Code from this spec while Kiro's monthly limit was spent, following the spec, the steering and the hooks as Kiro would. Where the build differs from the plan above, the plan has been rewritten to match, and tasks.md says what was built. In short:

- **One object query, not four object functions.** The planned `traceObjects`, `objectShadow`, `objectNormal` and `glassInterior` each inlined the six-kind distance function. The first draft compiled for 18-24 s per objects program. All object rays now go through one `objectQuery` call in a lean query loop, and normals come from four more turns of the march at a hit. The five cheap kinds are selected without a branch. Compile time is down to 5.3-6.5 s (Renderer, "Compile time is the design constraint").
- **Glass's far side is traced back from beyond the object** rather than marched inside it, so it reuses the same query. It is exact for the convex kinds; through the ring's hole and between the cairn's stones the light is bent once in and once out.
- **Base heights come from the CPU** (`seatObjects`, on every scene and height change) instead of per-pixel arrays in the shader. That saved 2.3 ms a frame, with the same frozen-with-the-render behaviour (OBJ-07, X8 above).
- **Surfaces seen in a reflection or through glass get no object shadow** (they keep the terrain's shadow in the final render, and the preview never shadowed them). Directly seen surfaces, the lake bed and the water surface do get object shadows. The water surface uses a real shadow query, not a round proxy.
- **Look-dev** retuned Gold (a warm body under less mirror) and darkened and hazed the environment fallback below the horizon, so light trapped in glass never shows a flat block of colour. The `demo` bench set now stands in a row along the near shore, where every kind is in view.
- **A finding for the gallery and the e2e work:** the two objects programs compile in the background after every first frame, about 12 s of compiler time. A page loaded in the same browser while that runs waits for it: a reload within seconds of a first visit drew its first frame after 4.5 s. The judge path is not affected (the default render 2 s after load took 4.44-4.59 s against 4.36-4.47 s before).

Spec drift fixed in the same pass: R4.3 and this design name `applyAtmosphere`, which replaced `applyHaze` and `fogSky` in the atmosphere build. Not done here: the interface, selection and dragging (tasks 6.x), the in-app checks and docs (7.x), and the README feature list. `node scripts/readme-features.mjs` would now list Primitive objects as built because tasks are ticked, so it waits for task 7.2.

## Build notes (Nov 29, tasks 6.1-7.2)

Built by Claude Code from this spec, the steering and the hooks, as for tasks 1.1-5.1. The App and Interface sections above say what was built where it differs from the plan. In short:

- **The switch is the atmosphere's, lifted out.** `SlabPager` is `PagedSlab`'s switch as its own component; `PagedSlab` draws it unchanged, and the left rack draws it in the head of whichever page shows (`focusCarry` keeps the keyboard focus on it across the change).
- **The rack is a grid.** Every slab stays in it and the page that is not showing is only hidden, so the Objects slab is exactly the Land page's height by construction and nothing below it moves. The existing layout checks (six rack sizes, 1280 x 630, 700 x 900) pass unchanged; one atmosphere check that counted every tab on the page was scoped to the Sky & light slab.
- **The count is the Objects head's title.** Title, count and switch do not fit a 244 px head, so the amber counter stands in the title's place and "Objects" is the heading's screen-reader text.
- **The selection follows its object** through undo and redo instead of only clearing past the end, and the engine closes the undo group whenever the selection changes.
- **The engine follows the page in a layout effect.** A `requestAnimationFrame` must still separate a scripted click on the switch from a scripted Add (React commits a click's update in a microtask), which task 6.2's smoke command now does; no person can click that fast.
- **`objectsPending()` describes the last frame drawn,** so right after an edit it reads false until a frame without the objects has been drawn; e2e waits for a new frame first (`objectsShown`).
- **Dragging at a grazing view is sensitive in depth** (the default camera is tilted 7°): the grabbed point stays under the pointer, as R8.2 asks, so a 25 px move down the screen carried a sphere across a third of the tile in e2e. Recorded as an open point for the builder, not changed.

The background compile of the two objects programs after every first frame is kept as R5.5 asks: with it, an object added in the studio showed in the same frame as soon as the programs had compiled (the e2e Add check: 4 ms), and an objects link on a second load showed its objects 76 ms after the first frame.

## Verification round (Nov 29)

Two independent verifiers checked the build (correctness, and look and performance). Each finding was reproduced before it was fixed; the fixes are task 8.1, and the sections above describe what is built now.

| Finding | Reproduced | Response |
| --- | --- | --- |
| OBJ-V1 an objects program that fails to compile redraws the preview at 60 fps for ever | Yes: `#error` injected after `#define OBJECTS 1`, 59.9 idle frames a second and `objectsPending()` stuck true | Fixed in `renderPreview`: a failed objects preview program is never pending, so the frame without objects is final. After: 0 idle frames, not pending, the render falls back with 32 samples. e2e check with the same injection |
| OBJ-V2 an object drag or Size, Lift or Turn gesture paused for over 800 ms became two undo steps (R8.2, R7.6) | Yes: a drag paused 1.2 s undid to its middle; Size 0.1, 0.166, pause, 0.298 undid to 0.166 | Fixed in the store: `UpdateOptions.gesture` merges a gesture's updates however long it pauses, until `endCoalesce()`; the object drag and every slider and the sun use it (the sun, Haze, Air and Level sliders had the same fault before this spec). Store test with fake timers; e2e drag and slider each held 1.2 s |
| OBJ-V3 a drag survived Delete, Escape and a pasted link; Delete mid-drag moved another object | Yes: after Delete the cube took the deleted sphere's drag; after Escape one Ctrl+Z did not restore the start | Fixed in the engine: `setSelection` ends a drag whose object loses the selection, and `onStore` ends one whose object anything else changed (`last`). e2e: Delete and Escape mid-drag |
| OBJ-V4 Shift+Delete and Shift+Backspace deleted an object | Yes | Fixed: Shift is a modifier like the others (`shortcutFor`); the appLogic test loops over Shift too; R9.1 names the modifiers |
| OBJ-V5 shaders.md still named `shadeGround` | Yes | Fixed: the fog rule names `shadeSurface` |
| OBJ-V6 the e2e pick check could not see a shader-side disagreement | Yes: both sides of it were the CPU | Added the verifier's method as an e2e check: each object's silhouette from two matte finishes, a click inside it selects, one 10 px outside clears, for a sphere, a ring (its projected centre falls in its hole, as predicted) and a cairn; the projected-centre check stays |
| LOOK-1 on a cold cache Render with objects showed a black viewport and "0% 0.0 s" for 8-9 s, and the wait used up the sample budget | Confirmed in the code (`FinalJob.step` returned before reporting while `finalProgram()` was null, and the clock ran on) and in the verifier's screenshots; checked after the fix by holding the compile back, and on fresh profiles | Fixed: the `'preparing'` stage with the clock running over the frozen preview's frame rect; the budget clock starts with the program; and while objects are wanted (the scene has them, or the Objects page has been opened) the two objects programs compile together, so the objects final program is ready about 5 s sooner. Starting all three lazy programs at once was tried first and slowed the judge path's render (5.5-11.8 s against 4.2-4.4 s), so a scene without objects keeps the old order. Unit test (8 s compile: no samples lost) and e2e check |
| LOOK-2 an added object stayed invisible for about 6.5 s on a cold cache with no message | Confirmed in the code (nothing read `objectsPending()` for the user) and in the verifier's screenshot; checked after the fix by holding the compile back, and on fresh profiles | Fixed: the viewport badge says "Preparing objects…" while the preview lacks them, and opening the Objects page starts both objects programs (`prepareObjects`). Measured on fresh profiles (Objects opened 1 s after ready, Add at once): the sphere shows 7.4-7.5 s after Add (6.4-6.5 s in the verifier's run, when the objects preview compiled alone), and a Render pressed then waits 0.6-0.9 s instead of about 6 s, because the objects final program compiled alongside |
| LOOK-3 a glass ball's water reflection showed only a cloudless patch and a stray highlight, alone in dense fog | Yes (classic scene, glass only against stone only) | Fixed: the ball-lens fallback and the spread highlight in `shadeSurface`; re-checked against the stone ball and in the foggy classic scene |
| PERF-1 the worst case fell below 30 fps at the 1.15 M pixel preview cap (large or high-DPI windows) | Yes: `#bench&objs=worst&scale=1` 36.6 ms | Fixed: a 0.75 M cap while the objects program draws: 25.5 ms. R5.1 names the case |
| A11Y-1 the keyboard focus fell back to the page after Delete and after Escape | Yes | Fixed in `ObjectsPanel` (focus to the chip in the deleted object's place, or the first Add socket); R9.4; e2e check |
| LOOK-4 the selection ring lay on the terrain, as streaks on ridges and below lifted objects | Yes | Fixed: the ring lies on the plane through the base and is hidden by what stands in front; looked at on a ridge, under a lifted sphere and on high water |
