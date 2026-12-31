/** Fragment shaders for the post chain. Each runs once per player view. */
export const QUAD = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const COMMON = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tDepth;
uniform mat4 invProj;
float rawDepth(vec2 uv) { return textureLod(tDepth, uv, 0.0).r; }
vec3 viewPos(vec2 uv, float d) { vec4 v = invProj * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
// Picks the flatter of two neighbours, but never one that lies off the screen.
bool after(float next, float before, float at, float gap) { return at - gap < 0.0 || (at + gap < 1.0 && abs(next) < abs(before)); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

/** Ground-truth ambient occlusion at reduced size, with normals rebuilt from depth. */
export const GTAO = COMMON + /* glsl */ `
uniform vec2 texel;
uniform float projScale;
uniform float radius;
#define PI 3.14159265
// This pass is smaller than the depth picture, so each point is rebuilt at the centre of the depth pixel it read. Any other place tilts flat ground and speckles it.
vec3 pointAt(vec2 uv) {
  vec2 size = vec2(textureSize(tDepth, 0));
  vec2 at = (clamp(floor(uv * size), vec2(0.0), size - 1.0) + 0.5) / size;
  return viewPos(at, rawDepth(at));
}
void main() {
  float d = rawDepth(vUv);
  if (d >= 0.99999) { gl_FragColor = vec4(1.0); return; }
  vec3 p = pointAt(vUv);
  if (-p.z > 130.0) { gl_FragColor = vec4(1.0); return; }
  vec3 r = pointAt(vUv + vec2(texel.x, 0.0)) - p;
  vec3 l = p - pointAt(vUv - vec2(texel.x, 0.0));
  vec3 u = pointAt(vUv + vec2(0.0, texel.y)) - p;
  vec3 b = p - pointAt(vUv - vec2(0.0, texel.y));
  vec3 n = normalize(cross(after(r.z, l.z, vUv.x, texel.x) ? r : l, after(u.z, b.z, vUv.y, texel.y) ? u : b));
  vec3 v = normalize(-p);
  float reach = clamp(radius * projScale / -p.z, 3.0, 90.0);
  float jitter = ign(gl_FragCoord.xy);
  float jitter2 = fract(jitter * 7.13 + 0.37);
  float sum = 0.0;
  for (int s = 0; s < SLICES; s++) {
    float phi = PI * (float(s) + jitter) / float(SLICES);
    vec2 dir = vec2(cos(phi), sin(phi));
    vec3 slice = vec3(dir, 0.0);
    vec3 axis = normalize(cross(slice, v));
    vec3 ortho = slice - v * dot(slice, v);
    vec3 pn = n - axis * dot(n, axis);
    float len = max(length(pn), 1e-4);
    float gamma = sign(dot(ortho, pn)) * acos(clamp(dot(pn, v) / len, -1.0, 1.0));
    float h[2];
    for (int side = 0; side < 2; side++) {
      float sgn = side == 0 ? -1.0 : 1.0;
      float best = cos(gamma + sgn * PI * 0.5);
      for (int i = 0; i < STEPS; i++) {
        float t = (float(i) + jitter2) / float(STEPS);
        vec2 at = vUv + sgn * dir * max(1.0, t * t * reach) * texel;
        if (at != clamp(at, 0.0, 1.0)) break;
        vec3 q = pointAt(at) - p;
        float dist = length(q);
        float fall = clamp(1.0 - dist * dist / (radius * radius), 0.0, 1.0);
        best = max(best, mix(-1.0, dot(q / max(dist, 1e-4), v), fall));
      }
      h[side] = sgn * acos(clamp(best, -1.0, 1.0));
    }
    float a0 = gamma + max(h[0] - gamma, -PI * 0.5);
    float a1 = gamma + min(h[1] - gamma, PI * 0.5);
    float c = cos(gamma), k = sin(gamma);
    sum += len * 0.25 * ((c + 2.0 * a0 * k - cos(2.0 * a0 - gamma)) + (c + 2.0 * a1 * k - cos(2.0 * a1 - gamma)));
  }
  // Fades out with distance, so no line shows where it ends.
  gl_FragColor = vec4(mix(clamp(sum / float(SLICES), 0.0, 1.0), 1.0, smoothstep(60.0, 130.0, -p.z)));
}`;

/** Multiplies the scene by AO, smoothing the half-size result without crossing depth edges. */
export const APPLY_AO = COMMON + /* glsl */ `
uniform sampler2D tColour;
uniform sampler2D tAo;
uniform vec2 aoTexel;
uniform float strength;
void main() {
  vec4 colour = texture2D(tColour, vUv);
  float d = rawDepth(vUv);
  // Depth changes evenly across a flat surface, so its slope tells what a neighbour on the same surface should read. Ground seen at a low angle then blurs as well as a wall does.
  vec2 px = 1.0 / vec2(textureSize(tDepth, 0));
  float r = rawDepth(vUv + vec2(px.x, 0.0)) - d, l = d - rawDepth(vUv - vec2(px.x, 0.0));
  float u = rawDepth(vUv + vec2(0.0, px.y)) - d, b = d - rawDepth(vUv - vec2(0.0, px.y));
  vec2 slope = vec2(after(r, l, vUv.x, px.x) ? r : l, after(u, b, vUv.y, px.y) ? u : b) / px;
  float z = viewPos(vUv, d).z;
  float sum = 0.0, weight = 0.0;
  for (int x = -1; x <= 2; x++) for (int y = -1; y <= 2; y++) {
    vec2 at = vUv + (vec2(x, y) - 0.5) * aoTexel;
    float level = viewPos(at, min(d + dot(slope, at - vUv), 0.999999)).z;
    float w = exp(-abs(viewPos(at, rawDepth(at)).z - level) * 6.0 / (1.0 - z * 0.08)) + 1e-4;
    sum += texture2D(tAo, at).r * w;
    weight += w;
  }
  float ao = d >= 0.99999 ? 1.0 : pow(sum / weight, 1.5);
  // Light sources are not darkened by their surroundings.
  ao = mix(ao, 1.0, smoothstep(1.2, 4.0, max(colour.r, max(colour.g, colour.b))));
  gl_FragColor = vec4(colour.rgb * mix(1.0, ao, strength), 1.0);
}`;

/** Ray-marched height fog, sun shafts through the cascaded shadow map, and headlight beams. */
export const VOLUMETRIC = COMMON + /* glsl */ `
uniform mat4 invView;
uniform highp sampler3D tNoise;
uniform sampler2DShadow tShadow;
uniform mat4 shadowMatrix[2];
uniform vec4 cascade[2];
uniform float shadowOn;
uniform vec3 sunDir;
uniform vec3 sunColour;
uniform vec3 fogColour;
uniform float density;
uniform float falloff;
uniform float baseY;
uniform float time;
uniform vec3 wind;
uniform vec3 beamPos[BEAMS];
uniform vec3 beamDir[BEAMS];
uniform vec3 beamColour[BEAMS];
const float REACH = 170.0;
float lit(vec3 p, float depth) {
  if (shadowOn < 0.5) return 1.0;
  int i = depth < cascade[0].y ? 0 : 1;
  if (depth > cascade[1].y) return 1.0;
  vec4 c = shadowMatrix[i] * vec4(p, 1.0);
  return textureLod(tShadow, c.xyz / c.w, 0.0);
}
void main() {
  float d = rawDepth(vUv);
  vec3 vp = viewPos(vUv, d);
  vec3 eye = invView[3].xyz;
  vec3 world = (invView * vec4(vp, 1.0)).xyz;
  vec3 ray = world - eye;
  float full = length(ray);
  ray /= full;
  float zPer = -vp.z / full;
  float end = min(full, REACH);
  float jitter = ign(gl_FragCoord.xy);
  vec3 sum = vec3(0.0);
  float through = 1.0;
  float cosSun = dot(ray, sunDir);
  // Forward scattering makes the glow gather around the sun.
  float phase = 0.25 + 0.75 * pow(max(0.0, 1.0 + 0.36 - 1.2 * cosSun), -1.5) * 0.64;
  float prev = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float k = (float(i) + jitter) / float(STEPS);
    float t = end * k * k; // more samples close to the camera
    float next = end * pow((float(i) + 1.0) / float(STEPS), 2.0);
    float size = next - prev;
    prev = next;
    vec3 p = eye + ray * t;
    float n = textureLod(tNoise, p * vec3(0.021, 0.05, 0.021) + wind * time, 0.0).r * 0.7 + textureLod(tNoise, p * 0.071 - wind * time * 1.7, 0.0).r * 0.3;
    float rho = density * exp(-max(0.0, p.y - baseY) * falloff) * (0.25 + 1.5 * n);
    vec3 light = fogColour + sunColour * phase * lit(p, t * zPer);
    for (int b = 0; b < BEAMS; b++) {
      vec3 q = p - beamPos[b];
      float dist = length(q);
      float cone = smoothstep(0.9, 0.99, dot(q / max(dist, 0.01), beamDir[b]));
      light += beamColour[b] * cone / (1.0 + dist * dist * 0.02) * smoothstep(0.0, 1.0, dist);
    }
    float step = exp(-rho * size);
    sum += through * (1.0 - step) * light;
    through *= step;
  }
  // Past the march, the rest of the way is solved in one go. Sky already has its own haze.
  if (full > REACH && d < 0.99999) {
    float y0 = eye.y + ray.y * REACH - baseY;
    float dy = ray.y * (full - REACH);
    float mean = abs(dy) > 0.01 ? (exp(-max(0.0, y0) * falloff) - exp(-max(0.0, y0 + dy) * falloff)) / (dy * falloff) : exp(-max(0.0, y0) * falloff);
    float step = exp(-density * max(0.0, mean) * (full - REACH));
    sum += through * (1.0 - step) * (fogColour + sunColour * phase * 0.8);
    through *= step;
  }
  gl_FragColor = vec4(sum, through);
}`;

/** Adds the fog, then blurs along each pixel's true screen motion. */
export const MOTION = COMMON + /* glsl */ `
uniform sampler2D tColour;
uniform sampler2D tFog;
uniform vec2 fogTexel;
uniform vec2 texel;
uniform mat4 invViewProj;
uniform mat4 prevViewProj;
uniform mat4 boxInverse[BOXES];
uniform mat4 boxPrev[BOXES];
uniform vec3 boxHalf;
uniform float shutter;
uniform float fogOn;
vec3 fogged(vec2 uv) {
  vec3 c = textureLod(tColour, uv, 0.0).rgb;
  if (fogOn < 0.5) return c;
  // Four taps hide the ray-march jitter.
  vec4 f = (textureLod(tFog, uv + fogTexel * vec2(0.5, 1.0), 0.0) + textureLod(tFog, uv + fogTexel * vec2(-1.0, 0.5), 0.0)
    + textureLod(tFog, uv + fogTexel * vec2(-0.5, -1.0), 0.0) + textureLod(tFog, uv + fogTexel * vec2(1.0, -0.5), 0.0)) * 0.25;
  return c * f.a + f.rgb;
}
void main() {
  vec3 centre = fogged(vUv);
  if (shutter <= 0.0) { gl_FragColor = vec4(centre, 1.0); return; }
  float d = rawDepth(vUv);
  vec4 w = invViewProj * vec4(vec3(vUv, d) * 2.0 - 1.0, 1.0);
  vec3 p = w.xyz / w.w;
  vec3 was = p;
  // Cars move by themselves, so points inside a car's box follow that car.
  for (int i = 0; i < BOXES; i++) {
    vec3 q = (boxInverse[i] * vec4(p, 1.0)).xyz;
    if (all(lessThan(abs(q - vec3(0.0, boxHalf.y, 0.0)), boxHalf))) { was = (boxPrev[i] * vec4(q, 1.0)).xyz; break; }
  }
  vec4 c = prevViewProj * vec4(was, 1.0);
  vec2 v = c.w > 0.0 ? (vUv - (c.xy / c.w * 0.5 + 0.5)) * shutter : vec2(0.0);
  float len = length(v);
  if (len < texel.x * 0.75) { gl_FragColor = vec4(centre, 1.0); return; }
  v *= min(1.0, 0.045 / len);
  float z = viewPos(vUv, d).z;
  float jitter = ign(gl_FragCoord.xy) - 0.5;
  vec3 sum = centre;
  float weight = 1.0;
  for (int i = 0; i < TAPS; i++) {
    vec2 at = vUv + v * ((float(i) + 0.5 + jitter) / float(TAPS) - 0.5);
    if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) continue;
    // A sharp car in front must not smear over the road behind it.
    float dz = viewPos(at, rawDepth(at)).z - z;
    float k = dz > 1.0 - z * 0.12 ? 0.0 : 1.0;
    sum += fogged(at) * k;
    weight += k;
  }
  gl_FragColor = vec4(sum / weight, 1.0);
}`;

export const BLOOM_DOWN = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColour;
uniform vec2 texel;
uniform float threshold;
vec3 pick(vec2 uv) {
  vec3 c = min(texture2D(tColour, uv).rgb, vec3(40.0));
  if (threshold <= 0.0) return c;
  float m = max(c.r, max(c.g, c.b));
  float soft = clamp(m - threshold * 0.6, 0.0, threshold * 0.8);
  c *= max(m - threshold, soft * soft / (threshold * 1.6)) / max(m, 1e-4);
  return c / (1.0 + max(c.r, max(c.g, c.b)) * 0.12); // calms single hot pixels
}
void main() {
  vec3 c = pick(vUv) * 4.0;
  c += pick(vUv + texel) + pick(vUv - texel) + pick(vUv + vec2(texel.x, -texel.y)) + pick(vUv + vec2(-texel.x, texel.y));
  gl_FragColor = vec4(c / 8.0, 1.0);
}`;
export const BLOOM_UP = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColour;
uniform vec2 texel;
uniform float gain;
void main() {
  vec2 t = texel;
  vec3 c = texture2D(tColour, vUv + vec2(-t.x * 2.0, 0.0)).rgb + texture2D(tColour, vUv + vec2(t.x * 2.0, 0.0)).rgb
    + texture2D(tColour, vUv + vec2(0.0, t.y * 2.0)).rgb + texture2D(tColour, vUv + vec2(0.0, -t.y * 2.0)).rgb;
  c += 2.0 * (texture2D(tColour, vUv + t).rgb + texture2D(tColour, vUv - t).rgb
    + texture2D(tColour, vUv + vec2(t.x, -t.y)).rgb + texture2D(tColour, vUv + vec2(-t.x, t.y)).rgb);
  gl_FragColor = vec4(c / 12.0 * gain, 1.0);
}`;

/** Bloom, then ACES filmic once, then the colour table. Output is display-ready. */
export const FINISH = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColour;
uniform sampler2D tBloom;
uniform highp sampler3D tLut;
uniform float bloom;
uniform float exposure;
uniform float grade;
vec3 aces(vec3 c) {
  const mat3 inM = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 outM = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  c = inM * c;
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
  return clamp(outM * c, 0.0, 1.0);
}
void main() {
  vec3 c = texture2D(tColour, vUv).rgb + texture2D(tBloom, vUv).rgb * bloom;
  c = aces(c * exposure / 0.6);
  c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  c = mix(c, texture(tLut, c * (31.0 / 32.0) + 0.5 / 32.0).rgb, grade);
  vec2 q = vUv - 0.5;
  c *= 1.0 - dot(q, q) * 0.38;
  // Half a level of noise removes banding in the sky.
  c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  gl_FragColor = vec4(c, 1.0);
}`;

export const FXAA = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColour;
uniform vec2 texel;
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec2 uv = vUv;
  vec3 m = texture2D(tColour, uv).rgb;
  float nw = luma(texture2D(tColour, uv + vec2(-1.0, -1.0) * texel).rgb);
  float ne = luma(texture2D(tColour, uv + vec2(1.0, -1.0) * texel).rgb);
  float sw = luma(texture2D(tColour, uv + vec2(-1.0, 1.0) * texel).rgb);
  float se = luma(texture2D(tColour, uv + vec2(1.0, 1.0) * texel).rgb);
  float lm = luma(m);
  float lo = min(lm, min(min(nw, ne), min(sw, se)));
  float hi = max(lm, max(max(nw, ne), max(sw, se)));
  if (hi - lo < max(0.03, hi * 0.08)) { gl_FragColor = vec4(m, 1.0); return; }
  vec2 dir = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
  float reduce = max((nw + ne + sw + se) * 0.03125, 0.0078125);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), -8.0, 8.0) * texel;
  vec3 a = 0.5 * (texture2D(tColour, uv - dir / 6.0).rgb + texture2D(tColour, uv + dir / 6.0).rgb);
  vec3 b = a * 0.5 + 0.25 * (texture2D(tColour, uv - dir * 0.5).rgb + texture2D(tColour, uv + dir * 0.5).rgb);
  float lb = luma(b);
  gl_FragColor = vec4(lb < lo || lb > hi ? a : b, 1.0);
}`;
