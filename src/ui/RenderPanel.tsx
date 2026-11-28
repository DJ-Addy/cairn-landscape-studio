import { memo, type CSSProperties } from 'react';
import { FINAL_RENDER_HEIGHT, FINAL_RENDER_SAMPLES, FINAL_RENDER_WIDTH } from '../scene/constants';
import { Keycap, Slab } from './controls';
import { formatPercent } from './format';
import { Icon } from './icons';
import type { RenderStatus } from './types';

interface Props {
  status: RenderStatus;
  onRender: () => void;
}

/** The big render capsule. While a render runs it fills like a gauge and reports progress. */
export function RenderButton({ status, onRender, compact = false }: Props & { compact?: boolean }) {
  const busy = status.phase === 'rendering';
  const fill = busy ? status.progress : status.phase === 'result' ? 1 : 0;
  const label = busy ? 'Rendering' : 'Render';
  const style = { '--progress': `${(fill * 100).toFixed(1)}%` } as CSSProperties;
  return (
    <button
      type="button"
      className={['render-btn', busy ? 'is-busy' : '', status.phase === 'result' ? 'is-done' : '', compact ? 'render-btn--compact' : '']
        .filter(Boolean)
        .join(' ')}
      style={style}
      aria-disabled={busy}
      aria-busy={busy}
      aria-label={busy ? `Rendering, ${formatPercent(status.progress)}` : status.phase === 'result' ? 'Render again' : 'Render'}
      data-testid="render"
      data-hint={
        busy
          ? 'Rendering: the frame resolves pass by pass in the viewport. Press Esc or Cancel to stop.'
          : 'Render: trace the final 1280 × 720 frame with shadows, haze and reflections, coarse to fine.'
      }
      data-key="R"
      onClick={() => {
        if (!busy) onRender();
      }}
    >
      <span className="render-btn__fill" aria-hidden="true" />
      <span className="render-btn__lens" aria-hidden="true">
        <Icon name="aperture" size={compact ? 20 : 26} />
      </span>
      <span className="render-btn__text">{label}</span>
      {busy ? (
        <span className="render-btn__pct">{formatPercent(status.progress)}</span>
      ) : (
        !compact && <Keycap>R</Keycap>
      )}
    </button>
  );
}

export const RenderPanel = memo(function RenderPanel({ status, onRender }: Props) {
  return (
    <Slab title="Render" icon="aperture" lit={status.phase !== 'idle'} className="slab--render">
      <RenderButton status={status} onRender={onRender} />
      <p className="render-spec">
        <span>
          {FINAL_RENDER_WIDTH} × {FINAL_RENDER_HEIGHT}
          <span className="render-spec__sep" aria-hidden="true" />
          <span className="sr-only">, </span>
          {FINAL_RENDER_SAMPLES} samples per pixel
          <span className="sr-only">, </span>
        </span>
        <span>shadows, haze and reflections</span>
      </p>
    </Slab>
  );
});
