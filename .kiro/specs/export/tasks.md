# Implementation Plan: Export and share

Tick a task only when its code is in and its tests or checks pass.

- [ ] 1. Scene normalization (shared with the app-shell spec)
  - [ ] 1.1 `normalizeScene`: fill gaps from `DEFAULT_SCENE`, clamp ranges, wrap angles, quantize strokes, cap stroke points at 60 000, never throw
    - _Requirements: 5.2, 5.3_
  - [ ] 1.2 Unit-test idempotence and ranges in `src/scene/validate.test.ts`
    - _Requirements: 5.2_

- [ ] 2. Share link encoding
  - [ ] 2.1 `encodeScene`: JSON → fflate deflate → base64url without padding
    - _Requirements: 2.2, 2.3_
  - [ ] 2.2 `decodeScene`: reverse each step inside guards, return `null` on garbage, normalize the result
    - _Requirements: 5.1, 5.2, 5.3_
  - [ ] 2.3 `sceneToUrl` and `sceneFromLocation` for `#scene=` hashes
    - _Requirements: 3.1, 4.1_
  - [ ] 2.4 Write property test **P1** in `src/scene/serialize.test.ts`: `decodeScene(encodeScene(s))` deep-equals `s` for arbitrary normalized scenes, including scenes with strokes
    - _Requirements: 2.1, 2.2_
  - [ ] 2.5 Write tests for garbage input (never throws), URL-safe output and the default scene's hash length (under 400 characters)
    - _Requirements: 2.3, 2.4, 5.3_

- [ ] 3. PNG download
  - [ ] 3.1 `downloadBlob(blob, filename)` in `src/export/`, revoking the object URL after the click
    - _Requirements: 1.2, 1.3_
  - [ ] 3.2 Wire Download PNG in the result view to `RenderResult.toBlob()` with the name `cairn-<seed>.png`; show the action only when a result exists
    - _Requirements: 1.1, 1.2, 1.4_

- [ ] 4. Copy link
  - [ ] 4.1 `copyText(text)` with the async clipboard API, reporting failure instead of throwing
    - _Requirements: 3.1, 3.3_
  - [ ] 4.2 Copy link in the editor and the result view: confirmation message on success, selectable fallback field on failure
    - _Requirements: 3.2, 3.3, 3.4_

- [ ] 5. Opening links
  - [ ] 5.1 Boot from `initialScene()` (`sceneFromLocation() ?? DEFAULT_SCENE`) and rebuild the heightmap from the loaded terrain
    - _Requirements: 4.1, 4.2, 4.4_
  - [ ] 5.2 Notice when a link could not be read, then continue with the default scene
    - _Requirements: 5.1_

- [ ] 6. Verification
  - [ ] 6.1 On the deployed site: render, download, copy link, open it in a private window on desktop: same scene, same render
    - _Requirements: 1.2, 2.1, 4.2_
  - [ ] 6.2 Open the same link on a phone: the scene shows, renders and downloads
    - _Requirements: 4.3_
  - [ ] 6.3 Check with the browser MCP server's network list that creating and opening links makes no requests
    - _Requirements: 6.1, 6.2_
