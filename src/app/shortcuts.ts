/**
 * Global keyboard shortcuts: R render, Esc (the link fallback, then the render, then the object
 * selection, then the samples strip), 1-4 tools, [ and ] brush size, Delete or Backspace the selected object,
 * Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z and Ctrl+Y redo.
 */
import { useEffect, useRef } from 'react';
import { TOOLS, type RenderStatus, type Tool } from '../ui/types';

export interface ShortcutHandlers {
  render(): void;
  escape(): void;
  tool(tool: Tool): void;
  brushSize(delta: number): void;
  undo(): void;
  redo(): void;
  /** Delete or Backspace: remove the selected object (the app acts only on the Objects page with a selection). */
  deleteObject(): void;
}

/**
 * What Escape closes: the first of these that is open (objects spec R9.2, sample-gallery spec
 * R3.12, decisions.md item 7): the link fallback, a running or finished render, the object
 * selection, then the samples strip.
 */
export type EscapeTarget = 'linkFallback' | 'render' | 'selection' | 'gallery';

export function escapeTarget(state: {
  linkFallback: boolean;
  renderPhase: RenderStatus['phase'];
  selection: number | null;
  /** The samples strip is on screen (never in the phone viewer). */
  galleryOpen?: boolean;
}): EscapeTarget | null {
  if (state.linkFallback) return 'linkFallback';
  if (state.renderPhase !== 'idle') return 'render';
  if (state.selection !== null) return 'selection';
  if (state.galleryOpen) return 'gallery';
  return null;
}

/** The keys a focused, closed <select> uses itself: moving through options and typing to jump to one. */
function selectUsesKey(select: HTMLSelectElement, e: KeyboardEvent): boolean {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'Enter', ' '].includes(e.key)) {
    return true;
  }
  if (e.key.length !== 1) return false;
  // Type-ahead: a character that starts one of its options ("1" for 100%) belongs to the select.
  const ch = e.key.toLowerCase();
  return Array.from(select.options).some((o) => o.text.trim().toLowerCase().startsWith(ch));
}

/**
 * Whether the focused element keeps this key to itself. Text fields keep everything (typing,
 * their own undo); a select keeps only the keys it uses, so R, the tool keys, undo and Esc
 * still work after picking a Preview quality; sliders and buttons keep nothing.
 */
export function keyBelongsToFocus(target: EventTarget | null, e: KeyboardEvent): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLSelectElement) return !(e.ctrlKey || e.metaKey) && selectUsesKey(target, e);
  if (target instanceof HTMLInputElement) {
    return !['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color'].includes(target.type);
  }
  return false;
}

/** Windows reports AltGr (how German, French and Nordic layouts type [ and ]) as Ctrl+Alt. */
function isAltGraph(e: KeyboardEvent): boolean {
  return (typeof e.getModifierState === 'function' && e.getModifierState('AltGraph')) || (e.ctrlKey && e.altKey);
}

/** The shortcut a key press asks for, or null. Pure, so it can be tested without a page. */
export type ShortcutAction =
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'escape' }
  | { kind: 'render' }
  | { kind: 'tool'; tool: Tool }
  | { kind: 'brushSize'; delta: number }
  | { kind: 'deleteObject' };

export function shortcutFor(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'repeat'> & Partial<Pick<KeyboardEvent, 'getModifierState'>>,
  editing: boolean,
): ShortcutAction | null {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  // [ and ] by the character they type, whatever modifiers the layout needs for it (AltGr).
  if (key === '[' || key === ']') {
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (!editing || !(plain || isAltGraph(e as KeyboardEvent))) return null;
    return { kind: 'brushSize', delta: key === '[' ? -2 : 2 };
  }
  const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
  if (mod) {
    if (key === 'z' && !e.shiftKey) return { kind: 'undo' };
    if ((key === 'z' && e.shiftKey) || key === 'y') return { kind: 'redo' };
    return null;
  }
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return null;
  if (key === 'Escape') return { kind: 'escape' };
  if (key === 'r') return { kind: 'render' };
  if (!editing) return null;
  if (key >= '1' && key <= '4' && key.length === 1) return { kind: 'tool', tool: TOOLS[Number(key) - 1] };
  // Delete on a PC, Backspace on a Mac keyboard; a held key never deletes a second object, and
  // with Shift (Shift+Delete is Cut on Windows) neither deletes anything.
  if ((key === 'Delete' || key === 'Backspace') && !e.shiftKey) return { kind: 'deleteObject' };
  return null;
}

export function useShortcuts(handlers: ShortcutHandlers, editing: boolean): void {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || keyBelongsToFocus(e.target, e)) return;
      const action = shortcutFor(e, editing);
      if (!action) return;
      const h = ref.current;
      if (action.kind !== 'escape') e.preventDefault();
      switch (action.kind) {
        case 'undo':
          h.undo();
          break;
        case 'redo':
          h.redo();
          break;
        case 'escape':
          h.escape();
          break;
        case 'render':
          h.render();
          break;
        case 'tool':
          h.tool(action.tool);
          break;
        case 'brushSize':
          h.brushSize(action.delta);
          break;
        case 'deleteObject':
          h.deleteObject();
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing]);
}
