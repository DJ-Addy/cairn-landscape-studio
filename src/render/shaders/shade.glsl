// Lighting for the terrain, the ground plane, the water and (objects program) the objects, and
// the per-ray scene logic.

// What shadeSurface is shading: the terrain, the ground plane around the tile, or (objects
// program only) an object (an index of 0 or more), the water met by an object's secondary ray
// (a flat, cheap water look) or the bare environment (the light trapped inside glass).
const int SURF_TERRAIN = -1;
const int SURF_PLANE = -2;
const int SURF_WATER = -3;
const int SURF_ENV = -4;

#if OBJECTS
vec3 waterBody(float path, float shadow);
#endif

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

// The surface `surf` at p: terrain inside the tile, the flat plane outside it, or (objects
// program) an object, the flat water or the environment. `full` adds bump detail, occlusion and
// full-quality shadows; reflections and the lake bed use the cheap path. Objects program only:
// `objN` is an object's normal at p (from the query that found it), `objSh` the objects' shadow
// on p (from its shadow query), and `envMirror` gives a chrome, gold or glass object its
// environment fallback (no further ray is traced for it); without it renderScene composes the
// traced ray.
vec3 shadeSurface(vec3 p, vec3 rd, float dist, int surf, bool full, bool envMirror, vec3 objN, float objSh, out vec3 n) {
  vec3 col;
#if OBJECTS
  // The environment fallback, mixed (or for glass added) in at the end: one lookup per call, and
  // this is the only call (every call is inlined: one site keeps the shader compiling fast).
  vec3 envDir = rd;
  vec3 envTint = vec3(1.0);
  float envW = 0.0;
  bool envAdd = false;
  if (surf < SURF_PLANE) {
    // A mirror or glass ray that went down to the water (its body and the sky it mirrors), or
    // the light trapped inside glass (the environment along rd).
    n = vec3(0.0, 1.0, 0.0);
    bool lake = surf == SURF_WATER;
    col = lake ? waterBody(0.05, 1.0) : vec3(0.0);
    envDir = lake ? reflect(rd, n) : rd;
    envW = lake ? mix(0.02 + 0.98 * pow(1.0 - clamp(-rd.y, 0.0, 1.0), 5.0), 1.0, 0.22) : 1.0;
  } else {
#endif
  Surface s;
#if OBJECTS
  if (surf >= 0) {
    n = objN;
    s = objectSurface(surf, p, n);
    // Seen in the rippled water, in a mirror or through glass, a polished object's sun highlight
    // is spread out: a broader, dimmer one, so a glass ball's reflection in a fogged lake never
    // leaves its highlight floating alone after the fog has hidden the ball.
    if (envMirror) s.gloss = min(s.gloss, 60.0);
  } else {
#endif
  n = surf == SURF_TERRAIN ? terrainNormal(p.xz) : vec3(0.0, 1.0, 0.0);
  s = terrainSurface(p, n, dist, full);
#if OBJECTS
  }
#endif
  float shadow = 1.0;
  if (dot(uLight, vec3(1.0)) > 0.0 && dot(n, uSunDir) > -0.05) {
    vec3 start = p + n * 0.0025;
    // The final render also shadows reflections and the lake bed (at half the step budget).
    if (full || FINAL == 1) shadow = softShadow(start, uSunDir, full ? uSteps.y : uSteps.y / 2, FINAL == 1 ? 22.0 : 18.0);
#if OBJECTS
    // Objects shadow the land, the plane, each other and themselves, with the same rule.
    if (full || FINAL == 1) shadow *= objSh;
#endif
  }
  float ao = 1.0;
  bool occlusion = full && max(abs(p.x), abs(p.z)) < 1.15;
#if OBJECTS
  occlusion = occlusion && surf < 0; // the terrain's horizon occlusion says nothing about an object
#endif
  if (occlusion) ao = ambientOcclusion(p, n);
  col = lightSurface(s, rd, shadow, ao);
#if OBJECTS
  if (surf >= 0) {
    // The reflective part of the finish from the environment fallback: the faint sheen of
    // polished stone and the checker always; chrome and gold only where no ray is traced for them
    // (seen in the water, in another mirror, through glass or the lake). Glass seen straight on
    // gets its Fresnel reflection here and the traced light through it in renderScene; as a
    // fallback, one lookup along the blend of the see-through and the reflected directions.
    int m = objectMaterial(surf);
    vec4 tm = uObjMat[m * 4 + 2]; // tint, mirror
    vec4 gm = uObjMat[m * 4 + 3]; // glass, ior
    bool glass = gm.x > 0.5;
    bool traced = !envMirror && (glass || tm.w >= 0.5);
    float fres = tm.w + (1.0 - tm.w) * pow(1.0 - clamp(dot(-rd, n), 0.0, 1.0), 5.0);
    vec3 refl = reflect(rd, n);
    envTint = tm.rgb;
    envAdd = glass;
    // Glass with no traced ray (seen in the water, in a mirror or through glass) looks through
    // itself as a ball lens: bent in at p and out where the chord leaves a sphere with this
    // normal (its far normal is n reflected across the chord), so its reflection shows the
    // inverted land and sky the glass shows when seen straight on, not the bare sky behind it.
    vec3 dIn = refract(rd, n, 1.0 / max(gm.y, 1.0));
    dIn = dot(dIn, dIn) > 0.0 ? normalize(dIn) : rd;
    vec3 dOut = refract(dIn, 2.0 * dot(n, dIn) * dIn - n, max(gm.y, 1.0));
    vec3 lens = dot(dOut, dOut) > 0.0 ? dOut : dIn;
    envDir = glass && !traced ? mix(lens, refl, fres) : refl;
    envW = glass ? (traced ? fres : 1.0) : (traced || tm.w <= 0.0 ? 0.0 : fres);
  }
  }
  if (envW > 0.0) {
    envDir = dot(envDir, envDir) > 1e-8 ? normalize(envDir) : rd;
    vec3 env = objectEnv(envDir) * envTint;
    col = envAdd ? col + env * envW : mix(col, env, envW);
  }
#endif
  return col;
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


// The water surface met at pw, tSurf along rd: its Fresnel weight and reflected ray, and from
// below, the refracted ray through Snell's window (or total internal reflection outside it).
// One waterNormal call serves both sides (every call is inlined: keep the shader small).
void waterSurface(vec3 rd, vec3 pw, float tSurf, bool fromAbove, inout vec3 r, inout float fres, inout vec3 skyDir, inout bool inWindow) {
  vec3 n = waterNormal(pw.xz, tSurf);
  if (fromAbove) {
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

// Radiance along an eye ray. `groundT` returns the distance to the ground hit (-1 if none, or
// an object in front), used for the brush cursor.
//
// Structure matters for compile time: the D3D shader compiler behind WebGL on Windows inlines
// every call, so the expensive pieces (ground shading and the sky) each appear exactly once
// below, inside a loop the compiler cannot unroll, and the cases only pick their inputs.
//
// The objects program sends every object ray of the pixel through one objectQuery call in a
// short query loop (the eye ray, the far side of glass, the secondary ray, the shadow rays of
// the eye ray's surface and of the water). Only cheap steps sit between the queries: the water
// surface is found before the loop (an object in front of it only decides whether it is seen),
// and the secondary ray's terrain march runs after it. A loop that carries much state costs the
// compiler more than the code inside it, so keep this loop lean.
vec3 renderScene(vec3 ro, vec3 rd, out float groundT) {
  float tt = marchTerrain(ro, rd, uSteps.x, STEP_K, MIN_STEP, MARCH_CAP);
  bool onTerrain = tt > 0.0;
  float tp = rd.y < -1e-5 ? -ro.y / rd.y : -1.0;
  float tg = onTerrain ? tt : tp;
  groundT = tg;
  int surf0 = onTerrain ? SURF_TERRAIN : SURF_PLANE;
  int surf1 = SURF_TERRAIN;

  bool water = uWater.x > 0.5;
  float wl = waterLevel();
  bool under = water && ro.y < wl;
  float ts = rd.y > 1e-5 ? (wl - ro.y) / rd.y : 1e4; // surface seen from below
  float tw = (water && !under && rd.y < -1e-5) ? (wl - ro.y) / rd.y : -1.0;
  vec3 r = rd;
  float fres = 0.0;
  vec3 skyDir = rd;
  bool inWindow = false;
  // The one secondary ray an eye ray may trace: the water reflection, or (objects program) the
  // mirror ray of a chrome or gold object the eye sees above the water, or the ray leaving a
  // glass one.
  vec3 ro2 = ro;
  vec3 rd2 = rd;
  bool trace2 = false;
  // Objects program: the normal of an object met by the eye ray (slot 0) and the secondary ray
  // (slot 1), and the objects' shadow on the eye ray's surface (slot 1, a reflection, has none).
  vec3 objN0 = vec3(0.0, 1.0, 0.0);
  vec3 objN1 = objN0;
  float objSh0 = 1.0;
#if OBJECTS
  // The water surface along the eye ray, whatever stands in front of it.
  float tSurf = tw > 0.0 ? tw : (under && ts < 1e3 ? ts : 0.0);
  vec3 pw = ro + rd * tSurf;
  if (tSurf > 0.0) waterSurface(rd, pw, tSurf, tw > 0.0, r, fres, skyDir, inWindow);
  bool onWater = false;
  bool seeGround = false;
  int mode0 = 0;      // the eye ray's object: 1 mirror traced, 2 glass traced, 3 light trapped (or lost) inside glass
  float objF = 0.0;   // its Schlick reflectance
  vec3 objTint = vec3(1.0);
  vec3 dIn = rd;      // the ray inside a glass object, and where trapped light looks
  float t2 = -1.0;    // the object along the secondary ray
  int hit2 = -1;
  float objShW = 1.0; // the objects' shadow on the water surface
  // 0 the eye ray, 1 the far side of a glass object (traced back from beyond it), 2 the secondary
  // ray, 3 the shadow ray of the eye ray's surface, 4 the shadow ray of the water surface.
  for (int k = 0; k < uObjSteps.w; k++) {
    vec3 qo = ro;
    vec3 qd = k >= 3 ? uSunDir : rd;
    float qMax = OBJ_FAR;
    int steps = k >= 3 ? uObjSteps.y / 2 : uObjSteps.x;
    bool run = k == 0;
    if (k == 0) {
      qMax = tg > 0.0 ? tg : OBJ_FAR;
    } else if (k == 1) {
      run = mode0 == 2;
      qMax = 2.0 * objectBound(max(surf0, 0)).w + 0.01;
      qo = ro + rd * tg + dIn * qMax;
      qd = -dIn;
      steps = uObjSteps.z;
    } else if (k == 2) {
      run = trace2;
      qo = ro2;
      qd = rd2;
    } else if (k == 3) {
      // The surface the eye ray meets, seen straight on (full) or through the water.
      bool full = seeGround && !onWater && !under;
      run = (seeGround || onWater) && (full || FINAL == 1);
      qo = ro + rd * tg + (surf0 >= 0 ? objN0 : vec3(0.0, 1.0, 0.0)) * 0.0025;
      if (full) steps = uObjSteps.y;
    } else if (k == 4) {
      run = onWater;
      qo = pw + vec3(0.0, 0.001, 0.0);
    }
    int qHit = -1;
    vec3 qN = vec3(0.0, 1.0, 0.0);
    float q = -1.0;
    if (run && dot(uLight, vec3(1.0)) + (k < 3 ? 1.0 : 0.0) > 0.0) {
      q = objectQuery(qo, qd, qMax, k == 1 ? surf0 : -1, k >= 3, steps, k == 4 ? 10.0 : (FINAL == 1 ? 22.0 : 18.0), qHit, qN);
    }
    if (k == 0) {
      // An object nearer than the ground is what the eye ray meets (and the water tests use its
      // distance). groundT is -1 behind it, so the brush ring never paints over one.
      if (q > 0.0) {
        tg = q;
        surf0 = qHit;
        objN0 = qN;
        groundT = -1.0;
      }
      onWater = tw > 0.0 && (tg < 0.0 || tw < tg);
      seeGround = tg > 0.0 && (!under || tg < ts);
      ro2 = pw;
      rd2 = r;
      trace2 = onWater;
      // A chrome or gold object the eye sees above the water spends the secondary ray on its
      // mirror direction; a glass one on the light through it (bent in here, out at its far side).
      if (surf0 >= 0 && seeGround && !under && !onWater) {
        int m = objectMaterial(surf0);
        vec4 tm = uObjMat[m * 4 + 2];
        vec4 gm = uObjMat[m * 4 + 3];
        if (gm.x > 0.5 || tm.w >= 0.5) {
          objF = tm.w + (1.0 - tm.w) * pow(1.0 - clamp(dot(-rd, objN0), 0.0, 1.0), 5.0);
          objTint = tm.rgb;
          vec3 bent = refract(rd, objN0, 1.0 / gm.y);
          dIn = dot(bent, bent) > 0.0 ? normalize(bent) : rd;
          ro2 = ro + rd * tg + objN0 * 0.002;
          rd2 = reflect(rd, objN0);
          trace2 = gm.x < 0.5;
          mode0 = gm.x > 0.5 ? 2 : 1;
        }
      }
    } else if (k == 1 && mode0 == 2) {
      // The far side of the glass: bend the ray out there; or, totally internally reflected (or
      // the far side not found), reflect it once inside and take the environment along it.
      vec3 dOut = refract(dIn, -qN, uObjMat[objectMaterial(surf0) * 4 + 3].y);
      trace2 = q > 0.0 && dot(dOut, dOut) > 0.0;
      ro2 = qo + qd * q + qN * 0.002;
      rd2 = trace2 ? normalize(dOut) : rd2;
      dIn = q > 0.0 ? reflect(dIn, -qN) : dIn;
      mode0 = trace2 ? 2 : 3;
    } else if (k == 2) {
      t2 = q;
      hit2 = qHit;
      objN1 = qN;
    } else if (k == 3) {
      objSh0 = q < 0.0 ? 1.0 : q;
    } else if (k == 4) {
      objShW = q < 0.0 ? 1.0 : q;
    }
  }
  gSolidT = tg;
#else
  bool onWater = tw > 0.0 && (tg < 0.0 || tw < tg);
  bool seeGround = tg > 0.0 && (!under || tg < ts);

  // Water surface: normal, Fresnel, the reflected ray and the shadow on the surface. From
  // below, the refracted ray through Snell's window (or total internal reflection outside it).
  bool fromBelow = under && !seeGround && ts < 1e3;
  float tSurf = onWater ? tw : (fromBelow ? ts : 0.0);
  vec3 pw = ro + rd * tSurf;
  if (onWater || fromBelow) waterSurface(rd, pw, tSurf, onWater, r, fres, skyDir, inWindow);
  ro2 = pw;
  rd2 = r;
  trace2 = onWater;
#endif
  float tr = -1.0;
  float wShadow = 1.0;
  if (trace2) tr = marchTerrain(ro2 + vec3(0.0, 0.0006, 0.0), rd2, uSteps.z, REFL_K, REFL_MIN_STEP, 0.0);
#if OBJECTS
  // An object along the secondary ray, in front of the land; and where a mirror or glass ray that
  // meets neither goes down: the water surface first (a flat, cheap water look), else the plane.
  if (t2 > 0.0 && (tr < 0.0 || t2 < tr)) {
    tr = t2;
    surf1 = hit2;
  }
  if (mode0 > 0 && mode0 < 3 && rd2.y < -1e-5) {
    float twd = water && ro2.y > wl ? (wl - ro2.y) / rd2.y : -1.0;
    if (twd > 0.0 && (tr < 0.0 || twd < tr)) {
      tr = twd;
      surf1 = SURF_WATER;
    } else if (tr < 0.0) {
      tr = -ro2.y / rd2.y;
      surf1 = SURF_PLANE;
    }
  }
#endif
  if (onWater) wShadow = softShadow(pw + vec3(0.0, 0.001, 0.0), uSunDir, uSteps.w, 10.0);
#if OBJECTS
  wShadow *= objShW;
#endif

  // Up to two surface points to shade and at most one sky lookup.
  int slots = 0;
  vec3 p0 = vec3(0.0), d0 = rd, p1 = vec3(0.0), d1 = r;
  float t0 = 0.0, t1 = 0.0;
  bool full0 = false;
  bool wantSky = false;
  if (onWater) {
    p0 = ro + rd * tg; t0 = tg; slots = 1;                       // lake bed
    if (tr > 0.0) { p1 = pw + r * tr; t1 = tw + tr; slots = 2; }  // reflected terrain
    else { wantSky = true; skyDir = r; }
  } else if (seeGround) {
    p0 = ro + rd * tg; t0 = tg; full0 = !under; slots = 1;
#if OBJECTS
    // What a mirror or glass object's ray meets: a surface in slot 1, or the one sky lookup; the
    // light trapped inside glass is the environment along dIn, in slot 1 too.
    if (mode0 == 1 || mode0 == 2) {
      if (tr > 0.0) { p1 = ro2 + rd2 * tr; d1 = rd2; t1 = tg + tr; slots = 2; }
      else { wantSky = true; skyDir = rd2; }
    } else if (mode0 == 3) {
      p1 = p0; d1 = dIn; surf1 = SURF_ENV; slots = 2;
    }
#endif
  } else {
    wantSky = !under || inWindow;
  }
  // An object seen straight on (envMirror off) gets its traced ray composed below; seen in or
  // through the water it takes the environment fallback.
  bool env0 = onWater || under;

  vec3 c0 = vec3(0.0);
  vec3 c1 = vec3(0.0);
  vec3 n0 = vec3(0.0, 1.0, 0.0); // geometric normal at p0
  for (int k = 0; k < uSlots; k++) {
    if (k >= slots) break;
    bool first = k == 0;
    vec3 nk;
    vec3 c = shadeSurface(first ? p0 : p1, first ? d0 : d1, first ? t0 : t1, first ? surf0 : surf1, first && full0, !first || env0, first ? objN0 : objN1, first ? objSh0 : 1.0, nk);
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
  // What the secondary ray met, hazed along it: a surface over its path, or the sky behind the
  // fog along it. The only other atmosphere pass besides the eye ray's below.
  vec3 refl = vec3(0.0);
  if (trace2) refl = applyAtmosphere(tr > 0.0 ? c1 : sky, ro2, rd2, tr > 0.0 ? tr : SKY_T, tr > 0.0 ? 1.0 : 0.0);
  if (onWater) {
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
    bool shoreBed = onTerrain;
#if OBJECTS
    shoreBed = surf0 != SURF_PLANE; // foam laps round an object at the water line too
#endif
    if (shoreBed && depth < 0.0045) {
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
#if OBJECTS
  else if (mode0 > 0) {
    // A chrome or gold object: the traced reflection by its Schlick reflectance and tint. Glass:
    // the light through it (tinted; the environment when it was trapped inside), over the
    // highlight and the Fresnel reflection shadeSurface gave it.
    vec3 through = (mode0 == 3 ? c1 : refl) * objTint;
    col = mode0 == 1 ? c0 * (1.0 - objF) + through * objF : c0 + through * (1.0 - objF);
  }
#endif
  // One atmosphere pass for the eye ray, whatever it met: every call is inlined, so the eye ray
  // gets this one and the reflection the other.
  return applyAtmosphere(col, ro, rd, tEye, eyeSky ? 0.0 : 1.0);
}
