# Requirements: Live preview and progressive render

## Introduction

The renderer is Cairn's centrepiece. A heightfield ray marcher in a single WebGL2 fragment shader draws a live preview that follows every orbit, zoom and brush stroke, and, when the user presses Render, resolves a 1280 x 720 frame with shadows, haze and reflections pass by pass: chunky 16-pixel blocks, then 4-pixel blocks, then full resolution, then a sharpening image as jittered samples accumulate. The preview and the final frame share one shader, so what the user sees while editing is what the render delivers.

This spec covers two PRD must-haves:

- **Live preview**, done when: "Orbit and zoom at 30 fps or better on an integrated GPU."
- **Progressive render**, done when: "A 1280 x 720 frame with shadows, haze and reflections resolves coarse to fine in under 20 seconds, and can be cancelled."

## Glossary

- **Preview**: the interactive view, one centred sample per pixel at a preview scale of the canvas resolution.
- **Final render** (render job): a frozen copy of the scene rendered at 1280 x 720 in passes, with jittered samples accumulated in a float buffer.
- **Pass / stage**: `coarse` (1/16 linear resolution, 16 px blocks), `medium` (1/4, 4 px blocks), `full`, `refine` (extra samples), then `done` or `cancelled`.
- **Tile**: a rectangle of the output drawn in one animation frame.

## Requirements

### Requirement 1: One shader for preview and final

**User Story:** As a user, I want the final image to look like the preview I tuned, so that I never render twice to fix a surprise.

_Traces to PRD: Technical approach, "The live preview uses the same shader with a lower step count and no extra samples, so the preview and the final frame cannot drift apart."_

#### Acceptance Criteria

1. THE SYSTEM SHALL draw the preview and every final-render pass with the same fragment shader source.
2. WHEN the preview and the final render show the same scene THE SYSTEM SHALL differ only in quality settings (step counts, noise octaves, shadow precision), sample count and jitter, resolution, and the preview's wider view around the frame (Requirement 2.7), never in shading.

### Requirement 2: Live preview at 30 fps

**User Story:** As a user, I want to orbit and zoom around my landscape smoothly, so that I can find the shot before I render it.

_Traces to PRD: Live preview, "Orbit and zoom at 30 fps or better on an integrated GPU"._

#### Acceptance Criteria

1. WHILE the user orbits or zooms THE SYSTEM SHALL draw the preview at 30 frames per second or better on an integrated GPU at the default preview scale.
2. WHEN the scene, the heightmap, the camera, the canvas size or the brush cursor changes THE SYSTEM SHALL draw a new preview frame on the next animation frame.
3. WHILE nothing changes and the pointer is not interacting THE SYSTEM SHALL not redraw, so an idle tab costs no GPU time.
4. WHEN the user chooses a preview scale THE SYSTEM SHALL render the preview at that fraction of the device pixels (`setPreviewScale`, 0.25 to 1) and upscale it to fill the viewport.
5. WHEN the canvas is resized or moved to a screen with a different pixel ratio THE SYSTEM SHALL match the canvas resolution to its client size times `devicePixelRatio` (`resize`).
6. WHEN asked for stats THE SYSTEM SHALL report the recent preview frame time in milliseconds (`getStats().previewMs`).
7. WHILE the preview's canvas has a different shape from the 1280 x 720 final frame THE SYSTEM SHALL widen the preview's field of view by `frameFit(...).fovScale`, so the largest centred 16:9 rect of the canvas (`getFrameFit()`) shows exactly what the final render shows, with more of the same world around it.

### Requirement 3: Ray-marched terrain with shadows

**User Story:** As a user, I want mountains that cast shadows across valleys, so that the light has shape and the image has depth.

_Traces to PRD: Progressive render, "with shadows"._

#### Acceptance Criteria

1. WHEN a camera ray is cast THE SYSTEM SHALL march it against the heightfield, find the first surface crossing and refine it, so silhouettes are clean at grazing angles.
2. WHEN a surface point is shaded THE SYSTEM SHALL march a shadow ray towards the sun and darken points that are occluded, with softened shadow edges.
3. WHEN a ray leaves the terrain's bounds or exceeds its step budget THE SYSTEM SHALL shade the sky (or the water, see the materials spec) instead of leaving a hole.
4. WHEN the brush cursor is set THE SYSTEM SHALL draw it as a ring on the terrain surface at the given uv and radius, in the preview only.

### Requirement 4: Haze and reflections in every frame

**User Story:** As a user, I want the final image to include the atmosphere and the water reflections I saw in the preview, so that the render is the finished picture.

_Traces to PRD: Progressive render, "with shadows, haze and reflections"._

#### Acceptance Criteria

1. WHEN a pixel is shaded THE SYSTEM SHALL apply haze by distance and height, as specified in the sky spec.
2. WHEN water is on and a ray hits it THE SYSTEM SHALL shade the reflection, as specified in the materials spec, in the preview and in every final pass.

### Requirement 5: Progressive final render, coarse to fine

**User Story:** As a user, I want to watch my image resolve from blocks to a crisp frame, so that rendering feels like an event and I see the result early.

_Traces to PRD: Progressive render, "A 1280 x 720 frame ... resolves coarse to fine in under 20 seconds"; Core flow step 5._

#### Acceptance Criteria

1. WHEN the user starts a render THE SYSTEM SHALL freeze a copy of the scene and the heightmap, so later edits do not change the job.
2. WHEN a render job runs THE SYSTEM SHALL draw the frame in tiles at 1/16 linear resolution, then 1/4, then full resolution, then add jittered samples per pixel into a float accumulation buffer until `FINAL_RENDER_SAMPLES` (32) is reached or another sample would overrun the job's time budget (`timeBudgetMs`, 18 s of active render time by default), and report the samples it reached.
3. WHEN each pass completes THE SYSTEM SHALL show its result immediately, with the blocks of the coarse passes visible until finer tiles replace them.
4. WHEN a render job runs on an integrated GPU THE SYSTEM SHALL complete a 1280 x 720 frame with all samples in under 20 seconds.
5. WHILE a job runs THE SYSTEM SHALL report progress through `onProgress` with the stage, overall progress (0 to 1, never decreasing), samples done, target samples and elapsed milliseconds of active render time (time in a hidden tab is not counted, and a stalled gap between frames counts at most 250 ms).
6. WHILE the job is running or showing its result THE SYSTEM SHALL show the render in exactly the frame rect the preview marks (`getFrameFit()`), so pressing Render keeps the subject the same size in the same place.

### Requirement 6: Responsive and cancellable

**User Story:** As a user, I want to stop a render that I no longer want, so that I can keep editing without waiting.

_Traces to PRD: Progressive render, "and can be cancelled"; Technical approach step 4, "Spread the work across animation frames so the interface stays responsive and Cancel works."_

#### Acceptance Criteria

1. WHILE a render job runs THE SYSTEM SHALL spread its tiles across animation frames, so the interface keeps responding to the pointer and the keyboard.
2. WHEN the user cancels (the Cancel button or `Esc`) THE SYSTEM SHALL stop the job before its next tile, resolve `job.done` with `null`, report the `cancelled` stage and return to the preview.
3. WHEN a new render is started while one is running THE SYSTEM SHALL cancel the old job first.

### Requirement 7: Render result

**User Story:** As a user, I want the finished frame as a real image file, so that I can keep it, post it or print it.

_Traces to PRD: Technical approach step 5, "Read back the framebuffer and offer the PNG"; Export and share._

#### Acceptance Criteria

1. WHEN a render job completes THE SYSTEM SHALL resolve `job.done` with a `RenderResult` giving the width, height, samples and elapsed time.
2. WHEN `toBlob()` is called on a result THE SYSTEM SHALL return a PNG of exactly the job's width and height, matching what the viewport shows, upright and in sRGB.
3. WHEN the user leaves the result view THE SYSTEM SHALL return to the live preview (`showPreview`) with the current scene.

### Requirement 8: Graceful failure

**User Story:** As a judge on an unusual machine, I want a clear message if the renderer cannot run, so that I know what to try instead of staring at a blank page.

_Traces to PRD: Goals, "The core loop works end to end in desktop Chrome on a mid-range laptop"._

#### Acceptance Criteria

1. WHEN WebGL2 is not available THE SYSTEM SHALL report it through `CairnRenderer.isSupported()` returning false, and the constructor SHALL throw an `Error` with a human-readable message.
2. IF a shader fails to compile or link THEN THE SYSTEM SHALL log the shader name and info log with `console.error` and set `window.__cairn = { ready: false, error }`.
3. IF the float accumulation buffer is not supported THEN THE SYSTEM SHALL fall back to a supported format and still finish the render.
4. IF the WebGL context is lost THEN THE SYSTEM SHALL stop drawing without throwing, cancel a render in progress back to the preview, and keep a finished result; WHEN the context is restored THE SYSTEM SHALL rebuild its GPU state and show the preview, or the kept result, again.
