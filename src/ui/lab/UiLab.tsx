/**
 * Dev-only gallery (ui-lab.html): the full studio shell with mock props and a CSS-painted
 * stand-in for the viewport, in each important state. Pick a state with the switcher or
 * the hash (#idle, #rendering, #result, #toast, #link, #narrow); add "&clean" to hide the
 * switcher for screenshots. It never imports the renderer, terrain or store modules.
 */
import { useEffect, useMemo, useState } from 'react';
import { Studio } from '../Studio';
import type { StudioActions, StudioModel } from '../types';
import { mockModel } from './mockData';
import './lab.css';

const STATES = ['idle', 'rendering', 'result', 'toast', 'link', 'narrow'] as const;
type LabState = (typeof STATES)[number];

function readHash(): { state: LabState; clean: boolean } {
  const parts = location.hash.replace(/^#/, '').split('&');
  const state = (STATES as readonly string[]).includes(parts[0]) ? (parts[0] as LabState) : 'idle';
  return { state, clean: parts.includes('clean') };
}

function PaintedLandscape({ resolving }: { resolving: boolean }) {
  return (
    <div className="lab-scene" aria-hidden="true">
      <div className="lab-scene__sky" />
      <div className="lab-scene__sun" />
      <div className="lab-scene__far" />
      <div className="lab-scene__mid" />
      <div className="lab-scene__near" />
      <div className="lab-scene__water" />
      <div className="lab-scene__haze" />
      {resolving && <div className="lab-scene__blocks" />}
    </div>
  );
}

function modelFor(state: LabState, base: StudioModel): StudioModel {
  switch (state) {
    case 'rendering':
      return {
        ...base,
        render: { phase: 'rendering', stage: 'refine', progress: 0.4, samples: 3, targetSamples: 16, elapsedMs: 4300 },
      };
    case 'result':
      return { ...base, render: { phase: 'result', width: 1280, height: 720, samples: 16, elapsedMs: 12400 } };
    case 'toast':
      return { ...base, toast: { id: 1, text: 'Link copied to the clipboard' } };
    case 'link':
      return { ...base, linkFallback: `${location.origin}/#scene=eNqrVkrOz0vOz0nV0lFQKkktLlGyUjI0MjYxNTE2tlSqBQB2zAmC` };
    default:
      return base;
  }
}

export function UiLab() {
  const [{ state, clean }, setHash] = useState(readHash);
  const [model, setModel] = useState<StudioModel>(mockModel);

  useEffect(() => {
    const onHash = () => setHash(readHash());
    window.addEventListener('hashchange', onHash);
    (window as unknown as { __cairn: unknown }).__cairn = { ready: true, page: 'ui-lab' };
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const actions = useMemo<StudioActions>(() => {
    const patch = (fn: (m: StudioModel) => StudioModel) => setModel(fn);
    return {
      onTerrainPreset: (id) => patch((m) => ({ ...m, terrain: { ...m.terrain, preset: id, strokeCount: 0 } })),
      onRandomize: () =>
        patch((m) => ({ ...m, terrain: { ...m.terrain, seed: (Math.random() * 2 ** 32) >>> 0, strokeCount: 0 } })),
      onTool: (tool) => patch((m) => ({ ...m, sculpt: { ...m.sculpt, tool } })),
      onBrushRadius: (radius) => patch((m) => ({ ...m, sculpt: { ...m.sculpt, radius } })),
      onBrushStrength: (strength) => patch((m) => ({ ...m, sculpt: { ...m.sculpt, strength } })),
      onSun: (sun) => patch((m) => ({ ...m, sky: { ...m.sky, sun } })),
      onSkyPreset: (id) => patch((m) => ({ ...m, sky: { ...m.sky, preset: id } })),
      onHaze: (haze) => patch((m) => ({ ...m, sky: { ...m.sky, haze } })),
      onAtmosphere: (p) =>
        patch((m) => {
          const a = m.sky.atmosphere;
          return { ...m, sky: { ...m.sky, atmosphere: { clouds: { ...a.clouds, ...p.clouds }, fog: { ...a.fog, ...p.fog } } } };
        }),
      onMaterial: (id) => patch((m) => ({ ...m, material: { ...m.material, id } })),
      onWaterToggle: (enabled) => patch((m) => ({ ...m, water: { ...m.water, enabled } })),
      onWaterLevel: (level) => patch((m) => ({ ...m, water: { enabled: true, level } })),
      onOrbit: (dYaw, dPitch) =>
        patch((m) => {
          const yaw = (((m.view.yaw + dYaw) % 360) + 360) % 360;
          const pitch = Math.max(3, Math.min(85, m.view.pitch + dPitch));
          return { ...m, view: { ...m.view, yaw, pitch }, sky: { ...m.sky, cameraYaw: yaw } };
        }),
      onResetView: () => patch((m) => ({ ...m, view: { ...m.view, yaw: 35, pitch: 22 }, sky: { ...m.sky, cameraYaw: 35 } })),
      onPreviewScale: (previewScale) => patch((m) => ({ ...m, view: { ...m.view, previewScale } })),
      onRender: () => (location.hash = 'rendering'),
      onCancelRender: () => (location.hash = 'idle'),
      onDownload: () => undefined,
      onCopyLink: () => (location.hash = 'toast'),
      onBackToEdit: () => (location.hash = 'idle'),
      onUndo: () => undefined,
      onRedo: () => undefined,
      onDismissLinkFallback: () => (location.hash = 'idle'),
    };
  }, []);

  const shown = modelFor(state, model);
  const studio = (
    <Studio
      model={shown}
      actions={actions}
      layout={state === 'narrow' ? 'narrow' : 'auto'}
      viewport={<PaintedLandscape resolving={state === 'rendering'} />}
    />
  );
  return (
    <>
      {state === 'narrow' ? <div className="lab-phone">{studio}</div> : studio}
      {!clean && (
        <nav className="lab-switch" aria-label="Lab states">
          {STATES.map((s) => (
            <a key={s} href={`#${s}`} className={s === state ? 'is-active' : undefined}>
              {s}
            </a>
          ))}
        </nav>
      )}
    </>
  );
}
