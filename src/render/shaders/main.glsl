// Entry point of the scene shader: one primary ray per fragment.

void main() {
  // gl_FragCoord is in rendered pixels; a rendered pixel covers uPixelScale² image pixels.
  vec2 pix = (floor(gl_FragCoord.xy) + uJitter) * uPixelScale;
  vec2 ndc = pix / uImageSize * 2.0 - 1.0;
  float aspect = uImageSize.x / uImageSize.y;
  // The fov is vertical at every aspect. uTanHalfFov is already widened by the frame fit's
  // fovScale in the live preview (1 in the final render), so the 16:9 frame rect inside the
  // preview shows exactly the final image. Mirrors screenRay in src/scene/math.ts.
  float thf = uTanHalfFov;
  vec3 rd = normalize(uCamFwd + uCamRight * (ndc.x * thf * aspect) + uCamUp * (ndc.y * thf));

  float groundT;
  vec3 col = renderScene(uCamPos, rd, groundT);
  col = toSrgb(filmic(col * uExposure));

#if !FINAL
  if (uBrush.w > 0.5) {
    vec3 gp = uCamPos + rd * max(groundT, 0.0);
    float d = length((gp.xz * 0.5 + 0.5 - uBrush.xy) * HMAP_SIZE);
    float fwRaw = fwidth(d);
    float fw = max(fwRaw, 1e-3);
    float off = abs(d - uBrush.z) / fw;
    // Across a silhouette or the horizon d jumps by hundreds of texels between neighbouring
    // pixels; there fwidth is huge, off collapses to ~0 and the ring would trace every edge.
    float hit = step(0.0, groundT) * step(fwRaw, max(1.5, uBrush.z * 0.3));
    float ring = (1.0 - smoothstep(0.7, 1.7, off)) * hit;
    float glow = exp(-off * 0.22) * 0.45 * hit;
    float inside = (1.0 - smoothstep(uBrush.z - fw, uBrush.z, d)) * 0.07 * hit;
    col = mix(col, uBrushColor, clamp(ring * 0.9 + inside, 0.0, 1.0));
    col += uBrushColor * glow * 0.5;
  }
#endif

  col += (hash12(gl_FragCoord.xy + uSeed * 97.0) - 0.5) * (1.5 / 255.0);
  fragColor = vec4(col, 1.0);
}
