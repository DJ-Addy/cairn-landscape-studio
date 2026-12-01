import type { RenderStage } from './types';

/** Seeds read in decimal, exactly as in the PNG's file name (cairn-<seed>.png). */
export function formatSeed(seed: number): string {
  return String(seed >>> 0);
}

/** Frames per second the live preview can draw, from the GPU time of one frame. */
export function formatFps(frameMs: number): string {
  const fps = frameMs > 0 ? 1000 / frameMs : 0;
  return fps >= 240 ? '240+ fps' : Math.round(fps) + ' fps';
}

/** A compass bearing in whole degrees, 0 to 359 (359.6 reads as 0, not 360). */
export function formatBearing(deg: number): string {
  return (((Math.round(deg) % 360) + 360) % 360) + '°';
}

export function formatSeconds(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  return s < 10 ? `${s.toFixed(1)} s` : `${Math.round(s)} s`;
}

export function formatPercent(fraction: number): string {
  return `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`;
}

/** A gain read as a multiplier on two decimals: "×1.00" (Roughness). */
export function formatMultiplier(x: number): string {
  return `×${(Number.isFinite(x) ? x : 0).toFixed(2)}`;
}

/** A whole count with 0 read as "Off" (Terraces). */
export function formatCount(n: number): string {
  const k = Math.round(Number.isFinite(n) ? n : 0);
  return k <= 0 ? 'Off' : String(k);
}

export function formatDegrees(deg: number): string {
  return `${Math.round(deg)}°`;
}

export function stageLabel(stage: RenderStage, samples: number, targetSamples: number, objects = false): string {
  switch (stage) {
    case 'preparing':
      // Waiting for the render's shader program (first render with objects on a cold cache).
      return objects ? 'Preparing objects' : 'Preparing';
    case 'coarse':
      return 'Blocking in';
    case 'medium':
      return 'Refining';
    case 'full':
      return 'Full detail';
    case 'refine':
      return `Sampling ${Math.min(samples, targetSamples)}/${targetSamples}`;
    case 'done':
      return 'Done';
    case 'cancelled':
      return 'Cancelled';
  }
}
