// Primitive objects (objects spec): six kinds of signed distance function, culled per ray
// against their bounding spheres and sphere-traced in their own short pass next to marchTerrain,
// which stays as it is. Every line is inside #if OBJECTS: the plain program (a scene without
// objects) compiles none of it.
//
// The CPU mirror is src/objects/sdf.ts: same formulas, same constants, same order of operations
// (picking an object in the viewport must find it where the shader draws it). Change both.
//
// Compile time rules this file. The D3D compiler behind WebGL on Windows inlines every call, and
// each inlined copy of the six-kind distance function inside a loop costs seconds of compile
// time, so the shader evaluates it in exactly one place: objectQuery, called once, from the query
// loop in renderScene (shade.glsl), which runs every object ray of a pixel in turn (the eye ray,
// the far side of glass, the secondary ray and the shadow rays). Normals come from four more
// turns of the same loop at a hit. Every loop is bounded by a uniform (uObjCount, uObjSteps) and
// breaks early, so the compiler keeps it a loop.

#if OBJECTS
uniform int uObjCount;              // 0..OBJ_MAX
uniform vec4 uObj[OBJ_MAX * 3];     // per object i: [3i] x, z, lift, size; [3i+1] kind, material, cos yaw, sin yaw;
                                    //   [3i+2] bound centre height, bound radius (world units), base height, 0
uniform vec4 uObjMat[OBJ_MATS * 4]; // per material m: [4m] albedo, spec; [4m+1] albedo2, gloss;
                                    //                 [4m+2] tint, mirror; [4m+3] glass, ior, checker, 0
uniform ivec4 uObjSteps;            // x: trace steps, y: shadow steps, z: glass far-side steps, w: queries per pixel
#if !FINAL
uniform float uSelectY;             // world y of the plane the selection ring lies on (uBrush.w 2, main.glsl)
#endif

// The distance to the first solid the eye ray meets (land, plane or object), -1 for the sky:
// set by renderScene for the selection ring in main.glsl.
float gSolidT = -1.0;

const float OBJ_HIT = 0.0006;       // hit threshold, grown with distance as (1 + t); OBJ_HIT in sdf.ts
const float OBJ_FAR = 1e4;          // "no limit" for a trace

// Object i's local origin: its base point (the terrain under it, read from the live heights by
// the renderer: seatObjects in objectUniforms.ts) plus its lift.
vec3 objectOrigin(int i) {
  vec4 a = uObj[i * 3];
  return vec3(a.x, uObj[i * 3 + 2].z + a.z, a.y);
}

// Object i's bounding sphere in world space: centre and radius, a hair over the shape's bound so
// a hit just outside the surface is never culled.
vec4 objectBound(int i) {
  vec4 b = uObj[i * 3 + 2];
  return vec4(objectOrigin(i) + vec3(0.0, b.x, 0.0), b.y + 0.002);
}

int objectMaterial(int i) {
  return int(uObj[i * 3 + 1].y + 0.5);
}

// Polynomial smooth minimum: smin in sdf.ts.
float objSmin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

// Ellipsoid of radii r about the origin (a bound, exact on the surface).
float objEllipsoid(vec3 p, vec3 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 1e-12);
}

// The six kinds in object-local space, lowest point at y = 0, scaled by s (the shape table in
// the objects design; sdfSphere ... sdfCairn in sdf.ts). The cairn sits behind the one branch;
// the five cheap kinds are all evaluated and one is picked, which the D3D compiler turns out far
// faster than a branch per kind inside the march loop (about 1.5 s less compile time).
float sdfShape(int kind, vec3 q, float s) {
  if (kind == 5) {
    float b = objEllipsoid(q - vec3(0.04, 0.41, 0.0) * s, vec3(0.55, 0.41, 0.55) * s);
    float m = objEllipsoid(q - vec3(-0.05, 1.05, 0.02) * s, vec3(0.42, 0.32, 0.42) * s);
    float tp = objEllipsoid(q - vec3(0.03, 1.55, -0.02) * s, vec3(0.3, 0.23, 0.3) * s);
    float k = 0.08 * s;
    return 0.9 * objSmin(objSmin(b, m, k), tp, k);
  }
  vec3 c = vec3(q.x, q.y - s, q.z); // about the centre (0, s, 0)
  float qx = length(q.xz);
  // Sphere.
  float d0 = length(c) - s;
  // Cube: rounded box.
  float r1 = 0.06 * s;
  vec3 b1 = abs(c) - (s - r1);
  float d1 = length(max(b1, 0.0)) + min(max(b1.x, max(b1.y, b1.z)), 0.0) - r1;
  // Cylinder: rounded caps.
  float r2 = 0.1 * s;
  vec2 e2 = vec2(qx - (s - r2), abs(c.y) - (s - r2));
  float d2 = min(max(e2.x, e2.y), 0.0) + length(max(e2, 0.0)) - r2;
  // Cone: exact capped cone, base radius s at y = 0, apex at y = 2 s.
  vec2 k2 = vec2(-s, 2.0 * s);
  vec2 ca = vec2(qx - min(qx, c.y < 0.0 ? s : 0.0), abs(c.y) - s);
  float t3 = clamp(dot(vec2(-qx, s - c.y), k2) / dot(k2, k2), 0.0, 1.0);
  vec2 cb = vec2(qx, c.y - s) + k2 * t3;
  float d3 = ((cb.x < 0.0 && ca.y < 0.0) ? -1.0 : 1.0) * sqrt(min(dot(ca, ca), dot(cb, cb)));
  // Ring: upright, axis along local x.
  float d4 = length(vec2(length(vec2(q.y - 1.25 * s, q.z)) - s, q.x)) - 0.25 * s;
  return kind == 0 ? d0 : kind == 1 ? d1 : kind == 2 ? d2 : kind == 3 ? d3 : d4;
}

// The world offset d turned into object i's local space: (c dx - s dz, dy, s dx + c dz).
vec3 objectLocal(int i, vec3 d) {
  vec4 b = uObj[i * 3 + 1];
  return vec3(b.z * d.x - b.w * d.z, d.y, b.w * d.x + b.z * d.z);
}

// World-space signed distance from p to object i: the one SDF dispatch.
float sdfObject(int i, vec3 p) {
  return sdfShape(int(uObj[i * 3 + 1].x + 0.5), objectLocal(i, p - objectOrigin(i)), uObj[i * 3].w);
}

// Per-ray culling: the span [tIn, tOut] of the ray inside object i's bounding sphere, clipped to
// [0, tMax]; an empty span (x >= y) when the ray cannot meet it before tMax.
vec2 cullObject(int i, vec3 ro, vec3 rd, float tMax) {
  vec4 bs = objectBound(i);
  vec3 oc = ro - bs.xyz;
  float b = dot(oc, rd);
  float c = dot(oc, oc) - bs.w * bs.w;
  float disc = b * b - c;
  if (disc < 0.0) return vec2(1.0, 0.0);
  float h = sqrt(disc);
  return vec2(max(-b - h, 0.0), min(-b + h, tMax));
}

// Tap k of the four-tap tetrahedral gradient: (1,-1,-1), (-1,-1,1), (-1,1,-1), (1,1,1).
vec3 objTap(int k) {
  return vec3(float(((k + 3) >> 1) & 1), float((k >> 1) & 1), float(k & 1)) * 2.0 - 1.0;
}

vec3 objUnit(vec3 g) {
  float l = length(g);
  return l > 1e-12 ? g / l : vec3(0.0, 1.0, 0.0);
}

// The one object query, for every kind of object ray. Each object is culled once against its
// bound, and the candidates are marched only inside their own span.
//
// shadow false (a trace): the nearest object before tMax; returns its t or -1, hit = its index and
//   n = its outward normal there (four more turns of the loop sample the gradient). A ray that
//   starts inside an object (the eye in a large glass ball) leaves that object out (R4.7). `only`
//   >= 0 traces that object alone (the far side of glass).
// shadow true: the soft shadow of the objects along the ray, 1 lit, 0 shadowed (pen sets the
//   penumbra, as in softShadow); glass casts its shadow at half strength.
float objectQuery(vec3 ro, vec3 rd, float tMax, int only, bool shadow, int steps, float pen, out int hit, out vec3 n) {
  hit = -1;
  n = vec3(0.0, 1.0, 0.0);
  float best = tMax;
  float lit = 1.0;
  for (int i = 0; i < uObjCount; i++) {
    if (only >= 0 && i != only) continue;
    vec2 span = cullObject(i, ro, rd, best);
    if (span.x >= span.y) continue;
    bool fromInside = span.x == 0.0;
    float t = shadow ? max(span.x, 0.002) : span.x;
    float e = 0.0004 + 0.002 * uObj[i * 3].w; // gradient tap offset, a little more for a larger object
    float r = 1.0;
    int tap = -1; // 0..3 while sampling the normal at a hit
    vec3 g = vec3(0.0);
    for (int j = 0; j < steps + 4; j++) {
      vec3 s = objTap(max(tap, 0));
      float d = sdfObject(i, ro + rd * t + (tap >= 0 ? s * e : vec3(0.0)));
      if (tap >= 0) {
        g += s * d;
        tap++;
        if (tap == 4) break;
      } else if (shadow) {
        r = min(r, pen * d / t);
        t += max(d, 0.0015 * (1.0 + t));
        if (r < 0.002 || t > span.y || j >= steps - 1) break;
      } else if (d < 0.0 && j == 0 && fromInside) {
        break;
      } else if (d < OBJ_HIT * (1.0 + t)) {
        best = t;
        hit = i;
        tap = 0;
      } else {
        t += d;
        if (t > span.y || j >= steps - 1) break;
      }
    }
    if (tap == 4) n = objUnit(g);
    if (shadow) {
      r = clamp(r, 0.0, 1.0);
      lit *= mix(r * r * (3.0 - 2.0 * r), 1.0, 0.5 * uObjMat[objectMaterial(i) * 4 + 3].x);
    }
  }
  return shadow ? lit : (hit >= 0 ? best : -1.0);
}

// Albedo, specular strength and gloss of object i at p (n its normal). The checker is the parity
// of the 3D cell (cells half the object's size) in the turned local space, read a little inside
// the surface so a cube's faces, which lie on cell boundaries, never flicker between colours.
Surface objectSurface(int i, vec3 p, vec3 n) {
  int m = objectMaterial(i);
  vec4 m0 = uObjMat[m * 4];
  vec4 m1 = uObjMat[m * 4 + 1];
  vec3 albedo = m0.rgb;
  if (uObjMat[m * 4 + 3].z > 0.5) {
    float s = uObj[i * 3].w;
    vec3 q = objectLocal(i, p - n * (0.05 * s) - objectOrigin(i));
    ivec3 c = ivec3(floor(q * (2.0 / s)));
    albedo = ((c.x + c.y + c.z) & 1) == 0 ? m0.rgb : m1.rgb;
  }
  return Surface(albedo, n, m0.w, m1.w, 0.0);
}

// Environment fallback, where a further ray would be needed: the sky gradient and the glow of
// the light along d, hazed towards the horizon like skyColor, and below the horizon the land lit
// by the sky and the sun, through the haze near the horizon and darker straight down (so light
// trapped in glass never shows a flat block of colour). No clouds, no disc, no march. Called from
// one place (shadeSurface).
vec3 objectEnv(vec3 d) {
  float y = max(d.y, 0.0);
  float t = (1.0 - exp(-y * uSkyFalloff)) / (1.0 - exp(-uSkyFalloff));
  vec3 sky = mix(uHorizon, uZenith, t);
  float mu = max(dot(d, uSunDir), 0.0);
  sky += uGlow * (0.3 * pow(mu, 3.0) + 0.8 * pow(mu, 24.0));
  sky = mix(sky, hazeColorAlong(d), 1.0 - exp(-uFog.z / max(y, 0.0025)));
  vec3 land = uLayerColor[1] * (uAmbient + uLight * max(uSunDir.y, 0.0) * 0.6 + uBounce);
  land = mix(land, hazeColorAlong(d), 0.35) * (1.0 - 0.45 * smoothstep(0.1, 0.9, -d.y));
  return mix(sky, land, smoothstep(0.0, 0.25, -d.y));
}
#endif
