/**
 * The whole studio shell: top bar, left rack (terrain, sculpt, material, water), the
 * bevelled viewport, right rack (sky, view, render) and the hint strip. On a small
 * touch screen (NARROW_QUERY in useMediaQuery.ts) it becomes a view-only phone layout;
 * narrow mouse windows get a stacked editor through CSS. Purely presentational: state comes in as a model,
 * changes go out through actions, and the viewport content (the canvas) is a slot.
 */
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { FINAL_RENDER_HEIGHT, FINAL_RENDER_WIDTH } from '../scene/constants';
import { GelButton } from './controls';
import { formatFps } from './format';
import { FrameGuides } from './FrameGuides';
import { HintStrip } from './HintStrip';
import { Icon } from './icons';
import { MaterialPanel } from './MaterialPanel';
import { LinkFallback, Toast } from './Notices';
import { RenderButton, RenderPanel } from './RenderPanel';
import { RenderOverlay } from './RenderOverlay';
import { SculptPanel } from './SculptPanel';
import { SkyPanel } from './SkyPanel';
import { TerrainPanel } from './TerrainPanel';
import { TopBar } from './TopBar';
import type { StudioActions, StudioModel } from './types';
import { NARROW_QUERY, useMediaQuery } from './useMediaQuery';
import { ViewPanel } from './ViewPanel';
import { WaterPanel } from './WaterPanel';
import { Wordmark } from './Wordmark';
import './styles/index.css';
import './styles/frame.css';

export type StudioLayout = 'auto' | 'desktop' | 'narrow';

interface StudioProps {
  model: StudioModel;
  actions: StudioActions;
  /** The viewport content: the renderer's canvas in the app, a painted stand-in in the lab. */
  viewport: ReactNode;
  layout?: StudioLayout;
}

function sceneTitle(model: StudioModel): string {
  const terrain = model.terrain.presets.find((p) => p.id === model.terrain.preset)?.label ?? model.terrain.preset;
  const sky = model.sky.presets.find((p) => p.id === model.sky.preset)?.label ?? model.sky.preset;
  return `${terrain} · ${sky}`;
}

function statusLine(model: StudioModel): string {
  const scale = `${Math.round(model.view.previewScale * 100)}%`;
  return model.previewMs == null ? `preview ${scale}` : `preview ${scale} · ${formatFps(model.previewMs)}`;
}

const STATUS_HINT =
  'Live preview: drawn at this share of full resolution while you work, and how many frames a second your graphics chip can draw it.';

const FRAME_LABEL = `${FINAL_RENDER_WIDTH} × ${FINAL_RENDER_HEIGHT}`;

/** What the viewport is for right now, for the hint strip. */
function viewportHint(model: StudioModel): string {
  switch (model.render.phase) {
    case 'rendering':
      return 'Rendering: the final frame resolves pass by pass inside the frame lines. Esc or Cancel stops it.';
    case 'result':
      return 'Rendered: download the PNG or copy a link. Esc, or any edit, returns to the live preview.';
    default:
      return model.sculpt.tool === 'orbit'
        ? 'Viewport: drag to orbit, scroll or pinch to zoom. The frame lines show what Render will produce.'
        : 'Viewport: drag on the terrain to sculpt. Right-drag or Alt-drag orbits, scroll zooms.';
  }
}

/** The hint strip's text when nothing with a hint is under the pointer. */
function idleHint(model: StudioModel): string {
  switch (model.render.phase) {
    case 'rendering':
      return 'Rendering the final frame. Esc cancels; any edit returns to the live preview.';
    case 'result':
      return 'Done: download the PNG, copy a link that reopens this scene, or press Esc to keep editing.';
    default:
      return 'Pick a terrain and sculpt it, choose a sky and set the sun, pick a material, then press Render.';
  }
}

/**
 * Keyboard flow around a render: when the result appears and focus was on Render (or nowhere
 * in particular), it moves to Download PNG; when the result goes away and took the focused
 * button with it, focus returns to Render instead of falling back to the page.
 */
function useRenderFocus(phase: StudioModel['render']['phase'], root: RefObject<HTMLElement | null>): void {
  const prev = useRef(phase);
  useEffect(() => {
    const was = prev.current;
    prev.current = phase;
    const el = root.current;
    if (!el || was === phase) return;
    const active = document.activeElement;
    const adrift = !active || active === document.body || !el.contains(active);
    const find = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]:not([disabled])`);
    if (phase === 'result') {
      const fromRender = active instanceof HTMLElement && (active.dataset.testid === 'render' || active.tagName === 'CANVAS');
      if (adrift || fromRender) find('download-png')?.focus({ preventScroll: true });
    } else if (phase === 'idle' && adrift) {
      find('render')?.focus({ preventScroll: true });
    }
  }, [phase, root]);
}

function Screen({ model, actions, viewport, compact }: Omit<StudioProps, 'layout'> & { compact: boolean }) {
  return (
    <div className={compact ? 'screen screen--phone' : 'screen'}>
      <span className="screen__screw screen__screw--tl" aria-hidden="true" />
      <span className="screen__screw screen__screw--tr" aria-hidden="true" />
      <span className="screen__screw screen__screw--bl" aria-hidden="true" />
      <span className="screen__screw screen__screw--br" aria-hidden="true" />
      <div className="screen__glass" data-phase={model.render.phase}>
        <div className="viewport" data-testid="viewport" data-hint={compact ? undefined : viewportHint(model)}>
          {viewport}
        </div>
        {/* While a render runs or shows, it fills exactly this frame, so the guides step aside. */}
        {model.render.phase === 'idle' && model.frame && <FrameGuides frame={model.frame} label={FRAME_LABEL} />}
        <RenderOverlay
          status={model.render}
          compact={compact}
          onCancel={actions.onCancelRender}
          onDownload={actions.onDownload}
          onCopyLink={actions.onCopyLink}
          onBackToEdit={actions.onBackToEdit}
        />
        <Toast toast={model.toast} />
        {model.linkFallback && <LinkFallback url={model.linkFallback} onDismiss={actions.onDismissLinkFallback} />}
      </div>
    </div>
  );
}

function PhoneStudio({ model, actions, viewport }: Omit<StudioProps, 'layout'>) {
  const root = useRef<HTMLDivElement>(null);
  const result = model.render.phase === 'result';
  useRenderFocus(model.render.phase, root);
  return (
    <div className="studio studio--narrow" ref={root}>
      <h1 className="sr-only">Cairn landscape studio</h1>
      <header className="phone-top">
        <Wordmark compact />
        <span className="phone-top__scene">{sceneTitle(model)}</span>
      </header>
      <Screen model={model} actions={actions} viewport={viewport} compact />
      <nav className="phonebar" aria-label="Render and share">
        {result ? (
          <GelButton icon="back" label="Back" testId="back-to-edit" onClick={actions.onBackToEdit} />
        ) : (
          <RenderButton status={model.render} onRender={actions.onRender} compact />
        )}
        <GelButton
          icon="download"
          label="PNG"
          tone={result ? 'amber' : 'graphite'}
          testId="download-png"
          disabled={!result}
          aria-label={result ? 'Download PNG' : 'Download PNG (render first)'}
          onClick={actions.onDownload}
        />
        <GelButton icon="link" label="Link" testId="copy-link" aria-label="Copy link" onClick={actions.onCopyLink} />
      </nav>
      <p className="phone-note">
        <Icon name="desktop" size={14} />
        Drag to orbit, pinch to zoom. Sculpting and editing need a wider screen: a desktop, or a tablet turned sideways.
      </p>
    </div>
  );
}

function DesktopStudio({ model, actions, viewport }: Omit<StudioProps, 'layout'>) {
  const root = useRef<HTMLDivElement>(null);
  useRenderFocus(model.render.phase, root);
  return (
    <div className="studio" ref={root}>
      <h1 className="sr-only">Cairn landscape studio</h1>
      <TopBar
        title={sceneTitle(model)}
        history={model.history}
        onUndo={actions.onUndo}
        onRedo={actions.onRedo}
        onCopyLink={actions.onCopyLink}
      />
      <aside className="rack rack--left" aria-label="Terrain and surface">
        <TerrainPanel model={model.terrain} onPreset={actions.onTerrainPreset} onRandomize={actions.onRandomize} />
        <SculptPanel
          model={model.sculpt}
          strokeCount={model.terrain.strokeCount}
          onTool={actions.onTool}
          onRadius={actions.onBrushRadius}
          onStrength={actions.onBrushStrength}
        />
        <MaterialPanel model={model.material} onMaterial={actions.onMaterial} />
        <WaterPanel
          model={model.water}
          onToggle={actions.onWaterToggle}
          onLevel={actions.onWaterLevel}
          onLevelCommit={actions.onSliderCommit}
        />
      </aside>
      <main className="stage" aria-label="Viewport">
        <Screen model={model} actions={actions} viewport={viewport} compact={false} />
      </main>
      <aside className="rack rack--right" aria-label="Sky, view and render">
        <SkyPanel
          model={model.sky}
          onSun={actions.onSun}
          onSunCommit={actions.onSunCommit}
          onPreset={actions.onSkyPreset}
          onHaze={actions.onHaze}
          onHazeCommit={actions.onSliderCommit}
          onAtmosphere={actions.onAtmosphere}
          onAtmosphereCommit={actions.onSliderCommit}
        />
        <ViewPanel
          model={model.view}
          onOrbit={actions.onOrbit}
          onReset={actions.onResetView}
          onPreviewScale={actions.onPreviewScale}
        />
        <RenderPanel status={model.render} onRender={actions.onRender} />
      </aside>
      <HintStrip rootRef={root} idleHint={idleHint(model)} status={statusLine(model)} statusHint={STATUS_HINT} />
    </div>
  );
}

export function Studio({ layout = 'auto', ...props }: StudioProps) {
  const narrowQuery = useMediaQuery(NARROW_QUERY);
  const narrow = layout === 'narrow' || (layout === 'auto' && narrowQuery);
  return narrow ? <PhoneStudio {...props} /> : <DesktopStudio {...props} />;
}
