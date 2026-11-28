/**
 * The studio's one toast, as a tiny external store, so code outside React (boot, the
 * pasted-link listener) can show a notice as easily as a button handler can.
 */
import { useSyncExternalStore } from 'react';
import type { ToastModel } from '../ui/types';

/** Short confirmations ("Link copied") stay this long; longer notices stay longer. */
const MIN_MS = 2400;
const MS_PER_CHAR = 75;

let current: ToastModel | null = null;
let last: string | null = null;
let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of [...listeners]) l();
}

/** Shows a toast, replacing any other. 'info' is a notice (something went differently than asked). */
export function showToast(text: string, opts: { tone?: ToastModel['tone']; ms?: number } = {}): void {
  seq += 1;
  current = { id: seq, text, tone: opts.tone ?? 'ok' };
  last = text;
  clearTimeout(timer);
  timer = setTimeout(() => {
    current = null;
    emit();
  }, opts.ms ?? Math.max(MIN_MS, text.length * MS_PER_CHAR));
  emit();
}

export function getToast(): ToastModel | null {
  return current;
}

/** The text of the most recent toast, even after it faded (a test hook). */
export function lastToastText(): string | null {
  return last;
}

export function subscribeToast(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useToast(): ToastModel | null {
  return useSyncExternalStore(subscribeToast, getToast, getToast);
}
