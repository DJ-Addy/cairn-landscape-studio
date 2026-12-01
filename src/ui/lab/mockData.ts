/**
 * Mock data for the dev gallery. Self-contained on purpose: the lab must render before the
 * terrain, sky, material and render modules exist, so nothing here imports them.
 */
import type { MaterialId, ObjectKind, ObjectMaterialId, SceneObject, SkyPresetId, TerrainPresetId } from '../../scene/types';
import type {
  GalleryModel,
  MaterialOption,
  ObjectKindOption,
  ObjectMaterialOption,
  ObjectsModel,
  SkyPresetOption,
  StudioModel,
  TerrainPresetOption,
} from '../types';

const TERRAIN: { id: TerrainPresetId; label: string; description: string; f: (x: number, y: number) => number }[] = [
  {
    id: 'peaks',
    label: 'Peaks',
    description: 'Sharp ridges around a central massif.',
    f: (x, y) => Math.exp(-((x - 0.5) ** 2 + (y - 0.5) ** 2) * 9) * (0.7 + 0.3 * Math.abs(Math.sin(x * 19 + y * 7))),
  },
  {
    id: 'mesa',
    label: 'Mesa',
    description: 'Flat-topped tablelands over a desert floor.',
    f: (x, y) => (Math.sin(x * 6) * Math.cos(y * 5) > 0.2 ? 0.7 : 0.2) + 0.05 * Math.sin(x * 40),
  },
  {
    id: 'dunes',
    label: 'Dunes',
    description: 'A sand sea of wind-built ridges.',
    f: (x, y) => 0.4 + 0.25 * Math.sin(x * 22 + Math.sin(y * 6) * 2) * (0.6 + 0.4 * Math.cos(y * 3)),
  },
  {
    id: 'archipelago',
    label: 'Archipelago',
    description: 'A shallow sea scattered with islands.',
    f: (x, y) => Math.max(0, Math.sin(x * 11) * Math.sin(y * 9) + 0.15 * Math.sin(x * 37 + y * 23)),
  },
  {
    id: 'canyon',
    label: 'Canyon',
    description: 'A plateau cut by winding gorges.',
    f: (x, y) => (Math.abs(Math.sin(y * 8 + Math.sin(x * 5) * 1.8)) < 0.25 ? 0.15 : 0.7) + 0.04 * Math.sin(x * 50),
  },
];

/** A quick hillshade on a small canvas, standing in for the real relief thumbnails. */
function relief(f: (x: number, y: number) => number, size = 64): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const h = f(u, v);
      const dx = (f(u + 1 / size, v) - f(u - 1 / size, v)) * size * 0.25;
      const dy = (f(u, v + 1 / size) - f(u, v - 1 / size)) * size * 0.25;
      const shade = Math.max(0, Math.min(1, 0.6 - 0.5 * (dx + dy)));
      const o = (y * size + x) * 4;
      img.data[o] = (110 + 120 * h) * shade + 20;
      img.data[o + 1] = (112 + 100 * h) * shade + 18;
      img.data[o + 2] = (90 + 90 * h) * shade + 14;
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL();
}

export function mockTerrainPresets(withThumbnails: boolean): TerrainPresetOption[] {
  return TERRAIN.map((t) => ({
    id: t.id,
    label: t.label,
    description: t.description,
    thumbnail: withThumbnails ? relief(t.f) : undefined,
  }));
}

export const MOCK_SKIES: SkyPresetOption[] = (
  [
    ['clear', 'Clear', 'radial-gradient(circle at 70% 62%, #fffbe8 0, #fffbe8 7%, #ffe8b8aa 10%, #ffe8b800 33%), linear-gradient(to bottom, #2f5f9e 0%, #6f9cc9 45%, #bcd3e4 78%, #dfe6e6 100%)'],
    ['dusk', 'Dusk', 'radial-gradient(circle at 70% 62%, #ffe2a8 0, #ffe2a8 7%, #ff9a52aa 10%, #ff9a5200 33%), linear-gradient(to bottom, #232551 0%, #6b4a77 45%, #e08a62 78%, #f2b07a 100%)'],
    ['storm', 'Storm', 'radial-gradient(ellipse at 50% 30%, #8c949ccc 0, #2a2f3500 70%), linear-gradient(to bottom, #262b31 0%, #444c55 45%, #6d757d 78%, #8a8f92 100%)'],
    ['bloodMoon', 'Blood Moon', 'radial-gradient(circle at 22% 22%, rgba(255,240,235,0.9) 0, rgba(255,240,235,0) 2.2%), radial-gradient(circle at 64% 14%, rgba(255,240,235,0.9) 0, rgba(255,240,235,0) 2.2%), radial-gradient(circle at 70% 62%, #ff6a3a 0, #ff6a3a 13%, #80100aaa 16%, #80100a00 39%), linear-gradient(to bottom, #0b0408 0%, #2b0a12 45%, #6a1418 78%, #8a2a20 100%)'],
  ] as [SkyPresetId, string, string][]
).map(([id, label, swatch]) => ({ id, label, swatch }));

const sphere = (hi: string, mid: string, lo: string) =>
  'radial-gradient(circle closest-side at 36% 30%, rgba(255,255,255,0.55) 0%, rgba(255,255,255,0.12) 22%, rgba(0,0,0,0) 42%, rgba(0,0,0,0.38) 78%, rgba(0,0,0,0.72) 97%, rgba(0,0,0,0.85) 100%), ' +
  `linear-gradient(172deg, ${hi} 0%, ${hi} 26%, ${mid} 46%, ${lo} 100%)`;

export const MOCK_MATERIALS: MaterialOption[] = (
  [
    ['alpine', 'Alpine', sphere('#f1f1ee', '#6f7a52', '#4b5a3a')],
    ['sandstone', 'Sandstone', sphere('#e7c28e', '#c27a46', '#8d4f2c')],
    ['basalt', 'Basalt', sphere('#7b7c80', '#3b3c40', '#1d1e21')],
    ['tundra', 'Tundra', sphere('#d9d6c4', '#8f8a62', '#5b5a3e')],
    ['moonstone', 'Moonstone', sphere('#e6e9f2', '#9aa0b8', '#5d6278')],
  ] as [MaterialId, string, string][]
).map(([id, label, swatch]) => ({ id, label, swatch }));

export const MOCK_OBJECT_KINDS: ObjectKindOption[] = (
  [
    ['sphere', 'Sphere', false],
    ['cube', 'Cube', true],
    ['cylinder', 'Cylinder', false],
    ['cone', 'Cone', false],
    ['torus', 'Ring', true],
    ['cairn', 'Cairn', true],
  ] as [ObjectKind, string, boolean][]
).map(([id, label, turns]) => ({ id, label, turns }));

export const MOCK_OBJECT_MATERIALS: ObjectMaterialOption[] = (
  [
    ['mirrorChrome', 'Chrome', sphere('#c9d6ea', '#6c7c95', '#1d2026')],
    ['clearGlass', 'Glass', sphere('#e6f4f2', '#8fb9c4', '#33505a')],
    ['gold', 'Gold', sphere('#ffe2a0', '#c8902e', '#5a3a0c')],
    ['polishedStone', 'Polished stone', sphere('#c3c6cc', '#7d8189', '#3b3e44')],
    ['matteClay', 'Matte clay', sphere('#e0a382', '#a3613f', '#5e3522')],
    ['checker', 'Checker', `conic-gradient(from 30deg, #e8e4dc 0 25%, #26272b 0 50%, #e8e4dc 0 75%, #26272b 0 100%)`],
  ] as [ObjectMaterialId, string, string][]
).map(([id, label, swatch]) => ({ id, label, swatch }));

const MOCK_OBJECTS: SceneObject[] = [
  { kind: 'sphere', material: 'mirrorChrome', u: 0.59, v: 0.45, lift: 0, size: 0.08, yaw: 0 },
  { kind: 'torus', material: 'clearGlass', u: 0.65, v: 0.22, lift: 0.02, size: 0.075, yaw: 35 },
  { kind: 'cairn', material: 'polishedStone', u: 0.62, v: 0.54, lift: 0, size: 0.06, yaw: 15 },
];

export function mockObjects(selected: number | null = null): ObjectsModel {
  return { objects: MOCK_OBJECTS, selected, kinds: MOCK_OBJECT_KINDS, materials: MOCK_OBJECT_MATERIALS, max: 12 };
}

/** A painted 16:9 stand-in for a rendered thumbnail: sky, sun, a ridge and its water (an SVG data URL, like a JPEG one). */
function paintedThumb(zenith: string, horizon: string, land: string, sun: string): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 160 90'><defs><linearGradient id='s' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='${zenith}'/><stop offset='1' stop-color='${horizon}'/></linearGradient></defs><rect width='160' height='90' fill='url(#s)'/><circle cx='118' cy='34' r='7' fill='${sun}'/><path d='M0 62 L30 40 L52 52 L80 26 L104 50 L130 44 L160 60 L160 90 L0 90Z' fill='${land}'/><rect y='64' width='160' height='26' fill='${zenith}' opacity='0.55'/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/**
 * Six mock samples for the gallery strip: mock names and sky-swatch placeholders, two of them
 * with a painted SVG stand-in for a rendered thumbnail. Never the real sample table.
 */
export function mockGallery(open = false, openedId: string | null = null): GalleryModel {
  const sky = (id: SkyPresetId) => MOCK_SKIES.find((s) => s.id === id)!.swatch;
  const rows: [string, string, SkyPresetId, string?][] = [
    ['mockStorm', 'Grey Ridge', 'storm'],
    ['mockDusk', 'Red Butte', 'dusk', paintedThumb('#b06a7a', '#f0b27a', '#8a4a2e', '#ffd9a0')],
    ['mockClear', 'Blue Cove', 'clear'],
    ['mockSnow', 'White Shelf', 'clear', paintedThumb('#4f86d4', '#c9dbef', '#6d7f8c', '#fff6dc')],
    ['mockSand', 'Sand Bar', 'dusk'],
    ['mockMoon', 'Night Stack', 'bloodMoon'],
  ];
  return {
    samples: rows.map(([id, name, skyId, thumb]) => ({
      id,
      name,
      description: `A mock sample under the ${skyId} sky, for the lab.`,
      hint: `${name}: a mock sample. One click opens it; Undo returns to your scene.`,
      placeholder: sky(skyId),
      thumbnail: thumb,
    })),
    open,
    openedId,
  };
}

export function mockModel(): StudioModel {
  return {
    terrain: {
      seed: 0x3a9f21c0,
      preset: 'peaks',
      presets: mockTerrainPresets(true),
      strokeCount: 3,
      shape: { roughness: 1.2, erosion: 0.35, terraces: 4, terraceStrength: 0.8 },
    },
    sculpt: { tool: 'raise', radius: 18, strength: 0.4 },
    sky: {
      preset: 'dusk',
      presets: MOCK_SKIES,
      sun: { azimuth: 220, elevation: 14 },
      haze: 0.45,
      cameraYaw: 35,
      atmosphere: { clouds: { coverage: 0.5, altitude: 0.4 }, fog: { density: 0.2, height: 0.25 } },
    },
    material: { id: 'alpine', options: MOCK_MATERIALS },
    water: { enabled: true, level: 0.22 },
    view: { yaw: 35, pitch: 22, distance: 2.6, previewScale: 0.75 },
    history: { canUndo: true, canRedo: false },
    render: { phase: 'idle' },
    toast: null,
    linkFallback: null,
    previewMs: 7.4,
    leftPage: 'land',
    objects: mockObjects(),
    gallery: mockGallery(),
  };
}
