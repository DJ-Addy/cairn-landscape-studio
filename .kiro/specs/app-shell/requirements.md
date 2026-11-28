# Requirements: App shell

## Introduction

The app shell is the studio itself: one dark, tactile workspace in the spirit of the classic 1990s landscape programs, built around a large live viewport. It boots straight into a finished-looking scene, puts every tool of the core flow within one click, answers the keyboard and the mouse like a desktop application, keeps an undo history of every edit, and falls back to a simple viewer on a phone so a shared link always opens. Its job is to make the 60-second path, from first visit to downloaded PNG, feel effortless.

This spec covers the PRD goals that cut across features: the core flow end to end, "no placeholder panels or dead buttons", "a tactile interface in the spirit of the original", and the non-goal note "Editing on a phone. Opening a shared scene on a phone should still work."

## Glossary

- **Viewport**: the canvas area that shows the live preview, the render in progress and the result.
- **Tool**: the active pointer tool, one of `orbit`, `raise`, `lower`, `smooth`.
- **Edit**: any user change to the scene: preset, randomize, stroke, sun, sky preset, haze, material, water.
- **Viewer layout**: the reduced phone layout for opening shared scenes.

## Requirements

### Requirement 1: Open straight into a lit scene

**User Story:** As a judge, I want the first screen to already look like a finished landscape, so that I understand the product before I touch anything.

_Traces to PRD: Core flow step 1, "Open the URL. A default scene loads already lit, with a live preview."_

#### Acceptance Criteria

1. WHEN the page loads without a scene link THE SYSTEM SHALL show `DEFAULT_SCENE` already lit in the live preview, with no sign-in, dialog or tutorial in the way.
2. WHEN the first preview frame has been drawn THE SYSTEM SHALL set `window.__cairn = { ready: true, ... }`.
3. WHEN the page loads on the target laptop THE SYSTEM SHALL show the first lit frame within 3 seconds on a warm cache.
4. IF WebGL2 is not available THEN THE SYSTEM SHALL show a friendly message that names what is missing and what to try (a current desktop browser, hardware acceleration on), and set `window.__cairn = { ready: false, error }`.

### Requirement 2: A complete, tactile studio layout

**User Story:** As a user, I want every part of the flow laid out in one workspace that feels like a real landscape studio, so that I can make an image without hunting through menus.

_Traces to PRD: Goals, "The interface is finished enough to compete on Design, with no placeholder panels or dead buttons"; Design, "a tactile interface in the spirit of the original"._

#### Acceptance Criteria

1. THE SYSTEM SHALL show the viewport as the largest element, with controls for terrain, sculpting, sky and sun, material and water, and render and share around it.
2. WHEN the window is at least 1280 x 720 THE SYSTEM SHALL show every control of the core flow without scrolling the page.
3. THE SYSTEM SHALL show no placeholder panel and no control that does nothing; a control that cannot act right now is visibly disabled and says why in its tooltip.
4. THE SYSTEM SHALL draw the interface in Cairn's own late-1990s studio style: dark bevelled panels, recessed controls, glossy material spheres, a sky dome for the sun and one warm accent colour, as described in `.kiro/steering/look.md`.
5. THE SYSTEM SHALL use only Cairn's own name, logo, icons and artwork, and SHALL not show the name of the program that inspired it anywhere in the interface.

### Requirement 3: Camera and pointer interaction

**User Story:** As a user, I want to orbit and zoom with the mouse the way desktop 3D tools work, so that I can frame the shot without thinking about controls.

_Traces to PRD: Live preview, "Orbit and zoom"._

#### Acceptance Criteria

1. WHEN the user drags in the viewport with the Orbit tool THE SYSTEM SHALL orbit the camera around the terrain centre.
2. WHEN the user right-drags or Alt-drags in the viewport with any tool THE SYSTEM SHALL orbit the camera, so sculpting never needs a tool switch to change the view.
3. WHEN the user turns the mouse wheel over the viewport THE SYSTEM SHALL zoom by changing the camera distance, without scrolling the page.
4. WHEN the camera moves THE SYSTEM SHALL keep pitch within [`CAMERA_PITCH_MIN`, `CAMERA_PITCH_MAX`] and distance within [`CAMERA_DISTANCE_MIN`, `CAMERA_DISTANCE_MAX`].
5. WHEN the user drags in the viewport with a sculpt tool THE SYSTEM SHALL sculpt under the pointer as specified in the terrain spec.
6. WHEN the user chooses Reset view THE SYSTEM SHALL return the camera to the default yaw and field of view, with the tilt and distance of the current terrain preset's framing.

### Requirement 4: Keyboard shortcuts

**User Story:** As a returning user, I want keyboard shortcuts for the actions I repeat, so that I can work quickly.

_Traces to PRD: Core flow; Design, "a complete, polished product"._

#### Acceptance Criteria

1. WHEN the user presses `1`, `2`, `3` or `4` THE SYSTEM SHALL select the Orbit, Raise, Lower or Smooth tool.
2. WHEN the user presses `[` or `]` THE SYSTEM SHALL decrease or increase the brush size within its range.
3. WHEN the user presses `R` THE SYSTEM SHALL start a render.
4. WHEN the user presses `Esc` during a render THE SYSTEM SHALL cancel it.
5. WHEN the user presses `Ctrl+Z` THE SYSTEM SHALL undo the last edit.
6. WHEN the user presses `Ctrl+Shift+Z` or `Ctrl+Y` THE SYSTEM SHALL redo the last undone edit.
7. WHILE focus is in a text field THE SYSTEM SHALL leave these keys to the field.
8. THE SYSTEM SHALL show each control's shortcut in its tooltip.

### Requirement 5: Undo and redo

**User Story:** As a user, I want to undo any edit, so that I can experiment freely without fear of losing a good scene.

_Traces to PRD: Design, "a complete, polished product"; Sculpt brush._

#### Acceptance Criteria

1. WHEN the user makes an edit THE SYSTEM SHALL record it as one undo step; continuous gestures (a slider drag, a sun drag, a brush stroke) SHALL each be one step, using `coalesceKey` for updates within 800 ms.
2. WHEN the user undoes or redoes THE SYSTEM SHALL restore the exact previous or next scene, rebuilding the heightmap when the terrain recipe changed.
3. WHILE there is nothing to undo or redo THE SYSTEM SHALL show the corresponding button as disabled (`useHistory()`).
4. WHEN the user makes a new edit after undoing THE SYSTEM SHALL drop the redo history.

### Requirement 6: Render, result and share in the shell

**User Story:** As a user, I want the render, the download and the link in one obvious place, so that the end of the flow takes two clicks.

_Traces to PRD: Core flow steps 5 and 6; Progressive render; Export and share._

#### Acceptance Criteria

1. THE SYSTEM SHALL show a prominent Render button on the first screen.
2. WHILE a render runs THE SYSTEM SHALL show the pass name, a progress bar, the sample count and the elapsed time, with a Cancel button, and keep the interface responsive.
3. WHEN a render finishes THE SYSTEM SHALL show the result with Download PNG, Copy link and a way back to editing.
4. WHEN the user goes back to editing THE SYSTEM SHALL return to the live preview with the scene unchanged.
5. THE SYSTEM SHALL show the current preview frame time in a status strip, so performance is visible.

### Requirement 7: Phone viewer

**User Story:** As someone opening a shared scene on a phone, I want to see and render it, so that a link sent in a chat works wherever it is opened.

_Traces to PRD: Non-goals, "Editing on a phone. Opening a shared scene on a phone should still work."_

#### Acceptance Criteria

1. WHEN the app opens on a phone-sized viewport THE SYSTEM SHALL show a viewer layout: the scene filling the width, with Render, Download PNG and Copy link.
2. WHEN the user drags with one finger in the viewer THE SYSTEM SHALL orbit the camera, without scrolling or zooming the page.
3. WHILE in the viewer layout THE SYSTEM SHALL hide the editing panels and say briefly that editing needs a larger screen.
4. WHEN a final render runs on a phone THE SYSTEM SHALL complete it or let the user cancel it, without freezing the page.

### Requirement 8: Accessible and calm

**User Story:** As a keyboard or screen-reader user, I want to reach and understand every control, so that the studio is usable without a mouse.

_Traces to PRD: Design, "a complete, polished product"._

#### Acceptance Criteria

1. THE SYSTEM SHALL make every control reachable by keyboard with a visible focus ring, and give icon-only buttons an accessible name.
2. WHEN a slider, toggle or picker changes THE SYSTEM SHALL expose its current value to assistive technology.
3. WHILE the user prefers reduced motion THE SYSTEM SHALL turn off decorative animation (the render reveal itself remains).
