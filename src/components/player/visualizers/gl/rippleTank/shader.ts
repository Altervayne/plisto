/*
 * The Ripple Tank fragment shader: two wave trains summed with the rings dropped on the beat, shown as thin crests of
 * light with the still water between them left dark. Positions are CSS pixels with a top-left origin. The words are
 * held clear by the kit's hush; the controls and any further block of words by a short list of rects.
 */

// -- Local Imports --
import { HUSH, PRELUDE } from "../shaders";

// Rects held clear beyond the kit's hush: the controls, and any blocks of words past its slots.
export const CLEAR_SLOTS = 10;

export const RIPPLE_FS = `${PRELUDE}
${HUSH}
uniform float uK;
uniform float uPh;
uniform float uLight;
uniform float uBright;
uniform float uSep;
uniform vec2 uS0;
uniform vec2 uS1;
uniform vec2 uAmp;
uniform vec4 uRing[8];
uniform vec4 uRect[${CLEAR_SLOTS}];
uniform vec4 uBox;
uniform vec3 uGround;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;

float sdBox(vec2 p, vec4 r) {
  vec2 d = abs(p - (r.xy + r.zw * 0.5)) - r.zw * 0.5;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;
  float d0 = length(p - uS0);
  float d1 = length(p - uS1);
  float a0 = uAmp.x / sqrt(1.0 + d0 / 240.0);
  float a1 = uAmp.y / sqrt(1.0 + d1 / 240.0);
  float h0 = a0 * sin(d0 * uK - uPh);
  float h1 = a1 * sin(d1 * uK - uPh);
  float ring = 0.0;
  float lit = 0.0;
  for (int i = 0; i < 8; i++) {
    vec4 r = uRing[i];
    if (r.w > 0.002) {
      float d = length(p - r.xy) - r.z;
      float w = 15.0 + r.z * 0.03;
      float e = exp(-d * d / (w * w));
      ring += r.w * e * cos(d * uK * 0.8);
      lit += r.w * exp(-d * d / (w * w * 5.0));
    }
  }
  float hn = (h0 + h1 + ring * 1.5) / (a0 + a1 + 0.001);
  float crest = pow(smoothstep(0.25, 1.0, hn), 3.0);
  float near = min(d0, d1);
  float fall = 1.0 / (1.0 + near * near / (560.0 * 560.0));
  // A dropped ring moves the crests it crosses and tints them; it adds no light of its own.
  float power = clamp((a0 + a1) * 1.6, 0.0, 1.0) * (0.3 + 0.7 * fall);
  float I = crest * power * uBright;
  // Each side of the tank takes the colour of the source it is nearer.
  vec3 col = mix(uC0, uC1, smoothstep(-1.0, 1.0, (d0 - d1) / uSep));
  col = mix(col, uC2, clamp(lit, 0.0, 1.0) * 0.75);
  float dots = exp(-d0 * d0 / 30.0) + exp(-d1 * d1 / 30.0);
  vec3 rgb;
  if (uLight > 0.5) {
    rgb = uGround * (1.0 - (1.0 - col) * clamp(I * 1.15 + dots, 0.0, 1.0));
  } else {
    rgb = uGround + col * (I * 0.9 + dots) + vec3(1.0) * pow(crest, 6.0) * 0.16 * power * uBright;
    rgb *= 1.0 - 0.25 * smoothstep(-0.2, -1.0, hn) * power;
  }
  float q = 1.0 - hushAt(gl_FragCoord.xy);
  for (int i = 0; i < ${CLEAR_SLOTS}; i++) {
    vec4 r = uRect[i];
    if (r.z > 1.0) q *= smoothstep(2.0, 40.0, sdBox(p, r));
  }
  q *= smoothstep(uBox.z + 22.0, uBox.z - 46.0, p.x) * smoothstep(uBox.x - 22.0, uBox.x + 46.0, p.x);
  q *= mix(0.22, 1.0, smoothstep(uBox.w + 30.0, uBox.w - 30.0, p.y));
  outColor = vec4(mix(uGround, rgb, q), 1.0);
}`;
