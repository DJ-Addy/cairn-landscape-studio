# Design: Primitive objects

## Overview

Objects are plain JSON values appended to the `Scene` as an `objects: SceneObject[]` array. `normalizeScene` fills in an empty array for old scenes, so backward compatibility is automatic. The six object kinds are rendered by signed distance functions (SDFs) added to the existing single fragment shader; a new `src/objects/sdf.ts` module mirrors each GLSL SDF exactly for CPU picking. `buildObjectUniforms` in `src/render/objectUniforms.ts` packs the object list into a fixed uniform layout that fits within WebGL2's minimum guaranteed budget for 12 objects. The Objects panel sits in the left rack; `src/app/objectSync.ts` wires viewport click-select, drag-to-move, and undo into the scene store.

## Architecture

```mermaid
flowchart LR
  P["Objects panel<br/>(src/ui)"] -- "onAddObject, onSelectObject,\nonDeleteObject, onDuplicateObject,\nonObjectMaterial, onObjectSlider" --> A["src/app/objectSync.ts"]
  A -- "updateScene(recipe, { coalesceKey })" --> ST["Scene store<br/>objects: SceneObject[]"]
  ST --> OU["buildObjectUniforms<br/>(src/render/objectUniforms.ts)"]
  OU -- "uObjCount, uObjData[]" --> FS["Ray-march shader<br/>sdfScene()"]
  SDF["src/objects/sdf.ts<br/>sdfObject, pickObject"] -- "CPU picking\n(click-select, drag)" --> A
  SDF -. "line-for-line mirror" .- FS
  OM["OBJECT_MATERIALS<br/>(src/objects/materials.ts)"] -- "swatch, label" --> P
  OM --> OU
```

## Components and Interfaces

### Scene types (`src/scene/types.ts`)

```ts
export type ObjectKind = 'sphere' | 'cube' | 'cylinder' | 'cone' | 'torus' | 'cairn';
export const OBJECT_KINDS: readonly ObjectKind[] = ['sphere', 'cube', 'cylinder', 'cone', 'torus', 'cairn'];

export type ObjectMaterialId = 'mirrorChrome' | 'clearGlass' | 'gold' | 'polishedStone' | 'matteClay' | 'checker';
export const OBJECT_MATERIAL_IDS: readonly ObjectMaterialId[] =
  ['mirrorChrome', 'clearGlass', 'gold', 'polishedStone', 'matteClay', 'checker'];

export interface SceneObject {
  kind: ObjectKind;
  u: number;      // terrain UV [0, 1]
  v: number;      // terrain UV [0, 1]
  lift: number;   // extra height above terrain surface, world units, [OBJECT_LIFT_MIN, OBJECT_LIFT_MAX]
  size: number;   // uniform scale, world units, [OBJECT_SIZE_MIN, OBJECT_SIZE_MAX]
  yaw: number;    // rotation around vertical axis, degrees [0, 360)
  material: ObjectMaterialId;
}

// Scene gains one new field:
export interface Scene {
  v: typeof SCENE_VERSION;
  terrain: TerrainState;
  sky: SkyState;
  material: MaterialState;
  water: WaterState;
  camera: CameraState;
  objects: SceneObject[];   // NEW — normalizeScene fills [] when absent
}
```

### Constants (`src/scene/constants.ts`)

```ts
export const OBJECT_COUNT_MAX = 12;
export const OBJECT_SIZE_MIN  = 0.02;
export const OBJECT_SIZE_MAX  = 0.4;
export const OBJECT_LIFT_MIN  = 0;
export const OBJECT_LIFT_MAX  = 0.5;
```

### SDF module (`src/objects/sdf.ts`)

CPU mirror of the GLSL SDF functions. Same inputs, same clamping, same formulas, in the same order as the GLSL source. Must be changed in the same commit as the corresponding GLSL.

```ts
// Vec3 is [number, number, number] from src/scene/math.ts
export function sdfSphere  (p: Vec3, size: number): number;
export function sdfCube    (p: Vec3, size: number): number;
export function sdfCylinder(p: Vec3, size: number): number;
export function sdfCone    (p: Vec3, size: number): number;
export function sdfTorus   (p: Vec3, size: number): number;
// cairn: three overlapping rounded spheres stacked vertically, blended with smooth-min.
// The stone radii and offsets are fixed ratios of size so the shape scales uniformly.
export function sdfCairn   (p: Vec3, size: number): number;

// Applies yaw rotation around the Y axis, then dispatches to the kind's SDF.
export function sdfObject(p: Vec3, obj: SceneObject): number;

// CPU ray-march against all objects in the list. Returns the index of the nearest hit or -1.
// The heightmap is needed to resolve each object's world-space base position.
// Uses AABB pre-rejection per object before marching the SDF.
export function pickObject(
  objects: readonly SceneObject[],
  heightmap: Float32Array,
  origin: Vec3,
  dir: Vec3,
): number;
```

**SDF shapes.** Each SDF is defined in object-local space with the base at the origin:
- **sphere**: `length(p) - size`
- **cube**: box SDF (`length(max(abs(p) - size, 0)) + min(max3(abs(p) - size), 0)`)
- **cylinder**: round-capped cylinder, radius and half-height both equal to `size`
- **cone**: symmetric cone, half-angle 30°, height `2 * size`
- **torus**: major radius `size`, minor radius `size * 0.25`
- **cairn**: three spheres (radii `size * 0.55`, `size * 0.42`, `size * 0.3`) at y-offsets `0`, `size * 0.75`, `size * 1.35`, blended with `smin` (smooth-min, k = `size * 0.1`)

**AABB pre-rejection.** For each object, compute an AABB that conservatively bounds its SDF. The CPU picker and the GLSL traversal both test the ray against the AABB before spending iterations on the SDF; this keeps traversal cost O(hits) for typical scenes.

**Uniform budget.** Each `SceneObject` is packed as three `vec4` uniforms: position + kind index (vec4), size + yaw + material index + padding (vec4), and a reserved slot for the cairn stone layout (vec4). 12 objects × 3 vec4 = 36 vec4 uniforms for object data, plus 1 int for the count. WebGL2 guarantees at least 224 vec4 fragment uniforms; the existing shader uses well under 100, so 37 more fits.

```ts
// src/render/objectUniforms.ts
export interface ObjectUniforms {
  count: number;
  // Packed as Float32Array of length OBJECT_COUNT_MAX * 12 (3 vec4 per object)
  data: Float32Array;
}
export function buildObjectUniforms(
  objects: readonly SceneObject[],
  heightmap: Float32Array,
): ObjectUniforms;
```

`buildObjectUniforms` resolves each object's world-space base from the heightmap (`sampleHeight` from `src/terrain/heightfield.ts`) and packs position, kind, size, yaw, material and cairn parameters into the flat array.

### Object materials module (`src/objects/materials.ts`)

```ts
export interface ObjectMaterialDef {
  id: ObjectMaterialId;
  label: string;
  swatch: string;    // CSS radial-gradient that reads as a lit sphere in this material
}
export const OBJECT_MATERIALS: Record<ObjectMaterialId, ObjectMaterialDef>;
```

Swatches follow the same construction as terrain material swatches: radial gradients from highlight to shadow, designed for a round element. Chrome uses a silver-to-dark gradient; glass uses a near-transparent gradient with a bright rim; gold uses warm yellow with a specular highlight.

### App wiring (`src/app/objectSync.ts`)

Owns the interaction between the Objects panel, the viewport pointer events and the scene store for all object edits:

- **Click-to-select**: on a viewport pointer-down without a sculpt tool active, cast a ray with `screenRay` and `getFrameFit().fovScale`, call `pickObject`, and if a hit is returned, select that index via local React state (selection is not stored in the `Scene`; it is UI state only).
- **Drag-to-move**: while a selected object is dragged, update `u` and `v` with `pickTerrain` to find where the terrain surface is under the pointer, coalescing under `'move-object-{index}'`; call `endCoalesce()` on pointer up.
- **Add**: place a new `SceneObject` at (0.5, 0.5) with defaults and push it via `updateScene`. Clamp to `OBJECT_COUNT_MAX`.
- **Delete**: splice the object out of the array via `updateScene`.
- **Duplicate**: copy the selected object with `u += 0.03`, `v += 0.03` (clamped), push it and select the new index.
- **Slider commit**: each slider calls `endCoalesce()` on pointer-up, blur or key-up.
- **Keyboard**: Delete key while an object has focus or is selected removes it; Escape deselects.

### View model extension (`src/ui/types.ts`)

```ts
interface ObjectsModel {
  objects: readonly SceneObject[];
  selectedIndex: number | null;
  canAdd: boolean;              // false when objects.length >= OBJECT_COUNT_MAX
}
interface ObjectsActions {
  onAddObject(kind: ObjectKind): void;
  onSelectObject(index: number | null): void;
  onDeleteObject(index: number): void;
  onDuplicateObject(index: number): void;
  onObjectMaterial(index: number, material: ObjectMaterialId): void;
  onObjectSize(index: number, size: number): void;
  onObjectLift(index: number, lift: number): void;
  onObjectYaw(index: number, yaw: number): void;
  onObjectSliderCommit(): void;
}
// Added to StudioModel and StudioActions respectively.
```

### GLSL integration

Objects are added to the existing shader source (not a new file) via two new chunks:

- **`objects.glsl`**: defines `sdfObject(vec3 p, int i)` dispatching by kind index, `sdfScene(vec3 p)` adding objects to the heightfield min, and `resolveObject(vec3 ro, vec3 rd)` for reflections and refractions.
- Material index 0 (`mirrorChrome`): reflects the view ray and re-runs `sdfScene`. Index 1 (`clearGlass`): bends the ray with Snell's law (IOR 1.5), marches through the object, bends back out. Index 5 (`checker`): XOR of `floor(p.x / size)` and `floor(p.z / size)` in object space selects one of two diffuse colours. All other materials are diffuse/specular parametric.

The combined `sdfScene` returns the minimum of the terrain SDF (heightfield) and all object SDFs. When the object list is empty (`uObjCount == 0`), the loop body never executes and the render is identical to the terrain-only path.

### Shader SDF march (objects in the ray loop)

The primary march loop in `main.glsl` currently calls `terrainSDF(p)`. With objects it calls `sdfScene(p)`, which is `min(terrainSDF(p), sdfAllObjects(p))`. To preserve performance:

1. AABB test per object before SDF evaluation; skip the SDF when the ray misses the box.
2. The object contribution is `sdfAllObjects(p) = min over i of sdfObjectWithAABB(p, i)`.
3. The step size for the combined march is `min(terrain_d, objects_d)`, so thin objects are not stepped over.
4. Shadow rays call `sdfScene` as well, so objects cast and receive shadows.
5. The reflection ray in `mirrorChrome` and the refracted ray in `clearGlass` call `sdfScene` with their own step budgets (separate from the primary reflection budget).

## Data Models

```ts
// Scene (extends existing structure)
interface Scene {
  v: 1;
  terrain: TerrainState;
  sky: SkyState;
  material: MaterialState;
  water: WaterState;
  camera: CameraState;
  objects: SceneObject[];          // [] when no objects; capped at OBJECT_COUNT_MAX
}

// SceneObject fields and their grids / ranges:
// u, v:    [0, 1], grid 0.001 (3 decimal places matches the UNIT_STEPS grid)
// lift:    [OBJECT_LIFT_MIN, OBJECT_LIFT_MAX] = [0, 0.5], grid 0.001
// size:    [OBJECT_SIZE_MIN, OBJECT_SIZE_MAX] = [0.02, 0.4], grid 0.001
// yaw:     [0, 360), wrappedAngle on the ANGLE_STEPS = 10 grid (0.1 degree)
// kind:    one of OBJECT_KINDS
// material: one of OBJECT_MATERIAL_IDS
```

`normalizeScene` gains a `normalizeObjects` helper that:
1. If the `objects` field is absent or not an array, returns `[]`.
2. Normalizes each element: validates `kind` and `material` against their id lists (defaults to `'sphere'` / `'polishedStone'`), and applies `gridNumber` to `u`, `v`, `lift` and `size`, and `wrappedAngle` to `yaw`.
3. Drops elements that are not plain objects.
4. Trims the array to `OBJECT_COUNT_MAX`.

`DEFAULT_SCENE` gains `objects: []` (already on the grid; no change to `GOLDEN_PAYLOAD`).

## Error Handling

- More than `OBJECT_COUNT_MAX` objects in a decoded scene: `normalizeObjects` trims to the first 12.
- Unknown `kind` or `material` in a decoded scene: `memberOf` falls back to `'sphere'` or `'polishedStone'`.
- Out-of-range `u`, `v`, `lift`, `size`, `yaw`: clamped or wrapped by the existing `gridNumber` / `wrappedAngle` helpers.
- NaN or non-finite values in any object field: `gridNumber` and `wrappedAngle` both return the field's default.
- An old link with no `objects` field: `normalizeScene` returns `objects: []` and the scene opens normally.
- `pickObject` with an empty array: returns -1 immediately (no march, no cost).
- `buildObjectUniforms` with an empty array: sets `uObjCount = 0`; the shader skips the loop.
- Zero-size object (`size` below `OBJECT_SIZE_MIN`): `normalizeScene` clamps up to 0.02 before it reaches the shader, so the SDF is never degenerate.

## Testing Strategy

| Test | File | What it checks |
| --- | --- | --- |
| **P5** objects link round-trip | `src/objects/sdf.test.ts` | For arbitrary `SceneObject` values (all kinds, all materials, all field ranges), `decodeScene(encodeScene(normalizeScene(s)))` deep-equals `normalizeScene(s)`; normalization is idempotent |
| SDF known values | `src/objects/sdf.test.ts` | Each of the six SDF functions returns the expected signed distance for a point at the surface (0), outside (+), and inside (−), with at least three representative positions each |
| `pickObject` hits and misses | `src/objects/sdf.test.ts` | A vertical ray above a sphere hits it; a ray aimed beside it misses; an empty list always returns −1; picking the nearest of two overlapping objects returns the correct index |
| `buildObjectUniforms` | `src/render/render.test.ts` | For every kind and material, produces finite values; with an empty list produces `count = 0`; with 12 objects stays within the vec4 budget |
| `normalizeScene` with objects | `src/scene/validate.test.ts` | Objects field absent → `[]`; unknown kind/material replaced; out-of-range fields clamped; more than 12 trimmed to 12; normalization is idempotent |
| Object sync | `src/app/objectSync.test.ts` | Add increments the array; delete at valid index removes it; duplicate copies fields with the offset; slider coalesces into one undo entry; `endCoalesce` splits two drags; at the limit add is a no-op |
| P1 still holds | `src/scene/serialize.test.ts` | The existing round-trip property passes with `objects: []` and with a full 12-object list |
| `GOLDEN_PAYLOAD` unchanged | `src/scene/serialize.test.ts` | The frozen dictionary payload encodes and decodes to the same scene as before — no regression from adding `objects: []` to `DEFAULT_SCENE` |
| Uniforms finite for every kind | `src/render/render.test.ts` | `buildObjectUniforms` for every kind × material combination at every boundary size produces only finite floats |
| Render with objects | `scripts/e2e.mjs` | Adds a sphere at the default position, takes a final 1280 × 720 render, and verifies (via the PNG pixel checksum helper) the render changed vs a pre-objects baseline; verifies elapsed time is under 20 s with 12 spheres |
| Look | smoke-test screenshots | `npm run smoke` with one of each kind placed on the default scene; screenshot reviewed for correct shapes, shadows and no console errors |
