# Implementation Plan: Sample gallery

Tick a task only when its code is in and its tests or checks pass.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["2.1", "2.2", "2.3", "3.1", "3.2"] },
    { "id": 2, "tasks": ["4.1", "4.2", "4.3"] },
    { "id": 3, "tasks": ["5.1", "5.2", "5.3", "5.4"] },
    { "id": 4, "tasks": ["6.1"] },
    { "id": 5, "tasks": ["7.1"] }
  ]
}
```

- [ ] 1. Sample data
  - [ ] 1.1 Define the `SampleScene` interface and the frozen `SAMPLE_SCENES` array (6 entries, no strokes, all values pre-normalized) in `src/scene/samples.ts`; deep-freeze every entry so accidental mutation fails loudly
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_
  - [ ] 1.2 Confirm that every sample `scene` value is already normalized by running `normalizeScene` over each entry during the module's own type-time construction (or leave this to the test); document the normalization invariant in the module header comment
    - _Requirements: 1.1, 1.2_

- [ ] 2. Normalization and round-trip tests
  - [ ] 2.1 Create `src/scene/samples.test.ts`; write a test that iterates `SAMPLE_SCENES` and asserts `scenesEqual(normalizeScene(s.scene), s.scene)` for every entry, confirming all samples are pre-normalized
    - _Requirements: 1.1, 1.2_
  - [ ] 2.2 Write a property test in `src/scene/samples.test.ts` for the P1 round-trip on samples: `decodeScene(encodeScene(s.scene))` deep-equals `s.scene` for every entry in `SAMPLE_SCENES`
    - _Requirements: 6.4_
  - [ ] 2.3 Write tests for structural invariants: exactly six entries, all ids unique, `terrain.strokes` empty on every entry, all numeric fields within the ranges from `src/scene/constants.ts`
    - _Requirements: 1.2, 1.3, 1.4_

- [ ] 3. Thumbnails
  - [ ] 3.1 Implement `getSampleThumbnail(id: string): ImageData` in `src/app/sampleThumbnails.ts`; on first call generate via `generateBase(seed, preset)` then `reliefThumbnail(h, 32)`, cache the result in a module-level `Map`, and return a blank 32 × 32 `ImageData` for unknown ids without throwing
    - _Requirements: 5.2, 5.3, 5.5_
  - [ ] 3.2 Add thumbnail tests to `src/scene/samples.test.ts`: `getSampleThumbnail(id)` returns an `ImageData` with `width === 32`, `height === 32`, `data.length === 4096`, and every alpha byte is 255; calling it twice with the same id returns the same object reference (cache check)
    - _Requirements: 5.1, 5.4_

- [ ] 4. Gallery UI components
  - [ ] 4.1 Implement the presentational `GalleryStrip` component in `src/ui/GalleryStrip.tsx`; it takes `entries`, `onOpen` and `onDismiss` props; it renders a horizontally scrollable row of sample cards (thumbnail, name) below the top bar with a Dismiss button; it never renders if `entries` is empty
    - _Requirements: 3.1, 3.2, 3.3_
  - [ ] 4.2 Implement the presentational `ScenesButton` component in `src/ui/ScenesButton.tsx`; it renders a **Scenes** label in the top bar; when `panelOpen` is true it shows a gallery panel with all six sample cards (thumbnail, name, description); clicking a card calls `onOpen(id)`; clicking the button again calls `onToggle` to close
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5_
  - [ ] 4.3 Add `GalleryEntry`, `GalleryModel` types to `src/ui/types.ts`; add `gallery: GalleryModel` to `StudioModel`; add `onOpenSample(id: string): void` and `onDismissGallery(): void` to `StudioActions`
    - _Requirements: 2.1, 3.3, 4.2_

- [ ] 5. View-model wiring
  - [ ] 5.1 Read `localStorage.getItem('cairn.gallery.dismissed')` at boot (wrapped in try/catch) to set the initial `stripVisible` value; write `'1'` to the key when `onDismissGallery` is called or when a sample is opened from the strip
    - _Requirements: 3.3, 3.4, 3.5, 3.6_
  - [ ] 5.2 Implement `onOpenSample(id)` in the app wiring: look up the sample in `SAMPLE_SCENES`, call `setScene(sample.scene, { history: 'push' })`, close the gallery panel and strip, and write the `localStorage` dismissed key
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_
  - [ ] 5.3 Implement `onDismissGallery` in the app wiring: set `stripVisible` to false and write `localStorage` key; closing the gallery panel via the Scenes button toggle does not write the key (only the strip dismissal does)
    - _Requirements: 3.3, 3.4_
  - [ ] 5.4 Wire `gallery` into the `StudioModel` passed to the top-level component and pass `GalleryStrip` and `ScenesButton` their props from the model and actions; confirm that the gallery strip is positioned so it does not overlap the viewport canvas and the top-bar controls remain interactive
    - _Requirements: 3.2, 4.5_

- [ ] 6. e2e check
  - [ ] 6.1 Add a gallery check to `scripts/e2e.mjs`: click the Scenes button, confirm the gallery panel opens, click the first sample entry, confirm the scene's seed or preset differs from the default scene (`DEFAULT_SCENE.terrain`), trigger a render, confirm the render completes without error
    - _Requirements: 2.1, 2.2, 4.2, 4.4_

- [ ] 7. Verification
  - [ ] 7.1 On the deployed site: open the gallery, open each of the six samples in turn, confirm each loads the correct terrain and sky, copy a share link to one sample and open it in a private window to confirm it reopens the same scene
    - _Requirements: 1.3, 2.1, 6.1, 6.2_
