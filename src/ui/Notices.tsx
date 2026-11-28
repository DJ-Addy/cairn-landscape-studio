import { useEffect, useRef } from 'react';
import { GelButton } from './controls';
import { Icon } from './icons';
import type { ToastModel } from './types';

export function Toast({ toast }: { toast: ToastModel | null }) {
  return (
    <div className="toast-zone" role="status" aria-live="polite">
      {toast && (
        <div key={toast.id} className="toast">
          <span className="toast__bead" aria-hidden="true">
            <Icon name="check" size={13} />
          </span>
          {toast.text}
        </div>
      )}
    </div>
  );
}

/** Shown when the clipboard is blocked: the link in a selectable field, already selected. */
export function LinkFallback({ url, onDismiss }: { url: string; onDismiss: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [url]);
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
      <p className="link-fallback__help">The clipboard is blocked here, so press Ctrl+C (or ⌘C) to copy.</p>
      <GelButton label="Done" icon="check" onClick={onDismiss} hint="Close the link box." />
    </div>
  );
}
