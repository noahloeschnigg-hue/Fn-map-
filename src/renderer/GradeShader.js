import { Vector2, Vector3 } from 'three';

// Final display-space grading shader for VESPERA.
// Runs AFTER OutputPass (input is tone-mapped + sRGB encoded), so all grading
// operations below behave like a colorist's tools in display space.
//   chromatic aberration -> white balance/tint -> lift/gamma/gain -> split toning
//   -> contrast (s-curve around mid grey) -> saturation (+ vibrance)
//   -> damage/flash overlay -> vignette -> letterbox -> film grain (also dithers banding)
export const GradeShader = {
  name: 'VesperaGradeShader',
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new Vector2(1, 1) },
    uTime: { value: 0 },
    uSaturation: { value: 1.0 },
    uVibrance: { value: 0.0 },
    uContrast: { value: 1.0 },
    uTint: { value: new Vector3(1, 1, 1) },
    uLift: { value: new Vector3(0, 0, 0) },
    uGamma: { value: new Vector3(1, 1, 1) },
    uGain: { value: new Vector3(1, 1, 1) },
    uShadowTint: { value: new Vector3(0, 0, 0) },
    uHighlightTint: { value: new Vector3(0, 0, 0) },
    uVignette: { value: 0.3 },
    uVignetteSoftness: { value: 0.55 },
    uVignetteColor: { value: new Vector3(0, 0, 0) },
    uGrain: { value: 0.03 },
    uChromatic: { value: 1.0 },
    uFlashColor: { value: new Vector3(1, 0, 0) },
    uFlash: { value: 0.0 },
    uLetterbox: { value: 0.0 },
    uFade: { value: 0.0 },
    uFadeColor: { value: new Vector3(0, 0, 0) },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime;
    uniform float uSaturation, uVibrance, uContrast;
    uniform vec3 uTint, uLift, uGamma, uGain, uShadowTint, uHighlightTint;
    uniform float uVignette, uVignetteSoftness;
    uniform vec3 uVignetteColor;
    uniform float uGrain, uChromatic;
    uniform vec3 uFlashColor;
    uniform float uFlash, uLetterbox, uFade;
    uniform vec3 uFadeColor;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

    void main() {
      vec2 d = vUv - 0.5;
      float aspect = uResolution.x / max(uResolution.y, 1.0);
      vec2 da = vec2(d.x * aspect, d.y);
      float r = length(da);

      // Chromatic aberration: radial, grows towards the edges (uChromatic = px at corners).
      vec3 col;
      if (uChromatic > 0.001) {
        vec2 off = d * (uChromatic / uResolution.x) * 2.0 * r;
        col.r = texture2D(tDiffuse, vUv - off).r;
        col.g = texture2D(tDiffuse, vUv).g;
        col.b = texture2D(tDiffuse, vUv + off).b;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      // White balance / tint
      col *= uTint;

      // Lift / gamma / gain (ASC-CDL-like, display space)
      col = col * uGain + uLift * (1.0 - col);
      col = pow(max(col, 0.0), 1.0 / max(uGamma, vec3(0.01)));

      // Split toning: add colour to shadows / highlights by luminance
      float l = luma(col);
      col += uShadowTint * (1.0 - smoothstep(0.0, 0.5, l)) + uHighlightTint * smoothstep(0.45, 1.0, l);

      // Contrast around mid grey with soft s-curve feel
      col = (col - 0.5) * uContrast + 0.5;

      // Saturation + vibrance (boosts muted colours more than saturated ones)
      l = luma(col);
      float mx = max(col.r, max(col.g, col.b));
      float mn = min(col.r, min(col.g, col.b));
      float sat = mx - mn;
      float s = uSaturation * (1.0 + uVibrance * (1.0 - sat));
      col = mix(vec3(l), col, s);

      // Flash overlay (damage, pickups) — strongest at the edges
      float edge = smoothstep(0.2, 0.85, r);
      col = mix(col, uFlashColor, clamp(uFlash * (0.25 + 0.75 * edge), 0.0, 1.0));

      // Vignette
      float v = 1.0 - smoothstep(0.8 - max(uVignetteSoftness, 0.01) * 1.2, 0.8, r * (1.0 + uVignette * 0.6));
      col = mix(uVignetteColor, col, mix(1.0, v, clamp(uVignette, 0.0, 1.0)));

      // Fade (menus / transitions)
      col = mix(col, uFadeColor, clamp(uFade, 0.0, 1.0));

      // Letterbox (cinematic bars)
      if (uLetterbox > 0.0) {
        float bar = uLetterbox * 0.12;
        float m = smoothstep(bar, bar + 0.002, vUv.y) * smoothstep(bar, bar + 0.002, 1.0 - vUv.y);
        col *= m;
      }

      // Film grain: luminance-weighted (stronger in mid tones), animated. Also dithers banding.
      vec2 px = vUv * uResolution;
      float n = hash12(px + fract(uTime * 7.31) * 517.0) - 0.5;
      n += (hash12(px * 0.5 + fract(uTime * 3.17) * 211.0) - 0.5) * 0.5;
      l = luma(col);
      float gw = uGrain * (0.35 + 0.65 * (1.0 - abs(l - 0.45) * 1.6));
      col += n * gw + (hash12(px + 0.37) - 0.5) / 255.0;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }`,
};
