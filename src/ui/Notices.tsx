import { useEffect, useRef } from 'react';
import { GelButton } from './controls';
import { Icon } from './icons';
import type { ToastModel } from './types';
import { useMediaQuery } from './useMediaQuery';

export function Toast({ toast }: { toast: ToastModel | null }) {
  const info = toast?.tone === 'info';
  return (
    <div className="toast-zone" role="status" aria-live="polite" data-testid="toast">
      {toast && (
        <div key={toast.id} className={info ? 'toast toast--info' : 'toast'}>
          <span className="toast__bead" aria-hidden="true">
            <Icon name={info ? 'info' : 'check'} size={13} />
          </span>
          <span className="toast__text">{toast.text}</span>
        </div>
      )}
    </div>
  );
}

/** Shown when the clipboard is blocked: the link in a selectable field, already selected. */
export function LinkFallback({ url, onDismiss }: { url: string; onDismiss: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const touch = useMediaQuery('(pointer: coarse)');
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [url]);
  const share = () => {
    navigator.share({ title: 'Cairn scene', url }).then(onDismiss, () => {
      // Cancelled or refused: leave the box open so the link can still be copied by hand.
    });
  };
  return (
    <div
      className="link-fallback"
      role="dialog"
      aria-modal="false"
      aria-labelledby="link-fallback-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onDismiss();
        }
      }}
    >
      <p id="link-fallback-title" className="link-fallback__title">
        <Icon name="link" size={15} /> Copy this link to share the scene
      </p>
      <input
        ref={input}
        className="link-fallback__field"
        readOnly
        value={url}
        aria-label="Scene link"
        data-testid="link-fallback"
        onFocus={(e) => e.currentTarget.select()}
      />
      <p className="link-fallback__help">
        {touch
          ? 'The clipboard is blocked here, so press and hold the link, then choose Copy.'
          : 'The clipboard is blocked here, so press Ctrl+C (or ⌘C) to copy.'}
      </p>
      <div className="link-fallback__actions">
        {canShare && <GelButton label="Share" icon="link" onClick={share} hint="Share the link with another app." />}
        <GelButton label="Done" icon="check" onClick={onDismiss} hint="Close the link box." />
      </div>
    </div>
  );
}
