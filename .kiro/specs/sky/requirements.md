# Requirements: Sky and light

## Introduction

The sky sets the mood of every Cairn image. The user drags a glowing sun across a sky dome control to light the terrain from any direction and height, thickens or clears the air with a haze slider, and switches the whole atmosphere with one click between a clear day and three dramatic presets: dusk, storm and blood moon. Light, shadows and haze in the preview and in the final render always agree with the dome.

This spec covers the PRD must-have **Sky and light**, done when: "Sun moved on a dome control, a haze slider, and 3 sky presets (dusk, storm, blood moon)."

## Glossary

- **Sky dome control**: a round control showing the sky from above, zenith at the centre and the horizon at the rim, with a draggable sun.
- **Azimuth, elevation**: the sun's direction in degrees; the direction towards the sun is `(sin az · cos el, sin el, cos az · cos el)` (`sunDirection` in `src/scene/math.ts`).
- **Haze**: atmospheric density in [0, 1], from crystal clear to thick haze.
- **Sky preset**: a named atmosphere (`SkyPresetId`: `clear`, `dusk`, `storm`, `bloodMoon`) with sky colours, light colours and a suggested sun and haze.

## Requirements

### Requirement 1: Move the sun on a dome control

**User Story:** As a user, I want to drag the sun across a sky dome, so that I can light my landscape from any side and at any time of day without typing angles.

_Traces to PRD: Sky and light, "Sun moved on a dome control"._

#### Acceptance Criteria

1. WHEN the user drags the sun on the dome THE SYSTEM SHALL set the sun's azimuth from the drag direction around the centre and its elevation from the distance to the centre (centre = straight overhead, rim = horizon).
2. WHEN the sun moves THE SYSTEM SHALL keep the azimuth within [0, 360) and the elevation within [`SUN_ELEVATION_MIN`, `SUN_ELEVATION_MAX`] (-4 to 89 degrees).
3. WHEN the sun moves THE SYSTEM SHALL update lighting and shadows in the live preview within one frame.
4. WHEN the user finishes one drag of the sun THE SYSTEM SHALL record the whole drag as one undo step.
5. WHILE the camera orbits THE SYSTEM SHALL draw the dome heading-up as seen from the camera, so that the top of the dome is the direction the camera faces and the sun's position on the dome matches where the light comes from in the preview.
6. WHEN the dome has keyboard focus and the user presses the arrow keys THE SYSTEM SHALL nudge the sun around the dome (Right turns it clockwise on the dome, Left anticlockwise) and its elevation (Up, Down) in small steps, with larger steps while Shift is held.
7. THE SYSTEM SHALL label the dome like a compass seen from above, with N, E, S and W running clockwise, and SHALL show the sun's compass point, bearing and elevation in a readout (for example "S 190° · el 12°") and to assistive technology.

### Requirement 2: Sky presets: dusk, storm and blood moon

**User Story:** As a user, I want to switch the whole atmosphere with one click, so that I can try a dramatic mood without tuning colours myself.

_Traces to PRD: Sky and light, "3 sky presets (dusk, storm, blood moon)"._

#### Acceptance Criteria

1. THE SYSTEM SHALL offer the sky presets `clear` (the default daytime look), `dusk`, `storm` and `bloodMoon`, each with a label and a small sky-dome swatch drawn by Cairn.
2. WHEN the user picks a sky preset THE SYSTEM SHALL apply its sky colours, light colour, ambient light and haze colour, and set the sun and haze to the preset's suggested values, composed for the default camera: the sun's azimuth keeps the same angle from the current camera yaw, and a light composed to sit in the frame (the blood moon) is lowered as the camera tilts down so it stays in view.
3. WHEN the user picks a sky preset THE SYSTEM SHALL record it as one undo step, so undo restores the previous preset, sun and haze together.
4. WHEN a preset has been applied THE SYSTEM SHALL let the user move the sun and change the haze freely without leaving the preset.
5. WHEN each preset is rendered with the default scene THE SYSTEM SHALL produce a clearly different mood: warm low light at dusk, dark heavy air in a storm, a crimson night under the blood moon.

### Requirement 3: Haze slider

**User Story:** As a user, I want to control how hazy the air is, so that I can add depth to distant mountains or make the scene crisp.

_Traces to PRD: Sky and light, "a haze slider"._

#### Acceptance Criteria

1. WHEN the user moves the haze slider THE SYSTEM SHALL set haze within [`HAZE_MIN`, `HAZE_MAX`] (0 to 1) and update the preview within one frame.
2. WHEN haze increases THE SYSTEM SHALL fade distant terrain and water further towards the preset's haze colour, with near terrain changing least.
3. WHEN the user finishes one slider drag THE SYSTEM SHALL record it as one undo step.

### Requirement 4: Sky shading in the renderer

**User Story:** As a user, I want a sky that looks like a sky, so that the terrain sits in a believable world instead of in front of a flat colour.

_Traces to PRD: Sky and light; Progressive render, "with shadows, haze and reflections"._

#### Acceptance Criteria

1. WHEN a ray misses the terrain THE SYSTEM SHALL shade it with the preset's zenith-to-horizon gradient and a visible sun or moon disc with a glow.
2. WHEN the sun is below the horizon THE SYSTEM SHALL hide its disc and keep the scene lit only by sky and ambient light, without black or NaN pixels.
3. WHEN terrain is lit THE SYSTEM SHALL use the sun direction from `sunDirection(scene.sky.sun)`, the same convention the dome uses.
4. WHEN the preview and the final render show the same scene THE SYSTEM SHALL produce the same sky, sun and haze in both, because both use one shader.

### Requirement 5: Sky state travels with the scene

**User Story:** As a user who shares a link, I want the sky I chose to come with it, so that the person who opens it sees the same light.

_Traces to PRD: Export and share, "a link that reopens the same scene"._

#### Acceptance Criteria

1. WHEN a scene is saved to a link and loaded back THE SYSTEM SHALL restore the sky preset, sun azimuth, sun elevation and haze exactly (covered by property P1 in the export spec).
2. IF a loaded scene holds an unknown sky preset, an out-of-range elevation or haze, or an azimuth outside [0, 360) THEN THE SYSTEM SHALL normalize it (default preset, clamp, wrap) instead of failing.
