import type { CSSProperties } from 'react';
import type { FrameRect } from './types';

/**
 * The final render's frame on the live preview, like a viewfinder's frame lines: the area
 * outside it is dimmed, its corners are marked, and a small engraved label names the output
 * size. The preview is drawn so that this rectangle shows exactly what Render will produce,
 * and the render resolves in the same place.
 */
export function FrameGuides({ frame, label }: { frame: FrameRect; label: string }) {
  if (frame.w < 8 || frame.h < 8) return null;
  const style = {
    left: `${frame.x}px`,
    top: `${frame.y}px`,
    width: `${frame.w}px`,
    height: `${frame.h}px`,
  } as CSSProperties;
  return (
    <div className="frame-guides" aria-hidden="true" data-testid="frame-guides">
      <div className="frame-guides__rect" style={style}>
        <span className="frame-guides__corner frame-guides__corner--tl" />
        <span className="frame-guides__corner frame-guides__corner--tr" />
        <span className="frame-guides__corner frame-guides__corner--bl" />
        <span className="frame-guides__corner frame-guides__corner--br" />
        <span className="frame-guides__label">{label}</span>
      </div>
    </div>
  );
}
