/**
 * Global keyboard shortcuts: R render, Esc cancel or leave the render, 1-4 tools,
 * [ and ] brush size, Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z and Ctrl+Y redo.
 */
import { useEffect, useRef } from 'react';
import { TOOLS, type Tool } from '../ui/types';

export interface ShortcutHandlers {
  render(): void;
  escape(): void;
  tool(tool: Tool): void;
  brushSize(delta: number): void;
  undo(): void;
  redo(): void;
}

/** Typing into text fields must never trigger shortcuts; sliders and buttons may. */
function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    return !['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color'].includes(target.type);
  }
  return false;
}

export function useShortcuts(handlers: ShortcutHandlers, editing: boolean): void {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTextEntry(e.target)) return;
      const h = ref.current;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;

      if (mod && !e.altKey) {
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          h.undo();
        } else if ((key === 'z' && e.shiftKey) || key === 'y') {
          e.preventDefault();
          h.redo();
        }
        return;
      }
      if (e.altKey || e.repeat) {
        if (e.repeat && (key === '[' || key === ']') && editing) {
          e.preventDefault();
          h.brushSize(key === '[' ? -2 : 2);
        }
        return;
      }
      if (key === 'Escape') {
        h.escape();
        return;
      }
      if (key === 'r') {
        e.preventDefault();
        h.render();
        return;
      }
      if (!editing) return;
      if (key >= '1' && key <= '4') {
        e.preventDefault();
        h.tool(TOOLS[Number(key) - 1]);
      } else if (key === '[' || key === ']') {
        e.preventDefault();
        h.brushSize(key === '[' ? -2 : 2);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing]);
}
