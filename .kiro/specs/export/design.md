# Design: Export and share

## Overview

Export has two halves. **PNG**: the renderer's `RenderResult.toBlob()` produces the image; `src/export/` turns it into a download named after the seed. **Share link**: `src/scene/serialize.ts` turns a `Scene` into a compact URL hash and back, and `src/scene/validate.ts` guarantees that whatever comes back is a valid scene. Because `normalizeScene` is idempotent and snaps every field to a coarse grid, the round-trip can be an exact equality, which is property P1.

## Architecture

```mermaid
flowchart LR
  subgraph share["Share link"]
    S["Scene"] --> J["JSON.stringify"] --> D["fflate deflateSync"] --> B["base64url, no padding"] --> U["sceneToUrl<br/>base + #scene=…"]
    U2["location.hash"] --> F["sceneFromLocation"] --> DB["base64url decode"] --> I["fflate inflateSync"] --> P["JSON.parse"] --> N["normalizeScene"] --> S2["Scene"]
  end
  subgraph png["PNG"]
    R["RenderResult.toBlob()"] --> O["object URL"] --> A["a[download=cairn-&lt;seed&gt;.png].click()"] --> X["revokeObjectURL"]
  end
  U --> C["navigator.clipboard.writeText"]
  C -- "blocked" --> FB["linkFallback field"]
```

## Components and Interfaces

```ts
// src/scene/serialize.ts
export function encodeScene(scene: Scene): string;                 // JSON → deflate → base64url
export function decodeScene(encoded: string): Scene | null;        // null for garbage; result is normalized
export function sceneToUrl(scene: Scene, base?: string): string;   // base defaults to location.href without hash
export function sceneFromLocation(loc?: { hash: string }): Scene | null;

// src/scene/validate.ts
export function normalizeScene(input: unknown): Scene;             // never throws
export function scenesEqual(a: Scene, b: Scene): boolean;

// src/scene/store.ts
export function initialScene(): Scene;                             // sceneFromLocation() ?? DEFAULT_SCENE

// src/export/ (app-side helpers)
// downloadBlob(blob, filename): object URL → <a download> → revoke
// copyText(text): Promise<boolean>, false when the clipboard is unavailable or refused
```

- **Encoding.** `encodeScene` writes the scene as JSON, deflates it and base64url-encodes it. Deflate keeps typical links short; base64url keeps them safe in chat apps. Scenes from the store are already normalized, which is the domain P1 quantifies over.
- **Decoding.** Every step is wrapped: a bad base64 character, a corrupt deflate stream, invalid JSON or a non-object returns `null`; anything that parses goes through `normalizeScene`.
- **Hash format.** `#scene=<encoded>`. Other hash parameters are ignored. The hash is never sent to a server.
- **PNG download.** Filename `cairn-<seed>.png`; the object URL is revoked after the click has been dispatched.
- **Copy link.** Tries `navigator.clipboard.writeText`; on failure the app sets `linkFallback` in the view model and the UI shows a selectable field with the URL and a dismiss button.

## Data Models

The share link carries exactly the `Scene` type:

```ts
interface Scene {
  v: 1;
  terrain: { seed: number; preset: TerrainPresetId; strokes: BrushStroke[] };
  sky: { preset: SkyPresetId; sun: { azimuth: number; elevation: number }; haze: number };
  material: { id: MaterialId };
  water: { enabled: boolean; level: number };
  camera: { yaw: number; pitch: number; distance: number; fov: number };
}
```

Quantization (applied by `normalizeScene`) is what keeps links short and makes the round-trip exact: angles wrapped into [0, 360), ranges clamped, stroke points and radii integers, strengths to 0.01, total stroke points capped at 60 000, malformed strokes dropped. `v` allows a future format change to be detected.

## Error Handling

| Situation | Behaviour |
| --- | --- |
| Hash is not base64url, or inflate fails, or JSON is invalid | `decodeScene` returns `null`; the app opens the default scene and shows a short notice |
| JSON parses but fields are missing, extra or out of range | `normalizeScene` fills from `DEFAULT_SCENE`, drops extras, clamps |
| Unknown future `v` | normalized as far as possible; never throws |
| Clipboard blocked (permissions, insecure context, old browser) | the link is shown in a selectable field |
| Download blocked by the browser | the result stays on screen; Download can be pressed again |

## Testing Strategy

| Test | File | What it checks |
| --- | --- | --- |
| **P1** link round-trip | `src/scene/serialize.test.ts` | For arbitrary scenes built as `normalizeScene(arbitrary input)`, `decodeScene(encodeScene(s))` deep-equals `s`; also `sceneFromLocation({ hash: '#scene=' + encodeScene(s) })` |
| Garbage | `src/scene/serialize.test.ts` | Arbitrary strings never make `decodeScene` throw; they give `null` or a normalized scene |
| URL safety | `src/scene/serialize.test.ts` | Encoded strings match `^[A-Za-z0-9_-]*$` |
| Length | `src/scene/serialize.test.ts` | `DEFAULT_SCENE` encodes to under 400 characters |
| Normalization | `src/scene/validate.test.ts` | Idempotence: `normalizeScene(normalizeScene(x))` equals `normalizeScene(x)`; ranges and grids |
| End to end | manual on the deployed site | Render, Download PNG, Copy link, open the link in a private window on desktop and on a phone: same scene |
