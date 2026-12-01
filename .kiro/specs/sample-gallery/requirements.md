# Requirements: Sample gallery

## Introduction

Six ready-made landscapes to start from. On a first visit a strip of them sits above the viewport, and the Samples button in the top bar brings it back at any time. Each tile is a small render of the scene itself, sky, water and material included, and one click opens it as an ordinary scene: Undo returns to what you had, and Copy link shares it like any other scene.

This spec covers the PRD stretch goal "Sample gallery: 6 ready scenes on the start screen, one click to open". It is the third of the four parity specs (`docs/reviews/spec-review/decisions.md` item 1: atmosphere, objects, sample gallery, terrain shaping) and works whether or not objects shipped: the samples gain the atmosphere and objects looks in two separate tasks that can be cut. It was revised on Nov 29 from the review in `docs/reviews/spec-review/sample-gallery.md` and the cross-spec findings; the response to each finding is at the end of `design.md`.

## Glossary

- **Sample**: one entry of `SAMPLE_SCENES` in `src/scene/samples.ts`: a short camelCase id (`SampleId`), a display name, a one-line description, and a `Scene`.
- **Overrides**: the part of a sample that differs from `DEFAULT_SCENE`. A sample's scene is always built as `normalizeScene(withOverrides(DEFAULT_SCENE, overrides))`, never written out as a full `Scene` literal, so fields that later specs add (`objects`, `terrain.shape`) and fields a sample leaves alone (`sky.atmosphere` today) take their defaults.
- **Strip**: the row of six sample tiles at the top of the stage, above the viewport's screen, with a close control. It is the only gallery surface: there is no separate panel.
- **Samples button**: the top-bar control (`data-testid="samples-button"`) that shows and hides the strip.
- **Thumbnail**: a 256 x 144 JPEG data URL (the same kind of value as the preset tiles' PNG data URLs) of a still rendered from the sample's own scene by the live renderer's scene shader (`CairnRenderer.startStill`, read back asynchronously with `readStill`), framed like the sample's 1280 x 720 render, so it shows the sky, sun, haze, water and material, and the atmosphere and objects when the sample has them.
- **Provisional still**: for a sample with objects whose objects program is still compiling (a first visit on a cold shader cache), a still of the sample without its objects, drawn with the plain preview program, which the tile shows until the full still replaces it (`data-thumb="partial"`).
- **Placeholder**: what a tile shows until its thumbnail is ready: the sample's sky preset swatch (`SKY_PRESETS[sample.scene.sky.preset].swatch`).
- **Dismissed key**: `localStorage['cairn.gallery.dismissed'] = '1'`, the record that this browser has met the gallery.
- **First visit**: a page load with no dismissed key, or with storage unavailable.
- **Arrived on a link**: the page was opened with a `#scene=` hash, readable or not (`readSceneLink().status !== 'none'`, read in `src/main.tsx` before anything rewrites the address bar).
- **Desktop studio, stacked editor, phone viewer**: the three layouts in `docs/architecture.md` ("Layouts"): three columns; one scrolling column for a fine pointer at ≤ 900 px wide or ≤ 540 px tall; the view-only viewer for a coarse pointer at ≤ 940 px wide or ≤ 500 px tall (`NARROW_QUERY`).
- **Quiet view**: no final render running or shown, no pointer held on the viewport, no sculpt stroke, no camera input pending, and the latest view already drawn and sharpened, with no preview frame drawn in the last 160 ms (`SETTLE_MS` in `src/app/engine.ts`); `Engine.isQuiet()` reports it.
- **First lit frame**: the moment `window.__cairn.ready` becomes true.

## Requirements

### Requirement 1: The sample set

**User Story:** As a visitor, I want six finished, distinct landscapes to start from, so that I can see what Cairn does before I build anything myself.

_Traces to PRD: Sample gallery stretch goal ("6 ready scenes"); originality guardrails ("No copied icons, textures, presets, sample scenes or screenshots from the original")._

#### Acceptance Criteria

1. THE SYSTEM SHALL ship exactly six samples in `SAMPLE_SCENES`, each with a unique camelCase id, a non-empty name and a non-empty one-line description, in the order of `SAMPLE_IDS`.
2. THE SYSTEM SHALL build every sample scene as `normalizeScene(withOverrides(DEFAULT_SCENE, overrides))`, so that every value a sample does not set equals `DEFAULT_SCENE`'s value at that path, including values in fields that later specs add, with no edit to `src/scene/samples.ts` and no change to any sample test when such a field lands.
3. WHEN a sample is built THE SYSTEM SHALL keep every authored override value unchanged by `normalizeScene` (no clamping, wrapping or grid snapping), and the built scene SHALL be a fixed point of `normalizeScene`.
4. THE SYSTEM SHALL give no sample any brush strokes.
5. THE SYSTEM SHALL give each sample a combination of terrain preset, sky preset and material that neither another sample nor `DEFAULT_SCENE` uses.
6. WHEN a sample is encoded and decoded THE SYSTEM SHALL satisfy P1: `decodeScene(encodeScene(s.scene))` deep-equals `s.scene`.
7. WHEN a sample is opened at its own camera THE SYSTEM SHALL already have the eye above the water (`eyeAboveWater(s.scene)` is true).
8. THE SYSTEM SHALL keep every sample inside the render budgets on the dev machine's integrated GPU: at most 33 ms per preview frame on `render-test.html#bench&sample=<id>`, and a 1280 x 720 final render that reaches all 32 samples in under 20 s (target under 10 s) on `render-test.html#final&w=1280&h=720&sample=<id>`.
9. WHERE the atmosphere spec's fog and Air controls have shipped THE SYSTEM SHALL give at least two samples a non-default `sky.atmosphere`.
10. WHERE primitive objects have shipped THE SYSTEM SHALL place objects in at least two samples, with at most four objects and at most one `clearGlass` object in any sample.
11. THE SYSTEM SHALL contain only samples composed for Cairn: every name, description, seed and view is original and has a recorded look-dev render, nothing is taken from the bundled scenes of the program that inspired Cairn, and that program's name appears nowhere in `src/scene/samples.ts`, its tests or any interface string.

### Requirement 2: Opening a sample

**User Story:** As a visitor, I want one click on a sample to open it, so that I can explore a finished landscape at once and still get my own scene back.

_Traces to PRD: Sample gallery ("one click to open"); Interface rules ("Every change is visible in the preview within one frame, and every edit is one undo step")._

#### Acceptance Criteria

1. WHEN the user clicks a sample tile THE SYSTEM SHALL clear the object selection and replace the whole scene with that sample in one undo step, through `updateScene(() => withSample(sample))`, where `withSample` returns `keepEyeAboveWater(sample.scene)`, so no object of the sample is selected (Delete and the Objects controls act on nothing until the user picks one).
2. WHEN a sample opens THE SYSTEM SHALL rebuild the heightmap from the sample's terrain and draw the new preview on the next animation frame, with no render required.
3. WHEN a sample opens while a final render is running or a finished render is shown THE SYSTEM SHALL leave the render and return to the live preview, as any edit does.
4. WHEN a sample opens THE SYSTEM SHALL show the toast "Opened <name>. Undo returns to your scene."
5. WHILE the open scene equals a sample in everything but the camera THE SYSTEM SHALL show the sample's name in the top-bar scene readout and in the phone viewer's title, instead of "<terrain> · <sky>", and SHALL mark that sample's tile as the current one (`aria-current="true"`, lit like the active terrain preset tile).
6. WHEN the user opens the sample that is already open THE SYSTEM SHALL add no undo step and only bring the camera back to the sample's view.
7. WHEN a sample opens THE SYSTEM SHALL keep the strip open, so that another sample can be tried with one more click.

### Requirement 3: The Samples button and the strip

**User Story:** As a user, I want the samples one click away without anything covering the studio, so that I can start from one, compare a few, or ignore them and carry on.

_Traces to PRD: Sample gallery ("on the start screen"); the 60-second judge path ("Nothing on the path asks a question, opens a modal, or needs reading a help page"); Interface rules ("No placeholder panels and no dead buttons"; "Plain words in the interface"); app-shell requirement that every control is reachable by keyboard with a visible focus ring._

#### Acceptance Criteria

1. THE SYSTEM SHALL show a Samples button, with an icon drawn for Cairn and the label "Samples", as the first control of the top bar's action group in the desktop studio and the stacked editor, in every render phase and whether or not the strip was ever dismissed; at 560 px wide or less its label SHALL be visually hidden (the other top-bar pills' labels at 420 px or less) while it keeps "Samples" as its accessible name, so the wordmark and the actions stay on one row in the stacked editor at 480 and 360 px.
2. WHEN the user presses the Samples button THE SYSTEM SHALL show the strip if it is hidden and hide it if it is shown; the button SHALL report the strip's state with `aria-expanded`, name it with `aria-controls="samples-strip"` while it is shown, and look latched (lit) while it is shown.
3. WHILE the strip is shown THE SYSTEM SHALL present a region named "Samples" holding six tiles in `SAMPLE_IDS` order, each showing its thumbnail or placeholder with the sample's whole name on it (never cut short), and a close control named "Hide samples"; the region SHALL expose only the six tiles and the close control to assistive technology (the descriptions are read as the tiles' descriptions, not again as text).
4. WHILE the strip is shown THE SYSTEM SHALL place it as the first item of the stage, above the viewport's screen, so that it overlaps neither the screen, nor the top bar, nor either rack.
5. WHILE the strip is shown in the desktop studio at 1280 x 630, 1093 x 551 and 901 x 700 THE SYSTEM SHALL keep the top bar, both racks, the Samples button and Render on screen, unclipped and uncovered, with no rack scrolling, and the scene readout at least 240 px wide.
6. WHILE the strip is shown in the desktop studio at 1440 x 900, 1280 x 630 and 1093 x 551 THE SYSTEM SHALL keep the size of the 1280 x 720 frame rect on the preview (it may move), and a render SHALL still resolve exactly on the frame guides (within 2 px).
7. WHILE the six tiles at their smallest width (72 px) are wider than the strip THE SYSTEM SHALL scroll the tile row inside the strip, never the page.
8. WHILE the strip is shown in the stacked editor THE SYSTEM SHALL keep the screen at the height it has without the strip, growing the page instead, with its tiles at full size (72 px tall where the strip is wide enough) and its label shown also in a short window (1280 x 500), with no horizontal page scroll at 700 x 900 and 420 x 800, and at 800 x 900, 600 x 800, 480 x 800, 420 x 800 and 360 x 740 every top-bar control SHALL be on screen and uncovered with the top bar in at most two rows.
9. WHEN the user hides the strip with its close control, or with Escape, THE SYSTEM SHALL hide it and show the toast "Samples stay in the top bar."; WHEN the user hides it with the Samples button THE SYSTEM SHALL hide it without a toast.
10. WHEN the strip is shown from the Samples button THE SYSTEM SHALL move focus to its first tile; WHEN the strip hides while focus is inside it THE SYSTEM SHALL move focus to the Samples button; WHEN the strip is shown at page load THE SYSTEM SHALL not move focus.
11. WHEN the pointer or keyboard focus is on a sample tile THE SYSTEM SHALL show "<name>: <description> One click opens it; Undo returns to your scene." in the hint strip; each tile SHALL be a button named after its sample, with the description as its accessible description.
12. WHEN Escape is pressed THE SYSTEM SHALL do the first of these that applies, and only that: dismiss the copy-link fallback, leave a running or finished render, clear the object selection (once objects exist), hide the strip.
13. WHILE a final render is running or a finished render is shown THE SYSTEM SHALL keep the strip's tiles and the Samples button usable; opening a sample then leaves the render (Requirement 2.3).

### Requirement 4: The first visit

**User Story:** As a first-time visitor, I want the samples offered to me when I arrive with nothing open, but not when someone sent me a scene, so that the strip helps without getting in the way.

_Traces to PRD: Sample gallery ("on the start screen"); the 60-second judge path ("The first paint is a finished-looking scene"); Core flow step 6 (a link reopens the exact scene)._

#### Acceptance Criteria

1. WHEN the desktop studio or the stacked editor opens on a first visit and the page did not arrive on a link THE SYSTEM SHALL show the strip from the first layout of the page, so that the canvas has its final size before the first lit frame.
2. IF the page arrived on a link (readable or not) THEN THE SYSTEM SHALL start with the strip hidden for that page load, and arriving SHALL not write the dismissed key.
3. WHEN the user hides the strip (with its close control, Escape or the Samples button), or opens a sample, THE SYSTEM SHALL write the dismissed key.
4. WHEN the page loads with the dismissed key present THE SYSTEM SHALL start with the strip hidden; the Samples button SHALL still show it.
5. IF `localStorage` is unavailable or throws THEN THE SYSTEM SHALL treat the page load as a first visit, still hide the strip for that page load when asked, and never throw or log a console error.

### Requirement 5: Thumbnails

**User Story:** As a visitor, I want each tile to show the sample's own sky, water and material, so that I can choose by how the scene looks.

_Traces to PRD: Sample gallery; budgets in `.kiro/steering/tech.md` (first lit frame within 3 s, live preview at 30 fps or better); decisions.md item 8._

#### Acceptance Criteria

1. THE SYSTEM SHALL show each sample's thumbnail as a 256 x 144 still rendered from the sample's scene by the live renderer's scene shader, framed like the sample's 1280 x 720 render, so that it shows the sky, sun, haze, water and material, and the atmosphere and objects when the sample has them.
2. THE SYSTEM SHALL start no thumbnail work before the first lit frame, and the first lit frame of a first visit with the strip showing SHALL stay within 3 s on the built app with a fresh browser profile.
3. THE SYSTEM SHALL make thumbnails only while the strip is shown outside the phone viewer, one step per idle callback (the sample's heightmap in one callback, its still in a later one, its readback in a later one again), and start a heightmap or a still only while the view is quiet.
4. WHILE a sample's thumbnail is not ready THE SYSTEM SHALL show its placeholder, never a blank tile.
5. THE SYSTEM SHALL render each sample's still at most once per page load (hiding and showing the strip renders none again; a sample with objects may add one provisional still), and SHALL show a still on every tile within 3 s of the first lit frame while the view stays still, on the built app on the dev machine: the full still for a sample without objects, and for a sample with objects the full still or, while its objects program is still compiling, its provisional still, which the full still replaces once that program is linked.
   _Measured on Nov 29, verification round (built app, fresh profile, quiet machine): every tile shows a still 2.08-2.28 s after the first lit frame (the two samples with objects as provisional stills from 1.90-2.13 s); the full stills of those two follow 8.3-8.9 s after it, because the objects preview program compiles in the background after the plain final program so that a render pressed soon after load is not slowed (that order is kept). With a warm shader cache all six full stills take 0.7-1.5 s._
6. WHEN a still is rendered THE SYSTEM SHALL leave the live view untouched: nothing is drawn to the viewport canvas, the live heightmap, its GPU texture and the live scene uniforms are unchanged, and the remembered base terrain of the open scene is kept.
7. WHILE the view is not quiet, or the renderer cannot draw a still yet (a render is shown, the WebGL context is lost, or the shader program the sample needs is still compiling), THE SYSTEM SHALL wait and try again later without giving up; IF drawing, reading back or encoding a still fails THEN THE SYSTEM SHALL try again in a later idle callback, keep that sample's placeholder after three failed attempts, and log no console error.
8. WHILE the user orbits the camera right after the first lit frame THE SYSTEM SHALL keep the live preview at 30 fps or better and render no still.
9. THE SYSTEM SHALL keep one still, readback included, within 8 ms of main-thread time on the dev machine (`render-test.html#still=<id>`).

### Requirement 6: The phone viewer

**User Story:** As someone opening Cairn on a phone, I want the viewer to stay as simple as it is today, so that a shared scene opens cleanly on a small screen.

_Traces to PRD: Non-goals ("Editing on a phone. Opening a shared scene on a phone must still work.")._

#### Acceptance Criteria

1. WHILE the phone viewer is shown THE SYSTEM SHALL show neither the strip nor the Samples button, SHALL render no thumbnails, and Escape SHALL not hide a strip it cannot see.
2. WHEN a phone opens a link to a sample's scene THE SYSTEM SHALL open it as any shared scene, and its title SHALL show the sample's name (Requirement 2.5).
3. WHEN the layout changes to the phone viewer (a rotation or a resize) THE SYSTEM SHALL stop showing the strip without writing the dismissed key, and WHEN it changes back THE SYSTEM SHALL show the strip again if it was shown before.
4. WHILE the phone viewer is shown on a first visit THE SYSTEM SHALL keep its existing layout limits: at 844 x 390 touch the page does not scroll (`scrollHeight` ≤ 390) and the canvas stays at least 480 x 300; at 390 x 844 touch there is no sideways scroll.

### Requirement 7: Share links and undo

**User Story:** As a user who opened a sample, I want links and undo to behave exactly as they do for any other scene, so that the gallery adds no special cases.

_Traces to PRD: Export and share (Core flow step 6); property P1; Interface rules ("Camera moves are not edits: undo and redo leave the view where the user put it")._

#### Acceptance Criteria

1. WHEN the user copies a link after opening a sample THE SYSTEM SHALL encode the open scene with `sceneToUrl` like any scene, and the link SHALL reopen that same scene; no sample id or gallery state travels in a link.
2. WHEN a link to a sample's scene is opened THE SYSTEM SHALL load it through the normal path (`readSceneLink`, `normalizeScene`) with no special handling for samples.
3. WHEN the user presses Undo after opening a sample THE SYSTEM SHALL restore the previous scene's terrain, sky, material, water and every other field except the camera, which stays at the sample's view (the store's rule) and is lifted clear of the water by `undoKeepingView`; WHEN the user then presses Redo THE SYSTEM SHALL reopen the sample.

### Requirement 8: Budgets and compatibility

**User Story:** As the builder, I want the gallery to fit the budgets and checks the rest of Cairn keeps, so that adding it costs the judge path nothing.

_Traces to `.kiro/steering/tech.md` (Performance budgets: production bundle under 400 kB of JS gzipped; no external requests at runtime; `npm run e2e`)._

#### Acceptance Criteria

1. THE SYSTEM SHALL add no runtime dependency and keep the production JS under 400 kB gzipped, with the gallery's added size measured and recorded.
2. THE SYSTEM SHALL make no network request for the samples or their thumbnails: the sample data ships in the bundle and every thumbnail is rendered on the visitor's device.
3. THE SYSTEM SHALL keep every check that `scripts/e2e.mjs` had before this spec passing unchanged: the sections that existed before run as returning visitors (the dismissed key written before the page loads), so the strip never changes their layout.
