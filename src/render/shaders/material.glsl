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

// Steep faces are textured from the side (biplanar: the two vertical planes, weighted by how
// squarely the face looks along x or z). Projected straight down, xz barely changes up a cliff
// and every noise smears into full-height streaks.
// How much of the side projection a surface with geometric normal n gets.
float sideAmount(vec3 n) {
  return 1.0 - smoothstep(0.55, 0.82, n.y);
}

// Weights of the plane facing x (coordinates z, y) and the plane facing z (x, y).
vec2 sideWeights(vec3 n) {
  vec2 a = n.xz * n.xz;
  a *= a;
  return a / max(a.x + a.y, 1e-6);
}

vec4 sideNoise4(vec3 p, vec2 sw, float freq, float offset) {
  return vnoise4(vec2(p.z, p.y) * freq + offset) * sw.x + vnoise4(vec2(p.x, p.y) * freq + offset + 0.37) * sw.y;
}

// p: surface point, n: geometric normal, dist: distance from the eye (fades fine detail).
Surface terrainSurface(vec3 p, vec3 n, float dist, bool detailed) {
  vec2 xz = p.xz;
  float detail = 1.0 - smoothstep(2.0, 8.0, dist);
  vec4 big = vnoise4(xz * 3.1 + 5.0);
  vec4 mid = vnoise4(xz * 13.0 + 1.7);
  vec4 fine = vnoise4(xz * 57.0 + 9.1);
  float side = sideAmount(n);
  vec2 sw = sideWeights(n);
  if (side > 0.0) {
    mid = mix(mid, sideNoise4(p, sw, 13.0, 1.7), side);
    fine = mix(fine, sideNoise4(p, sw, 57.0, 9.1), side);
  }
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
    float above = p.y - waterLevel();
    float wet = 1.0 - smoothstep(0.0, 0.009 + 0.006 * big.b, above);
    albedo *= mix(1.0, 0.55, wet);
    // Only the band above the waterline glistens; the lake bed is lit through the water.
    float glisten = wet * step(0.0, above);
    spec = mix(spec, 0.5, glisten) * step(0.0, above);
    gloss = mix(gloss, 90.0, glisten);
  }

  vec3 ns = n;
  if (detailed && uLook2.z > 0.0) {
    // Rock and soil relief below the heightmap's resolution: an fbm bump, projected from
    // above on gentle ground and from the side on steep faces (weights wp: top, the plane
    // facing x, the plane facing z), sampled at its centre, +u and +v in each projection.
    // One fbm call site in a loop with a uniform bound ((uSlots + 1)^2 = 9): every call is
    // inlined by the D3D compiler, so one call site keeps the compile time down.
    float e = 0.08;
    int oct = uOctaves.y;
    vec3 wp = vec3(1.0 - side, side * sw.x, side * sw.y);
    vec3 g = vec3(0.0); // minus the gradient of the bump, world space
    float b0 = 0.0;
    int n3 = uSlots + 1;
    for (int k = 0; k < n3 * n3; k++) {
      int plane = k / n3;
      int o = k - plane * n3;
      float wk = plane == 0 ? wp.x : (plane == 1 ? wp.y : wp.z);
      if (wk > 0.001) {
        // (u, v) axes: top (x, z), facing x (z, y), facing z (x, y).
        vec2 q = plane == 0 ? xz : (plane == 1 ? vec2(p.z, p.y) + 0.165 : vec2(p.x, p.y) + 0.342);
        q = q * 26.0 + (o == 1 ? vec2(e, 0.0) : (o == 2 ? vec2(0.0, e) : vec2(0.0)));
        vec3 U = plane == 1 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
        vec3 V = plane == 0 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
        float b = wk * fbm(q, oct);
        // (b(0) - b(+u)) / e along U plus (b(0) - b(+v)) / e along V.
        g += b * (o == 0 ? U + V : (o == 1 ? -U : -V)) / e;
        b0 += o == 0 ? b : 0.0;
      }
    }
    // Every octave adds as much slope as the first, so the relief would get steeper with the
    // octave count: scale it back to the slope of two octaves, and the value to a mean of 0.5,
    // so the preview (2 octaves) and the final (4) shade alike, the final just finer.
    float fo = float(max(oct, 1));
    g *= sqrt(2.0 / fo);
    b0 /= 1.0 - exp2(-fo);
    float amp = uLook2.z * 0.45 * detail * (0.25 + 1.2 * w.w + 0.3 * w.z);
    ns = normalize(n + amp * (g - n * dot(g, n)));
    // Crevices in the relief read darker, mostly on rock.
    albedo *= mix(1.0, 0.62 + 0.8 * b0 * 0.75, detail * (0.25 + 0.75 * w.w) * uLook2.z);
  }

  return Surface(albedo, ns, spec, gloss, uLook2.x * (w.z + 0.6 * w.w));
}
