# Design: Primitive objects

## Overview

Objects are plain JSON in a new required `Scene.objects` array (at most 12). The scene model follows the rule every parity spec shares (decisions.md item 2): the field is always present in memory and in `DEFAULT_SCENE` (as `[]`), `normalizeScene` fills it for old links, and `linkJson` in `src/scene/serialize.ts` (added by the atmosphere spec for `sky.atmosphere`) leaves it out of the link while it is empty, so every existing link keeps its bytes.

A new pure folder, `src/objects/`, holds the shape table, the CPU copy of the shader's signed distance functions (SDFs), object picking, the object material table and the placement rules. The renderer draws objects in its one scene shader, in a second compile of the same source with `#define OBJECTS 1`; scenes without objects keep using today's program (`#define OBJECTS 0`), so the first lit frame, the frame time and the pixels of every existing scene stay as they are. In the objects program each ray is tested once against every object's bounding sphere (per-ray culling, decisions.md item 6), the few candidates are sphere-traced in their own short pass next to the unchanged `marchTerrain`, and the hit is shaded in the existing two-slot `uSlots` loop through a surface-kind int. Chrome, gold and glass spend the one secondary ray that today serves the water reflection; anything further falls back to a cheap environment colour.

Object base heights are never packed on the CPU: the shader reads the terrain under each object from the heightmap texture once per pixel, so objects ride along with every sculpt frame, rebuild and terrain-shape change, and a final render freezes them with the heightmap it copies. In the studio the left rack gets two pages, Land (today's Terrain and Sculpt slabs) and Objects, through the rack tab mechanism the atmosphere spec introduced. Objects can be selected and dragged only while the Objects page is active (decisions.md item 7); the engine owns the selection.

## Order, scope and cut lines

- Second of the four parity specs (decisions.md item 1). It reuses atmosphere's `linkJson`, its render-test hash options (`cover`, `cloudh`, `fog`, `fogh`, `atm`) and its rack tab mechanism, and lands before the sample gallery, which then builds samples with objects (decisions.md item 8).
- The PRD's "spheres and stacked stones" come first. The tasks put geometry and the matte finishes before the traced chrome and gold reflections, and glass refraction last, so a feature freeze (Dec 1, end of day) can cut glass first, then traced reflections, and still ship a whole feature: until their tasks land, chrome, gold and glass are drawn with the environment fallback.
- Not in scope: object import, booleans, scaling along one axis, snapping, object groups, animation.

## Interplay with the other parity specs

- Atmosphere (implemented first, in progress in the working tree on Nov 28): `Scene.sky.atmosphere` is required and `linkJson` leaves it out at `DEFAULT_ATMOSPHERE`; objects extends the same function. `applyHaze` now calls `applyAtmosphere` and the sky lookup is followed by `fogSky`, both of which objects reuse. Its render-test options combine with `objs=`. Its "Sun | Air" switch is the rack tab mechanism this spec reuses (decisions.md item 4).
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
  HM["live heightmap<br/>setHeightmap / updateHeightmap"] --> FS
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

Starting values (linear RGB; the renderer tasks tune them by look-dev, and `materials.test.ts` asserts ranges rather than exact numbers):

| Id | Label | albedo | spec, gloss | mirror | tint | other |
| --- | --- | --- | --- | --- | --- | --- |
| `mirrorChrome` | Chrome | 0.03, 0.03, 0.035 | 1.0, 320 | 0.9 | 0.95, 0.96, 0.98 | |
| `clearGlass` | Glass | 0, 0, 0 | 1.0, 400 | 0.04 | 0.90, 0.97, 0.95 | glass, ior 1.5 |
| `gold` | Gold | 0.06, 0.04, 0.01 | 1.0, 160 | 0.8 | 1.0, 0.76, 0.33 | |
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
- `demo`: one object of each kind, each in a different material, size 0.06 to 0.12, spread across the default frame.
- `worst`: 12 objects at size 0.4: four Chrome, four Glass, two Gold, one Checker and one Polished stone, spread so that all twelve project inside the default 1280 x 720 frame (checked with a screenshot in the renderer task). This is review finding OBJ-02's worst case.
- `tall`: one Polished stone sphere of size 0.4 and lift 0.5 on the default terrain's highest texel, uv (0.619, 0.541) at world y 0.42 (found with `shots/objects-spec/peak.ts`), so it rises far above the terrain box (review finding OBJ-04).

`index.ts` re-exports the public names.

## Renderer

### One source, two programs per mode

`sceneFragmentSource(q: Quality, objects = false)` assembles the same chunks for both and differs only in `#define OBJECTS 0|1`. Order: `common.glsl`, `sky.glsl`, `terrain.glsl`, `material.glsl`, **`objects.glsl`** (new; needs `terrainH` from terrain.glsl and `Surface` from material.glsl), `shade.glsl`, `main.glsl`. Every line of objects.glsl and every object branch in shade.glsl sits inside `#if OBJECTS`, so the plain program compiles to today's shader.

The renderer holds four scene programs: plain preview (compiled at start-up, blocking, as today), plain final, objects preview and objects final. After the first preview frame it starts the other three with `KHR_parallel_shader_compile`, as it already does for the final program; without the extension it compiles an objects program, blocking, the first time a scene with objects needs it. A scene's preview and final always use the same `OBJECTS` value, so they cannot drift (shaders.md, decisions.md item 6).

`header(q, objects)` gains, next to `HEIGHT_SCALE` and `HMAP_SIZE`:

```ts
`#define OBJECTS ${objects ? 1 : 0}`,
`#define OBJ_MAX ${OBJECT_COUNT_MAX}`,
`#define OBJ_MATS ${OBJECT_MATERIAL_IDS.length}`,
`#define EDGE_FADE ${f(TERRAIN_EDGE_FADE)}`, // replaces `const float EDGE_FADE` in terrain.glsl
```

### `objects.glsl`

```glsl
#if OBJECTS
uniform int uObjCount;              // 0..OBJ_MAX
uniform vec4 uObj[OBJ_MAX * 3];     // per object i: [3i] x, z, lift, size; [3i+1] kind, material, cos yaw, sin yaw;
                                    //               [3i+2] bound centre y, bound radius (world units), 0, 0
uniform vec4 uObjMat[OBJ_MATS * 4]; // per material m: [4m] albedo, spec; [4m+1] albedo2, gloss;
                                    //                 [4m+2] tint, mirror; [4m+3] glass, ior, checker, 0
uniform ivec4 uObjSteps;            // x: object trace, y: object shadow, z: glass interior

const float OBJ_HIT = 0.0006;       // hit threshold, grown with distance as (1 + t)

vec3 gObjOrigin[OBJ_MAX];           // set once per pixel by seatObjects()
vec4 gObjBound[OBJ_MAX];            // world bounding sphere: centre, radius
vec2 gObjSpan[OBJ_MAX];             // per-candidate [tIn, tOut] of the latest cullObjects()

void seatObjects();                                   // origin y = terrainH(x, z) + lift: one texture read per object per pixel
float sdfObject(int i, vec3 p);                       // the one SDF dispatch: turn, then switch on kind
uint cullObjects(vec3 ro, vec3 rd, float tMax, out vec2 span); // analytic ray-sphere per object; bit i set when it can be hit
                                                      // before tMax; skips an object whose surface contains ro
float traceObjects(vec3 ro, vec3 rd, float tMax, int steps, out int hit); // sphere trace of the candidates, each only inside
                                                      // its own span; returns t or -1, hit = object index
float objectShadow(vec3 p, vec3 l, int steps, float k); // soft shadow from the candidates along l; glass at half strength
vec3 objectNormal(int i, vec3 p);                     // 4-tap tetrahedral gradient of sdfObject(i, .)
Surface objectSurface(int i, vec3 p, vec3 n);         // albedo (checker parity), spec, gloss
vec3 objectEnv(vec3 d);                               // environment fallback: sky gradient and glow along d,
                                                      // darkened horizon colour below it; no clouds, no disc, no march
float glassInterior(int i, vec3 p, vec3 d, int steps, out vec3 pOut); // march inside on -sdfObject; returns the path length
#endif
```

Every loop is bounded by a uniform (`uObjCount`, `uObjSteps`) and breaks early, so D3D cannot unroll it (shaders.md). With `uObjCount == 0` every function returns at once. Normalization and `refract` are guarded the way shade.glsl already guards them (`dot(t, t) > 0.0`), and divisions are clamped, so every pixel stays finite.

### `shade.glsl` and `renderScene`

`shadeGround(p, rd, dist, bool onTerrain, bool full, out n)` becomes `shadeSurface(vec3 p, vec3 rd, float dist, int surf, bool full, bool envMirror, out vec3 n)` in both programs, with the surface kinds declared at the top of shade.glsl for both: `const int SURF_TERRAIN = -1; const int SURF_PLANE = -2;` (an index of 0 or more is an object). For `SURF_TERRAIN` and `SURF_PLANE` it does exactly what shadeGround does. For an object (`#if OBJECTS`) it takes `objectNormal` and `objectSurface`, multiplies `softShadow` by `objectShadow` (same `full || FINAL == 1` rule and budgets as terrain), lights with `lightSurface` (ao 1), and, when `envMirror` is set, mixes in `objectEnv(reflect(rd, n)) * tint` by the Schlick reflectance for mirror materials and the glass look of R3.3 without the traced part. Terrain points also multiply their shadow by `objectShadow`, so objects shadow the land.

`renderScene` in the objects program:

1. `seatObjects()` once at the top.
2. Primary: `marchTerrain` as today (unchanged). Then `traceObjects(ro, rd, ground or far, uObjSteps.x, hit0)`. The nearer of terrain, ground plane and object becomes the primary solid at slot 0 with its surface kind; the water tests that used the ground distance now use the solid's distance, so an object above the water hides it and one below it is seen through it like the lake bed. `groundT` (the brush and selection ring) stays the terrain or plane distance, and is −1 where an object is in front, so a ring never paints over an object.
3. Secondary, at most one per eye ray, through the existing reflection `marchTerrain` call (re-targeted, not a new call) and a second `traceObjects`: the water reflection as today when the eye ray reaches the water first; otherwise, once the chrome and gold task lands, the mirror ray of a Chrome or Gold primary hit (`objectNormal` before the loop), and once the glass task lands, the exit ray of a Glass primary hit (`glassInterior`, `objectNormal` at the exit, `refract` with the total-internal-reflection guard of R3.4). A secondary ray that goes down meets the ground plane or the water with a flat, cheap water look (`waterBody` plus `objectEnv` along the mirror direction).
4. The two-slot `uSlots` loop shades slot 0 and slot 1 through the one `shadeSurface` call; slot 1 and any object seen through the water always pass `envMirror = true` (R3.5).
5. Composition: a traced mirror hit mixes the reflected radiance (slot 1 or the one sky lookup, hazed along the secondary ray) into slot 0 by the Schlick reflectance times `tint`; a traced glass hit adds the transmitted radiance times `tint` to the specular part. Then `applyHaze(col, ro, rd, t)` as for terrain; atmosphere made `applyHaze` call `applyAtmosphere`, so objects get the ground fog and the haze with no object code (X7). Atmosphere's `fogSky` after the one sky lookup takes the secondary ray's origin when the sky is seen along a secondary ray (today `onWater ? pw : ro`). The water surface shadow `wShadow` is multiplied by `objectShadow`.

Call sites the D3D compiler inlines in the objects program (the plain program has none of these): `seatObjects` 1; `traceObjects` 2 (primary, secondary); `objectShadow` 2 (in `shadeSurface`, `wShadow`); `objectNormal` 3 (in `shadeSurface`, before the secondary ray, at the glass exit); `objectSurface` 1; `glassInterior` 1; `objectEnv` 3 (in `shadeSurface`, glass reflection, the downward secondary). No new call site of `shadeSurface`, `lightSurface`, `skyColor`, `cloudLayer` or `marchTerrain` (X18). `marchTerrain` and `softShadow` themselves are unchanged, and so is the terrain box (`uMaxHeight`): objects are bounded by their own spheres, so ones above the peaks or past the tile edge are drawn whole (R4.6).

### Uniforms (`src/render/uniforms.ts`, new `src/render/objectUniforms.ts`)

`buildSceneUniforms(scene)` stays a pure function of the scene (no heightmap, review finding OBJ-07 option A). `SceneUniforms` gains:

```ts
objCount: number;      // scene.objects.length
obj: Float32Array;     // OBJECT_COUNT_MAX * 12, from packObjects(scene.objects); unused slots are 0
objMat: Float32Array;  // OBJECT_MATERIAL_IDS.length * 16, the constant OBJECT_MATERIAL_DATA
```

`packObjects(objects)` writes the layout of `uObj` above: x = 2u − 1, z = 2v − 1, the kind and material as their index in `OBJECT_KINDS` / `OBJECT_MATERIAL_IDS`, cos and sin of yaw, and `OBJECT_SHAPES[kind].bound` times size. `applySceneUniforms` sets `uObjCount`, `uObj` and `uObjMat`; the plain programs have no such uniforms, and WebGL ignores a call with a null location. `FinalJob` keeps receiving `this.uniforms`, so the objects are frozen with everything else (R4.9).

Uniform budget: the scene shader declared 55 uniform vectors before atmosphere's `uGroundFog` (counted in the assembled source on Nov 28, every scalar and vector counted as one, an upper bound); the objects program adds 36 + 24 + 2 = 62, about 118 in all, under the 224 WebGL2 guarantees. `render.test.ts` counts them in `sceneFragmentSource(q, true)` (Vitest resolves the `?raw` imports; checked on Nov 28).

### Quality (`src/render/shaders.ts`)

`Quality` gains `objSteps`, `objShadowSteps` and `glassSteps`, side by side in both tables and set as `uObjSteps` in `setupSceneProgram`. Starting values, then tuned on the integrated GPU and recorded in `.kiro/specs/renderer/design.md` (shaders.md):

| Field | `PREVIEW_QUALITY` | `FINAL_QUALITY` |
| --- | --- | --- |
| `objSteps` | 48 | 128 |
| `objShadowSteps` | 16 | 48 |
| `glassSteps` | 24 | 64 |

### `CairnRenderer` (`src/render/renderer.ts`) and `FinalJob`

- `Gpu` gains `previewObjects`, `previewObjectsPending`, `finalObjects` and `finalObjectsPending`, next to `final` and `finalPending`; `startFinalCompile()` becomes `startSceneCompile(q, objects)`, and `finalProgram(gpu)` becomes `sceneProgram(gpu, q, objects)` (non-blocking with the parallel extension, null while compiling). `deleteGpu` and context loss and restore handle all four.
- `setScene` keeps the object count. `renderPreview` draws with the objects preview program when the scene has objects and that program is linked, otherwise with the plain one (each program tracks its own uniforms version).
- `objectsPending(): boolean`: the scene has objects but the latest preview frame was drawn without them. `pollObjects(): boolean`: true once, when the objects preview program has just become ready while objects are pending (non-blocking); the engine then redraws.
- `startFinalRender` picks the final program by the frozen scene's object count; `FinalJob` already waits for a program that is still compiling (`finalProgram()` returning null).
- `setBrushCursor` also takes `mode: 'select'` (a cool cyan ring, `BRUSH_COLORS` gains it) for the selection ring. The ring is drawn under `#if !FINAL` in main.glsl, as the brush is, so it never reaches a render (R8.8). No shader change.
- `FinalRenderOptions.checkFinite?: boolean` and `FinalJobOptions.checkFinite`: when set (render-test only), `FinalJob.complete()` reads the float accumulation target back once and `RenderResult.nonFinite` reports how many values are not finite (R4.10).

### `render-test.html` options (`src/render/renderTest.ts`, X13)

- `objs=none|one|demo|worst|tall` (from `BENCH_OBJECTS`), or a list `objs=kind,u,v,size,lift,yaw,material;...`, passed through `normalizeScene` like the atmosphere options. Stats gain `objects` and `objectsReadyMs`; with objects, the page waits until `objectsPending()` is false before `#bench`, `#final`, `#patch` and its screenshot.
- `compile` times all four programs: `compile_preview_ms`, `compile_final_ms`, `compile_preview_objects_ms`, `compile_final_objects_ms`.
- `nancheck`: with `final`, passes `checkFinite` and reports `nonFinite`.
- `#patch&objs=one` also reports `objectMovedPx`: the pixels inside the object's projected box that change when the patch under it is uploaded (> 0), next to the existing `patchVsFullDiffBytes` (must stay 0).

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

`withTerrainSeed(s, seed)` takes over the inline Randomize recipe from App.tsx (`terrain: { seed, preset, strokes: [] }`, everything else kept). `withTerrainPreset` already keeps `objects`. Tests pin both. The Randomize hint becomes "Randomize: roll a new seed for the current preset. Clears sculpting; objects stay. Undo brings it back." and the preset hint's default note becomes "Starts afresh at this seed; objects stay."

### `src/app/engine.ts`

- `setObjectMode(on: boolean)`: App passes `leftPage === 'objects' && !narrow`. While off, the viewport never selects or moves objects; turning it off clears the selection.
- Selection, the same pattern as status and frame: `subscribeSelection`, `getSelection(): number | null`, `setSelection(i | null)`. `onStore` clears it when it points at or past the end of `objects` (R8.7). While object mode is on, `updateBrushCursor` produces the selection ring instead of the brush: `{ u, v, radius: the bound radius in texels, mode: 'select' }` for the selected object (recomputed when the selection, the object or the heightmap changes), or null; with object mode off it is the brush logic of today.
- `addObject(kind)`: casts the ray through the centre of the 1280 x 720 frame (the camera's forward vector, `cameraBasis(scene.camera).forward`), takes `pickTerrain` on the live heightmap or (0.5, 0.5), applies `dropSpot` and `liftToWater` (when the water is on and the base is below it), then `updateScene(withObjectAdded(...))` and selects the new index.
- `onPointerDown`, when object mode is on, the view is not view-only, button 0, no Alt and one pointer: one `screenRay` (with `getFrameFit().fovScale`, as for the brush), `pickObject` and `pickTerrain` on the live heights. If an object is hit nearer than the terrain, select it and start an object drag: remember the plane y = origin y at grab, the grab point on it, and the start (u, v). Otherwise orbit as today and remember the press position and time.
- `onPointerMove` during an object drag: intersect the pointer ray with the grab plane (skip rays parallel to or pointing away from it), set u and v = start + (point − grab) / 2 on the 0.001 grid and clamped, and `updateScene(withObjectChanged(...), { coalesceKey: 'object-move' })`. The shader re-seats the object on the terrain at every position.
- `onPointerUp`: `endCoalesce()` after an object drag; a click (within 4 px and 300 ms) in object mode that hit no object clears the selection.
- `frame()`: `if (this.renderer.pollObjects()) this.dirty = true`.
- Test hooks: `objectCentres(): Vec3[]` (bound centres from `objectOrigin` and `objectBound` on the live heights) and `objectsPending()`.

### `src/app/App.tsx`

- State `leftPage` (`'land'` by default). `engine.setTool(narrow || leftPage === 'objects' ? 'orbit' : tool)`, `engine.setObjectMode(!narrow && leftPage === 'objects')`, and `useSyncExternalStore(engine.subscribeSelection, engine.getSelection, engine.getSelection)`.
- `OBJECT_KIND_OPTIONS` and `OBJECT_MATERIAL_OPTIONS` built once from `OBJECT_SHAPES` and `OBJECT_MATERIALS`, like `MATERIAL_OPTIONS` (review finding OBJ-14).
- Actions: `onLeftPage` (sets the page, `endCoalesce()`), `onAddObject` (`engine.addObject`), `onSelectObject` (`engine.setSelection`), `onDuplicateObject` and `onDeleteObject` on the current selection through the recipes, then `engine.setSelection` (the copy, or null), `onObjectMaterial` (one step), `onObjectSize`, `onObjectLift` and `onObjectTurn` with coalesce keys `'object-size'`, `'object-lift'`, `'object-turn'`; the sliders' gesture end reuses `onSliderCommit` (`endCoalesce`, X12), and a change of selection also calls `endCoalesce()`.
- `onRandomize` uses `withTerrainSeed`.

### `src/app/shortcuts.ts`

- `ShortcutAction` gains `{ kind: 'deleteObject' }` for `Delete` and `Backspace`: editing mode only, no modifiers, not on key repeat. `ShortcutHandlers` gains `deleteObject()`; App's handler acts only with the Objects page active and an object selected. `keyBelongsToFocus` already keeps the keys for text fields.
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

`src/ui/lab/mockData.ts` `mockModel()` gains `leftPage: 'land'` and an `objects` model with three literal objects and literal options (the lab stays self-contained, as its header says), and `src/ui/lab/UiLab.tsx` gains no-op actions and a control to show the Objects page with and without a selection, in the same task.

### The left rack's pages

The atmosphere spec added a reusable way to switch a slab between pages (its "Sun | Air" switch, atmosphere task 5.2; decisions.md item 4). The Land | Objects switch is the same control, placed in the head of the left rack's first slab: the Terrain slab's `aside` (where the preset name was; the name stays on the selected tile and in the top bar; `TerrainPanel` gains a `pageSwitch?: ReactNode` prop shown there) on the Land page, the Objects slab's head on the Objects page, so it never moves. If that control lives only inside `SkyPanel.tsx` when this work starts, the UI task first moves it unchanged into `src/ui/controls.tsx` (as `SlabTabs`: `tabs: { id, label, testId, hint }[]`, `value`, `onChange`, a radio group with arrow keys) and makes SkyPanel use it, with the atmosphere checks still passing.

`DesktopStudio` (in `src/ui/Studio.tsx`) renders `TerrainPanel` and `SculptPanel` on Land and `ObjectsPanel` on Objects, then `MaterialPanel` and `WaterPanel` on both. `PhoneStudio` is unchanged (R6.4). `viewportHint` gains the Objects-page line: "Viewport: click an object to select it, drag it to move it. Drag elsewhere to orbit, scroll to zoom."

### `src/ui/ObjectsPanel.tsx`

A memoized presentational slab (title "Objects", count "n / 12" in the head) holding, top to bottom:

1. Add sockets, one per kind (`SocketButton`, testid `object-add-<kind>`, hint "Add a <label> where the frame's centre meets the land"). At the cap they are disabled and the head reads "12 of 12 objects placed" (`SocketButton` gains `disabled`).
2. The chip row: one chip per object (kind icon over a dot of its material swatch), `object-chip-<i>`, a radio group (`onRadioGroupKeyDown`), scrolling sideways inside the row when it overflows; while something is selected it ends with Duplicate and Delete gel buttons (`object-duplicate`, `object-delete`).
3. While an object is selected: the six material spheres (`object-material-<id>`, the same sphere tiles as `MaterialPanel`), then Size, Lift and Turn sliders (`object-size`, `object-lift`, `object-turn`; Turn hidden per R6.6). Size reads as a share of the tile width, Lift as signed world height, Turn in degrees. With nothing selected, one hint line: "Add an object, or click one in the viewport to edit it."

New icons in `src/ui/icons.tsx` (drawn for Cairn, geometric, 20 x 20 like the others): `objects`, `sphere`, `cube`, `cylinder`, `cone`, `ring`, `cairn`, `duplicate`, `remove`. Styles go in `src/ui/styles/studio.css` with the same height tiers as the Sculpt slab.

Height budget: the Objects slab gets exactly the height the Terrain and Sculpt slabs take at the same window size (309 px at 1280 x 630 and 262 px at 1093 x 551, measured in the review), so the rack never grows. A rough fit at 1280 x 630 with a selection: head 24, sockets 48, chips 26, material spheres 30, three sliders 117, gaps about 40, so about 285 px. The short tiers (620, 600 and 551 px) drop the socket captions and use the compact slider rows, as the Sculpt slab does. The e2e layout checks are the gate, not these estimates.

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
- The objects program not linked yet: the preview draws the scene without objects and redraws once it is ready; a final render waits for its program like today. A compile or link failure of an objects program is logged with `console.error` and the info log (shaders.md) and the app keeps drawing with the plain program.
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
| Packing and uniform budget | `src/render/render.test.ts` | `packObjects` layout and finite values for every kind, material and boundary value; the finite-uniforms property with objects; the objects program declares at most 224 uniform vectors |
| Object edits | `src/app/objectEdits.test.ts` | add, remove, duplicate and change, cap and bad-index no-ops returning the same scene; changes land on the grid; one undo entry per coalesced gesture through the store |
| Terrain changes keep objects | `src/app/appLogic.test.ts` | `withTerrainPreset` and `withTerrainSeed` keep `objects` |
| Shortcuts | `src/app/appLogic.test.ts` | `Delete` and `Backspace` → `deleteObject` only when editing and not repeated; `escapeTarget` order |
| Shader compiles and looks right | `npm run smoke -- --page "render-test.html#objs=demo" --out shots/objects/demo.png` and the other URLs in the tasks | no console errors; screenshot opened and checked |
| Plain program unchanged | `node scripts/image-diff.mjs shots/objects/before-default.png shots/objects/after-default.png` | max channel difference at most 1 (of 255) for the preview and a small final render of the default scene |
| In the app | `npm run e2e` | the object checks listed in task 7.1, the layout checks at four sizes and the stacked editor, and every existing check |

## Budgets and how they are measured

Measured on the dev machine's AMD Radeon integrated GPU, in the same session before and after each shader task, and recorded in `.kiro/specs/renderer/design.md` and tech.md's budgets table (decisions.md item 6).

| Budget | Check | Pass |
| --- | --- | --- |
| Preview, worst case | `render-test.html#bench&objs=worst`, and with `&sky=storm&cover=1&fog=1&fogh=0.5` | ≤ 33 ms per frame at 1440 x 900, scale 0.75 |
| Preview, demo | `render-test.html#bench&objs=demo` | ≤ 16 ms per frame |
| Preview, no objects | `render-test.html#bench` | within run-to-run noise of the number before the change |
| Orbit in the app | e2e orbit check on the worst-case link | ≥ 30 fps |
| Final render | `render-test.html#final&w=1280&h=720&objs=worst&nancheck` | `samples` 32, `elapsedMs` < 20 000 (target < 10 000), `nonFinite` 0 |
| Compile | `render-test.html#compile` | plain programs within noise of before; objects programs recorded |
| First lit frame | built app, warm cache; fresh profile recorded | ≤ 3 s, unchanged for scenes without objects |
| Objects shown | e2e, second load of an objects link | `objectsPending()` false within 3 s of `ready` |
| Picking | `src/objects/sdf.test.ts` | < 0.5 ms for 12 objects |
| Bundle, network | `npm run build`; e2e request log | < 400 kB JS gzipped; no external requests |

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
| OBJ-03 | Addressed with the verifier's alternative: scenes without objects keep today's program (`#define OBJECTS 0`), so first lit frame and compile time do not move; the objects programs compile in the background; all four compile times are recorded; the "zero overhead" claim is replaced by a pixel check against a reference captured before the change; one SDF dispatch function, loops bounded by uniforms, the secondary ray reuses the reflection `marchTerrain` call. |
| OBJ-04 | Addressed differently: objects are bounded by their own spheres in their own pass, so they are never clipped by the terrain box and `uMaxHeight` stays the terrain's; `render-test.html#objs=tall` (lift 0.5, size 0.4 on the highest texel) checks a round top and a whole shadow in task 3.3. |
| OBJ-05 | Addressed per decisions.md item 2 rather than the optional type: `objects` is required and `[]` in `DEFAULT_SCENE`, and `linkJson` leaves it out while empty, so links and `GOLDEN_PAYLOAD` keep their bytes; the `GOLDEN_SCENE` and `sceneFrom` literal edits are listed; the arbitraries generate objects; P5 sits in serialize.test.ts next to P1; `GOLDEN_OBJECTS_PAYLOAD` pins the key names. |
| OBJ-06 | Addressed: Land and Objects pages in the left rack through the reusable tab mechanism; the Objects slab takes exactly the Terrain plus Sculpt height (309 px at 1280 x 630, 262 at 1093 x 551) with a sideways chip row and per-object controls only with a selection; e2e checks at four sizes with 12 objects and a selection; R6.3 restated for the stacked editor where the slab really lands. |
| OBJ-07 | Addressed with option A: the CPU packs only u, v, lift, size, yaw, kind and material from the scene; the shader seats each object on `terrainH` once per pixel; `pickObject` mirrors it with `terrainHeightAt` (edge fade from the new `TERRAIN_EDGE_FADE`); `FinalJob` freezes uniforms and heights together; `#patch&objs=one` checks that a patch under an object moves it. |
| OBJ-08 | Addressed: the engine owns the selection (`subscribeSelection`, `getSelection`, `setSelection`) and the viewport gestures; selection and moving only in object mode; click versus drag thresholds; right and Alt drags orbit; never in view-only; the grab offset is kept on the horizontal plane through the base (instead of terrain points under the pointer, so an object seen against the sky can be dragged too); `objectEdits.ts` holds the pure recipes; `viewportHint` updated. |
| OBJ-09 | Addressed: R8.7 clears a stale selection on any store change; `deleteObject` for Delete and Backspace, not on repeat; `escapeTarget` sets the Escape order; Duplicate disabled at the cap with a reason; the duplicate offset flips at the bounds. |
| OBJ-10 | Addressed: the shape table gives every kind's dimensions with the lowest point at y = 0 and its bounding sphere; the ring stands upright and the cairn's stones are offset, so turning shows; the Turn slider is hidden for symmetric kinds unless Checker; lift may go to −0.1 and the glossary says so. |
| OBJ-11 | Addressed: at most one secondary ray per eye ray; chrome, gold and glass met by a secondary ray use the environment fallback; the total internal reflection guard; `objSteps`, `objShadowSteps` and `glassSteps` in `Quality` as `uObjSteps`; a `nancheck` final render must report 0 non-finite values. |
| OBJ-12 | Addressed: tasks re-cut so typecheck, tests and the app stay green after each one; each names its test; the view-model types, App mapping, UI lab and panel are one task in that order; render-test gains `objs=` before any screenshot needs it; e2e testids are listed. |
| OBJ-13 | Addressed: the rack lives in `src/ui/Studio.tsx`; one new chunk, `objects.glsl`, at a stated position; `buildSceneUniforms` builds the data and `applySceneUniforms` sets it; `OBJ_MAX` and `OBJ_MATS` are injected defines; `diffStats` is added to `scripts/e2e-image.mjs` in task 3.1, used by the new `scripts/image-diff.mjs` and by the e2e render check. |
| OBJ-14 | Addressed: `ObjectsModel` carries `kinds` and `materials` options built in App.tsx, so the panel imports only scene types and `./types`; the docs task updates structure.md, architecture.md, tech.md, shaders.md (with its `fileMatchPattern`), the property-tests hook and product.md. |
| OBJ-15 | Addressed: an object is picked only when nearer than the terrain hit; R2.6 checks GPU and CPU agreement by clicking the projected centre in e2e; eye-inside objects are culled; a preview-only selection ring through `setBrushCursor`'s `'select'` mode; material parameters on the TypeScript side with a generated swatch and `uObjMat`; the checker is a 3D parity in turned object space. |
| OBJ-16 | Addressed: `DEFAULT_OBJECT` (size 0.08); normalization skips non-records and stops after 12 valid objects; Add drops at the frame-centre hit, raises the base to the water surface, and steps out along a spiral. |
| X2 | Addressed: required field, in `DEFAULT_SCENE`, filled by `normalizeScene`; the literals to update are listed (`GOLDEN_SCENE`, `sceneFrom`). |
| X3 | Addressed: `linkJson` omits `objects` while empty; `encodeScene(DEFAULT_SCENE)` stays the 51-char payload; the 64 and 200 char tests stay; a 12-object length test (≤ 700, 619-627 measured with this key set). |
| X5 | Addressed: the Land and Objects pages with per-tier height budgets and e2e checks at 1280 x 630, 1093 x 551, 1366 x 768 and 1440 x 900; tier wording cites app-shell R2.2; the `src/ui/Studio.tsx` path is fixed. |
| X6 | Addressed: `marchTerrain` and `softShadow` unchanged; a per-ray object pass with named budgets in both quality tables; objects bounded by their own spheres; the stacked worst case (worst objects plus storm, full coverage, dense fog, water on) must hold 33 ms; the final check requires `samples === 32`, not only under 20 s. |
| X7 | Addressed: object hits go through `lightSurface`, the shared shadow terms and `applyHaze`, so atmosphere's ground fog (applied in `applyHaze`) reaches them; the atmosphere spec dropped cloud shadows, so there is no `sunShadow` hook to call yet. |
| X8 | Addressed: no CPU base heights; the shader seats objects from the heightmap texture, so sculpt frames, rebuilds and terrain-shaping's `setHeightmap` re-seat them with no extra code; `buildSceneUniforms(scene)` keeps its signature; picking uses the same live heights through `terrainHeightAt`. |
| X11 | Addressed: `scene.arb.ts` gains wild and plausible objects and the `sceneProblems` object checks in task 1.2. |
| X12 | Addressed: the exact `src/ui/types.ts` diff (`StudioModel.leftPage`, `StudioModel.objects`, the actions); sliders reuse `onSliderCommit`; `mockData.ts` and `UiLab.tsx` change in the same task. |
| X13 | Addressed: render-test gains `objs=` (none, one, demo, worst, tall or a list of objects) through `normalizeScene` in task 3.1; every check cites an exact URL and a pass mark. |
| X14 | Declined for this spec: the sample gallery is implemented after objects (decisions.md items 1 and 8), so the gallery spec builds its samples with objects then; this spec provides `BENCH_OBJECTS` and `objs=` for its thumbnails, and the per-sample limit (at most 4 objects, at most 1 glass) is left to that spec. |
| X16 | Addressed: tasks.md has "Order and cut lines" (second spec; glass, then traced reflections, are cut first); the docs task updates product.md's scope row and status line. |
| X17 | Addressed: selecting and moving only on the Objects page (an explicit mode); the Orbit tool always orbits; `escapeTarget` defines the Escape order in shortcuts.ts with tests; Delete acts only with a selection. |
| X18 | Addressed: the plain program compiles no object code, so the first lit frame does not move; no new call site of `shadeSurface`, `lightSurface`, `skyColor`, `cloudLayer` or `marchTerrain`; `#compile` records all four programs before and after, in renderer/design.md. |
| X19 | Addressed: P5 is the global id, in serialize.test.ts, registered in tech.md's P table; test counts are written as "every test file"; `src/objects` is added to shaders.md's `fileMatchPattern` and the property-tests hook. |
| X21 | Addressed: preset pick and Randomize keep objects (`withTerrainPreset`, new `withTerrainSeed`), with tests and updated hints; opening a sample replaces everything (the gallery spec's rule). |
