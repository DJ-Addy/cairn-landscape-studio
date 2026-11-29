import type { CSSProperties } from 'react';
import { Bead, GelButton, Keycap } from './controls';
import { formatPercent, formatSeconds, stageLabel } from './format';
import type { RenderStatus } from './types';

interface Props {
  status: RenderStatus;
  /** The preview cannot draw the scene's objects yet (their program is compiling). */
  objectsPreparing?: boolean;
  /** Phone layout: the result actions live in the bottom bar instead of a tray. */
  compact?: boolean;
  onCancel: () => void;
  onDownload: () => void;
  onCopyLink: () => void;
  onBackToEdit: () => void;
}

export function RenderOverlay({ status, objectsPreparing = false, compact = false, onCancel, onDownload, onCopyLink, onBackToEdit }: Props) {
  if (status.phase === 'idle') {
    // Objects added (or opened from a link) on a first visit show once their shader program has
    // compiled, a few seconds later: the badge says so, so an empty selection ring never reads
    // as a broken Add.
    return (
      <>
        <div className={objectsPreparing ? 'vp-badge vp-badge--busy' : 'vp-badge'} aria-hidden="true" data-testid="preview-badge">
          <Bead on pulse={objectsPreparing} />
          {objectsPreparing ? 'Preparing objects…' : 'Live preview'}
        </div>
        <span className="sr-only" aria-live="polite">
          {objectsPreparing ? 'Preparing objects: they appear in the preview in a few seconds.' : ''}
        </span>
      </>
    );
  }

  if (status.phase === 'rendering') {
    const stage = stageLabel(status.stage, status.samples, status.targetSamples, status.objects);
    const style = { '--progress': `${(status.progress * 100).toFixed(1)}%` } as CSSProperties;
    return (
      <div className="vp-overlay vp-overlay--rendering">
        <div className="vp-chip">
          <Bead on pulse />
          <span className="vp-chip__title">Rendering</span>
          <span className="vp-chip__stage" data-testid="render-status">
            {stage} · {formatPercent(status.progress)}
          </span>
          <span className="vp-chip__time">{formatSeconds(status.elapsedMs)}</span>
        </div>
        <span className="sr-only" aria-live="polite">
          {stage}
        </span>
        <div className="vp-cancel">
          <GelButton
            icon="close"
            label="Cancel"
            testId="render-cancel"
            hint="Cancel the render and return to the live preview."
            keyHint="Esc"
            onClick={onCancel}
          />
          {!compact && <Keycap>Esc</Keycap>}
        </div>
        <div
          className="vp-progress"
          style={style}
          role="progressbar"
          aria-label="Render progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(status.progress * 100)}
        >
          <span className="vp-progress__fill" />
        </div>
      </div>
    );
  }

  return (
    <div className="vp-overlay vp-overlay--result">
      <div className="vp-chip vp-chip--done">
        <Bead on />
        <span className="vp-chip__title">Rendered</span>
        <span className="vp-chip__stage" data-testid="render-status" aria-live="polite">
          Done in {formatSeconds(status.elapsedMs)}
        </span>
        <span className="vp-chip__time">
          {status.width} × {status.height} · {status.samples} samples
        </span>
      </div>
      {!compact && (
        <div className="vp-tray" role="group" aria-label="Rendered image">
          <GelButton
            tone="amber"
            icon="download"
            label="Download PNG"
            testId="download-png"
            hint="Download the finished frame as a PNG."
            onClick={onDownload}
          />
          <GelButton
            icon="link"
            label="Copy link"
            testId="copy-link-result"
            hint="Copy a link that reopens this exact scene, ready to render again."
            onClick={onCopyLink}
          />
          <GelButton
            icon="back"
            label="Back to editing"
            testId="back-to-edit"
            hint="Leave the render and return to the live preview. Any edit does this too."
            keyHint="Esc"
            onClick={onBackToEdit}
          />
        </div>
      )}
    </div>
  );
}
