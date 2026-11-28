// Sky dome, clouds, the sun or moon disc, stars, and the aerial haze that ties the
// horizon, the distant terrain and the sky together.

// Colour of the haze seen along rd: the preset's haze colour brightened towards the light.
vec3 hazeColorAlong(vec3 rd) {
  float mu = max(dot(rd, uSunDir), 0.0);
  return uHazeColor + uGlow * (0.45 * pow(mu, 5.0) + 0.75 * pow(mu, 40.0));
}

// Fraction of the light along a ray segment [0, t] lost to haze (exponential height fog).
float hazeAmount(vec3 ro, vec3 rd, float t) {
  float k = uFog.y;
  float a = uFog.x * exp(-max(ro.y, 0.0) * k);
  float b = rd.y * k;
  float optical = abs(b) > 1e-5 ? a * (1.0 - exp(min(-b * t, 60.0))) / b : a * t;
  // The 1.6 power keeps the foreground crisp while distance still dissolves into the sky.
  return 1.0 - exp(-pow(max(optical, 0.0), 1.6));
}

vec3 applyHaze(vec3 col, vec3 ro, vec3 rd, float t) {
  return mix(col, hazeColorAlong(rd), hazeAmount(ro, rd, t));
}

// Cloud deck projected on a plane high above: rgb colour, a coverage.
vec4 cloudLayer(vec3 rd) {
  if (rd.y <= 0.0 || uCloud.x <= 0.0) return vec4(0.0);
  vec2 p = rd.xz / (rd.y + 0.1) * uCloud.z;
  p.x /= uCloud.w;
  vec2 q = p * 1.6 + vec2(17.3, 5.9);
  float n = fbm(q, uOctaves.x);
  float threshold = 0.72 - 0.46 * uCloud.x;
  float soft = mix(0.025, 0.28, uCloud.y);
  float a = smoothstep(threshold - soft * 0.3, threshold + soft, n);
  // Self-shadowing: compare with the density a little towards the light.
  vec2 toLight = normalize(uSunDir.xz + vec2(1e-4)) * 0.12;
  toLight.x /= uCloud.w;
  float nl = fbm(q + toLight * 1.6, uOctaves.x - 1);
  float lit = clamp(0.62 + (n - nl) * 5.0 - (a - 0.5) * 0.35, 0.0, 1.0);
  vec3 col = mix(uCloudShade, uCloudLit, lit);
  // Silver lining: thin edges glow when they sit near the light.
  float mu = max(dot(rd, uSunDir), 0.0);
  col += uGlow * (pow(mu, 6.0) * 1.6 + pow(mu, 60.0) * 3.0) * (1.0 - a) * 1.5;
  a *= smoothstep(0.0, 0.06, rd.y);
  return vec4(col, a);
}

vec3 starField(vec3 rd) {
  if (rd.y <= 0.0) return vec3(0.0);
  vec2 sp = rd.xz / (1.0 + rd.y) * 360.0;
  vec2 cell = floor(sp);
  float h = hash12(cell);
  if (h < 0.985) return vec3(0.0);
  vec2 pos = vec2(hash12(cell + 17.0), hash12(cell + 41.0)) * 0.6 + 0.2;
  float d = length(fract(sp) - pos);
  float b = smoothstep(0.32, 0.0, d) * (h - 0.985) * 66.0;
  vec3 tint = mix(vec3(1.0, 0.75, 0.7), vec3(0.8, 0.85, 1.0), hash12(cell + 7.0));
  return tint * b * b * smoothstep(0.02, 0.25, rd.y);
}

// The sun or moon disc, radiance (0 outside).
vec3 lightDisc(vec3 rd) {
  float mu = dot(rd, uSunDir);
  if (uDisc.w >= 1.0 || mu < uDisc.w - 0.0005) return vec3(0.0);
  float cosR = uDisc.w;
  float r = sqrt(max(1.0 - mu * mu, 0.0)) / sqrt(max(1.0 - cosR * cosR, 1e-8)); // 0 centre .. 1 rim
  float edge = 1.0 - smoothstep(0.9, 1.0, r);
  if (uMoon > 0.5) {
    // Local disc coordinates for the maria and craters.
    vec3 sx = normalize(cross(uSunDir, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0));
    vec3 sy = cross(sx, uSunDir);
    vec3 d = rd - uSunDir * mu;
    vec2 uv = vec2(dot(d, sx), dot(d, sy)) / sqrt(max(1.0 - cosR * cosR, 1e-8));
    float maria = fbm(uv * 2.2 + 3.0, uOctaves.w);
    float craters = vnoise(uv * 9.0 + 11.0);
    float shade = 0.55 + 0.55 * smoothstep(0.35, 0.65, maria) - 0.18 * smoothstep(0.55, 0.8, craters);
    float limb = mix(1.0, 0.55, pow(r, 3.0));
    return uDisc.rgb * shade * limb * edge;
  }
  float limb = 1.0 - 0.45 * (1.0 - sqrt(max(1.0 - r * r, 0.0)));
  return uDisc.rgb * limb * edge;
}

// Sky radiance along rd (rd.y >= 0 expected; lower rays see the horizon colour).
vec3 skyColor(vec3 rd, bool withDisc) {
  float y = max(rd.y, 0.0);
  float t = (1.0 - exp(-y * uSkyFalloff)) / (1.0 - exp(-uSkyFalloff));
  vec3 col = mix(uHorizon, uZenith, t);
  float mu = max(dot(rd, uSunDir), 0.0);
  col += uGlow * (0.3 * pow(mu, 3.0) + 0.8 * pow(mu, 24.0) + (uMoon > 0.5 ? 0.0 : 2.5 * pow(mu, 400.0)));

  vec4 cl = cloudLayer(rd);
  if (uStars > 0.0) col += starField(rd) * uStars * (1.0 - cl.a);
  if (withDisc) col += lightDisc(rd) * (1.0 - cl.a * 0.92);
  col = mix(col, cl.rgb, cl.a);

  // Looking up through the haze: thick near the horizon, thin overhead.
  float sky = 1.0 - exp(-uFog.z / max(y, 0.0025));
  return mix(col, hazeColorAlong(rd), sky);
}
