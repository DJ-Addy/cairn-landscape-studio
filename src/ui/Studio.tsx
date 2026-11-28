/**
 * The whole studio shell: top bar, left rack (terrain, sculpt, material, water), the
 * bevelled viewport, right rack (sky, view, render) and the hint strip. Below 760 px it
 * becomes a view-only phone layout. Purely presentational: state comes in as a model,
 * changes go out through actions, and the viewport content (the canvas) is a slot.
 */
import { useRef, type ReactNode } from 'react';
import { GelButton } from './controls';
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
  return model.previewMs == null ? `preview ${scale}` : `preview ${scale} · ${model.previewMs.toFixed(1)} ms`;
}

function Screen({ model, actions, viewport, compact }: Omit<StudioProps, 'layout'> & { compact: boolean }) {
  return (
    <div className={compact ? 'screen screen--phone' : 'screen'}>
      <span className="screen__screw screen__screw--tl" aria-hidden="true" />
      <span className="screen__screw screen__screw--tr" aria-hidden="true" />
      <span className="screen__screw screen__screw--bl" aria-hidden="true" />
      <span className="screen__screw screen__screw--br" aria-hidden="true" />
      <div className="screen__glass" data-phase={model.render.phase}>
        <div
          className="viewport"
          data-testid="viewport"
          data-hint={
            compact
              ? undefined
              : model.render.phase === 'idle'
                ? model.sculpt.tool === 'orbit'
                  ? 'Viewport: drag to orbit, scroll or pinch to zoom.'
                  : 'Viewport: drag on the terrain to sculpt. Right-drag or Alt-drag orbits, scroll zooms.'
                : undefined
          }
        >
          {viewport}
        </div>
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
  const result = model.render.phase === 'result';
  return (
    <div className="studio studio--narrow">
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
        Drag to orbit, pinch to zoom. Sculpting and editing need a desktop browser.
      </p>
    </div>
  );
}

function DesktopStudio({ model, actions, viewport }: Omit<StudioProps, 'layout'>) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <div className="studio" ref={root}>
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
        <WaterPanel model={model.water} onToggle={actions.onWaterToggle} onLevel={actions.onWaterLevel} />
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
        />
        <ViewPanel
          model={model.view}
          onOrbit={actions.onOrbit}
          onReset={actions.onResetView}
          onPreviewScale={actions.onPreviewScale}
        />
        <RenderPanel status={model.render} onRender={actions.onRender} />
      </aside>
      <HintStrip
        rootRef={root}
        idleHint="Pick a terrain, sculpt it, set the sun on the dome, choose a material, then press Render."
        status={statusLine(model)}
      />
    </div>
  );
}

export function Studio({ layout = 'auto', ...props }: StudioProps) {
  const narrowQuery = useMediaQuery(NARROW_QUERY);
  const narrow = layout === 'narrow' || (layout === 'auto' && narrowQuery);
  return narrow ? <PhoneStudio {...props} /> : <DesktopStudio {...props} />;
}
