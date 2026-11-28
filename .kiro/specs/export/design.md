# Design: Export and share

## Overview

Export has two halves. **PNG**: the renderer's `RenderResult.toBlob()` produces the image; `src/export/` turns it into a download named after the seed. **Share link**: `src/scene/serialize.ts` turns a `Scene` into a compact URL hash and back, and `src/scene/validate.ts` guarantees that whatever comes back is a valid scene. Because `normalizeScene` is idempotent and snaps every field to a coarse grid, the round-trip can be an exact equality, which is property P1.

## Architecture

```mermaid
flowchart LR
  subgraph share["Share link"]
    S["Scene"] --> J["JSON.stringify"] --> D["fflate deflateSync<br/>dictionary: LINK_DICTIONARY"] --> B["base64url, no padding"] --> U["sceneToUrl<br/>base + #scene=…"]
    U2["location.hash"] --> F["readSceneLink"] --> DB["trim non-base64url ends,<br/>base64url decode"] --> I["fflate inflateSync"] --> P["JSON.parse"] --> N["normalizeScene"] --> S2["Scene"]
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
export type SceneLink = { status: 'none' } | { status: 'ok'; scene: Scene } | { status: 'invalid'; reason: string };
export function readSceneLink(loc?: { hash: string }): SceneLink;  // 'none' without a scene= param; never throws
export function sceneFromLocation(loc?: { hash: string }): Scene | null; // readSceneLink, 'ok' only

// src/scene/validate.ts
export function normalizeScene(input: unknown): Scene;             // never throws
export function scenesEqual(a: Scene, b: Scene): boolean;

// src/scene/store.ts
export function initialScene(): Scene;                             // sceneFromLocation() ?? DEFAULT_SCENE
export function listenForSceneLinks(onInvalid?: () => void): () => void; // pasted links (hashchange)

// src/export/ (app-side helpers)
// downloadBlob(blob, filename): object URL → <a download> → revoke
// copyText(text): Promise<boolean>, false when the clipboard is unavailable or refused
```

- **Encoding.** `encodeScene` writes the scene as JSON, deflates it against `LINK_DICTIONARY` and base64url-encodes it. Deflate keeps typical links short (the dictionary holds the JSON keys and ids every scene repeats); base64url keeps them safe in chat apps. The dictionary is frozen: changing one byte of it would make every link already shared unreadable, so it is never edited, and `GOLDEN_PAYLOAD` in serialize.test.ts fails if it is. Payloads deflated without a dictionary still decode. Scenes from the store are already normalized, which is the domain P1 quantifies over.
- **Decoding.** Characters outside the base64url alphabet at either end of the payload (the `.`, `)`, `>`, quotes and spaces that chat apps glue onto a link) are ignored first; a payload character is never dropped. Then every step is wrapped: a bad base64 character, a corrupt deflate stream, invalid JSON or a non-object returns `null`; anything that parses goes through `normalizeScene`.
- **Notices.** At boot, `readSceneLink` returning `invalid` opens the default scene, clears the bad hash with `history.replaceState` and shows "That link could not be read, so Cairn opened the default scene." A link pasted into an open tab arrives as a `hashchange`: `listenForSceneLinks` loads a readable one as one undo entry and, for an unreadable one, keeps the open scene and shows "That link could not be read, so Cairn kept the scene you had open."
- **Address bar.** While editing, `src/app/urlSync.ts` rewrites the `#scene=` hash with `history.replaceState` 700 ms after the last change (no history entries), so the address bar always reopens the open scene; the hashchange listener ignores a hash that already holds the current scene.
- **Hash format.** `#scene=<encoded>`. Other hash parameters are ignored. The hash is never sent to a server.
- **PNG download.** Filename `cairn-<seed>.png`; the object URL is revoked after the click has been dispatched.
- **Copy link.** Tries `navigator.clipboard.writeText`, then the legacy copy command; when both fail the app sets `linkFallback` in the view model and the UI shows a selectable field with the URL, Ctrl+C instructions (press-and-hold instructions under a coarse pointer), a Share button when `navigator.share` exists, and Done. Copying also writes the link into the address bar.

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

Quantization (applied by `normalizeScene`) is what keeps links short and makes the round-trip exact: angles wrapped into [0, 360), ranges clamped (the water level to [0.02, 0.8]), stroke points and radii integers, strengths to 0.01, malformed strokes dropped, and the strokes capped at 60 000 dab centres and 20 000 000 units of replay work (`capStrokes`, oldest strokes first), so a crafted link cannot freeze the page. `v` allows a future format change to be detected.

## Error Handling

| Situation | Behaviour |
| --- | --- |
| Hash is not base64url, or inflate fails, or JSON is invalid | `decodeScene` returns `null` and `readSceneLink` returns `invalid`; at boot the app opens the default scene, clears the hash and shows `BAD_LINK_AT_BOOT`; pasted into an open tab, the scene is kept and `BAD_LINK_PASTED` shows (`src/app/linkNotice.ts`) |
| Link decorated by a chat app (trailing `.`, `)`, quotes, spaces) | the junk at either end is ignored, the scene opens, and the address bar is rewritten with the clean link |
| Deflate bomb or a huge stroke list | inflate stops at a size cap and returns `null`; stroke caps bound the replay |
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
| Length | `src/scene/serialize.test.ts` | `DEFAULT_SCENE` encodes to at most 64 characters, an edited, lightly sculpted scene to at most 200 |
| Frozen format | `src/scene/serialize.test.ts` | `GOLDEN_PAYLOAD` still decodes to its scene; payloads deflated without the dictionary still decode |
| Decorated and damaged links | `src/scene/serialize.test.ts` | P1 holds with up to three random junk characters appended; links cut short or damaged inside still return `null`; `readSceneLink` tells `none` from `invalid` and never throws |
| Pasted links | `src/scene/store.test.ts` | A readable pasted link loads as one undo entry; an unreadable one calls `onInvalid` and keeps the scene |
| Normalization | `src/scene/validate.test.ts` | Idempotence: `normalizeScene(normalizeScene(x))` equals `normalizeScene(x)`; ranges and grids |
| In the app | `npm run e2e` | PNG named `cairn-<seed>.png`, 1280 x 720, not blank; the copied link reopens the same scene and heightmap on desktop and at phone size; a garbage link, a link with a trailing `.`, a pasted unreadable link |
| No requests | request log of the built app | Boot, copy link, reopen the link, render and download make no request outside the page's origin |
| End to end | manual on the deployed site | Render, Download PNG, Copy link, open the link in a private window on desktop and on a phone: same scene |
