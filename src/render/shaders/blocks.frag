#version 300 es
// Spreads a low-resolution pass over the full-resolution image as big square blocks.
precision highp float;

uniform sampler2D uLow;
uniform float uBlock;   // image pixels per low-resolution pixel

out vec4 fragColor;

void main() {
  ivec2 p = ivec2(floor(gl_FragCoord.xy / uBlock));
  fragColor = texelFetch(uLow, p, 0);
}
