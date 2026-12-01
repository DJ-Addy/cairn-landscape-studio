import { timingLimit } from '../testTiming';
import { deflateSync, strToU8 } from 'fflate';
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OBJECT_COUNT_MAX } from './constants';
import { DEFAULT_ATMOSPHERE, DEFAULT_SCENE, DEFAULT_SHAPE } from './defaults';
import { arbRawScene, arbScene, sceneProblems } from './scene.arb';
import {
  base64UrlToBytes,
  bytesToBase64Url,
  decodeScene,
  encodeScene,
  readSceneLink,
  sceneFromLocation,
  sceneToUrl,
} from './serialize';
import { OBJECT_KINDS, OBJECT_MATERIAL_IDS, type AtmosphereState, type BrushStroke, type Scene } from './types';
import { normalizeScene } from './validate';

/** Plain deflate, without the link dictionary. */
const deflateText = (text: string): string => bytesToBase64Url(deflateSync(strToU8(text), { level: 9 }));

/**
 * A link made with the first release of the format. If this stops decoding, links people
 * have already shared are broken: do not update the payload, fix the decoder.
 */
const GOLDEN_PAYLOAD =
  'jZRRDoAgDEMvRAyMCfNw3N0yVEaAxI9-8NPQvW7b-FcQyjFxtfnStQX5VyEeK4Rnb5D3romgADEUMdD9CoDF0Ehjl-Ak3iUYCa1rqSs9Y6HTHwhowCQd5kuGZUWm34ElHL0Ahk4MM54gWSM8gKj-wiJiIFFGUUq5AQ';
const GOLDEN_SCENE: Scene = {
  v: 1,
  terrain: {
    seed: 918273645,
    preset: 'canyon',
    strokes: [
      { mode: 'raise', radius: 14, strength: 0.4, points: [100, 100, 102, 101, 104, 103] },
      { mode: 'smooth', radius: 8, strength: 0.3, points: [60, 180, 61, 182] },
    ],
    // The first release had no terrain shape: a link without one opens with the neutral default.
    shape: DEFAULT_SHAPE,
  },
  // The first release had no atmosphere: a link without one opens with the neutral default.
  sky: { preset: 'dusk', sun: { azimuth: 250.5, elevation: 6.2 }, haze: 0.48, atmosphere: DEFAULT_ATMOSPHERE },
  material: { id: 'sandstone' },
  water: { enabled: false, level: 0.31 },
  camera: { yaw: 187.3, pitch: 12.5, distance: 2.41, fov: 38 },
  // The first release had no objects either: a link without them opens with none.
  objects: [],
};

/**
 * Payloads the encoder produced before the atmosphere block existed (built from the previous
 * commit's serialize.ts). A scene at the default atmosphere must still encode to exactly these,
 * so links shared since then, and their length, are unchanged.
 */
const PRE_ATMOSPHERE_PAYLOADS: [string, Scene][] = [
  ['w-l9QyNjE-p53xzV-4YgF8O8D2JT2feGRkD7oL5H8zwwZcM9DwA', DEFAULT_SCENE],
  [GOLDEN_PAYLOAD, GOLDEN_SCENE],
  [
    'w-l9QyNjE5K9D8kzWLxvgOZ9CyTvm9DA-4ZGQAuh3kfzPTBpw30PAA',
    { ...DEFAULT_SCENE, sky: { preset: 'storm', sun: { azimuth: 100, elevation: 38 }, haze: 0.45, atmosphere: DEFAULT_ATMOSPHERE } },
  ],
];

/**
 * A link with objects, made once when objects were added (Nov 29, 2026) and never edited: it
 * pins the object key names and their order in the link. If this stops decoding, links with
 * objects that people have shared are broken: do not update the payload, fix the decoder.
 */
const GOLDEN_OBJECTS_PAYLOAD =
  'rZRNDoIwFITvwhqblhbRtUfwBFprWvkpKfH-zistpibu2JEQZt7Hm3l_8UUj1X74XYkvaOKMT88704sGfon-Bx7JzvB15e8vo1OJejeR8TJbE6gL35Gq0YXgw8UGP9KbN7m255p-HWdKISaDe4IfpotboahBcRQsetPWNxemUnr2g1useVzj8Ujair6O4q3E-Kv4gTPOsZLswLHG6CAlQ4A2E5wtVLgw0dboPt6hKH9skY0oL7H5NDrj1PmsDbg1RqeOCRT9Aw';
/** A Chrome sphere, a Polished stone cairn and a Checker ring on the default scene. */
const GOLDEN_OBJECTS_SCENE: Scene = {
  ...DEFAULT_SCENE,
  objects: [
    { kind: 'sphere', material: 'mirrorChrome', u: 0.59, v: 0.448, lift: 0, size: 0.12, yaw: 0 },
    { kind: 'cairn', material: 'polishedStone', u: 0.412, v: 0.537, lift: -0.004, size: 0.06, yaw: 33.5 },
    { kind: 'torus', material: 'checker', u: 0.655, v: 0.31, lift: 0.02, size: 0.09, yaw: 287.1 },
  ],
};

/** A storm with a low deck and valley fog (the storm preset's suggestion). */
const FOGGY_ATMOSPHERE: AtmosphereState = { clouds: { coverage: 0.9, altitude: 0.3 }, fog: { density: 0.4, height: 0.35 } };

/** Raw deflated payloads: valid base64url and valid deflate, arbitrary content inside. */
const arbDeflatedText = fc.oneof(fc.string(), fc.json(), fc.string({ unit: 'binary' })).map(deflateText);

/** Characters outside every payload alphabet (base64url, base64, padding). */
const NON_PAYLOAD = /[^A-Za-z0-9_\-+/=]/;
/** What decodeScene ignores around a payload: anything outside the alphabet at either end. */
const trimmed = (text: string): string => text.replace(/^[^A-Za-z0-9_\-+/=]+|[^A-Za-z0-9_\-+/=]+$/gu, '');

/** Strings with at least one character no encoder ever emits inside the payload itself. */
const arbGarbage = fc
  .tuple(fc.string(), fc.constantFrom('!', '.', '~', '*', '$', '%', '#', '&', 'é', '\u0000', '\u{1F5FB}', ' '), fc.string())
  .map(([a, b, c]) => a + b + c)
  .filter((text) => NON_PAYLOAD.test(trimmed(text)));

/** What chat apps, mail clients and prose glue onto the end of a pasted link. */
const LINK_TAILS = ['.', ',', ';', ':', ')', ']', '>', "'", '"', '!', '?', '…', ').', '".', ' ', '\n', '\t', ' ', '​', '),', ']]', '>.'];

/** A sculpting session: many strokes, each a short random walk of dab centres. */
function sculptedScene(strokeCount: number, dabsPerStroke: number, seed = 1): Scene {
  let state = seed;
  const rand = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const strokes: BrushStroke[] = [];
  for (let i = 0; i < strokeCount; i++) {
    let x = Math.floor(rand() * 256);
    let y = Math.floor(rand() * 256);
    const points: number[] = [];
    for (let j = 0; j < dabsPerStroke; j++) {
      x = Math.min(255, Math.max(0, x + Math.round((rand() - 0.5) * 8)));
      y = Math.min(255, Math.max(0, y + Math.round((rand() - 0.5) * 8)));
      points.push(x, y);
    }
    strokes.push({ mode: i % 3 === 0 ? 'lower' : 'raise', radius: 6 + (i % 20), strength: 0.35, points });
  }
  return normalizeScene({ ...DEFAULT_SCENE, terrain: { ...DEFAULT_SCENE.terrain, strokes } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('share link encoding', () => {
  it('P1: saving a scene to a link and loading it back gives the same scene', () => {
    fc.assert(
      fc.property(arbScene, (s) => {
        expect(decodeScene(encodeScene(s))).toEqual(s);
      }),
      { numRuns: 500 },
    );
  });

  it('P1: the round-trip also holds for scenes normalized from wild input', () => {
    fc.assert(
      fc.property(arbRawScene, (raw) => {
        const s = normalizeScene(raw);
        expect(decodeScene(encodeScene(s))).toEqual(s);
      }),
      { numRuns: 500 },
    );
  });

  it('P1: sceneToUrl then sceneFromLocation reopens the same scene', () => {
    fc.assert(
      fc.property(arbScene, fc.constantFrom('https://cairn.example/', 'http://localhost:5173/app/?q=1', 'https://x.test/#old=1'), (s, base) => {
        const url = sceneToUrl(s, base);
        expect(url.startsWith(base.split('#')[0] + '#scene=')).toBe(true);
        const hash = new URL(url).hash;
        expect(sceneFromLocation({ hash })).toEqual(s);
        expect(sceneFromLocation({ hash: `#view=2&${hash.slice(1)}&debug` })).toEqual(s);
      }),
      { numRuns: 200 },
    );
  });

  it('encodes the default scene into a short link', () => {
    const encoded = encodeScene(DEFAULT_SCENE);
    console.info(`[scene] default scene payload: ${encoded.length} chars; full link adds the page URL + 7`);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(encoded.length).toBeLessThanOrEqual(64);
  });

  it('keeps an edited, lightly sculpted scene link short', () => {
    const encoded = encodeScene(GOLDEN_SCENE);
    console.info(`[scene] edited scene with 2 strokes: ${encoded.length} chars`);
    expect(encoded.length).toBeLessThanOrEqual(200);
  });

  it('still opens links made with the frozen link format', () => {
    expect(decodeScene(GOLDEN_PAYLOAD)).toEqual(GOLDEN_SCENE);
  });

  it('decodes payloads deflated without the dictionary', () => {
    fc.assert(
      fc.property(arbScene, (s) => {
        expect(decodeScene(deflateText(JSON.stringify(s)))).toEqual(s);
      }),
      { numRuns: 100 },
    );
  });

  it('keeps a heavily sculpted scene to a link that fits in any browser', () => {
    const s = sculptedScene(150, 80); // 12 000 dabs
    const encoded = encodeScene(s);
    console.info(`[scene] 150 strokes x 80 dabs: ${encoded.length} chars`);
    expect(decodeScene(encoded)).toEqual(s);
    expect(encoded.length).toBeLessThan(200_000);
  });

  it('AtmLinkOmitAtDefaults: a scene at the default atmosphere encodes exactly as before the atmosphere existed', () => {
    for (const [payload, scene] of PRE_ATMOSPHERE_PAYLOADS) {
      expect(encodeScene(scene)).toBe(payload);
      expect(decodeScene(payload)).toEqual(normalizeScene(scene));
    }
    expect(encodeScene(DEFAULT_SCENE).length).toBe(51);
  });

  it('AtmLinkRoundTrip (P1): a non-default atmosphere travels in the link and comes back exactly', () => {
    const foggy = normalizeScene({ ...GOLDEN_SCENE, sky: { ...GOLDEN_SCENE.sky, atmosphere: FOGGY_ATMOSPHERE } });
    const encoded = encodeScene(foggy);
    expect(decodeScene(encoded)).toEqual(foggy);
    expect(decodeScene(encoded)?.sky.atmosphere).toEqual(FOGGY_ATMOSPHERE);
    console.info(`[scene] edited scene with 2 strokes and a set atmosphere: ${encoded.length} chars`);
    expect(encoded.length).toBeLessThanOrEqual(260);
    // Changing any one value from its default puts the whole block in the link.
    for (const atmosphere of [
      { ...DEFAULT_ATMOSPHERE, clouds: { ...DEFAULT_ATMOSPHERE.clouds, coverage: 0.501 } },
      { ...DEFAULT_ATMOSPHERE, clouds: { ...DEFAULT_ATMOSPHERE.clouds, altitude: 0 } },
      { ...DEFAULT_ATMOSPHERE, fog: { ...DEFAULT_ATMOSPHERE.fog, density: 0.001 } },
      { ...DEFAULT_ATMOSPHERE, fog: { ...DEFAULT_ATMOSPHERE.fog, height: 1 } },
    ]) {
      const s = normalizeScene({ ...DEFAULT_SCENE, sky: { ...DEFAULT_SCENE.sky, atmosphere } });
      expect(encodeScene(s)).not.toBe(encodeScene(DEFAULT_SCENE));
      expect(decodeScene(encodeScene(s))).toEqual(s);
    }
  });

  it('AtmLinkRoundTrip (P1): every atmosphere the sliders can set round-trips', () => {
    const unit = fc.integer({ min: 0, max: 1000 }).map((n) => n / 1000);
    fc.assert(
      fc.property(arbScene, unit, unit, unit, unit, (s, coverage, altitude, density, height) => {
        const atmosphere = { clouds: { coverage, altitude }, fog: { density, height } };
        const scene = normalizeScene({ ...s, sky: { ...s.sky, atmosphere } });
        expect(scene.sky.atmosphere).toEqual(atmosphere);
        expect(decodeScene(encodeScene(scene))).toEqual(scene);
      }),
      { numRuns: 300 },
    );
  });

  it('P1: a default shape stays out of the link whatever the atmosphere holds', () => {
    // An older link has no shape at all: with the default shape a scene encodes to exactly its bytes.
    const foggy = normalizeScene({ ...GOLDEN_SCENE, sky: { ...GOLDEN_SCENE.sky, atmosphere: FOGGY_ATMOSPHERE } });
    const { shape: _none, ...unshapedTerrain } = foggy.terrain;
    expect(encodeScene({ ...foggy, terrain: unshapedTerrain } as Scene)).toBe(encodeScene(foggy));
    const both = normalizeScene({ ...GOLDEN_OBJECTS_SCENE, sky: { ...DEFAULT_SCENE.sky, atmosphere: FOGGY_ATMOSPHERE } });
    const { shape: _gone, ...bareTerrain } = both.terrain;
    expect(encodeScene({ ...both, terrain: bareTerrain } as Scene)).toBe(encodeScene(both));
    // A set shape travels, with or without the other blocks, and comes back.
    for (const s of [foggy, both, GOLDEN_SCENE, DEFAULT_SCENE]) {
      const shaped = normalizeScene({ ...s, terrain: { ...s.terrain, shape: { ...DEFAULT_SHAPE, terraces: 6 } } });
      expect(encodeScene(shaped)).not.toBe(encodeScene(s));
      expect(decodeScene(encodeScene(shaped))).toEqual(shaped);
      expect(decodeScene(encodeScene(s))?.terrain.shape).toEqual(DEFAULT_SHAPE);
    }
    // Changing any one value from its default puts the whole block in the link.
    for (const patch of [{ roughness: 0.99 }, { erosion: 0.01 }, { terraces: 1 }, { terraceStrength: 0 }]) {
      const s = normalizeScene({ ...DEFAULT_SCENE, terrain: { ...DEFAULT_SCENE.terrain, shape: { ...DEFAULT_SHAPE, ...patch } } });
      expect(encodeScene(s)).not.toBe(encodeScene(DEFAULT_SCENE));
      expect(decodeScene(encodeScene(s))).toEqual(s);
    }
  });

  it('P1: a shaped scene round-trips in a short link', () => {
    const shape = { roughness: 1.35, erosion: 0.6, terraces: 7, terraceStrength: 0.8 };
    const s = normalizeScene({ ...DEFAULT_SCENE, terrain: { ...DEFAULT_SCENE.terrain, shape } });
    expect(s.terrain.shape).toEqual(shape);
    const encoded = encodeScene(s);
    console.info(`[scene] default scene with a set shape: ${encoded.length} chars`);
    expect(decodeScene(encoded)).toEqual(s);
    expect(encoded.length).toBeLessThanOrEqual(128);
  });

  it("P5: a scene's objects survive the link round trip, in order", () => {
    fc.assert(
      fc.property(arbScene, (s) => {
        const back = decodeScene(encodeScene(s));
        expect(back).toEqual(s);
        expect(back?.objects).toEqual(s.objects);
      }),
      { numRuns: 300 },
    );
  });

  it('P5: normalizing objects is idempotent and keeps at most 12 in range', () => {
    fc.assert(
      fc.property(arbRawScene, (raw) => {
        const s = normalizeScene(raw);
        expect(normalizeScene(s)).toEqual(s);
        expect(s.objects.length).toBeLessThanOrEqual(OBJECT_COUNT_MAX);
        expect(sceneProblems(s)).toEqual([]);
        expect(decodeScene(encodeScene(s))?.objects).toEqual(s.objects);
      }),
      { numRuns: 300 },
    );
  });

  it('still opens the frozen link with objects', () => {
    expect(decodeScene(GOLDEN_OBJECTS_PAYLOAD)).toEqual(GOLDEN_OBJECTS_SCENE);
    expect(encodeScene(GOLDEN_OBJECTS_SCENE)).toBe(GOLDEN_OBJECTS_PAYLOAD);
  });

  it('a scene without objects leaves them out of the link; one with objects carries them', () => {
    expect(encodeScene(normalizeScene({ ...DEFAULT_SCENE, objects: [] }))).toBe(encodeScene(DEFAULT_SCENE));
    const { objects: _none, ...older } = DEFAULT_SCENE;
    expect(encodeScene(older as Scene)).toBe(encodeScene(DEFAULT_SCENE));
    expect(encodeScene(GOLDEN_OBJECTS_SCENE)).not.toBe(encodeScene(DEFAULT_SCENE));
    // With a set atmosphere too: both blocks travel, and come back.
    const both = normalizeScene({ ...GOLDEN_OBJECTS_SCENE, sky: { ...DEFAULT_SCENE.sky, atmosphere: FOGGY_ATMOSPHERE } });
    expect(decodeScene(encodeScene(both))).toEqual(both);
  });

  it(`a scene with ${OBJECT_COUNT_MAX} objects encodes in at most 700 characters`, () => {
    const objects = Array.from({ length: OBJECT_COUNT_MAX }, (_, i) => ({
      kind: OBJECT_KINDS[i % OBJECT_KINDS.length],
      material: OBJECT_MATERIAL_IDS[(i * 5) % OBJECT_MATERIAL_IDS.length],
      u: 0.1 + i * 0.0713,
      v: 0.9 - i * 0.0637,
      lift: -0.05 + i * 0.0131,
      size: 0.05 + i * 0.0277,
      yaw: i * 27.37,
    }));
    const s = normalizeScene({ ...GOLDEN_SCENE, objects });
    expect(s.objects).toHaveLength(OBJECT_COUNT_MAX);
    const encoded = encodeScene(s);
    console.info(`[scene] edited scene with 2 strokes and ${OBJECT_COUNT_MAX} objects: ${encoded.length} chars`);
    expect(decodeScene(encoded)).toEqual(s);
    expect(encoded.length).toBeLessThanOrEqual(700);
  });

  it('encodes the normalized scene, not the raw one', () => {
    const raw = { ...DEFAULT_SCENE, sky: { ...DEFAULT_SCENE.sky, haze: DEFAULT_SCENE.sky.haze + 1e-8, junk: 1 } } as unknown as Scene;
    expect(encodeScene(raw)).toBe(encodeScene(DEFAULT_SCENE));
  });
});

describe('decodeScene on bad input', () => {
  it('returns null for garbage strings', () => {
    fc.assert(
      fc.property(arbGarbage, (text) => {
        expect(decodeScene(text)).toBeNull();
      }),
      { numRuns: 1000 },
    );
  });

  it('never throws on any string, and anything it returns is a valid scene', () => {
    const anyString = fc.oneof(
      fc.string(),
      fc.string({ unit: 'binary' }),
      fc.string({ unit: fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.split('')) }),
      fc.uint8Array({ maxLength: 64 }).map(bytesToBase64Url),
      arbDeflatedText,
    );
    fc.assert(
      fc.property(anyString, (text) => {
        const s = decodeScene(text);
        if (s !== null) expect(sceneProblems(s)).toEqual([]);
      }),
      { numRuns: 2000 },
    );
  });

  it('returns null for valid deflate that is not a JSON object', () => {
    for (const text of ['', 'null', '42', '"scene"', 'true', '[1,2,3]', '[]', '{"sky":', 'not json', '\u0000\u0001']) {
      expect(decodeScene(deflateText(text))).toBeNull();
    }
  });

  it('returns null for empty, non-string and padded-wrong input', () => {
    expect(decodeScene('')).toBeNull();
    expect(decodeScene('   ')).toBeNull();
    expect(decodeScene('A')).toBeNull(); // 6 bits cannot make a byte
    expect(decodeScene('AAAA===')).toBeNull();
    expect(decodeScene(undefined as unknown as string)).toBeNull();
    expect(decodeScene(42 as unknown as string)).toBeNull();
  });

  it('normalizes a partial JSON object into a full scene', () => {
    const s = decodeScene(deflateText('{"sky":{"preset":"storm","haze":0.81234}}'));
    expect(s).not.toBeNull();
    expect(s?.sky).toEqual({ preset: 'storm', sun: DEFAULT_SCENE.sky.sun, haze: 0.812, atmosphere: DEFAULT_ATMOSPHERE });
    expect(s?.terrain).toEqual(DEFAULT_SCENE.terrain);
  });

  it('refuses a deflate bomb quickly instead of inflating it', () => {
    const bomb = bytesToBase64Url(deflateSync(new Uint8Array(24 * 1024 * 1024).fill(32), { level: 9 }));
    const started = performance.now();
    expect(decodeScene(bomb)).toBeNull();
    const ms = performance.now() - started;
    console.info(`[scene] 24 MB deflate bomb (${bomb.length} chars) refused in ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(timingLimit(2000));
  });

  it('ignores punctuation and whitespace glued onto either end of a link', () => {
    const s = normalizeScene({ ...GOLDEN_SCENE, terrain: { ...GOLDEN_SCENE.terrain, preset: 'dunes' } });
    const encoded = encodeScene(s);
    for (const tail of LINK_TAILS) {
      expect(decodeScene(encoded + tail), JSON.stringify(tail)).toEqual(s);
      expect(decodeScene('(' + encoded + tail), JSON.stringify(tail)).toEqual(s);
      expect(sceneFromLocation({ hash: `#scene=${encoded}${tail}` }), JSON.stringify(tail)).toEqual(s);
    }
    // Browsers percent-encode some of these in the address bar.
    for (const tail of ['%22', '%3E', '%20', '%E2%80%A6', '%29.', '%']) {
      expect(sceneFromLocation({ hash: `#scene=${encoded}${tail}` }), tail).toEqual(s);
    }
    // The frozen links of the first release still open with a tail.
    expect(decodeScene(`${GOLDEN_PAYLOAD}).`)).toEqual(GOLDEN_SCENE);
  });

  it('P1 holds with any trailing punctuation: a link and its tail reopen the same scene', () => {
    fc.assert(
      fc.property(arbScene, fc.array(fc.constantFrom(...LINK_TAILS), { maxLength: 3 }), (sc, tails) => {
        expect(decodeScene(encodeScene(sc) + tails.join(''))).toEqual(sc);
      }),
      { numRuns: 200 },
    );
  });

  it('still rejects a link that was cut short or damaged inside', () => {
    const encoded = encodeScene(GOLDEN_SCENE);
    for (const cut of [1, 2, 5, 7, 20, Math.floor(encoded.length / 2)]) {
      expect(decodeScene(encoded.slice(0, -cut)), `cut ${cut}`).toBeNull();
    }
    const mid = Math.floor(encoded.length / 2);
    expect(decodeScene(`${encoded.slice(0, mid)}.${encoded.slice(mid)}`)).toBeNull();
    expect(decodeScene(`${encoded.slice(0, mid)} ${encoded.slice(mid)}`)).toBeNull();
  });

  it('tolerates standard base64 and surrounding whitespace', () => {
    const encoded = encodeScene(DEFAULT_SCENE);
    const standard = encoded.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (encoded.length % 4)) % 4);
    expect(decodeScene(standard)).toEqual(DEFAULT_SCENE);
    expect(decodeScene(`  ${encoded}\n`)).toEqual(DEFAULT_SCENE);
  });
});

describe('base64url', () => {
  it('round-trips any bytes, without padding', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 300 }), (bytes) => {
        const text = bytesToBase64Url(bytes);
        expect(text).toMatch(/^[A-Za-z0-9_-]*$/);
        expect(text).toBe(Buffer.from(bytes).toString('base64url'));
        expect(base64UrlToBytes(text)).toEqual(bytes);
      }),
      { numRuns: 500 },
    );
  });
});

describe('links and locations', () => {
  it('sceneToUrl replaces any hash in the base', () => {
    const url = sceneToUrl(DEFAULT_SCENE, 'https://cairn.example/studio/?a=1#scene=old&x=2');
    expect(url).toBe(`https://cairn.example/studio/?a=1#scene=${encodeScene(DEFAULT_SCENE)}`);
  });

  it('sceneToUrl does not throw without a location (Node) and gives a bare hash', () => {
    vi.stubGlobal('location', undefined);
    expect(sceneToUrl(DEFAULT_SCENE)).toBe(`#scene=${encodeScene(DEFAULT_SCENE)}`);
  });

  it('sceneToUrl and sceneFromLocation default to the page location', () => {
    const s = normalizeScene({ ...DEFAULT_SCENE, material: { id: 'basalt' } });
    vi.stubGlobal('location', { href: 'https://cairn.example/app/#scene=stale', hash: '#scene=stale' });
    const url = sceneToUrl(s);
    expect(url.startsWith('https://cairn.example/app/#scene=')).toBe(true);
    expect(sceneFromLocation()).toBeNull(); // 'stale' is not a valid payload

    vi.stubGlobal('location', { href: url, hash: new URL(url).hash });
    expect(sceneFromLocation()).toEqual(s);
  });

  it('sceneFromLocation returns null when there is no scene in the hash', () => {
    for (const hash of ['', '#', '#scene', '#scene=', '#other=1', '#scenery=abc', '#scene=!!!', '#scene=%E0%A4%A']) {
      expect(sceneFromLocation({ hash })).toBeNull();
    }
    expect(sceneFromLocation(undefined)).toBeNull();
    vi.stubGlobal('location', undefined);
    expect(sceneFromLocation()).toBeNull();
  });

  it('readSceneLink tells a missing link from an unreadable one', () => {
    for (const hash of ['', '#', '#scene', '#other=1', '#scenery=abc', '#view=2&debug']) {
      expect(readSceneLink({ hash }), hash).toEqual({ status: 'none' });
    }
    expect(readSceneLink(undefined)).toEqual({ status: 'none' });
    vi.stubGlobal('location', undefined);
    expect(readSceneLink()).toEqual({ status: 'none' });

    const encoded = encodeScene(GOLDEN_SCENE);
    expect(readSceneLink({ hash: `#scene=${encoded}` })).toEqual({ status: 'ok', scene: GOLDEN_SCENE });
    expect(readSceneLink({ hash: `#a=1&scene=${encoded})` })).toEqual({ status: 'ok', scene: GOLDEN_SCENE });

    const bad = [
      '#scene=',
      '#scene=...',
      '#scene=garbage!!',
      '#scene=thisLinkIsBroken!!',
      `#scene=${encoded.slice(0, -7)}`,
      `#scene=${encoded.slice(0, Math.floor(encoded.length * 0.6))}`,
      `#scene=${deflateText('[1,2,3]')}`,
      `#scene=${deflateText('{"sky":')}`,
      '#scene=%E0%A4%A',
    ];
    for (const hash of bad) {
      const link = readSceneLink({ hash });
      expect(link.status, hash).toBe('invalid');
      if (link.status === 'invalid') expect(link.reason.length, hash).toBeGreaterThan(5);
    }
  });

  it('readSceneLink defaults to the page location and never throws', () => {
    vi.stubGlobal('location', { href: 'https://cairn.example/#scene=broken!', hash: '#scene=broken!' });
    expect(readSceneLink().status).toBe('invalid');
    const hostile = {
      get hash(): string {
        throw new Error('boom');
      },
    };
    expect(readSceneLink(hostile)).toEqual({ status: 'none' });
    fc.assert(
      fc.property(fc.string(), (hash) => {
        const link = readSceneLink({ hash });
        expect(['none', 'ok', 'invalid']).toContain(link.status);
      }),
      { numRuns: 500 },
    );
  });

  it('sceneFromLocation reads a percent-encoded payload and hash-router prefixes', () => {
    const encoded = encodeScene(DEFAULT_SCENE);
    expect(sceneFromLocation({ hash: `#scene=${encodeURIComponent(encoded).replace(/-/g, '%2D')}` })).toEqual(DEFAULT_SCENE);
    expect(sceneFromLocation({ hash: `#/scene=${encoded}` })).toEqual(DEFAULT_SCENE);
    expect(sceneFromLocation({ hash: `scene=${encoded}` })).toEqual(DEFAULT_SCENE);
  });
});
