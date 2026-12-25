/*
 * The gilded moulding round every copy of the cover, as GLSL. Across its width, from the picture out: a gilt bead at
 * the sight edge, a stained cove, a row of gilt pearls between two fillets, and a stained outer ogee. Every part is
 * a surface with a normal, lit by one lamp fixed in the room, so a frame turning with the spiral turns under it.
 * Each feature is antialiased against the pixel, and the fine ones fade to their mean when a frame is small.
 *
 * Expects cmul, vnoise, uStain, uLeaf, uLight, uWarm and uZero.
 */
export const MOULDING = `
const vec3 LAMP = normalize(vec3(-0.5, -0.74, 0.62));
const float PEARLS = 51.0;

float seg(float t, float a, float b, float e) { return smoothstep(a - e, a + e, t) * (1.0 - smoothstep(b - e, b + e, t)); }

vec3 gilt(vec3 n, float wear, float tone) {
  float d = dot(n, LAMP);
  // Polished leaf mirrors the room: a dark floor, a sharp horizon, a bright ceiling, then the lamp itself.
  float room = 0.22 + 0.42 * smoothstep(-0.45, 0.25, d) + 0.6 * smoothstep(0.42, 0.86, d);
  float lamp = pow(max(dot(n, normalize(LAMP + vec3(0.0, 0.0, 1.0))), 0.0), 40.0);
  vec3 leaf = uLeaf * tone * (room + 0.16 * uLight);
  vec3 bole = mix(vec3(0.42, 0.2, 0.12), uStain, 0.4) * (0.35 + 0.8 * max(d, 0.0));
  return mix(leaf, bole, wear) + mix(uLeaf, vec3(1.0, 0.96, 0.88), 0.6) * lamp * (0.42 + 0.3 * uWarm) * (1.0 - wear);
}

vec3 stained(vec3 n, float figure) {
  float d = dot(n, LAMP);
  float lamp = pow(max(dot(n, normalize(LAMP + vec3(0.0, 0.0, 1.0))), 0.0), 22.0);
  vec3 wood = uStain * mix(1.0, 1.5, uLight) * (0.42 + 1.25 * max(d, 0.0)) * figure;
  return wood + mix(uStain, vec3(1.0), 0.55) * lamp * 0.24;
}

// One side of the moulding: t across it, s along it, both in frame widths; out2 is its outward direction on screen.
vec3 mouldingSide(float t, float s, float reach, vec2 out2, float e) {
  vec2 along2 = vec2(-out2.y, out2.x);
  float fine = 1.0 - smoothstep(0.004, 0.02, e);
  float seen = 1.0 - smoothstep(0.05, 0.14, e);
  // The lateral lean of the surface, per part.
  float bead = clamp((t - 0.06) / 0.06, -0.97, 0.97);
  float cove = -0.78 * smoothstep(0.14, 0.5, t) + 0.2;
  float ogee = mix(-0.35, 0.97, smoothstep(0.79, 1.0, t));
  float grainy = mix(1.0, 0.72 + 0.4 * vnoise(vec2(s * 1.1, t * 46.0)) + 0.16 * vnoise(vec2(s * 3.0, t * 150.0)), fine);
  float rub = vnoise(vec2(s * 2.3, t * 9.0)) * 0.6 + vnoise(vec2(s * 9.0, t * 31.0)) * 0.4;
  float wear = fine * 0.8 * smoothstep(0.7, 0.8, rub);
  // Leaf goes on in squares: each has its own tone and a hairline lap.
  float sheet = s / 1.7;
  float tone = 1.0 + fine * (0.14 * (hash21(vec2(floor(sheet), 3.0)) - 0.5) - 0.2 * (1.0 - smoothstep(0.0, 0.006 + e, abs(fract(sheet + 0.5) - 0.5))));

  vec3 nb = vec3(out2 * bead, sqrt(1.0 - bead * bead));
  vec3 nc = vec3(out2 * cove, sqrt(1.0 - cove * cove));
  vec3 no = vec3(out2 * ogee, sqrt(1.0 - ogee * ogee));
  vec3 nf = normalize(vec3(out2 * -0.25, 1.0));

  vec3 col = stained(nc, grainy);
  col = mix(col, stained(no, grainy), smoothstep(0.79 - e, 0.79 + e, t));
  col = mix(col, gilt(nb, wear, tone), 1.0 - smoothstep(0.12 - e, 0.12 + e, t));

  // The pearl channel: a dark bed, a fillet each side, and a corner pearl shared by both sides.
  col = mix(col, uStain * 0.3, seg(t, 0.52, 0.79, e));
  float fillets = seg(t, 0.505, 0.54, e) + seg(t, 0.77, 0.805, e);
  col = mix(col, gilt(nf, wear * 0.6, tone * 1.05), min(fillets, 1.0));
  float step_ = 2.0 * reach / PEARLS;
  float ds = s - (floor((s + reach) / step_ + 0.5) * step_ - reach);
  float R = 0.108;
  vec2 q = vec2(t - 0.655, ds) / R;
  float r = length(q);
  vec2 qc = q * min(1.0, 0.98 / max(r, 1e-4));
  vec3 np = vec3(out2 * qc.x + along2 * qc.y, sqrt(max(1.0 - dot(qc, qc), 0.0)));
  float edge = e / R;
  vec3 pearl = gilt(np, wear * 0.5, 1.08);
  vec3 row = gilt(vec3(out2 * clamp(q.x, -0.9, 0.9), sqrt(1.0 - min(q.x * q.x, 0.81))), 0.0, 0.8);
  col = mix(col, mix(row, pearl, seen), mix(seg(t, 0.56, 0.75, e), 1.0 - smoothstep(1.0 - edge, 1.0 + edge, r), seen));

  // Quirks: the shadowed joints between the parts.
  float quirk = max(1.0 - smoothstep(0.0, 0.022 + e, abs(t - 0.13)), 1.0 - smoothstep(0.0, 0.016 + e, abs(t - 0.5)));
  return col * (1.0 - 0.7 * quirk * seen);
}

// The moulding at h, from the inner copy's centre, round a half size a, w wide. turn maps picture directions back to
// the screen, unit is one device pixel in picture units.
vec3 moulding(vec2 h, float a, float w, vec2 turn, float unit) {
  vec2 g = abs(h);
  float e = 0.6 * unit / w;
  float reach = (a + 0.655 * w) / w;
  float k = clamp((g.x - g.y) / unit + 0.5, 0.0, 1.0);
  vec3 col = vec3(0.0);
  for (int i = 0; i < 2 + uZero; i++) {
    float share = i == 0 ? k : 1.0 - k;
    if (share <= 0.0) continue;
    float across = clamp(((i == 0 ? g.x : g.y) - a) / w, 0.0, 1.0);
    vec2 out2 = cmul(i == 0 ? vec2(sign(h.x), 0.0) : vec2(0.0, sign(h.y)), turn);
    col += share * mouldingSide(across, (i == 0 ? h.y : h.x) / w, reach, out2, e);
  }
  // The mitre: a hairline joint, open a little in the wood.
  float mitre = 1.0 - smoothstep(0.0, 0.012 * w + 0.7 * unit, abs(g.x - g.y));
  return col * (1.0 - 0.6 * mitre * (1.0 - smoothstep(0.02, 0.1, e)));
}
`;
