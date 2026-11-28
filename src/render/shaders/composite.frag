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

void main() {
  vec4 c = texture(uImage, vUv);
  if (uOpaque > 0.5) {
    fragColor = vec4(c.rgb, 1.0);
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
  fragColor = vec4(col, 1.0);
}
