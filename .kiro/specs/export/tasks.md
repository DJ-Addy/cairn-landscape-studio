# Implementation Plan: Export and share

Tick a task only when its code is in and its tests or checks pass.

- [x] 1. Scene normalization (shared with the app-shell spec)
  - [x] 1.1 `normalizeScene`: fill gaps from `DEFAULT_SCENE`, clamp ranges, wrap angles, quantize strokes, cap the strokes at 60 000 points and 20 000 000 units of replay work, never throw
    - _Requirements: 5.2, 5.3_
  - [x] 1.2 Unit-test idempotence and ranges in `src/scene/validate.test.ts`
    - _Requirements: 5.2_

- [x] 2. Share link encoding
  - [x] 2.1 `encodeScene`: JSON → fflate deflate against the frozen `LINK_DICTIONARY` → base64url without padding; `GOLDEN_PAYLOAD` test pins the format
    - _Requirements: 2.2, 2.3, 2.5_
  - [x] 2.2 `decodeScene`: ignore non-base64url junk at either end, reverse each step inside guards, return `null` on garbage, normalize the result; `readSceneLink` for `none` / `ok` / `invalid`
    - _Requirements: 5.1, 5.2, 5.3, 5.4_
  - [x] 2.3 `sceneToUrl` and `sceneFromLocation` for `#scene=` hashes
    - _Requirements: 3.1, 4.1_
  - [x] 2.4 Write property test **P1** in `src/scene/serialize.test.ts`: `decodeScene(encodeScene(s))` deep-equals `s` for arbitrary normalized scenes, including scenes with strokes
    - _Requirements: 2.1, 2.2_
  - [x] 2.5 Write tests for garbage input (never throws), URL-safe output and the default scene's hash length (under 400 characters)
    - _Requirements: 2.3, 2.4, 5.3_

- [x] 3. PNG download
  - [x] 3.1 `downloadBlob(blob, filename)` in `src/export/`, revoking the object URL after the click
    - _Requirements: 1.2, 1.3_
  - [x] 3.2 Wire Download PNG in the result view to `RenderResult.toBlob()` with the name `cairn-<seed>.png`; show the action only when a result exists
    - _Requirements: 1.1, 1.2, 1.4_

- [x] 4. Copy link
  - [x] 4.1 `copyText(text)` with the async clipboard API, reporting failure instead of throwing
    - _Requirements: 3.1, 3.3_
  - [x] 4.2 Copy link in the editor and the result view: confirmation message on success, selectable fallback field on failure (with touch instructions and Share where available; checked with the clipboard blocked)
    - _Requirements: 3.2, 3.3, 3.4_

- [x] 5. Opening links
  - [x] 5.1 Boot from `initialScene()` (`sceneFromLocation() ?? DEFAULT_SCENE`) and rebuild the heightmap from the loaded terrain
    - _Requirements: 4.1, 4.2, 4.4_
  - [x] 5.2 Notice when a link could not be read, then continue with the default scene and clear the bad hash (e2e "a garbage #scene= link opens the default scene, says so in a toast, and clears the bad hash")
    - _Requirements: 5.1_
  - [x] 5.3 Keep the address bar on the open scene (`src/app/urlSync.ts`, 700 ms after the last change) and show the clean link when one arrived decorated (e2e "a share link with a trailing '.' ... the address bar drops the '.'")
    - _Requirements: 4.5, 5.4_
  - [x] 5.4 Links pasted into an open tab: a readable one loads as one undo entry, an unreadable one keeps the scene with a notice (`store.test.ts`; e2e "pasting an unreadable link into an open tab keeps the scene and says so")
    - _Requirements: 4.6, 5.5_

- [ ] 6. Verification
  - [x] 6.1 On the deployed site: render, download, copy link, open it in a private window on desktop: same scene, same render
    - _Requirements: 1.2, 2.1, 4.2_
    - _Done Dec 3 via `npm run deployed-check` against the deployed site (Chrome, two fresh private contexts, 1440 x 900): archipelago + bloodMoon preset applied; render 4093 ms (32 samples, 1280 x 720); PNG downloaded; link copied (212 chars); reopened in a second private context — same scene (preset, sky, strokes all equal); re-render 3813 ms, 1280 x 720; both PNGs pixel-identical (max channel diff 0, 0 differing pixels across 3 686 400 channels); no console errors; no request outside the app's origin._
  - [ ] 6.2 Open the same link on a phone: the scene shows, renders and downloads
    - _Requirements: 4.3_
  - [x] 6.3 Check that creating and opening links makes no requests: a request log of the built app (Playwright, Nov 28) shows nothing outside the page's origin through boot, copy link, reopening the link, render and PNG download; the browser MCP server's `list_network_requests` gives the same check inside Kiro
    - _Requirements: 6.1, 6.2_
