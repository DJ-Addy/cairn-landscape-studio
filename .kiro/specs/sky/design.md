# Design: Sky and light

## Overview

The sky is data plus one control. `src/sky/presets.ts` holds a table of four atmospheres with both UI fields (label, swatch) and shader parameters. The scene stores only `SkyState` (`preset`, `sun`, `haze` and, since the atmosphere spec, `atmosphere`: clouds and ground fog); the renderer looks the preset up and turns it into uniforms. The sky dome control in `src/ui` maps pointer positions to `SunState` and back, drawn heading-up from the camera so the dome and the preview agree.

## Architecture

```mermaid
flowchart LR
  D["Sky dome control<br/>(src/ui)"] -- "onSun(sun)" --> A["src/app"]
  S["Sky preset tiles<br/>(src/ui)"] -- "onSkyPreset(id)" --> A
  Z["Haze slider<br/>(src/ui)"] -- "onHaze(h)" --> A
  A -- "updateScene(..., coalesceKey)" --> ST["Scene store<br/>sky: SkyState"]
  ST --> R["CairnRenderer.setScene"]
  P["SKY_PRESETS<br/>(src/sky/presets.ts)"] --> R
  P --> S
  R -- "uniforms: uSunDir, sky colours, haze" --> F["Fragment shader<br/>sky · sun · haze"]
```

## Components and Interfaces

```ts
// src/sky/presets.ts
export interface SkyPresetDef {
  id: SkyPresetId;
  label: string;
  swatch: string;                              // CSS background for a small dome tile
  suggested: { sun: SunState; haze: number; atmosphere: AtmosphereState }; // applied together (one undo step) when the user picks the preset; the sun is composed for the default camera
  framed?: boolean;                             // the light sits inside the frame (blood moon): it sinks as the camera tilts down
  // shader parameters: zenith and horizon colours, sun colour and disc size,
  // ambient colour, haze colour (all linear RGB, see src/render/color.ts)
}
export const SKY_PRESETS: Record<SkyPresetId, SkyPresetDef>;
```

- **Preset table.** `clear` is the default daytime look used by `DEFAULT_SCENE`; `dusk`, `storm` and `bloodMoon` are the PRD presets. Colours are linear RGB, and swatches are derived from the same colours with `cssColor`, so a tile matches its render.
- **Sky dome control** (`src/ui`, presentational). Props: `sun`, `cameraYaw`, `onSun`, `onSunCommit`. Projection is azimuthal equidistant: radius `r = (90 - elevation) / 90 · R`, so the centre is the zenith and the rim the horizon; slightly negative elevations sit just outside the rim. The drawing is rotated so that up on the dome is the direction the camera faces. With the camera at `target + d · (sin yaw, …, cos yaw)`, the camera looks towards azimuth `yaw + 180°`: a sun at the top of the dome is in front of the camera (back light), at the bottom it is behind the camera (front light).
- **Compass.** The scene's azimuth grows anticlockwise seen from above (0 is world +z, 90 is world +x), while a compass runs clockwise, so the dome's labels and readout use the bearing, `bearing = -azimuth (mod 360)` (`azimuthToBearing` in `src/ui/domeMath.ts`): N, E, S, W run clockwise, and the readout shows the nearest of eight compass points with the bearing and elevation ("S 190° · el 12°"). Only the labels use the bearing; the scene, the geometry and the lighting keep the azimuth.
- **Interaction.** Pointer down anywhere on the dome jumps the sun there and starts a drag (pointer capture). Each move calls `onSun` with `history` coalesced under one key; pointer up (or key up) calls `onSunCommit`, which calls `endCoalesce()`, so the next drag is its own undo step however soon it starts. When the dome has focus, Right and Left turn the sun 5° clockwise and anticlockwise on the dome (15° with Shift), and Up and Down move the elevation 2° (10° with Shift). The dome is `role="slider"` with the bearing as its value and the compass point and elevation in `aria-valuetext`.
- **Haze slider.** A shared slider component with a coalesced history key; the gesture's end (pointer up, `change`, key up, blur) calls `endCoalesce()`. Since the atmosphere spec it sits on the panel's Air page, with the cloud and fog sliders; the dome and its readout are the Sun page (a paged slab: see `.kiro/specs/atmosphere/design.md`).
- **Shader.** Sky gradient by ray elevation between the zenith and horizon colours; sun or moon disc by angular distance to `uSunDir` with a soft glow; terrain lit by the sun colour times a shadow term plus the ambient colour; haze as distance- and height-dependent extinction towards the haze colour (`uFog`), scaled by the scene's haze. The same code runs in preview and final (see `.kiro/steering/shaders.md`).
- **Clouds.** Each preset carries a procedural cloud deck (`clouds`: cover, softness, scale, lit and shade colours, stretch). The Clouds and Cloud height sliders (atmosphere spec) scale its cover (0 clear, 0.5 the preset's own deck, 1 a closed overcast sheet) and its apparent height on the CPU, through the same `uCloud` uniform; past the preset's own deck the sun's light on the land dims and the sky light grows (`overcastLight`), so the preset's own light is kept exactly at 0.5 and below. For a daylight preset the lit side of the clouds takes on the sunlight's colour as the sun moves away from the preset's suggested elevation (golden decks at a low sun), and sinks to the shade colour once the sun has set (`cloudLitColor` in `src/render/uniforms.ts`).
- **Clear and the default scene.** `DEFAULT_SCENE` uses Clear with Clear's suggested sun (azimuth 170°, elevation 12°) and haze (0.2), so picking Clear from the default view changes nothing; `src/sky/presets.test.ts` keeps the two in step.

## Data Models

```ts
interface SunState { azimuth: number; elevation: number } // degrees, az in [0, 360), el in [-4, 89]
interface SkyState { preset: SkyPresetId; sun: SunState; haze: number; atmosphere: AtmosphereState } // haze in [0, 1]; atmosphere: see the atmosphere spec
type SkyPresetId = 'clear' | 'dusk' | 'storm' | 'bloodMoon';
```

Picking a preset is a single scene update that sets `preset`, `sun`, `haze` and the atmosphere at once (`withSkyPreset` in `src/app/skySun.ts`), so one undo restores them all.

## Error Handling

- `normalizeScene` replaces an unknown preset with the default, wraps azimuth into [0, 360), clamps elevation and haze.
- Sun below the horizon: the disc is not drawn and direct light fades to zero smoothly near the horizon, so dawn and dusk have no hard pop and no division by a zero-length vector.
- Pointer positions outside the dome are clamped to the allowed elevation range instead of ignored, so a fast drag past the rim pins the sun on the horizon.

## Testing Strategy

| Test | File | What it checks |
| --- | --- | --- |
| Preset table | `src/sky/presets.test.ts` | Every `SkyPresetId` has a definition; suggested sun and haze are within range and already normalized; colours are finite; Clear matches the default scene |
| Dome mapping | `src/ui/domeMath.test.ts` | Pointer → sun → pointer round-trips (to 0.1°) for several camera yaws; the view direction is up and behind the camera is down; the zenith is the centre and the horizon the rim; N, E, S, W run clockwise and east is a quarter turn clockwise from north in the lit world too |
| Preset sun | `src/app/framing.test.ts` | `suggestedSun` keeps the light at the same angle from the view, on the link grid, and sinks a framed light as the camera tilts down |
| Uniforms | `src/render/render.test.ts` | Finite uniforms for every sky, sun and haze |
| Link round-trip | `src/scene/serialize.test.ts` (**P1**) | Sky state survives `encodeScene` / `decodeScene` exactly |
| Look | smoke test screenshots | `npm run smoke` screenshot of each preset; checked by eye for mood, disc, glow and haze, and for no console errors |
| In the app | `npm run e2e` | A dome drag moves the sun; each of dusk, storm and blood moon applies its suggested sun and haze; two sun drags 300 ms apart are two undo steps |
