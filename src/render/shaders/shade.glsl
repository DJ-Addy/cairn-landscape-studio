// Lighting for the terrain, the ground plane and the water, and the per-ray scene logic.

vec3 lightSurface(Surface s, vec3 rd, float shadow, float ao) {
  vec3 n = s.n;
  vec3 l = uSunDir;
  float ndl = max(dot(n, l), 0.0);
  vec3 direct = uLight * ndl * shadow;
  vec3 sky = uAmbient * (0.5 + 0.5 * n.y) * ao;
  // Light thrown back by sunlit ground on the far side of the viewer's slope.
  vec3 away = normalize(vec3(-l.x, 0.0, -l.z) + vec3(0.0, 0.25, 0.0));
  vec3 bounce = uBounce * clamp(dot(n, away) * 0.5 + 0.5, 0.0, 1.0) * (1.0 - 0.5 * n.y) * ao;
  vec3 col = s.albedo * (direct + sky + bounce);

  vec3 v = -rd;
  vec3 h = normalize(l + v);
  float nh = max(dot(n, h), 0.0);
  float fres = 1.0 + 2.0 * pow(1.0 - max(dot(v, h), 0.0), 5.0);
  col += uLight * (s.spec * fres * (s.gloss + 8.0) / 25.0 * pow(nh, s.gloss) * ndl * shadow);

  if (s.sheen > 0.0) {
    float nv = max(dot(n, v), 0.0);
    vec3 irid = 0.5 + 0.5 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + 0.9 * nv + 0.25 * n.y));
    col += s.sheen * irid * (uLight * ndl * shadow * 0.08 + uAmbient * 0.32) * (0.3 + 0.7 * pow(1.0 - nv, 2.0));
  }
  return col;
}

// Ground at p: terrain inside the tile, the flat plane outside it. `full` adds bump detail,
// occlusion and full-quality shadows; reflections and the lake bed use the cheap path.
vec3 shadeGround(vec3 p, vec3 rd, float dist, bool onTerrain, bool full, out vec3 n) {
  n = onTerrain ? terrainNormal(p.xz) : vec3(0.0, 1.0, 0.0);
  Surface s = terrainSurface(p, n, dist, full);
  float shadow = 1.0;
  if (dot(uLight, vec3(1.0)) > 0.0 && dot(n, uSunDir) > -0.05) {
    vec3 start = p + n * 0.0025;
    // The final render also shadows reflections and the lake bed (at half the step budget).
    if (full || FINAL == 1) shadow = softShadow(start, uSunDir, full ? uSteps.y : uSteps.y / 2, FINAL == 1 ? 22.0 : 18.0);
  }
  float ao = 1.0;
  if (full && max(abs(p.x), abs(p.z)) < 1.15) ao = ambientOcclusion(p, n);
  return lightSurface(s, rd, shadow, ao);
}

float rippleHeight(vec2 xz) {
  return fbm(xz * vec2(20.0, 34.0) + vec2(3.0, 1.0), uOctaves.z);
}

vec3 waterNormal(vec2 xz, float dist) {
  float fade = 1.0 - smoothstep(0.8, 4.5, dist);
  if (fade <= 0.0) return vec3(0.0, 1.0, 0.0);
  float e = 0.004;
  float h0 = rippleHeight(xz);
  float hx = rippleHeight(xz + vec2(e, 0.0));
  float hz = rippleHeight(xz + vec2(0.0, e));
  float amp = 0.0009 * fade;
  return normalize(vec3((h0 - hx) * amp / e, 1.0, (h0 - hz) * amp / e));
}

const vec3 WATER_ABSORB = vec3(26.0, 8.0, 4.5); // per world unit

// Length of a ray that leaves the scene, for the ground fog in front of the sky.
const float SKY_T = 1e4;

vec3 waterBody(float path, float shadow) {
  vec3 tint = mix(uWaterShallow, uWaterDeep, 1.0 - exp(-path * 7.0));
  return tint * (uAmbient * 0.7 + uLight * max(uSunDir.y, 0.0) * mix(0.08, 0.25, shadow));
}

// Seen from an eye below the surface the water is clearer than WATER_ABSORB (which also
// stands in for the sediment of a shallow lake bed), so the scene reads as a dive, not a wall.
const vec3 UNDER_EXT = vec3(5.0, 1.75, 1.15); // per world unit

// Light scattered towards an eye under the surface, looking along rd from `depth` below it:
// brightest looking up at the light coming in, dimmer looking down and deeper down. The
// water's hue comes from the preset, its brightness only from the light falling on the
// surface (sky and sun), so a dusk or night dive is dim but never a black frame.
vec3 underwaterGlow(vec3 rd, float depth) {
  vec3 sunIn = uAmbient * 0.8 + uHorizon * 0.4 + uLight * max(uSunDir.y, 0.0) * 0.6;
  vec3 tint = mix(uWaterShallow, uWaterDeep, 0.35);
  tint *= 0.28 / max(dot(tint, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
  float up = 0.3 + 0.7 * smoothstep(-0.7, 0.9, rd.y);
  return tint * sunIn * up * exp(-UNDER_EXT * depth * 0.6);
}

// Radiance along an eye ray. `groundT` returns the distance to the ground hit (-1 if none),
// used for the brush cursor.
//
// Structure matters for compile time: the D3D shader compiler behind WebGL on Windows inlines
// every call, so the expensive pieces (ground shading and the sky) each appear exactly once
// below, inside a loop the compiler cannot unroll, and the cases only pick their inputs.
vec3 renderScene(vec3 ro, vec3 rd, out float groundT) {
  float tt = marchTerrain(ro, rd, uSteps.x, STEP_K, MIN_STEP, MARCH_CAP);
  bool onTerrain = tt > 0.0;
  float tp = rd.y < -1e-5 ? -ro.y / rd.y : -1.0;
  float tg = onTerrain ? tt : tp;
  groundT = tg;

  bool water = uWater.x > 0.5;
  float wl = waterLevel();
  bool under = water && ro.y < wl;
  float ts = rd.y > 1e-5 ? (wl - ro.y) / rd.y : 1e4; // surface seen from below
  float tw = (water && !under && rd.y < -1e-5) ? (wl - ro.y) / rd.y : -1.0;
  bool onWater = tw > 0.0 && (tg < 0.0 || tw < tg);
  bool seeGround = tg > 0.0 && (!under || tg < ts);

  // Water surface: normal, Fresnel, the reflected ray and the shadow on the surface. From
  // below, the refracted ray through Snell's window (or total internal reflection outside it).
  // One waterNormal call serves both sides (every call is inlined: keep the shader small).
  bool fromBelow = under && !seeGround && ts < 1e3;
  float tSurf = onWater ? tw : (fromBelow ? ts : 0.0);
  vec3 pw = ro + rd * tSurf;
  vec3 r = rd;
  float fres = 0.0;
  float tr = -1.0;
  float wShadow = 1.0;
  vec3 skyDir = rd;
  bool inWindow = false;
  if (onWater || fromBelow) {
    vec3 n = waterNormal(pw.xz, tSurf);
    if (onWater) {
      float cosi = clamp(dot(-rd, n), 0.0, 1.0);
      fres = 0.02 + 0.98 * pow(1.0 - cosi, 5.0);
      fres = mix(fres, 1.0, 0.22); // a little more mirror than physics: the glassy lake look
      r = reflect(rd, n);
      r.y = max(abs(r.y), 0.002);
    } else {
      vec3 tx = refract(rd, -n, 1.333);
      inWindow = dot(tx, tx) > 0.0;
      // The air side grazes the surface at the rim of the window, where reflection takes over.
      fres = inWindow ? 0.02 + 0.98 * pow(1.0 - clamp(tx.y, 0.0, 1.0), 5.0) : 1.0;
      skyDir = inWindow ? tx : rd;
      r = reflect(rd, -n);
    }
  }
  if (onWater) {
    tr = marchTerrain(pw + vec3(0.0, 0.0006, 0.0), r, uSteps.z, REFL_K, REFL_MIN_STEP, 0.0);
    wShadow = softShadow(pw + vec3(0.0, 0.001, 0.0), uSunDir, uSteps.w, 10.0);
  }

  // Up to two ground points to shade and at most one sky lookup.
  int slots = 0;
  vec3 p0 = vec3(0.0), d0 = rd, p1 = vec3(0.0), d1 = r;
  float t0 = 0.0, t1 = 0.0;
  bool terr0 = onTerrain, full0 = false;
  bool wantSky = false;
  if (onWater) {
    p0 = ro + rd * tg; t0 = tg; slots = 1;                       // lake bed
    if (tr > 0.0) { p1 = pw + r * tr; t1 = tw + tr; slots = 2; }  // reflected terrain
    else { wantSky = true; skyDir = r; }
  } else if (seeGround) {
    p0 = ro + rd * tg; t0 = tg; full0 = !under; slots = 1;
  } else {
    wantSky = !under || inWindow;
  }

  vec3 c0 = vec3(0.0);
  vec3 c1 = vec3(0.0);
  vec3 n0 = vec3(0.0, 1.0, 0.0); // geometric normal at p0
  for (int k = 0; k < uSlots; k++) {
    if (k >= slots) break;
    bool first = k == 0;
    vec3 nk;
    vec3 c = shadeGround(first ? p0 : p1, first ? d0 : d1, first ? t0 : t1, first ? terr0 : true, first && full0, nk);
    if (first) { c0 = c; n0 = nk; } else c1 = c;
  }
  vec3 sky = wantSky ? skyColor(skyDir, true) : vec3(0.0);

  if (under) {
    // The eye is under the surface: a dive. The ground is lit through the water above it and
    // fades into the blue-green glow with distance; looking up, the sky shows through Snell's
    // window and the underside of the surface mirrors the depths around it.
    float eyeDepth = wl - ro.y;
    vec3 glow = underwaterGlow(rd, eyeDepth);
    vec3 base;
    float tEnd;
    if (seeGround) {
      base = c0 * exp(-UNDER_EXT * max(wl - p0.y, 0.0) / max(uSunDir.y, 0.25));
      tEnd = tg;
    } else {
      vec3 mirror = underwaterGlow(r, eyeDepth + 0.1);
      base = mix(sky, mirror, fres);
      tEnd = min(ts, 1e3);
    }
    vec3 trans = exp(-UNDER_EXT * tEnd);
    return base * trans + glow * (1.0 - trans);
  }
  // What the eye ray meets: the sky, the ground at tg, or the water surface at tw. A ray that
  // ends in the sky gets only ground fog (skyColor carries its own haze), over a long segment.
  bool eyeSky = !onWater && !seeGround;
  vec3 col = eyeSky ? sky : c0;
  float tEye = eyeSky ? SKY_T : tg;
  if (onWater) {
    // The reflection: terrain hazed over its path, or the sky behind the fog above the water.
    vec3 refl = applyAtmosphere(tr > 0.0 ? c1 : sky, pw, r, tr > 0.0 ? tr : SKY_T, tr > 0.0 ? 1.0 : 0.0);
    float path = max(tg - tw, 0.0);
    // Light reaching the bed crossed the water too, so shallow crests do not glow.
    float depth = max(wl - p0.y, 0.0);
    vec3 trans = exp(-WATER_ABSORB * (path + depth / max(uSunDir.y, 0.25)));
    vec3 below = c0 * trans + waterBody(path, wShadow) * (1.0 - trans);
    col = mix(below, refl, fres);

    float rl = max(dot(r, uSunDir), 0.0);
    float glint = pow(rl, 1400.0) * 40.0 + pow(rl, 320.0) * 0.25;
    col += uLight * glint * wShadow * (uMoon > 0.5 ? 0.03 : 1.0);

    // Foam along the shoreline: where the water is shallow AND the shore is close, measured
    // sideways (depth over the bed's slope). A flat bed just under the surface (low water over
    // the plain) is shallow everywhere but has no shoreline, so it gets none.
    if (onTerrain && depth < 0.0045) {
      float slope = length(n0.xz) / max(n0.y, 1e-3);
      float shoreDist = depth / max(slope, 1e-4);
      float near = 1.0 - smoothstep(1.0, 3.0, tw);
      float foamNoise = mix(0.5, vnoise(pw.xz * 85.0), near) * 0.6 + vnoise(pw.xz * 23.0) * 0.4;
      float foam = (1.0 - smoothstep(0.0, 0.0045, depth)) * (1.0 - smoothstep(0.008, 0.02, shoreDist));
      foam *= smoothstep(0.42, 0.7, foamNoise) * (1.0 - smoothstep(3.5, 7.0, tw));
      col = mix(col, (uLight * max(uSunDir.y, 0.0) * wShadow + uAmbient) * 0.75, foam * 0.55);
    }
    tEye = tw;
  }
  // One atmosphere pass for the eye ray, whatever it met: every call is inlined, so the eye ray
  // gets this one and the reflection the other.
  return applyAtmosphere(col, ro, rd, tEye, eyeSky ? 0.0 : 1.0);
}
