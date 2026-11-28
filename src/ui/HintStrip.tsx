import { useEffect, useState, type RefObject } from 'react';
import { Keycap } from './controls';
import { Icon } from './icons';

interface Hint {
  text: string;
  keys: string | null;
}

/**
 * The strip along the bottom that explains whatever is under the pointer (or has
 * keyboard focus). Any element with data-hint feeds it; data-key adds a keycap.
 */
export function HintStrip({
  rootRef,
  idleHint,
  status,
}: {
  rootRef: RefObject<HTMLElement | null>;
  idleHint: string;
  status?: string;
}) {
  const [hint, setHint] = useState<Hint | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const pick = (target: EventTarget | null) => {
      const el = target instanceof Element ? target.closest('[data-hint]') : null;
      setHint(el ? { text: el.getAttribute('data-hint') ?? '', keys: el.getAttribute('data-key') } : null);
    };
    const onOver = (e: Event) => pick(e.target);
    const onFocus = (e: Event) => {
      if (e.target instanceof Element && e.target.matches(':focus-visible')) pick(e.target);
    };
    const onLeave = () => setHint(null);
    root.addEventListener('pointerover', onOver);
    root.addEventListener('focusin', onFocus);
    root.addEventListener('pointerleave', onLeave);
    return () => {
      root.removeEventListener('pointerover', onOver);
      root.removeEventListener('focusin', onFocus);
      root.removeEventListener('pointerleave', onLeave);
    };
  }, [rootRef]);

  const keys = hint?.keys?.split(' ').filter(Boolean) ?? [];
  return (
    <footer className="hintstrip">
      <span className="hintstrip__icon" aria-hidden="true">
        <Icon name="info" size={14} />
      </span>
      <p className="hintstrip__text" aria-live="off">
        {hint?.text || idleHint}
      </p>
      {keys.length > 0 && (
        <span className="hintstrip__keys" aria-hidden="true">
          {keys.map((k) => (
            <Keycap key={k}>{k}</Keycap>
          ))}
        </span>
      )}
      {status && <span className="hintstrip__status">{status}</span>}
    </footer>
  );
}
