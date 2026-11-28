// Heightfield sampling, ray marching, normals, soft shadows and ambient occlusion.

// The last few texels fade to zero so the tile sits flush on the infinite ground plane.
const float EDGE_FADE = 0.035;

// World height of the terrain at world xz (0 outside the tile).
float terrainH(vec2 xz) {
  vec2 uv = xz * 0.5 + 0.5;
  vec2 edge = clamp((1.0 - abs(xz)) * (1.0 / EDGE_FADE), 0.0, 1.0);
  float fade = edge.x * edge.y;
  fade = fade * fade * (3.0 - 2.0 * fade);
  return textureLod(uHeight, uv, 0.0).r * HEIGHT_SCALE * fade;
}

vec2 boxHit(vec3 ro, vec3 rd, vec3 bmin, vec3 bmax) {
  vec3 safe = mix(vec3(1e-6), rd, step(1e-6, abs(rd)));
  vec3 inv = 1.0 / safe;
  vec3 t0 = (bmin - ro) * inv;
  vec3 t1 = (bmax - ro) * inv;
  vec3 lo = min(t0, t1);
  vec3 hi = max(t0, t1);
  return vec2(max(max(lo.x, lo.y), lo.z), min(min(hi.x, hi.y), hi.z));
}

// Distance along the ray to the terrain surface, or -1. The step is proportional to the
// height above the surface (never below a distance-dependent minimum), then bisection
// pins down the crossing.
float marchTerrain(vec3 ro, vec3 rd, int maxSteps, float stepK, float minStep) {
  vec2 box = boxHit(ro, rd, vec3(-1.0, -0.002, -1.0), vec3(1.0, uMaxHeight, 1.0));
  if (box.x > box.y || box.y <= 0.0) return -1.0;
  float t = max(box.x, 0.0);
  float tEnd = box.y;
  float tPrev = t;
  float d = 1.0;
  // Uniform-driven bound: a dynamic loop keeps the D3D shader compiler from unrolling it.
  for (int i = 0; i < maxSteps; i++) {
    vec3 p = ro + rd * t;
    d = p.y - terrainH(p.xz);
    if (d < 0.0) {
      float lo = tPrev;
      float hi = t;
      for (int j = 0; j < uTaps.y; j++) {
        float m = 0.5 * (lo + hi);
        vec3 q = ro + rd * m;
        if (q.y - terrainH(q.xz) < 0.0) hi = m; else lo = m;
      }
      return 0.5 * (lo + hi);
    }
    if (t >= tEnd) return -1.0;
    tPrev = t;
    t = min(t + max(d * stepK, minStep * (1.0 + t * 0.6)), tEnd);
  }
  // Out of steps while skimming the surface: call it a hit rather than leave a hole.
  return d < 0.004 * (1.0 + t) ? t : -1.0;
}

vec3 terrainNormal(vec2 xz) {
  float e = TEXEL * 1.25; // a touch wider than one texel: steadier normals on steep bilinear walls
  float hl = terrainH(xz - vec2(e, 0.0));
  float hr = terrainH(xz + vec2(e, 0.0));
  float hd = terrainH(xz - vec2(0.0, e));
  float hu = terrainH(xz + vec2(0.0, e));
  return normalize(vec3(hl - hr, 2.0 * e, hd - hu));
}

// Soft shadow towards the light: 1 lit, 0 shadowed. k sets the penumbra width.
float softShadow(vec3 p, vec3 l, int steps, float k) {
  if (l.y < -0.08) return 0.0;
  vec2 box = boxHit(p, l, vec3(-1.0, -0.01, -1.0), vec3(1.0, uMaxHeight, 1.0));
  if (box.x > box.y || box.y <= 0.0) return 1.0;
  float t = max(box.x, 0.0) + 0.003;
  float res = 1.0;
  for (int i = 0; i < steps; i++) {
    if (t > box.y) break;
    vec3 q = p + l * t;
    float d = q.y - terrainH(q.xz);
    res = min(res, k * d / t);
    if (res < 0.002) break;
    t += clamp(d * 0.55, 0.004 + t * 0.012, 0.09);
  }
  res = clamp(res, 0.0, 1.0);
  return res * res * (3.0 - 2.0 * res);
}

// Horizon-based occlusion from a ring of height samples around p.
float ambientOcclusion(vec3 p, vec3 n) {
  float occ = 0.0;
  float taps = float(uTaps.x);
  for (int i = 0; i < uTaps.x; i++) {
    float fi = float(i);
    float ang = fi * 2.39996 + 0.6;
    float r = 0.012 + 0.11 * (fi + 0.5) / taps;
    vec2 o = vec2(cos(ang), sin(ang)) * r;
    float dh = terrainH(p.xz + o) - p.y;
    occ += max(dh, 0.0) / sqrt(r * r + dh * dh);
  }
  occ /= taps;
  float creases = clamp(1.0 - 1.4 * occ, 0.0, 1.0);
  return creases * (0.75 + 0.25 * n.y);
}
