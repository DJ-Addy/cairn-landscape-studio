/**
 * The sample gallery's app rules (sample-gallery spec), pure: what opening a sample does to the
 * scene, when the strip shows at start, the tiles' view model, and the texts it shows.
 */
import { SAMPLE_SCENES, type SampleId, type SampleScene } from '../scene/samples';
import type { Scene } from '../scene/types';
import { SKY_PRESETS } from '../sky/presets';
import { shapeKey } from '../terrain';
import type { GallerySample } from '../ui/types';
import { keepEyeAboveWater } from './waterGuard';

export const SAMPLES_DISMISSED_TOAST = 'Samples stay in the top bar.';

/** "Opened <name>. Undo returns to your scene." */
export function sampleOpenedToast(name: string): string {
  return `Opened ${name}. Undo returns to your scene.`;
}

/** "<name>: <description> One click opens it; Undo returns to your scene." */
export function sampleHint(sample: Pick<SampleScene, 'name' | 'description'>): string {
  return `${sample.name}: ${sample.description} One click opens it; Undo returns to your scene.`;
}

/**
 * A sample's thumbnail: a JPEG data URL, and whether it is the provisional still without the
 * sample's objects (drawn while their program compiles; the full still replaces it).
 */
export interface SampleThumb {
  url: string;
  partial: boolean;
}

/**
 * The key of a sample's still in the thumbnail cache: its id and its terrain shape
 * (terrain-shaping R6.5), so a still made for one shape is never shown for another (a sample
 * whose shape was retuned, or a hot reload while developing).
 */
export function stillKey(sample: Pick<SampleScene, 'id' | 'scene'>): string {
  return `${sample.id}:${shapeKey(sample.scene.terrain.shape)}`;
}

/** The scene after opening a sample: the sample itself, with the eye kept clear of its water. */
export function withSample(sample: SampleScene): Scene {
  return keepEyeAboveWater(sample.scene);
}

/** Whether the strip is shown when the page loads: not after a link, not once dismissed. */
export function stripShownAtStart(s: { arrivedOnLink: boolean; dismissed: boolean }): boolean {
  return !s.arrivedOnLink && !s.dismissed;
}

/** The view-model tiles, in SAMPLE_IDS order, with placeholders and any thumbnails ready so far. */
export function gallerySamples(thumbs: Partial<Record<SampleId, SampleThumb>>): GallerySample[] {
  return SAMPLE_SCENES.map((s) => ({
    id: s.id,
    name: s.name,
    description: s.description,
    hint: sampleHint(s),
    placeholder: SKY_PRESETS[s.scene.sky.preset].swatch,
    thumbnail: thumbs[s.id]?.url,
    thumbnailPartial: thumbs[s.id]?.partial === true ? true : undefined,
  }));
}
