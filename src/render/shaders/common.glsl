// Shared uniforms and helpers. The TS side (shaders.ts) prepends #version, precision and the
// quality defines (FINAL, STEP_K, ...) and the world constants (HEIGHT_SCALE, HMAP_SIZE).

uniform sampler2D uHeight;   // R32F / R16F heightmap in [0, 1], texel (x, y) at uv ((x+.5)/N, (y+.5)/N)
uniform sampler2D uNoise;    // 256² RGBA8 random values, REPEAT + LINEAR

uniform vec2 uImageSize;     // size of the whole image in full-resolution pixels
uniform float uPixelScale;   // full-resolution pixels per rendered pixel (16, 4 or 1)
uniform vec2 uJitter;        // sub-pixel sample position in [0, 1)
uniform float uSeed;         // per-sample seed for stochastic effects

uniform vec3 uCamPos;
uniform vec3 uCamFwd;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uTanHalfFov;
uniform float uMaxHeight;    // world y of the highest texel (+ margin): top of the terrain box
uniform ivec4 uSteps;        // march budgets: primary, shadow, reflection, water shadow
uniform ivec4 uOctaves;      // fbm octaves: clouds, bump, ripples, moon (uniform so loops stay loops)
uniform ivec2 uTaps;         // x: occlusion taps, y: bisection steps
uniform int uSlots;          // always 2; a uniform so the shading loop is not unrolled

uniform vec3 uSunDir;        // towards the light source (sun or moon)
uniform vec3 uLight;         // direct radiance
uniform vec3 uAmbient;       // sky light
uniform vec3 uBounce;        // ground bounce
uniform vec3 uGlow;          // forward-scatter glow colour
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uHazeColor;
uniform float uSkyFalloff;
uniform vec3 uFog;           // x: density at y = 0, y: 1 / scale height, z: sky haze factor
uniform vec4 uDisc;          // rgb: disc radiance, w: cos(angular radius)
uniform float uMoon;         // 1 = draw the disc as a moon
uniform float uStars;
uniform vec4 uCloud;         // cover, softness, scale, stretch
uniform vec3 uCloudLit;
uniform vec3 uCloudShade;
uniform vec2 uGroundFog;     // ground fog: x density (0 = none), y top of the layer (world y)
uniform float uExposure;

uniform vec3 uLayerColor[4]; // shore, mid, high, cliff
uniform vec3 uLayerAlt[4];
uniform vec2 uLayerSpec[4];  // x: strength, y: gloss
uniform vec2 uShore;
uniform vec2 uPeak;
uniform vec2 uCliff;
uniform vec4 uLook;          // strata, speckle, breakup, snow
uniform vec3 uLook2;         // sheen, wobble, bump

uniform vec4 uWater;         // x: enabled, y: level (world y)
uniform vec3 uWaterDeep;
uniform vec3 uWaterShallow;

uniform vec4 uBrush;         // u, v, radius (texels), active
uniform vec3 uBrushColor;

out vec4 fragColor;

const float TEXEL = 2.0 / HMAP_SIZE; // world size of one heightmap texel

// World y of the water surface. Never below 0.004: the ground plane, the tile's flat border
// and the bottom of the march box all sit at about 0, and a water plane on top of them would
// z-fight into a glittering frame around the tile.
float waterLevel() {
  return max(uWater.y, 0.004);
}

// ---------------------------------------------------------------- hashing and noise

uint pcgHash(uint v) {
  uint state = v * 747796405u + 2891336453u;
  uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}

float hash12(vec2 p) {
  uvec2 q = uvec2(ivec2(floor(p)) + 32768);
  return float(pcgHash(q.x + pcgHash(q.y))) * (1.0 / 4294967295.0);
}

// Value noise with a C1 fade, one texture fetch: four independent channels.
vec4 vnoise4(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return textureLod(uNoise, (i + f + 0.5) * (1.0 / 256.0), 0.0);
}

float vnoise(vec2 p) {
  return vnoise4(p).r;
}

const mat2 OCTAVE = mat2(1.6, 1.2, -1.2, 1.6); // rotate ~37° and scale by 2 per octave

float fbm(vec2 p, int octaves) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < octaves; i++) {
    sum += amp * vnoise(p);
    p = OCTAVE * p;
    amp *= 0.5;
  }
  return sum; // roughly [0, 1), mean ~0.5
}

// Like smoothstep, but defined for e1 <= e0 too. Mirrors band() in src/materials/blend.ts.
float band(float e0, float e1, float x) {
  float t = clamp((x - e0) / max(e1 - e0, 1e-6), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

// Filmic curve (ACES fit by K. Narkowicz): rich contrast, warm highlights that roll off.
vec3 filmic(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
