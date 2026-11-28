#version 300 es
// Shows the render-in-progress image on the canvas: pixels not reached yet show the
// backdrop, and a thin scan line marks where the current pass is drawing.
precision highp float;

uniform sampler2D uImage;
uniform vec3 uBackdrop;
uniform float uSweep;      // image-space y (0 bottom, 1 top) of the scan line, < 0 hides it
uniform float uSweepGlow;  // 0..1 strength
uniform vec2 uViewSize;    // size of the viewport in device pixels
uniform float uOpaque;     // 1 = ignore alpha (resolve for PNG export)

in vec2 vUv;
out vec4 fragColor;

float hash(uvec2 q) {
  uint v = q.x * 1664525u + q.y * 1013904223u;
  v ^= v >> 16u;
  v *= 2246822519u;
  v ^= v >> 13u;
  v *= 3266489917u;
  v ^= v >> 16u;
  return float(v) * (1.0 / 4294967296.0);
}

// Triangular dither of +-1 step of 8 bits. The image is a float average of many samples, and
// the per-sample dither of the scene shader averages away with them, so without this smooth
// gradients (a glow round the moon, a clear sky) would resolve into clean 1-level bands.
vec3 dither() {
  uvec2 q = uvec2(gl_FragCoord.xy);
  return vec3(hash(q) + hash(q + uvec2(7919u, 104729u)) - 1.0) / 255.0;
}

void main() {
  vec4 c = texture(uImage, vUv);
  if (uOpaque > 0.5) {
    fragColor = vec4(c.rgb + dither(), 1.0);
    return;
  }
  // Faint dot grid on the not-yet-rendered area.
  vec2 g = fract(vUv * uViewSize / 12.0) - 0.5;
  float dotMask = 1.0 - smoothstep(0.06, 0.12, length(g));
  vec3 back = uBackdrop + dotMask * 0.025;
  vec3 col = mix(back, c.rgb, clamp(c.a, 0.0, 1.0));
  if (uSweep >= 0.0) {
    float dy = abs(vUv.y - uSweep) * uViewSize.y;
    float line = exp(-dy * 0.9) * 0.55 + exp(-dy * 0.12) * 0.12;
    col += vec3(1.0, 0.72, 0.38) * line * uSweepGlow;
  }
  fragColor = vec4(col + dither(), 1.0);
}
