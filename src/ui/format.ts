import type { RenderStage } from './types';

/** Seeds read as an 8-digit hex serial, split in two for legibility. */
export function formatSeed(seed: number): string {
  const hex = (seed >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return `${hex.slice(0, 4)} ${hex.slice(4)}`;
}

export function formatSeconds(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  return s < 10 ? `${s.toFixed(1)} s` : `${Math.round(s)} s`;
}

export function formatPercent(fraction: number): string {
  return `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`;
}

export function formatDegrees(deg: number): string {
  return `${Math.round(deg)}°`;
}

export function stageLabel(stage: RenderStage, samples: number, targetSamples: number): string {
  switch (stage) {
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
