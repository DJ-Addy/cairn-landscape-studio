import { useEffect, useReducer, useState, type RefObject } from 'react';
import { Keycap } from './controls';
import { Icon } from './icons';

/**
 * The strip along the bottom that explains whatever is under the pointer (or has
 * keyboard focus). Any element with data-hint feeds it; data-key adds a keycap.
 *
 * It remembers the element, not its text, and reads data-hint when it draws, so a control
 * whose hint changes under a resting pointer (Render becoming Rendering, the viewport after
 * a render) is described as it is now. A MutationObserver redraws it when such a hint
 * changes or the element goes away.
 */
export function HintStrip({
  rootRef,
  idleHint,
  status,
  statusHint,
}: {
  rootRef: RefObject<HTMLElement | null>;
  idleHint: string;
  status?: string;
  /** Explains the status readout when it is hovered. */
  statusHint?: string;
}) {
  const [target, setTarget] = useState<Element | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onOver = (e: Event) => setTarget(e.target instanceof Element ? e.target : null);
    const onFocus = (e: Event) => {
      if (e.target instanceof Element && e.target.matches(':focus-visible')) setTarget(e.target);
    };
    const onLeave = () => setTarget(null);
    root.addEventListener('pointerover', onOver);
    root.addEventListener('focusin', onFocus);
    root.addEventListener('pointerleave', onLeave);
    return () => {
      root.removeEventListener('pointerover', onOver);
      root.removeEventListener('focusin', onFocus);
      root.removeEventListener('pointerleave', onLeave);
    };
  }, [rootRef]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !target) return;
    const observer = new MutationObserver((records) => {
      const relevant = records.some((r) =>
        r.type === 'attributes' ? r.target === target || (r.target instanceof Node && r.target.contains(target)) : !target.isConnected,
      );
      if (relevant) redraw();
    });
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-hint', 'data-key'] });
    return () => observer.disconnect();
  }, [rootRef, target]);

  const el = target?.isConnected ? target.closest('[data-hint]') : null;
  const text = el?.getAttribute('data-hint') || '';
  const keys = el ? (el.getAttribute('data-key')?.split(' ').filter(Boolean) ?? []) : [];
  return (
    <footer className="hintstrip">
      <span className="hintstrip__icon" aria-hidden="true">
        <Icon name="info" size={14} />
      </span>
      <p className="hintstrip__text" aria-live="off">
        {text || idleHint}
      </p>
      {text && keys.length > 0 && (
        <span className="hintstrip__keys" aria-hidden="true">
          {keys.map((k) => (
            <Keycap key={k}>{k}</Keycap>
          ))}
        </span>
      )}
      {status && (
        <span className="hintstrip__status" data-hint={statusHint} data-testid="preview-status">
          {status}
        </span>
      )}
    </footer>
  );
}
