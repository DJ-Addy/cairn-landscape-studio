# Design: Sample gallery

## Overview

The sample gallery adds six pre-authored scenes to the app through two entry points: a dismissible strip shown below the top bar on a first visit, and a **Scenes** button in the top bar that opens a gallery panel at any time. Both entry points display thumbnails produced by `reliefThumbnail`; both load a sample with one click as a single undo entry via `setScene`. The sample data lives entirely in `src/scene/samples.ts` as frozen `Scene` values, all pre-normalized and with no strokes. No new runtime dependency is required. Opening a sample follows the same code path as loading any other scene, so share links, undo and the P1 round-trip property hold automatically.

## Architecture

```mermaid
flowchart LR
  subgraph data["Sample data (src/scene/)"]
    SD["samples.ts\nSAMPLE_SCENES: readonly SampleScene[]"]
    TH["sampleThumbnails.ts\ngetSampleThumbnail(id)\ncaches ImageData per session"]
    SD --> TH
  end

  subgraph store["Scene store (src/scene/)"]
    ST["store.ts\nsetScene(scene, { history: 'push' })"]
  end

  subgraph ui["UI (src/ui/)"]
    SB["ScenesButton\ntop-bar toggle"]
    GS["GalleryStrip\nfirst-visit dismissible strip"]
    GP["GalleryPanel\noverlay opened by ScenesButton"]
    SB --> GP
  end

  subgraph app["App wiring (src/app/)"]
    WR["App.tsx / studio wiring\nonOpenSample, onDismissGallery\nlocalStorage cairn.gallery.dismissed"]
  end

  TH --> GS
  TH --> GP
  GS --> WR
  SB --> WR
  GP --> WR
  WR --> ST
```

## Components and Interfaces

```ts
// src/scene/samples.ts

import type { Scene } from './types';

/** One entry in the built-in sample gallery. */
export interface SampleScene {
  /** Short camelCase id, unique across SAMPLE_SCENES. */
  id: string;
  /** Display name shown in the gallery strip and panel. */
  name: string;
  /** One-line description shown in the gallery panel. */
  description: string;
  /**
   * Pre-normalized Scene with no brush strokes.
   * Invariant: normalizeScene(scene) deep-equals scene.
   */
  scene: Scene;
}

/** All six built-in samples, in display order. Frozen. */
export const SAMPLE_SCENES: readonly SampleScene[];
```

```ts
// src/app/sampleThumbnails.ts (or src/scene/samples.ts)

/**
 * Returns the cached 32×32 ImageData thumbnail for the sample with the given id.
 * Generates and caches it on first call; subsequent calls are O(1).
 * Uses reliefThumbnail(generateBase(seed, preset), 32).
 */
export function getSampleThumbnail(id: string): ImageData;
```

```ts
// src/ui/types.ts  (additions — do not redefine existing fields)

export interface GalleryEntry {
  id: string;
  name: string;
  description: string;
  thumbnail: ImageData;
}

export interface GalleryModel {
  /** Whether the gallery panel (opened via Scenes button) is currently visible. */
  panelOpen: boolean;
  /**
   * Whether the first-visit strip is visible.
   * False after dismissal or after any sample has been opened from the strip.
   */
  stripVisible: boolean;
  entries: readonly GalleryEntry[];
}

// Addition to StudioModel:
// gallery: GalleryModel;
```

```ts
// src/ui/types.ts  (additions to StudioActions — do not redefine existing fields)

// Addition to StudioActions:
// onOpenSample(id: string): void;
// onDismissGallery(): void;
```

```ts
// src/ui/GalleryStrip.tsx  (new presentational component)

interface GalleryStripProps {
  entries: readonly GalleryEntry[];
  onOpen: (id: string) => void;
  onDismiss: () => void;
}
export function GalleryStrip(props: GalleryStripProps): JSX.Element;
```

```ts
// src/ui/ScenesButton.tsx  (new presentational component)

interface ScenesButtonProps {
  panelOpen: boolean;
  entries: readonly GalleryEntry[];
  onToggle: () => void;
  onOpen: (id: string) => void;
}
export function ScenesButton(props: ScenesButtonProps): JSX.Element;
```

## Data Models

The six sample scenes are defined below. Every value is within the allowed ranges from `src/scene/constants.ts`. All scenes have `v: 1`, `terrain.strokes: []`.

| # | id | Name | Preset | Seed | Sky | Sun az | Sun el | Haze | Material | Water | Level | Cam yaw | Cam pitch | Cam dist | FOV |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `spiresAtDawn` | Spires at Dawn | `peaks` | 7421 | `clear` | 68 | 9 | 0.15 | `alpine` | on | 0.19 | 220 | 8 | 2.4 | 42 |
| 2 | `rustPlateau` | Rust Plateau | `mesa` | 3307 | `dusk` | 285 | 11 | 0.35 | `sandstone` | off | 0.12 | 155 | 12 | 2.8 | 38 |
| 3 | `obsidianShore` | Obsidian Shore | `archipelago` | 9154 | `clear` | 195 | 22 | 0.08 | `basalt` | on | 0.26 | 40 | 9 | 2.6 | 44 |
| 4 | `tundraStorm` | Tundra Storm | `canyon` | 5512 | `storm` | 110 | 6 | 0.72 | `tundra` | off | 0.05 | 310 | 15 | 3.1 | 36 |
| 5 | `crimsonDunes` | Crimson Dunes | `dunes` | 2883 | `bloodMoon` | 240 | 14 | 0.28 | `sandstone` | off | 0.08 | 85 | 6 | 2.0 | 48 |
| 6 | `moonstoneArchipelago` | Moonstone Archipelago | `archipelago` | 6671 | `dusk` | 320 | 18 | 0.22 | `moonstone` | on | 0.31 | 190 | 11 | 2.3 | 40 |

**One-line descriptions:**

1. **Spires at Dawn** — "Snow-capped peaks catch the first light across still water."
2. **Rust Plateau** — "A wide mesa glows amber under a low desert sun."
3. **Obsidian Shore** — "Dark volcanic islands rise from a glassy sea."
4. **Tundra Storm** — "A brooding sky hangs low over fractured stone canyons."
5. **Crimson Dunes** — "Rolling sand dunes lit blood-red under a copper moon."
6. **Moonstone Archipelago** — "Pale island chains dissolve into a dusk-hazed horizon."

**Shape of one sample entry in `SAMPLE_SCENES`:**

```ts
{
  id: 'spiresAtDawn',
  name: 'Spires at Dawn',
  description: 'Snow-capped peaks catch the first light across still water.',
  scene: {
    v: 1,
    terrain: { seed: 7421, preset: 'peaks', strokes: [] },
    sky: { preset: 'clear', sun: { azimuth: 68, elevation: 9 }, haze: 0.15 },
    material: { id: 'alpine' },
    water: { enabled: true, level: 0.19 },
    camera: { yaw: 220, pitch: 8, distance: 2.4, fov: 42 },
  },
}
```

**`localStorage` key:** `cairn.gallery.dismissed` (string `'1'`). Read at boot; written on dismissal or on opening any sample from the strip. All reads and writes are wrapped in a try/catch so a blocked or full storage never throws.

## Error Handling

| Situation | Behaviour |
| --- | --- |
| `localStorage` unavailable or throws on read | Treat as first visit; show the gallery strip; do not throw |
| `localStorage` unavailable or throws on write | Silently swallow the error; the strip may reappear next session but the gallery still works |
| `getSampleThumbnail` called with an unknown id | Return a fallback blank 32 × 32 `ImageData` (all pixels transparent); log a warning in development; do not throw |
| `generateBase` or `reliefThumbnail` throws during thumbnail generation | Return a blank 32 × 32 `ImageData`; do not propagate the error to the gallery UI |
| `setScene` called while a final render is in progress | The existing store handles this correctly; the render is cancelled and the new scene loads, same as opening any scene |
| A sample's `scene` field fails `normalizeScene` equality at runtime | Caught by the property test in `src/scene/samples.test.ts`; never reaches production |

## Testing Strategy

| Test | File | What it checks |
| --- | --- | --- |
| Normalization property | `src/scene/samples.test.ts` | For every `s` in `SAMPLE_SCENES`: `scenesEqual(normalizeScene(s.scene), s.scene)` is true; `s.scene.terrain.strokes` is empty |
| **P1** round-trip on samples | `src/scene/samples.test.ts` | For every `s` in `SAMPLE_SCENES`: `decodeScene(encodeScene(s.scene))` deep-equals `s.scene` |
| Exactly six entries | `src/scene/samples.test.ts` | `SAMPLE_SCENES.length === 6`; all ids are unique |
| Field ranges | `src/scene/samples.test.ts` | Each sample's numeric fields are within the bounds in `src/scene/constants.ts` |
| Thumbnail size and opacity | `src/scene/samples.test.ts` | `getSampleThumbnail(id)` returns an `ImageData` with `width === 32`, `height === 32`, `data.length === 32 * 32 * 4`; every fourth byte (alpha) is 255 |
| e2e gallery flow | `scripts/e2e.mjs` | Open gallery via Scenes button; pick a sample; confirm seed/preset differ from the default scene; complete a render |
