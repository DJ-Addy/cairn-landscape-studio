# Requirements: Export and share

## Introduction

A Cairn scene ends in two ways: as a PNG of the finished render, downloaded in one click, or as a link that reopens the exact scene in any browser, with no account and no server. The whole scene (terrain recipe and brush strokes, sky, sun, haze, material, water and camera) is compressed into the link itself, so sharing a landscape is as easy as pasting a URL.

This spec covers the PRD must-have **Export and share**, done when: "PNG download, plus a link that reopens the same scene." It is also the last step of the core flow: "Download the PNG, or copy a link that reopens the exact scene."

Property test from this spec: **P1** (link round-trip).

## Glossary

- **Share link**: the app URL with the scene in its hash, `#scene=<encoded>`.
- **Encoded scene**: the scene as JSON, deflated with fflate and written as base64url without padding.
- **Normalized scene**: the output of `normalizeScene`: every field present, in range and on its quantization grid.

## Requirements

### Requirement 1: Download the render as a PNG

**User Story:** As a user, I want to download my finished render with one click, so that I can use it as a wallpaper, album art or a backdrop.

_Traces to PRD: Export and share, "PNG download"; Core flow step 6._

#### Acceptance Criteria

1. WHEN a render job has finished THE SYSTEM SHALL offer a Download PNG action.
2. WHEN the user chooses Download PNG THE SYSTEM SHALL save the result of `RenderResult.toBlob()` as `cairn-<seed>.png`, at the render's full size (1280 x 720 by default).
3. WHEN the download starts THE SYSTEM SHALL create and release any object URL it uses, so repeated downloads do not leak memory.
4. WHILE no finished render exists THE SYSTEM SHALL not show a Download action, so there is never a dead button.

### Requirement 2: The link reproduces the scene exactly (P1)

**User Story:** As a user, I want a link that reopens exactly what I made, so that the person I send it to sees my landscape, not an approximation.

_Traces to PRD: Export and share, "a link that reopens the same scene"; PRD property "Saving a scene to a link and loading it back gives the same scene."_

#### Acceptance Criteria

1. WHEN any normalized scene `s` is encoded and decoded THE SYSTEM SHALL return a scene that deep-equals `s`: `decodeScene(encodeScene(s))` equals `s`. **(Property P1, `src/scene/serialize.test.ts`.)**
2. WHEN a scene is encoded THE SYSTEM SHALL include the terrain seed, preset and every brush stroke, the sky preset, sun and haze, the material, the water toggle and level, and the camera.
3. WHEN a scene is encoded THE SYSTEM SHALL produce only URL-safe characters (base64url, no padding), so the link survives chat apps and email.
4. WHEN a scene with no brush strokes is encoded THE SYSTEM SHALL produce a hash under 400 characters.

### Requirement 3: Copy the link

**User Story:** As a user, I want one button that puts the link on my clipboard, so that sharing takes one click.

_Traces to PRD: Core flow step 6, "copy a link that reopens the exact scene"._

#### Acceptance Criteria

1. WHEN the user chooses Copy link THE SYSTEM SHALL build the URL with `sceneToUrl(scene)` and write it to the clipboard.
2. WHEN the copy succeeds THE SYSTEM SHALL confirm it with a short, non-blocking message.
3. IF the clipboard is unavailable or blocked THEN THE SYSTEM SHALL show the link in a selectable field with a way to dismiss it, instead of failing silently.
4. WHEN Copy link is used THE SYSTEM SHALL work in the editor and in the result view, without needing a render first.

### Requirement 4: Open a shared link

**User Story:** As someone who received a link, I want it to open straight into the scene, so that I see the landscape without any setup.

_Traces to PRD: Export and share; Non-goals, "Opening a shared scene on a phone should still work."_

#### Acceptance Criteria

1. WHEN the page loads with a valid `#scene=` hash THE SYSTEM SHALL start from that scene (`sceneFromLocation()`) instead of the default scene.
2. WHEN a shared scene loads THE SYSTEM SHALL rebuild the same heightmap from its seed, preset and strokes and render the same view.
3. WHEN a shared link is opened on a phone THE SYSTEM SHALL show the scene and let the viewer render and download it (see the app-shell spec for the phone layout).
4. WHEN a shared scene has loaded THE SYSTEM SHALL let the user keep editing it like any other scene, with the loaded scene as the first undo state.

### Requirement 5: Bad links fail softly

**User Story:** As a user who pasted a truncated or mangled link, I want the app to still open, so that a bad link never shows me a broken page.

_Traces to PRD: Goals, "no placeholder panels or dead buttons"; Risks, "A broken link at judging"._

#### Acceptance Criteria

1. IF the hash cannot be decoded (bad base64, bad deflate data, bad JSON) THEN THE SYSTEM SHALL return `null` from `decodeScene`, open the default scene and tell the user briefly that the link could not be read.
2. IF the decoded scene has missing, extra or out-of-range fields THEN THE SYSTEM SHALL normalize it with `normalizeScene` and open the result.
3. WHEN any string is passed to `decodeScene` THE SYSTEM SHALL never throw.

### Requirement 6: Privacy

**User Story:** As a user, I want my scenes to stay mine, so that nothing is uploaded when I share.

_Traces to PRD: Non-goals, "Accounts, cloud storage or any backend."_

#### Acceptance Criteria

1. WHEN a link is created or opened THE SYSTEM SHALL make no network request; the scene lives only in the URL hash, which browsers do not send to servers.
2. WHEN a PNG is downloaded THE SYSTEM SHALL create it entirely in the browser.
