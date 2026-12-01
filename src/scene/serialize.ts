/**
 * Share links. A scene travels in the URL hash as #scene=<payload>, where payload is
 * base64url(deflate(UTF-8(JSON(normalizeScene(scene))), LINK_DICTIONARY)), with newer blocks
 * left out of the JSON while they hold their defaults (linkJson). The hash never
 * reaches a server, so links work on any static host and stay private to whoever holds them.
 *
 * Reading is forgiving where it is safe: punctuation and whitespace that chat apps and prose
 * glue onto a link are ignored. A link that is cut short or damaged is reported as 'invalid'
 * by readSceneLink, so the app can say so instead of silently opening the default scene.
 */
import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import type { Scene } from './types';
import { isDefaultAtmosphere, isDefaultShape, normalizeScene } from './validate';

/** Name of the hash parameter that carries the scene. */
export const SCENE_HASH_PARAM = 'scene';

/**
 * Deflate preset dictionary: typical scene JSON that a payload can back-reference, so an
 * untouched scene encodes to a handful of characters and an edited one to about a quarter
 * of its plain size.
 *
 * FROZEN: links already shared were compressed against these exact bytes, so never edit
 * this text. It is a literal rather than derived from DEFAULT_SCENE so retuning the defaults
 * cannot break old links. Payloads compressed without a dictionary decode too.
 */
const LINK_DICTIONARY: Uint8Array = strToU8(
  [
    '"mesa""dunes""archipelago""canyon""dusk""storm""bloodMoon""sandstone""basalt""tundra""moonstone"false',
    '{"mode":"lower","radius":12,"strength":0.35,"points":[',
    '{"mode":"smooth","radius":12,"strength":0.35,"points":[',
    '{"v":1,"terrain":{"seed":2718,"preset":"peaks","strokes":[{"mode":"raise","radius":12,"strength":0.35,"points":[128,128]}]},"sky":{"preset":"clear","sun":{"azimuth":140,"elevation":30},"haze":0.35},"material":{"id":"alpine"},"water":{"enabled":true,"level":0.2},"camera":{"yaw":205,"pitch":17,"distance":2.6,"fov":42}}',
    '{"v":1,"terrain":{"seed":2718,"preset":"peaks","strokes":[]},"sky":{"preset":"clear","sun":{"azimuth":140,"elevation":30},"haze":0.35},"material":{"id":"alpine"},"water":{"enabled":true,"level":0.2},"camera":{"yaw":205,"pitch":17,"distance":2.6,"fov":42}}',
  ].join(''),
);

/** Longer payloads are rejected before any decoding work. */
const MAX_ENCODED_LENGTH = 8_000_000;
/** Largest JSON text a link may inflate to (a deflate bomb stops here). */
const MAX_JSON_BYTES = 8 * 1024 * 1024;
/** Deflate cannot expand data by more than about 1032:1. */
const MAX_INFLATE_RATIO = 1040;

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** char code -> 6-bit value, -1 for characters outside the alphabet. */
const DECODE_TABLE: Int8Array = (() => {
  const table = new Int8Array(128).fill(-1);
  for (let i = 0; i < ALPHABET.length; i++) table[ALPHABET.charCodeAt(i)] = i;
  // Accept standard base64 too, in case a link was re-encoded on its way somewhere.
  table['+'.charCodeAt(0)] = 62;
  table['/'.charCodeAt(0)] = 63;
  return table;
})();

/** base64url without padding. */
export function bytesToBase64Url(bytes: Uint8Array): string {
  const parts: string[] = [];
  let chunk = '';
  const full = bytes.length - (bytes.length % 3);
  for (let i = 0; i < full; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    chunk += ALPHABET[n >> 18] + ALPHABET[(n >> 12) & 63] + ALPHABET[(n >> 6) & 63] + ALPHABET[n & 63];
    if (chunk.length >= 8192) {
      parts.push(chunk);
      chunk = '';
    }
  }
  const rest = bytes.length - full;
  if (rest === 1) {
    const n = bytes[full] << 16;
    chunk += ALPHABET[n >> 18] + ALPHABET[(n >> 12) & 63];
  } else if (rest === 2) {
    const n = (bytes[full] << 16) | (bytes[full + 1] << 8);
    chunk += ALPHABET[n >> 18] + ALPHABET[(n >> 12) & 63] + ALPHABET[(n >> 6) & 63];
  }
  parts.push(chunk);
  return parts.join('');
}

/** Decodes base64url (or standard base64, padded or not). Returns null on any invalid input. */
export function base64UrlToBytes(text: string): Uint8Array | null {
  let end = text.length;
  while (end > 0 && text.charCodeAt(end - 1) === 61 /* '=' */) end--;
  if (text.length - end > 2 || end % 4 === 1) return null;
  const out = new Uint8Array(Math.floor((end * 3) / 4));
  let acc = 0;
  let bits = 0;
  let j = 0;
  for (let i = 0; i < end; i++) {
    const code = text.charCodeAt(i);
    const value = code < 128 ? DECODE_TABLE[code] : -1;
    if (value < 0) return null;
    acc = ((acc << 6) | value) & 0xfffff; // never more than 14 pending bits, so 20 is plenty
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[j++] = (acc >> bits) & 0xff;
    }
  }
  return out;
}

/**
 * The JSON a link carries: the normalized scene with every newer block left out while it holds
 * its default, so a scene that does not use a newer feature keeps exactly the link it had
 * before that feature existed (and the frozen dictionary keeps it short). normalizeScene fills
 * the blocks back in on decode, so the round trip is still exact (P1 and P5): terrain.shape at
 * DEFAULT_SHAPE, sky.atmosphere at DEFAULT_ATMOSPHERE and an empty objects list.
 */
function linkJson(scene: Scene): string {
  const s = normalizeScene(scene);
  // Each block is left out on its own, whatever the others hold. Reassigning a key keeps its
  // place in the key order (v, terrain, sky, ... camera; seed, preset, strokes; preset, sun,
  // haze), so a scene that holds every newer block at its default gives exactly the bytes of
  // the first link format.
  const out: Record<string, unknown> = { ...s };
  if (isDefaultShape(s.terrain.shape)) {
    const { shape: _default, ...terrain } = s.terrain;
    out.terrain = terrain;
  }
  if (isDefaultAtmosphere(s.sky.atmosphere)) {
    const { atmosphere: _default, ...sky } = s.sky;
    out.sky = sky;
  }
  if (s.objects.length === 0) delete out.objects;
  return JSON.stringify(out);
}

/** Encodes a scene (normalized first) as a compact URL-safe string. */
export function encodeScene(scene: Scene): string {
  return bytesToBase64Url(deflateSync(strToU8(linkJson(scene)), { level: 9, dictionary: LINK_DICTIONARY }));
}

/** Characters a payload can contain: base64url, standard base64 and its padding. */
const PAYLOAD_CHAR = /[A-Za-z0-9_+/=-]/;
const NON_PAYLOAD_CHAR = /[^A-Za-z0-9_+/=-]/;

/**
 * The payload without what chat apps, mail clients and prose glue onto a link: whitespace and
 * punctuation such as a full stop, a closing bracket or quote, or an ellipsis. No payload
 * character is ever removed, so this cannot change a valid payload.
 */
function trimPayload(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && !PAYLOAD_CHAR.test(text[start])) start++;
  while (end > start && !PAYLOAD_CHAR.test(text[end - 1])) end--;
  return text.slice(start, end);
}

type Decoded = { scene: Scene } | { reason: string };

function decodeDetailed(encoded: unknown): Decoded {
  try {
    if (typeof encoded !== 'string') return { reason: 'the link holds no scene' };
    if (encoded.length > MAX_ENCODED_LENGTH) return { reason: 'the link is too long' };
    const text = trimPayload(encoded);
    if (text.length === 0) return { reason: 'the link holds no scene' };
    if (NON_PAYLOAD_CHAR.test(text)) return { reason: 'the link contains characters a scene never uses' };
    const compressed = base64UrlToBytes(text);
    if (!compressed || compressed.length === 0) return { reason: 'the link is incomplete or damaged' };

    // A fixed output buffer bounds memory; filling it completely means the data was too big.
    const capacity = Math.min(MAX_JSON_BYTES, compressed.length * MAX_INFLATE_RATIO + 1024) + 1;
    let raw: Uint8Array;
    try {
      raw = inflateSync(compressed, { out: new Uint8Array(capacity), dictionary: LINK_DICTIONARY });
    } catch {
      return { reason: 'the link is incomplete or damaged' };
    }
    if (raw.length >= capacity) return { reason: 'the scene in the link is too large' };
    if (raw.length === 0) return { reason: 'the link is incomplete or damaged' };

    let parsed: unknown;
    try {
      parsed = JSON.parse(strFromU8(raw));
    } catch {
      return { reason: 'the link is incomplete or damaged' };
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { reason: 'the link does not hold a scene' };
    }
    return { scene: normalizeScene(parsed) };
  } catch {
    return { reason: 'the link is incomplete or damaged' };
  }
}

/**
 * Decodes a payload from encodeScene. Returns a normalized scene, or null for anything invalid.
 * Whitespace and punctuation around the payload (a link pasted at the end of a sentence or
 * inside brackets) are ignored.
 */
export function decodeScene(encoded: string): Scene | null {
  const result = decodeDetailed(encoded);
  return 'scene' in result ? result.scene : null;
}

function currentLocation(): { href: string; hash: string } | undefined {
  try {
    return (globalThis as { location?: { href: string; hash: string } }).location;
  } catch {
    return undefined;
  }
}

function stripHash(url: string): string {
  const at = url.indexOf('#');
  return at < 0 ? url : url.slice(0, at);
}

/**
 * Full share link for a scene. base defaults to the current page without its hash
 * (an empty string outside a browser, giving just "#scene=…").
 */
export function sceneToUrl(scene: Scene, base?: string): string {
  const page = base ?? currentLocation()?.href ?? '';
  return `${stripHash(page)}#${SCENE_HASH_PARAM}=${encodeScene(scene)}`;
}

/**
 * Value of one "key=value" parameter in a hash such as "#a=1&scene=…&b", percent-decoded, or
 * null when the parameter is absent. A malformed escape (a link cut inside "%2D") is left as
 * it is, so the payload still decodes when the escape was only punctuation glued on the end.
 */
function readHashParam(hash: string, name: string): string | null {
  const body = hash.replace(/^[#/?]+/, '');
  for (const part of body.split('&')) {
    const eq = part.indexOf('=');
    if (eq < 0 || part.slice(0, eq) !== name) continue;
    const value = part.slice(eq + 1);
    if (!value.includes('%')) return value;
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return null;
}

/** What a page's #scene= link holds. */
export type SceneLink =
  | { status: 'none' }
  | { status: 'ok'; scene: Scene }
  | { status: 'invalid'; reason: string };

/**
 * Reads the #scene= parameter of a location's hash (the page's own by default). 'none' when
 * there is no scene= parameter at all; 'invalid' when there is one but it cannot be read (cut
 * short, mangled, or not a scene), with a short human-readable reason; otherwise the
 * normalized scene. Never throws.
 */
export function readSceneLink(loc?: { hash: string }): SceneLink {
  try {
    const source = loc ?? currentLocation();
    if (!source || typeof source.hash !== 'string') return { status: 'none' };
    const value = readHashParam(source.hash, SCENE_HASH_PARAM);
    if (value === null) return { status: 'none' };
    const result = decodeDetailed(value);
    return 'scene' in result ? { status: 'ok', scene: result.scene } : { status: 'invalid', reason: result.reason };
  } catch {
    return { status: 'none' };
  }
}

/** The scene carried by a location's #scene= hash parameter, or null when absent or invalid. */
export function sceneFromLocation(loc?: { hash: string }): Scene | null {
  const link = readSceneLink(loc);
  return link.status === 'ok' ? link.scene : null;
}
