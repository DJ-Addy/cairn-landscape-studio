# Requirements: Sample gallery

## Introduction

The sample gallery puts six ready-made scenes on a first-visit strip and behind a persistent **Scenes** button in the top bar, so a new visitor can open a polished landscape with one click instead of building from scratch. This spec covers the PRD stretch goal **Sample gallery**: "6 ready scenes on the start screen, one click to open." It tests the property that every sample is already normalized and survives the P1 link round-trip.

## Glossary

- **Sample scene**: a pre-authored `Scene` value stored in `src/scene/samples.ts`; it has a short id, a display name, a one-line description, a thumbnail and a fully normalized `Scene` object with no brush strokes.
- **Gallery strip**: a dismissible banner shown below the top bar on a first visit; it shows the six sample thumbnails with names and disappears after the user dismisses it or picks a sample.
- **Scenes button**: a persistent control in the top bar that opens or closes a panel showing all six samples at any time.
- **Gallery panel**: the overlay or drop-down opened by the Scenes button; it displays each sample's thumbnail, name and description.
- **Thumbnail**: a 32 × 32 `ImageData` produced by `reliefThumbnail` from the sample's generated heightmap.
- **First visit**: a session in which `localStorage` does not contain the key `cairn.gallery.dismissed`.

## Requirements

### Requirement 1: Sample data integrity and normalization

**User Story:** As a developer, I want every sample scene to be pre-normalized and unique, so that loading a sample never triggers a repair pass and the sample list is reliable test data.

_Traces to PRD: Sample gallery stretch goal; PRD originality guardrails ("No copied … presets, sample scenes … from the original")._

#### Acceptance Criteria

1. WHEN each sample scene `s` in `SAMPLE_SCENES` is passed to `normalizeScene` THE SYSTEM SHALL return a scene that deep-equals `s`, confirming it is already normalized.
2. WHEN each sample scene is inspected THE SYSTEM SHALL contain no brush strokes (`terrain.strokes` is an empty array).
3. WHEN the sample list is loaded THE SYSTEM SHALL contain exactly six entries, each with a unique `id`, a non-empty `name`, a non-empty `description`, and a valid `Scene` using only the terrain presets, sky presets, materials and value ranges defined in `src/scene/types.ts` and `src/scene/constants.ts`.
4. WHEN each sample scene's field values are checked THE SYSTEM SHALL confirm all numeric fields are within their allowed ranges: pitch in [3, 85], distance in [1.1, 6], fov in [25, 75], yaw in [0, 360), water level in [0.02, 0.8], haze in [0, 1], sun azimuth in [0, 360) and sun elevation in [-4, 89].
5. WHEN `src/scene/samples.ts` is audited THE SYSTEM SHALL contain only original content and no names, seeds, presets or scene configurations copied from the program that inspired Cairn.

### Requirement 2: Opening a sample

**User Story:** As a user, I want to open any sample with one click, so that I can explore a finished landscape immediately without manual setup.

_Traces to PRD: Sample gallery, "one click to open"; Interface rules, "Every change is visible in the preview within one frame, and every edit is one undo step."_

#### Acceptance Criteria

1. WHEN the user clicks a sample in the gallery panel or the gallery strip THE SYSTEM SHALL load that sample's `Scene` into the store as one undo entry (`setScene(sample.scene, { history: 'push' })`).
2. WHEN a sample is opened THE SYSTEM SHALL rebuild the heightmap from the sample's seed, preset and (empty) strokes and show the new preview within one frame.
3. WHEN a sample is opened THE SYSTEM SHALL close the gallery strip (if visible) so the full preview is unobstructed.
4. WHEN a sample has been opened THE SYSTEM SHALL let the user continue editing the scene with undo and redo available, with the sample as the first undo state in that group.
5. WHEN the user opens a sample THE SYSTEM SHALL not require a render to have finished, and SHALL not block the viewport or the live preview.

### Requirement 3: First-visit strip

**User Story:** As a first-time visitor, I want to see the sample gallery suggested to me without it taking over the page, so that I can discover ready scenes without missing the core workflow.

_Traces to PRD: Sample gallery stretch goal; Product rule, "The first paint is a finished-looking scene, never an empty canvas or a spinner wall."_

#### Acceptance Criteria

1. WHEN a user visits the app for the first time (no `cairn.gallery.dismissed` key in `localStorage`) THE SYSTEM SHALL show the gallery strip below the top bar, displaying all six sample thumbnails with their names.
2. WHEN the gallery strip is visible THE SYSTEM SHALL not block the viewport canvas or the top-bar controls; the live preview SHALL remain fully visible and interactive behind it.
3. WHEN the user clicks Dismiss (or an equivalent close control) on the strip THE SYSTEM SHALL hide the strip and write the key `cairn.gallery.dismissed` to `localStorage` so the strip never appears again in this browser.
4. WHEN the user opens a sample from the strip THE SYSTEM SHALL load the sample (per Requirement 2) and then hide the strip, writing `cairn.gallery.dismissed` to `localStorage`.
5. IF `localStorage` is unavailable (private window, storage quota reached) THE SYSTEM SHALL still show the gallery strip on first visit and still allow dismissal, treating the missing key as "first visit" without throwing.
6. WHEN a returning user visits (the dismissed key is present) THE SYSTEM SHALL not show the gallery strip on load.

### Requirement 4: Scenes button in the top bar

**User Story:** As a user, I want a Scenes button I can return to at any time, so that I can browse samples after I have already dismissed the first-visit strip.

_Traces to PRD: Interface rules, "No placeholder panels and no dead buttons. Every visible control changes the scene, the view or the output."_

#### Acceptance Criteria

1. WHEN the app is open THE SYSTEM SHALL show a **Scenes** button in the top bar, visible at all times regardless of whether the gallery strip is dismissed.
2. WHEN the user clicks Scenes THE SYSTEM SHALL open the gallery panel showing all six sample entries, each with its thumbnail, name and one-line description.
3. WHEN the gallery panel is open and the user clicks Scenes again THE SYSTEM SHALL close the gallery panel.
4. WHEN the gallery panel is open and the user opens a sample THE SYSTEM SHALL close the gallery panel after loading the sample.
5. WHEN the gallery panel is open THE SYSTEM SHALL not block the top-bar controls or prevent camera interaction with the viewport.

### Requirement 5: Thumbnails

**User Story:** As a user, I want to see a visual preview of each sample before I open it, so that I can choose the landscape that suits my project.

_Traces to PRD: Sample gallery stretch goal; Interface rules, "Every visible control changes the scene, the view or the output."_

#### Acceptance Criteria

1. WHEN a sample entry is displayed in the gallery strip or gallery panel THE SYSTEM SHALL show a thumbnail image that represents the sample's terrain relief.
2. WHEN a thumbnail is generated THE SYSTEM SHALL use `reliefThumbnail(h, 32)` from `src/terrain/thumbnail.ts`, where `h` is the heightmap produced by `generateBase(sample.scene.terrain.seed, sample.scene.terrain.preset)`.
3. WHEN thumbnails are needed THE SYSTEM SHALL generate each one at most once per session and cache the result, so repeated opens of the gallery do not regenerate identical thumbnails.
4. WHEN a thumbnail is rendered THE SYSTEM SHALL be a valid `ImageData` with correct pixel count (32 × 32 × 4 bytes) and full opacity on every pixel.
5. WHEN thumbnails are generated THE SYSTEM SHALL do so without blocking the main thread for the user (generation may happen lazily or in a quick synchronous burst during idle time, since `reliefThumbnail` is fast).

### Requirement 6: Share links and undo

**User Story:** As a user who opened a sample, I want share links and undo to work exactly as they do for any other scene, so that the sample gallery does not create a special case I have to work around.

_Traces to PRD: Export and share; Core flow step 6; PRD property P1._

#### Acceptance Criteria

1. WHEN the user opens a sample and then uses Copy link THE SYSTEM SHALL encode the sample's `Scene` into a share link with `sceneToUrl`; the link SHALL reproduce the same terrain, sky, material, water and camera when opened.
2. WHEN a share link to a sample scene is opened THE SYSTEM SHALL load the scene through the normal link-opening path (`sceneFromLocation` / `normalizeScene`) with no special-case handling for samples.
3. WHEN the user opens a sample and then presses Undo THE SYSTEM SHALL return to the scene that was open before the sample was loaded.
4. WHEN each sample scene is encoded and decoded THE SYSTEM SHALL satisfy `decodeScene(encodeScene(s))` deep-equals `s` (the P1 property applied to every sample).
