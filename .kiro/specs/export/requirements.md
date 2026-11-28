# Requirements: Export and share

## Introduction

A Cairn scene ends in two ways: as a PNG of the finished render, downloaded in one click, or as a link that reopens the exact scene in any browser, with no account and no server. The whole scene (terrain recipe and brush strokes, sky, sun, haze, material, water and camera) is compressed into the link itself, so sharing a landscape is as easy as pasting a URL.

This spec covers the PRD must-have **Export and share**, done when: "PNG download, plus a link that reopens the same scene." It is also the last step of the core flow: "Download the PNG, or copy a link that reopens the exact scene."

Property test from this spec: **P1** (link round-trip).

## Glossary

- **Share link**: the app URL with the scene in its hash, `#scene=<encoded>`.
- **Encoded scene**: the scene as JSON, deflated with fflate against a frozen preset dictionary (`LINK_DICTIONARY`) and written as base64url without padding.
- **Link format**: the encoding above. It is frozen: links already shared must keep opening, so `LINK_DICTIONARY` is never edited (`GOLDEN_PAYLOAD` in `src/scene/serialize.test.ts` pins it).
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
4. WHEN a scene with no brush strokes is encoded THE SYSTEM SHALL produce a hash under 400 characters (the default scene encodes to at most 64).
5. WHEN a link made with an earlier build is opened THE SYSTEM SHALL decode it to the same scene, because the link format and its dictionary never change.

### Requirement 3: Copy the link

**User Story:** As a user, I want one button that puts the link on my clipboard, so that sharing takes one click.

_Traces to PRD: Core flow step 6, "copy a link that reopens the exact scene"._

#### Acceptance Criteria

1. WHEN the user chooses Copy link THE SYSTEM SHALL build the URL with `sceneToUrl(scene)` and write it to the clipboard.
2. WHEN the copy succeeds THE SYSTEM SHALL confirm it with a short, non-blocking message.
3. IF the clipboard is unavailable or blocked THEN THE SYSTEM SHALL show the link in a selectable field with a way to dismiss it, instead of failing silently; on a touch screen it SHALL say to press and hold the link to copy it, and offer a Share button where the browser has one.
4. WHEN Copy link is used THE SYSTEM SHALL work in the editor and in the result view, without needing a render first.

### Requirement 4: Open a shared link

**User Story:** As someone who received a link, I want it to open straight into the scene, so that I see the landscape without any setup.

_Traces to PRD: Export and share; Non-goals, "Opening a shared scene on a phone should still work."_

#### Acceptance Criteria

1. WHEN the page loads with a valid `#scene=` hash THE SYSTEM SHALL start from that scene (`sceneFromLocation()`) instead of the default scene.
2. WHEN a shared scene loads THE SYSTEM SHALL rebuild the same heightmap from its seed, preset and strokes and render the same view.
3. WHEN a shared link is opened on a phone THE SYSTEM SHALL show the scene and let the viewer render and download it (see the app-shell spec for the phone layout).
4. WHEN a shared scene has loaded THE SYSTEM SHALL let the user keep editing it like any other scene, with the loaded scene as the first undo state.
5. WHILE the user edits THE SYSTEM SHALL keep the address bar's `#scene=` hash on the open scene (replaced 700 ms after the last change, without adding history entries), so a reload or a copied address reopens what is on screen.
6. WHEN a readable `#scene=` link is pasted into an open tab THE SYSTEM SHALL load it as one undo entry.

### Requirement 5: Bad links fail softly

**User Story:** As a user who pasted a truncated or mangled link, I want the app to still open, so that a bad link never shows me a broken page.

_Traces to PRD: Goals, "no placeholder panels or dead buttons"; Risks, "A broken link at judging"._

#### Acceptance Criteria

1. IF the hash cannot be decoded at page load (bad base64, bad deflate data, bad JSON, a link cut short) THEN THE SYSTEM SHALL return `null` from `decodeScene` (`readSceneLink` reports `invalid`), open the default scene, say "That link could not be read, so Cairn opened the default scene." in a toast, and clear the bad hash from the address bar.
2. IF the decoded scene has missing, extra or out-of-range fields THEN THE SYSTEM SHALL normalize it with `normalizeScene` and open the result.
3. WHEN any string is passed to `decodeScene` THE SYSTEM SHALL never throw.
4. IF a link arrives with characters outside the base64url alphabet glued to either end (the `.`, `,`, `)`, `>`, quotes and spaces that chat apps add) THEN THE SYSTEM SHALL ignore them and open the scene, without dropping any payload character, and SHALL show the clean link in the address bar.
5. IF an unreadable `#scene=` link is pasted into an open tab THEN THE SYSTEM SHALL keep the scene that is open, say "That link could not be read, so Cairn kept the scene you had open." and put the open scene's link back in the address bar (the bare address when the open scene is the default one).

### Requirement 6: Privacy

**User Story:** As a user, I want my scenes to stay mine, so that nothing is uploaded when I share.

_Traces to PRD: Non-goals, "Accounts, cloud storage or any backend."_

#### Acceptance Criteria

1. WHEN a link is created or opened THE SYSTEM SHALL make no network request; the scene lives only in the URL hash, which browsers do not send to servers.
2. WHEN a PNG is downloaded THE SYSTEM SHALL create it entirely in the browser.
