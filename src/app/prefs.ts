/**
 * Per-viewer conveniences remembered in this browser: brush settings and preview quality.
 * Storage can be missing or throw (private windows, blocked site data), so every access is
 * guarded and the app works the same without it.
 */
import {
  BRUSH_RADIUS_MAX,
  BRUSH_RADIUS_MIN,
  BRUSH_STRENGTH_MAX,
  BRUSH_STRENGTH_MIN,
} from '../scene/constants';
import { PREVIEW_SCALES, type PreviewScale } from '../ui/types';

const KEY = 'cairn.prefs.v1';

export interface Prefs {
  brushRadius: number;
  brushStrength: number;
  previewScale: PreviewScale;
}

export const DEFAULT_PREFS: Prefs = { brushRadius: 14, brushStrength: 0.5, previewScale: 0.75 };

export function loadPrefs(): Prefs {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT_PREFS;
    const p = JSON.parse(raw) as Partial<Prefs>;
    const num = (v: unknown, lo: number, hi: number, fallback: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
    return {
      brushRadius: Math.round(num(p.brushRadius, BRUSH_RADIUS_MIN, BRUSH_RADIUS_MAX, DEFAULT_PREFS.brushRadius)),
      brushStrength:
        Math.round(num(p.brushStrength, BRUSH_STRENGTH_MIN, BRUSH_STRENGTH_MAX, DEFAULT_PREFS.brushStrength) * 100) / 100,
      previewScale: PREVIEW_SCALES.includes(p.previewScale as PreviewScale)
        ? (p.previewScale as PreviewScale)
        : DEFAULT_PREFS.previewScale,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(prefs: Prefs): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Not persisted; nothing else depends on it.
  }
}
