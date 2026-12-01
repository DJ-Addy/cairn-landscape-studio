# Requirements: Terrain shaping

## Introduction

Terrain shaping gives the generated landscape three character controls that sit between picking a preset and sculpting with the brush: Roughness softens or sharpens the terrain's fine detail, Terraces cuts the land into flat benches (with Flatten setting how flat they are), and Erosion carves gullies along the paths water would take downhill. They run as one deterministic pass over the generated base, before the soft border and before brush strokes are replayed, so the same seed, preset and shape always give the same heightmap in every browser. Every control's default leaves the terrain exactly as it is today, and a scene that does not use them keeps its share link byte for byte.

This feature is CPU only (no shader change) and is not in the PRD's scope table. By the cross-spec decisions (`docs/reviews/spec-review/decisions.md`, decision 1) it is implemented last, after atmosphere, objects and the sample gallery, and it is the first thing cut if the Dec 1 feature freeze arrives. Its tasks ship Roughness and Terraces end to end first; Erosion is the last task and is cut on its own if it misses its budget.

This spec extends two PRD properties and adds one: **P1** (a scene saved to a link and loaded back is the same scene) now covers `terrain.shape`; **P2** becomes "the same seed, preset and shape always produce the same heightmap"; **P6** (new, numbered by cross-spec finding X19) says the shape pass is a no-op at its defaults and keeps every height in [0, 1].

## Glossary

- **Shape**: the four values in `terrain.shape` (`TerrainShapeState`): `roughness`, `erosion`, `terraces`, `terraceStrength`. The interface calls `terraceStrength` "Flatten".
- **DEFAULT_SHAPE**: `{ roughness: 1, erosion: 0, terraces: 0, terraceStrength: 1 }` in `src/scene/defaults.ts`. At these values the shape pass does nothing.
- **Neutral shape**: any shape whose pass changes nothing: roughness 1, erosion 0, and terraces 0 or terraceStrength 0. DEFAULT_SHAPE is neutral.
- **Shape pass**: `applyShape` in `src/terrain/shape.ts`. It runs on the preset's normalized height field (values in [0, 1]) after the recipe and before the soft border fade, in the order roughness, erosion, terraces.
- **Unshaped base**: what `generateUnshaped(seed, preset)` returns: the preset's normalized field and its border mask, before any shape. It depends only on seed and preset, so it is cached across shape changes.
- **Relief**: the preset's highest point in heightmap units (`TerrainPresetDef.relief`: 1 for most presets, 0.18 for Dunes).
- **Shape page**: the second page of the Sculpt slab in the left rack, reached through the slab's "Brush | Shape" switch. The Brush page holds today's sculpt tools.
- **Gesture**: one slider drag, or one key press and release on a focused slider; it ends at pointer up, key up, `change` or blur (`Slider`'s `onCommit` in `src/ui/controls.tsx`).
- **Dev machine**: the AMD Radeon integrated-GPU laptop that `.kiro/steering/tech.md` measures budgets on.

## Requirements

### Requirement 1: Roughness

**User Story:** As a user, I want to soften or sharpen the fine detail of my terrain, so that I can get rolling hills or jagged crags from the same preset and seed.

_Traces to PRD: Terrain generator, "A 256 x 256 heightmap from fractal noise, with 5 presets"._

#### Acceptance Criteria

1. THE System SHALL show a Roughness slider (testid `shape-roughness`) on the Shape page that sets `terrain.shape.roughness` within [`SHAPE_ROUGHNESS_MIN`, `SHAPE_ROUGHNESS_MAX`] = [0, 2] on a 0.01 grid, default 1.
2. WHEN `roughness` is 1 THE System SHALL skip the roughness step, so the heightmap is bit-identical to the one produced without it.
3. WHEN `roughness` is below 1 THE System SHALL weaken the terrain's fine detail, and WHEN it is above 1 THE System SHALL strengthen it: for every preset at seed 1234, the mean of |h − boxBlur(h, 256, 4, 2)| over texels 16 to 239 of the finished map is lower at roughness 0.5 and higher at roughness 1.5 than at roughness 1.
4. WHEN `roughness` is anywhere in its range THE System SHALL keep the large landforms: the mean change of a radius-8 two-pass box blur of the output, against roughness 1, is at most 0.1 times the preset's relief for every preset at seed 1234.

### Requirement 2: Terraces

**User Story:** As a user, I want to cut my terrain into flat benches joined by steep risers, so that I can get a stepped, stratified look.

_Traces to PRD: Terrain generator, "5 presets"; Interface rules, "no dead buttons"._

#### Acceptance Criteria

1. THE System SHALL show a Terraces slider (testid `shape-terraces`) that sets `terrain.shape.terraces` to an integer within [`SHAPE_TERRACES_MIN`, `SHAPE_TERRACES_MAX`] = [0, 12], where 0 reads "Off" and is the default.
2. THE System SHALL show a Flatten slider (testid `shape-terrace-strength`) beside Terraces that sets `terrain.shape.terraceStrength` within [`SHAPE_TERRACE_STRENGTH_MIN`, `SHAPE_TERRACE_STRENGTH_MAX`] = [0, 1] on a 0.01 grid, default 1, so that moving Terraces alone visibly terraces the land.
3. WHILE `terraces` is 0 THE System SHALL show the Flatten slider disabled, not hidden, so the Shape page never changes height.
4. WHEN `terraces` is 0 or `terraceStrength` is 0 THE System SHALL skip the terrace step, so the heightmap is bit-identical to the one produced without it.
5. WHEN `terraces` is n > 0 and `terraceStrength` is 1 THE System SHALL cut the normalized height field into n equal bands (so the bands are relative to the preset's own relief, and the low Dunes field terraces as well as the tall presets), each a flat tread joined to the next by an S-shaped riser taking `TERRACE_RISER` (0.45) of the band, with the risers in the middle of the bands so the lowest ground lies flat, and the relief normalization after the border keeping the mean height within the bound of 2.7.
6. WHEN `terraceStrength` is s THE System SHALL blend each height as h + s × (terraced − h).
7. WHEN terraces run at any count from 2 to 12 with Flatten at 1 THE System SHALL keep the mean height within 10% of the relief of the unterraced terrain, and SHALL raise the share of texels below the default water level (0.2) by at most 20 percentage points, for every preset at seeds 1234 and 7.
8. WHEN the Dunes preset at seed 1234 is terraced with 6 steps at Flatten 1 THE System SHALL show at least 4 distinct treads (height bins of width relief / 200 each holding more than 2% of the land texels).

### Requirement 3: Erosion

**User Story:** As a user, I want to erode my terrain, so that ridges grow gullies and hollows fill as if water had worked on them.

_Traces to PRD: Terrain generator, "A 256 x 256 heightmap from fractal noise"._

#### Acceptance Criteria

1. THE System SHALL show an Erosion slider (testid `shape-erosion`) on the Shape page that sets `terrain.shape.erosion` within [`SHAPE_EROSION_MIN`, `SHAPE_EROSION_MAX`] = [0, 1] on a 0.01 grid, default 0.
2. WHEN `erosion` is 0 THE System SHALL skip the erosion step, so the heightmap is bit-identical to the one produced without it.
3. WHEN `erosion` is above 0 THE System SHALL carve channels along the routes water takes to the map edge, deeper where more ground drains through them, and SHALL raise the floors of closed hollows towards their spill level, using the algorithm and constants in design.md §Erosion.
4. WHEN `erodeField` runs at amount 1 on the unshaped field of every preset at seed 1234 THE System SHALL lower at least 40% of the texels by more than 0.01, with a deepest lowering of at least 0.15.
5. WHEN `erosion` rises in steps of 0.1 from 0.1 to 1 THE System SHALL change the land more at every step (the mean |Δh| against erosion 0, over texels above 0.05 × relief, strictly increases), for every preset at seed 1234.
6. IF the shape pass at maximum values misses its budget (Requirement 9.2), or Erosion is not done and verified by the end of Dec 1, THEN THE System SHALL ship without the Erosion slider; the `erosion` field stays in the scene model at its default.

### Requirement 4: The Shape page

**User Story:** As a user, I want the shaping controls next to the sculpt brush, so that I shape the terrain in one place without losing any control of the core flow.

_Traces to PRD: Interface rules, "No placeholder panels and no dead buttons", "Plain words in the interface"; decisions.md decision 4 (the racks cannot grow)._

#### Acceptance Criteria

1. THE System SHALL give the Sculpt slab a two-page switch in its head, "Brush" (testid `sculpt-tab-brush`) and "Shape" (testid `sculpt-tab-shape`), using the same paged-slab control the atmosphere feature added for Sky & light's "Sun | Air" (`PagedSlab` in `src/ui/controls.tsx`).
2. THE System SHALL keep today's sculpt tools, Brush size and Strength on the Brush page, and SHALL show Roughness, then Erosion, then Terraces and Flatten side by side in one row, on the Shape page.
3. WHEN the page loads THE System SHALL open the Sculpt slab on the Brush page, so the core flow's sculpt tools are on screen first.
4. WHEN the user picks a tool with a tool key (1 to 4) THE System SHALL show the Brush page, so the lit tool is always in view.
5. THE System SHALL keep the Sculpt slab the same height on both pages, and SHALL keep every control of the left and right racks, the page switch included, on screen and unclipped without rack scrolling at 1280 x 900, 1280 x 720, 1280 x 630, 1280 x 541, 1093 x 551 and 1440 x 900 with either page open.
6. WHILE the stacked editor is shown (700 x 900 mouse window) THE System SHALL show the Shape page's controls below the Brush page's, with no switch to press, as it does for every paged slab, and SHALL let the user reach each of them by scrolling the page.
7. WHILE the phone viewer is shown THE System SHALL show no Shape controls, and WHEN it opens a link with a non-default shape THE System SHALL render the shaped terrain.
8. THE System SHALL label the controls in plain, original words ("Brush", "Shape", "Roughness", "Erosion", "Terraces", "Flatten") and give each a hint in the hint strip that says what it does and which value leaves the preset as designed.

### Requirement 5: Undo and the live preview while shaping

**User Story:** As a user, I want each shaping drag to be one undo step and the preview to follow my drag, so that I can explore freely and step back.

_Traces to PRD: Interface rules, "Every change is visible in the preview within one frame, and every edit is one undo step"._

#### Acceptance Criteria

1. WHEN the user finishes one gesture on a Shape slider THE System SHALL record exactly one undo step for it, and Undo SHALL restore the previous shape and the previous heightmap exactly (the same `window.__cairn.heights()` checksum).
2. WHILE a Shape slider is dragged THE System SHALL rebuild the terrain at most once per animation frame, and SHALL show the latest value in the preview within one frame of the gesture ending.
3. WHILE a Shape slider is dragged on the default scene with Erosion at 0 THE System SHALL keep the preview at 30 frames per second or better on the dev machine, and WHILE Erosion is above 0 at 20 frames per second or better.
4. WHEN a shape change is waiting for the next frame and the user starts a render or a sculpt stroke, or a test reads `window.__cairn.heights()`, THE System SHALL apply the change first.
5. WHEN the shape changes THE System SHALL leave the camera as it is and SHALL NOT record camera moves as undo steps.

### Requirement 6: What presets, Randomize, strokes, samples and links do to the shape

**User Story:** As a user, I want predictable rules for when my shaping is kept and when it starts afresh, so that I never lose work by surprise.

_Traces to PRD: Terrain generator, "a randomize button"; Sculpt brush; Export and share; cross-spec finding X21._

#### Acceptance Criteria

1. WHEN the user picks a terrain preset THE System SHALL set `terrain.shape` to DEFAULT_SHAPE in the same undo step as the preset change, and the preset tile's hint SHALL say so ("Starts afresh at this seed, Shape reset; objects stay.").
2. WHEN the user presses Randomize THE System SHALL roll a new seed, clear the strokes and keep `terrain.shape`, in one undo step, and the Randomize hint SHALL say so ("Clears sculpting, keeps Shape; objects stay. Undo brings it back.").
3. THE System SHALL replay brush strokes over the shaped base, so a stroke drawn after shaping lands on the shaped terrain and replays to the same heights from a link.
4. WHEN a scene is opened from a link or a gallery sample, or restored by undo or redo, THE System SHALL rebuild the terrain with that scene's shape.
5. THE System SHALL draw each preset tile's relief thumbnail as picking it would produce (the unshaped preset at the current seed), and SHALL key both thumbnail caches with the shape, so that an image made for one shape is never shown for another: preset tiles by seed, preset and shape; gallery sample stills (if the gallery shipped) by sample id and the sample's shape.

### Requirement 7: Determinism and invariants (P2 extended, P6)

**User Story:** As someone who shares a link, I want the person who opens it, on any browser or phone, to see exactly my landscape.

_Traces to PRD: Terrain generator, "the same seed always gives the same terrain"; PRD property P2._

#### Acceptance Criteria

1. WHEN `generateBase(seed, preset, shape)` is called twice with the same arguments THE System SHALL return heightmaps equal value for value. **(P2 extended, `src/terrain/generate.test.ts`.)**
2. THE System SHALL build the shape pass from exactly-rounded operations only (`+ - * /`, `Math.sqrt`, `Math.floor`, comparisons and integer ops), with no dependence on time, `Math.random`, global mutable state or call order.
3. WHEN the shape is neutral THE System SHALL produce, for every preset, the same heightmap as the generator did before this feature, pinned by checksums taken from today's code before any change to `src/terrain/generate.ts`. **(P6, `src/terrain/generate.test.ts` and `src/terrain/shape.test.ts`.)**
4. WHEN the shape pass runs on any field in [0, 1] with any in-range shape THE System SHALL return finite values in [0, 1]. **(P6, `src/terrain/shape.test.ts`.)**
5. WHEN any in-range shape is applied THE System SHALL keep the generator's border and range guarantees: the two outermost texel rings exactly 0, nothing above 0.3 in the outer 4% of the map, the lowest texel at 0, and the highest point exactly on the preset's relief for presets without slumping; for Dunes, the highest point at or below its relief and above 0 (slumping can cut a terraced crest well below the relief; the 0.85 × relief floor applies to the neutral shape only).

### Requirement 8: Shape in the scene and in share links (P1 extended)

**User Story:** As a user who shares a link, I want my shaping to travel with it, and every link made before this feature to open unchanged.

_Traces to PRD: Export and share, "a link that reopens the same scene"; PRD property P1; decisions.md decision 2._

#### Acceptance Criteria

1. THE System SHALL hold `terrain.shape` as a required field of the in-memory scene, with `DEFAULT_SCENE.terrain.shape` equal to DEFAULT_SHAPE.
2. WHEN `normalizeScene` reads a scene with a missing, partial or invalid `terrain.shape` THE System SHALL fill each missing or non-finite field from DEFAULT_SHAPE, clamp each field to its range, snap `roughness`, `erosion` and `terraceStrength` to the 0.01 grid, round `terraces` to an integer, never produce -0, and never throw.
3. WHEN a scene is encoded into a link and its shape equals DEFAULT_SHAPE THE System SHALL leave `terrain.shape` out of the link, whatever the other blocks hold, so the default scene's link stays 51 characters and every link made before this feature (including `GOLDEN_PAYLOAD` and the pre-atmosphere payloads) keeps its exact bytes.
4. WHEN a scene with any shape is saved to a link and loaded back THE System SHALL restore the same scene. **(P1, `src/scene/serialize.test.ts`, through the shared scene arbitraries.)**
5. WHEN the default scene carries a non-default shape THE System SHALL encode it in at most 128 characters.

### Requirement 9: Budgets

**User Story:** As a judge on an integrated-GPU laptop, I want shaping to stay as quick as the rest of the studio.

_Traces to PRD: Live preview "30 fps or better"; `.kiro/steering/tech.md` performance budgets._

#### Acceptance Criteria

1. WHEN the shape is neutral THE System SHALL generate each preset within today's terrain budget (under 50 ms for 256², fastest of 7).
2. WHEN every Shape control is at its maximum THE System SHALL finish the shape pass from a cached unshaped base (`finishBase`) in 30 ms or less per preset on the dev machine (fastest of 7, logged by `src/terrain/generate.test.ts`, which fails past 60 ms).
3. WHEN every Shape control is at its maximum THE System SHALL generate a full base (`generateBase` with the shape) in 80 ms or less per preset on the dev machine, as the fastest of 7 warm runs logged by `src/terrain/generate.test.ts` (which fails past 150 ms, as other test files share the CPU), and in 120 ms or less as the one cold call in the browser before the JIT has warmed (`render-test.html#preset=<id>&rough=2&erosion=1&terraces=12` `stats.heightmapMs`, the allowance the brief gives a measured erosion pass).
4. WHEN a link with a non-default shape opens in a page whose shaders are cached THE System SHALL show the first lit frame within the 3 s budget.
5. THE System SHALL keep `npm test` near 20 s, add no runtime dependency, keep the production JS under 400 kB gzipped and make no network request.
6. WHEN the terrain is shaped with every control at its maximum THE System SHALL keep the live preview within its budget (`render-test.html#bench` under 33 ms per frame on the dev machine).
