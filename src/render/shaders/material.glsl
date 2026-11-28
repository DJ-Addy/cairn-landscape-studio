// Terrain materials: four layers blended by height and slope, plus procedural detail.

// Mirrors blendWeightsFor() in src/materials/blend.ts line for line.
vec4 blendWeights(float height, float slope) {
  float h = clamp(height, 0.0, 1.0);
  float s = clamp(slope, 0.0, 1.0);
  float up = band(uShore.x, uShore.y, h);
  float top = band(uPeak.x, uPeak.y, h);
  float c = band(uCliff.x, uCliff.y, s);
  float flatness = 1.0 - c;
  float w0 = flatness * (1.0 - up);
  float w1 = flatness * up * (1.0 - top);
  float w2 = flatness * up * top;
  float w3 = c;
  float sum = max(w0 + w1 + w2 + w3, 1e-6);
  return vec4(w0, w1, w2, w3) / sum;
}

struct Surface {
  vec3 albedo;
  vec3 n;       // shading normal (with bump detail)
  float spec;
  float gloss;
  float sheen;  // iridescence amount
};

const vec3 SNOW = vec3(0.86, 0.89, 0.95);

// p: surface point, n: geometric normal, dist: distance from the eye (fades fine detail).
Surface terrainSurface(vec3 p, vec3 n, float dist, bool detailed) {
  vec2 xz = p.xz;
  float detail = 1.0 - smoothstep(2.0, 8.0, dist);
  vec4 big = vnoise4(xz * 3.1 + 5.0);
  vec4 mid = vnoise4(xz * 13.0 + 1.7);
  vec4 fine = vnoise4(xz * 57.0 + 9.1);
  fine = mix(vec4(0.5), fine, detail);

  // Organic band edges: wobble the blend inputs, never the blend itself.
  float wob = uLook2.y;
  float hn = p.y / HEIGHT_SCALE + ((big.r - 0.5) * 0.11 + (mid.g - 0.5) * 0.05) * wob;
  float sn = (1.0 - n.y) + ((mid.b - 0.5) * 0.14 + (fine.a - 0.5) * 0.07) * wob;
  vec4 w = blendWeights(hn, sn);

  float br = uLook.z;
  // Irregular sedimentary bands: 1D noise along a slightly dipping height.
  float sy = p.y * 62.0 + p.x * 0.9 - p.z * 0.4 + (big.a - 0.5) * 0.9;
  float s1 = vnoise(vec2(sy, 3.7));
  float s2 = vnoise(vec2(sy * 3.3, 9.2));
  float strata = smoothstep(0.22, 0.78, s1 * 0.62 + s2 * 0.38);

  vec3 c0 = mix(uLayerColor[0], uLayerAlt[0], smoothstep(0.3, 0.7, big.g * 0.6 + mid.r * 0.4) * br);
  vec3 c1 = mix(uLayerColor[1], uLayerAlt[1], smoothstep(0.32, 0.68, mid.a * 0.55 + big.b * 0.45) * br);
  c1 *= mix(1.0, 0.72 + 0.56 * strata, uLook.x * 0.45);
  vec3 c2 = mix(uLayerColor[2], uLayerAlt[2], clamp(smoothstep(0.45, 0.85, mid.r) * 0.6 * br + sn * 0.8, 0.0, 1.0));
  float vein = smoothstep(0.35, 0.75, mid.g * 0.7 + fine.g * 0.3);
  vec3 c3 = mix(uLayerColor[3], uLayerAlt[3], clamp(mix(vein, strata, uLook.x), 0.0, 1.0));
  c3 *= mix(1.0, 0.78 + 0.3 * s2, uLook.x);

  vec3 albedo = w.x * c0 + w.y * c1 + w.z * c2 + w.w * c3;
  albedo *= 1.0 + (fine.r - 0.5) * uLook.y * 0.7;

  // Snow settles on flat ground a little below the peak band.
  float snow = uLook.w * band(uPeak.x - 0.14, uPeak.x + 0.02, hn + (fine.b - 0.5) * 0.06) * (1.0 - band(0.05, 0.2, sn));
  albedo = mix(albedo, SNOW, clamp(snow, 0.0, 1.0) * (1.0 - w.z));

  float spec = dot(w, vec4(uLayerSpec[0].x, uLayerSpec[1].x, uLayerSpec[2].x, uLayerSpec[3].x));
  float gloss = dot(w, vec4(uLayerSpec[0].y, uLayerSpec[1].y, uLayerSpec[2].y, uLayerSpec[3].y));

  // Wet ground along the waterline.
  if (uWater.x > 0.5) {
    float above = p.y - uWater.y;
    float wet = 1.0 - smoothstep(0.0, 0.009 + 0.006 * big.b, above);
    albedo *= mix(1.0, 0.55, wet);
    // Only the band above the waterline glistens; the lake bed is lit through the water.
    float glisten = wet * step(0.0, above);
    spec = mix(spec, 0.5, glisten) * step(0.0, above);
    gloss = mix(gloss, 90.0, glisten);
  }

  vec3 ns = n;
  if (detailed && uLook2.z > 0.0) {
    // Rock and soil relief below the heightmap's resolution.
    vec2 q = xz * 26.0;
    float e = 0.08;
    float b0 = fbm(q, uOctaves.y);
    float bx = fbm(q + vec2(e, 0.0), uOctaves.y);
    float bz = fbm(q + vec2(0.0, e), uOctaves.y);
    float amp = uLook2.z * 0.45 * detail * (0.25 + 1.2 * w.w + 0.3 * w.z);
    ns = normalize(n + amp * vec3(b0 - bx, 0.0, b0 - bz) / e);
    // Crevices in the relief read darker, mostly on rock.
    albedo *= mix(1.0, 0.62 + 0.8 * b0, detail * (0.25 + 0.75 * w.w) * uLook2.z);
  }

  return Surface(albedo, ns, spec, gloss, uLook2.x * (w.z + 0.6 * w.w));
}
