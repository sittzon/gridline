// The part of the depth buffer, its nearest, that the weapon in hand and the arms have to themselves (renderer.weaponDepth)
export const VM_DEPTH = 0.05;
export const PAD_CELL = 1.25;   // m a square of the depot pads' index (renderer.padIndex)
// GLSL sources. All world shaders share COMMON (lighting, shadows, fog, sky, weather).
import { CLOUD_TILE, CLOUD_LOW, CLOUD_SPAN } from './cloudmap.js';
export const NOISE = /* glsl */ `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p3){ p3 = fract(p3 * .1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
// hash12 of a cell's four corners (i, +x, +y, +xy) at once, the same values: hash12's p3 is (a, b, a), so its dot is
// a(b + k) + b(a + k) + a(a + k). Direct3D's compiler (ANGLE on Windows) inlines every vnoise - BOX_FS has ~200 -
// and works in vec4s: four scalar hash12s were ~3x the instructions, and the bulk of BOX_FS's 30 s first compile there.
#ifdef NOISE_T   // the same from a table of 256 x 256 cells (renderer.noiseTex), over again past them: for a shader that is nearly all noise (the clouds', a third less)
uniform highp sampler2D uNoiseT;
vec4 hash12x4(vec2 i){ return texelFetch(uNoiseT, ivec2(i) & 255, 0); }
#else
vec4 hash12x4(vec2 i){
  vec4 a = fract((i.x + vec4(0, 1, 0, 1)) * .1031), b = fract((i.y + vec4(0, 0, 1, 1)) * .1031);
  vec4 d = a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33);
  a += d; return fract((a + (b + d)) * a); }   // (hash12's order: a + (b + d), not (a + b) + d: fract magnifies the last bit)
#endif
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f); vec4 h = hash12x4(i);
  return mix(mix(h.x, h.y, u.x), mix(h.z, h.w, u.x), u.y); }
// value noise and its gradient (d/dp.x, d/dp.y) from the same four hashes
vec3 vnoiseD(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f), du = 6.*f*(1.-f);
  vec4 h = hash12x4(i); float a = h.x, b = h.y, c = h.z, d = h.w;
  return vec3(a + (b-a)*u.x + (c-a)*u.y + (a-b-c+d)*u.x*u.y, du * vec2(b-a + (a-b-c+d)*u.y, c-a + (a-b-c+d)*u.x)); }
float fbm2(vec2 p){ float s = 0., a = .5; for(int i = 0; i < 4; i++){ s += a * vnoise(p); p = p * 2.03 + 17.1; a *= .5; } return s / .9375; }
`;

// the cloud shadow's body (cloudShadow in COMMON)
const CLOUD_SHADOW = /* glsl */ `  float k = smoothstep(0.05, 0.3, uCloud) * (1.0 - smoothstep(0.72, 0.95, uCloud)) * (1.0 - uNight);
  if (k <= 0.0 || uSunDir.y <= 0.02) return 1.0;
  vec2 p = wp.xz + uSunDir.xz / uSunDir.y * (600.0 - wp.y);
  p -= uDrift.xy * 2.0 + uDrift.zw * 1.2;
  float cl = textureLod(uCloudT, p * ${(1 / CLOUD_TILE).toExponential(8)}, 0.0).r * ${CLOUD_SPAN} + ${CLOUD_LOW};   // (cloudmap.js)
  float thr = mix(0.66, 0.36, uCloud);
  return 1.0 - smoothstep(thr, thr + 0.16, cl) * 0.72 * k;
}
`;

const FOOTPRINT_GLSL = /* glsl */ `
// Spot lights have no shadow maps; instead the buildings their beam meets block them. A point is dark to the light
// when the line from the lamp to it (seen from above) crosses the building's footprint, shrunk a little so the wall
// facing the lamp stays lit, and the point is below the roof line.
float footprintBlocks(vec3 L, vec3 P, vec4 b, float top){
  if (b.x > b.z || P.y > top - 0.05) return 1.0;
  b += vec4(0.06, 0.06, -0.06, -0.06);
  vec2 a = L.xz, d = P.xz - L.xz;
  vec2 inv = 1.0 / (abs(d) + 1e-5) * sign(d + 1e-7);
  vec2 t0 = (b.xy - a) * inv, t1 = (b.zw - a) * inv;
  vec2 tn = min(t0, t1), tf = max(t0, t1);
  float te = max(tn.x, tn.y), tx = min(tf.x, tf.y);
  return (te <= tx && tx > 0.0 && te < 1.0) ? 0.0 : 1.0;
}
`;
export const COMMON = /* glsl */ `
uniform vec3 uSunDir;      // main directional light (sun by day, moon by night)
uniform vec3 uSunColor;
uniform vec3 uSkyZen, uSkyHor, uSunGlow, uAmbSky, uAmbGnd, uFlashAmb;
uniform vec3 uCelestial;   // actual sun direction (for sky glow)
uniform vec3 uCamPos;
uniform float uTime;
uniform float uNight, uCloud, uWet, uRain;
#ifdef LAND   // made for one kind of land (renderer.landPrograms): what it hasn't got isn't in the shader at all
const float uSnow = L_SNOW, uSnowLine = L_SNOWLINE, uSand = L_SAND, uRocky = L_ROCKY;
#else
uniform float uSnow;       // the biome's snow cover (0 none .. 1 deep winter): ground, roofs, crowns, ledges
uniform float uSnowLine;   // summer: the height (m) above which the peaks keep their snow (0: none)
uniform float uSand;       // the biome's sand (0 none .. 1 desert): drifted over the flat ground, on ledges and in the corners
uniform float uRocky;      // 1: a coast (map.coast) - its shore rock ledges and shingle, not sand
#endif
uniform vec4 uWind;        // dir.x, dir.z, speed, gust phase
uniform vec4 uDrift;       // wind travel so far, integrated each frame from the eased wind: xy = dir * t, zw = dir * speed * t
                           // (never wind * uTime: every change of wind would jump everything it moves)
uniform highp sampler2DShadow uShadow;
uniform mat4 uShadowMat;
uniform highp sampler2DShadow uShadowPrev;   // the map before the last re-cast (the sun moved on), fading out
uniform mat4 uShadowMatPrev;
uniform float uShadowFade;                   // 1: the current map alone; below, it is still fading in over the previous one
uniform float uShadowTexel;
uniform float uShadowSoft;                   // 1: a 4x4 PCF kernel (smoother edges) instead of 3x3
uniform vec4 uLightPos[12];
uniform vec4 uLightCol[12];
uniform vec4 uLightDir[12]; // spot direction + cos cutoff (w < -1.5 => point light)
uniform vec4 uLightOcc[24];  // per light, up to two buildings in its beam: footprint x0, z0, x1, z1 (x0 > x1: none)
uniform vec2 uLightOccTop[12]; // ...and their roof heights
uniform int uNumLights;
uniform float uLampExp;   // the exposure the composite will apply (lamp light is limited as it will show)
// which lights reach where: an 8x8 grid of cells round the camera (the edge cells stand for everything past them), each
// a bit mask of the lights whose reach touches it, so a pixel visits only its cell's lights (most pixels: none).
// Looping over every slot was the dearest part of the night - more than the lighting itself
uniform highp uvec4 uLightGrid[16];   // cell (x, z) = component (z * 8 + x) & 3 of entry (z * 8 + x) >> 2
uniform vec3 uLightGridO;             // the grid's corner x, z, and 1 / cell size
uniform float uFogDensity;
uniform float uUnder;      // 1 when the camera is below the water surface
const float WATER_Y = 0.0;
${NOISE}
// the cloud dome's texture layout: azimuth round the centre, elevation linear from the rim (horizon) to the centre
// (zenith), so a texel spans the same angle at every height and the horizon isn't squeezed
const float HALF_PI = 1.5707963;
vec2 cloudDomeUV(vec3 d){ vec2 h = d.xz; float l = length(h); return 0.5 + 0.5 * (1.0 - asin(clamp(d.y, 0.0, 1.0)) / HALF_PI) * (l > 1e-5 ? h / l : vec2(0.0)); }
vec3 cloudDomeDir(vec2 uv){ vec2 v = uv * 2.0 - 1.0; float r = length(v), e = (1.0 - r) * HALF_PI; return vec3(cos(e) * (r > 1e-5 ? v / r : vec2(0.0)), sin(e)).xzy; }
vec3 skyColor(vec3 d){
  float y = max(d.y, 0.0);
  vec3 c = mix(uSkyHor, uSkyZen, pow(y, 0.5));
  float sd = max(dot(d, uCelestial), 0.0);
  c += uSunGlow * (pow(sd, 6.0) * 0.45 + pow(sd, 48.0) * 0.7);
  if (d.y < 0.0) c = mix(c, uAmbGnd * 1.4, clamp(-d.y * 5.0, 0.0, 1.0));
  return c + uFlashAmb * 0.6;
}
// Drifting cloud shadows: a world-space cloud layer ~600 m up, projected along the sun and blown by the wind. Strongest
// under broken cloud; a clear sky has none and an overcast one has already dimmed the sun itself.
uniform highp sampler2D uCloudT;
float cloudShadow(vec3 wp){
${CLOUD_SHADOW}// (textureLod: the shadow maps have one level, so it reads what texture() would, but it isn't a gradient op - in a loop
// under a branch one is, and ANGLE on Direct3D then flattens every branch round it, in every shader that calls this:
// both kernels of both maps paid for per pixel, and BOX_FS's compile went to 23-35 s)
float shadowTap(highp sampler2DShadow S, mat4 M, vec3 wp, vec3 n){
  vec4 sc = M * vec4(wp + n * 0.12, 1.0);
  vec3 p = sc.xyz;
  if (p.x <= 0.0 || p.x >= 1.0 || p.y <= 0.0 || p.y >= 1.0 || p.z >= 1.0) return 1.0;
  float s = 0.0;
  float spread = 1.2 + uCloud * 2.5;
#if defined(T_LITE) || defined(WOOD)   // (the simple ground, a detailed wood's leaves: four looks, each the mean of four texels, over about the same width)
  for (int k = 0; k < 4; k++) s += textureLod(S, vec3(p.xy + (vec2(k & 1, k >> 1) - 0.5) * (uShadowTexel * spread * 1.6), p.z - 0.0006), 0.0);
  s *= 0.25;
#else
  if (uShadowSoft > 0.5) {
    for (int x = 0; x < 4; x++) for (int y = 0; y < 4; y++)
      s += textureLod(S, vec3(p.xy + (vec2(x, y) - 1.5) * (uShadowTexel * spread * 0.75), p.z - 0.0006), 0.0);
    s /= 16.0;
  } else {
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++)
      s += textureLod(S, vec3(p.xy + vec2(x, y) * uShadowTexel * spread, p.z - 0.0006), 0.0);
    s /= 9.0;
  }
#endif
  vec2 e = abs(p.xy - 0.5) * 2.0;
  return mix(s, 1.0, smoothstep(0.85, 1.0, max(e.x, e.y)));
}
float shadowMapAt(vec3 wp, vec3 n){
  float s = shadowTap(uShadow, uShadowMat, wp, n);
  if (uShadowFade < 1.0) s = mix(shadowTap(uShadowPrev, uShadowMatPrev, wp, n), s, smoothstep(0.0, 1.0, uShadowFade));   // a re-cast blending in, not popping
  return s;
}
float shadowAt(vec3 wp, vec3 n){ float s = shadowMapAt(wp, n); return s > 0.0 ? s * cloudShadow(wp) : 0.0; }   // (in the shade already: no cloud to look for)
${FOOTPRINT_GLSL}vec3 pointLights(vec3 albedo, vec3 n, vec3 wp){
  vec3 acc = vec3(0);
  if (uNumLights == 0) return acc;
  ivec2 gc = clamp(ivec2(floor((wp.xz - uLightGridO.xy) * uLightGridO.z)), ivec2(0), ivec2(7));
  int gk = gc.y * 8 + gc.x;
  uvec4 g4 = uLightGrid[gk >> 2]; int gq = gk & 3;
  uint m = gq < 2 ? (gq == 0 ? g4.x : g4.y) : (gq == 2 ? g4.z : g4.w);   // (selects: a vector indexed by a varying is lowered to a switch)
  if (uLightGridO.z <= 0.0) m = (1u << uint(uNumLights)) - 1u;   // (no grid: every light)
  if (m == 0u) return acc;
  for (int k = 0; k < 12; k++){
    if (m == 0u) break;
    int i = (floatBitsToInt(float(m & (~m + 1u))) >> 23) - 127; m &= m - 1u;   // (straight from one light of the cell's to the next: the lowest bit's number, out of a float's exponent)
    vec3 L = uLightPos[i].xyz - wp; float d2 = dot(L, L), r = uLightPos[i].w;
    if (d2 >= r * r) continue;
    float d = sqrt(d2);
    vec3 l = L / max(d, 1e-3);
    float att = clamp(1.0 - d / r, 0.0, 1.0); att *= att;
    vec4 sd = uLightDir[i];
    if (sd.w > -1.5) {
      att *= smoothstep(sd.w, sd.w + 0.1, dot(-l, sd.xyz));
      if (att > 0.0) att *= footprintBlocks(uLightPos[i].xyz, wp, uLightOcc[i * 2], uLightOccTop[i].x) * footprintBlocks(uLightPos[i].xyz, wp, uLightOcc[i * 2 + 1], uLightOccTop[i].y);
    }
    acc += uLightCol[i].rgb * att * (0.3 + 0.7 * max(dot(n, l), 0.0));
  }
  // Lamp light is limited as it will show on screen: the night's exposure (2.7, there to lift the moonlight) multiplied
  // it too, so a street lamp a few metres off, and lamps overlapping, burnt walls and ground to a washed-out white
  // through the tone curve. Below LAMP_KNEE (after exposure) the sum is as it was; above it it eases toward LAMP_CAP,
  // keeping its hue, so the pool of light keeps its falloff instead of a flat white plateau.
  const float LAMP_KNEE = 0.55, LAMP_CAP = 1.3;
  float ex = max(uLampExp, 0.1), pk = max(acc.r, max(acc.g, acc.b)) * ex;
  if (pk > LAMP_KNEE) { float o = pk - LAMP_KNEE; acc *= (LAMP_KNEE + o / (1.0 + o / (LAMP_CAP - LAMP_KNEE))) / pk; }
  return albedo * acc;
}
// sunlight focused by the moving water surface onto whatever is below it
// (3e: finer and thinner - they had been thick bright webs; the depth they're seen through sets how strong, sunLit)
float caustics(vec3 wp){
  vec2 p = wp.xz * 1.5 + uDrift.xy * 0.15; float t = uTime * 0.7;
  float a = vnoise(p + vec2(t, t * 0.6)), b = vnoise(p * 1.6 - vec2(t * 0.5, -t * 0.8));
  float c = vnoise(p * 2.7 + vec2(-t * 0.9, t * 0.4));
  return pow(max(0.0, 1.0 - abs(a - b) * 4.5), 9.0) + pow(max(0.0, 1.0 - abs(b - c) * 5.0), 10.0) * 0.6;
}
// shadeSh / snowLitSh take the sun's shadow (shadowAt) already looked up: a shader that lights a pixel more than
// once, or on more than one branch, looks it up once. Direct3D's compiler (ANGLE on Windows) inlines every call and
// unrolls every shadow tap, so each shadowAt in a shader is ~50 shadow samples more for it to compile: BOX_FS with
// six of them took over a minute to compile there.
// Indoors (ROOM_GLSL's roomLight sets them, in the shaders that have it): what the open air's ambient light is worth
// here, and the light the sun's patches on the floor throw back
vec3 gAmbK = vec3(1.0), gAmbAdd = vec3(0.0);
vec3 sunLit(vec3 albedo, vec3 n, vec3 wp, float spec, float gloss, float ao, float sh){   // shadeSh without the point lights
  float ndl = max(dot(n, uSunDir), 0.0);
  vec3 amb = ((mix(uAmbGnd, uAmbSky, n.y * 0.5 + 0.5) + uFlashAmb) * gAmbK + gAmbAdd) * ao;
  if (wp.y < WATER_Y + 0.02) {   // submerged: light fades with depth and is focused into caustics
    float d = max(0.0, WATER_Y - wp.y);
    float k = exp(-d * 0.45);
    sh *= k * (0.6 + 1.0 * caustics(wp) * smoothstep(0.05, 0.8, d) * exp(-d * 0.25));
    amb *= mix(vec3(0.35, 0.6, 0.55), vec3(0.8, 0.95, 0.9), k);
  }
  vec3 col = albedo * (amb + uSunColor * ndl * sh);
  vec3 v = normalize(uCamPos - wp); vec3 h = normalize(v + uSunDir);
  col += uSunColor * pow(max(dot(n, h), 0.0), gloss) * spec * sh * ndl;
  return col;
}
vec3 shadeSh(vec3 albedo, vec3 n, vec3 wp, float spec, float gloss, float ao, float sh){ return sunLit(albedo, n, wp, spec, gloss, ao, sh) + pointLights(albedo, n, wp); }
vec3 shade(vec3 albedo, vec3 n, vec3 wp, float spec, float gloss, float ao){ return shadeSh(albedo, n, wp, spec, gloss, ao, shadowAt(wp, n)); }
// Snow is translucent and crystalline: light scattered through the pack bleeds past the terminator and turns the
// shade side sky-blue, while near the camera single crystals catch the sun as glints. lit: the shaded colour;
// amt: how much of the surface is snow; p: world xz.
vec3 snowLitSh(vec3 lit, vec3 albedo, vec3 n, vec3 wp, float amt, vec2 p, float sh){
  if (amt <= 0.01) return lit;
  float ndl = dot(n, uSunDir), sunK = clamp(ndl, 0.0, 1.0) * sh;
  float wrap = max(0.0, clamp((ndl + 0.4) / 1.4, 0.0, 1.0) * sh - sunK);
  lit += albedo * uSunColor * wrap * 0.3 * amt;                                                     // soft terminator
  lit *= mix(vec3(1.0), vec3(0.8, 0.92, 1.17), (1.0 - sunK) * amt * 0.85);                          // blue in the shade
  float camD = distance(uCamPos, wp);
  if (camD < 30.0 && sh > 0.2) {                                                                    // glints
    vec2 g = p * 46.0, id = floor(g);
    if (hash12(id + 7.3) > 0.982) {
      vec2 o = fract(g) - 0.5 - (hash22(id) - 0.5) * 0.6;
      vec3 fn = normalize(vec3((hash12(id + 1.7) - 0.5) * 1.5, 1.0, (hash12(id + 4.1) - 0.5) * 1.5));
      float glint = pow(max(dot(reflect(-uSunDir, fn), normalize(uCamPos - wp)), 0.0), 36.0);
      lit += uSunColor * glint * (1.0 - smoothstep(0.04, 0.13, length(o))) * sh * amt * 4.0 * (1.0 - smoothstep(12.0, 30.0, camD));
    }
  }
  return lit;
}
vec3 snowLit(vec3 lit, vec3 albedo, vec3 n, vec3 wp, float amt, vec2 p){ return amt <= 0.01 ? lit : snowLitSh(lit, albedo, n, wp, amt, p, shadowAt(wp, n)); }
vec3 underFogColor(){ return vec3(0.03, 0.09, 0.08) * (uAmbSky * 1.4 + uSunColor * 0.18 + uFlashAmb); }
// The mist lying in a wood (wood.js mistNow): a low round bank of it, thickest in the middle and thinning to nothing at its edge, so
// what the eye looks through is worked out without a step: along the way through the bank, 1 - r^2 summed exactly
uniform vec4 uMist;    // its middle x, z, 1 / its radius, how much a metre of it scatters (0: none here)
uniform vec4 uMistY;   // its floor, 1 / its height, the most it may hide
vec3 woodMist(vec3 col, vec3 dir, float dist){
  vec2 p = (uCamPos.xz - uMist.xy) * uMist.z, v = dir.xz * uMist.z;
  float A = max(dot(v, v), 1e-9), B = dot(p, v), C = dot(p, p) - 1.0, q = B * B - A * C;
  q = sqrt(max(q, 0.0));   // (one way through, no early returns: written into every program that has fog, and Direct3D's compiler is slow with them)
  float t0 = max((-B - q) / A, 0.0), t1 = max(min((q - B) / A, dist), t0);   // (past it, or not there yet: no way at all, nothing hidden)
  float I = (C + (B + A * t0 / 3.0) * t0) * t0 - (C + (B + A * t1 / 3.0) * t1) * t1;
  float y = max(uCamPos.y + dir.y * 0.5 * (t0 + t1) - uMistY.x, 0.0) * uMistY.y, x = I * uMist.w / (uMistY.z * (1.0 + y + y * y));   // (as high as the middle of the way; no exponentials: every pixel in the wood comes by here)
  float a = uMistY.z * x * inversesqrt(1.0 + x * x);
  float g = max(dot(dir, uSunDir), 0.0);   // (brighter toward the sun)
  vec3 mc = mix(uSkyHor, uAmbSky * 1.6, 0.5) * 0.8 + uSunColor * (0.035 + 0.2 * g * g * g * g);
  return mix(col, mc, a);
}
vec3 fog(vec3 col, vec3 wp){
  vec3 dv = wp - uCamPos; float d = length(dv);
  if (uUnder > 0.5) {            // murky river water: light is absorbed within a few metres
    float f = 1.0 - exp(-d * 0.11);
    vec3 absorb = exp(-vec3(0.45, 0.16, 0.2) * d);   // reds die first
    return mix(col * absorb, underFogColor(), clamp(f, 0.0, 1.0));
  }
  float hf = exp(-max(wp.y, 0.0) * 0.025);
  float f = 1.0 - exp(-d * uFogDensity * (0.6 + 0.8 * hf));
  vec3 fc = skyColor(normalize(vec3(dv.x, max(dv.y, 0.0) * 0.4, dv.z)));
  float fl = dot(fc, vec3(0.3, 0.55, 0.15));
  fc = mix(fc, vec3(fl) * vec3(1.0, 0.94, 0.82) * 0.82, 0.5);   // smoke & dust haze
  col = mix(col, fc, clamp(f, 0.0, 1.0));
  return uMist.w > 0.0 ? woodMist(col, dv / max(d, 1e-3), d) : col;
}
// the level editor's LOD view: the colour of the level drawn and how much of it, brightness kept (a = 0 in the game)
uniform vec4 uLodTint;
vec3 lodTintBy(vec3 c, vec4 t){ return t.a > 0.0 ? mix(c, t.rgb * (0.3 + dot(c, vec3(0.45))), t.a) : c; }
vec3 lodTint(vec3 c){ return lodTintBy(c, uLodTint); }
// wet surfaces: darker albedo, sharper/stronger highlights
void wetten(inout vec3 alb, inout float spec, inout float gloss, float amount){
  alb *= 1.0 - amount * 0.38;
  spec = mix(spec, 0.9, amount * 0.8);
  gloss = mix(gloss, 90.0, amount);
}
`;

// Daylight in the houses (public/js/roomlight.js works it out from each room's openings): roomLight(wp, n) before the
// lighting sets gAmbK / gAmbAdd (COMMON) from the light map of the building this point is in, if any. Returns the way
// the daylight comes from (xz, in the world) and how much of it there is, for the sheen a window leaves on a floor.
// Every fetch is at a given level (no gradient ops: it's called where branches differ).
const ROOM_GLSL = /* glsl */ `
uniform highp usampler2D uRoomIx;
uniform highp sampler2D uRoomTx;
uniform vec4 uRoomO;   // the map's half, index squares a metre, 1 / the light maps' rows, how much of it all (0 off)
// the house a face indoors belongs to: (its number from 1, the storey, m over that storey's floor), 0 outdoors
vec3 roomOf(vec3 wp, vec3 n){
  if (uRoomO.w <= 0.0) return vec3(0.0);
  vec3 q = wp + n * 0.2;
  ivec2 ic = ivec2(floor((q.xz + uRoomO.x) * uRoomO.y));
  if (ic.x < 0 || ic.y < 0 || float(ic.x) >= uRoomO.x * 2.0 * uRoomO.y || float(ic.y) >= uRoomO.x * 2.0 * uRoomO.y) return vec3(0.0);
  int id = int(texelFetch(uRoomIx, ic, 0).r); if (id == 0) return vec3(0.0);
  int k = (id - 1) * 4; ivec2 at = ivec2(k & 255, k >> 8);
  vec4 A = texelFetch(uRoomTx, at, 0), B = texelFetch(uRoomTx, at + ivec2(1, 0), 0), C = texelFetch(uRoomTx, at + ivec2(2, 0), 0);
  vec2 d = vec2((q.x - A.x) - A.y, (q.z - A.z) - A.w), e = abs(vec2(B.x * d.x + B.y * d.y, B.x * d.y - B.y * d.x)) - B.zw;
  float h = (q.y - C.x) - C.y;
  if (max(e.x, e.y) > 0.03 || h < -0.2 || h > C.z * 3.2) return vec3(0.0);
  float f = clamp(floor((h - 0.125) / 3.2), 0.0, C.z - 1.0);
  return vec3(float(id), f, h - f * 3.2);
}
vec3 roomLight(vec3 wp, vec3 n){
  if (uRoomO.w <= 0.0) return vec3(0.0);
  vec3 q = wp + n * 0.2;   // (off the face: into the room it looks on, not the wall it's on)
  ivec2 ic = ivec2(floor((q.xz + uRoomO.x) * uRoomO.y));
  if (ic.x < 0 || ic.y < 0 || float(ic.x) >= uRoomO.x * 2.0 * uRoomO.y || float(ic.y) >= uRoomO.x * 2.0 * uRoomO.y) return vec3(0.0);
  int id = int(texelFetch(uRoomIx, ic, 0).r);
  if (id == 0) return vec3(0.0);
  int k = (id - 1) * 4; ivec2 at = ivec2(k & 255, k >> 8);
  vec4 A = texelFetch(uRoomTx, at, 0), B = texelFetch(uRoomTx, at + ivec2(1, 0), 0), C = texelFetch(uRoomTx, at + ivec2(2, 0), 0), T = texelFetch(uRoomTx, at + ivec2(3, 0), 0);
  vec2 d = vec2((q.x - A.x) - A.y, (q.z - A.z) - A.w), l = vec2(B.x * d.x + B.y * d.y, B.x * d.y - B.y * d.x);
  vec2 e = abs(l) - B.zw;
  float h = (q.y - C.x) - C.y;
  float k1 = (1.0 - smoothstep(0.0, 0.4, max(e.x, e.y))) * step(-0.2, h) * step(h, C.z * 3.2) * uRoomO.w;   // (easing out through a window's or a door's reveal)
  if (k1 <= 0.0) return vec3(0.0);
  float f = clamp(floor((h - 0.125) / 3.2), 0.0, C.z - 1.0), hf = h - f * 3.2;
  vec2 uv = clamp(l / B.zw * 0.5 + 0.5, 0.0, 1.0) * (T.zw - 1.0) + 0.5 + T.xy, s = vec2(1.0 / 256.0, uRoomO.z);
  uv.y += f * 2.0 * T.w;
  vec4 a = mix(textureLod(uRoomTx, uv * s, 0.0), textureLod(uRoomTx, (uv + vec2(0.0, T.w)) * s, 0.0), clamp((hf - 0.3) / 1.8, 0.0, 1.0));
  vec2 w = vec2(B.x * a.y - B.y * a.z, B.y * a.y + B.x * a.z);   // the way it comes from, back in the world
  // what this face gets of it: all of it facing the window, a share edge on, little with its back to it; a floor sees
  // the window well, a ceiling only what the ground outside sends up
  float g = max(a.x * mix(0.42, n.y > 0.0 ? 0.75 : 0.3, abs(n.y)) + dot(n.xz, w) * 0.58, 0.0);
  float day = 0.6 + min(7.0 * pow(g, 0.62), 2.9);   // (the power: light thrown on from wall to wall, and an eye used to the room; the darkest corner keeps 0.6 of the open air's)
  vec3 tint = mix(vec3(1.1, 1.0, 0.86), vec3(0.98, 1.0, 1.04), clamp(g * 9.0, 0.0, 1.0));   // off the boards and plaster deep in the room; the sky's own by the window
  gAmbK = mix(vec3(1.0), day * tint, k1);
  gAmbAdd = uSunColor * vec3(1.0, 0.86, 0.66) * a.w * (0.75 - 0.35 * n.y) * k1;   // (thrown up off the floor: a ceiling gets the most of it)
  return vec3(w, a.x) * k1;
}
`;

const HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\n';
export const withHead = (src, defines = '') => HEAD + defines + src;

// ---------------- Terrain ----------------
// The ground near the camera drawn smooth (renderer.updateSmoothPatch; visual only - physics, the server and everyone
// else keep the 2.5 m grid as it is): a finer patch of mesh whose heights lean toward Catmull-Rom over the height grid
// instead of the coarse mesh's flat triangles (groundSmooth: by at most ~12 cm). Over uSmooth.w at the patch's edge it
// eases back to those triangles (and to the coarse mesh's vertex normals), where it meets the coarse mesh, which has a
// hole cut under it. The heights come from a float32 copy of the grid (uHeightF, texelFetch): the half floats of
// uHeight would leave cracks at the seam. Declared after uMapSize and uHeightRes.
export const SMOOTH_GROUND = /* glsl */ `
uniform vec4 uSmooth;   // the patch: centre x, z, half size (0: off), width of the easing at its edge
uniform highp sampler2D uHeightF;
uniform vec3 uDug[24];   // trenches and shell holes (shared/trenches.js), x, z, radius: the ground's own triangles there, what's drawn over them lies close
uniform int uDugN;
float smoothK(vec2 p){
  vec2 d = uSmooth.z - abs(p - uSmooth.xy);
  float k = uSmooth.z > 0.0 ? smoothstep(0.0, uSmooth.w, min(d.x, d.y)) : 0.0;
  for (int i = 0; i < 24; i++) { if (i >= uDugN) break; k *= smoothstep(uDug[i].z, uDug[i].z + 3.0, distance(p, uDug[i].xy)); }
  return k;
}
vec4 crW(float t){ float t2 = t * t, t3 = t2 * t; return 0.5 * vec4(-t3 + 2.0 * t2 - t, 3.0 * t3 - 5.0 * t2 + 2.0, -3.0 * t3 + 4.0 * t2 + t, t3 - t2); }
vec4 crD(float t){ float t2 = t * t; return 0.5 * vec4(-3.0 * t2 + 4.0 * t - 1.0, 9.0 * t2 - 10.0 * t, -9.0 * t2 + 8.0 * t + 1.0, 3.0 * t2 - 2.0 * t); }
vec4 hRow(ivec2 c, int dj, ivec2 hi){
  return vec4(texelFetch(uHeightF, clamp(c + ivec2(-1, dj), ivec2(0), hi), 0).r, texelFetch(uHeightF, clamp(c + ivec2(0, dj), ivec2(0), hi), 0).r,
              texelFetch(uHeightF, clamp(c + ivec2(1, dj), ivec2(0), hi), 0).r, texelFetch(uHeightF, clamp(c + ivec2(2, dj), ivec2(0), hi), 0).r);
}
// (height, dh/dx, dh/dz) at p. The height: the coarse mesh's own triangles (what physics stands on), moved toward
// Catmull-Rom by k but never more than about SMOOTH_MAX (a soft limit: a crisp cutting or bank only rounds a little,
// with no overshoot, and feet stay within a hand's breadth of the ground). The slope: the grid's central differences
// eased between samples (as the coarse mesh's vertex normals), moved toward Catmull-Rom's as the height is.
const float SMOOTH_MAX = 0.12;
vec3 groundSmooth(vec2 p, float k){
  float cell = uMapSize / uHeightRes;
  vec2 g = (p + uMapSize * 0.5) / cell, c = floor(g), f = g - c;
  ivec2 ic = ivec2(c), hi = ivec2(int(uHeightRes + 0.5));
  vec4 r0 = hRow(ic, -1, hi), r1 = hRow(ic, 0, hi), r2 = hRow(ic, 1, hi), r3 = hRow(ic, 2, hi);
  vec4 wx = crW(f.x), wz = crW(f.y), dx = crD(f.x), dz = crD(f.y);
  vec4 cw = vec4(dot(wx, r0), dot(wx, r1), dot(wx, r2), dot(wx, r3));
  vec3 cr = vec3(dot(wz, cw), dot(wz, vec4(dot(dx, r0), dot(dx, r1), dot(dx, r2), dot(dx, r3))) / cell, dot(dz, cw) / cell);
  float tri = f.x + f.y <= 1.0 ? r1.y + (r1.z - r1.y) * f.x + (r2.y - r1.y) * f.y : r2.z + (r2.y - r2.z) * (1.0 - f.x) + (r1.z - r2.z) * (1.0 - f.y);
  vec4 lx = vec4(0.0, 1.0 - f.x, f.x, 0.0);
  vec4 cd1 = vec4(0.0, r1.z - r1.x, r1.w - r1.y, 0.0), cd2 = vec4(0.0, r2.z - r2.x, r2.w - r2.y, 0.0);
  vec2 gb = vec2(mix(dot(lx, cd1), dot(lx, cd2), f.y), dot(lx, mix(r2 - r0, r3 - r1, f.y))) * (0.5 / cell);
  float dev = cr.x - tri, q = dev / SMOOTH_MAX, s = inversesqrt(1.0 + q * q);
  return vec3(tri + k * dev * s, gb + (k * s * s * s) * (cr.yz - gb));
}
`;

export const TERRAIN_VS = /* glsl */ `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
uniform mat4 uViewProj;
uniform float uMapSize, uHeightRes;
${SMOOTH_GROUND}
out vec3 vWorld; out vec3 vNormal;
void main(){
  vec3 p = aPos, n = aNormal;
  if (uSmooth.z > 0.0) {   // the smooth patch near the camera: aPos.xz is its own grid round its centre
    p.xz += uSmooth.xy;
    vec3 g = groundSmooth(p.xz, smoothK(p.xz));
    p.y = g.x; n = normalize(vec3(-g.y, 1.0, -g.z));
  }
  vWorld = p; vNormal = n; gl_Position = uViewProj * vec4(p, 1.0);
}`;

// The HD texture pack's layers (tools/textures/layers.js, in its order: each one's slice in the client's arrays)
export const HD_LAYERS = ['grass', 'leaves', 'needles', 'dirt', 'rock', 'sandstone', 'sand', 'hardpan', 'snow', 'road', 'setts', 'mud', 'soil', 'plaster', 'concrete', 'wood', 'rust', 'adobe'];
// what the terrain and box shaders share of it (renderer.bindHd binds it: the arrays on units 11 and 12)
const HD_GLSL = /* glsl */ `
uniform mediump sampler2DArray uHdA;   // albedo, sRGB
uniform mediump sampler2DArray uHdN;   // normal x, y (DirectX: +x along u, +y along v), height
uniform float uHd;                     // 0 off .. 1 on (eased in as the pack arrives)
uniform vec4 uHdL[${HD_LAYERS.length}];   // per layer: mean colour (linear), 1 / metres a repeat
${HD_LAYERS.map((n, i) => `const int HD_${n.toUpperCase()} = ${i};`).join(' ')}
vec2 gHdOa, gHdOb; float gHdF;   // anti-tiling: two offsets into the picture and the blend between them, from a slow noise
vec3 gHq;                        // the last ground tap's relief: its normal's tilt, in the world
vec3 gHp = vec3(0.0); float gHh = 0.5;   // the surface's relief and height so far, mixed as its colours are
// the offsets change every few tens of metres: one picture's repeats, shifted against each other, never line up
void hdTile(vec2 q) {
  float k = vnoise(q * 0.04) * 8.0, i = floor(k);
  gHdF = fract(k); gHdOa = sin(vec2(3.0, 7.0) * i); gHdOb = sin(vec2(3.0, 7.0) * (i + 1.0));
}
// a layer at uv (in repeats; gx, gy its derivatives - taps sit in branches, so the gradients are given): rgb its colour
// over its mean, a its height; nb its normal's x, y and height
vec4 hdTap(int L, vec2 uv, vec2 gx, vec2 gy, out vec3 nb) {
  float l = float(L);
#ifdef T_LITE
  vec3 a = textureGrad(uHdA, vec3(uv, l), gx, gy).rgb, b = textureGrad(uHdN, vec3(uv, l), gx, gy).rgb;
#else
  // two pictures only in the band where one gives way to the other; on the rest of the ground the nearer one alone (the
  // band's edges are where the blend, with the most the colours can shift it, is all one or all the other)
  vec3 a, b;
  if (gHdF < 0.3 || gHdF > 0.7) {
    vec3 at = vec3(uv + (gHdF < 0.5 ? gHdOa : gHdOb), l);
    a = textureGrad(uHdA, at, gx, gy).rgb; b = textureGrad(uHdN, at, gx, gy).rgb;
  } else {
    vec3 a1 = textureGrad(uHdA, vec3(uv + gHdOa, l), gx, gy).rgb, a2 = textureGrad(uHdA, vec3(uv + gHdOb, l), gx, gy).rgb;
    vec3 b1 = textureGrad(uHdN, vec3(uv + gHdOa, l), gx, gy).rgb, b2 = textureGrad(uHdN, vec3(uv + gHdOb, l), gx, gy).rgb;
    float t = smoothstep(0.35, 0.65, gHdF - clamp(0.1 * dot(a1 - a2, vec3(1.0)), -0.05, 0.05));
    a = mix(a1, a2, t); b = mix(b1, b2, t);
  }
#endif
  nb = vec3(b.xy * 2.0 - 1.0, b.z);
  return vec4(a / max(uHdL[L].rgb, vec3(0.004)), b.z);
}
// a layer's colour factor: its colour over its mean, as much as the pack is in
vec3 hdK(vec4 t) { return mix(vec3(1.0), min(t.rgb, vec3(2.5)), uHd); }
void hdMix(float w, vec4 qh) { gHp = mix(gHp, qh.xyz, w); gHh = mix(gHh, qh.w, w); }
// a blend's weight w sharpened by height: dh > 0 (what comes over stands higher than what's there) brings it in sooner
float hdBlend(float w, float dh) { return clamp(w + dh * 6.0 * w * (1.0 - w), 0.0, 1.0); }
`;
const TERRAIN_DEFS = /* glsl */ `
${COMMON}
in vec3 vWorld; in vec3 vNormal;
uniform vec3 uTown;         // the town: centre x, z and radius; its paving gives out over the last 8 m
uniform vec4 uOverlay;     // the level editor's: contour interval in m (0: none), slope bands, water line, sight lines (0 / 1); all 0 in the game
uniform sampler2D uEdTex;  // the editor's sight lines over the map's grid: 0 not worked out, 0.5 hidden, 1 seen
uniform vec3 uPal[8];       // the biome's ground palette: meadow dark, light, dry grass, dirt, rock, sand, dense stand lush, dry
uniform vec4 uPlots[12];   // farm fields: (x, z, ux, uz along the long side), (half length, half width, crop, seed); half length 0 ends the list
// the field at p: (along, across, crop + seed * 0.5, metres inside its edge: < 0 outside) and its long axis
vec4 plotAt(vec2 p, out vec2 dir) {
  dir = vec2(1.0, 0.0);
  for (int i = 0; i < 6; i++) {
    vec4 a = uPlots[i * 2], b = uPlots[i * 2 + 1];
    if (b.x <= 0.0) break;
    vec2 d = p - a.xy, l = vec2(dot(d, a.zw), dot(d, vec2(-a.w, a.z)));
    float e = min(b.x - abs(l.x), b.y - abs(l.y));
    if (e > -2.0) { dir = a.zw; return vec4(l, b.z + b.w * 0.5, e); }
  }
  return vec4(0.0, 0.0, -1.0, -9.0);
}
uniform vec4 uFlags[6];   // capture zones (x, z, owner, capture): maps have 4-6; unused slots sit far off the map
uniform sampler2D uGroundFx;  // r: ruts/mud, g: scorch, b: churned earth
uniform sampler2D uRoad;      // dirt roads: 1 - distance to centre line / 4 m
uniform sampler2D uDetail;    // baked ground detail: rg normal, b tone, a stones
uniform sampler2D uFields;    // baked map-wide noise fields (FIELDGEN_FS): meadow tone, dry grass, forest floor, worn earth
uniform sampler2D uVeg;       // where the vegetation stands (bakeVegetation): r conifer canopy, g broadleaf canopy, b bushes
uniform vec4 uPads[24];        // (LIMITS.pads in server/mapcheck.js) vehicle depots: x, z, yaw, kind (renderer.js PAD_KIND: 0 large asphalt bay, 1 small, 2 helipad)
uniform int uPadCount;
uniform float uMapSize;
uniform bool uPuddles;   // rain puddles (wet weather, not on snow): in every variant, switched here (a variant of their own
                         // had been one more program to compile, and measured no dearer dry on an M1: renderer.js)
float puddleCoverage(vec2 p, float churn, float pad, float town, float rut, float slope) {
  float pool = vnoise(p * 0.22) * 0.7 + churn * 0.5 * (1.0 - pad) + town * 0.2 + rut * 0.35 * vnoise(p * 0.9);
  return smoothstep(0.62, 0.72, pool) * smoothstep(0.08, 0.0, slope) * smoothstep(0.35, 0.8, uWet);
}
// Depot pad decal at p: returns paint/surface colour in rgb and coverage in a. Every terrain variant has it; only the
// chunks round the bases draw with uPadCount above 0 (a variant of their own each, these were three more programs to
// compile: 100-450 ms apiece at first use in Safari). uPadIx: which pads reach each PAD_CELL m of the map (renderer.padIndex),
// their numbers + 1, 0 none - going through all of an HQ's for every pixel round it was a tenth of the ground's cost there
uniform highp usampler2D uPadIx;
// The pad this place lies deepest in is found first and its look worked out once: four looks written out were a fifth to a third of
// what Direct3D's compiler spent on the ground.
vec4 depotPad(vec2 p, float n3, float tone){
  uvec4 ix = texelFetch(uPadIx, ivec2((p + uMapSize * 0.5) * ${1 / PAD_CELL}), 0);
  float sd = 1e3, kind = 0.0, id = -1.0; vec2 q = vec2(0.0);   // sd: m to the pad's edge, under 0 inside it
  for (int k = 0; k < 4; k++) {
    int i = int(ix[k]) - 1;
    if (i < 0) break;
    vec4 P = uPads[i];
    vec2 d = p - P.xy;
    float cy = cos(P.z), sy = sin(P.z);
    vec2 a = vec2(d.x * cy - d.y * sy, -(d.x * sy + d.y * cy));      // x: vehicle right, y: vehicle forward
    vec2 b = abs(a) - (P.w < 0.5 ? vec2(3.0, 4.7) : vec2(2.1, 3.3)) + 0.6;
    float s = P.w > 1.5 ? length(a) - 4.95 : length(max(b, 0.0)) + min(max(b.x, b.y), 0.0) - 0.6;
    if (s < sd) { sd = s; kind = P.w; id = float(i); q = a; }
  }
  if (id < 0.0) return vec4(0.0);
  float edgeN = (vnoise(p * 1.7 + id * 3.1) - 0.5) * 0.35;  // crumbling edge
  vec3 c; float cover;
  if (kind > 1.5) {   // helipad: weathered concrete disc, yellow ring, white H
    float r = length(q);
    cover = smoothstep(5.05, 4.85, r + edgeN * 0.5);
    c = vec3(0.36, 0.35, 0.33) * (0.8 + 0.25 * vnoise(p * 9.0) + 0.1 * tone);
    vec2 sl = abs(fract(q / 2.4) - 0.5);                              // slab joints
    c *= 1.0 - smoothstep(0.47, 0.5, max(sl.x, sl.y)) * 0.35 * step(r, 4.6);
    float ring = smoothstep(0.16, 0.1, abs(r - 4.3));
    vec2 a = abs(q);
    float H = max(step(a.x, 1.3) * step(0.85, a.x) * step(a.y, 1.7), step(a.x, 1.3) * step(a.y, 0.2));
    float wear = smoothstep(0.25, 0.6, vnoise(p * 3.3 + 7.0));
    c = mix(c, vec3(0.75, 0.56, 0.08), ring * (0.75 + 0.25 * wear));
    c = mix(c, vec3(0.8, 0.79, 0.74), H * (0.7 + 0.3 * wear));
  } else {           // asphalt bay sized to the vehicle, painted border and a nose marker
    float hy = kind < 0.5 ? 4.7 : 3.3;
    cover = smoothstep(0.12, -0.12, sd + edgeN);
    c = vec3(0.065, 0.065, 0.07) * (0.8 + 0.5 * vnoise(p * 23.0) + 0.25 * vnoise(p * 2.1));      // asphalt & aggregate
    c = mix(c, vec3(0.16, 0.155, 0.15), smoothstep(0.62, 0.8, vnoise(p * 0.9 + id)) * 0.6);   // sun-bleached patches
    c *= 1.0 - (1.0 - smoothstep(0.0, 0.02, abs(vnoise(p * 1.4 + 2.0) - 0.5))) * 0.5;          // cracks
    float line = smoothstep(0.07, 0.035, abs(sd + 0.38));
    float nose = step(abs(q.x), 0.12) * step(hy - 1.6, q.y) * step(q.y, hy - 0.6);
    float wear = smoothstep(0.2, 0.65, vnoise(p * 2.7 + 3.0));
    c = mix(c, vec3(0.66, 0.64, 0.58), max(line, nose) * (0.4 + 0.5 * wear));
    c = mix(c, vec3(0.04, 0.035, 0.03), smoothstep(0.55, 0.85, vnoise(p * 0.7 + 11.0)) * 0.5);  // oil stains
  }
  return cover > 0.0 ? vec4(c, cover) : vec4(0.0);
}
// ---- the HD texture pack (Settings > Graphics > HD textures, public/js/hdtex.js): photographed surfaces ----
// Each layer is a slice of two arrays: its albedo (sRGB) and its normal's x, y (DirectX's: +x along u, +y along v)
// with its height in blue. uHdL: per layer its mean colour (linear) and 1 / the metres one repeat covers. The ground's
// own colours stay the biome's: a layer multiplies them by its colour over its mean (1 on average, so far off, where
// its mips have averaged it out, nothing changes), and lends the ground its relief.
${HD_GLSL}
vec2 gHdDx, gHdDy; vec3 gWdx, gWdy;   // the ground's derivatives: d(p), d(wp) across a pixel
vec4 hdGround(int L, vec2 p) {   // a flat layer on the ground (u along x, v along z)
  float s = uHdL[L].w; vec3 nb;
  vec4 t = hdTap(L, p * s, gHdDx * s, gHdDy * s, nb);
  gHq = vec3(nb.x, 0.0, nb.y);
  return t;
}
// on steep ground, laid on from the three axes (only those the face turns to: one tap on most of the ground)
vec4 hdTri(int L, vec3 wp, vec3 ng) {
  float s = uHdL[L].w;
  // (never from an axis the face itself lies along, whatever its smoothed normal says: drawn out, the photograph was lines)
  vec3 fn = abs(cross(gWdx, gWdy)), w = pow(abs(ng), vec3(4.0)) * smoothstep(0.12, 0.45, fn / max(length(fn), 1e-12)) + 1e-5; w /= w.x + w.y + w.z;
  vec4 c = vec4(0.0); vec3 q = vec3(0.0), nb; float sum = 0.0;
  if (w.x > 0.02) { c += hdTap(L, vec2(wp.z, -wp.y) * s, vec2(gWdx.z, -gWdx.y) * s, vec2(gWdy.z, -gWdy.y) * s, nb) * w.x; q += vec3(0.0, -nb.y, nb.x) * w.x; sum += w.x; }
  if (w.y > 0.02) { c += hdTap(L, wp.xz * s, gWdx.xz * s, gWdy.xz * s, nb) * w.y; q += vec3(nb.x, 0.0, nb.y) * w.y; sum += w.y; }
  if (w.z > 0.02) { c += hdTap(L, vec2(wp.x, -wp.y) * s, vec2(gWdx.x, -gWdx.y) * s, vec2(gWdy.x, -gWdy.y) * s, nb) * w.z; q += vec3(nb.x, -nb.y, 0.0) * w.z; sum += w.z; }
  gHq = q / sum;
  return c / sum;
}
bool hdSetup(vec2 p, vec3 wp) {
  gHdDx = dFdx(p); gHdDy = dFdy(p); gWdx = dFdx(wp); gWdy = dFdy(wp);
  if (uHd <= 0.0) return false;
  hdTile(p);
  return true;
}
uniform vec4 uExt;   // the road and vegetation textures' place: uv = p * xy + zw (the map's square; the skirt's for the land beyond it)
uniform float uLine; // the level editor's combat line (map.playBound; 0 in the game): a dashed red line on the ground
#ifdef T_BAKE   // (the ground painted into pictures: TERRAIN_BAKED_FS)
layout(location=0) out vec4 outColor; layout(location=1) out vec4 oGround;
#else
out vec4 outColor;
#endif
// the level editor's overlays over the shaded ground: contour lines (every fifth darker), slope bands by grade (green
// up to a road's 13%, yellow 35%, orange 70%, red beyond), the shore and the depth a soldier starts to swim at
vec3 editorOverlay(vec3 c, vec3 wp, vec3 n) {
  float h = wp.y, px = max(fwidth(h), 1e-4);
  if (uOverlay.w > 0.0) {
    float N = float(textureSize(uEdTex, 0).x), s = texture(uEdTex, ((wp.xz + uMapSize * 0.5) / uMapSize * (N - 1.0) + 0.5) / N).r;
    if (s > 0.1) c = s > 0.75 ? mix(c, vec3(1.0, 0.55, 0.85), 0.42) : c * 0.45;
  }
  if (uOverlay.y > 0.0) {
    float g = length(n.xz) / max(n.y, 0.05);
    vec3 band = g < 0.13 ? vec3(0.25, 0.75, 0.3) : g < 0.35 ? vec3(0.95, 0.85, 0.25) : g < 0.7 ? vec3(0.95, 0.5, 0.15) : vec3(0.9, 0.15, 0.12);
    c = mix(c, band, 0.38);
  }
  if (uOverlay.x > 0.0) {
    float I = uOverlay.x, d = abs(fract(h / I + 0.5) - 0.5) * I / px, major = mod(floor(h / I + 0.5), 5.0) == 0.0 ? 1.0 : 0.0;
    float line = 1.0 - smoothstep(0.4 + major * 0.6, 1.2 + major * 0.8, d);
    c = mix(c, mix(vec3(0.95, 0.9, 0.75), vec3(0.12, 0.08, 0.04), major), line * (0.55 + major * 0.3));
  }
  if (uOverlay.z > 0.0) {
    float shore = 1.0 - smoothstep(0.8, 2.0, abs(h) / px), swim = 1.0 - smoothstep(0.5, 1.5, abs(h + 1.3) / px);
    c = mix(c, vec3(0.2, 0.85, 1.0), max(shore, swim * 0.6));
  }
  if (uLine > 0.0) {   // the combat area's line: past it a soldier has 10 s to come back (shared/skirt.js)
    float e = max(abs(wp.x), abs(wp.z)), w = max(fwidth(e), 1e-3), along = abs(wp.x) > abs(wp.z) ? wp.z : wp.x;
    float l = (1.0 - smoothstep(0.35, 0.35 + 1.5 * w, abs(e - uLine))) * step(0.35, fract(along / 4.0));
    c = mix(c, vec3(0.95, 0.22, 0.12), l * 0.9);
    c = mix(c, c * vec3(1.0, 0.75, 0.7), step(uLine, e) * 0.35);   // the land beyond it, tinted
  }
  return c;
}
// value noise in space and its gradient (x: the value, yzw: d/dq): two sheets of the plane's, blended. Steep ground takes its
// patterns from this: noise over the plan (p) is drawn out into streaks down a cliff
vec4 vnoise3D(vec3 q){
  float i = floor(q.y), f = q.y - i, u = f*f*(3.-2.*f);
  vec3 a = vnoiseD(q.xz + i * vec2(37.0, 17.0)), b = vnoiseD(q.xz + (i + 1.0) * vec2(37.0, 17.0));
  vec3 m = mix(a, b, u);
  return vec4(m.x, m.y, (b.x - a.x) * 6.*f*(1.-f), m.z);
}
// the rock's own frame: y across its beds, which dip ~17 degrees, turned off the map's axes (so no noise lattice lines up with them)
const mat3 ROCK_R = mat3(0.7834, 0.2392, 0.5736, -0.2924, 0.9563, 0.0, -0.5485, -0.1677, 0.8192);
// broken rock: noise that is flat within each of the space's tetrahedra (four corners, no easing), so a face is cut into
// planes meeting at hard edges. x: the value, yzw: d/dq, one slope a plane. (The grid is slanted, as simplex noise's is: a
// face square to an upright one showed its cells as rows of squares). w: how far inside its plane, 0 at an edge
vec4 rockFacet(vec3 q, out float w){
  q += (q.x + q.y + q.z) / 3.0;
  vec3 i = floor(q), f = q - i, g = step(f.yzx, f), l = (1.0 - g).zxy, i1 = min(g, l), i2 = max(g, l);
  float a = hash13(i), b = hash13(i + i1), c = hash13(i + i2), d = hash13(i + 1.0);
  vec3 s = i1 * (b - a) + (i2 - i1) * (c - b) + (1.0 - i2) * (d - c);
  float hi = max(f.x, max(f.y, f.z)), lo = min(f.x, min(f.y, f.z)), mid = f.x + f.y + f.z - hi - lo;
  w = min(min(1.0 - hi, hi - mid), min(mid - lo, lo));
  return vec4(a + dot(s, f), s + (d - a) / 3.0);
}
`;
export const TERRAIN_FS = TERRAIN_DEFS + /* glsl */ `
// earth turned over by shells: clods and hollows, the moist ground from below dark among what has dried; tilt: how its lumps lean
vec3 dugEarth(vec2 p, float n3, out vec2 tilt){
  vec3 a = vnoiseD(p * 2.1 + 3.1), b = vnoiseD(p * 6.7 + 9.7), c = vnoiseD(p * 19.0 + 1.3);
  float k = smoothstep(0.35, 0.75, a.x);   // (lumpy here, trodden smooth there)
  tilt = a.yz * 0.35 + b.yz * (0.3 + 0.35 * k) + c.yz * (0.14 + 0.2 * k);
  float h = a.x * 0.35 + b.x * 0.4 + c.x * 0.25;
  return mix(vec3(0.05, 0.036, 0.025), vec3(0.135, 0.098, 0.064), smoothstep(0.28, 0.72, h)) * (0.8 + 0.4 * n3) * (1.0 - 0.35 * uWet);
}
void main(){
  vec3 wp = vWorld;
  vec2 p = wp.xz;
  // ground detail at two scales (non-integer ratio hides tiling), fading out with distance
#ifdef T_BAKE   // (as from a middling way off, none of what's only seen close by: that's laid over the picture as it's drawn)
  float camD = 60.0, dk = 0.0;
#else
  float camD = distance(uCamPos, wp);
  float dk = 1.0 - smoothstep(35.0, 140.0, camD);
#endif
  bool hd = hdSetup(p, wp);
  float pk = 1.0 - uHd * 0.8;   // the procedural fine detail, given way to the photographs
  vec4 d1 = texture(uDetail, p * 0.29);
#ifdef T_LITE   // the lite variant (auto quality relief): one detail scale, no per-pixel noise extras
  vec4 d2 = d1;
#else
  vec4 d2 = texture(uDetail, p * 0.83 + vec2(0.37, 0.71));
#endif
  float steep = 1.0 - vNormal.y;   // 0.13 ~ 30 deg, 0.26 ~ 42 deg
  float flatK = 1.0 - smoothstep(0.12, 0.3, steep);   // (the detail laid over the plan gives way on steep ground: it smears there)
  vec2 dn = ((d1.rg - 0.5) * 0.6 + (d2.rg - 0.5) * 0.55) * 2.0 * pk * flatK;
  float tone = mix(0.5, d1.b * 0.55 + d2.b * 0.45, dk * pk * mix(0.15, 1.0, flatK));
  float stoneM = max(d1.a, d2.a * 0.8) * dk * pk * flatK;
  vec2 guv = (p + uMapSize * 0.5) / uMapSize;
#ifdef T_BAKE
  vec4 gfx = vec4(0.0);   // (ruts and scorch come and go: drawn over the picture)
#else
  vec4 gfx = texture(uGroundFx, guv);
#endif
  vec4 fld = texture(uFields, guv);
#ifdef T_LITE
  vec3 n = normalize(vNormal + vec3(dn.x, 0.0, dn.y) * 0.9 * dk);
#else
  // Only the full shader embosses the ruts. Both variants sample their colour above.
  float gt = 1.0 / float(textureSize(uGroundFx, 0).x);
  float gx = texture(uGroundFx, guv + vec2(gt, 0)).r - texture(uGroundFx, guv - vec2(gt, 0)).r;
  float gz = texture(uGroundFx, guv + vec2(0, gt)).r - texture(uGroundFx, guv - vec2(0, gt)).r;
  vec2 hg = vnoiseD(p * 1.3).yz * (1.3 * 0.15) * flatK;
  vec3 n = normalize(vNormal + vec3(-hg.x, 0.0, -hg.y) * 0.9 + vec3(gx, 0.0, gz) * 3.0 + vec3(dn.x, 0.0, dn.y) * 0.9 * dk);
#endif
  // What lies over the rest is worked out first, so that what it hides isn't: under whole snow, bare rock or drifted sand none of
  // the meadow's colours show (on an alpine map's snow they had been a third of its shading). The same picture to the bit.
  // Every texture is read out here, never in a branch
  vec2 euv = p * uExt.xy + uExt.zw;   // (the road and vegetation textures: the map's, or the skirt's)
  vec4 veg = texture(uVeg, euv);
  vec2 roadS = texture(uRoad, euv).rg;
  float conifer = smoothstep(0.15, 0.7, veg.r), broad = smoothstep(0.15, 0.7, veg.g), canopy = max(conifer, broad);
  float rd = (1.0 - roadS.r) * 4.0, slope = steep;
  float n1 = fld.r, n2 = vnoise(p * 0.7), n3 = vnoise(p * 3.1);
  float rockAmt = smoothstep(0.13, 0.26, slope + (n2 - 0.5) * 0.08 + (n3 - 0.5) * 0.05);   // rock from ~30 deg, all rock by ~42
  // snow: lying on everything flat enough to hold it (none on the rock faces), in drifts, thinner under the trees;
  // (summer: the old snow left on the high peaks above uSnowLine, its edge ragged and reaching lower in the hollows)
  float snowAmt = 0.0, snowDrift = 0.0;
  float snowK = uSnowLine > 0.0 ? max(uSnow, smoothstep(uSnowLine, uSnowLine + 12.0, wp.y + (vnoise(p * 0.03 + 5.0) - 0.5) * 16.0 + (n2 - 0.5) * 6.0)) : uSnow;
  if (snowK > 0.0) {
    // cover: thick in the hollows and broad drifts, scoured thin off exposed ground; where it gives out (steep ground,
    // rock, under the trees) the edge is crisp and ragged - snow lies or it doesn't, it doesn't fade to grey
    float hold = 1.0 - smoothstep(0.2, 0.42, slope + (n2 - 0.5) * 0.12);
    snowDrift = vnoise(p * 0.035 + 11.0);
    float cov = hold * (0.72 + 0.55 * snowDrift) - canopy * 0.3, rag = 0.35 + 0.65 * hold;
    if (cov < 0.561 + 0.185 * rag) {   // (past it whole however its edge runs: 0.185 is the most the noise takes off, 0.56 whole cover)
      cov += ((vnoise(p * 0.9 + 3.0) - 0.5) * 0.28 + (vnoise(p * 4.3) - 0.5) * 0.09) * rag;
      // on the steep rock it lies on the ledges, in streaks along the contours, and fills the gullies down the fall line
      float steepK = (1.0 - hold) * (1.0 - smoothstep(0.3, 0.45, slope));
      if (steepK > 0.0 && cov < 0.56) {
        float ledge = smoothstep(0.62, 0.8, vnoise(vec2(wp.y * 1.7 + vnoise(p * 0.2) * 3.0, (p.x + p.y) * 0.06)));
        float gully = smoothstep(0.66, 0.85, vnoise(vec2(dot(p, vec2(0.7, -0.7)) * 0.35, wp.y * 0.08) + 4.0));
        cov += (ledge * 0.55 + gully * 0.4) * steepK;
      }
    }
    snowAmt = snowK * smoothstep(0.42, 0.56, cov);
  }
  // sand: drifted over everything flat enough to hold it, thinning to the gravel hardpan in broad patches (where the
  // dry grass grows) and off the rock faces
  float sandAmt = 0.0, pan = 0.0;
  if (uSand > 0.0) {
    float hold = 1.0 - smoothstep(0.17, 0.32, slope + (n2 - 0.5) * 0.1);
    pan = smoothstep(0.55, 0.78, vnoise(p * 0.017 + 21.0) + n2 * 0.12);
    sandAmt = uSand * clamp(hold * (1.0 - pan * 0.7) - canopy * 0.3, 0.0, 1.0);
  }
  bool under = hd || max(snowAmt, sandAmt) < 1.0;   // whether anything of the ground itself shows
  // steep ground is rock, in relief at every size alike, as broken rock is: buttresses and gullies (~14 m, drawn out down
  // the face), crags (~6 m, upright), blocks (~2 m), and near, weathered lumps and creases and the baked
  // detail laid on from the sides. Each is noise in space, bent by another size, so nothing repeats and nothing lines up.
  // Far off the planes carry their own shades, which model the mountain; near, flat shades with hard edges read as
  // camouflage, so there the shades close up (off), the edges round off and the creases take over
  float rk = smoothstep(0.09, 0.24, steep), rkMass = 0.5, rkTone = 1.0, rkBed = 0.5, rkMoss = 0.0;
  if (rk > 0.0) {
    rkMass = vnoise(p * 0.019 + 3.7) * 0.7 + vnoise(p * 0.047 + wp.y * 0.02) * 0.3;   // what differs from one mountainside to the next (~50 m)
    vec3 q = ROCK_R * wp;
    vec4 a = vnoise3D(wp * vec3(0.085, 0.032, 0.085) + rkMass * 2.0), e = vec4(0.5, 0.0, 0.0, 0.0);
    vec3 g = a.yzw * vec3(0.45, 0.17, 0.45);
    float off = smoothstep(15.0, 160.0, camD), by = smoothstep(2.0, 16.0, camD), fk = mix(0.3, 0.75, by) + 0.25 * off, grain = 0.0, sharp = 1.0, we, wc;
#ifndef T_LITE   // (their edges ragged: the space they're cut from bent by a finer noise, whose own relief shows near)
    vec4 h = vnoise3D(q.yzx * 0.85 + a.x * 5.0);
    sharp = mix(0.25, 1.0, smoothstep(3.0, 11.0, camD));   // (its planes' edges rounded close by, over a broad band: a narrow one further off, and the lite variant's straight ones, showed as stars of lines)
    q += h.wyz * 0.3 + (h.x - 0.5) * 0.45;
    g += (h.wyz * ROCK_R) * 0.22 * (1.0 - smoothstep(60.0, 160.0, camD)) * pk;
    grain = (h.x - 0.5) * 0.4 * dk * pk;
#endif
    if (dk > 0.0) {   // (the ground's own detail, from the side the face turns to: two taps at sizes that don't fit each other, the lite variant the nearer side's alone. Not its stones: on a face they were pocks)
      vec3 an = abs(cross(gWdx, gWdy)); float ax = smoothstep(0.35, 0.65, an.x / max(an.x + an.z, 1e-9));   // (the face's own way, not the smoothed normal's: where they differ the detail was drawn out into lines)
#ifdef T_LITE
      ax = step(0.5, ax);
      vec2 tu = ax > 0.5 ? wp.zy * 0.23 : wp.xy * 0.19 + 0.4, tdx = ax > 0.5 ? gWdx.zy * 0.23 : gWdx.xy * 0.19, tdy = ax > 0.5 ? gWdy.zy * 0.23 : gWdy.xy * 0.19;
      vec4 t = textureGrad(uDetail, tu, tdx, tdy);
#else
      vec4 tx = textureGrad(uDetail, wp.zy * 0.23, gWdx.zy * 0.23, gWdy.zy * 0.23), tz = textureGrad(uDetail, wp.xy * 0.19 + 0.4, gWdx.xy * 0.19, gWdy.xy * 0.19);
      vec4 t = mix(tz, tx, ax);
#endif
      t.rgb = mix(t.rgb, vec3(0.5), t.a * 0.8); vec2 tn = (t.rg - 0.5) * 0.9 * dk * pk;
      g += vec3(tn.x * (1.0 - ax), tn.y, tn.x * ax);
      grain += (t.b - 0.5) * 0.8 * dk * pk;
    }
    float up = -g.y;   // (how far the smooth relief turns the face up)
    float nk = 1.0 - smoothstep(140.0, 320.0, camD);
    if (nk > 0.0) {
      e = rockFacet(q.zxy * vec3(0.52, 0.45, 0.4) + a.zwy * 0.9, we);
      e = vec4(0.5 + (e.x - 0.5) * nk, e.yzw * nk);
      g += (e.zwy * ROCK_R) * 0.42 * fk * mix(0.6, 1.0, pk) * mix(smoothstep(-0.02, 0.2, we), 1.0, sharp);
    }
    vec4 c = rockFacet(q * vec3(0.2, 0.115, 0.17) + a.yzw * 0.5 + (e.x - 0.5) * vec3(0.4, 0.3, 0.45), wc);   // (its edges broken by the blocks)
    g += c.yzw * ROCK_R * vec3(0.5, 0.36, 0.5) * fk * mix(smoothstep(-0.01, 0.1, wc), 1.0, sharp);
#ifndef T_LITE
    float ck = (1.0 - smoothstep(9.0, 36.0, camD)) * mix(0.5, 1.0, pk);
    if (ck > 0.0) {   // weathered lumps with creases between them, ~1 m and ~0.35 m, drawn out along the beds and broken at the blocks' edges: smooth noise folded at its middle
      vec3 qb = ROCK_R * wp + (h.x - 0.5) * 0.5 + e.zwy * 0.32 + c.yzw * 0.25;   // (not q: bent by the finer noise's slope, the creases curled)
      vec4 d = vnoise3D(qb * vec3(0.95, 1.6, 1.15) + 17.0); float s = d.x * 2.0 - 1.0;   // (s: which side of the crease, turning over it and not at a stroke)
      g += (vec3(d.y, d.z * 1.6, d.w) * ROCK_R) * clamp(s * 14.0, -1.0, 1.0) * 0.27 * ck;
      float cg = smoothstep(0.25, 0.65, h.x);   // (dark in them here and there: whole, in the shade where only that shows them, they were worms)
      grain += ((smoothstep(0.0, 0.14, abs(s)) - 0.9) * 0.45 * cg + (abs(s) - 0.35) * 0.3) * ck;
      ck *= 1.0 - smoothstep(5.0, 15.0, camD);
      if (ck > 0.0 && uHd < 0.5) {   // (the photographs have the small ones)
        d = vnoise3D(qb.zyx * vec3(2.9, 4.4, 3.3) + d.x * 0.8); s = d.x * 2.0 - 1.0;
        g += (vec3(d.w, d.z, d.y) * ROCK_R) * clamp(s * 14.0, -1.0, 1.0) * 0.27 * ck;
        grain += ((smoothstep(0.0, 0.16, abs(s)) - 0.9) * 0.35 * (1.0 - cg * 0.6) + (abs(s) - 0.35) * 0.25) * ck;
      }
    }
#endif
    g -= vNormal * dot(g, vNormal);
    n = normalize(n - g * rk);
    if (rockAmt > 0.0 && under) {
    rkTone = mix(0.7, 1.18, a.x) * mix(1.0, mix(0.74, 1.18, c.x), mix(0.45, 1.0, off)) * mix(1.0, mix(0.72, 1.24, e.x), pk * mix(0.35, 1.0, off)) * (1.0 + grain);
    float b = q.y + rkMass * 30.0 + c.x * 1.6 + e.x * 0.7;   // the height in the beds, folded with the massif and broken at the blocks
    rkBed = vnoise(vec2(b * 0.3, q.x * 0.025)) * 0.6 + vnoise(vec2(b * 0.95, q.z * 0.05 + 9.0)) * 0.4;   // beds of uneven thickness, each dying out along its length
    // moss and lichen: in patches with ragged edges, the more where the relief turns the face up
    rkMoss = smoothstep(0.5, 0.95, vnoise(p * 0.11 + wp.y * 0.13 + 13.0) + mix(up * 0.9, (n.y - vNormal.y) * 0.8, off * 0.5) + grain * 0.9 + (0.5 - rkMass) * 0.4) * (1.0 - uSand);
    }
  }
  float dirtAmt = smoothstep(0.07, 0.15, slope + (n2 - 0.5) * 0.1);   // scree and bare earth from ~23 deg
  dirtAmt = max(dirtAmt, smoothstep(0.56, 0.74, fld.a) * 0.75);                    // worn earth between positions
  vec3 needles = vec3(0.0), leaves = vec3(0.0), grass = vec3(0.0);
  float green = 1.0 - uSand;   // (the desert has no heath, moss or lush water meadows)
  bool meadow = hd || rd < 2.5 || (under && max(dirtAmt, rockAmt) < 1.0);   // (rd: a road's crown and verges are of it, whatever lies beside them)
  if (meadow) {
  grass = mix(uPal[0], uPal[1], smoothstep(0.25, 0.75, n1)) * (0.8 + 0.35 * n2);   // (uPal: the biome's palette)
  grass = mix(grass, uPal[2], smoothstep(0.5, 0.78, fld.g) * 0.6);    // dry, trampled grass
  if (green > 0.0) grass = mix(grass, vec3(0.19, 0.13, 0.11) * (0.8 + 0.4 * n2), smoothstep(0.6, 0.8, vnoise(p * 0.012 + 41.0)) * 0.55 * green);   // heather: brown-purple heath in broad patches
  grass = mix(grass, vec3(0.08, 0.12, 0.05), smoothstep(0.45, 0.7, fld.b) * 0.3 * green);  // darker, mossy patches
  grass = mix(grass, vec3(0.07, 0.12, 0.045) * (0.85 + 0.3 * n2), (1.0 - smoothstep(1.5, 6.0, wp.y)) * 0.45 * green);   // lush, damp low ground by the water
  grass = mix(grass, vec3(0.31, 0.29, 0.17) * (0.8 + 0.35 * n2), smoothstep(18.0, 30.0, wp.y) * 0.5);           // wind-dried upland
  // forest floor where the trees really stand: needles under conifers, leaf litter under broadleaves, scrub under bushes
  needles = vec3(0.2, 0.13, 0.075) * (0.75 + 0.5 * n3);
  leaves = mix(vec3(0.17, 0.12, 0.06), vec3(0.29, 0.21, 0.09), n3) * (0.8 + 0.3 * n2);
  leaves = mix(leaves, mix(vec3(0.085, 0.062, 0.038), vec3(0.07, 0.085, 0.028), smoothstep(0.52, 0.7, n3)) * (0.75 + 0.5 * n2), 0.8 * (1.0 - veg.a));   // (a detailed wood's, wood.js woodFloor: dark humus, moss in patches)
  }
  if (hd) {   // the meadow's ground (the desert's: its gravel), and under the trees their litter
    vec4 t = hdGround(uSand > 0.5 ? HD_HARDPAN : HD_GRASS, p); grass *= hdK(t); gHh = t.a; gHp = gHq;
    if (canopy > 0.01) {
      vec4 tl = hdGround(HD_LEAVES, p); vec3 ql = gHq; vec4 tn = hdGround(HD_NEEDLES, p);
      leaves *= hdK(tl); needles *= hdK(tn);
      float c = conifer / max(conifer + broad, 1e-3);
      hdMix(canopy * 0.85, mix(vec4(ql, tl.a), vec4(gHq, tn.a), c));
    }
  }
  if (meadow) {
  grass = mix(grass, mix(leaves, needles, conifer / max(conifer + broad, 1e-3)), canopy * 0.85);
  grass = mix(grass, vec3(0.07, 0.1, 0.04), smoothstep(0.2, 0.8, veg.b) * 0.35);
  }
  vec3 dirt = uPal[3] * (0.78 + 0.4 * n3);
  vec3 sand = uPal[5] * (0.9 + 0.15 * n3);
  vec4 hDirt = vec4(1.0, 1.0, 1.0, 0.5); vec3 qDirt = vec3(0.0);
  if (hd) { hDirt = hdGround(uSand > 0.5 ? HD_HARDPAN : HD_DIRT, p); qDirt = gHq; dirt *= hdK(hDirt); }
  vec3 col = grass;
  if (hd) { dirtAmt = hdBlend(dirtAmt, hDirt.a - gHh); hdMix(dirtAmt, vec4(qDirt, hDirt.a)); }   // (the earth showing between the grass's tufts first)
  col = mix(col, dirt, dirtAmt);
  if (rockAmt > 0.0 && under) {
    vec3 rock = uPal[4] * mix(0.56, 0.92, smoothstep(0.25, 0.75, rkMass)) * rkTone;
    float bedK = mix(0.3, 1.0, max(uSand, smoothstep(0.42, 0.66, rkMass)));                       // (some of a mountain is bedded, some massive)
    rock *= 1.0 + (smoothstep(0.35, 0.65, rkBed) - 0.5) * 0.6 * bedK;
    rock = mix(rock, rock * vec3(1.12, 0.9, 0.7), smoothstep(0.52, 0.72, rkBed) * bedK * 0.7);    // iron-stained beds
    if (hd) { vec4 t = hdTri(uSand > 0.5 ? HD_SANDSTONE : HD_ROCK, wp, vNormal); rock *= hdK(t); hdMix(rockAmt, vec4(gHq, t.a)); }
    rock = mix(rock, vec3(0.1, 0.12, 0.06), rkMoss * 0.6);
    col = mix(col, rock, rockAmt);
  }
  float beach = 1.0 - smoothstep(0.35, 1.3, wp.y + n2 * 0.6);
  if (uRocky > 0.5 && wp.y < 2.95) {   // (above it none: the beach's share below is nought) a coast: wave-cut rock and shingle up to the cliff's foot - grey stones, dark and wet low down, wrack at the tide line
    beach = 1.0 - smoothstep(1.7, 2.9, wp.y + n2 * 0.8);
    float peb = vnoise(p * 2.3 + 4.0), cob = vnoise(p * 0.7 - 2.0);
    sand = mix(uPal[4] * 0.8, vec3(0.42, 0.4, 0.37), 0.5) * (0.62 + 0.5 * peb) * (0.8 + 0.35 * cob);
    sand = mix(sand, vec3(0.16, 0.15, 0.1), smoothstep(0.25, 0.6, wp.y) * (1.0 - smoothstep(0.6, 1.0, wp.y)) * 0.55 * smoothstep(0.4, 0.7, cob));   // wrack: weed left at the tide line
    sand *= mix(0.5, 1.0, smoothstep(0.05, 0.9, wp.y + (peb - 0.5) * 0.3));   // wet below the reach of the waves
  }
  if (hd && beach > 0.0) { vec4 t = hdGround(HD_SAND, p); sand *= hdK(t); beach = hdBlend(beach, t.a * 0.6 + 0.2 - gHh); hdMix(beach, vec4(gHq, t.a)); }
  col = mix(col, sand, beach);
  col *= mix(0.55, 1.0, smoothstep(-0.6, 0.25, wp.y));
  // detail: bare soil and grit, dead-grass litter on meadows, stones and pebbles where the ground is worn
  float bare = max(dirtAmt, 1.0 - smoothstep(0.35, 1.3, wp.y + n2 * 0.6));
  col *= 0.72 + 0.56 * tone;
  col = mix(col, vec3(0.3, 0.25, 0.16) * (0.65 + 0.7 * tone), smoothstep(0.58, 0.8, tone) * (1.0 - bare) * 0.35 * dk);   // straw litter
  col = mix(col, col * vec3(0.62, 0.52, 0.42), smoothstep(0.42, 0.22, tone) * (1.0 - bare) * 0.6 * dk);                 // soil showing through
  vec3 stoneCol = vec3(0.4, 0.38, 0.35) * (0.7 + 0.6 * tone);
  stoneCol = mix(stoneCol, dirt * (0.5 + 0.8 * tone), 0.4);   // (dusted with the soil they lie in: in a clean grey they stood out as white dots)
  float stoneAmt = stoneM * (0.25 + 0.75 * bare) * (1.0 - rockAmt * 0.6) * smoothstep(0.25, 0.7, n2);   // (thick here, few there)
#ifndef T_LITE
  // wildflowers in open meadow: sparse dots in drifts, only near enough to see (they'd shimmer further out)
  float fz = (1.0 - uSand) * (1.0 - canopy) * (1.0 - bare) * (1.0 - smoothstep(0.5, 0.78, fld.g)) * (1.0 - smoothstep(18.0, 45.0, camD));
  if (fz > 0.0) fz *= smoothstep(0.55, 0.78, vnoise(p * 0.045 + 7.0));   // (the drifts' noise only within reach)
  if (fz > 0.0) {
    vec2 fc = p * 3.0, fid = floor(fc); float fh = hash12(fid + 3.1);
    if (fh > 0.9) {
      vec2 fo = fract(fc) - 0.5 - (hash22(fid) - 0.5) * 0.5;
      vec3 fcol = fh > 0.97 ? vec3(0.78, 0.76, 0.66) : fh > 0.935 ? vec3(0.74, 0.58, 0.12) : vec3(0.44, 0.3, 0.58);   // white, yellow, violet
      col = mix(col, fcol, (1.0 - smoothstep(0.07, 0.15, length(fo))) * fz);
    }
  }
  // fallen leaves: single leaves lying about, thick under broadleaves, a few blown out over the open grass; only near
  // enough to see (2 layers of 25 cm cells, a leaf ~12 cm long in some of them, faded out before they'd shimmer)
  float laa = max(length(fwidth(p * 4.0)), 1e-4);   // (taken outside the branches: derivatives need uniform control flow)
  float lz = (broad * 0.85 + 0.1 * (1.0 - canopy)) * (1.0 - uSand) * (1.0 - bare) * (1.0 - smoothstep(14.0, 30.0, camD));
  if (lz > 0.01) {
    for (int k = 0; k < 2; k++) {
      vec2 lc = p * 4.0 + float(k) * vec2(0.37, 0.61), lid = floor(lc) + float(k) * 17.0;
      float lh = hash12(lid + 11.7);
      if (lh > lz * 0.75) continue;
      vec2 hr = hash22(lid + 2.9);
      float ang = hr.x * 6.2831, ca = cos(ang), sa = sin(ang);
      vec2 lo = mat2(ca, -sa, sa, ca) * (fract(lc) - 0.5 - (hr - 0.5) * 0.35);
      float yy = lo.y / 0.24, hw = 0.12 * (1.0 - yy * yy) * (1.0 + 0.25 * yy);
      float m = smoothstep(-laa, laa, hw - abs(lo.x)) * step(abs(yy), 1.0) * (1.0 - smoothstep(0.06, 0.12, laa));
      float ci = fract(lh * 7.31 + hr.y * 3.7);
      vec3 lcol = ci < 0.3 ? vec3(0.36, 0.22, 0.09) : ci < 0.55 ? vec3(0.55, 0.4, 0.12) : ci < 0.75 ? vec3(0.5, 0.2, 0.07) : ci < 0.88 ? vec3(0.3, 0.2, 0.1) : vec3(0.24, 0.27, 0.08);
      lcol *= mix(0.45, 1.0, veg.a) * (0.8 + 0.5 * hr.y) * (1.0 - 0.25 * smoothstep(0.03, 0.0, abs(lo.x)));   // darker midrib
      col = mix(col, lcol, m * smoothstep(0.0, 0.25, lz));
    }
  }
#endif
  // sward: where grass grows (the same density the grass layer uses), the ground takes the colour of a dense stand
  // seen from above, so that where only the sparse far blades are drawn it doesn't read as pale earth - and the dense
  // near layer round the camera or vehicle has no ring. The same at every distance.
  if (under && bare < 1.0) {
    float sw = (smoothstep(0.30, 0.55, vnoise(p * 0.07)) * 0.85 + 0.15) * smoothstep(0.6, 1.2, wp.y) * (1.0 - max(max(gfx.r, gfx.g), gfx.b));
    sw *= (1.0 - smoothstep(0.3, 0.8, canopy) * 0.85) * (1.0 - bare);
    float dryR = smoothstep(0.5, 0.78, fld.g) * 0.7 + smoothstep(18.0, 30.0, wp.y) * 0.4;
    vec3 stand = mix(uPal[6], uPal[7], dryR) * (0.85 + 0.3 * n2);
    col = mix(col, stand, smoothstep(0.2, 0.7, sw) * 0.6);
  }
  col *= 1.0 - canopy * 0.18;   // the shade under a canopy
  float town = 0.0;
  for (int i = 0; i < 6; i++){
    vec2 fd = p - uFlags[i].xy; float d = dot(fd, fd);
    if (d >= 900.0) continue;   // (over 30 m off: none of it)
    float t = smoothstep(30.0, 14.0, sqrt(d)) * (0.55 + 0.4 * n2);
    town = max(town, t);
    col = mix(col, dirt * 0.9, t);
  }
  if (hd) hdMix(town, vec4(qDirt, hDirt.a));
  col = mix(col, stoneCol, stoneAmt);
  // snow (snowAmt, above): trampled grey where the ground is churned. Roads and tracks are drawn over it below (ploughed:
  // packed snow)
  if (snowAmt > 0.0) {
    vec4 hSnow = vec4(1.0, 1.0, 1.0, 0.5);
    if (hd && snowAmt > 0.0) { hSnow = hdGround(HD_SNOW, p); snowAmt = hdBlend(snowAmt, 0.15 + hSnow.a * 0.3 - gHh); hdMix(snowAmt, vec4(gHq, hSnow.a)); }   // (filling the hollows first: the stones and tussocks poke through)
    // colour: bright and clean, whiter on the drifts, a little dull and blue-grey in the hollows and old snow; the shade's
    // blue comes from the lighting (snowLit)
    vec3 snowCol = mix(vec3(0.5, 0.53, 0.58), vec3(0.62, 0.635, 0.66), smoothstep(0.25, 0.8, snowDrift * 0.6 + vnoise(p * 0.21) * 0.4)) * (0.97 + 0.04 * n3);
    snowCol = mix(snowCol, vec3(0.5, 0.49, 0.47), max(gfx.r, gfx.b) * 0.7);   // churned: grey slush
    snowCol *= hdK(hSnow);
    col = mix(col, snowCol, snowAmt);
    // the surface: smooth over the ground's bumps, soft rolling drifts and, in patches, wind-cut ripples (sastrugi)
    n = normalize(mix(n, vNormal, snowAmt * 0.85));
#ifndef T_LITE
    vec2 dg = vnoiseD(p * 0.09 + 5.0).yz;
    vec2 wd = vec2(0.8, 0.6), wq = vec2(-0.6, 0.8);
    float rip = sin(dot(p, wd) * 2.4 + vnoise(p * 0.35) * 7.0 + dot(p, wq) * 0.3) * smoothstep(0.45, 0.75, vnoise(p * 0.12 + 2.0));
    n = normalize(n - vec3(dg.x, 0.0, dg.y) * 0.35 * snowAmt + vec3(wd.x, 0.0, wd.y) * rip * 0.12 * snowAmt * dk);
    col *= 1.0 - snowAmt * (0.04 * smoothstep(0.4, 0.8, vnoise(p * 0.5 + 9.0)) - 0.03 * rip * dk);   // wind-packed crust and loose powder
#endif
  }
  // sand (sandAmt, above): paler on the crests, wind ripples across it near the camera
  if (sandAmt > 0.0) {
    vec4 hSand = vec4(1.0, 1.0, 1.0, 0.5);
    if (hd && sandAmt > 0.0) { hSand = hdGround(HD_SAND, p); sandAmt = hdBlend(sandAmt, 0.2 + hSand.a * 0.4 - gHh); hdMix(sandAmt, vec4(gHq, hSand.a)); }   // (drifted into the hollows between the stones first)
    vec3 sandC = mix(uPal[5] * 0.9, uPal[5] * vec3(1.12, 1.08, 1.0), smoothstep(0.3, 0.8, vnoise(p * 0.045 + 7.0))) * (0.94 + 0.1 * n3);
    // the ground's own grain in it (the detail texture's tone, sampled above, which the sand had painted over): mottled
    // at the metre scale, fine grit; pebbles showing through, more on the pan (its dark lines and bumps left out: on
    // sand they read as cracked mud)
    sandC *= (0.93 + 0.14 * n2) * mix(1.0, 0.92 + 0.16 * tone, dk) * hdK(hSand);
    float rip = sin(dot(p, vec2(0.83, 0.55)) * 3.4 + vnoise(p * 0.25) * 6.0), rip2 = 0.0, rk = 0.0, dkn = 0.0;
#ifndef T_LITE
    // wind ripples at two scales in patches, sharp-crested (the lee side steeper), coarse grains settling darker in the
    // troughs; the fine ones fade out sooner, before they'd shimmer
    dkn = 1.0 - smoothstep(12.0, 45.0, camD); rk = 0.35 + 0.65 * smoothstep(0.3, 0.65, vnoise(p * 0.05 + 17.0));
    float ph2 = dot(p, vec2(0.78, 0.63)) * 11.0 + rip * 0.8 + n3 * 2.5;
    float rf = fract(ph2 * 0.15915);
    rip2 = rf < 0.8 ? rf * 2.5 - 1.0 : 1.0 - (rf - 0.8) * 10.0;   // (a long gentle side up to the crest, a short steep one down)
    sandC *= 1.0 - (0.05 * (1.0 - rip) * rk + 0.08 * smoothstep(0.2, -0.6, rip2) * rk * dkn) * dk;
#endif
    col = mix(col, sandC, sandAmt);
    col = mix(col, stoneCol * vec3(1.05, 0.95, 0.82), stoneM * sandAmt * (0.07 + 0.25 * pan));
    // (the ground's bumps mostly smoothed away under the sand - left at full strength they read as pitted mud - its
    // grain left to the colour, the ripples to the relief)
    n = normalize(mix(n, vNormal, sandAmt * 0.75) + (vec3(0.83, 0.0, 0.55) * rip * 0.07 * dk + vec3(0.78, 0.0, 0.63) * rip2 * 0.14 * rk * dkn) * sandAmt);
  }
  // churned earth & tyre/tread ruts become mud
  float churn = max(gfx.r, gfx.b);
  vec3 mud = mix(vec3(0.20, 0.15, 0.10), vec3(0.11, 0.08, 0.055), uWet) * (0.85 + 0.3 * n3);
  if (hd && churn > 0.01) { vec4 t = hdGround(HD_MUD, p); mud *= hdK(t); hdMix(churn * 0.9 * (1.0 - uSand * 0.85), vec4(gHq, t.a)); }
  float dug = smoothstep(0.05, 0.6, gfx.b) * (1.0 - uSand * 0.85);
  if (dug > 0.0) { vec2 dg; mud = mix(mud, dugEarth(p, n3, dg), dug); n = normalize(n - vec3(dg.x, 0.0, dg.y) * dug * (1.0 - smoothstep(25.0, 60.0, camD))); }   // (turned over by shells: dark, in clods)
  col = mix(col, mud, churn * 0.9 * (1.0 - uSand * 0.85));   // (the desert's churned ground stays sand)
  // dirt roads: packed earth & gravel, two wheel ruts, a grassy crown, ragged verges
  float road = 0.0;
  // Verge noise can move the road edge by at most 0.25 m.
  if (rd < 2.5 && wp.y > -0.1) {
    road = (1.0 - smoothstep(1.55, 2.25, rd + (vnoise(p * 1.1) - 0.5) * 0.5)) * smoothstep(-0.1, 0.35, wp.y);
  }
  float rut = (1.0 - smoothstep(0.12, 0.36, abs(rd - 0.88))) * road;
  if (road > 0.0) {
    vec3 earth = vec3(0.37, 0.32, 0.25) * (0.82 + 0.3 * n3 + 0.12 * tone);
    if (hd) { vec4 t = hdGround(HD_ROAD, p); earth *= hdK(t); hdMix(road * (1.0 - uSnow * 0.7), vec4(gHq * 0.8, t.a)); }
    earth = mix(earth, vec3(0.45, 0.43, 0.39), smoothstep(0.6, 0.9, vnoise(p * 7.0)) * 0.5 * dk);    // gravel
    earth = mix(earth, earth * vec3(0.62, 0.55, 0.48), rut * 0.8);                                     // compacted, darker ruts
    earth = mix(earth, grass * 1.05, (1.0 - smoothstep(0.18, 0.42, rd)) * 0.55);                      // crown between the ruts
    earth = mix(earth, mix(vec3(0.5, 0.5, 0.52), vec3(0.3, 0.27, 0.24), rut), uSnow * 0.8);      // winter: ploughed, packed snow, darker ruts
    earth = mix(earth, uPal[5] * mix(vec3(0.95, 0.88, 0.78), vec3(0.75, 0.66, 0.55), rut), uSand * 0.7);   // desert: packed sand and grit
    col = mix(col, earth, road);
    n = normalize(mix(n, normalize(vNormal + vec3(dn.x, 0.0, dn.y) * 0.25), road * 0.7));
  }
  // farm fields: a crop to each, a grassy margin at the hedge line and a headland where the plough turns.
  // 0 ploughed (furrows), 1 young crop in rows, 2 stubble with straw swaths, 3 standing wheat (the grass layer grows
  // the stalks); combine and sprayer tramlines every 12 m on the cereal fields
  vec2 pdir; vec4 pl = plotAt(p, pdir);
  float pfw = clamp(fwidth(pl.y) * 2.2, 0.0, 1.0);   // across-field detail fades out where a pixel spans a furrow
  float field = 0.0;
  if (pl.w > -1.0) {
    float crop = floor(pl.z), ps = fract(pl.z) * 2.0, edgeN = (vnoise(p * 0.45) - 0.5) * 0.9;
    field = smoothstep(-0.25, 0.5, pl.w + edgeN);   // the soil runs right to the edge (no grassy margin)
    float head = smoothstep(3.5, 6.0, pl.w + edgeN * 1.5);
    vec3 soil = mix(vec3(0.25, 0.19, 0.13), vec3(0.3, 0.22, 0.15), ps) * (0.8 + 0.3 * n3);
    soil *= 0.9 + 0.2 * vnoise(p * 4.0) * dk * pk;   // clods
    if (hd) { vec4 t = hdGround(HD_SOIL, p); soil *= hdK(t); hdMix(field * (crop < 1.5 ? 1.0 : 0.4), vec4(gHq, t.a)); }
    float tl = abs(abs(fract(pl.y / 12.0 + ps) - 0.5) * 12.0 - 0.9);
    float tram = (1.0 - smoothstep(0.12, 0.32, tl)) * (1.0 - pfw) * head;
    vec3 fc;
    vec3 across = vec3(-pdir.y, 0.0, pdir.x);
    if (crop < 0.5) {   // ploughed: ridges and furrows, the headland worked across them
      float u = fract(pl.y / 0.9), ridge = sin(u * 6.2832);
      fc = soil * mix(1.0, 0.8 + 0.25 * ridge, (1.0 - pfw) * head);
      fc = mix(fc * 1.1, fc, head);
      n = normalize(n + across * cos(u * 6.2832) * 0.55 * (1.0 - pfw) * head * field);
    } else if (crop < 1.5) {   // young crop: leafy green rows on bare soil
      float u = fract(pl.y / 0.75), row = 1.0 - smoothstep(0.1, 0.3, abs(u - 0.5));
      float leaf = smoothstep(0.15, 0.45, vnoise(p * vec2(4.0) + 3.0));
      vec3 green = vec3(0.12, 0.21, 0.06) * (0.75 + 0.5 * vnoise(p * 2.3));
      fc = mix(soil * 1.12, green, mix(row * leaf, 0.45, pfw) * head);
      fc = mix(soil * 1.05, fc, head);   // the headland: bare, wheel-packed soil
    } else if (crop < 2.5) {   // stubble: pale straw in swaths, the soil showing in the tramlines
      vec3 straw = mix(vec3(0.42, 0.36, 0.22), vec3(0.5, 0.43, 0.26), ps) * (0.85 + 0.2 * n3);
      straw *= 0.92 + 0.12 * step(0.5, fract(pl.y / 2.4)) * (1.0 - pfw);   // swaths, each its own shade
      straw *= 0.9 + 0.15 * smoothstep(0.3, 0.7, fract(pl.y / 0.18)) * (1.0 - pfw) * dk;   // stalk rows
      fc = mix(straw, soil, tram * 0.8);
    } else {   // standing wheat: gold, a sheen rolling across it in the wind
      vec3 gold = mix(vec3(0.4, 0.32, 0.15), vec3(0.47, 0.37, 0.17), ps) * (0.85 + 0.25 * n3);
      gold *= 0.82 + 0.3 * vnoise(p * 0.12 - uDrift.xy * 0.25);
      gold = mix(gold, gold * vec3(0.8, 0.85, 0.7), smoothstep(0.55, 0.8, vnoise(p * 0.05 + 4.0)) * 0.5);   // greener, later-ripening patches
      fc = mix(gold, soil * 0.9, tram * 0.85);
    }
    col = mix(col, fc, field);
  }
  // the town's paved streets and square: granite setts in courses, with a kerb of long dressed stones along the edge
  float pd = (1.0 - roadS.g) * 4.0;   // 2 at the kerb line, less inside
  float paved = 1.0 - smoothstep(1.92, 2.08, pd);
  // toward the edge of town the setts give out raggedly into the gravel of the track running on (patches, then
  // scattered stones)
  vec2 sq = p / vec2(0.26, 0.18);
  if (paved > 0.0) {
    float townEdge = smoothstep(uTown.z, uTown.z - 8.0, distance(p, uTown.xy));
    paved *= smoothstep(0.0, 0.18, townEdge * 1.5 - 0.35 - 0.5 * vnoise(p * 0.9) - 0.25 * hash12(floor(sq)));
  }
  float aa = clamp(length(fwidth(sq)) * 1.6, 0.0, 1.0);   // joints fade out where a pixel holds several setts (outside the branch: derivatives)
  if (paved > 0.0) {
    vec2 q = sq;
    q.x += 0.5 * mod(floor(q.y), 2.0);   // courses in running bond
    vec2 id = floor(q), f = fract(q);
    float h = hash12(id);
    f += (hash22(id) - 0.5) * 0.12;   // hand-laid: no two setts quite square to the course
    float edge = min(min(f.x, 1.0 - f.x) * 1.44, min(f.y, 1.0 - f.y));
    float joint = (1.0 - smoothstep(0.03, 0.12, edge)) * (1.0 - aa);
    vec3 sett = mix(vec3(0.17, 0.165, 0.155), vec3(0.27, 0.25, 0.22), h) * (0.8 + 0.25 * n3 + 0.15 * tone) * (0.85 + 0.3 * vnoise(p * 0.6));
    sett *= 0.82 + 0.18 * smoothstep(0.0, 0.4, edge) * (1.0 - aa);   // domed tops catch the light, edges fall away
    sett = mix(sett, sett * vec3(0.85, 0.8, 0.7), smoothstep(0.55, 0.85, vnoise(p * 0.35 + 7.0)) * 0.6);   // worn, dirtier patches
    sett = mix(sett, sett * vec3(0.5, 0.48, 0.42), joint * 0.8);
    if (hd) {   // the photographed setts in place of the drawn ones, in the same stone
      vec4 t = hdGround(HD_SETTS, p);
      vec3 ph = vec3(0.22, 0.205, 0.185) * hdK(t) * (0.85 + 0.3 * vnoise(p * 0.6));
      ph = mix(ph, ph * vec3(0.85, 0.8, 0.7), smoothstep(0.55, 0.85, vnoise(p * 0.35 + 7.0)) * 0.6);
      sett = mix(sett, ph, uHd); hdMix(paved, vec4(gHq, t.a));
    }
    float kerb = smoothstep(1.45, 1.6, pd) * (1.0 - smoothstep(1.86, 1.95, pd));
    vec3 kc = vec3(0.4, 0.38, 0.35) * (0.85 + 0.2 * n3) * (1.0 - (1.0 - smoothstep(0.0, 0.05, abs(fract(p.x * 0.8 + p.y * 0.8) - 0.5) - 0.45)) * 0.35 * (1.0 - aa));
    sett = mix(sett, kc, kerb);
    col = mix(col, sett, paved);
    n = normalize(mix(n, vNormal, paved * 0.8));
  }
  // vehicle depot pads (asphalt bays, helipads): flat, sealed surfaces
  // (only the chunks round the bases: uPadCount is 0 for the rest, which skip it)
  vec4 pad = vec4(0.0);
  if (uPadCount > 0) pad = depotPad(p, n3, tone);
  col = mix(col, pad.rgb, pad.a);
  n = normalize(mix(n, normalize(vNormal + vec3(dn.x, 0.0, dn.y) * 0.08), pad.a));
  if (hd) n = normalize(n + gHp * (1.0 - pad.a) * uHd);   // the photographs' relief, mixed as their colours were
#ifdef T_BAKE   // colour and how much of it is snow; the normal's x and z, how much of the near detail lies on it, how it takes the wet
  outColor = vec4(max(col, 0.0), snowAmt);
  oGround = vec4(n.x * 0.5 + 0.5, n.z * 0.5 + 0.5, (1.0 - paved * 0.8) * (1.0 - pad.a * 0.8) * (1.0 - road * 0.5) * (1.0 - snowAmt * 0.85) * (1.0 - sandAmt * 0.6),
    0.55 + 0.45 * max(max(max(dirtAmt, town), churn), field) * (1.0 - pad.a * 0.8) * (1.0 - paved * 0.75));
#else
  // scorch
  col = mix(col, vec3(0.045, 0.04, 0.035) * (0.7 + 0.6 * n3), gfx.g * 0.9);
  // weather: wetness + puddles in flat, muddy, low spots
  float spec = 0.04 + stoneAmt * 0.08 * dk + snowAmt * 0.06, gloss = 16.0 + stoneAmt * 20.0 * dk + snowAmt * 14.0;
  float porous = max(max(max(dirtAmt, town), churn), field) * (1.0 - pad.a * 0.8) * (1.0 - paved * 0.75);
  spec += paved * 0.05; gloss += paved * 24.0;
  wetten(col, spec, gloss, uWet * (0.55 + 0.45 * porous));
  // the shore (3e): wet under the water and up a band the waves have washed, ragged at its top; and the swash - a thin
  // sheet of water running up the sand and back, each stretch of beach at its own moment, a lace of foam at its edge.
  // Not on ice (a frozen lake's shore is snow)
  float shoreH = wp.y - WATER_Y;
  if (shoreH < -0.025 && snowAmt < 0.5) {
    // under the water: what the swash below comes to there (the sheet over it wherever its edge is - the lowest edge is
    // ~0.009 m - and the rim gone), without its five noises: they had run on every pixel of a seabed in view
    wetten(col, spec, gloss, 1.0); spec = 1.0; gloss = 160.0; n = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.8));
  } else if (shoreH < 0.7 && snowAmt < 0.5) {
    float wash = 0.22 + 0.18 * vnoise(p * 0.6) + 0.04 * uWind.z / 10.0;
    float swing = 0.5 + 0.5 * sin(uTime * 0.55 + vnoise(p * 0.07) * 6.2831 + vnoise(p * 0.5) * 0.8);
    float run = (0.03 + 0.1 * swing * swing) * (0.7 + 0.05 * uWind.z);   // how high the sheet reaches now (m)
    float edge = run + (vnoise(p * 4.0 + uTime * 0.15) - 0.5) * 0.025;
    float sheet = 1.0 - smoothstep(edge - 0.012, edge, shoreH);
    float rim = sheet * smoothstep(edge - 0.03, edge - 0.008, shoreH) * smoothstep(0.3, 0.6, vnoise(p * 7.0 + uTime * 0.3) + 0.2) * (0.4 + 0.6 * swing);
    wetten(col, spec, gloss, max((1.0 - smoothstep(wash * 0.6, wash, shoreH)) * 0.9, sheet));
    if (sheet > 0.0) { spec = mix(spec, 1.0, sheet); gloss = mix(gloss, 160.0, sheet); n = normalize(mix(n, vec3(0.0, 1.0, 0.0), sheet * 0.8)); }
    col = mix(col, vec3(0.62, 0.62, 0.58), rim * 0.8);
  }
  float sun = snowAmt > 0.01 || uPuddles || dot(n, uSunDir) > 0.0 ? shadowAt(wp, n) : 1.0;   // (turned away from the sun: whatever it is, it lights nothing. Looked up once, lit once: a puddle only changes what's lit)
  vec3 pudRefl = vec3(0.0); float pudK = 0.0, pudCrest = 0.0;
#ifdef T_LITE
  // Keep nearby sky reflections and fade them out before the distant terrain.
  float puddle = 0.0;
  if (uPuddles && camD < 60.0 && slope < 0.08) {
    puddle = puddleCoverage(p, churn, pad.a, town, rut, slope) * (1.0 - smoothstep(35.0, 60.0, camD));
  }
#else
  float puddle = uPuddles ? puddleCoverage(p, churn, pad.a, town, rut, slope) : 0.0;
#endif
  if (puddle > 0.0) {
    vec3 v = normalize(uCamPos - wp);
    vec3 pn = vec3(0.0, 1.0, 0.0);
#ifndef T_LITE
    // raindrop rings: two staggered cell layers, each cell drops at its own moment and its ring spreads and fades
    vec2 rip = (vec2(vnoise(p * 3.0 + uDrift.xy * 0.5), vnoise(p * 3.0 + 5.0 - uDrift.xy * 0.4)) - 0.5) * 0.03 * uWind.z / 10.0;
    float crest = 0.0;
    if (uRain > 0.01 && camD < 40.0) {
      for (int L = 0; L < 2; L++) {
        vec2 rg = p * (4.0 + float(L) * 1.7) + float(L) * 0.5; vec2 id = floor(rg);
        vec2 r = hash22(id + float(L) * 17.0);
        float t = fract(uTime * (1.1 + r.y * 0.6) + r.x);
        vec2 dd = fract(rg) - 0.5 - (r - 0.5) * 0.5;
        float d = length(dd), R = t * 0.48;
        float ring = sin((d - R) * 42.0) * smoothstep(0.09, 0.0, abs(d - R)) * (1.0 - t) * (1.0 - t) * step(hash12(id + 3.7 + floor(uTime * (1.1 + r.y * 0.6) + r.x)), uRain);
        rip += dd / max(d, 1e-3) * ring * 0.35;
        crest += max(ring, 0.0);
      }
      rip *= 1.0 - smoothstep(20.0, 40.0, camD);
      crest *= 1.0 - smoothstep(10.0, 30.0, camD);
    }
    pn = normalize(vec3(rip.x, 1.0, rip.y));
    pudCrest = crest * puddle * 0.35;
#endif
    vec3 refl = skyColor(reflect(-v, pn));
    float fr = 0.25 + 0.75 * pow(1.0 - max(dot(pn, v), 0.0), 4.0);
    col = mix(col, col * 0.4, puddle);
    n = normalize(mix(n, pn, puddle));
#ifdef T_LITE
    float glossK = smoothstep(0.0, 0.15, puddle);
    spec = mix(spec, 0.9, glossK); gloss = mix(gloss, 120.0, glossK);
#else
    spec = 0.9; gloss = 120.0;
#endif
    pudRefl = refl; pudK = puddle * fr * 0.85;
  }
#ifdef T_NOLAMPS   // (where no lamp reaches - all day, and the ground far from any at night: renderer.drawTerrain)
  vec3 lit = sunLit(col, n, wp, spec, gloss, 1.0, sun);
#else
  vec3 lit = shadeSh(col, n, wp, spec, gloss, 1.0, sun);
#endif
  if (puddle > 0.0) {
    lit = mix(lit, pudRefl, pudK);
    lit += (uAmbSky * 0.5 + uSunColor * 0.1) * pudCrest;   // ring crests catch the light even under a flat grey sky
  } else
  lit = snowLitSh(lit, col, n, wp, snowAmt, p, sun);
  vec3 outL = fog(lit, wp);
#ifndef LAND   // (the level editor's alone: drawn there by the ground made for any land)
  if (uOverlay.x + uOverlay.y + uOverlay.z + uOverlay.w + uLine > 0.0) outL = editorOverlay(outL, vWorld, normalize(vNormal));
#endif
  outColor = vec4(outL, 1.0);
#endif
}`;
// The ground out of two pictures of it (T_BAKE's, renderer.bakeGround) in place of working it out: the phone's 60 fps steps
// (RELIEF_TOUCH's lean). What comes and goes is laid over them here: the near detail, ruts and scorch, the wet, light and haze
export const TERRAIN_BAKED_FS = TERRAIN_DEFS + /* glsl */ `
uniform sampler2D uGroundC, uGroundN;
void main(){
  vec3 wp = vWorld; vec2 p = wp.xz, guv = (p + uMapSize * 0.5) / uMapSize;
  vec4 c = texture(uGroundC, guv), g = texture(uGroundN, guv), gfx = texture(uGroundFx, guv);
  float dk = 1.0 - smoothstep(35.0, 140.0, distance(uCamPos, wp)), flatK = 1.0 - smoothstep(0.12, 0.3, 1.0 - vNormal.y);
  // the near detail in one tap: from above on flat ground, from the side the face turns to on steep, none where the one gives way to
  // the other (the picture alone, 0.2-0.3 m a texel, was a blur on a slope close by)
  vec3 dx = dFdx(wp), dy = dFdy(wp), fn = abs(cross(dx, dy)); float ax = step(fn.z, fn.x), up = step(0.5, flatK), k = abs(flatK * 2.0 - 1.0) * dk * g.b;
  vec2 du = up > 0.5 ? dx.xz * 0.29 : ax > 0.5 ? dx.zy * 0.23 : dx.xy * 0.19, dv = up > 0.5 ? dy.xz * 0.29 : ax > 0.5 ? dy.zy * 0.23 : dy.xy * 0.19;
  vec4 d = textureGrad(uDetail, up > 0.5 ? p * 0.29 : ax > 0.5 ? wp.zy * 0.23 : wp.xy * 0.19 + 0.4, du, dv);
  d.rgb = mix(d.rgb, vec3(0.5), d.a * 0.8 * (1.0 - up));   // (not its stones on a face: they were pocks)
  vec2 nx = g.xy * 2.0 - 1.0, t = (d.rg - 0.5) * k;
  vec3 n = normalize(vec3(nx.x, sqrt(max(1.0 - dot(nx, nx), 0.01)), nx.y) + (up > 0.5 ? vec3(t.x, 0.0, t.y) * 2.07 : -vec3(t.x * (1.0 - ax), t.y, t.x * ax) * 0.9));
  float tone = (d.b - 0.5) * k, snow = c.a;
  vec3 col = c.rgb * (1.0 + mix(0.8, 0.56, up) * tone);
  col = mix(col, mix(mix(mix(vec3(0.2, 0.15, 0.1), vec3(0.11, 0.08, 0.055), uWet), vec3(0.09, 0.066, 0.044) * (1.0 + 2.2 * tone), smoothstep(0.05, 0.6, gfx.b)), vec3(0.5, 0.49, 0.47), snow * 0.7 * (1.0 - gfx.b * 0.8)), max(gfx.r, gfx.b) * 0.9 * (1.0 - uSand * 0.85) * clamp(max(g.b * 2.0 - 1.0, snow), 0.0, 1.0));   // (under the roads and paving, whose near detail is half or less)
  col = mix(col, vec3(0.045, 0.04, 0.035), gfx.g * 0.9);
  float spec = 0.04 + snow * 0.06, gloss = 16.0 + snow * 14.0;
  wetten(col, spec, gloss, max(uWet * g.a, (1.0 - smoothstep(0.05, 0.3, wp.y - WATER_Y)) * (1.0 - snow)));
  float sun = snow > 0.01 || dot(n, uSunDir) > 0.0 ? shadowAt(wp, n) : 1.0;
#ifdef T_NOLAMPS
  vec3 lit = sunLit(col, n, wp, spec, gloss, 1.0, sun);
#else
  vec3 lit = shadeSh(col, n, wp, spec, gloss, 1.0, sun);
#endif
  outColor = vec4(fog(snowLitSh(lit, col, n, wp, snow, p, sun), wp), 1.0);
}`;
// The ground of the first picture on Direct3D, till the one for the map's land is compiled (renderer.js ownLand): the same colours in the
// same places - meadow, woods, rock, roads, fields, paving, snow, sand - without what is only seen close by: 1 s of its compiler where
// the simple ground (T_LITE) takes 2.4
export const TERRAIN_PLAIN_FS = TERRAIN_DEFS + /* glsl */ `
void main(){
  vec3 wp = vWorld; vec2 p = wp.xz, guv = (p + uMapSize * 0.5) / uMapSize, euv = p * uExt.xy + uExt.zw;
  float dk = 1.0 - smoothstep(35.0, 140.0, distance(uCamPos, wp)), slope = 1.0 - vNormal.y, flatK = 1.0 - smoothstep(0.12, 0.3, slope);
  vec4 d = texture(uDetail, p * 0.29), gfx = texture(uGroundFx, guv), fld = texture(uFields, guv), veg = texture(uVeg, euv);
  vec3 bump = vec3(d.r - 0.5, 0.0, d.g - 0.5) * 2.0 * dk * flatK, n = normalize(vNormal + bump);
  float tone = mix(0.5, d.b, dk * mix(0.15, 1.0, flatK)), n2 = vnoise(p * 0.7), n3 = vnoise(p * 3.1), green = 1.0 - uSand;
  vec3 col = mix(uPal[0], uPal[1], smoothstep(0.25, 0.75, fld.r)) * (0.8 + 0.35 * n2);
  col = mix(col, uPal[2], smoothstep(0.5, 0.78, fld.g) * 0.6);
  col = mix(col, vec3(0.07, 0.12, 0.045) * (0.85 + 0.3 * n2), (1.0 - smoothstep(1.5, 6.0, wp.y)) * 0.45 * green);
  col = mix(col, vec3(0.31, 0.29, 0.17) * (0.8 + 0.35 * n2), smoothstep(18.0, 30.0, wp.y) * 0.5);
  float conifer = smoothstep(0.15, 0.7, veg.r), canopy = max(conifer, smoothstep(0.15, 0.7, veg.g));
  col = mix(col, mix(vec3(0.21, 0.15, 0.07), vec3(0.2, 0.13, 0.075), conifer) * (0.75 + 0.5 * n3), canopy * 0.85);
  vec3 grass = col, dirt = uPal[3] * (0.78 + 0.4 * n3);
  float dirtAmt = max(smoothstep(0.07, 0.15, slope + (n2 - 0.5) * 0.1), smoothstep(0.56, 0.74, fld.a) * 0.75);
  float rockAmt = smoothstep(0.13, 0.26, slope + (n2 - 0.5) * 0.08);
  float beach = 1.0 - smoothstep(0.35, 1.3, wp.y - uRocky * 1.4 + n2 * 0.6);
  // (the rock's shades from two slanted cuts through space, at two sizes: over the plan, or by the height alone, a cliff was stripes)
  vec2 cut = vec2(dot(wp, vec3(0.62, 0.55, 0.24)), dot(wp, vec3(-0.3, 0.35, 0.72)));
  float bed = vnoise(cut * 0.11) * 0.55 + vnoise(cut * 0.47 + 5.0) * 0.45;
  col = mix(col, dirt, dirtAmt);
  col = mix(col, uPal[4] * (0.3 + 0.95 * bed), rockAmt);
  col = mix(col, mix(uPal[5], uPal[4] * 0.9, uRocky) * (0.9 + 0.15 * n3), beach) * mix(0.55, 1.0, smoothstep(-0.6, 0.25, wp.y));
  float bare = max(dirtAmt, beach);
  col *= 0.72 + 0.56 * tone;
  float sw = (smoothstep(0.30, 0.55, vnoise(p * 0.07)) * 0.85 + 0.15) * smoothstep(0.6, 1.2, wp.y) * (1.0 - max(max(gfx.r, gfx.g), gfx.b)) * (1.0 - canopy * 0.85) * (1.0 - bare);
  col = mix(col, mix(uPal[6], uPal[7], smoothstep(0.5, 0.78, fld.g) * 0.7 + smoothstep(18.0, 30.0, wp.y) * 0.4) * (0.85 + 0.3 * n2), smoothstep(0.2, 0.7, sw) * 0.6);
  float town = 0.0;
  for (int i = 0; i < 6; i++) town = max(town, smoothstep(30.0, 14.0, distance(p, uFlags[i].xy)));
  col = mix(col * (1.0 - canopy * 0.18), dirt * 0.9, town * (0.55 + 0.4 * n2));
  // the snow (the old snow on the high peaks above uSnowLine) and the drifted sand
  float hold = 1.0 - smoothstep(0.2, 0.42, slope + (n2 - 0.5) * 0.12), drift = vnoise(p * 0.035 + 11.0);
  float snowK = uSnowLine > 0.0 ? max(uSnow, smoothstep(uSnowLine, uSnowLine + 12.0, wp.y + (n2 - 0.5) * 12.0)) : uSnow;
  float snowAmt = snowK * smoothstep(0.42, 0.56, hold * (0.72 + 0.55 * drift) - canopy * 0.3 + (vnoise(p * 0.9 + 3.0) - 0.5) * 0.28 + (1.0 - hold) * smoothstep(0.55, 0.8, bed) * 0.5);
  float sandAmt = uSand * clamp((1.0 - smoothstep(0.17, 0.32, slope + (n2 - 0.5) * 0.1)) * (1.0 - smoothstep(0.55, 0.78, vnoise(p * 0.017 + 21.0) + n2 * 0.12) * 0.7) - canopy * 0.3, 0.0, 1.0);
  col = mix(col, mix(vec3(0.5, 0.53, 0.58), vec3(0.62, 0.635, 0.66), smoothstep(0.25, 0.8, drift)), snowAmt);
  col = mix(col, uPal[5] * (0.9 + 0.14 * n2), sandAmt);
  n = normalize(mix(n, vNormal, max(snowAmt * 0.85, sandAmt * 0.75)));
  float churn = max(gfx.r, gfx.b);
  col = mix(col, mix(mix(vec3(0.20, 0.15, 0.10), vec3(0.11, 0.08, 0.055), uWet) * (0.85 + 0.3 * n3), vec3(0.085, 0.062, 0.042) * (0.7 + 0.8 * n3), smoothstep(0.05, 0.6, gfx.b) * (1.0 - uSand * 0.85)), churn * 0.9 * (1.0 - uSand * 0.85));
  // roads and tracks with their ruts and crown, then the paving
  vec2 roadS = texture(uRoad, euv).rg;
  float rd = (1.0 - roadS.r) * 4.0, road = (1.0 - smoothstep(1.55, 2.25, rd + (n2 - 0.5) * 0.4)) * smoothstep(-0.1, 0.35, wp.y), rut = 1.0 - smoothstep(0.12, 0.36, abs(rd - 0.88));
  vec3 earth = vec3(0.37, 0.32, 0.25) * (0.82 + 0.3 * n3 + 0.12 * tone) * mix(vec3(1.0), vec3(0.7, 0.64, 0.58), rut);
  earth = mix(earth, grass, (1.0 - smoothstep(0.18, 0.42, rd)) * 0.55);
  earth = mix(earth, mix(vec3(0.5, 0.5, 0.52), vec3(0.3, 0.27, 0.24), rut), uSnow * 0.8);
  col = mix(col, mix(earth, uPal[5] * mix(0.87, 0.65, rut), uSand * 0.7), road);
  // a field in its crop's colour: ploughed, young, stubble, wheat
  vec2 pdir; vec4 pl = plotAt(p, pdir);
  float field = smoothstep(-0.25, 0.5, pl.w), crop = floor(pl.z);
  vec3 fc = crop < 0.5 ? vec3(0.25, 0.19, 0.13) : crop < 1.5 ? vec3(0.18, 0.2, 0.09) : crop < 2.5 ? vec3(0.44, 0.38, 0.23) : vec3(0.41, 0.33, 0.155);
  col = mix(col, fc * (0.8 + 0.3 * n3), field);
  float paved = 1.0 - smoothstep(1.92, 2.08, (1.0 - roadS.g) * 4.0);
  paved *= smoothstep(uTown.z, uTown.z - 6.0, distance(p, uTown.xy) + n2 * 3.0);
  col = mix(col, vec3(0.21, 0.2, 0.18) * (0.7 + 0.35 * n3 + 0.2 * tone), paved);
  // the vehicles' bays: asphalt, a helipad's pale disc
  if (uPadCount > 0) {
    int i = int(texelFetch(uPadIx, ivec2((p + uMapSize * 0.5) * ${1 / PAD_CELL}), 0).x) - 1;
    if (i >= 0) {
      vec4 P = uPads[i]; vec2 q = p - P.xy, u = vec2(cos(P.z), sin(P.z)), a = abs(vec2(dot(q, vec2(u.x, -u.y)), dot(q, u.yx))) - (P.w < 0.5 ? vec2(3.0, 4.7) : vec2(2.1, 3.3));
      float sd = P.w > 1.5 ? length(q) - 4.95 : max(a.x, a.y);
      col = mix(col, P.w > 1.5 ? vec3(0.34, 0.33, 0.31) : vec3(0.08, 0.08, 0.085), smoothstep(0.12, -0.12, sd));
    }
  }
  col = mix(col, vec3(0.045, 0.04, 0.035), gfx.g * 0.9);
  float spec = 0.04, gloss = 16.0;
  wetten(col, spec, gloss, max(uWet * 0.75, (1.0 - smoothstep(0.05, 0.3, wp.y - WATER_Y)) * (1.0 - snowAmt)));
  float sun = shadowAt(wp, n);
  outColor = vec4(fog(snowLitSh(shadeSh(col, n, wp, spec, gloss, 1.0, sun), col, n, wp, snowAmt, p, sun), wp), 1.0);
}`;

// ---------------- Instanced boxes (structures, soldiers, vehicles, debris) ----------------
// BOX_FS with all its materials is the longest program by far. Direct3D's compiler takes 15 s over it, and Chrome stands still until
// it's through if the page is left meanwhile, so there it's drawn by several (renderer.js BoxParts), each with the materials of one
// of these alone (MAT's numbers) and only the instances of them. Every material is in exactly one (test/instances.test.js). On a GTX 1080
// PC a part with no material takes 0.65 s, 24 and 0 0.7 more, 8 0.5, 3, 16 and 19 0.4, the others under 0.3: 1.3-2.5 s a part
export const BOX_PARTS = [[0, 1, 8, 16, 18], [2, 3, 17, 21, 25, 36], [11, 19, 24, 27], [4, 5, 6, 9, 12, 13, 14, 15, 26, 29, 30, 31, 33, 35], [7, 10, 20, 22, 23, 28, 32, 34]];
export const boxPart = (mats) => {
  let lo = 0, hi = 0; for (const m of mats) if (m < 32) lo |= 1 << m; else hi |= 1 << (m - 32);
  return `#define B_PART\n#define B_LO ${lo & 0x7fffffff}\n#define B_HI ${hi}\n#define B_MASK uvec2(${lo >>> 0}u, ${hi}u)\n`;
};
export const BOX_VS = /* glsl */ `
invariant gl_Position;   // (the buildings' depth pre-pass and their shading pass must put every pixel at the same depth)
layout(location=0) in vec3 aPosQ;      // a Blender mesh's: int16 normalized, [-1, 1] over its box (uQuant); a primitive's: metres
layout(location=1) in vec3 aNormalQ;   // a Blender mesh's: int8 normalized; a primitive's: float
uniform vec3 uQuant[2];   // the mesh's box: middle and half size (0 and 1 for primitives), both in one call a mesh
layout(location=2) in vec4 iM0; layout(location=3) in vec4 iM1; layout(location=4) in vec4 iM2; layout(location=5) in vec4 iM3;
layout(location=6) in vec4 iColor;
layout(location=7) in float aAO;   // baked per-vertex ambient occlusion (Blender meshes: a byte; 1 for primitives)
#ifdef SHEET
layout(location=8) in vec2 aUV;    // a sheet mesh's place on its texture sheet (SHEET_FS)
out vec2 vUV;
#endif
uniform mat4 uViewProj;
uniform float uSway;   // > 0: plants (ferns) bend in the wind, by height and reach from the root
uniform float uTime;
uniform vec4 uWind;
// the level editor's player camera (w 1): a face turned away from the eye at xyz is put outside the clip volume, as
// that player's GPU culls it while the frame is drawn from elsewhere; set only for box draws, whose faces are flat
// (every corner shares the face's normal, so the whole face goes). 0 in the game
uniform vec4 uCullEye;
// A box's half (renderer.js boxCorner, geometry.js cornerGeometry): the mesh has only the three faces on its + sides, and
// each box turns them to the eye (xyz, w 1) or the light (the way to it, w 0); 0 for every other mesh, which it leaves as
// it is. A tapered box can show more than three: it's written twice, the second time (iM3.w -1) for the other three
uniform vec4 uCorner;
out vec3 vWorld; out vec3 vNormal; out vec3 vLocal; out vec4 vColor; out vec3 vScale; out float vAO; out float vInfo;
void main(){
#ifdef B_PART   // (another part's material: outside the picture)
  int part = int(iColor.a + 0.5); uvec2 mine = B_MASK;
  if ((((part < 32 ? mine.x : mine.y) >> uint(part & 31)) & 1u) == 0u) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vWorld = vNormal = vLocal = vScale = vec3(0.0); vColor = vec4(0.0); vAO = vInfo = 0.0; return;
  }
#endif
  vec3 aPos = aPosQ * uQuant[1] + uQuant[0];
  vec3 aNormal = aNormalQ * inversesqrt(max(dot(aNormalQ, aNormalQ), 1e-8));
  vec3 cd = uCorner.xyz - iM3.xyz * uCorner.w;
  vec3 cs = step(0.0, vec3(dot(cross(iM1.xyz, iM2.xyz), cd), dot(cross(iM2.xyz, iM0.xyz), cd), dot(cross(iM0.xyz, iM1.xyz), cd))) * 2.0 - 1.0;
  if (iM3.w < 0.0) cs = -cs;
  if (cs.x * cs.y * cs.z < 0.0) { aPos = aPos.xzy; aNormal = aNormal.xzy; }   // (an odd number of mirrorings turns the faces inside out: two axes swapped turn them back)
  aPos *= cs; aNormal *= cs;
  vInfo = iM2.w;   // static walls: (condition+1)*1000 + building floor height; roofs: condition; floors: style
  mat4 M = mat4(vec4(iM0.xyz, 0.0), vec4(iM1.xyz, 0.0), vec4(iM2.xyz, 0.0), vec4(iM3.xyz, 1.0));
  vec3 p = aPos, nn = aNormal;
  vec2 tp = vec2(iM0.w, iM1.w);  // taper toward +Z
  if (tp.x != 0.0 || tp.y != 0.0) {
    vec2 sc = max(1.0 - tp * (aPos.z + 0.5), vec2(0.02));
    p.xy *= sc;
    nn = vec3(aNormal.x / sc.x, aNormal.y / sc.y, aNormal.z + aNormal.x * aPos.x * tp.x / sc.x + aNormal.y * aPos.y * tp.y / sc.y);
  }
  vec4 wp = M * vec4(p, 1.0);
  if (uSway > 0.0) {
    vec2 ip = iM3.xz;
    float k = (aPos.y * aPos.y + 0.3 * dot(aPos.xz, aPos.xz)) * uSway;
    float gust = 0.55 + 0.45 * sin(dot(ip, uWind.xy) * 0.23 - uTime * 1.3 + sin(ip.x * 0.11 + ip.y * 0.07) * 3.0);
    vec2 lean = uWind.xy * (0.05 + uWind.z * 0.012) * gust;
    vec2 flutter = vec2(sin(uTime * (1.9 + fract(ip.x * 0.37) * 0.8) + ip.y * 1.7 + aPos.x * 4.0), cos(uTime * (1.6 + fract(ip.y * 0.53) * 0.7) + ip.x * 1.3 + aPos.z * 4.0)) * (0.02 + uWind.z * 0.004);
    wp.xz += (lean + flutter) * k;
  }
  vWorld = wp.xyz;
  vScale = vec3(length(iM0.xyz), length(iM1.xyz), length(iM2.xyz));
  vec3 wn = mat3(M) * (nn / max(vScale * vScale, vec3(1e-8)));  // inverse-transpose for scaled shapes
  vNormal = dot(wn, wn) > 1e-24 ? normalize(wn) : vec3(0.0, 1.0, 0.0);
  vLocal = aPos + 0.5;
  vAO = aAO;
  vColor = iColor;
#ifdef SHEET
  vUV = aUV;
#endif
  gl_Position = uCullEye.w > 0.0 && dot(wn, uCullEye.xyz - wp.xyz) < 0.0 ? vec4(0.0, 0.0, 2.0, 1.0) : uViewProj * wp;
}`;

export const BOX_FS = /* glsl */ `
${COMMON}
#ifdef B_PART   // (boxPart: whether this program has material n)
#define HAS(n) (((n) < 32 && ((B_LO >> ((n) & 31)) & 1) == 1) || ((n) > 31 && ((B_HI >> ((n) & 31)) & 1) == 1))
#else
#define HAS(n) 1
#endif
in vec3 vWorld; in vec3 vNormal; in vec3 vLocal; in vec4 vColor; in vec3 vScale; in float vAO; in float vInfo;
uniform float uRound; // 1 for round primitives (no box edge wear)
uniform float uBackFaces; // > 0: back faces drawn magenta (the model lab's "back faces": culling is off for the dynamic shapes then)
layout(location=0) out vec4 outColor;
layout(location=1) out vec4 oMask;   // TAA's mask (renderer.maskTex; its layout: TAA_FS): uMask x reactive, y 1 held to the camera; drawn only where the pass turns it on
uniform vec2 uMask;
// stable per-part pattern coordinates (stick to moving soldiers/vehicles)
vec3 partCoord(){ return vLocal * vScale + vColor.rgb * 37.0; }
// ---- masonry & structure helpers (world-space, so patterns run continuously across wall blocks) ----
// running-bond brick: x = mortar mask, y = brick id hash, zw = position inside the brick (0..1)
vec4 brickCell(vec2 uv){
  vec2 b = uv / vec2(0.3, 0.1);
  b.x += floor(b.y) * 0.5;
  vec2 id = floor(b), f = fract(b);
  vec2 m = smoothstep(vec2(0.0), vec2(0.06, 0.16), f) * smoothstep(vec2(0.0), vec2(0.06, 0.16), 1.0 - f);
  return vec4(1.0 - m.x * m.y, hash12(id), f);
}
// Wall relief: a plaster skin with chipped patches exposing recessed brick and mortar, and its slope (d/du, d/dv) worked
// out with it from the same noise (vnoiseD) rather than from two more heights a centimetre off: those had been two thirds
// of what plaster cost, 2.4 ms of a town's 13 (an M1-class Mac at a phone's settings, four times its pixels).
// smoothstep's own slope
float dstep(float a, float b, float x){ float t = clamp((x - a) / (b - a), 0.0, 1.0); return 6.0 * t * (1.0 - t) / (b - a); }
// how chipped (x) and how fast that changes (yz)
vec3 chipsAt(vec2 uv, float extra){
  vec2 p = uv * 0.9 + 7.3, g = vec2(0.0); float s = 0.0, a = 0.5, k = 0.9;   // (fbm2 and its slope)
  for (int i = 0; i < 4; i++) { vec3 v = vnoiseD(p); s += a * v.x; g += a * k * v.yz; p = p * 2.03 + 17.1; a *= 0.5; k *= 2.03; }
  s = s / 0.9375 + extra;
  return vec3(smoothstep(0.6, 0.66, s), g / 0.9375 * dstep(0.6, 0.66, s));
}
// the slope of the wall's height; bc: brickCell(uv)
vec2 wallSlope(vec2 uv, vec3 chip, vec4 bc){
  vec3 a = vnoiseD(uv * 6.0), b = vnoiseD(uv * 15.0);
  float plaster = 0.35 + 0.07 * a.x + 0.025 * b.x;
  vec2 g = 0.42 * a.yz + 0.375 * b.yz;
  if (chip.x <= 0.0) return g;   // (most of most walls)
  vec3 c = vnoiseD(uv * 40.0); vec2 f = bc.zw, w = vec2(0.06, 0.16);
  vec2 u = smoothstep(vec2(0.0), w, f), v = smoothstep(vec2(0.0), w, 1.0 - f);
  vec2 d = vec2(dstep(0.0, w.x, f.x) * v.x - u.x * dstep(0.0, w.x, 1.0 - f.x), dstep(0.0, w.y, f.y) * v.y - u.y * dstep(0.0, w.y, 1.0 - f.y)) / vec2(0.3, 0.1);
  return mix(g, 0.1 * d * (u * v).yx + 0.8 * c.yz, chip.x) + (-0.1 * bc.x + 0.02 * c.x - plaster) * chip.yz;
}
// stencilled pseudo-lettering: a row of n 3x5 glyphs of height h starting at org (uv in metres)
float stencil(vec2 uv, vec2 org, float h, float n, float seed){
  vec2 p = (uv - org) / vec2(h * 0.7, h);
  if (p.y < 0.0 || p.y > 1.0 || p.x < 0.0 || p.x > n) return 0.0;
  float gi = floor(p.x);
  if (hash12(vec2(gi, seed)) > 0.82) return 0.0;                      // word gaps
  vec2 c = floor(fract(p) * vec2(4.0, 5.0));
  if (c.x > 2.5) return 0.0;                                           // spacing column
  return step(0.42, hash12(vec2(gi * 7.0 + c.x, c.y + seed * 3.1)));
}
// A turned building (shared/frames.js) lays its patterns along its own walls: its instances carry the frame's turn
// in the fraction of the material number (TURN_CODE in renderer.js), and the faces, fuv and bump tangents below
// are taken in its frame - (c, s): frame = (c x + s z, c z - s x) - while lighting stays in the world.
vec2 gTurn = vec2(1.0, 0.0);
vec3 toFrame(vec3 v){ return vec3(gTurn.x * v.x + gTurn.y * v.z, v.y, gTurn.x * v.z - gTurn.y * v.x); }
vec3 fromFrame(vec3 v){ return vec3(gTurn.x * v.x - gTurn.y * v.z, v.y, gTurn.y * v.x + gTurn.x * v.z); }
// face tangent frame for an axis-aligned box face (matches fuv), in the world
void faceFrame(vec3 an, out vec3 T, out vec3 B){
  if (an.x > 0.5) { T = vec3(0, 0, 1); B = vec3(0, 1, 0); }
  else if (an.y > 0.5) { T = vec3(1, 0, 0); B = vec3(0, 0, 1); }
  else { T = vec3(1, 0, 0); B = vec3(0, 1, 0); }
  T = fromFrame(T); B = fromFrame(B);
}
vec3 bump(vec3 n, vec3 an, float h0, float hu, float hv, float e, float k){
  vec3 T, B; faceFrame(an, T, B);
  return normalize(n - (T * (hu - h0) + B * (hv - h0)) / e * k);
}
${HD_GLSL}
${ROOM_GLSL}
void main(){
  oMask = vec4(uMask.x, 0.0, 0.0, -uMask.y);
  vec3 n = dot(vNormal, vNormal) > 1e-12 ? normalize(vNormal) : vec3(0.0, 1.0, 0.0);
  vec3 wp = vWorld;
#ifdef ONE_MAT
  const int mat = ONE_MAT;   // (a program for one material alone, the others' code left out by the compiler: renderer.js PROGRAMS)
#else
  int mat = int(vColor.a + 0.5);
#endif
  // Emissive surfaces and vehicle glass do not use the sun shadow.
  float sun = 1.0;
  if (mat != 7 && mat != 10) sun = shadowAt(mat == 35 ? wp + uSunDir * 1.6 : wp, n);   // (a canopy's fabric lets the sun through: looked for from over it, its own shadow is left out)
  // one way out, so fog, the sun and the point lights are compiled once (Direct3D inlines every call): a branch that
  // isn't lit like the rest sets outC / outA (alpha, premultiplied) and skips the common lighting
  vec3 outC = vec3(0.0), emit = vec3(0.0); float outA = -1.0;
  float turn = (vColor.a - float(mat)) * (3.14159265 / 0.24);
  if (turn != 0.0) gTurn = vec2(cos(turn), sin(turn));
  vec3 pn = toFrame(n), pw = toFrame(wp);   // the face and position its patterns are laid on (the world, but for a turned building)
  vec3 alb = vColor.rgb;
  float torn = 0.0, batter = 0.0; if (mat == 0) { torn = floor(alb.r * 0.5); alb.r -= torn * 2.0; batter = floor(torn / 64.0); torn -= batter * 64.0; }   // (a wall's torn sides: masonry.js TORN; and how battered it is, 0..3: scars.js)
  float spec = 0.05, gloss = 24.0, ao = 1.0, wetK = 1.0;
  vec3 an = abs(pn);
  vec2 fuv = an.x > 0.5 ? pw.zy : an.y > 0.5 ? pw.xz : pw.xy;
  vec3 ls = vLocal * vScale;
  vec2 luv = an.x > 0.5 ? ls.zy : an.y > 0.5 ? ls.xz : ls.xy;
  vec2 lsz = an.x > 0.5 ? vScale.zy : an.y > 0.5 ? vScale.xz : vScale.xy;
  vec2 ed = min(luv, lsz - luv);
  float edge = uRound > 0.5 ? 0.0 : 1.0 - smoothstep(0.0, 0.06, min(ed.x, ed.y));
  vec2 fdx = dFdx(fuv), fdy = dFdy(fuv);   // (the HD pack's taps, below: taken here, where every pixel runs)
  // (and the container's and bridge deck's: a derivative under the material branches is a gradient op there, and ANGLE
  // on Direct3D flattens the whole chain round it - every material's noise run for every pixel)
  vec3 dLx = dFdx(vLocal), dLy = dFdy(vLocal), dWx = dFdx(wp), dWy = dFdy(wp);
  // the surface's curvature where the pixel is (1/m, signed: + convex, an edge; - concave, a recess), from how fast the
  // normal turns against the step across the pixel: the weapons' worn edges and grime (no curvature is baked)
  vec3 dNx = dFdx(n), dNy = dFdy(n);
  float curv = (dot(dNx, dWx) + dot(dNy, dWy)) / max(dot(dWx, dWx) + dot(dWy, dWy), 1e-10);
#ifdef B_LITE
  // Every material in one go, for the first picture where the whole of this takes the browser half a minute (renderer.js LIGHT; it's
  // a second there): two looks at the noise and one pattern of courses for all of them, in their own colours, lit as ever
  float nz = vnoise(fuv * 1.4), fz = vnoise(fuv * 8.0), dark = 0.0, stagger = 0.5, wide = 0.05; vec2 cell = vec2(0.0);
  if (mat == 0) {
    float vi = vInfo > 50000.0 ? vInfo - 100000.0 : vInfo, cnd = vi > 500.0 ? floor((vi + 300.0) / 1000.0) - 1.0 : 1.0, hf = vi > 500.0 ? wp.y - (vi - (cnd + 1.0) * 1000.0) : 1.5;
    if (torn > 31.5) alb = vec3(0.46, 0.25, 0.16);   // (bare brick)
    else if (vInfo > 50000.0 && an.y < 0.5) { cell = vec2(0.22, 40.0); dark = 0.6; wide = 0.07; }   // a barn's boards
    else alb = mix(alb, cnd < 0.5 ? vec3(0.86, 0.8, 0.68) : vec3(0.62, 0.57, 0.48), 0.42) * (cnd > 1.5 ? 0.84 : 0.97);
    alb = mix(alb, cnd < 0.5 ? vec3(0.3, 0.2, 0.15) : vec3(0.17, 0.16, 0.14), (1.0 - smoothstep(0.42, 0.46, hf)) * 0.85);
    alb *= 1.0 - 0.3 * smoothstep(0.55, 0.85, nz) * step(0.5, cnd);
  } else if (mat == 1) {
    if (an.y > 0.5) { alb = (vInfo > 9.5 ? vColor.rgb * 0.91 : vec3(0.4, 0.18, 0.115)) * (0.72 + 0.28 * sin(fract(fuv.x * 4.6 + floor(fuv.y * 3.4) * 0.5) * 3.14159)); cell = vec2(0.217, 0.294); dark = 0.3; } else alb = vec3(0.21, 0.175, 0.13);
  } else if (mat == 2) { alb = vec3(0.41, 0.3, 0.165); cell = vec2(40.0, max(lsz.y, 0.01) * 0.25); dark = 0.5; }
  else if (mat == 3) { if (uRound < 0.5) { cell = an.y > 0.5 ? vec2(0.62, 0.36) : vec2(0.62, 0.19); dark = 0.5; wide = 0.2; } alb = mix(vec3(0.44, 0.39, 0.28), vec3(0.3, 0.31, 0.22), step(0.7, nz)); spec = 0.012; gloss = 6.0; }
  else if (mat == 7) { outC = alb * 3.0; outA = 1.0; }
  else if (mat == 10 || mat == 20 || mat == 32) {   // glass, water: the sky's two colours
    vec3 v = normalize(uCamPos - wp), rd = reflect(-v, n); float fr = 0.12 + 0.85 * pow(1.0 - abs(dot(n, v)), 4.0);
    outC = mix(mat == 20 ? vec3(0.03, 0.07, 0.06) * uAmbSky : vec3(0.02, 0.03, 0.04), mix(uSkyHor, uSkyZen, clamp(rd.y, 0.0, 1.0)), fr); outA = mat == 32 ? 0.35 : 1.0;
  } else if (mat == 11) { alb = vec3(0.05, 0.045, 0.04); emit = vec3(1.5, 0.36, 0.06) * smoothstep(0.82, 0.9, nz); }
  else if (mat == 19) alb = mix(vec3(0.035, 0.032, 0.03), vec3(0.3, 0.13, 0.05), smoothstep(0.42, 0.62, nz));
  else if (mat == 21) { cell = vec2(0.3, 0.17); dark = 0.6; wide = 0.1; }
  else if (mat == 36) { if (vInfo < 0.5) { cell = vec2(0.7, 0.42); dark = 0.35; wide = 0.05; } alb = mix(alb, vec3(0.17, 0.2, 0.09), smoothstep(0.5, 0.8, nz) * (an.y > 0.5 ? 0.8 : 0.4)); }
  else if (mat == 24) { cell = vec2(0.3, 40.0); dark = 0.28; wide = 0.25; stagger = 0.0; }
  else if (mat == 25) { cell = vec2(40.0, 0.24); dark = 0.6; }
  else if (mat == 27) { cell = vec2(0.44, 0.13); dark = 0.15; }
  else if (mat == 16) { if (vInfo > 1.5) alb *= n.y < -0.5 ? 0.6 : 0.8; else if (n.y > 0.5) { cell = vInfo > 0.5 ? vec2(0.33) : vec2(1.2, 0.14); dark = 0.45; ao = mix(0.65, 1.0, smoothstep(0.0, 0.5, min(ed.x, ed.y))); } }
  else if (mat == 5 || mat == 9 || mat == 15 || mat == 26 || mat == 29 || mat == 31 || mat == 33) { spec = 0.25; gloss = 36.0; }
  if (dark > 0.0) {   // courses: bricks, tiles, boards, bags - faded out as they get finer than a pixel
    vec2 c = fuv / cell; c.x += floor(c.y) * stagger; vec2 q = fract(c); q = min(q, 1.0 - q) * cell / min(cell.x, cell.y);
    alb *= 1.0 - dark * (1.0 - smoothstep(0.0, wide * 2.0, min(q.x, q.y))) * (1.0 - smoothstep(0.1, 0.5, max(length(dWx), length(dWy)) / min(cell.x, cell.y)));
    alb *= 0.9 + 0.2 * hash12(floor(c));
  }
  if (mat != 11 && mat != 33) alb *= 0.82 + 0.16 * nz + 0.16 * fz;
#else
  if (false) {}   // (each on its own, so that a program can be made with some of them alone: B_PART)
#if HAS(0)
  else if (mat == 0) { // plaster over brick: chips, base band, run-off, soot, bullet pocks, relief
    bool clad = vInfo > 50000.0;                                                 // a barn: weatherboarding over a stone plinth
    vec3 tint0 = alb;                                                            // the boards' own colour
    float vi = clad ? vInfo - 100000.0 : vInfo;
    float cnd = vi > 500.0 ? floor((vi + 300.0) / 1000.0) - 1.0 : 1.0;   // 0 kept-up, 1 weathered, 2 ruin
    float hf = vi > 500.0 ? wp.y - (vi - (cnd + 1.0) * 1000.0) : 1.5;     // height above the building floor
    float nice = 1.0 - step(0.5, cnd), ruin = step(1.5, cnd);
    float extra = smoothstep(0.6, 0.0, hf) * 0.18 * (1.0 - nice * 0.7) - nice * 0.16 + ruin * (0.1 + smoothstep(1.5, 4.0, hf) * 0.08);   // block edges are internal seams: no edge wear on walls
    extra += batter * 0.055;   // (shells have burst near: the render coming off)
    vec3 chips = chipsAt(fuv, extra); float chip = chips.x;
    float tear = 0.0;
    if (torn > 0.5) {   // a block knocked out beside this one: the render broken away along it, the brick inside bare (by side: 1 back along the wall, 2 on, 4 under, 8 over; 16 the wall runs along z, 32 bare brick)
      vec3 far = vScale - ls; bool alongZ = mod(floor(torn / 16.0), 2.0) > 0.5; float d = 9.0;
      float a = alongZ ? ls.z : ls.x, z = alongZ ? far.z : far.x;
      if (mod(torn, 2.0) > 0.5) d = min(d, a);
      if (mod(floor(torn / 2.0), 2.0) > 0.5) d = min(d, z);
      if (mod(floor(torn / 4.0), 2.0) > 0.5) d = min(d, ls.y);
      if (mod(floor(torn / 8.0), 2.0) > 0.5) d = min(d, far.y);
      float w = 0.06 + 0.5 * vnoise(fuv * 1.9 + 5.0) * vnoise(fuv * 4.3 + 1.7) + 0.07 * vnoise(fuv * 17.0);
      tear = torn > 31.5 || d < 0.004 ? 1.0 : 1.0 - smoothstep(w, w + 0.012, d);
      chip = max(chip, tear); chips = vec3(chip, chips.yz * (1.0 - tear));
    }
    vec4 bc = brickCell(fuv);
    vec2 slope = wallSlope(fuv, chips, bc);
    float soft = vnoise(fuv * 3.0);
    // plaster: tinted, mottled, sun-faded higher up
    vec3 plaster = mix(alb, vec3(0.62, 0.57, 0.48), 0.45) * (0.86 + 0.2 * soft + 0.05 * vnoise(fuv * 11.0));   // warm lime render
    plaster = mix(plaster, plaster * vec3(0.78, 0.72, 0.64), smoothstep(0.5, 0.85, vnoise(fuv * 0.55 + 4.0)) * 0.55);
    // indoors: each storey of a house painted or papered its own way, pale above, a darker dado below; the paper stained and hanging off in
    // strips where the house has been through something
    vec3 room = clad ? vec3(0.0) : roomOf(wp, n); float in0 = step(0.5, room.x);
    if (in0 > 0.5) {
      float h0 = hash12(vec2(room.x * 3.7, room.y * 5.1 + 1.3)), h1 = fract(h0 * 17.3), h2 = fract(h0 * 53.9), dado = 0.92 + 0.12 * step(0.5, h1), y = room.z;
      vec3 lime = mix(mix(vec3(0.84, 0.79, 0.67), vec3(0.76, 0.8, 0.73), h1), vec3(0.83, 0.75, 0.61), h2), low = mix(mix(vec3(0.5, 0.58, 0.48), vec3(0.64, 0.47, 0.37), step(0.35, h2)), vec3(0.5, 0.56, 0.62), step(0.7, h2));   // (pale on purpose: a soldier is seen against them)
      float px = max(length(dWx), length(dWy)), sharp = 1.0 - smoothstep(0.01, 0.045, px), line = smoothstep(0.035, 0.03 - min(px, 0.02), abs(y - dado));
      vec3 wall = lime * (0.9 + 0.14 * soft);
      if (h0 > 0.42 && uSand < 0.5) {   // paper: stripes, or sprigs set in rows
        vec3 pap = mix(mix(vec3(0.82, 0.74, 0.58), vec3(0.72, 0.78, 0.71), step(0.4, h1)), vec3(0.82, 0.68, 0.6), step(0.75, h1)), ink = pap * mix(vec3(0.8, 0.82, 0.78), vec3(0.85, 0.72, 0.66), h2);
        float fig;
        if (h2 < 0.5) fig = smoothstep(0.2, 0.24, abs(fract(fuv.x / 0.17) - 0.5)) * 0.7 + 0.3 * smoothstep(0.03, 0.0, abs(abs(fract(fuv.x / 0.17) - 0.5) - 0.13));
        else { vec2 g = vec2(fuv.x / 0.16, y / 0.19); g.x += 0.5 * mod(floor(g.y), 2.0); g = fract(g) - 0.5; float a = atan(g.y, g.x), d = length(g); fig = smoothstep(0.03, 0.0, d - 0.15 * (0.7 + 0.3 * cos(a * 5.0))) * 0.85 + 0.5 * smoothstep(0.015, 0.0, abs(g.x - 0.05 * sin(g.y * 9.0))) * step(g.y, 0.0); }
        pap = mix(pap, ink, mix(0.42, fig, sharp)) * (1.0 - 0.1 * smoothstep(0.02, 0.0, abs(fract(fuv.x / 0.53) - 0.5) * 0.53) * sharp);
        if (cnd + batter < 0.5) wall = pap;
        else {
        pap = mix(pap, pap * vec3(0.78, 0.69, 0.54), smoothstep(0.55, 0.8, vnoise(vec2(fuv.x * 0.9, y * 0.5) + h0 * 40.0)) * (0.35 + 0.35 * cnd));   // (damp)
        float off = vnoise(vec2(fuv.x * 2.6, y * 0.75) + h1 * 30.0) * 0.72 + vnoise(vec2(fuv.x * 11.0, y * 5.0)) * 0.28, gone = smoothstep(0.0, 0.012, off - (0.92 - 0.2 * min(cnd, 1.0) - 0.05 * batter));
        wall = mix(pap, wall * 0.9, gone); wall *= 1.0 - 0.4 * smoothstep(0.03, 0.0, abs(off - (0.935 - 0.2 * min(cnd, 1.0) - 0.05 * batter))) * sharp;
        }
      }
      wall = mix(wall, low * (0.85 + 0.2 * soft), step(y, dado)); wall = mix(wall, low * 0.6, line);
      plaster = mix(plaster, wall, 0.9);
    }
    vec3 brick = vec3(0.0);
    if (chip > 0.0) brick = mix(mix(vec3(0.42, 0.2, 0.13), vec3(0.56, 0.3, 0.19), bc.y) * (0.8 + 0.3 * vnoise(fuv * 25.0)), vec3(0.5, 0.48, 0.44) * (0.85 + 0.2 * vnoise(fuv * 60.0)), bc.x);     // and mortar
    if (tear > 0.0) {   // (the wall's inside: each brick its own burning, mortar dust over them, soot)
      float bk = fract(bc.y * 7.13);
      brick *= bk < 0.16 ? 0.62 : bk > 0.84 ? 1.16 : 0.9;
      brick = mix(brick, vec3(0.47, 0.4, 0.33) * (0.8 + 0.3 * bc.y), tear * (0.18 + 0.45 * smoothstep(0.4, 0.75, vnoise(fuv * 2.7 + 31.0))));
    }
    plaster = mix(plaster, mix(alb, vec3(0.86, 0.8, 0.68), 0.35) * (0.94 + 0.08 * soft), nice * 0.75 * (1.0 - in0));   // kept-up houses: fresh limewash
    plaster *= 1.0 - ruin * 0.12;
    alb = mix(plaster, brick, chip);
    alb *= mix(1.0, 0.7, smoothstep(0.02, 0.0, abs(chip - 0.5) - 0.45));                       // shadowed plaster lip at chip edges
    // dark painted base band with splashed mud
    float band = (1.0 - smoothstep(0.42, 0.46, hf)) * (1.0 - in0);
    alb = mix(alb, mix(mix(vec3(0.17, 0.16, 0.14), vec3(0.3, 0.2, 0.15), nice), alb * 0.6, chip), band * 0.85);   // nice: oxblood painted plinth
    alb = mix(alb, vec3(0.14, 0.11, 0.08), smoothstep(0.9, 0.0, hf + (vnoise(fuv * 6.0) - 0.5) * 0.5) * 0.6 * (1.0 - nice * 0.6) * (1.0 - 0.8 * in0));
    float floorLine = max(smoothstep(0.08, 0.0, abs(hf - 3.33)), smoothstep(0.08, 0.0, abs(hf - 6.53))) * step(3.0, hf) * 0.35 * (1.0 - in0);   // string courses between storeys
    alb *= 1.0 - floorLine * (1.0 - chip);
    // run-off streaks from above, rain-darkened when wet
    float streak = smoothstep(0.5, 0.95, vnoise(vec2(fuv.x * 7.0, fuv.y * 0.35)));
    alb *= 1.0 - streak * (0.18 + uWet * 0.25 * (1.0 - in0)) * (1.0 - nice * 0.6) * (1.0 - 0.5 * in0);
    alb *= 0.82 + 0.18 * vnoise(vec2(fuv.x * 0.5, wp.y * 0.9) + 21.0);
    alb = mix(alb, vec3(0.06, 0.055, 0.05), smoothstep(0.64 - ruin * 0.14, 0.95, vnoise(vec2(fuv.x * 2.2, fuv.y * 0.35) + 13.0)) * (0.5 - nice * 0.35 + ruin * 0.2 + batter * 0.1));   // soot (ruins: fire-blackened)
    // bullet & shrapnel pock marks (with a little crater relief)
    vec2 pg = fuv * 5.0; vec2 pid = floor(pg); vec2 pr = hash22(pid);
    float pd = length(fract(pg) - 0.25 - pr * 0.5);
    float hit = step(0.86 + nice * 0.11 - ruin * 0.06 - batter * (0.1 + nice * 0.035), hash12(pid + 3.7));
    float pock = hit * (1.0 - smoothstep(0.035, 0.06, pd));
    float rim = hit * smoothstep(0.035, 0.06, pd) * (1.0 - smoothstep(0.06, 0.12, pd));
    alb = mix(alb, vec3(0.12, 0.1, 0.09), pock);
    alb = mix(alb, alb * 1.2 + 0.04, rim * 0.5);
    { vec3 T, B; faceFrame(an, T, B); n = normalize(n - (T * slope.x + B * slope.y) * 0.045); }
    ao = mix(1.0, 0.7, chip * bc.x) * (1.0 - pock * 0.5);
    spec = 0.03 + chip * 0.02; gloss = 14.0;
    if (clad && an.y < 0.5 && hf > 0.45) {
      // vertical boards ~22 cm wide with dark gaps between, each its own shade, grain running up them; weathered
      // ones silvered and streaked, the odd board missing its paint
      float u = fuv.x / 0.22, bid = floor(u), bu = fract(u);
      float bh = hash12(vec2(bid, floor(vi)));
      vec3 wood = tint0 * 1.15 * (0.82 + 0.3 * bh) * (0.85 + 0.2 * vnoise(vec2(bid * 3.1, wp.y * 6.0)) + 0.1 * vnoise(vec2(fuv.x * 40.0, wp.y * 1.5)));
      wood = mix(wood, vec3(0.42, 0.4, 0.36) * (0.8 + 0.3 * bh), (0.25 + cnd * 0.25) * smoothstep(0.4, 0.8, vnoise(vec2(bid * 0.7, wp.y * 0.4) + 3.0)));   // weathered silver
      wood *= 1.0 - smoothstep(0.55, 0.95, vnoise(vec2(fuv.x * 3.0, wp.y * 0.3))) * 0.25;                                     // rain streaks
      float gap = 1.0 - smoothstep(0.0, 0.07, min(bu, 1.0 - bu));
      alb = mix(wood, vec3(0.05, 0.04, 0.03), gap * 0.85);
      alb = mix(alb, vec3(0.04, 0.035, 0.03), pock);   // bullet holes through the boards
      vec3 bn = fromFrame(an.x > 0.5 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0));                                             // across the boards
      n = normalize(vNormal + bn * (bu - 0.5) * 0.25 * (1.0 - gap));
      ao = 1.0 - gap * 0.4; spec = 0.03; gloss = 12.0;
    }
  }
#endif
#if HAS(1)
  else if (mat == 1) { // clay pantiles on top, weathered timber fascia on the sides
    if (an.y > 0.5) {
      vec2 tu = fuv * vec2(4.6, 3.4);
      vec2 tid = floor(vec2(tu.x + floor(tu.y) * 0.5, tu.y));
      vec2 tf = fract(vec2(tu.x + floor(tu.y) * 0.5, tu.y));
      float th = hash12(tid);
      float curve = sin(tf.x * 3.14159);                                  // rounded tile
      float lap = smoothstep(0.0, 0.85, tf.y);                            // each course laps over the next
      float h0 = curve * 0.5 + lap * 0.5;
      float hu = sin(fract(tf.x + 0.04) * 3.14159) * 0.5 + lap * 0.5;
      float hv = curve * 0.5 + smoothstep(0.0, 0.85, fract(tf.y + 0.04)) * 0.5;
      alb = mix(vec3(0.34, 0.15, 0.1), vec3(0.47, 0.22, 0.14), th) * (0.7 + 0.3 * vnoise(fuv * 8.0)) * (0.85 + 0.25 * hash12(tid + 9.0));
      alb *= 0.65 + 0.35 * curve;
      alb *= mix(0.55, 1.0, smoothstep(0.0, 0.12, tf.y));                // shadow under the lap
      float rNice = 1.0 - step(0.5, mod(vInfo, 10.0));
      if (vInfo > 9.5) alb = vColor.rgb * (0.74 + 0.34 * th) * (0.7 + 0.3 * vnoise(fuv * 8.0)) * (0.85 + 0.25 * hash12(tid + 9.0)) * (0.65 + 0.35 * curve) * mix(0.55, 1.0, smoothstep(0.0, 0.12, tf.y)); // (a roof's own colour: trim.js TILE_COLS)
      alb *= 1.0 + rNice * 0.12;
      alb = mix(alb, vec3(0.18, 0.2, 0.11), smoothstep(0.5, 0.8, fbm2(fuv * 0.8 + 2.0)) * (0.6 - rNice * 0.4));    // moss & lichen
      alb = mix(alb, vec3(0.08, 0.07, 0.06), smoothstep(0.55, 0.9, vnoise(fuv * 1.5 + 9.0)) * (0.55 - rNice * 0.35)); // soot, grime
      alb = mix(alb, alb * 0.6, smoothstep(0.4, 0.9, vnoise(vec2(fuv.x * 6.0, fuv.y * 0.8))) * 0.4);    // run-off streaks down the slope
      if (hash12(tid + 5.1) > 0.97 + rNice * 0.025) alb *= 0.35;           // cracked / missing tile
      n = bump(n, an, h0, hu, hv, 0.04, 0.08);
      spec = 0.08 + uWet * 0.3; gloss = 20.0;
    } else {
      float plank = fract(fuv.y * 6.0);
      alb = vec3(0.24, 0.2, 0.15) * (0.75 + 0.3 * vnoise(vec2(fuv.x * 2.0, fuv.y * 40.0))) * mix(0.7, 1.0, smoothstep(0.0, 0.15, plank));
      spec = 0.02;
    }
  }
#endif
#if HAS(2)
  else if (mat == 2) { // crates: planks with grain, frame battens, nail heads, worn edges
    float pv = luv.y / max(lsz.y, 0.01) * 4.0;
    float plank = fract(pv), pid = floor(pv);
    float grain = vnoise(vec2(luv.x * 1.5 + pid * 7.0, luv.y * 30.0)) * 0.3 + vnoise(vec2(luv.x * 0.4, luv.y * 90.0 + pid)) * 0.1;
    alb = vec3(0.47, 0.34, 0.19) * (0.72 + grain) * (0.85 + 0.25 * hash12(vec2(pid, floor(wp.x + wp.z))));
    alb *= 0.75 + 0.25 * smoothstep(0.0, 0.08, plank) * smoothstep(1.0, 0.92, plank);   // plank gaps
    float frame = 1.0 - smoothstep(0.08, 0.12, min(ed.x, ed.y));
    alb = mix(alb, vec3(0.32, 0.22, 0.12) * (0.8 + grain), frame);
    vec2 nl = vec2(fract(luv.x / max(lsz.x, 0.01) * 2.0 + 0.25), plank);
    float nail = (1.0 - smoothstep(0.015, 0.03, length((nl - vec2(0.5)) * vec2(lsz.x * 2.0, 0.25)))) * (1.0 - frame);
    alb = mix(alb, vec3(0.12, 0.11, 0.1), nail);
    alb = mix(alb, vec3(0.2, 0.17, 0.12), smoothstep(0.6, 0.9, vnoise(luv * 2.0 + 3.0)) * 0.35);  // grime
    // steel corner brackets and spray-stencilled markings on the sides
    float corner = step(min(ed.x, ed.y), 0.09) * step(max(ed.x, ed.y), 0.16);
    alb = mix(alb, vec3(0.13, 0.13, 0.12) * (0.8 + 0.4 * vnoise(luv * 30.0)), corner);
    if (an.y < 0.5) {
      float seed = floor(wp.x * 3.0 + wp.z * 5.0);
      float txt = max(stencil(luv, vec2(lsz.x * 0.18, lsz.y * 0.55), 0.07, 6.0, seed), stencil(luv, vec2(lsz.x * 0.18, lsz.y * 0.38), 0.05, 8.0, seed + 1.0));
      alb = mix(alb, vec3(0.05, 0.05, 0.045), txt * (0.75 + 0.25 * vnoise(luv * 40.0)) * (1.0 - corner));
    }
    float h0 = smoothstep(0.0, 0.08, plank) * smoothstep(1.0, 0.92, plank) + frame * 0.6;
    n = bump(n, an, h0, h0, smoothstep(0.0, 0.08, fract(pv + 0.05)) * smoothstep(1.0, 0.92, fract(pv + 0.05)) + frame * 0.6, 0.05, 0.03);
    spec = 0.03; gloss = 10.0;
  }
#endif
#if HAS(3)
  else if (mat == 3) { // sandbags: stacked, bulging burlap bags with seams, dirt and wear
    if (uRound > 0.5) { // individual bag mesh (renderer.writeBags): vInfo = course + random
      vec3 q = vLocal - 0.5;
      float course = floor(vInfo), h = fract(vInfo) / 0.9;
      alb = h < 0.7 ? mix(vec3(0.47, 0.41, 0.29), vec3(0.4, 0.36, 0.26), h / 0.7) : mix(vec3(0.31, 0.32, 0.22), vec3(0.27, 0.28, 0.19), (h - 0.7) / 0.3);  // khaki & olive
      vec3 tp = wp * 1.0;
      vec2 wv = an.x > 0.5 ? tp.zy : an.y > 0.5 ? tp.xz : tp.xy;
      float weave = sin(wv.x * 380.0) * sin(wv.y * 380.0);
      alb *= 0.86 + 0.16 * vnoise(wv * 45.0 + h * 7.0) + 0.06 * weave;                    // burlap weave & fibre
      float ends = smoothstep(0.32, 0.47, abs(q.x));                                        // gathered, tied-off ends
      float crimp = sin(atan(q.z, q.y) * 14.0 + h * 6.0) * ends;
      alb *= 1.0 - ends * 0.3 + crimp * 0.06;
      float wr = vnoise(vec2(q.x * 9.0 + h * 5.0, q.y * 5.0 + q.z * 7.0));                  // slack wrinkles
      alb *= 0.9 + 0.16 * wr;
      alb *= mix(1.0, 0.72, smoothstep(0.05, -0.45, q.y));                                  // underside in its own shadow
      alb = mix(alb, vec3(0.23, 0.18, 0.12), smoothstep(0.55, 0.85, vnoise(wv * 2.5 + h * 9.0)) * 0.5);   // soil stains
      float low = smoothstep(2.5, 0.0, course + q.y + 0.5);                                 // bottom courses: splashed mud
      alb = mix(alb, vec3(0.16, 0.12, 0.085), low * (0.45 + 0.3 * vnoise(wv * 6.0)));
      if (h > 0.93) alb = mix(alb, vec3(0.3, 0.26, 0.2), 0.45 * smoothstep(0.25, 0.0, length(q.xy - vec2(0.1, 0.15))));   // torn, spilling sand
      // soft normal detail: wrinkles and crimp folds
      vec3 dn = vec3(vnoise(q.xy * 11.0 + h) - 0.5, vnoise(q.yz * 11.0 + 3.0) - 0.5, vnoise(q.zx * 11.0 + 7.0) - 0.5);
      n = normalize(n + dn * 0.35 + vec3(0.0, crimp * 0.12, 0.0) + vec3(weave * 0.03));
      ao = mix(0.55, 1.0, smoothstep(-0.5, 0.2, q.y)) * (1.0 - ends * 0.2);
      spec = 0.012; gloss = 5.0; wetK = 0.25;
    } else {
    vec2 bsz = an.y > 0.5 ? vec2(0.62, 0.36) : vec2(0.62, 0.19);
    vec2 b = fuv / bsz;
    float course = floor(b.y);
    b.x += course * 0.5 + (hash12(vec2(course, 3.3)) - 0.5) * 0.3;     // uneven stacking
    vec2 bid = floor(b), f = fract(b) - 0.5;
    float r2 = dot(f * vec2(1.7, 2.0), f * vec2(1.7, 2.0));
    float pillow = sqrt(max(0.0, 1.0 - r2));                              // bag bulge
    float e = 0.03;
    vec2 fu = fract(b + vec2(e, 0.0)) - 0.5, fv = fract(b + vec2(0.0, e)) - 0.5;
    float hu = sqrt(max(0.0, 1.0 - dot(fu * vec2(1.7, 2.0), fu * vec2(1.7, 2.0))));
    float hv = sqrt(max(0.0, 1.0 - dot(fv * vec2(1.7, 2.0), fv * vec2(1.7, 2.0))));
    float h = hash12(bid);
    alb = h < 0.7 ? mix(vec3(0.5, 0.44, 0.31), vec3(0.42, 0.38, 0.27), h / 0.7) : mix(vec3(0.33, 0.34, 0.24), vec3(0.28, 0.3, 0.2), (h - 0.7) / 0.3);  // khaki & olive bags
    float weave = sin(fuv.x * 420.0) * sin(fuv.y * 420.0);
    alb *= 0.82 + 0.2 * vnoise(fuv * 60.0) + 0.07 * weave;               // burlap weave
    alb *= 0.45 + 0.6 * pillow;                                            // crevices between bags
    alb = mix(alb, alb * 0.55, smoothstep(0.42, 0.48, abs(f.x)) * 0.6);   // tied-off ends / seams
    alb = mix(alb, vec3(0.24, 0.19, 0.13), smoothstep(0.5, 0.85, vnoise(fuv * 3.0 + h * 9.0)) * 0.5);   // mud & soil stains
    float low = an.y < 0.5 ? smoothstep(0.55, 0.0, ls.y) : 0.0;          // lower courses: splashed mud, damp
    alb = mix(alb, vec3(0.17, 0.13, 0.09), low * (0.55 + 0.25 * vnoise(fuv * 7.0)));
    alb *= 1.0 - low * uWet * 0.3;
    if (hash12(bid + 2.3) > 0.94) alb = mix(alb, vec3(0.3, 0.26, 0.2), 0.5 * smoothstep(0.3, 0.0, length(f - vec2(0.15, 0.1))));  // torn, spilling
    n = bump(n, an, pillow + weave * 0.015, hu, hv, e * bsz.x, 0.14);
    ao = 0.6 + 0.4 * pillow;
    spec = 0.02; gloss = 8.0; wetK = 0.25;
    }
  }
#endif
#if HAS(4)
  else if (mat == 4) { // plain fabric: weave, folds, grime
    vec3 q = partCoord();
    alb *= 0.82 + 0.22 * vnoise(q.xy * 11.0 + q.z * 5.0) + 0.08 * vnoise(q.zy * 40.0);
    alb = mix(alb, vec3(0.16, 0.13, 0.09), smoothstep(0.55, 0.85, vnoise(q.xz * 3.0 + 7.0)) * 0.45);
    spec = 0.02; gloss = 8.0;
  }
#endif
#if HAS(35)
  else if (mat == 35) { // a parachute canopy (canopy.js): thin fabric between sewn ribs, creased where it's gathered to them, the sun shining through
    vec3 q = vLocal - 0.5;   // (x across the cell, z along its chord)
    float rx = abs(q.x), wpx = length(dLx) + length(dLy), rib = smoothstep(0.462 - wpx, 0.485, rx) * 0.03 / (0.03 + wpx), near = smoothstep(0.02, 0.004, wpx);   // (a seam under a pixel wide: as much fainter)
    float crease = (vnoise(vec2(q.z * 34.0 + vInfo * 5.3, q.x * 2.5)) - 0.5) * smoothstep(0.12, 0.5, rx);
    float tape = near * smoothstep(0.007 + wpx, 0.004, min(abs(q.z + 0.34), min(abs(q.z + 0.1), abs(q.z - 0.12)))) * step(q.y, 0.0);   // (bands across it where the lines are sewn on)
    alb *= (0.9 + 0.16 * vnoise(q.xz * vec2(5.0, 9.0) + vInfo * 3.1)) * (1.0 + crease * 0.5) * (1.0 - 0.07 * near * step(0.5, fract(q.x * 60.0)) - 0.07 * near * step(0.5, fract(q.z * 60.0)));
    alb *= 1.0 - max(rib * 0.42, tape * 0.22);
    n = normalize(n + vec3(uSunDir.z, 0.0, -uSunDir.x) * crease * 0.55 + (vnoise(q.xz * 7.0 + vInfo) - 0.5) * 0.16);
    emit = mix(vec3(dot(alb, vec3(0.3, 0.6, 0.1))), alb, 0.7) * 0.6 * uSunColor * max(-dot(n, uSunDir), 0.0) * sun * 0.75 * (1.0 - max(rib * 0.7, tape * 0.35)) * vAO;
    spec = 0.05; gloss = 14.0;
  }
#endif
#if HAS(33)
  else if (mat == 33) { // brass (spent cases): bright metal, its colour in what it reflects (below)
    spec = 1.2; gloss = 160.0; wetK = 0.0;
  }
#endif
#if HAS(5)
  else if (mat == 5) { // gun metal / steel: matte, worn bright edges, pitting
    vec3 q = partCoord();
    spec = 0.3; gloss = 42.0;
    alb *= 0.8 + 0.3 * mix(vnoise(q.xy * 25.0 + q.z * 13.0), 0.5, smoothstep(0.012, 0.04, max(length(dWx), length(dWy))));   // (finer than a pixel: its average)
    alb += edge * 0.05 * vec3(0.9, 0.85, 0.75);
    if (vInfo > 76.5 && vInfo < 78.0) {   // a red barrel (FUEL_INFO): the yellow flammable triangle three times round it, between its hoops
      vec3 b = vLocal - 0.5;
      float a = atan(b.z, b.x) / 2.0943951;
      vec2 t = vec2(-(a - floor(a + 0.5)) * 2.0943951 * 0.29, b.y - 0.405);   // metres from the triangle's middle, right and up as seen
      float px = max(0.5 * (length(dLx) + length(dLy)), 0.0008);
      float tri = max(max(-t.y, abs(t.x) * 0.866 + t.y * 0.5) - 0.082, length(t) - 0.15);   // < 0 inside, its corners rounded
      float f = (t.y + 0.048) / 0.115;   // the flame: 0 its foot .. 1 its tip
      float fw = 0.036 * sqrt(clamp(f * 4.0, 0.0, 1.0)) * pow(clamp(1.0 - f, 0.0, 1.0), 0.8);
      float flame = max(abs(t.x - 0.012 * sin(f * 5.5) * f) - fw, max(-f, f - 1.0) * 0.115);
      float g = (t.y + 0.042) / 0.05;    // the light heart of it
      flame = max(flame, 0.015 * sqrt(clamp(g * 4.0, 0.0, 1.0)) * clamp(1.0 - g, 0.0, 1.0) - abs(t.x + 0.004) - 0.0005);
      float bar = max(abs(t.x) - 0.05, abs(t.y + 0.058) - 0.0045);
      float ink = 1.0 - smoothstep(-px, px, min(min(flame, bar), -(tri + 0.013)));
      float on = (1.0 - smoothstep(-px, px, tri)) * (1.0 - 0.55 * smoothstep(0.78, 0.88, vnoise(q.xy * 45.0 + q.z * 31.0)));   // (scuffed)
      alb = mix(alb, mix(vec3(0.95, 0.64, 0.03), vec3(0.012), ink) * (0.85 + 0.2 * vnoise(q.xy * 14.0 + q.z * 9.0)), on);
      alb = mix(alb, vec3(0.02, 0.018, 0.016), clamp(vInfo - 77.0, 0.0, 1.0));   // charred as it burns
    }
  }
#endif
#if HAS(6)
  else if (mat == 6) { // skin: uneven tone, sweat sheen, dirt smudges
    vec3 q = partCoord();
    alb *= 0.88 + 0.18 * vnoise(q.xy * 18.0 + q.z * 9.0);
    alb = mix(alb, vec3(0.2, 0.15, 0.1), smoothstep(0.6, 0.9, vnoise(q.zy * 6.0 + 3.0)) * 0.5);
    spec = 0.12; gloss = 22.0;
  }
#endif
#if HAS(7)
  else if (mat == 7) {
    outC = alb * 3.0; outA = 1.0;
  }
#endif
#if HAS(8)
  else if (mat == 8) { // cast concrete: pores, form-board lines, cracks, water stains
    // each fades to its own average as it gets finer than a pixel (px: metres a pixel covers): drawn whole at any
    // distance, the pores alone had covered a dam 130 m off with black specks
    float px = max(length(dWx), length(dWy)), fine = 1.0 - smoothstep(0.006, 0.02, px), mid = 1.0 - smoothstep(0.03, 0.1, px);
    alb *= 0.8 + 0.25 * mix(0.5, vnoise(fuv * 6.0), mid) + 0.06 * mix(0.5, vnoise(fuv * 45.0), fine);
    alb *= 1.0 - 0.12 * mix(0.04, step(0.96, fract(fuv.y * 3.3)), 1.0 - smoothstep(0.01, 0.04, px));   // formwork seams
    float crack = 1.0 - smoothstep(0.0, 0.02, abs(fbm2(fuv * 1.4 + 5.0) - 0.5));
    alb = mix(alb, alb * 0.45, mix(0.06, crack, 1.0 - smoothstep(0.02, 0.07, px)) * 0.8);
    alb = mix(alb, alb * vec3(0.8, 0.78, 0.72), mix(0.25, smoothstep(0.5, 0.9, vnoise(vec2(fuv.x * 4.0, fuv.y * 0.6))), mid) * 0.5);
    float pore = mix(0.07, step(0.93, hash12(floor(fuv * 70.0))), fine);
    alb *= 1.0 - pore * 0.35;
    if (vInfo < -0.5 && an.y < 0.72) {   // the landmarks (a dam, cooling towers): poured in lifts, each its own shade, and water run down them for years
      float lift = fuv.y / 3.0, lf = abs(fract(lift) - 0.5), lw = 0.012 + px / 3.0;
      alb *= 0.93 + 0.12 * hash12(vec2(floor(lift), 3.0)) + 0.05 * vnoise(vec2(fuv.x * 0.12, fuv.y * 0.3));
      alb *= 1.0 - 0.3 * smoothstep(0.5 - lw * 1.5, 0.5, lf) * min(1.0, 0.03 / lw);
      float run = smoothstep(0.52, 0.85, vnoise(vec2(fuv.x * 0.55, fuv.y * 0.035))) * (0.6 + 0.4 * vnoise(vec2(fuv.x * 2.1, fuv.y * 0.09) + 7.0));
      alb = mix(alb, alb * vec3(0.66, 0.64, 0.6), run * 0.75);
    }
    spec = 0.03; gloss = 12.0;
  }
#endif
#if HAS(9)
  else if (mat == 9) { // vehicle armour: faded camo, chipped paint, rust streaks, mud, dust
    vec3 q = partCoord();
    vec2 cu = luv + q.z * 0.37;
    float camo = smoothstep(0.47, 0.53, fbm2(cu * 0.5));
    alb *= mix(1.0, 0.68, camo);
    alb *= 0.86 + 0.2 * vnoise(cu * 6.0);                                   // faded, uneven paint
    vec2 pl = fract(luv * 0.9);
    alb *= 1.0 - step(0.975, max(pl.x, pl.y)) * 0.3;                       // panel seams
    float chip = smoothstep(0.7, 0.76, vnoise(cu * 9.0 + 3.0)) * (0.35 + edge);
    alb = mix(alb, vec3(0.07, 0.065, 0.06), clamp(chip, 0.0, 1.0));           // bare steel
    float streak = smoothstep(0.55, 0.9, vnoise(vec2(cu.x * 14.0, cu.y * 0.6))) * (an.y < 0.5 ? 1.0 : 0.0);
    alb = mix(alb, vec3(0.2, 0.11, 0.05), streak * 0.4);                    // rust / oil run-off
    float mud = smoothstep(0.9, 0.0, ls.y + (vnoise(cu * 2.5) - 0.5) * 0.6) * (an.y < 0.5 ? 1.0 : 0.4);
    alb = mix(alb, mix(vec3(0.21, 0.17, 0.12), vec3(0.11, 0.085, 0.06), uWet), mud * 0.8);
    if (n.y > 0.6) alb = mix(alb, vec3(0.42, 0.38, 0.31), (0.25 + 0.3 * vnoise(cu * 3.0)) * (1.0 - uWet)); // dust on top
    spec = 0.1 + chip * 0.25; gloss = 26.0;
    alb += edge * 0.03;
  }
#endif
#if HAS(32)
  else if (mat == 32) { // an optic's coated glass (first person, blended: renderer vmGlassShapes): nearly clear face on, the
    // coating's tint (the instance's colour) and the sky's reflection growing toward a grazing look, the sun's glint
    vec3 v = normalize(uCamPos - wp);
    float nv = abs(dot(n, v)), fr = pow(1.0 - nv, 4.0);
    vec3 nn = dot(n, v) < 0.0 ? -n : n;
    // one sky lookup (BOX_FS inlines every call): a window's reflection; a scope lens's view through it (below)
    vec3 rd = reflect(-v, nn), sk = skyColor(vInfo > 0.5 ? -v : rd);
    vec3 c = mix(alb * 0.6, sk, 0.35 + 0.65 * fr) + uSunColor * pow(max(dot(nn, normalize(v + uSunDir)), 0.0), 300.0) * 1.5;
    float a = clamp(0.1 + 0.55 * fr, 0.0, 0.75);
    if (vInfo > 0.5) {   // a scope's lens (info 1): its tube is closed behind the glass, so the lens shows what lies beyond it -
      // the sky the way the eye looks through it, brightest in the middle (the exit pupil) and darkening to the rim, a
      // faint cool coating, the sky's two colours reflected toward a grazing look and the sun's glint
      vec2 q = (vLocal.xy - 0.5) * 2.0;   // (the unit disc across the bore, vLocal 0..1: 1 at its rim)
      float rim = smoothstep(0.35, 0.95, length(q));
      vec3 refl = mix(uSkyHor, uSkyZen, clamp(rd.y, 0.0, 1.0));
      c = sk * mix(vec3(1.0), alb * 2.6, 0.25) * (0.8 - 0.65 * rim) + refl * (0.06 + 0.45 * fr) + uSunColor * pow(max(dot(nn, normalize(v + uSunDir)), 0.0), 120.0) * 2.0;
      a = 0.92;
    }
    outC = c; outA = a;
  }
#endif
#if HAS(10)
  else if (mat == 10) { // glass / canopy
    vec3 v = normalize(uCamPos - wp);
    float fr = 0.1 + 0.9 * pow(1.0 - max(dot(n, v), 0.0), 3.0);
    vec3 refl = skyColor(reflect(-v, n));
    vec3 c = mix(vec3(0.02, 0.03, 0.04), refl, fr * 0.8) + uSunColor * pow(max(dot(n, normalize(v + uSunDir)), 0.0), 200.0) * 2.0;
    outC = c; outA = 1.0;
  }
#endif
#if HAS(12)
  else if (mat == 12) { // camouflage fabric (uniforms): two-tone disruptive blotches, weave, mud
    vec3 q = partCoord() * 6.0;
    float n1 = vnoise(q.xy + q.z * 0.7), n2 = vnoise(q.zy * 1.3 + 5.0 + q.x * 0.5), n3 = vnoise(q.xz * 1.7 + 11.0);
    alb = mix(alb, alb * vec3(1.08, 1.2, 0.86), smoothstep(0.5, 0.56, n1));
    alb = mix(alb, alb * vec3(0.55, 0.5, 0.42), smoothstep(0.6, 0.66, n2));
    alb = mix(alb, alb * vec3(1.35, 1.25, 1.05), smoothstep(0.7, 0.75, n3) * 0.6);
    alb *= 0.86 + 0.18 * vnoise(q.xy * 7.0);
    alb = mix(alb, vec3(0.17, 0.13, 0.09), smoothstep(0.62, 0.9, vnoise(q.zx * 0.4 + 2.0)) * 0.55);
    spec = 0.02; gloss = 8.0;
  }
#endif
#if HAS(13)
  else if (mat == 13) { // rubber / tyres / tracks
    vec3 q = partCoord();
    alb *= 0.75 + 0.35 * vnoise(q.xy * 14.0 + q.z * 9.0);
    alb = mix(alb, mix(vec3(0.2, 0.16, 0.11), vec3(0.1, 0.08, 0.055), uWet), smoothstep(0.35, 0.8, vnoise(q.zy * 3.0)) * 0.7);
    spec = 0.06; gloss = 12.0;
  }
#endif
#if HAS(14)
  else if (mat == 14) { // load-bearing gear: nylon webbing with MOLLE rows
    vec3 q = partCoord();
    float row = step(0.72, fract(q.y * 38.0));
    alb *= (0.85 + 0.2 * vnoise(q.xz * 30.0 + q.y * 9.0)) * (1.0 - row * 0.22);
    alb = mix(alb, vec3(0.15, 0.12, 0.08), smoothstep(0.6, 0.9, vnoise(q.xy * 4.0)) * 0.35);
    spec = 0.04; gloss = 10.0;
  }
#endif
#if HAS(15)
  else if (mat == 15) { // ammo case: olive drab pressed steel, ribs, chipped paint, stencils, dust
    vec2 u = luv;
    float rib = an.y < 0.5 ? smoothstep(0.35, 0.5, abs(fract(u.y / 0.11) - 0.5)) : 0.0;
    alb *= 0.88 + 0.16 * vnoise(u * 7.0) + 0.04 * vnoise(u * 40.0);
    alb *= 1.0 - rib * 0.12;
    float scratch = smoothstep(0.75, 0.95, vnoise(vec2(u.x * 60.0, u.y * 3.0) + floor(wp.y * 3.0)));
    float chip = clamp(smoothstep(0.66, 0.72, vnoise(u * 11.0 + 5.0)) * (0.3 + edge * 1.5) + scratch * 0.4, 0.0, 1.0);
    alb = mix(alb, vec3(0.32, 0.31, 0.29) * (0.7 + 0.4 * vnoise(u * 50.0)), chip);
    if (an.y < 0.5 && lsz.x > 0.7) {   // yellow stencilled lot markings on the long sides
      float seed = floor(wp.x * 2.0 + wp.z * 3.0);
      float txt = max(stencil(u, vec2(0.1, lsz.y * 0.55), 0.06, 9.0, seed), stencil(u, vec2(0.1, lsz.y * 0.36), 0.045, 12.0, seed + 2.0));
      alb = mix(alb, vec3(0.74, 0.62, 0.2), txt * (1.0 - chip) * (0.75 + 0.25 * vnoise(u * 30.0)));
    }
    if (n.y > 0.6) alb = mix(alb, vec3(0.4, 0.37, 0.3), 0.25 + 0.25 * vnoise(u * 4.0));   // dust on the lid
    alb = mix(alb, vec3(0.18, 0.14, 0.1), smoothstep(0.2, 0.0, ls.y) * 0.6);              // mud at the base
    if (an.y < 0.5) n = bump(n, an, rib, rib, smoothstep(0.35, 0.5, abs(fract((u.y + 0.01) / 0.11) - 0.5)), 0.01, 0.02);
    spec = 0.18 + chip * 0.2; gloss = 34.0;
  }
#endif
#if HAS(23)
  else if (mat == 23) { // window glass (blended pass, premultiplied): sky reflection rising toward grazing angles,
    // a faint green-grey tint, grime gathered toward the corners and lower edge, rain streaks
    vec3 q = vLocal - 0.5;                                   // -0.5..0.5 over the pane
    vec2 pu = vec2(abs(pn.x) > abs(pn.z) ? q.z : q.x, q.y);
    vec3 v = normalize(uCamPos - wp);
    vec3 gn = normalize(n + (vec3(vnoise(wp.xy * 3.0), 0.0, vnoise(wp.zy * 3.0)) - 0.5) * 0.04);   // old, slightly wavy panes
    float fres = 0.06 + 0.94 * pow(1.0 - abs(dot(gn, v)), 5.0);
    vec3 rdir = reflect(-v, gn * sign(dot(gn, v)));
    vec3 refl = skyColor(rdir) * (0.55 + 0.45 * sun);
    float edge = max(abs(pu.x), abs(pu.y)) * 2.0;
    float grime = smoothstep(0.55, 1.0, edge) * 0.5 + smoothstep(0.1, -0.5, pu.y) * 0.25 + smoothstep(0.6, 0.85, vnoise(vec2(pu.x * 30.0, pu.y * 3.0) + wp.xz)) * 0.15 * (0.4 + uWet);
    vec3 dirt = vec3(0.24, 0.22, 0.19) * (uAmbSky * 1.3 + uSunColor * 0.25);
    float a = clamp(0.12 + fres * 0.75 + grime * 0.5, 0.0, 0.92);
    vec3 col = refl * fres + vec3(0.03, 0.045, 0.04) * (uAmbSky + uSunColor * 0.2) + dirt * grime;
    col += uSunColor * pow(max(dot(rdir, uSunDir), 0.0), 400.0) * 8.0 * sun;   // glint
    outC = col; outA = a;
  }
#endif
#if HAS(22)
  else if (mat == 22) { // books: each spine its own cloth/leather colour, gilt bands, worn edges, dusty tops
    vec3 q = vLocal - 0.5;                                   // mesh space: x along the shelf, y up
    float row = floor((q.y - 0.06) / 0.455);
    float bookId = floor((q.x + 0.5) / 0.042) + row * 31.0;
    float h = hash12(vec2(bookId, 3.1)), h2 = hash12(vec2(bookId, 8.7));
    vec3 pal = h < 0.2 ? vec3(0.32, 0.05, 0.04) : h < 0.38 ? vec3(0.08, 0.16, 0.1) : h < 0.54 ? vec3(0.07, 0.1, 0.22) : h < 0.7 ? vec3(0.3, 0.2, 0.1) : h < 0.84 ? vec3(0.62, 0.57, 0.45) : vec3(0.06, 0.055, 0.05);
    alb = pal * (0.75 + 0.45 * h2) * (0.9 + 0.15 * vnoise(vec2(q.x * 80.0, q.y * 20.0)));
    float ry = fract((q.y - 0.06) / 0.455) * 0.455;           // height within the shelf row
    float band = step(0.55, h2) * (smoothstep(0.012, 0.0, abs(ry - 0.03)) + smoothstep(0.01, 0.0, abs(ry - 0.15)));
    alb = mix(alb, vec3(0.62, 0.48, 0.18), band * 0.8);        // gilt lines on the spine
    if (n.y > 0.5) alb = mix(alb * 0.8, vec3(0.5, 0.47, 0.42), 0.45);   // page edges & dust on top
    alb *= 0.85 + 0.15 * smoothstep(0.0, 0.01, abs(fract((q.x + 0.5) / 0.042) - 0.5) - 0.44);
    spec = 0.05 + band * 0.25; gloss = 18.0;
  }
#endif
#if HAS(21)
  else if (mat == 21) { // fieldstone masonry: irregular courses of stones in dark mortar, moss creeping up from the base
    vec2 su = an.y > 0.5 ? pw.xz : (abs(pn.x) > abs(pn.z) ? pw.zy : pw.xy);
    float row = floor(su.y / 0.17);
    vec2 g = vec2(su.x / (0.26 + 0.08 * hash12(vec2(row, 2.0))) + hash12(vec2(row, 7.0)) * 3.0, su.y / 0.17);
    vec2 sid = floor(g), sf = fract(g);
    float h = hash12(sid);
    float edge = min(min(sf.x, 1.0 - sf.x) * 1.6, min(sf.y, 1.0 - sf.y));
    float mortar = 1.0 - smoothstep(0.04, 0.11, edge + (vnoise(su * 23.0) - 0.5) * 0.05);
    vec3 stone = alb * mix(vec3(0.82, 0.8, 0.76), vec3(1.15, 1.07, 0.96), h) * (0.8 + 0.3 * vnoise(su * 9.0 + h * 5.0));
    alb = mix(stone, vec3(0.13, 0.12, 0.11), mortar);
    alb = mix(alb, vec3(0.16, 0.2, 0.08), smoothstep(0.35, 0.0, (vLocal.y - 0.5) * vScale.y) * smoothstep(0.4, 0.7, vnoise(su * 3.0)) * 0.6);   // moss low down (mesh y = height above its base)
    n = normalize(n + (vec3(vnoise(su * 11.0 + 1.0), 0.0, vnoise(su * 11.0 + 5.0)) - 0.5) * 0.35 * (1.0 - mortar));   // lumpy stone faces
    ao = 0.65 + 0.35 * (1.0 - mortar);
    spec = 0.04; gloss = 12.0;
  }
#endif
#if HAS(36)
  else if (mat == 36) { // a ruin's walls (ruins.js): random rubble brought to courses - stones of every size, some courses split in two, in pale
    // lime mortar washed back from the face - with putlog holes, rain streaks, lichen, moss; turf on what faces up. vInfo 1: a single stone
    float px = max(length(dWx), length(dWy)), flat1 = step(0.5, an.y), solo = step(0.5, vInfo), old = 1.0 - step(1.5, vInfo);   // (old: 0 a brick or stone fallen not long since, vInfo 2: nothing grows on it yet)
    float nA = vnoise(fuv * 0.8 + 3.0), nB = vnoise(fuv * 2.3 + 41.0), nC = 0.5, nD = 0.5;
    if (px < 0.06) nC = mix(vnoise(fuv * 9.0), 0.5, smoothstep(0.03, 0.06, px));   // (the grain only where it's to be seen)
    if (px < 0.018) nD = mix(vnoise(fuv * 31.0), 0.5, smoothstep(0.009, 0.018, px));
    vec2 u = fuv + (vec2(nA, nB) - 0.5) * vec2(0.12, 0.09);   // (no course is laid quite level)
    float row = floor(u.y / 0.44), w = 0.6 + 0.45 * hash12(vec2(row, 3.0)), cx = u.x / w + hash12(vec2(row, 9.0)) * 7.0;
    vec2 id = vec2(floor(cx), row), s = vec2(w, 0.44), f = vec2(fract(cx), fract(u.y / 0.44)) * s;
    float h = hash12(id * 1.7 + 5.0), h2 = fract(h * 7.31);
    if (h < 0.55) { float c = 0.44 * (0.36 + 0.3 * h2); if (f.y > c) { f.y -= c; s.y -= c; id += 31.7; } else s.y = c; }
    if (h > 0.4) { float c = w * (0.34 + 0.34 * h2); if (f.x > c) { f.x -= c; s.x -= c; id += 57.3; } else s.x = c; }
    float k = mix(hash12(id + 2.3), hash12(floor(vColor.rg * 97.0) + floor(wp.xz * 0.5)), solo), k2 = fract(k * 13.7);
    vec2 d = min(f, s - f), r = max(0.075 - d, 0.0);
    float in1 = 0.075 - length(r) + (nC - 0.5) * 0.02, far = smoothstep(0.03, 0.12, px);   // m inside the stone's rounded outline
    float joint = (1.0 - smoothstep(0.014, 0.014 + max(0.014, px * 1.5), in1)) * (1.0 - far) * (1.0 - solo) + far * 0.12 * (1.0 - solo);
    vec3 stone = alb * mix(vec3(0.8, 0.82, 0.84), vec3(1.06, 1.0, 0.9), k) * (0.74 + 0.32 * k2) * (0.82 + 0.2 * nC + 0.14 * nD) * (1.0 - solo * (0.1 + 0.3 * smoothstep(0.45, 0.7, nB)));
    if (vInfo > 2.5) stone = alb * (0.86 + 0.16 * nC + 0.12 * nD) * (1.0 - 0.2 * smoothstep(0.45, 0.8, nB)) * mix(1.0, 0.8, edge * smoothstep(0.35, 0.7, nC));   // (3: cut stone on a house, cleaner, its arrises worn: trim.js)
    if (vInfo > 3.5) stone = alb * (0.62 + 0.5 * nC + 0.3 * nD) * (1.0 - 0.25 * smoothstep(0.4, 0.75, nB));   // (4: a clod of earth a shell threw up: scars.js)
    alb = mix(stone, alb * vec3(0.8, 0.77, 0.7) * (0.8 + 0.3 * nD), joint);
    float hole = (1.0 - flat1) * (1.0 - step(0.2, vInfo)) * (1.0 - smoothstep(0.0, 0.02 + px, max(abs(fract(fuv.x / 2.9 + 0.31) - 0.5) * 2.9, abs(fract(fuv.y / 2.2) - 0.5) * 2.2) - 0.08)) * step(0.3, hash12(floor(vec2(fuv.x / 2.9 + 0.31, fuv.y / 2.2))));
    float streak = (1.0 - flat1) * smoothstep(0.5, 0.8, vnoise(vec2(fuv.x * 1.9, fuv.y * 0.16) + 7.0));
    alb *= 1.0 - 0.3 * streak - 0.12 * smoothstep(0.45, 0.75, nA);
    alb = mix(alb, vec3(0.58, 0.55, 0.4), smoothstep(0.74, 0.82, nC * 0.5 + nB * 0.5) * 0.5 * old);   // lichen
    float moss = smoothstep(0.52, 0.72, nA * 0.6 + nB * 0.4) * (0.55 + 0.45 * joint + 0.2 * (nD - 0.5));
    float turf = flat1 * step(0.0, pn.y) * smoothstep(0.36, 0.5, nA * 0.45 + nB * 0.35 + nC * 0.2) * (1.0 - 0.55 * solo);
    alb = mix(alb, vec3(0.17, 0.19, 0.085) * (0.7 + 0.6 * nD), clamp(moss * (1.0 - flat1) * 0.62, 0.0, 1.0) * old);
    alb = mix(alb, mix(vec3(0.15, 0.18, 0.065), vec3(0.3, 0.27, 0.14), nB) * (0.6 + 0.8 * nD), turf * old);
    alb = mix(alb, vec3(0.02), hole);
    vec3 T, B; faceFrame(an, T, B);
    vec2 tilt = (r / 0.075) * sign(f - s * 0.5) * (1.0 - far) * (1.0 - solo) * 0.55 + (vec2(k, k2) - 0.5) * 0.2 * (1.0 - solo) + (vec2(nC, nD) - 0.5) * (vInfo > 3.5 ? 1.3 : vInfo > 2.5 ? 0.025 : 0.3) * (1.0 - far);
    float faces = dot(n, uSunDir);
    n = normalize(n + (T * tilt.x + B * tilt.y) * (1.0 - turf * old * 0.7));
    n = normalize(n - uSunDir * max(dot(n, uSunDir) - max(faces, 0.0) * 4.0, 0.0));   // (no stone's edge catches the sun on a wall turned from it: they stood in thin lit rims)
    ao = mix(1.0, 0.62, joint) * (1.0 - 0.8 * hole);
    spec = 0.03; gloss = 10.0;
  }
#endif
#if HAS(20)
  else if (mat == 20) { // standing water (the river shader's look): fresnel sky reflection over a dark, deep body,
    // a breath of wind on the surface and rain rings; the well shaft hides all but the sky straight above
    vec2 p = wp.xz;
    float e = 0.05;
    vec2 q = p * 6.0 + uTime * vec2(0.25, 0.18);
    float n0 = vnoise(q), nx = vnoise(q + vec2(e, 0.0)), nz = vnoise(q + vec2(0.0, e));
    vec2 g = vec2(nx - n0, nz - n0) / e * (0.004 + uWind.z * 0.0006);
    if (uRain > 0.01) {
      vec2 rg = p * 5.0; vec2 id = floor(rg); vec2 r = hash22(id);
      float t = fract(uTime * 1.3 + r.x);
      vec2 dd = fract(rg) - 0.5 - (r - 0.5) * 0.4; float d = length(dd);
      g += dd / max(d, 1e-3) * cos((d - t * 0.5) * 60.0) * smoothstep(0.5, 0.0, d) * (1.0 - t) * step(r.y, uRain) * 0.1;
    }
    vec3 wn = normalize(vec3(-g.x, 1.0, -g.y));
    vec3 v = normalize(uCamPos - wp);
    float sh = sun;
    float fres = 0.22 + 0.78 * pow(1.0 - max(dot(wn, v), 0.0), 5.0);   // still water mirrors even when seen from above
    vec3 rdir = reflect(-v, wn);
    vec3 refl = mix((uAmbGnd + uAmbSky * 0.3) * 0.35, skyColor(rdir), smoothstep(0.75, 0.95, rdir.y));   // shaft walls in the reflection
    vec3 body = vec3(0.035, 0.085, 0.075) * (uAmbSky * 1.4 + uSunColor * 0.2 * sh + uFlashAmb);
    vec3 col = mix(body, refl, fres);
    col += uSunColor * pow(max(dot(rdir, uSunDir), 0.0), 300.0) * 6.0 * sh;                              // sun glint
    outC = col; outA = 1.0;
  }
#endif
#if HAS(19)
  else if (mat == 19) { // burnt-out car: fire-blackened steel, grey-white ash on the upper panels, blotchy orange
    // rust with drip streaks, a band of blistered original paint low on the doors, flaking edges, mud splashed up
    vec2 su = an.y > 0.5 ? wp.xz : (abs(n.x) > abs(n.z) ? wp.zy : wp.xy);    // surface coords for this face
    float h = (vLocal.y - 0.5) * vScale.y;                                     // height above the wreck's base
    float big = fbm2(su * 0.9 + 3.0), mid = vnoise(su * 4.5), fine = vnoise(su * 23.0);
    float streak = vnoise(vec2(su.x * 9.0, su.y * 0.8 + 2.0));                // vertical drips / run-off
    vec3 soot = vec3(0.035, 0.032, 0.03) * (0.7 + 0.6 * fine);
    vec3 ash = vec3(0.36, 0.34, 0.31) * (0.75 + 0.35 * mid);
    vec3 rust = mix(vec3(0.2, 0.075, 0.03), vec3(0.46, 0.21, 0.08), mid) * (0.75 + 0.4 * fine);
    vec3 steel = vec3(0.32, 0.31, 0.3) * (0.8 + 0.3 * fine);
    // start from soot, burn through to rust in blotches, ash settled on the up-facing panels
    float rustK = smoothstep(0.42, 0.62, big + (mid - 0.5) * 0.35) * (1.0 - 0.45 * smoothstep(0.4, 0.9, n.y));   // tops stay more blackened
    vec3 c = mix(soot, rust, rustK);
    c = mix(c, ash * (0.8 + 0.3 * fine), smoothstep(0.35, 0.8, n.y) * smoothstep(0.45, 0.75, fbm2(su * 0.55 + 11.0)) * 0.5);   // broad, soft drifts of ash on top
    c = mix(c, soot * 0.7, smoothstep(0.55, 0.85, streak) * smoothstep(0.4, 1.2, h) * 0.8);               // soot streaks from the cabin fire
    c = mix(c, rust * 0.8, smoothstep(0.6, 0.9, streak) * (1.0 - smoothstep(0.2, 0.9, h)) * rustK);        // rust running down the sills
    // what's left of the paint: a ragged band low on the body, blistered and chipped at its edges
    float paint = smoothstep(0.66, 0.74, fbm2(su * 1.6 + 9.0) + (0.55 - h) * 0.5) * step(n.y, 0.6);
    float chips = step(0.78, vnoise(su * 18.0));
    c = mix(c, alb * (0.55 + 0.35 * mid), paint * (1.0 - chips));
    float bare = smoothstep(0.86, 0.93, vnoise(su * 14.0 + 5.0)) * (0.5 + 0.5 * rustK);
    c = mix(c, steel, bare * 0.45);                                                                          // small flecks of bare metal where flakes fell off
    c = mix(c, vec3(0.2, 0.15, 0.1) * (0.8 + 0.3 * mid), smoothstep(0.45, 0.0, h) * 0.75);                   // mud splashed up from the ground
    alb = c;
    // pitted, blistered surface: rust is rough, paint blisters, bare steel smoother
    vec3 dn = vec3(vnoise(su * 31.0) - 0.5, vnoise(su * 31.0 + 7.0) - 0.5, vnoise(su * 9.0 + 3.0) - 0.5);
    n = normalize(n + dn * (0.12 + rustK * 0.25 + paint * 0.1));
    spec = mix(0.02, 0.18, bare) + paint * 0.05; gloss = mix(8.0, 30.0, paint);
    ao = 0.75 + 0.25 * smoothstep(0.0, 0.5, h);
  }
#endif
#if HAS(24)
  else if (mat == 24) { // shipping container: trapezoid-corrugated steel, faded semi-gloss paint, rust bleeding from the frame,
    // drips down the panels, scraped bare metal, stencilled ID codes, mud low down. q = mesh space (m): x along, y up, z across
    vec3 q = vLocal - 0.5;
    float seed = vInfo * 91.7;
    vec3 dqx = dLx, dqy = dLy, dwx = dWx, dwy = dWy;   // (q's derivatives are vLocal's: hoisted out of the branches above)
    vec3 ln = cross(dqx, dqy);
    ln = dot(ln, ln) > 1e-20 ? normalize(ln) * sign(dot(cross(dwx, dwy), n) + 1e-9) : vec3(0.0, 1.0, 0.0);
    vec3 aln = abs(ln);
    bool top = aln.y > 0.6, end = !top && aln.x > aln.z;
    vec2 su = top ? q.xz : end ? vec2(q.z * sign(ln.x), q.y) : vec2(q.x * -sign(ln.z), q.y);   // face coords, reading left to right from outside
    float frame = top ? 0.0 : max(max(step(2.47, q.y), step(q.y, 0.15)), end ? step(1.1, abs(q.z)) : step(2.88, abs(q.x)));
    float bars = step(3.035, q.x);                                            // locking bars on the doors
    // corrugation: plateaus at the ribs, sloped flanks, flat valleys (pitch 0.3 m on the sides, 0.25 on the ends, shallow on the roof)
    float pitch = top ? 0.25 : end ? 0.25 : 0.3, depth = top ? 0.012 : 0.035;
    float cu = (top ? q.x : end ? q.z : q.x + 2.85) / pitch;
    float d0 = abs(fract(cu + 0.5) - 0.5), e = 0.02;
    float hc = 1.0 - smoothstep(0.1, 0.34, d0);
    float slope = ((1.0 - smoothstep(0.1, 0.34, abs(fract(cu + e + 0.5) - 0.5))) - (1.0 - smoothstep(0.1, 0.34, abs(fract(cu - e + 0.5) - 0.5)))) / (2.0 * e * pitch) * depth;
    float panel = (1.0 - frame) * (1.0 - bars);
    // world direction of increasing cu, solved from the screen-space derivatives
    float cdx = top ? dqx.x : end ? dqx.z : dqx.x, cdy = top ? dqy.x : end ? dqy.z : dqy.x;
    vec2 odx = top ? dqx.xz : end ? vec2(dqx.z, dqx.y) : dqx.xy, ody = top ? dqy.xz : end ? vec2(dqy.z, dqy.y) : dqy.xy;
    float other_dx = odx.y, other_dy = ody.y;
    float det = cdx * other_dy - cdy * other_dx;
    vec3 T = abs(det) > 1e-12 ? (dwx * other_dy - dwy * other_dx) / det : vec3(0.0);
    float tl = length(T);
    float camD = distance(uCamPos, wp);
    float fadeB = (1.0 - smoothstep(30.0, 70.0, camD)) * panel;
    if (tl > 1e-6) { T /= tl; n = normalize(n - T * slope * 0.5 * fadeB); }
    // paint: per-container colour, sun-bleached and chalky higher up, mottled
    float big = fbm2(su * 0.7 + seed), mid = vnoise(su * 4.0 + seed), fine = vnoise(su * 27.0);
    vec3 paint = alb * (0.85 + 0.2 * mid + 0.06 * fine);
    paint = mix(paint, paint * 1.15 + vec3(0.04), smoothstep(0.6, 2.6, q.y) * (0.2 + 0.3 * big) * (top ? 1.5 : 1.0));
    paint *= 1.0 - (1.0 - hc) * 0.1 * panel;                                    // grime collects in the valleys
    paint *= 0.78 + 0.3 * big;                                                  // patchy repaints and fading
    float grime = top ? 0.0 : smoothstep(0.45, 0.85, vnoise(vec2(su.x * 3.5 + seed, su.y * 0.3))) * (0.4 + 0.6 * smoothstep(0.4, 2.4, q.y));
    paint = mix(paint, paint * 0.55 + vec3(0.03, 0.025, 0.02), grime * 0.55);   // dirty run-off streaks down from the roof
    // rust: patches seeded at the frame, corner castings, bottom rail and roof, plus drips running down from the top rail
    float edgeK = frame * 0.35 + smoothstep(0.35, 0.0, q.y) * 0.25 + (top ? 0.18 : 0.0) + bars * 0.3;
    float rustK = smoothstep(0.66, 0.8, big + (mid - 0.5) * 0.4 + edgeK);
    float col = vnoise(vec2(su.x * 3.3 + seed * 2.0, 0.5));                      // which columns drip
    float dripLen = 0.4 + 1.6 * vnoise(vec2(su.x * 5.0 + seed, 7.0));
    float drip = top ? 0.0 : smoothstep(0.55, 0.75, col) * smoothstep(2.5 - dripLen, 2.45, q.y) * (0.5 + 0.5 * vnoise(vec2(su.x * 22.0, su.y * 1.5 + seed)));
    drip *= mix(1.0, 1.6, 1.0 - hc);                                            // runs follow the valleys
    vec3 rust = mix(vec3(0.2, 0.07, 0.03), vec3(0.5, 0.24, 0.09), vnoise(su * 7.0 + 3.0)) * (0.75 + 0.4 * fine);
    // scrapes: thin near-horizontal gouges down to bare steel, mostly low on the sides where forklifts and other boxes rub
    float scr = top ? 0.0 : smoothstep(0.985, 1.0, vnoise(vec2(su.x * 1.3 + seed, su.y * 55.0))) * smoothstep(0.55, 0.7, vnoise(su * 0.9 + seed + 4.0)) * (1.0 - smoothstep(0.8, 2.2, q.y));
    vec3 steel = vec3(0.38, 0.38, 0.37) * (0.8 + 0.3 * fine);
    vec3 c = paint;
    // stencilled markings: owner code + serial at the top corner of each side and on the doors, a big faded logo on some
    float mark = 0.0;
    if (!top && panel > 0.5) {
      mark = end ? stencil(su, vec2(-0.85, 2.12), 0.13, 11.0, seed) + stencil(su, vec2(-0.85, 1.9), 0.09, 8.0, seed + 1.0)
                 : stencil(su, vec2(0.9, 2.12), 0.15, 11.0, seed) + stencil(su, vec2(0.9, 1.9), 0.1, 6.0, seed + 2.0);
      if (!end && fract(seed * 0.37) > 0.45) mark = max(mark, 0.55 * stencil(su, vec2(-2.3, 0.75), 0.6, 6.0, seed + 5.0));
      mark = min(mark, 1.0) * (1.0 - step(0.7, vnoise(su * 30.0 + seed)) * 0.8) * (0.75 + 0.25 * big);   // flaking letters
    }
    c = mix(c, vec3(0.78, 0.77, 0.72) * (0.85 + 0.15 * mid), mark);
    c = mix(c, rust, max(rustK, min(drip, 1.0) * 0.85));
    c = mix(c, steel, scr * 0.8);
    c = mix(c, steel * (0.6 + 0.4 * mid), bars * (1.0 - rustK) * 0.7);      // galvanised bars
    c = mix(c, vec3(0.19, 0.15, 0.1) * (0.8 + 0.3 * mid), smoothstep(0.55, 0.0, q.y) * smoothstep(0.35, 0.65, vnoise(su * 2.5 + seed)) * 0.8);   // mud splash
    if (top) c = mix(c, vec3(0.1, 0.09, 0.07), smoothstep(0.5, 0.8, fbm2(su * 1.1 + seed + 9.0)) * 0.55);   // standing-water stains and leaf grime on the roof
    if (ln.y < -0.6) c *= 0.4;                                                 // underside
    alb = c;
    // dents: broad low-frequency waviness in the panels, pitted rust
    vec3 dn = vec3(vnoise(su * 1.3 + seed) - 0.5, vnoise(su * 1.3 + seed + 4.0) - 0.5, 0.0);
    n = normalize(n + (dn.x * cross(n, vec3(0.0, 1.0, 0.0)) + dn.y * vec3(0.0, 0.3, 0.0)) * 0.03 * fadeB);
    n = normalize(n + (vec3(vnoise(su * 37.0), vnoise(su * 37.0 + 5.0), vnoise(su * 37.0 + 9.0)) - 0.5) * rustK * 0.3);
    float paintK = (1.0 - rustK) * (1.0 - scr);
    spec = mix(0.02, 0.12, paintK) + scr * 0.25; gloss = mix(6.0, 26.0, paintK) + scr * 30.0;
    ao = mix(0.82, 1.0, hc * panel + (1.0 - panel)) * (0.7 + 0.3 * smoothstep(0.0, 0.4, q.y));
  }
#endif
#if HAS(17)
  else if (mat == 17) { // rock: mottled stone, strata, cracks, lichen & moss on the upward faces
    float n1 = fbm2(wp.xz * 0.9 + wp.y * 0.6), n2 = vnoise(wp.xy * 3.1 + wp.z * 1.7);
    alb *= 0.72 + 0.4 * n1 + 0.15 * n2;
    alb *= 1.0 - 0.18 * smoothstep(0.45, 0.55, fract(wp.y * 1.7 + n1 * 0.8));                      // strata bands
    alb = mix(alb, alb * 0.45, (1.0 - smoothstep(0.0, 0.03, abs(vnoise(wp.xz * 1.3 + wp.y) - 0.5))) * 0.7);   // cracks
    float up = smoothstep(0.35, 0.85, n.y) * (abs(vInfo - 7.5) < 0.25 ? 0.0 : 1.0);   // (info 7.5: a railway's ballast - loose stone, nothing grows on it)
    alb = mix(alb, vec3(0.2, 0.24, 0.1) * (0.8 + 0.4 * n2), up * smoothstep(0.45, 0.7, vnoise(wp.xz * 1.9 + 3.0)) * 0.75);   // moss
    alb = mix(alb, vec3(0.55, 0.55, 0.42), smoothstep(0.72, 0.8, vnoise(wp.xz * 4.0 + wp.y * 3.0)) * 0.35 * (abs(vInfo - 7.5) < 0.25 ? 0.0 : 1.0));   // pale lichen
    spec = 0.04; gloss = 10.0;
  }
#endif
#if HAS(18)
  else if (mat == 18) { // timber: grain along the piece's longest local axis, knots, scuffed edges, grime
    vec3 q = vLocal * vScale;
    float ax = vScale.x >= vScale.y && vScale.x >= vScale.z ? q.x : vScale.y >= vScale.z ? q.y : q.z;
    // (info 4: timber on something that moves - the armoured wagon's deck - patterned in its own space, not the world's:
    // laid by the world, its grain and grime had stayed put while the train slid along under them)
    bool moving = vInfo > 3.5 && vInfo < 4.5;
    vec3 tp = moving ? q : wp;
    vec2 g = moving ? vec2(q.z * 1.5, q.x * 1.4 + q.y * 0.7) : vec2(ax * 1.5, dot(wp, vec3(17.0, 23.0, 29.0)) * 0.05);
    float grain = vnoise(vec2(g.x * 2.0, g.y * 18.0)) * 0.25 + vnoise(vec2(g.x * 0.5, g.y * 50.0)) * 0.12;
    alb *= 0.78 + grain + 0.15 * vnoise(tp.xz * 2.0 + tp.y);
    alb = mix(alb, alb * 0.55, smoothstep(0.82, 0.9, vnoise(vec2(g.x * 6.0, g.y * 6.0))));          // knots
    alb = mix(alb, vec3(0.1, 0.085, 0.07), smoothstep(0.6, 0.9, vnoise(tp.xz * 1.1 + 5.0)) * 0.35);   // grime
    spec = 0.05; gloss = 14.0;
    if (vInfo > 4.5 && vInfo < 5.5 && lsz.y > 0.2) {   // a shutter's louvres (trim.js): slats leaning out, dark under each
      float sf = fract(ls.y / 0.058), fine1 = 1.0 - smoothstep(0.15, 0.6, max(length(dWx), length(dWy)) / 0.058);
      alb *= mix(0.72, mix(0.22, 1.12, smoothstep(0.0, 0.45, sf)), fine1);
      n = normalize(n + vec3(0.0, 0.75, 0.0) * fine1 * step(0.3, sf));
    }
    if (vInfo > 2.5 && vInfo < 3.5) {   // bridge timber: creosoted, rain-streaked, green and slick where the river reaches
      alb = mix(alb, alb * vec3(0.82, 0.78, 0.72), 0.5);
      float side = 1.0 - smoothstep(0.4, 0.8, abs(n.y));
      float streak = smoothstep(0.55, 0.85, vnoise(vec2(dot(wp.xz, vec2(0.7, 0.7)) * 9.0, wp.y * 0.6)));
      alb *= 1.0 - side * streak * (0.25 + uWet * 0.2);
      alb = mix(alb, vec3(0.5, 0.48, 0.44) * (0.8 + 0.3 * grain), smoothstep(0.5, 0.9, n.y) * 0.3);   // sun-silvered tops
      float wl = wp.y - 0.0;                                               // height above the water line
      float algae = smoothstep(1.3, 0.35, wl + (vnoise(wp.xz * 3.0 + wp.y) - 0.5) * 0.35);
      alb = mix(alb, vec3(0.09, 0.12, 0.06) * (0.8 + 0.4 * vnoise(wp.xz * 9.0 + wp.y * 4.0)), algae * 0.85);
      alb = mix(alb, vec3(0.32, 0.3, 0.24), (1.0 - smoothstep(0.0, 0.06, abs(wl - 1.35))) * 0.35);   // tide line
      spec += algae * 0.25; gloss += algae * 30.0;
      ao *= 0.75 + 0.25 * smoothstep(-0.5, 2.0, wl);
    }
  }
#endif
#if HAS(29)
  else if (mat >= 29 && mat <= 31) { // a weapon's own surfaces (docs/polish-plan.md 2a): 29 phosphated steel, 30
    // polymer, 31 anodised aluminium - three responses to the light; edges worn (curv: radius under a few mm), grime in
    // the recesses and the baked occlusion; the fine grain and stipple fade out where a pixel is wider than they are
    vec3 q = partCoord();
    float px = max(length(dLx), length(dLy)) * max(vScale.x, max(vScale.y, vScale.z));
    float fine = 1.0 - smoothstep(0.0012, 0.004, px);
    float worn = smoothstep(160.0, 520.0, curv), cav = max(smoothstep(-160.0, -520.0, curv), 1.0 - smoothstep(0.5, 0.95, vAO));
    if (mat == 29) {        // phosphate: dark, matte, a fine crystalline grain; bright steel on the worn edges
      float grain = vnoise(q.xy * 190.0 + q.z * 97.0);
      alb *= 0.9 + 0.22 * (grain - 0.5) * fine;
      spec = 0.16 + 0.08 * grain * fine; gloss = 24.0;
      alb = mix(alb, vec3(0.44, 0.44, 0.45), worn * 0.75); spec = mix(spec, 0.65, worn); gloss = mix(gloss, 80.0, worn);
    } else if (mat == 30) { // polymer: flat, a fine cast stipple, a broad soft sheen; scuffed paler on the edges
      float st = vnoise(q.xy * 280.0 + q.z * 150.0);
      alb *= 0.95 + 0.14 * (st - 0.5) * fine;
      spec = 0.06; gloss = 9.0;
      alb = mix(alb, alb * 1.4 + 0.025, worn * 0.4);
    } else {                // anodised aluminium: satin, a tighter sheen, fine machining lines; bright aluminium worn through
      float lines = vnoise(vec2(q.z * 420.0, q.x * 24.0 + q.y * 24.0));
      alb *= 0.93 + 0.12 * (lines - 0.5) * fine;
      spec = 0.3; gloss = 52.0;
      alb = mix(alb, vec3(0.64, 0.64, 0.66), worn * 0.65); spec = mix(spec, 0.85, worn); gloss = mix(gloss, 120.0, worn);
    }
    alb = mix(alb, alb * vec3(0.5, 0.46, 0.38), cav * 0.55);   // oily grime settled in
    spec *= 1.0 - cav * 0.5;
  }
#endif
#if HAS(28)
  else if (mat == 28) { // polished floor (dev: the model lab's studio plate): a hard, glossy sheen; the sky's reflection below
    spec = 0.9; gloss = 240.0; wetK = 0.0;
  }
#endif
#if HAS(34)
  else if (mat == 34) { // white water running down a chute or a cliff (the dam's spillway, the waterfall): strands of it
    // drawn out along the fall, slower and glassier where it's thin, bursts of foam riding down with it. World space, by
    // height, so it runs on from one piece to the next
    vec2 ac = normalize(vec2(-n.z, n.x) + 1e-4); float fine = max(length(dWx), length(dWy));
    float a = dot(wp.xz, ac), s = wp.y + uTime * 13.0, bend = (vnoise(vec2(a * 0.5, s * 0.05)) - 0.5) * 0.9;
    float broad = vnoise(vec2(a * 0.9 + bend, s * 0.07)), strand = vnoise(vec2(a * 3.4 + bend * 3.0, s * 0.16 + 9.0)), froth = vnoise(vec2(a * 5.0, s * 0.8 + uTime * 2.0));
    strand = mix(strand, 0.5, smoothstep(0.1, 0.3, fine)); froth = mix(froth, 0.5, smoothstep(0.03, 0.11, fine));
    float white = smoothstep(0.24, 0.62, broad * 0.56 + strand * 0.38 + froth * 0.12);
    alb *= mix(vec3(0.42, 0.55, 0.58), vec3(1.0), white) * (0.95 + 0.08 * froth);
    n = normalize(n + vec3(ac.x, 0.0, ac.y) * (strand - 0.5) * 0.7 * (1.0 - smoothstep(0.1, 0.3, fine)));
    spec = 0.25 * (1.0 - white * 0.7); gloss = 40.0;
  }
#endif
#if HAS(26)
  else if (mat == 26) { // painted steel (cable cars, pumpjacks): enamel with a soft sheen, uneven where it was
    // brushed, faded by the sun; chipped through to red-oxide primer and rust on the exposed parts, rust run-off down
    // the upright faces, grime settled in the crevices (the baked occlusion). vInfo: how worn, 0 new .. 1 neglected
    vec3 q = partCoord();
    float wear = clamp(vInfo < -0.5 ? -vInfo - 1.0 : vInfo, 0.0, 1.0);   // (a landmark's: -(1 + wear), see the fog below)
    float lum = dot(alb, vec3(0.3, 0.55, 0.15));
    alb *= 0.93 + 0.1 * vnoise(q.xz * 1.3 + q.y * 0.4) + 0.04 * vnoise(q.xy * 9.0);                       // brushed, uneven coats
    alb = mix(alb, vec3(lum) * vec3(1.12, 1.06, 0.96) + 0.04, wear * 0.22 * smoothstep(0.0, 0.8, n.y + 0.4));   // sun-faded, most on top
    float cav = 1.0 - smoothstep(0.45, 0.97, vAO);                                                      // crevices and undersides
    float chipN = vnoise(q.xy * 3.0 + q.z * 2.0) * 0.35 + vnoise(q.zy * 16.0 + q.x * 5.0) * 0.35 + vnoise(q.xz * 41.0 + q.y * 7.0) * 0.3;   // clustered, small, ragged
    float chip = smoothstep(0.8, 0.83, chipN + wear * 0.1 - cav * 0.25) * (1.0 - smoothstep(0.015, 0.05, max(length(dWx), length(dWy))));   // (finer than a pixel: gone, not specks)
    vec3 primer = mix(vec3(0.2, 0.12, 0.08), vec3(0.17, 0.17, 0.16), smoothstep(0.3, 0.7, vnoise(q.xy * 30.0)));   // dark rust and bare steel
    alb = mix(alb, primer, chip);
    alb *= mix(1.0, 0.7, smoothstep(0.015, 0.0, abs(chip - 0.5) - 0.44));                                // the chipped paint's lip
    float upright = 1.0 - smoothstep(0.45, 0.8, an.y);
    float runs = smoothstep(0.6, 0.93, vnoise(vec2((q.x + q.z) * 8.0, q.y * 0.55))) * smoothstep(0.35, 0.8, vnoise(vec2((q.x - q.z) * 1.7, q.y * 2.2 + 5.0)));
    alb = mix(alb, vec3(0.3, 0.14, 0.06), runs * upright * wear * 0.6);                                // rust run-off
    alb = mix(alb * mix(0.62, 1.0, 1.0 - cav), vec3(0.11, 0.09, 0.07), cav * (0.25 + wear * 0.35));       // grime in the crevices
    spec = mix(mix(0.42, 0.16, wear), 0.04, max(chip, runs * upright * wear)); gloss = mix(mix(70.0, 28.0, wear), 10.0, chip);
  }
#endif
#if HAS(27)
  else if (mat == 27) { // adobe (the fort): a mud-plaster skin over coursed mud brick; rain has cut it into vertical
    // gullies and worn it off in patches so the bricks show (their joints recessed), straw in the mud, hairline cracks, the tops bleached by the sun. World space, so the courses run on across blocks.
    vec2 u = fuv;
    vec2 bb = u / vec2(0.44, 0.13); bb.x += floor(bb.y) * 0.5;
    vec2 bf = fract(bb), bid = floor(bb);
    float joint = 1.0 - smoothstep(0.0, 0.07, min(min(bf.x, 1.0 - bf.x) * 3.4, min(bf.y, 1.0 - bf.y)));
    float gully = smoothstep(0.55, 0.85, vnoise(vec2(u.x * 3.2, u.y * 0.35) + 9.0)) * (an.y < 0.5 ? 1.0 : 0.0);
    float worn = clamp(smoothstep(0.58, 0.78, fbm2(u * 0.7 + 4.0)) + gully * 0.6, 0.0, 1.0) * (an.y < 0.5 ? 1.0 : 0.3);
    vec3 skin = alb * (0.88 + 0.16 * vnoise(u * 2.2) + 0.06 * vnoise(u * 13.0));
    skin = mix(skin, skin * vec3(0.84, 0.8, 0.76), gully * 0.7);                                       // the gullies' streaks
    vec3 brick = alb * vec3(0.9, 0.8, 0.7) * (0.82 + 0.3 * hash12(bid)) * (0.9 + 0.15 * vnoise(u * 30.0));
    brick = mix(brick, alb * 0.55, joint);                                                            // recessed joints
    alb = mix(skin, brick, worn);
    float crack = 1.0 - smoothstep(0.0, 0.015, abs(fbm2(u * 1.1 + 2.0) - 0.5));
    alb = mix(alb, alb * 0.5, crack * 0.7 * (1.0 - worn));
    alb = mix(alb, vec3(0.86, 0.78, 0.6), step(0.988, hash12(floor(u * 80.0))) * 0.6 * (1.0 - worn));   // straw
    if (n.y > 0.6) alb = mix(alb, alb * 1.12 + 0.02, 0.6);                                            // sun-bleached tops
    ao *= 1.0 - joint * worn * 0.35;
    spec = 0.02; gloss = 8.0;
  }
#endif
#if HAS(25)
  else if (mat == 25) { // bridge deck: cross planks with gaps, per-board tone, nails over the stringers, wheel-worn
    // tracks, silvered by the sun, mossy rotting ends. Local space: x across the bridge, y up, z along it.
    vec3 q = vLocal * vScale;
    float top = step(0.98, vLocal.y), cx = q.x - vScale.x * 0.5, halfW = vScale.x * 0.5;
    float pz = q.z + vInfo, pw = 0.24, pid = floor(pz / pw), pf = fract(pz / pw);
    // board pattern footprint: how many boards one pixel spans. Gaps, nails and board-to-board tone are filtered to
    // their average as it grows, so a distant deck reads as timber instead of shimmering stripes.
    float fw = (abs(dLx.z) + abs(dLy.z)) * vScale.z / pw, far = smoothstep(0.12, 0.45, fw);   // (fwidth(pz / pw): vScale and vInfo are the instance's)
    float h = mix(hash12(vec2(pid, 7.3)), 0.5, far), h2 = mix(hash12(vec2(pid, 1.9)), 0.5, far), h3 = mix(hash12(vec2(pid, 4.1)), 0.5, far);
    float jog = (h3 - 0.5) * 0.04;                                        // boards don't quite line up
    float gx = q.x * 1.3 + h * 37.0;
    float grain = vnoise(vec2(gx, pf * 7.0 + pid)) * 0.2 + vnoise(vec2(gx * 5.0, pf * 30.0 + pid)) * 0.12;
    alb *= (0.64 + 0.46 * h) * (0.84 + grain) * mix(vec3(1.0), vec3(1.08, 0.97, 0.86), step(0.8, h3));   // the odd newer board
    alb = mix(alb, vec3(0.47, 0.45, 0.41) * (0.85 + 0.3 * h2), top * (0.12 + 0.22 * h2));                // silvering
    float lane = top * smoothstep(0.6, 0.18, abs(abs(cx) - 1.0)) * (0.75 + 0.25 * vnoise(vec2(cx * 4.0, pz * 0.9)));   // wheel tracks
    alb = mix(alb, alb * vec3(0.6, 0.55, 0.49), lane * 0.7);
    alb = mix(alb, vec3(0.3, 0.26, 0.2), top * lane * smoothstep(0.5, 0.8, vnoise(vec2(cx * 3.0, pz * 0.7))) * 0.4);   // ground-in dirt
    float rim = smoothstep(halfW - 0.7, halfW - 0.05, abs(cx));
    alb = mix(alb, vec3(0.12, 0.14, 0.07) * (0.8 + 0.4 * vnoise(vec2(cx * 8.0, pz * 5.0))), rim * smoothstep(0.35, 0.75, vnoise(vec2(cx * 2.0, pz * 1.7))) * 0.6);   // moss at the ends
    float gap = top * mix(1.0 - smoothstep(0.012, 0.05 + fw, min(pf + jog, 1.0 - pf - jog)), 0.09, far);
    float rowD = min(abs(abs(cx) - vScale.x * 0.3), abs(cx));                                           // over the stringers
    float nail = top * (1.0 - smoothstep(0.012, 0.022, length(vec2(rowD, (pf - 0.5) * pw * 0.6)))) * step(rowD, 0.03) * (1.0 - far);
    alb = mix(alb, vec3(0.1, 0.09, 0.08), nail * 0.8);
    alb = mix(alb, vec3(0.025, 0.02, 0.015), gap * 0.9);
    alb *= 1.0 - (1.0 - top) * 0.25;                                                                     // plank ends and edges
    ao *= 1.0 - gap * 0.6 - top * mix(smoothstep(0.08, 0.0, min(pf, 1.0 - pf)), 0.08, far) * 0.15;
    spec = 0.035 + lane * 0.05; gloss = 10.0 + lane * 16.0;
  }
#endif
#if HAS(16)
  else if (mat == 16) { // floors: worn timber boards or cracked concrete tiles, dust & debris
    if (vInfo > 1.5 && an.y < 0.5) {                     // stair risers & slab edges: planks with grain
      float pv = fuv.y / 0.14; float pr = fract(pv);
      alb *= (0.7 + 0.3 * hash12(vec2(floor(pv), floor(fuv.x * 0.8)))) * (0.85 + 0.25 * vnoise(vec2(fuv.x * 20.0, pv * 3.0)));
      alb *= mix(0.5, 1.0, smoothstep(0.0, 0.12, pr));
      spec = 0.04; gloss = 12.0;
    } else if (vInfo > 1.5 && n.y < -0.5) {              // ceiling: joists and boards seen from below
      float j = smoothstep(0.08, 0.0, abs(fract(fuv.x / 0.6) - 0.5) - 0.42);
      alb *= (0.55 + 0.2 * vnoise(fuv * vec2(1.0, 18.0))) * mix(1.0, 0.6, j);
      spec = 0.02;
    } else if (n.y > 0.5) {
      vec2 u = pw.xz;
      if (vInfo > 0.5) {
        vec2 t = u / 0.33; vec2 tid = floor(t), tf = fract(t);
        float grout = 1.0 - smoothstep(0.0, 0.04, min(min(tf.x, tf.y), min(1.0 - tf.x, 1.0 - tf.y)));
        alb *= 0.8 + 0.3 * hash12(tid) + 0.1 * vnoise(u * 9.0);
        alb = mix(alb, alb * vec3(0.92, 1.06, 1.16), hash12(tid + 8.3) * 0.7);   // fired clay: some redder, some buff
        alb = mix(alb, alb * 0.45, grout);
        alb = mix(alb, alb * 0.5, (1.0 - smoothstep(0.0, 0.015, abs(vnoise(u * 2.5 + tid) - 0.5))) * step(0.7, hash12(tid + 1.7)));   // cracks
        n = bump(n, an, 1.0 - grout, 1.0 - grout, 1.0 - grout, 0.02, 0.0);
        spec = 0.06; gloss = 20.0;
      } else {
        float bw = 0.14; float row = floor(u.y / bw);
        float bx = u.x + hash12(vec2(row, 1.0)) * 3.0; float seg = floor(bx / 1.2);
        float gap = 1.0 - smoothstep(0.0, 0.06, min(fract(u.y / bw), 1.0 - fract(u.y / bw)));
        float joint = 1.0 - smoothstep(0.0, 0.01, min(fract(bx / 1.2), 1.0 - fract(bx / 1.2)) * 1.2);
        float grain = vnoise(vec2(bx * 2.0, u.y * 60.0 + row * 13.0));
        alb *= (0.72 + 0.35 * hash12(vec2(row, seg))) * (0.85 + 0.25 * grain);
        alb = mix(alb, vec3(0.06, 0.05, 0.04), max(gap, joint) * 0.8);
        float worn = smoothstep(0.6, 0.2, abs(vnoise(u * 0.4) - 0.5) * 2.0);   // scuffed paths
        alb = mix(alb, alb * 1.25 + 0.03, worn * 0.3);
        spec = 0.05; gloss = 14.0;
      }
      alb = mix(alb, vec3(0.32, 0.29, 0.24), smoothstep(0.55, 0.85, vnoise(u * 1.3 + 4.0)) * 0.45);   // plaster dust
      // crumbs of plaster fallen off the walls: chips of 4-20 mm, each its own shape and turn, thick along the walls and
      // in drifts, gone where they'd be under a pixel (they had been white 6 cm squares on a grid)
      float px = max(length(fdx), length(fdy)), near = 1.0 - smoothstep(0.004, 0.011, px);
      if (near > 0.0) {
        float lie = smoothstep(0.42, 0.8, vnoise(u * 0.8 + 9.0)) * 0.22 + smoothstep(0.4, 0.0, min(ed.x, ed.y)) * 0.22;
        vec2 g = u * 14.0, id = floor(g); vec2 h2 = hash22(id + 3.1);
        float on = step(1.0 - lie, hash12(id + 17.0)), sz = 0.06 + 0.22 * h2.x * h2.x;   // (in squares of 7 cm)
        vec2 q = fract(g) - 0.5 - (h2 - 0.5) * 0.5; float t = h2.y * 6.2832; q = vec2(cos(t) * q.x + sin(t) * q.y, cos(t) * q.y - sin(t) * q.x);
        float dd = max(max(abs(q.x) * 0.8, abs(q.y) * (1.1 + h2.x)), abs(q.x + q.y) * 0.75) - sz, w = max(px * 14.0, 0.01);
        alb *= 1.0 - on * near * 0.45 * (1.0 - smoothstep(0.0, 0.05 + w, dd));   // the shadow it sits in
        alb = mix(alb, vec3(0.42, 0.38, 0.32) * (0.6 + 0.5 * hash12(id + 5.0)), on * near * (1.0 - smoothstep(-w, 0.0, dd)));
      }
      ao = mix(0.65, 1.0, smoothstep(0.0, 0.5, min(ed.x, ed.y)));    // darker along the walls
    } else { alb *= 0.35; }
  }
#endif
#if HAS(11)
  else if (mat == 11) { // charred wreck
    alb = vec3(0.05, 0.045, 0.04) * (0.6 + 0.8 * vnoise(fuv * 3.0));
    float ember = smoothstep(0.82, 0.9, vnoise(fuv * 2.0 + uTime * 0.2));
    spec = 0.02; gloss = 8.0; ao = 1.0; emit = vec3(2.5, 0.6, 0.1) * ember * 0.6;   // (lit below, as it is: no wet, no occlusion)
  }
#endif
  // the HD pack: the photographed surface under the drawn one, on what stands still (walls, timber, concrete, stone,
  // rock, the fort's adobe; rust on containers and wrecks), laid on along the face as its patterns are
  if (uHd > 0.0 && outA < 0.0) {
    int L = -1; float k = 1.0;
    if (mat == 0) L = vInfo > 50000.0 && an.y < 0.5 ? HD_WOOD : HD_PLASTER;   // (a barn's boards)
    else if (mat == 2 || (mat == 18 && !(vInfo > 3.5 && vInfo < 4.5)) || mat == 25) L = HD_WOOD;   // (not timber that moves: laid by the world)
    else if (mat == 8) L = HD_CONCRETE;
    else if (mat == 17 || mat == 21 || mat == 36) { L = HD_ROCK; k = mat == 36 ? 0.6 : 0.8; }
    else if (mat == 27) L = HD_ADOBE;
    else if (mat == 24 || mat == 11 || mat == 19) { L = HD_RUST; k = 0.6; }
    if (L >= 0) {
      vec3 T, B; faceFrame(an, T, B);
      vec2 uv = fuv, gx = fdx, gy = fdy;
      if (L == HD_WOOD && lsz.x > lsz.y) { uv = uv.yx; gx = gx.yx; gy = gy.yx; vec3 t = T; T = B; B = t; }   // the grain along the piece
      hdTile(pw.xz + pw.yy);
      float sc = uHdL[L].w; vec3 nb;
      vec4 t = hdTap(L, uv * sc, gx * sc, gy * sc, nb);
      alb *= mix(vec3(1.0), min(t.rgb, vec3(2.5)), uHd * k);
      n = normalize(n + (T * nb.x + B * nb.y) * uHd * k * 0.8);
    }
  }
#endif
  if (outA < 0.0) {
  // snow on the tops of things out in the open (roofs, wall tops, sandbags, crates, timber, stone, rock); not on
  // vehicles, soldiers, glass or lights
  float snowUp = 0.0;
  vec3 sp = mat == 18 && vInfo > 3.5 && vInfo < 4.5 ? ls : wp;   // (snow and sand laid on timber that moves in its own space, as its grain is)
  if (uSnow > 0.0 && (mat == 0 || mat == 1 || mat == 2 || mat == 3 || mat == 8 || mat == 17 || mat == 18 || mat == 21 || (mat == 36 && vInfo < 3.5) || mat == 24 || mat == 25 || mat == 26 || mat == 27)) {
    // a crisp-edged cap of snow on what faces up (thinner, patchy, as the slope steepens), rounded off at the edges
    // (a landmark's concrete: slid off a dam's face, at just the slope where the noise had left it in half-metre specks)
    float up = mat == 1 ? smoothstep(-0.4, -0.2, n.y)   // roofs (stepped boxes): an even layer, over the steps' risers too - all but the undersides
                        : smoothstep(0.55, 0.85, n.y - (mat == 8 && vInfo < -0.5 ? 0.2 : 0.0) + (vnoise(sp.xz * 2.1) - 0.5) * 0.25);
    snowUp = uSnow * smoothstep(0.3, 0.55, up * (0.8 + 0.3 * vnoise(sp.xz * 1.3)));
    alb = mix(alb, vec3(0.6, 0.62, 0.65) * (0.96 + 0.05 * vnoise(sp.xz * 7.0)), snowUp);
    n = normalize(mix(n, vec3(0.0, 1.0, 0.0), snowUp * 0.5));
    spec = mix(spec, 0.06, snowUp); gloss = mix(gloss, 14.0, snowUp);
  }
  if (uSand > 0.0 && (mat == 0 || mat == 1 || mat == 3 || mat == 8 || mat == 17 || mat == 21 || mat == 36 || mat == 24 || mat == 25 || mat == 26 || mat == 27)) {   // windblown sand on ledges, roofs and sills, patchy
    float up = smoothstep(0.55, 0.9, n.y) * uSand * smoothstep(0.35, 0.75, vnoise(sp.xz * 0.9)) * 0.55;
    alb = mix(alb, vec3(0.6, 0.47, 0.3) * (0.9 + 0.15 * vnoise(sp.xz * 6.0)), up);
  }
  if (mat != 11 && (an.y > 0.5 && n.y > 0.0 || mat == 0 || mat == 9 || mat == 12 || mat == 4)) wetten(alb, spec, gloss, uWet * wetK * 0.8);
  if (mat == 3) { spec = min(spec, 0.05); gloss = min(gloss, 10.0); }   // burlap soaks up rain: darker, never shiny
  if (mat == 18 && !(vInfo > 2.5 && vInfo < 3.5)) { spec = min(spec, 0.1); gloss = min(gloss, 16.0); }   // bark and weathered wood: a damp sheen at most (bridge timber may stay slick)
  // baked occlusion: full on ambient, partial cavity darkening on everything
  if (mat != 11) { ao *= vAO; alb *= 0.6 + 0.4 * vAO; spec *= vAO; }
  vec3 day = roomLight(wp, n);
  vec3 col = shadeSh(alb, n, wp, spec, gloss, ao, sun) + emit;
#ifndef B_LITE
  if (mat == 16 && day.z > 0.0 && n.y > 0.5) {   // a window's light lying along the floor toward whoever looks at it
    vec3 v = normalize(uCamPos - wp); vec2 r = -v.xz, dw = day.xy / max(length(day.xy), 1e-4);
    float al = max(dot(r / max(length(r), 1e-3), dw), 0.0);
    col += uAmbSky * al * al * al * pow(1.0 - max(dot(n, v), 0.0), 3.0) * sqrt(day.z) * (vInfo > 0.5 ? 2.2 : 1.5) * ao;
  }
  if (mat == 33) {   // brass mirrors the sky and the sun in its own colour: a tumbling case flashes as a face turns to them
    vec3 v = normalize(uCamPos - wp), r = reflect(-v, n);
    col = col * 0.45 + alb * (mix(uSkyHor, uSkyZen, clamp(r.y, 0.0, 1.0)) * (0.3 + 0.5 * sun) + uSunColor * pow(max(dot(r, uSunDir), 0.0), 40.0) * 6.0 * sun);
  }
  if (mat == 28) {   // the polished floor mirrors the sky (its two colours, no skyColor call: BOX_FS inlines every one), dimmed in shadow
    vec3 v = normalize(uCamPos - wp), r = reflect(-v, n);
    float fr = 0.06 + 0.94 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
    col = mix(col, mix(uSkyHor, uSkyZen, clamp(r.y, 0.0, 1.0)) * (0.35 + 0.65 * sun), min(1.0, fr * 0.85 + 0.12));
  }
#endif
  outC = snowLitSh(col, alb, n, wp, snowUp, wp.xz, sun); outA = 1.0;
  }
  // the LOD view over buildings (uLodTint.a < 0: the eye in rgb, pixels per radian in -a): each box by its size on screen
  // against the renderer's cut (SMALL_PX 1.5, by shownSize: the root of its two longest sides) - green well over it,
  // yellow small, red within 3x of it, the next to go
  vec4 lt = uLodTint;
  if (lt.a < 0.0) {
    float top = max(vScale.x, max(vScale.y, vScale.z)), mid = vScale.x + vScale.y + vScale.z - top - min(vScale.x, min(vScale.y, vScale.z));
    float px = sqrt(top * mid) * -lt.a / max(1.0, distance(wp, lt.xyz));
    lt = px < 4.5 ? vec4(1.0, 0.3, 0.22, 0.7) : px < 12.0 ? vec4(1.0, 0.82, 0.15, 0.7) : vec4(0.25, 0.9, 0.35, 0.7);
  }
  if (uBackFaces > 0.0 && !gl_FrontFacing) { outC = vec3(1.0, 0.05, 0.75) * (0.35 + 0.65 * abs(dot(n, normalize(uCamPos - wp)))); lt = vec4(0.0); }
  // a landmark on the horizon (the archipelago's carrier: vInfo <= -1, models.js LANDMARK) takes half the haze, so a
  // ship 400-700 m off still reads as one; everything else the whole of it
  vec3 base = lodTintBy(outC, lt);
  outColor = vec4(mix(base, fog(base, wp), vInfo < -0.5 ? 0.5 : 1.0) * outA, outA);
}`;

// ---------------- Vehicles drawn with a texture sheet ----------------
// A vehicle modelled in full and baked onto one sheet for its three levels (tools/blender/vehicles/): drawn with BOX_VS
// (SHEET defined: each vertex's place on the sheet) and this. The sheet:
//   uSheetA  rgb what isn't the vehicle's own paint (steel, rubber, canvas, dirt, lettering), a how much of that paint
//            shows, / 1.4: the camouflage is laid there, so one sheet does every biome's and either side's colours
//   uSheetN  rg the normal in the sheet's own frame, b the roughness, a the occlusion
// The frame the normal is in comes from the screen's derivatives of the place in the world and on the sheet, taken at
// the top (a gradient op under a branch flattens it on Direct3D), so no tangents are sent and a side that shares the
// other's texels, mirrored, comes out right.
export const SHEET_FS = /* glsl */ `
${COMMON}
${ROOM_GLSL}
in vec3 vWorld; in vec3 vNormal; in vec3 vLocal; in vec4 vColor; in vec3 vScale; in float vAO; in float vInfo; in vec2 vUV;
uniform sampler2D uSheetA, uSheetN;
uniform float uBackFaces;   // (the model lab's, as BOX_FS)
uniform float uStripe;      // 1: this sheet's vehicles wear tiger stripe, 0: the three-tone patches (renderer.js STRIPED)
uniform float uGear;        // 1: a held weapon's sheet - its alpha is how much of a metal a place is, not paint (renderer.js HELD)
uniform float uCamo;        // how fine the pattern is: 1 a ground vehicle's, less for the bomber's (renderer.js CAMO_SCALE)
layout(location=0) out vec4 outColor;
layout(location=1) out vec4 oMask;
uniform vec2 uMask;
void main(){
  oMask = vec4(uMask.x, 0.0, 0.0, -uMask.y);
  vec3 wp = vWorld, n0 = dot(vNormal, vNormal) > 1e-12 ? normalize(vNormal) : vec3(0.0, 1.0, 0.0);
  vec3 dx = dFdx(wp), dy = dFdy(wp); vec2 ux = dFdx(vUV), uy = dFdy(vUV);
  vec4 A = texture(uSheetA, vUV), N = texture(uSheetN, vUV);
  vec3 px = cross(dy, n0), py = cross(n0, dx), T = px * ux.x + py * uy.x, B = px * ux.y + py * uy.y;
  float s = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-24));
  vec2 b = (N.rg - 128.0 / 255.0) * (255.0 / 127.0);
  vec3 n = normalize((T * b.x + B * b.y) * s + n0 * sqrt(max(1.0 - dot(b, b), 0.02)));
  float sun = shadowAt(wp, n0), rough = N.b, ao = N.a * vAO, up = smoothstep(0.35, 0.95, n.y);
  vec3 q = vLocal - 0.5, alb = A.rgb;
  float metal = A.a * uGear, paint = A.a * 1.4 * (1.0 - uGear); vec3 glow = vec3(0.0);
  if (vColor.a > 9.5 && uGear < 0.5) {   // knocked out (MAT.WRECK): soot, burnt through to dark rust in blotches, ash lying on top
    float big = fbm2(q.xz * 1.9 + q.y * vec2(1.6, 2.3) + 3.0), mid = vnoise(q.xy * 6.0 + q.z * 4.7), fine = vnoise(q.zy * 27.0 + q.x * 19.0);
    float rust = smoothstep(0.46, 0.7, big + (mid - 0.5) * 0.3 + (fine - 0.5) * 0.16) * (1.0 - 0.6 * up) * 0.85;
    vec3 c = mix(vec3(0.026, 0.024, 0.023) * (0.7 + 0.6 * fine), mix(vec3(0.062, 0.034, 0.024), vec3(0.15, 0.08, 0.047), mid) * (0.7 + 0.5 * fine), rust);
    c = mix(c, vec3(0.24, 0.23, 0.215) * (0.65 + 0.5 * mid), up * smoothstep(0.4, 0.75, fbm2(q.xz * 1.3 + 11.0)) * 0.6);
    alb = c * (0.5 + 0.5 * smoothstep(0.0, 0.12, dot(alb, vec3(0.33)) + paint * 0.1));   // (what was dark - grilles, rubber - darker still)
    glow = vec3(1.5, 0.3, 0.045) * smoothstep(0.87, 0.97, vnoise(q.xz * 2.4 + vec2(q.y * 3.0, uTime * 0.2))) * (1.0 - ao) * (1.0 - ao) * 0.8;   // embers down in the gaps
    rough = 0.8 + 0.15 * fine; ao *= ao;
  } else if (paint > 0.0) {
    // the camouflage: three tones of the side's paint, laid in the part's own space (so it sits still on it) and shifted
    // by the vehicle (vInfo): broad hard-edged patches, warped so no edge runs straight, or stripes
    vec3 c = vColor.rgb, k = q * uCamo + vec3(vInfo * 7.3, 0.0, vInfo * 4.1), camo;
    float e = (0.012 + (length(dx) + length(dy)) * 0.6) * uCamo;   // (an edge a pixel wide at least)
    if (uStripe > 0.5) {   // tiger stripe, as the Kessar soldiers wear (SKIN_FS): dark strokes running round the vehicle, each broken into lengths of a ragged width, over a ground in two tones
      float b = k.y * 2.0 - k.z * 4.6 + (vnoise(vec2(k.x - k.z * 0.5, k.y * 1.3 + k.z * 0.6) * 1.15 + 3.1) - 0.5) * 4.6 + (vnoise(vec2(k.x + k.z * 0.8, k.y - k.z * 0.7) * 3.4 + 8.7) - 0.5) * 2.1;
      float row = floor(b), st = abs(b - row - 0.5) * 2.0, u = k.x - k.y, es = min(e * 6.0, 0.5);
      float run = vnoise(vec2(u * 2.1 + row * 3.1, row * 1.7 + 0.5)), wide = 0.2 + 0.58 * vnoise(vec2(u * 4.6 + row * 3.1, row * 1.7 + 20.5));
      camo = mix(c * vec3(0.92, 0.9, 0.78), c * vec3(0.5, 0.54, 0.4), smoothstep(0.56 - e, 0.56 + e, vnoise(vec2(k.z * 1.7 + k.x * 0.9, k.y * 1.9 - k.x * 1.3) + 17.0)));
      camo = mix(camo, c * vec3(0.148, 0.153, 0.144), smoothstep(-es, es, wide * smoothstep(0.3, 0.46, run) - st - 0.04));
    } else {
      vec2 w = vec2(vnoise(k.zy * 1.9 + 3.1), vnoise(k.xz * 1.9 + 8.7)) - 0.5;
      float g1 = vnoise(vec2(k.z * 0.85 + k.x * 0.42, k.y * 0.95 - k.x * 0.62) + w * 0.75);
      float g2 = vnoise(vec2(k.z * 0.8 - k.x * 0.5 + 17.0, k.y * 0.9 + k.x * 0.55 + 5.0) + w.yx * 0.75);
      camo = mix(c * vec3(0.92, 0.9, 0.78), c * vec3(0.37, 0.4, 0.33), smoothstep(0.6 - e, 0.6 + e, g1));
      camo = mix(camo, c * vec3(0.78, 0.5, 0.42), smoothstep(0.64 - e, 0.64 + e, g2));
    }
    if (uSnow > 0.0) {   // whitewash brushed over it for the winter, worn off along the edges and where the crew climb
      float wash = smoothstep(0.36, 0.5, vnoise(k.zy * 1.4 + k.x * 1.1 + 21.0) * 0.6 + vnoise(k.xz * 5.0 + k.y * 6.0) * 0.4) * smoothstep(0.55, 0.85, paint * ao);
      camo = mix(camo, vec3(0.5, 0.51, 0.51), wash * 0.82 * uSnow);
    }
    alb += camo * paint;
  }
  // the land on it: dust thick in the desert, on what faces up and thinning up the sides; mud dark in the wet
  float low = smoothstep(1.3, 0.2, q.y);
  float dust = uSand * clamp(up * 0.4 + low * 0.25 + 0.06, 0.0, 0.6) * (0.55 + 0.6 * vnoise(q.xz * 3.0 + q.y * 2.0)) * (1.0 - uWet);
  if (vColor.a > 9.5) dust *= 0.3;   // (just burnt out: its coat went with the paint)
  dust *= 1.0 - uGear;   // (what's in the hands is kept clean)
  alb = mix(alb, vec3(0.5, 0.39, 0.25), dust); rough = mix(rough, 0.95, dust);
  if (uSnow > 0.0 && vColor.a > 7.5 && vColor.a < 8.5 && uGear < 0.5) {   // a landmark's (drawn as MAT.CONCRETE, its colours all on the sheet): snow lying on what faces up, as BOX_FS lays it, but not where the baked occlusion says something's overhead; in the part's own space, since cable car cabins move
    float cap = uSnow * smoothstep(0.3, 0.55, smoothstep(0.55, 0.85, n0.y + (vnoise(q.xz * 2.1) - 0.5) * 0.25) * (0.8 + 0.3 * vnoise(q.xz * 1.3 + 5.0))) * smoothstep(0.4, 0.7, ao);
    alb = mix(alb, vec3(0.6, 0.62, 0.65) * (0.96 + 0.05 * vnoise(q.xz * 7.0)), cap); rough = mix(rough, 0.9, cap); metal *= 1.0 - cap;
    n = normalize(mix(n, vec3(0.0, 1.0, 0.0), cap * 0.5)); ao = mix(ao, 1.0, cap * 0.5);
  }
  float glass = (1.0 - smoothstep(0.1, 0.3, rough)) * (1.0 - metal);   // (the optics' and lamps' panes: nothing else is so smooth)
  float r2 = max(rough * rough, 0.05), gloss = clamp(2.0 / (r2 * r2) - 2.0, 4.0, 220.0), spec = mix(0.035, max(alb.r, max(alb.g, alb.b)) * 0.7, metal) * (gloss + 8.0) / 8.0;   // (a metal's sheen is as bright as its own colour)
  spec = min(spec, 0.9) * ao;
  wetten(alb, spec, gloss, uWet * 0.8 * (0.4 + 0.6 * up) * (1.0 - glass));
  if (uGear > 0.5) roomLight(wp, n);   // (carried into a house: its rooms' daylight, as the arms holding it get)
  vec3 col = shadeSh(alb * (0.7 + 0.3 * ao) * (1.0 - 0.55 * metal), n, wp, spec, gloss, ao, sun) + glow;
  // the sky in what's smooth: glass, worn steel, wet paint (its two colours: skyColor is in fog already, and Direct3D inlines each)
  vec3 v = normalize(uCamPos - wp), r = reflect(-v, n);
  float sm = 1.0 - rough; sm = max(sm * sm, uWet * 0.45 * up);
  float fr = 0.04 + 0.18 * glass + 0.78 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  // (a metal mirrors all round, tinted its own colour, clearer at a grazing look; indoors what it mirrors is the room: gAmbK)
  vec3 F = mix(vec3(fr * sm), alb * (0.55 + 0.45 * sm) + (1.0 - alb) * sm * pow(1.0 - max(dot(n, v), 0.0), 5.0), metal);
  col = mix(col, mix(uAmbGnd, mix(uSkyHor, uSkyZen, clamp(r.y, 0.0, 1.0)), smoothstep(-0.15, 0.1, r.y)) * (0.45 + 0.55 * sun) * min(gAmbK, vec3(1.0)), F * ao);
  vec4 lt = uLodTint;
  if (uBackFaces > 0.0 && !gl_FrontFacing) { col = vec3(1.0, 0.05, 0.75) * (0.35 + 0.65 * abs(dot(n0, v))); lt = vec4(0.0); }
  vec3 base = lodTintBy(col, lt);
  outColor = vec4(fog(base, wp), 1.0);
}`;

// ---------------- Outcrops: bare rock (cragfield.js) ----------------
// A mesh an outcrop, in the world as it is. aLook: occlusion, its block's own shade, height over the ground (/ 4 m), 1 a stone of the scree
export const CRAG_VS = /* glsl */ `
layout(location=0) in vec3 aPos; layout(location=1) in vec4 aNormal; layout(location=2) in vec4 aLook;
uniform mat4 uViewProj;
out vec3 vWorld; out vec3 vNormal; out vec4 vLook;
void main(){ vWorld = aPos; vNormal = aNormal.xyz; vLook = aLook; gl_Position = uViewProj * vec4(aPos, 1.0); }`;
// The scan is laid on from the three sides (its hue mostly taken out: it's brown, this land's rock is grey), and once more much larger
// for its light and dark alone; over it what the weather does by where a place lies: beds, water stains down the steep faces, moss on
// what faces up and in the hollows, earth splashed up at the foot. **It's pale on purpose:** soldiers are dark, and stand in its shade: at half this
// they all but vanished against it (measured: CLAUDE.md, Outcrops)
export const CRAG_FS = /* glsl */ `
${COMMON}
in vec3 vWorld; in vec3 vNormal; in vec4 vLook;
uniform sampler2D uRockA, uRockN;
layout(location=0) out vec4 outColor;
layout(location=1) out vec4 oMask;
uniform vec2 uMask;
const vec3 MEAN = vec3(0.2235, 0.1416, 0.0811);   // (the scan's mean colour, linear: textures/hd/manifest.json)
void main(){
  oMask = vec4(uMask.x, 0.0, 0.0, -uMask.y);
  vec3 wp = vWorld, n0 = normalize(vNormal);
  float stone = vLook.a, over = vLook.b * 4.0;
  vec3 w = n0 * n0; w *= w; w *= w; w /= w.x + w.y + w.z;
  vec3 q = wp * mix(0.42, 1.3, stone);
  vec2 ux = q.zy, uy = q.xz + 0.37, uz = q.xy + 0.71;
  vec3 A = texture(uRockA, ux).rgb * w.x + texture(uRockA, uy).rgb * w.y + texture(uRockA, uz).rgb * w.z;
  vec3 Nx = texture(uRockN, ux).rgb, Ny = texture(uRockN, uy).rgb, Nz = texture(uRockN, uz).rgb;
  vec2 far2 = (abs(n0.x) > abs(n0.z) ? wp.zy : wp.xy) * 0.097 + 0.21;
  float big = dot(textureLod(uRockA, far2, 3.0).rgb, vec3(0.3, 0.55, 0.15)) / dot(MEAN, vec3(0.3, 0.55, 0.15));
  float h = Nx.b * w.x + Ny.b * w.y + Nz.b * w.z;   // (how far out of the scan's face a place stands)
  vec2 tx = Nx.rg * 2.0 - 1.0, ty = Ny.rg * 2.0 - 1.0, tz = Nz.rg * 2.0 - 1.0;
  vec3 g = vec3(0.0, tx.y, tx.x) * w.x + vec3(ty.x, 0.0, ty.y) * w.y + vec3(tz.x, tz.y, 0.0) * w.z;
  vec3 n = normalize(n0 + (g - n0 * dot(g, n0)) * 0.72);
  float k = dot(A, vec3(0.3, 0.55, 0.15)) / dot(MEAN, vec3(0.3, 0.55, 0.15));
  float m1 = vnoise(wp.xz * 0.33 + wp.y * vec2(0.41, -0.29) + 5.0), m2 = vnoise(wp.xz * 1.7 + wp.y * vec2(1.3, 0.9)), m3 = vnoise(wp.xy * 6.1 + wp.z * vec2(4.3, 5.1));
  vec3 alb = mix(vec3(0.5, 0.49, 0.46), vec3(0.565, 0.53, 0.46), smoothstep(0.3, 0.7, m1)) * mix(vec3(1.0), mix(vec3(k), A / MEAN, 0.35), 0.62);   // (the scan's own shadows, whole, were black blotches on rock this pale)
  alb *= mix(1.0, big, 0.3) * mix(0.84, 1.14, vLook.g) * mix(vec3(1.0), vec3(1.04, 0.74, 0.5), uSand);   // (the desert's is its cliffs' ochre)
  float steep = 1.0 - smoothstep(0.35, 0.75, abs(n0.y)), rock = 1.0 - stone;
  float bed = vnoise(vec2((wp.y + wp.x * 0.07 - wp.z * 0.05) * 2.1 + m2 * 0.5, dot(wp.xz, vec2(0.13, 0.17))));   // (the beds, as crags.js dips them)
  alb *= mix(1.0, 0.84 + 0.32 * bed, steep * rock);
  float run = vnoise(vec2(dot(wp.xz, vec2(1.31, 1.73)) + m2 * 0.35, wp.y * 0.24 + 7.0));
  alb *= 1.0 - steep * rock * smoothstep(0.5, 0.78, run) * 0.32;   // stains where the water runs down
  alb = mix(alb, vec3(0.62, 0.62, 0.54) * (0.7 + 0.5 * m3), smoothstep(0.68, 0.76, m3 * 0.55 + m2 * 0.45) * 0.45 * (1.0 - uSand) * rock);   // pale lichen
  float ao = mix(0.45, 1.3, vLook.r) * mix(0.85, 1.0, smoothstep(0.15, 0.55, h)), spec = 0.05, gloss = 12.0;
  // moss: thick on what faces up, thinning over the edges and down the damp ones, its rim ragged by the scan's own relief
  float moss = smoothstep(0.0, 0.3, n0.y * 0.85 + (m1 - 0.5) * 0.95 + (m2 - 0.5) * 0.75 + (m3 - 0.5) * 0.55 + (0.5 - h) * 0.6 + (1.0 - vLook.r) * 0.25 - smoothstep(0.0, 3.6, over) * 0.12 - 0.6) * smoothstep(0.12, 0.5, n0.y) * (1.0 - uSand) * (1.0 - uSnow * 0.6);
  moss *= mix(1.0, 0.5, stone);
  vec3 tuft = texture(uRockN, (w.y > 0.4 ? wp.xz : abs(n0.x) > abs(n0.z) ? wp.zy : wp.xy) * 1.9).rgb;   // (its tufts: the scan's relief again, small, laid on from the side it faces: from above alone they ran down it as fur)
  alb = mix(alb, mix(vec3(0.045, 0.062, 0.016), vec3(0.135, 0.14, 0.036), smoothstep(0.2, 0.75, tuft.b * 0.6 + m3 * 0.4)) * (0.75 + 0.5 * m2), moss * 0.92);
  n = normalize(mix(n, n0 + vec3(tuft.r - 0.5, 0.0, tuft.g - 0.5) * 1.3, moss * 0.65));
  // earth at its foot
  float foot = rock * smoothstep(0.55, 0.0, over + (m2 - 0.5) * 0.5 + (h - 0.5) * 0.2);
  alb = mix(alb, mix(vec3(0.115, 0.088, 0.055), vec3(0.42, 0.33, 0.21), uSand) * (0.75 + 0.5 * m3), foot * 0.75);
  ao *= mix(1.0, 0.72, foot);
  if (uSnow > 0.0) {   // snow lying on what faces up
    float cap = uSnow * smoothstep(0.3, 0.55, smoothstep(0.5, 0.85, n0.y + (m2 - 0.5) * 0.3)) * smoothstep(0.3, 0.6, vLook.r);
    alb = mix(alb, vec3(0.6, 0.62, 0.65), cap); n = normalize(mix(n, vec3(0.0, 1.0, 0.0), cap * 0.5)); ao = mix(ao, 1.0, cap * 0.5);
  }
  wetten(alb, spec, gloss, uWet * (0.55 + 0.45 * clamp(n.y, 0.0, 1.0)));
  outColor = vec4(fog(lodTint(shadeSh(alb * (0.8 + 0.2 * ao), n, wp, spec, gloss, ao, shadowAt(wp + n0 * 0.16 + uSunDir * 0.3, n0))), wp), 1.0);   // (the sun's shadow asked for a little off the face: what casts it is the coarser middle level, up to 0.3 m proud of this one here and there, and the face lay blotched in its own shadow)
}`;
// The trenches' earth and the water in the shell holes (trenchfield.js; drawn with CRAG_VS). vLook: open to the sky, what it is (0 spoil,
// 1/3 wall, 2/3 floor, 1 water), m under the ground's own height (of 2), how thin it lies: it runs out in patches
// there. On the spoil the third is how far out it is instead: the grass comes back. Kept a mid brown: soldiers are dark
export const MUD_FS = /* glsl */ `
${COMMON}
in vec3 vWorld; in vec3 vNormal; in vec4 vLook;
uniform sampler2D uRockA, uRockN;
layout(location=0) out vec4 outColor;
layout(location=1) out vec4 oMask;
uniform vec2 uMask; uniform vec3 uSandCol;
const vec3 MEAN = vec3(0.041, 0.0216, 0.0078);   // (the scan's mean colour, linear: textures/hd/manifest.json)
void main(){
  oMask = vec4(uMask.x, 0.0, 0.0, -uMask.y);
  vec3 wp = vWorld, n0 = normalize(vNormal);
  float under = vLook.b * 2.0, pool = step(0.9, vLook.g), inside = smoothstep(0.15, 0.3, vLook.g);
  vec3 w = n0 * n0; w *= w; w /= w.x + w.y + w.z;
  vec3 q = wp * 0.43;
  vec3 A = texture(uRockA, q.zy).rgb * w.x + texture(uRockA, q.xz).rgb * w.y + texture(uRockA, q.xy).rgb * w.z;
  vec3 Nx = texture(uRockN, q.zy).rgb, Ny = texture(uRockN, q.xz).rgb, Nz = texture(uRockN, q.xy).rgb;
  float h = Nx.b * w.x + Ny.b * w.y + Nz.b * w.z;
  vec2 tx = Nx.rg * 2.0 - 1.0, ty = Ny.rg * 2.0 - 1.0, tz = Nz.rg * 2.0 - 1.0;
  vec3 g = vec3(0.0, tx.y, tx.x) * w.x + vec3(ty.x, 0.0, ty.y) * w.y + vec3(tz.x, tz.y, 0.0) * w.z;
  vec3 n = normalize(n0 + (g - n0 * dot(g, n0)) * 0.9);
  float k = dot(A, vec3(0.3, 0.55, 0.15)) / dot(MEAN, vec3(0.3, 0.55, 0.15));
  float m1 = vnoise(wp.xz * 0.45 + 3.0), m2 = vnoise(wp.xz * 2.1 + wp.y * 1.3), m3 = vnoise(wp.xz * 7.3 + wp.y * 5.1);
  bool frayed = pool < 0.5 && vLook.a > 0.02 && vLook.a * 1.15 > m2 * 0.45 + m3 * 0.3 + h * 0.4;
  if (frayed && uSnow < 0.5) discard;   // (it runs out into the grass in patches, by its own clods)
  if (pool + inside < 0.5 && under > 1.3 + (m2 - 0.5) * 0.6 && n0.y < 0.84 + (m1 - 0.5) * 0.08) discard;   // (nor up a steep side well out from the trench: that's the ground's own rock)
  vec3 dry = mix(vec3(0.165, 0.12, 0.078), vec3(0.235, 0.177, 0.118), smoothstep(0.25, 0.75, m1)), damp = vec3(0.115, 0.082, 0.052);
  float wet = clamp((1.0 - inside) * min(vLook.g, 0.14) * 6.0 + inside * 0.55 + under * inside * 0.25 + under * (1.0 - inside) * 0.12 + smoothstep(0.55, 0.3, h) * 0.45 + (m1 - 0.5) * 0.5 + uWet * 0.7, 0.0, 1.0);
  dry = mix(dry, vec3(0.42, 0.31, 0.19), uSand * 0.85); damp = mix(damp, vec3(0.27, 0.19, 0.115), uSand * 0.85);   // (the desert's: sand and hardpan)
  vec3 alb = mix(dry, damp, wet) * mix(1.0, clamp(k, 0.3, 1.8), 0.45) * (0.85 + 0.3 * m3);
  // trodden grass coming back over it further out
  float far = (1.0 - inside) * (1.0 - pool) * smoothstep(0.35, 0.85, under * 0.5 + (m2 - 0.5) * 0.7 + (m1 - 0.5) * 0.6);
  alb = mix(alb, mix(vec3(0.085, 0.092, 0.035), vec3(0.15, 0.145, 0.06), m3) * mix(0.8, 1.2, h), far * 0.75 * (1.0 - uSand) * (1.0 - uSnow));
  float drift = 0.0;
  if (uSand > 0.0) {   // the desert's sand blown back over it, more further out, as it lies on the ground round it (TERRAIN_FS: sandAmt, sandC)
    float n2 = vnoise(wp.xz * 0.7), sl = 1.0 - n0.y;
    float hold = (1.0 - smoothstep(0.17, 0.32, sl + (n2 - 0.5) * 0.1)) * (1.0 - smoothstep(0.55, 0.78, vnoise(wp.xz * 0.017 + 21.0) + n2 * 0.12) * 0.7);
    drift = uSand * (1.0 - inside) * (1.0 - pool) * mix(0.3, 1.0, smoothstep(0.05, 0.4, under * 0.5 + (m2 - 0.5) * 0.25)) * hold;
    alb = mix(alb, mix(uSandCol * 0.9, uSandCol * vec3(1.12, 1.08, 1.0), smoothstep(0.3, 0.8, vnoise(wp.xz * 0.045 + 7.0))) * (0.87 + 0.14 * n2 + 0.1 * m3), drift);
    wet *= 1.0 - drift; n = normalize(mix(n, n0, drift * 0.7));
  }
  float ao = vLook.r, spec = mix(0.05, 0.5, wet * wet), gloss = mix(12.0, 60.0, wet);
  // wet lying in the hollows of the floor and the spoil: the scan's own low places, smooth and mirroring the sky
  float lie = max(pool, smoothstep(0.42, 0.3, h + (m2 - 0.5) * 0.25 - inside * 0.05) * smoothstep(0.8, 0.95, n0.y) * wet);
  float snow = 0.0;
  // snow as it lies on the ground round it (TERRAIN_FS: its colour, its light), over the wet too. Bare earth down a shell hole's sides,
  // crumbs of it along a trench's lip, and where it runs out nothing but clods thrown there, the ground's own snow between them (a
  // second sheet of snow lying on that had shown its edge, whatever its colour)
  if (uSnow > 0.0) {
    float z = h * 0.5 + m2 * 0.25 + m3 * 0.25, deep = clamp(vLook.g / 0.26, 0.0, 1.0) * (1.0 - inside);
    float bare = smoothstep(-0.05, 0.05, z - mix(0.6, 0.47, deep) - smoothstep(0.33, 0.41, vLook.g) * 0.12 - vLook.a * 0.2) * step(0.01, vLook.g + vLook.a) * (1.0 - inside);
    bare = max(bare * 0.9, (1.0 - inside) * smoothstep(0.58, 0.72, h + (m3 - 0.5) * 0.3) * smoothstep(0.22, 0.0, under + (m2 - 0.5) * 0.2) * 0.75);
    if (vLook.g < 0.5 && n0.y > 0.4 && bare < 0.45 && vLook.g + vLook.a > 0.01) discard;
    snow = uSnow * smoothstep(0.6, 0.85, n0.y + (m2 - 0.5) * 0.3) * (1.0 - bare); lie *= 1.0 - snow;
  }
  vec3 v = normalize(uCamPos - wp);
  vec3 pn = normalize(vec3((vnoise(wp.xz * 3.0 + uDrift.xz * 0.5) - 0.5) * 0.05, 1.0, (vnoise(wp.zx * 3.0 - uDrift.xz * 0.4) - 0.5) * 0.05));
  n = normalize(mix(n, pn, lie)); alb = mix(alb, vec3(0.075, 0.056, 0.036), lie * mix(0.8, 1.0, pool)); spec *= 1.0 - lie * 0.5;
  if (snow > 0.0) {
    alb = mix(alb, mix(vec3(0.5, 0.53, 0.58), vec3(0.62, 0.635, 0.66), smoothstep(0.25, 0.8, vnoise(wp.xz * 0.035 + 11.0) * 0.6 + vnoise(wp.xz * 0.21) * 0.4)) * mix(0.9, 1.06, smoothstep(0.2, 0.6, h)), snow);
    spec = mix(spec, 0.1, snow); gloss = mix(gloss, 30.0, snow); n = normalize(mix(n, n0, snow * 0.6)); ao = mix(ao, 1.0, snow * (1.0 - inside) * 0.8);
  }
  float sun = shadowAt(wp + n0 * 0.05, n0);
  vec3 c = snowLitSh(shadeSh(alb * (0.75 + 0.25 * ao), n, wp, spec, gloss, ao, sun), alb, n, wp, snow, wp.xz, sun);
  float fr = 0.03 + 0.05 * pool + 0.92 * pow(1.0 - clamp(dot(v, n), 0.0, 1.0), 5.0);
  c = mix(c, skyColor(reflect(-v, n)) * mix(0.55, 1.0, ao), lie * fr * 0.85);
  outColor = vec4(fog(lodTint(c), wp), 1.0);
}`;

// ---------------- Foliage: trees & bushes with procedural leaf cards ----------------
// aPart: 0 bark, 1 broad leaves, 2 needles, 3 birch bark
// What sways carries its own motion for TAA (the VEL variants of the tree and grass programs, treeV / grassV, used only
// while TAA is on): the vertex worked out again as last frame had it, and the pixel's way across the screen since then
// into the mask's g and b (TAA_FS)
const VEL_VS = `#ifdef VEL
uniform mat4 uPrevVp; uniform float uTimeP; uniform vec4 uWindP; out highp vec3 vPrev;
#endif`;
const VEL_FS = `#ifdef VEL
in highp vec3 vPrev; uniform vec4 uVelK;   // uVelK: 1 / the render size, this frame's jitter in the frame's uv
layout(location=1) out vec4 oMask;
#define VEL_OUT oMask = vec4(0.0, gl_FragCoord.xy * uVelK.xy - uVelK.zw - (vPrev.xy / vPrev.z * 0.5 + 0.5), -1.0);
#else
#define VEL_OUT
#endif`;
// how far up the trees' pictures from above are taken (renderer.js bakeTrees)
export const TREE_UP = 0.7;
export const TREE_VS = /* glsl */ `
#define SIN_UP ${Math.sin(TREE_UP).toFixed(5)}
#define COS_UP ${Math.cos(TREE_UP).toFixed(5)}
#if defined(WOOD) && !defined(BAKE)
// a detailed wood's (woodfield.js): every kind in one draw, its vertices out of a picture by the kind its instance names (over how burnt, 16 a kind)
#define KINDS
layout(location=0) in vec4 iPos;
layout(location=1) in vec4 iScale;
uniform highp sampler2D uMeshT;   // three texels a vertex: place and part, normal and openness, uv
uniform ivec2 uMesh;   // where kind 0's would begin, how many each has
uniform vec3 uKinds[48];   // by kind: its leaves' two colours, its bark
flat out vec3 vLeafA; flat out vec3 vLeafB; flat out vec3 vBark;
vec3 aPos, aNormal; vec2 aUV, aPart;
#else
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUV;
layout(location=3) in vec2 aPart;    // part, ao
layout(location=4) in vec4 iPos;     // x,y,z, seed (fraction) + how burnt (whole part: 0..15, wildfire in main.js)
layout(location=5) in vec4 iScale;   // uniform scale, xz scale, fall angle, fall dir (standing, fall angle 0: the share of its cards left out)
#endif
uniform mat4 uViewProj;
uniform float uTime;
uniform vec4 uWind;
uniform vec3 uCamPos;
uniform vec4 uBenders[4]; // x, z, radius, strength: helicopter rotor downwash
centroid out vec3 vWorld; centroid out vec3 vNormal; centroid out vec2 vUV; out float vPart; out float vSeed; centroid out float vAO; out float vBurn;
${VEL_VS}
invariant gl_Position;   // (the foliage's depth pre-pass and its shading pass must put every pixel at the same depth)
// where the vertex stands at time tm in wind wd, and its normal there
vec3 treeAt(float tm, vec4 wd, out vec3 n){
  float seed = fract(iPos.w);
  vec3 p = aPos * vec3(iScale.y, iScale.x, iScale.y);
  n = aNormal;
  float h = max(aPos.y, 0.0) * iScale.x;
  // hierarchical wind: whole-tree bend + gust sway + leaf flutter
  float ws = wd.z;
  float t = tm + seed * 37.0;
  float bend = h * h * 0.0012 * ws * (1.0 + 0.35 * sin(t * 0.6 + wd.w));
  float sway = h * h * 0.0009 * (0.4 + ws * 0.12) * sin(t * 1.4);
  p.xz += wd.xy * bend + vec2(sway, sway * 0.6);
  p.xz += h * 0.035 * vec2(sin(seed * 91.0), cos(seed * 57.0));     // each tree leans its own way a little
  if (aPart.x > 0.5 && aPart.x < 2.5) {
    float fl = sin(t * (5.0 + ws * 0.5) + dot(aPos, vec3(7.0, 5.0, 11.0))) * (0.01 + ws * 0.006);
    p += n * fl * iScale.x;
  }
  float c = cos(seed * 30.0), s = sin(seed * 30.0);
  p.xz = mat2(c, -s, s, c) * p.xz; n.xz = mat2(c, -s, s, c) * n.xz;
  // rotor downwash: a low helicopter pushes the crowns away from it and buffets them (the trunk base stays put)
  if (iScale.z <= 0.0) for (int i = 0; i < 4; i++) {
    vec4 B = uBenders[i];
    if (B.w <= 0.0) continue;
    vec2 d = iPos.xz - B.xy; float l = length(d), r = B.z * 1.7;
    if (l > r) continue;
    float k = B.w * smoothstep(r, r * 0.15, l);
    vec2 dir = l > 0.1 ? d / l : vec2(1.0, 0.0);
    float buf = 0.75 + 0.25 * sin(tm * 9.0 + seed * 50.0) + 0.15 * sin(tm * 23.0 + aPos.y);
    p.xz += dir * h * h * 0.0055 * k * buf;
    p += n * sin(tm * 17.0 + dot(aPos, vec3(9.0, 7.0, 13.0))) * 0.03 * k * step(0.5, aPart.x);   // leaves thrash
  }
  // falling (felled tree): rotate about base around horizontal axis
  if (iScale.z > 0.0) {
    float a = mod(iScale.z, 4.0), fd = iScale.w;   // (over it, in tenths: how much of its crown was shot away)
    vec3 axis = vec3(cos(fd), 0.0, -sin(fd));
    float ca = cos(a), sa = sin(a);
    p = p * ca + cross(axis, p) * sa + axis * dot(axis, p) * (1.0 - ca);
    n = n * ca + cross(axis, n) * sa + axis * dot(axis, n) * (1.0 - ca);
  }
  return iPos.xyz + p;
}
void main(){
  float seed = fract(iPos.w), burn = floor(iPos.w) / 15.0; vec3 n;
#ifdef KINDS
  int kind = int(iPos.w) >> 4, v = uMesh.x + kind * uMesh.y + gl_VertexID; ivec2 at = ivec2((v & 255) * 3, v >> 8);
  vec4 m0 = texelFetch(uMeshT, at, 0), m1 = texelFetch(uMeshT, at + ivec2(1, 0), 0);
  aPos = m0.xyz; aNormal = m1.xyz; aPart = vec2(m0.w, m1.w); aUV = texelFetch(uMeshT, at + ivec2(2, 0), 0).xy;
  burn = float(int(iPos.w) & 15) / 15.0; vLeafA = uKinds[kind * 3]; vLeafB = uKinds[kind * 3 + 1]; vBark = uKinds[kind * 3 + 2];
#endif
#if !defined(BAKE)
  if (aPart.x > 3.5) {   // a picture of a tree (renderer.js bakeTrees, billboard), upright and turned to the camera
    vec3 mid = iPos.xyz + vec3(0.0, aNormal.y * iScale.x, 0.0), to = uCamPos - mid;
    float l = max(length(to.xz), 0.01), up = step(0.36 + (seed - 0.5) * 0.24, atan(to.y, l));   // (level with it, or from above: not all changing over at once)
    float se = up * SIN_UP, ce = mix(1.0, COS_UP, up);
    vec3 h = vec3(to.x / l, 0.0, to.z / l), r = vec3(h.z, 0.0, -h.x);
    vWorld = mid + r * aPos.x * iScale.y + (vec3(0.0, ce, 0.0) - h * se) * aPos.y * iScale.x;
    vNormal = vec3(r.x, se, r.z); vPart = aPart.x; vSeed = seed; vAO = 1.0; vBurn = iScale.w;   // (its axes; the share of it left out)
    vUV = (vec2(floor(fract(seed * 13.7) * 4.0) * 2.0 + up, aNormal.x) + aUV) / vec2(8.0, 12.0);
    gl_Position = uViewProj * vec4(vWorld, 1.0);
#ifdef VEL
    vPrev = (uPrevVp * vec4(vWorld, 1.0)).xyw;
#endif
    return;
  }
#endif
  vWorld = treeAt(uTime, uWind, n); vNormal = n; vUV = aUV; vPart = aPart.x; vSeed = seed; vAO = aPart.y; vBurn = burn;
  gl_Position = uViewProj * vec4(vWorld, 1.0);
  // coming in or changing mesh (renderer.js TREE_SWAP, TREE_EDGE): card by card, spread evenly over the crown (a card is
  // six vertices in a row), its wood in one while the crown is thin: left out, a card is past the far plane
  float less = iScale.z > 0.0 ? floor(iScale.z / 4.0) * 0.1 : iScale.w;
  if (less > 0.0 && (aPart.x < 0.5 || aPart.x > 2.5 ? less > 0.7 : fract(float(gl_VertexID / 6) * 0.618034 + seed) < less)) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
#ifdef VEL
  { vec3 n0; vPrev = (uPrevVp * vec4(treeAt(uTimeP, uWindP, n0), 1.0)).xyw; }
#endif
}`;

export const TREE_FS = /* glsl */ `
${COMMON}
centroid in vec3 vWorld; centroid in vec3 vNormal; centroid in vec2 vUV; in float vPart; in float vSeed; centroid in float vAO; in float vBurn;
#if defined(WOOD) && !defined(BAKE)   // (by its kind, TREE_VS)
flat in vec3 vLeafA; flat in vec3 vLeafB; flat in vec3 vBark;
#define uLeafColor vLeafA
#define uLeafColor2 vLeafB
#define uBark vBark
#else
uniform vec3 uLeafColor;
uniform vec3 uLeafColor2;
uniform vec3 uBark;   // (a detailed wood's) the layer, how steep its relief is across and up
#endif
#ifdef BAKE
uniform vec3 uBakeR, uBakeU, uBakeF; uniform float uBakeN;
#endif
layout(location=0) out vec4 outColor;
${VEL_FS}
uniform float uCut;        // (SHADOW: the leaf mask's cut, shadow map or depth pre-pass)
#define PRE_LEAF (uLeafColor2 * (uAmbSky + uSunColor * 0.15))   // (the pre-pass's: a leaf in the shade, where the shading pass should miss a pixel of it)
uniform sampler2D uLeafTex; // baked atlas (renderer.bakeLeafAtlas): 4 sprays (row 0) + 4 needle sprays (row 1); r tint, g shade, b wood, a coverage
// a card's tile: its u runs over [2 sel, 2 sel + 1] (foliageGeometry) - sel 0 a broadleaf spray by the tree's seed (or
// any needle spray), 1 the birch's, 2 the acacia's
#ifdef WOOD
uniform highp sampler2DArray uBarkT;   // (woodfield.js) bark, a layer a kind: its colour, its height
uniform vec4 uCover[32];   // (wood-files.js) by tile and mip level: what its coverage is multiplied by, so as much of a spray shows as close by
float coverAt(int i){ return uCover[i >> 2][i & 3]; }
#endif
float foliageMask(vec2 uv, float row, out float tint, out float shade, out float wood, out float sel){
#ifdef WOOD   // (the wood's own atlas: a card's uv is its place in it, the wood's share not times the coverage)
  vec4 w = texture(uLeafTex, uv); sel = 0.0; tint = w.r; shade = w.g; wood = w.b;
  vec2 wp = uv * 2048.0; ivec2 tile = ivec2(clamp(uv, 0.0, 0.9999) * 4.0);
  float l = clamp(0.5 * log2(max(dot(dFdx(wp), dFdx(wp)), dot(dFdy(wp), dFdy(wp)))), 0.0, 6.99); int k = (tile.y * 4 + tile.x) * 8 + int(l);
  return w.a * mix(coverAt(k), coverAt(k + 1), fract(l));
#else
  sel = floor(uv.x * 0.5 + 0.25);
  uv.x -= sel * 2.0;
  float variant = sel > 0.5 ? sel + 1.0 : floor(fract(vSeed * 7.31) * (row > 0.5 ? 4.0 : 2.0));
  vec2 tuv = (vec2(variant, row) + clamp(uv, 0.004, 0.996)) / vec2(4.0, 2.0);
  vec4 m = texture(uLeafTex, tuv);
  tint = m.r; shade = m.g; wood = clamp(m.b / max(m.a, 0.02), 0.0, 1.0);
  // keep coverage when the mask is minified (mip averaging would otherwise thin distant canopies)
  vec2 px = tuv * vec2(textureSize(uLeafTex, 0));
  float lod = max(0.0, 0.5 * log2(max(dot(dFdx(px), dFdx(px)), dot(dFdy(px), dFdy(px)))));
  return m.a * (1.0 + lod * 0.28);
#endif
}
void main(){
  vec3 n = normalize(gl_FrontFacing ? vNormal : vNormal);
  float alpha = 1.0, tint = 0.5, shade = 0.55, wood = 0.0, sel = 0.0, open = vAO;   // (open: how far out in the crown)
  vec3 alb;
  float barkH = 0.0, rough = 0.0;
#ifdef WOOD
  vec2 bx = dFdx(vUV), by = dFdy(vUV); vec3 wx = dFdx(vWorld), wy = dFdy(vWorld);
  float barkAt = 1.0;
  if (vPart < 0.5 || vPart > 2.5 && vPart < 3.5) {   // bark out of a picture, moss on it low down and on the side away from the sun's
    vec4 a = textureGrad(uBarkT, vec3(vUV, uBark.x), bx, by);
    alb = a.rgb * (0.85 + 0.3 * vSeed); barkAt = a.a;
    float moss = smoothstep(2.6, 0.2, vUV.y * 2.0 + n.z * 0.9) * smoothstep(0.35, 0.65, vnoise(vUV * vec2(6.0, 9.0) + vSeed * 9.0) * 0.6 + a.a * 0.5);
    alb = mix(alb, vec3(0.07, 0.1, 0.03) * (0.7 + 0.6 * a.a), moss * 0.8);
    float nigh = 1.0 - smoothstep(10.0, 18.0, distance(vWorld, uCamPos));
    if (nigh > 0.0) {   // its relief, out of the height a texel on
      vec3 T = wx * by.y - wy * bx.y, V = wy * bx.x - wx * by.x; float k = inversesqrt(max(max(dot(T, T), dot(V, V)), 1e-20)) * sign(bx.x * by.y - bx.y * by.x);
      vec2 q = clamp((a.a - vec2(textureGrad(uBarkT, vec3(vUV.x + 1.0 / 512.0, vUV.y, uBark.x), bx, by).a, textureGrad(uBarkT, vec3(vUV.x, vUV.y + 1.0 / 1024.0, uBark.x), bx, by).a)) * uBark.yz * nigh, -0.65, 0.65);
      n = normalize(n * sqrt(1.0 - dot(q, q)) + (T * q.x + V * q.y) * k);
    }
  } else
#endif
  if (vPart < 0.5) {
    // furrowed bark: long plates split by dark fissures, moss low on the trunk, pale lichen
    vec2 q = vec2(vUV.x * 13.0, vUV.y * 7.0);
    float f = vnoise(q + vec2(vnoise(q * vec2(0.5, 2.0)) * 1.5, 0.0));
    float plate = smoothstep(0.08, 0.3, abs(f - 0.5));
    float grain = vnoise(vec2(vUV.x * 40.0, vUV.y * 90.0));
    barkH = plate * 0.8 + grain * 0.2;
    alb = mix(vec3(0.07, 0.05, 0.035), vec3(0.3, 0.22, 0.15), plate) * (0.75 + 0.45 * grain) * (0.85 + 0.3 * vSeed);
    float moss = smoothstep(0.55, 0.75, vnoise(vUV * vec2(5.0, 9.0) + vSeed * 9.0)) * smoothstep(0.75, 0.05, vUV.y) * plate;
    alb = mix(alb, vec3(0.13, 0.19, 0.06), moss * 0.75);
    alb = mix(alb, vec3(0.5, 0.52, 0.44), smoothstep(0.8, 0.86, vnoise(vUV * vec2(22.0, 31.0) + 4.0)) * 0.5);
    rough = 1.0;
  } else if (vPart > 3.5) {   // a picture of a tree: its colour before any light, its normal by the picture's axes
    vec4 a = texture(uLeafTex, vUV), b = texture(uLeafTex, vUV + vec2(0.0, 0.5));
    vec2 px = vUV * vec2(textureSize(uLeafTex, 0));
    alpha = a.a * (1.0 + max(0.0, 0.5 * log2(max(dot(dFdx(px), dFdx(px)), dot(dFdy(px), dFdy(px))))) * 0.28);
    if (vBurn > 0.0) alpha *= step(vBurn, hash12(floor(vUV * vec2(160.0, 240.0)) + vSeed * 7.0));   // coming in, leaf by leaf
#ifdef SHADOW
    if (alpha < uCut) discard;
    outColor = vec4(PRE_LEAF, clamp((alpha - uCut) / 0.3, 0.0, 1.0)); return;
#endif
    float k = 1.0 / max(a.a, 0.02);
    alb = a.rgb * k; alb *= alb * (0.75 + 0.5 * vSeed);
    vec3 q = b.rgb * k * 2.0 - 1.0, r = normalize(vec3(vNormal.x, 0.0, vNormal.z)), h = vec3(-r.z, 0.0, r.x);
    float se = vNormal.y, ce = sqrt(max(0.0, 1.0 - se * se));
    n = normalize(r * q.x + (vec3(0.0, ce, 0.0) - h * se) * q.y + (h * ce + vec3(0.0, se, 0.0)) * q.z);
    open = clamp(b.a * k, 0.0, 1.0);
  } else if (vPart > 2.5) {
    // birch: chalk-white skin with fine lenticel dashes, black scars, a rough dark foot
    float scar = smoothstep(0.6, 0.7, vnoise(vec2(vUV.x * 4.0, vUV.y * 26.0)));
    float dash = smoothstep(0.66, 0.74, vnoise(vec2(vUV.x * 7.0, vUV.y * 150.0))) * smoothstep(0.35, 0.6, vnoise(vec2(vUV.x * 9.0 + 3.0, vUV.y * 12.0)));
    float foot = smoothstep(0.42, 0.08, vUV.y + vnoise(vec2(vUV.x * 9.0, vUV.y * 6.0)) * 0.25);
    alb = mix(vec3(0.84, 0.82, 0.75), vec3(0.9, 0.83, 0.72), vnoise(vUV * vec2(3.0, 5.0)));     // cream and pink patches
    alb = mix(alb, vec3(0.34, 0.3, 0.26), dash * 0.5);
    alb = mix(alb, vec3(0.05, 0.045, 0.04), max(scar, foot));
    barkH = 1.0 - max(max(scar, foot), dash * 0.6);
    rough = 0.6;
  } else {
    alpha = foliageMask(vUV, vPart < 1.5 ? 0.0 : 1.0, tint, shade, wood, sel);
    // burning away: card by card the leaves wither and drop (a burnt-out tree stands bare)
    if (vBurn > 0.0) {
      float card = fract(sin(dot(floor(vNormal * 5.0), vec3(12.9, 78.2, 37.7)) + vSeed * 17.0) * 43758.5);
      alpha *= step(vBurn * 1.08, card * 0.92 + 0.04) * step(vBurn, 0.97);
    }
#ifdef SHADOW   // depth alone: the shadow map (uCut 0.5) and the foliage's depth pre-pass (0.35, where the shading
    // pass would draw, at the same coverage: the alpha is for alpha-to-coverage, which the shadow pass leaves off)
    if (alpha < uCut) discard;
    outColor = vec4(PRE_LEAF, clamp((alpha - uCut) / 0.3, 0.0, 1.0)); return;
#endif
    alb = mix(uLeafColor, uLeafColor2, tint) * (0.75 + 0.5 * vSeed);
    alb = mix(alb, vec3(0.2, 0.11, 0.05), smoothstep(0.0, 0.5, vBurn));   // scorched brown before they go
    alb = mix(alb, alb * vec3(1.25, 1.05, 0.55), smoothstep(0.75, 1.0, tint) * 0.5); // sun-bleached leaves
    if (vPart > 1.5) {
      // needles: brown and thin near the trunk, fresh pale growth at the tips of the spray
#ifdef WOOD
      float up = fract(vUV.y * 4.0);
#else
      float up = vUV.y;
#endif
      alb = mix(vec3(0.15, 0.1, 0.05), alb, smoothstep(0.02, 0.3, up));
      alb *= mix(vec3(1.0), vec3(1.25, 1.35, 0.95), smoothstep(0.72, 1.0, up) * 0.6);
    } else {
      // leaves: every card its own shade, a few turned yellow, darker deep in the crown
      float cardH = fract(sin(dot(floor(vNormal * 7.0), vec3(12.9, 78.2, 37.7)) + vSeed * 40.0) * 43758.5);
      alb *= 0.82 + 0.36 * cardH;
      alb = mix(alb, vec3(0.34, 0.27, 0.07), step(0.93, cardH) * smoothstep(0.4, 0.8, tint) * 0.6);
      alb *= mix(0.72, 1.0, vAO);
    }
    alb *= 0.45 + shade;   // the leaf's own light and dark: midrib and veins, the half turned to the light, its edge
    // the twigs and stalks the leaves hang on: grey-brown bark (the birch's dark and reddish, the palm frond's rib
    // and the pine twig's straw-brown)
    vec3 twig = vPart > 1.5 ? vec3(0.17, 0.13, 0.065) : sel > 0.5 && sel < 1.5 ? vec3(0.14, 0.075, 0.05) : vec3(0.16, 0.125, 0.09);
    alb = mix(alb, twig * (0.55 + 0.9 * shade) * (0.85 + 0.3 * vSeed) * mix(0.75, 1.0, vAO), wood);
  }
#ifdef SHADOW
  outColor = vec4(PRE_LEAF * 0.7, 1.0); return;
#endif
  if (vPart < 0.5 || vPart > 2.5 && vPart < 3.5) {   // bark blackened by the fire: charcoal, cracked into a grid, from the foot up
    float ch = smoothstep(0.0, 0.6, vBurn) * (1.0 - smoothstep(vBurn * 0.9, vBurn * 1.3 + 0.1, vUV.y * 0.8));
    float crack = smoothstep(0.35, 0.5, vnoise(vUV * vec2(30.0, 60.0)));
    alb = mix(alb, vec3(0.025, 0.022, 0.02) + vec3(0.05) * crack, ch);
    barkH = mix(barkH, crack, ch);
  }
  if (alpha < 0.35) discard;
#ifdef BAKE
  outColor = uBakeN > 0.5 ? vec4(vec3(dot(n, uBakeR), dot(n, uBakeU), dot(n, uBakeF)) * 0.5 + 0.5, vPart > 0.5 && vPart < 2.5 ? vAO : 0.6) : vec4(sqrt(clamp(alb, 0.0, 1.0)), 1.0);
#else
  float spec = 0.03, gloss = 10.0;
  if (uSnow > 0.0 && vPart > 0.5) alb = mix(alb, vec3(0.5, 0.52, 0.56), uSnow * smoothstep(0.25, 0.85, n.y) * 0.6);   // snow on the boughs
  wetten(alb, spec, gloss, uWet * 0.6);
  float ao = vPart > 0.5 ? mix(0.45, 1.0, open) : 1.0;
#ifdef WOOD
  if (vPart < 0.5 || vPart > 2.5 && vPart < 3.5) { ao = 0.6 + 0.4 * barkAt; spec *= 0.4 + 0.6 * barkAt; }
#endif
  if (rough > 0.0) {   // bark relief: tilt the normal by the slope of the bark's height across the screen
    vec3 dpx = dFdx(vWorld), dpy = dFdy(vWorld);
    vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
    float det = dot(dpx, r1);
    n = normalize(abs(det) * n - sign(det) * (dFdx(barkH) * r1 + dFdy(barkH) * r2) * 0.09 * rough);
    ao = 0.72 + 0.28 * barkH;
  }
  // foliage: one shadow lookup shared by direct light and translucency
  float sh = shadowAt(vWorld, n);
  float ndl = max(dot(n, uSunDir), 0.0);
  vec3 amb = (mix(uAmbGnd, uAmbSky, n.y * 0.5 + 0.5) + uFlashAmb) * ao;
  vec3 col = alb * (amb + uSunColor * ndl * sh) + pointLights(alb, n, vWorld);
  if (vPart > 0.5 && abs(vPart - 3.0) > 0.5) {
    // translucency: light shining through leaves toward the viewer
    vec3 v = normalize(uCamPos - vWorld);
    float back = pow(max(dot(-v, uSunDir), 0.0), 4.0) * 0.8 + max(dot(-n, uSunDir), 0.0) * 0.25;
    col += alb * vec3(1.1, 1.25, 0.6) * uSunColor * back * open * sh * (1.0 - wood);   // (not through the twigs)
    col += uSunColor * pow(max(dot(n, normalize(v + uSunDir)), 0.0), 22.0) * 0.07 * sh * ndl * (1.0 - wood);     // waxy glint
  }
  outColor = vec4(fog(lodTint(col), vWorld), clamp((alpha - 0.35) / 0.3, 0.0, 1.0));
  VEL_OUT
#endif
}`;

// ---------------- Grass (procedural instanced field around camera) ----------------
// What each clump of grass is, worked out once into its ring's texture (grass.js): a texel a cell of the map's own grid,
// where it stands, how tall, its kind and the ground's colour under it, in 16 bytes. x: the ground's height (the
// coarse mesh's own triangles), a float's bits. y: two of its random numbers, then a third and how far the smooth
// patch lifts the ground there - or for the wide rings the ground's slope. z: the ground's colour (square roots) and
// where in a ring's edge it drops out. w: its size (0: nothing grows here), kind, hue, the land's dryness and
// lushness, flowers.
export const GRASS_BAKE_FS = /* glsl */ `
uniform ivec2 uOrigin;    // the window's first cell
uniform int uGridN;       // its cells a side (the texture's)
uniform float uSpacing;
uniform float uNear;      // 1 = the dense ring round the player
uniform float uWide;      // 1 = clumps wide enough to need the ground's slope
uniform float uMapSize, uHeightRes;
uniform sampler2D uGroundFx;
uniform sampler2D uRoad;
uniform sampler2D uFields;   // baked noise fields (terrain): .g dry patches
uniform sampler2D uVeg;      // vegetation map (terrain): r/g canopy
uniform vec4 uFlags[6];   // capture zones (x, z, owner, capture): maps have 4-6; unused slots sit far off the map
uniform float uGrassDens;  // the biome's grass density (1 the countryside)
uniform vec3 uPal[8];     // the biome's ground palette (TERRAIN_FS's): the ground under a clump
uniform float uSand, uSnow;
uniform vec4 uPlots[12];   // farm fields: (x, z, ux, uz along the long side), (half length, half width, crop, seed); half length 0 ends the list
out highp uvec4 oClump;
// the field at p: (along, across, crop + seed * 0.5, metres inside its edge: < 0 outside) and its long axis
vec4 plotAt(vec2 p, out vec2 dir) {
  dir = vec2(1.0, 0.0);
  for (int i = 0; i < 6; i++) {
    vec4 a = uPlots[i * 2], b = uPlots[i * 2 + 1];
    if (b.x <= 0.0) break;
    vec2 d = p - a.xy, l = vec2(dot(d, a.zw), dot(d, vec2(-a.w, a.z)));
    float e = min(b.x - abs(l.x), b.y - abs(l.y));
    if (e > -2.0) { dir = a.zw; return vec4(l, b.z + b.w * 0.5, e); }
  }
  return vec4(0.0, 0.0, -1.0, -9.0);
}
${SMOOTH_GROUND}
${NOISE}
// a cell's random numbers, in whole numbers: the same to the bit on every GPU and in grasscells.js, which must know which cells have a clump.
// (From hash12 a card that fuses a multiply and an add grew others than the list held: a GTX 1080, up to 3% of them far from the map's middle.)
float cellRand(ivec2 g, uint salt){
  uint n = (uint(g.x) * 1597334677u ^ uint(g.y) * 3812015801u) + salt * 2654435769u;
  n ^= n >> 15; n *= 739982445u; n ^= n >> 12; n *= 695872825u; n ^= n >> 15;
  return float(n >> 8) / 16777216.0;
}
uint pack8(vec4 v){ uvec4 u = uvec4(clamp(v, 0.0, 1.0) * 255.0 + 0.5); return u.x | u.y << 8 | u.z << 16 | u.w << 24; }
void main(){
  oClump = uvec4(0u);
  ivec2 g = uOrigin + (ivec2(gl_FragCoord.xy) - uOrigin + uGridN * 4096) % uGridN;   // (the window wraps round: a cell always has the same texel)
  vec2 cell = vec2(g) * uSpacing;
  float r1 = cellRand(g, uNear > 0.5 ? 1u : 0u), r2 = cellRand(g, 2u), r3 = cellRand(g, 3u);
  vec2 pos = cell + vec2(r1, r2) * uSpacing;
  if (max(abs(pos.x), abs(pos.y)) > uMapSize * 0.5) return;
  // the biome's grass: the share of clumps that grow at all, gathered into patches (winter: a little dead straw through
  // the snow; the desert: tufts here and there). 1 in the countryside
  if (uGrassDens < 0.999 && cellRand(g, 4u) > uGrassDens * (0.25 + 1.5 * smoothstep(0.35, 0.75, vnoise(pos * 0.11 + 13.0)))) return;
  vec3 gr = groundSmooth(pos, 0.0); float h = gr.x, lift = groundSmooth(pos, 1.0).x - h;
  vec2 grad = gr.yz, fuv = (pos + uMapSize * 0.5) / uMapSize;
  vec4 gfx = texture(uGroundFx, fuv);
  float churn = max(max(gfx.r, gfx.g), gfx.b);
  float meadow = smoothstep(0.30, 0.55, vnoise(pos * 0.07)) * 0.85 + 0.15;
  float dens = meadow * smoothstep(0.6, 1.2, h) * (1.0 - churn);
  dens *= 1.0 - smoothstep(0.55, 0.9, length(grad));   // none on the rock of steep slopes (tan 30-42 deg)
  for (int i = 0; i < 6; i++) dens *= smoothstep(24.0, 31.0, distance(pos, uFlags[i].xy));
  vec4 veg = texture(uVeg, fuv);
  dens *= 1.0 - smoothstep(0.3, 0.8, max(veg.r, veg.g)) * 0.85;   // little grass under a canopy: the forest floor shows
  // farm fields: no meadow grass on the plough, the rows or the stubble; standing wheat is grown here, dense, but
  // not in the tramlines
  vec2 pdir; vec4 pl = plotAt(pos, pdir);
  // the same ragged edge the terrain draws the field to (plus a hand's breadth): no blade of meadow grass inside it
  float infield = smoothstep(-0.35, 0.05, pl.w + (vnoise(pos * 0.45) - 0.5) * 0.9), crop = floor(pl.z);
  bool wheat = crop > 2.5 && infield > 0.5 && smoothstep(3.5, 6.0, pl.w) > hash12(cell + 7.7) * 0.9;
  if (wheat) dens = abs(abs(fract(pl.y / 12.0 + fract(pl.z) * 2.0) - 0.5) * 12.0 - 0.9) < 0.35 ? 0.0 : 1.0;
  else dens *= 1.0 - infield;
  float scale = (0.45 + r3 * 0.65) * step(r3 * 0.6 + 0.2, dens + 0.3) * (0.7 + meadow * 0.5);
  if (uNear > 0.5) scale *= 0.85 + 0.3 * vnoise(pos * 1.7);
  scale *= 1.0 - smoothstep(0.45, 0.65, churn);   // bare ground on churned earth, ruts, craters, crate pads
  { vec2 rs = texture(uRoad, fuv).rg; float rd = (1.0 - rs.r) * 4.0;   // roads: bare tracks, short grass on the crown
    scale *= max(smoothstep(1.4, 2.3, rd), (1.0 - smoothstep(0.2, 0.42, rd)) * 0.45);
    scale *= smoothstep(2.0, 2.6, (1.0 - rs.g) * 4.0); }   // none on the paving
  if (wheat) scale *= dens > 0.5 ? 1.0 : 0.0;
  else scale *= 1.0 - infield;   // (density alone still lets a few sparse clumps through)
  if (uWide > 0.5) scale *= smoothstep(0.02, 0.15, dens);   // (but not further out: strays on a bare bank stood there like posts)
  scale *= 1.0 - smoothstep(uMapSize * 0.5 - 6.0, uMapSize * 0.5, max(abs(pos.x), abs(pos.y)));   // none past the map's square (the skirt beyond it is seen from afar)
  uint size = uint(clamp(scale / 1.6, 0.0, 1.0) * 1023.0 + 0.5);
  if (scale < 0.01 || size == 0u) return;
  // kinds of grass grow in drifts: one slow noise field puts tall seed grass in some patches, low broad tufts in
  // others, red-tipped grass between; dry ground leans to the tall, damp low ground to the tufts
  vec4 fld = texture(uFields, fuv);
  uint kind;
  { float q = vnoise(pos * 0.035 + 23.0), rk = hash12(cell + 91.7);
    float dryG = smoothstep(0.5, 0.78, fld.g), lowG = 1.0 - smoothstep(1.5, 6.0, h);
    float tallC = 0.06 + 0.5 * smoothstep(0.58, 0.8, q) + 0.15 * dryG;
    float broadC = 0.04 + 0.45 * smoothstep(0.38, 0.18, q) + 0.15 * lowG;
    float redC = 0.03 + 0.35 * (1.0 - smoothstep(0.0, 0.08, abs(q - 0.48)));
    kind = wheat ? 4u : rk < tallC ? 1u : rk < tallC + broadC ? 2u : rk < tallC + broadC + redC ? 3u : 0u; }
  // regional colour: dry patches and uplands go straw-yellow, the damp low ground lush and dark
  vec2 region = vec2(smoothstep(0.5, 0.78, fld.g) * 0.7 + smoothstep(18.0, 30.0, h) * 0.4, 1.0 - smoothstep(1.5, 6.0, h));
  // the ground under the clump as TERRAIN_FS colours a meadow (its palette, the dry and damp patches, the sward): the
  // blades' roots take it, so a tuft stands in the ground it grows from rather than as a dark spike on it
  float green = 1.0 - uSand, canopy = smoothstep(0.15, 0.7, max(veg.r, veg.g));
  vec3 root = mix(uPal[0], uPal[1], smoothstep(0.25, 0.75, fld.r));
  root = mix(root, uPal[2], smoothstep(0.5, 0.78, fld.g) * 0.6);
  root = mix(root, vec3(0.07, 0.12, 0.045), region.y * 0.45 * green);
  float sw = meadow * smoothstep(0.6, 1.2, h) * (1.0 - churn) * (1.0 - canopy * 0.85);
  root = mix(root, mix(uPal[6], uPal[7], region.x), smoothstep(0.2, 0.7, sw) * 0.6);
  // what lies over it: the desert's drifted sand (thinning to the hardpan in broad patches) and winter's snow (deep in
  // the drifts, thin where it's scoured) - TERRAIN_FS's amounts on level ground, without their fine noise
  if (uSand > 0.0) {
    float pan = smoothstep(0.55, 0.78, vnoise(pos * 0.017 + 21.0) + 0.06);
    root = mix(root, uPal[5], uSand * clamp(1.0 - pan * 0.7 - canopy * 0.3, 0.0, 1.0));
  }
  if (uSnow > 0.0) {
    float cov = 0.72 + 0.55 * vnoise(pos * 0.035 + 11.0) - canopy * 0.3;
    root = mix(root, vec3(0.57, 0.59, 0.62), uSnow * smoothstep(0.42, 0.56, cov));
  }
  // flowers, in the same meadow drifts as the ground's wildflowers
  float flowers = smoothstep(0.55, 0.78, vnoise(pos * 0.045 + 7.0)) * (1.0 - region.x);
  oClump = uvec4(floatBitsToUint(h),
    pack8(vec4(r1, r3, uWide > 0.5 ? grad * 0.5 + 0.5 : vec2(r2, lift * 4.0 + 0.5))),
    pack8(vec4(sqrt(root), cellRand(g, 5u))),
    size | kind << 10 | uint(hash12(cell + 13.1) * 15.0 + 0.5) << 13 | uint(clamp(region.x / 1.1, 0.0, 1.0) * 63.0 + 0.5) << 17 | uint(region.y * 31.0 + 0.5) << 23 | uint(flowers * 15.0 + 0.5) << 28);
}`;

// The gusts and the clouds' shadow round the player (grass.js: 2 m a texel): rg patches of noise blown downwind, at two
// scales, b the clouds' shadow on the ground at the field's own height. The same for a whole clump, so not worked out
// again at each of its blades' vertices
export const GRASS_GUST_FS = /* glsl */ `
${COMMON}
in vec2 vUV;
uniform vec4 uGustO;      // the map's middle (x, z), 1 / its side, the ground's height there
uniform vec2 uGrassWind;  // wave phase (integrated on the CPU, so a change of wind speed never jumps it), smoothed wind speed
out vec4 outColor;
void main(){
  vec2 p = uGustO.xy + (vUV - 0.5) / uGustO.z;
  outColor = vec4(vnoise(p * 0.05 - uWind.xy * uGrassWind.x * 0.9), vnoise(p * 0.16 + vec2(3.1, 7.7) - uWind.xy * uGrassWind.x * 2.1), cloudShadow(vec3(p.x, uGustO.w, p.y)), 1.0);
}`;

export const GRASS_VS = /* glsl */ `
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aBlade;  // u across blade, t along blade, width direction xz
layout(location=2) in float aHW;    // blade half-width at this vertex (m)
uniform float uPxScale;  // world size of one pixel per metre of distance
uniform float uAAWiden;  // 1 = widen sub-pixel blades and output coverage as alpha
uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform float uTime;
uniform highp usampler2D uClumps;   // the ring's clumps (GRASS_BAKE_FS)
uniform int uGridN;       // the texture's cells a side
layout(location=3) in ivec2 aCell;   // the clump's cell on the map's grid (grass.js: of those there are, only)
uniform float uSpacing;
uniform float uNear, uWide;   // 1 = the dense ring round the player; clumps on the ground's slope
uniform float uTall;      // the ring's blade height
uniform vec4 uBand;       // the ring grows in from x to y m out and thins out from z to w
uniform vec2 uGrassCenter; // the field's centre: the camera on foot, the vehicle when riding
uniform highp sampler2D uGust;  // GRASS_GUST_FS
uniform vec4 uGustO;
uniform vec4 uSmooth;     // the smooth patch of ground near the camera (SMOOTH_GROUND)
uniform vec4 uWind;
uniform vec4 uBenders[4]; // x, z, radius, strength (helicopter downwash, vehicles)
uniform float uGrassH;     // the biome's blade height (1 the countryside; winter: short straw through the snow)
uniform vec2 uGrassWind;  // wave phase, smoothed wind speed
uniform vec3 uSunDir;
${VEL_VS}
#ifdef VEL
uniform highp sampler2D uGustP; uniform vec4 uGustOP; uniform vec2 uGrassWindP, uWidenK;   // last frame's gusts and wind
#endif
// centroid: with MSAA, sub-pixel blades would otherwise extrapolate these far outside the triangle
centroid out vec3 vWorld; centroid out float vH; out float vShade; out float vFlower; centroid out vec3 vN; out vec3 vSide; centroid out float vU; out float vDry; centroid out float vCov; out vec2 vRegion;
flat out int vKind; out float vHue;   // the clump's kind of grass (0 meadow, 1 tall seed grass, 2 low broad tufts, 3 red-tipped, 4 wheat) and its own green
out float vCloud;      // the clouds' shadow
flat out vec3 vRoot;   // the ground's colour under the clump, as the terrain draws it: its blades grow out of it
#ifdef VEL
#define NO_PREV vPrev = vec3(0.0, 0.0, 1.0);
#else
#define NO_PREV
#endif
#define CLUMP_NONE NO_PREV vCloud = 1.0; vRoot = vec3(0.0); gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vWorld = vec3(0.0); vH = 0.0; vShade = 0.0; vFlower = -1.0; vN = vec3(0.0, 1.0, 0.0); vSide = vec3(0.0); vU = 0.0; vDry = 0.0; vCov = 1.0; vRegion = vec2(0.0); vKind = 0; vHue = 0.0; return;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
// how far the wind (and rotors, vehicles) bends the clump's blades at a time
vec2 bendAt(vec2 pos, float r1, float r2, float r3, float tm, vec4 wd, vec2 gw, highp sampler2D gm, vec4 go){
  // wind bends blades downwind with rolling gust waves; each clump flutters at its own rate
  float ws = gw.y;
  vec2 gust = textureLod(gm, (pos - go.xy) * go.z + 0.5, 0.0).rg;
  float wave = gust.x * 0.7 + gust.y * 0.3;
  float flut = sin(tm * (1.7 + r3 * 1.6) + r1 * 40.0 + aPos.x * 30.0);
  float bendAmt = (0.08 + ws * 0.035) * (0.25 + wave * 1.1) + flut * (0.035 + ws * 0.004) * (0.6 + 0.8 * gust.y);
  vec2 bend = wd.xy * bendAmt + vec2(-wd.y, wd.x) * sin(tm * (1.1 + r2 * 0.9) + r1 * 23.0) * (0.02 + ws * 0.003);
  for (int i = 0; i < 4; i++) {
    vec2 d = pos - uBenders[i].xy; float l = length(d);
    float q = uBenders[i].w * smoothstep(uBenders[i].z, 0.0, l);
    bend += (d / max(l, 0.01)) * q * (0.6 + 0.4 * sin(tm * 25.0 + l));
  }
  return bend;
}
vec4 unpack8(uint v){ return vec4(v & 255u, v >> 8 & 255u, v >> 16 & 255u, v >> 24) / 255.0; }
void main(){
  ivec2 g = aCell;
  uvec4 k = texelFetch(uClumps, (g + uGridN * 4096) % uGridN, 0);
  float scale = float(k.w & 1023u) * (1.6 / 1023.0);
  if (scale < 0.01) { CLUMP_NONE }   // a bare cell (road, flag square, crater, too sparse here)
  vec2 cell = vec2(g) * uSpacing;
  vec4 a = unpack8(k.y), rt = unpack8(k.z);
  float r1 = a.x, r3 = a.y, r2 = uWide > 0.5 ? fract(r1 * 37.7 + r3 * 11.3) : a.z;
  vec2 pos = cell + vec2(r1, r2) * uSpacing;
  float dist = distance(pos, uGrassCenter);
  // the ring's edges: clumps drop out one by one over a wide band (a falling density, no line), each growing up out of
  // the ground over a fifth of that band as the camera nears it rather than appearing whole (its threshold kept above
  // the ramp's width, so every clump inside stands full size); toward the middle they make way for the ring inside it
  float ft = smoothstep(uBand.z, uBand.w, dist), th = 0.2 + rt.w * 0.799;
  scale *= (1.0 - ft * 0.4) * smoothstep(0.0, 0.2, th - ft);
  if (uBand.y > 0.0) scale *= smoothstep(0.0, 0.2, smoothstep(uBand.x, uBand.y, dist) * 1.2 - 1.0 + th);
  if (scale < 0.01) { CLUMP_NONE }
  float h = uintBitsToFloat(k.x);
  if (uWide < 0.5 && uSmooth.z > 0.0) { vec2 d = uSmooth.z - abs(pos - uSmooth.xy); h += (a.w - 0.502) * 0.25 * smoothstep(0.0, uSmooth.w, min(d.x, d.y)); }   // (rooted on the smooth patch near the camera)
  float ang = r1 * 6.2831;
  float c = cos(ang), s = sin(ang);
  mat2 turn = mat2(c, -s, s, c);
  vec3 p = aPos;
  p.xz = turn * p.xz;
  vKind = int(k.w >> 10 & 7u); vHue = float(k.w >> 13 & 15u) / 15.0;
  float kindH = vKind == 1 ? 1.6 : vKind == 2 ? 0.5 : vKind == 3 ? 1.1 : vKind == 4 ? 1.75 : 1.0, kindW = vKind == 1 ? 0.8 : vKind == 2 ? 1.7 : vKind == 4 ? 0.55 : 1.0;
  float sxz = (uNear > 0.5 ? 1.0 : scale) * kindW;
  p *= vec3(1.0, 0.8 * (0.6 + r2 * 0.8), 1.0) * vec3(sxz, scale * kindH * uGrassH * uTall, sxz);
  if (uWide > 0.5) h += dot(a.zw * 2.0 - 1.0, p.xz);   // (each blade of a wide clump on the slope's own height)
  // keep every blade at least ~1.1 px wide; the extra width is faded out via alpha-to-coverage
  float hwW = aHW * sxz;
  float px = distance(vec3(pos.x, h + p.y, pos.y), uCamPos) * uPxScale;
#ifdef VEL
  float widen = hwW > 0.0 ? clamp(uWidenK.x * px / hwW, 1.0, uWidenK.y) : 1.0;   // (TAA: wide enough to be hit every frame, thinned again over the frames, GRASS_FS)
#else
  float widen = uAAWiden > 0.5 && hwW > 0.0 ? clamp(0.55 * px / hwW, 1.0, 6.0) : 1.0;
#endif
  vec2 sideR = turn * aBlade.zw;
  p.xz += sideR * aBlade.x * hwW * (widen - 1.0);
  // a blade seen edge on covers almost nothing: part of its width is turned across the view (Ghost of Tsushima's
  // grass), so every blade a clump draws fills some of the picture and a clump needs fewer. It follows where the camera
  // stands, not where it looks, so turning the view doesn't swim it
  { vec2 vd = uCamPos.xz - pos; vd /= max(length(vd), 1e-3);
    float e = abs(dot(sideR, vd));
    p.xz += vec2(-vd.y, vd.x) * aBlade.x * hwW * widen * 0.8 * smoothstep(0.5, 1.0, e); }
  vCov = 1.0 / widen;
  float t = aBlade.y;
  vec2 bend = bendAt(pos, r1, r2, r3, uTime, uWind, uGrassWind, uGust, uGustO);
  float hh = p.y;
  vec3 p0 = p;
  p.xz += bend * t * t * hh;
  p.y *= 1.0 - min(0.6, length(bend) * 0.5 * t);
  vWorld = vec3(pos.x + p.x, h + p.y - 0.03, pos.y + p.z);
#ifdef VEL
  { vec2 bp = bendAt(pos, r1, r2, r3, uTimeP, uWindP, uGrassWindP, uGustP, uGustOP);
    p0.xz += bp * t * t * hh; p0.y *= 1.0 - min(0.6, length(bp) * 0.5 * t);
    vPrev = (uPrevVp * vec4(pos.x + p0.x, h + p0.y - 0.03, pos.y + p0.z, 1.0)).xyw; }
#endif
  vSide = vec3(sideR.x, 0.0, sideR.y);
  vN = normalize(vec3(-sideR.y, 0.0, sideR.x) + vec3(bend.x, 0.45, bend.y) * (0.4 + t));
  vU = aBlade.x;
  vH = t; vShade = r2;
  vDry = hash12(cell + aPos.xz * 97.0);
  vRegion = vec2(float(k.w >> 17 & 63u) * (1.1 / 63.0), float(k.w >> 23 & 31u) / 31.0);
  vRoot = rt.rgb * rt.rgb;
  // flower tips on some near blades (never further out: there they'd alias into bright specks)
  vFlower = -1.0;
  if (uNear > 0.5 && vKind != 4 && float(k.w >> 28) / 15.0 > hash12(cell + aBlade.zw * 31.0) * 2.5) vFlower = hash12(cell + 5.3);   // per blade (aBlade.zw is the blade's own)
  gl_Position = uViewProj * vec4(vWorld, 1.0);
#ifdef G_LITE
  vCloud = 1.0;   // (no cloud shadow on the light field's blades)
#else
  // (the map's shadow is the one at the field's height: up or down the slope from there it falls further along the sun's way)
  vCloud = uSunDir.y > 0.02 ? textureLod(uGust, (pos - uSunDir.xz / uSunDir.y * (h - uGustO.w) - uGustO.xy) * uGustO.z + 0.5, 0.0).b : 1.0;
#endif
}`;

export const GRASS_FS = /* glsl */ `
${COMMON}
centroid in vec3 vWorld; centroid in float vH; in float vShade; in float vFlower; centroid in vec3 vN; in vec3 vSide; centroid in float vU; in float vDry; centroid in float vCov; in vec2 vRegion;
flat in int vKind; in float vHue; in float vCloud; flat in vec3 vRoot;
uniform vec3 uBlade[2];
uniform float uRoot;   // 1: the roots take the ground's colour (BF.renderer.grassRoot = 0 to compare)
uniform float uFarRoot;   // how much of it the far blades take whole
${VEL_FS}
#ifdef VEL
uniform vec2 uDither;
#endif
layout(location=0) out vec4 outColor;
// the sun's shadow on a blade: four taps of the shadow map, each filtered by the hardware, in place of shadowTap's 16
// (the soft preset's): a blade is a pixel or two across and sways, so the wider kernel showed nowhere on it (~0.1 ms
// at 1920x1080 on an M1 Pro, the benchmark's field view); the clouds' shadow comes from the vertex (vCloud)
float grassTap(highp sampler2DShadow S, mat4 M, vec3 wp){
  vec3 p = (M * vec4(wp + vec3(0.0, 0.12, 0.0), 1.0)).xyz;
  if (p.x <= 0.0 || p.x >= 1.0 || p.y <= 0.0 || p.y >= 1.0 || p.z >= 1.0) return 1.0;
  float o = uShadowTexel * (1.2 + uCloud * 2.5) * (uShadowSoft > 0.5 ? 1.1 : 0.75);   // (about the width of shadowTap's kernel)
  float s = textureLod(S, vec3(p.xy + vec2(-o, -o), p.z - 0.0006), 0.0) + textureLod(S, vec3(p.xy + vec2(o, -o), p.z - 0.0006), 0.0)
          + textureLod(S, vec3(p.xy + vec2(-o, o), p.z - 0.0006), 0.0) + textureLod(S, vec3(p.xy + vec2(o, o), p.z - 0.0006), 0.0);
  vec2 e = abs(p.xy - 0.5) * 2.0;
  return mix(s * 0.25, 1.0, smoothstep(0.85, 1.0, max(e.x, e.y)));
}
#ifdef G_LITE
// the light field (the low preset's floor): one tap of the shadow map
float grassShadow(vec3 wp){
  vec3 p = (uShadowMat * vec4(wp + vec3(0.0, 0.12, 0.0), 1.0)).xyz;
  if (p.x <= 0.0 || p.x >= 1.0 || p.y <= 0.0 || p.y >= 1.0 || p.z >= 1.0) return 1.0;
  return textureLod(uShadow, vec3(p.xy, p.z - 0.0006), 0.0);
}
#else
float grassShadow(vec3 wp){
  float s = grassTap(uShadow, uShadowMat, wp);
  if (uShadowFade < 1.0) s = mix(grassTap(uShadowPrev, uShadowMatPrev, wp), s, smoothstep(0.0, 1.0, uShadowFade));
  return s * vCloud;
}
#endif
void main(){
#ifdef VEL
  if (vCov < 0.99 && mix(1.0, vCov, uDither.x) < fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * uDither.y, vec2(0.06711056, 0.00583715))))) discard;   // (a widened blade drawn in its share of the frames)
#endif
  float vHc = clamp(vH, 0.0, 1.0), vUc = clamp(vU, -1.0, 1.0);
  vec3 base = mix(uBlade[0], uBlade[1], vHc);   // (uBlade: the biome's blade colours, root to tip)
  base = mix(base, mix(vec3(0.07, 0.07, 0.03), vec3(0.32, 0.28, 0.13), vHc), vRegion.x);   // dry country
  base = mix(base, base * vec3(0.8, 1.05, 0.85), vRegion.y * 0.6);                          // lush low ground
  base = mix(base, vec3(0.34, 0.3, 0.16), vShade * 0.55 * vHc);
  base = mix(base, vec3(0.38, 0.32, 0.18) * (0.7 + 0.4 * vHc), step(0.82, vDry) * 0.85);   // dead, straw-coloured blades
  base *= mix(vec3(1.07, 0.98, 0.84), vec3(0.9, 1.02, 1.08), vHue);                         // each clump its own green, yellowish to bluish
  if (vKind == 1) base = mix(base * vec3(1.05, 0.98, 0.85), vec3(0.45, 0.38, 0.22) * (0.8 + 0.3 * vShade), smoothstep(0.78, 0.9, vHc));   // tall: straw seed heads
  else if (vKind == 2) base = mix(base, vec3(0.07, 0.13, 0.07) + vec3(0.06, 0.1, 0.04) * vHc, 0.7);                                  // low broad tufts: deep blue-green
  else if (vKind == 3) base = mix(base, vec3(0.34, 0.13, 0.08) * (0.8 + 0.3 * vShade), smoothstep(0.6, 0.95, vHc) * 0.85);          // red-tipped
  else if (vKind == 4) base = mix(vec3(0.22, 0.2, 0.09), vec3(0.5, 0.4, 0.18), vHc) * mix(0.9, 1.1, vHue)
    * mix(1.0, 1.15, smoothstep(0.8, 0.95, vHc));                                                                                       // wheat: straw-gold stalks, paler ears
  base *= 0.8 + 0.4 * vShade;
  base *= 0.9 + 0.2 * (1.0 - abs(vUc)) ;                                                    // lighter midrib
  if (vFlower >= 0.0) base = mix(base, vFlower > 0.66 ? vec3(0.8, 0.78, 0.68) : vFlower > 0.33 ? vec3(0.78, 0.6, 0.12) : vec3(0.46, 0.3, 0.62), smoothstep(0.82, 0.92, vHc));   // flower heads
  // two-sided, rounded blade normal
  vec3 n = dot(vN, vN) > 1e-6 ? normalize(gl_FrontFacing ? vN : -vN) : vec3(0.0, 1.0, 0.0);
  float camD = distance(uCamPos, vWorld);
  float near = 1.0 - smoothstep(4.0, 18.0, camD);          // view-dependent terms only where blades are several pixels wide
  n = normalize(n + vSide * vUc * 0.3 * near);
  float sh = grassShadow(vWorld);
  float ndl = max(dot(n, uSunDir), 0.0);
  vec3 amb = (mix(uAmbGnd, uAmbSky, n.y * 0.5 + 0.5) + uFlashAmb) * (0.35 + 0.65 * vHc);
  vec3 col = base * (amb + uSunColor * (0.25 + 0.6 * ndl) * (0.45 + 0.55 * vHc) * sh);
  // the root: the ground's own colour lit as the ground is (facing up, the sky's light, the sun's at its height), a
  // shade darker down in the clump; the blade's green and its own light come in up its lower third. Lit as a blade,
  // the bottom of a tuft had been near black whatever stood round it: dark spikes on a lawn. (Not wheat: it stands
  // in its field's soil, which vRoot isn't.)
  // (further out the whole blade leans to it: seen from there a meadow is one colour, not dark tufts on a lawn)
  if (vKind != 4) col = mix(col, vRoot * mix(0.8, 1.0, vHc) * (uAmbSky + uFlashAmb + uSunColor * max(uSunDir.y, 0.0) * sh), max(1.0 - smoothstep(0.0, 0.32, vHc), smoothstep(8.0, 60.0, camD) * uFarRoot) * uRoot);
#ifndef G_LITE
  col += pointLights(base, n, vWorld);   // (not in the light field: any lamp code makes Apple's compiler slow the whole program)
  vec3 v = normalize(uCamPos - vWorld);
  col += uSunColor * pow(max(dot(n, normalize(v + uSunDir)), 0.0), 8.0) * 0.04 * sh * vHc * near;  // soft waxy sheen
#endif
  col *= 1.0 - uWet * 0.25;
#ifndef G_LITE
  // light through the blades when backlit
  col += min(base * uSunColor * pow(max(dot(-v, uSunDir), 0.0), 6.0) * vHc * sh * 0.5, vec3(0.35));
#endif
  col = min(col, vec3(0.75));   // thin blades flicker in/out of sunlight: never let one spike into bloom
  outColor = vec4(fog(col, vWorld), clamp(vCov, 0.0, 1.0));
  VEL_OUT
}`;

// ---------------- Water ----------------
export const WATER_VS = /* glsl */ `
layout(location=0) in vec3 aPos;
uniform mat4 uViewProj;
out vec3 vWorld;
void main(){ vWorld = aPos; gl_Position = uViewProj * vec4(aPos, 1.0); }`;

export const WATER_FS = /* glsl */ `
${COMMON}
in vec3 vWorld;
uniform sampler2D uHeight;
uniform float uMapSize;
uniform sampler2D uSkirtH;   // the land beyond the map's square (shared/skirt.js): its height grid over +-uSkirtE
uniform float uSkirtE;
uniform float uHeightRes;
uniform float uSea;   // open sea (the archipelago): clear salt water, turquoise over the sand, blue in the deep
uniform sampler2D uIceHole;   // where blasts broke the ice (renderer.updateIceHoles): 1/3 at a hole's edge, 0 beyond its cracked rim
uniform sampler2D uContact;   // foam round what stands in the water: piers, piles, walls (renderer.updateContact), 1 at its side
uniform vec4 uHulls[8];       // the boats afloat: x, z, yaw, speed (main.js waterHulls)
uniform int uHullN;
uniform sampler2D uClouds;     // the cloud dome, as the sky has it
// what stands round the water, mirrored in it (renderer.planReflect): the scene's colour and depth as copied before the
// sky was drawn, the steps a ray takes (0: none - phones, the lighter quality steps), and how far it goes
uniform sampler2D uReflC, uReflD;
uniform mat4 uViewProj;        // (the vertex shader's too)
uniform vec2 uReflUv, uZ;      // the part of uReflC in use; the projection's depth terms
uniform ivec2 uMax;
uniform int uReflN;
uniform float uReach;
uniform float uDither;         // 1 with TAA, which averages rays started a little apart; 0 without: there they were a pattern of dots
out vec4 outColor;
float sceneAt(vec2 uv){ return uZ.y / (texelFetch(uReflD, ivec2(uv * vec2(uMax + 1)), 0).r * 2.0 - 1.0 + uZ.x); }   // metres ahead of the eye
// the scene along a mirrored ray: colour, and how much to trust it (nothing hit, or off the screen: 0, eased toward the
// picture's edges). open: how much of the way was seen to be clear, for the sky behind (0 off the screen .. 1)
vec4 mirror(vec3 o, vec3 d, float j, out float open){
  open = 0.0;
  float q = pow(uReach / 0.35, 1.0 / float(uReflN)), t = 0.35 * mix(1.0, q, j), pt = 0.0;
  vec2 uv = vec2(0.5); bool got = false, off = false;
  for (int i = 0; i < 24; i++) {
    if (i >= uReflN) break;
    vec4 c = uViewProj * vec4(o + d * t, 1.0);
    vec2 u = c.xy / max(c.w, 1e-3) * 0.5 + 0.5;
    if (c.w < 0.2 || min(u.x, u.y) < 0.0 || max(u.x, u.y) >= 1.0) { off = true; break; }
    uv = u;
    float gap = c.w - sceneAt(uv);
    if (gap > 0.0 && gap < (t - pt) * 1.5 + 0.3) { got = true; break; }
    pt = t; t *= q;
  }
  vec2 e = clamp(vec2(min(uv.x, 1.0 - uv.x) / 0.1, (1.0 - uv.y) / 0.14), 0.0, 1.0);
  float edge = e.x * e.y;
  if (!got) { open = off ? 0.0 : edge; return vec4(0.0); }
  for (int i = 0; i < 5; i++) {   // where it met it
    float m = (pt + t) * 0.5;
    vec4 c = uViewProj * vec4(o + d * m, 1.0);
    vec2 u = c.xy / c.w * 0.5 + 0.5;
    if (c.w > sceneAt(u)) { t = m; uv = u; } else pt = m;
  }
  open = edge;
  float k = edge * (1.0 - smoothstep(0.7, 1.0, t / uReach)) * (1.0 - smoothstep(0.3 + 0.04 * t, 0.6 + 0.09 * t, (uViewProj * vec4(o + d * t, 1.0)).w - sceneAt(uv)));   // (passed behind something thin: not it)
  return vec4(textureLod(uReflC, uv * uReflUv, 0.0).rgb, k);
}
// how much foam the boats' hulls stir up here: a ring hugging each hull (an 8 x 2.6 m launch), wider and whiter under
// way, a bow wave folding off its stem, and the churn in its wake
float hullFoam(vec2 p){
  float f = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= uHullN) break;
    vec4 h = uHulls[i];
    vec2 d = p - h.xy;
    float sp = clamp(h.w / 12.0, 0.0, 1.0), reach = 6.0 + 50.0 * sp;
    if (dot(d, d) > reach * reach) continue;   // (out of its reach, wake and all: the rest skipped - most water is far from any boat)
    vec2 fw = vec2(-sin(h.z), -cos(h.z));
    float along = dot(d, fw), across = dot(d, vec2(-fw.y, fw.x));
    // distance outside the hull's waterline (an ellipse, a little blunter astern)
    // (the collar overhangs the hull: the ring starts under its edge and reaches out past it)
    vec2 q = vec2(across / 1.45, along / (along > 0.0 ? 4.2 : 3.9));
    float out_ = (length(q) - 1.0) * 1.45;
    float ring = smoothstep(0.25 + 0.9 * sp, 0.0, out_) * smoothstep(-0.3, -0.05, out_);   // (moored: a lap at the waterline; under way, a collar of foam)
    // the bow wave: a vee folding back off the stem, wider the faster; the churned water astern, spreading and fading
    float vee = abs(across) - max(0.0, 4.2 - along) * 0.32 - 1.2;
    float bow = smoothstep(1.0 + 1.5 * sp, 0.0, abs(vee)) * smoothstep(5.0, 3.5, along) * smoothstep(-12.0 * sp - 1.0, 0.0, along) * sp;
    float back = clamp((-along - 3.5) / (45.0 * sp + 0.01), 0.0, 1.0);
    float wake = (1.0 - back) * (1.0 - back) * smoothstep(-3.0, -5.0, along) * smoothstep(1.4 + (-along) * 0.08, 0.2, abs(across)) * sp;
    f = max(f, max(ring * (0.6 + 0.4 * sp), max(bow, wake * 0.85)));
  }
  return f;
}
// sum of wind-aligned travelling waves (analytic slopes) + fine noise chop. dpx, dpy: the water a pixel step covers,
// each way. A wave whose phase runs on more than a third of a turn from pixel to pixel can't be drawn (it beat against
// the pixel grid), so it fades out of the slope and into rough - the slope variance it would have had - which widens
// the sun's glint instead. Each wave by its own direction: one running across the view stays long after one running
// along it has gone. wob: how much the slope that's left still changes from one pixel to the next (squared), for what
// it mirrors: a sharp-edged cloud read once a pixel off a wave a few pixels long came out as rows of dashes
vec2 waveSlope(vec2 p, vec2 dpx, vec2 dpy, out float rough, out float wob){
  vec2 wd = normalize(uWind.xy + vec2(1e-4));
  float ws = uWind.z;
  vec2 g = vec2(0.0);
  rough = 0.0; wob = 0.0;
  float wide = max(length(dpx), length(dpy));
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float ang = (fi - 2.5) * 0.32 + sin(fi * 7.1) * 0.15;
    vec2 d = vec2(wd.x * cos(ang) - wd.y * sin(ang), wd.x * sin(ang) + wd.y * cos(ang));
    float L = 7.0 * pow(0.62, fi);                       // wavelength 7 m down to ~0.6 m
    float k = 6.2831853 / L, w = sqrt(9.8 * k);
    float steep = (0.035 + ws * 0.006) * (1.0 - fi * 0.08);
    float ph = dot(d, p) * k - w * uTime + fi * 1.7;
    float turn = max(abs(dot(d, dpx)), abs(dot(d, dpy))) * k, keep = 1.0 - smoothstep(0.8, 1.8, turn);   // (pixels a wave: 8 .. 3.5)
    g += d * steep * cos(ph) * keep;
    rough += steep * steep * 0.5 * (1.0 - keep * keep);
    turn *= steep * keep; wob += turn * turn * 0.5;
  }
  float e = 0.08;
  vec2 q = p * 2.2 + uDrift.xy * 0.6;
  float n0 = vnoise(q), nx = vnoise(q + vec2(e, 0.0)), nz = vnoise(q + vec2(0.0, e));
  float chop = 0.015 + ws * 0.002, keepC = 1.0 - smoothstep(0.075, 0.16, wide);   // (the chop: ~0.45 m a cell)
  g += vec2(nx - n0, nz - n0) / e * chop * keepC;
  rough += chop * chop * 0.5 * (1.0 - keepC * keepC);
  chop *= keepC * min(wide * 7.0, 1.5); wob += chop * chop;
  // the ripples on it, a hand's breadth across: near the eye they break up what's mirrored (without, clouds lay on it like oil)
  float keepR = 1.0 - smoothstep(0.02, 0.05, wide), rip = 0.012 + ws * 0.0015;
  if (keepR > 0.0) {
    q = mat2(0.8, -0.6, 0.6, 0.8) * p * 7.5 - uDrift.xy * 1.1 + uTime * vec2(0.5, 0.35);
    n0 = vnoise(q); nx = vnoise(q + vec2(e, 0.0)); nz = vnoise(q + vec2(0.0, e));
    g += vec2(nx - n0, nz - n0) / e * rip * keepR;
  }
  rough += rip * rip * 0.5 * (1.0 - keepR * keepR);
  rip *= keepR * min(wide * 23.0, 1.5); wob += rip * rip;
  return g;
}
void main(){
  vec2 p = vWorld.xz;
  vec2 dpx = dFdx(p), dpy = dFdy(p);                                   // the water a pixel covers (derivatives once, up here: ANGLE)
  float fp = sqrt(abs(dpx.x * dpy.y - dpx.y * dpy.x)) + 1e-4;          // its side in metres, were it square
  // one way out, one shadow lookup, one point-light loop (Direct3D inlines every call: each copy is compiled again)
  float sh = shadowAt(vWorld, vec3(0, 1, 0));
  vec3 outC, plAlb = vec3(0.0), plN = vec3(0.0, 1.0, 0.0); float outA = 1.0, plK = 0.0;
  // broken ice: the hole's edge ragged about the physics' circle (a third of the mask), loose floes in the water by it
  float hm = uSnow > 0.0 ? texture(uIceHole, (p + uMapSize * 0.5) / uMapSize).r : 0.0;
  float broke = hm > 0.0 ? hm + (vnoise(p * 1.7) - 0.5) * 0.1 + (vnoise(p * 5.0 + 3.0) - 0.5) * 0.05 : 0.0;
  bool floe = broke > 0.333 && broke < 0.5 && vnoise(p * 2.6 + 11.0) > 0.62;
  if (uSnow > 0.0 && (broke <= 0.333 || floe)) {   // frozen: grey-blue ice with snow drifted over it in patches, cracks, a dull sheen
    float rim = smoothstep(0.0, 0.333, broke);   // 0 sound ice .. 1 the hole's edge
    float drift = smoothstep(0.42, 0.72, vnoise(p * 0.09) + vnoise(p * 0.6) * 0.25) * uSnow * (1.0 - smoothstep(0.0, 0.25, broke));   // (blown off round a hole)
    float crack = max(1.0 - smoothstep(0.0, 0.02, abs(vnoise(p * 0.35) - 0.5)), (1.0 - smoothstep(0.0, 0.015, abs(vnoise(p * 1.1 + 7.0) - 0.5))) * 0.6);
    crack = max(crack, (1.0 - smoothstep(0.0, 0.05, abs(vnoise(p * 2.2 + 5.0) - 0.5))) * rim);   // shattered toward the hole
    vec3 ice = mix(vec3(0.24, 0.32, 0.37), vec3(0.34, 0.42, 0.46), vnoise(p * 0.2)) * (0.9 + 0.15 * vnoise(p * 3.0));
    ice = mix(ice, ice * 0.55, crack * (1.0 - drift) * 0.7);
    ice = mix(ice, vec3(0.5, 0.52, 0.56), drift);
    ice = mix(ice, vec3(0.1, 0.13, 0.15), smoothstep(0.55, 1.0, rim) * 0.6 + rim * 0.15);   // wet and sooty at the edge
    if (floe) ice = mix(vec3(0.3, 0.37, 0.4), vec3(0.55, 0.58, 0.6), vnoise(p * 4.0));   // (a floe: wet slush on top)
    // lit as a dry surface: the ice is level with the water, and sunLit's caustics are for what lies under it
    outC = sunLit(ice, vec3(0.0, 1.0, 0.0), vec3(vWorld.x, WATER_Y + 0.05, vWorld.z), mix(0.35, 0.06, drift), mix(90.0, 20.0, drift), 1.0, sh);
    plAlb = ice; plK = 1.0;
  } else {
  float rough, wob;
  float calm = uSnow > 0.0 ? 0.35 : mix(0.5, 1.0, uSea);   // (a hole in the ice: sheltered, a ripple; lakes and rivers calmer than the open sea)
  vec2 g = waveSlope(p, dpx, dpy, rough, wob) * calm; rough *= calm * calm; wob *= calm * calm;
  // raindrop rings (the puddles' own: two staggered layers of cells, each drop at its own moment, its ring spreading
  // and fading; gone where a pixel covers more than a few centimetres)
  float rainCrest = 0.0;
  if (uRain > 0.01 && fp < 0.06) {
    for (int L = 0; L < 2; L++) {
      vec2 rg = p * (4.0 + float(L) * 1.7) + float(L) * 0.5; vec2 id = floor(rg);
      vec2 r = hash22(id + float(L) * 17.0);
      float rate = 1.1 + r.y * 0.6, t = fract(uTime * rate + r.x);
      vec2 dd = fract(rg) - 0.5 - (r - 0.5) * 0.5;
      float d = length(dd), R = t * 0.48;
      float ring = sin((d - R) * 42.0) * smoothstep(0.09, 0.0, abs(d - R)) * (1.0 - t) * (1.0 - t) * step(hash12(id + 3.7 + floor(uTime * rate + r.x)), uRain);
      g += dd / max(d, 1e-3) * ring * 0.3 * (1.0 - smoothstep(0.02, 0.06, fp));
      rainCrest += max(ring, 0.0);
    }
    rainCrest *= 1.0 - smoothstep(0.015, 0.05, fp);
  }
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 v = normalize(uCamPos - vWorld);
  vec2 huv = ((p + uMapSize * 0.5) / uMapSize * uHeightRes + 0.5) / (uHeightRes + 1.0);
  float ground = texture(uHeight, clamp(huv, 0.0, 1.0)).r;
  if (max(abs(p.x), abs(p.y)) > uMapSize * 0.5) {   // beyond the map's square: the skirt's ground (its shores and depths)
    float n = float(textureSize(uSkirtH, 0).x);
    ground = texture(uSkirtH, ((p + uSkirtE) / (2.0 * uSkirtE) * (n - 1.0) + 0.5) / n).r;
  }
  float depth = max(0.0, vWorld.y - ground);

  if (uCamPos.y < vWorld.y) {
    // ---- seen from below: Snell's window straight up, total internal reflection beyond ~49 degrees ----
    vec3 nb = -n;
    vec3 rd = refract(-v, nb, 1.33);
    vec3 col;
    if (dot(rd, rd) > 0.0) {
      vec3 sky = skyColor(normalize(rd)) * 1.3 + uSunColor * pow(max(dot(normalize(rd), uSunDir), 0.0), 120.0) * 3.0 * sh;
      float edge = smoothstep(0.0, 0.25, -v.y - 0.66);
      col = mix(underFogColor() * 1.6, sky * vec3(0.7, 0.9, 0.85), edge);
    } else col = underFogColor() * 0.9;    // mirror of the murky depths
    outC = col;
  } else {

  // ---- seen from above ----
  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 rdir = reflect(-v, n);
  rdir.y = abs(rdir.y) + 1e-3;   // (off a wave's far side: what's over the next one, never the ground under the water)
  // the sky and its clouds; waves too fine to draw lean every which way, and what's seen of them leans toward the eye:
  // together they mirror a higher piece of the sky
  vec3 sd = normalize(rdir + vec3(0.0, 1.2 * sqrt(rough), 0.0));
  vec3 refl = skyColor(sd);
  // what stands round it, where the picture has it; else banks and trees only darken the low reflections, and the clouds
  // (half of them behind a bank, for all this knows) are half as strong; fainter too the rougher the water
  float open = 0.0; vec4 hit = vec4(0.0);
  float see = smoothstep(0.03, 0.06, fres);   // (looking steeply down it mirrors next to nothing: no ray)
  if (uReflN > 0 && see > 0.0) { float still = 1.0 - 0.9 * smoothstep(0.006, 0.03, sqrt(wob)); vec3 rn = reflect(-v, normalize(vec3(-g.x * still, 1.0, -g.y * still))); rn.y = abs(rn.y) + 1e-3;   // (off the waves calmed where they change much between pixels)
    hit = mirror(vWorld, normalize(rn), mix(0.5, fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), uDither), open); hit.a *= see * 0.7; }   // (never whole: the dark of mirrored woods had taken 30% off how a soldier in the water stood out)
  // (the clouds smeared up and down as far as the waves in a pixel, and from it to the next, swing what they mirror)
  float w = 2.0 * sqrt(rough + wob);
  vec4 cl = (textureLod(uClouds, cloudDomeUV(normalize(vec3(sd.x, max(sd.y - w * 0.75, 0.02), sd.z))), 0.0) + textureLod(uClouds, cloudDomeUV(normalize(vec3(sd.x, max(sd.y - w * 0.25, 0.02), sd.z))), 0.0)
    + textureLod(uClouds, cloudDomeUV(normalize(sd + vec3(0.0, w * 0.25, 0.0))), 0.0) + textureLod(uClouds, cloudDomeUV(normalize(sd + vec3(0.0, w * 0.75, 0.0))), 0.0)) * 0.25;
  cl *= smoothstep(0.0, 0.1, sd.y) * mix(0.45, 0.85, open) * (1.0 - 0.5 * smoothstep(0.0, 0.004, rough));
  refl = refl * (1.0 - cl.a) + cl.rgb + uFlashAmb * 1.5 * cl.a;
  refl = mix(refl, (uAmbGnd + uAmbSky * 0.3) * 0.8, smoothstep(0.22, 0.0, rdir.y) * 0.7 * (1.0 - 0.8 * open));
  refl = mix(refl, hit.rgb, hit.a);
  // murky river body: absorbs with depth, brown-green silt
  float murk = 1.0 - exp(-depth * mix(0.75, 0.32, uSea));
  vec3 shallow = mix(mix(vec3(0.16, 0.17, 0.11), vec3(0.2, 0.16, 0.1), uRain * 0.6), mix(vec3(0.1, 0.3, 0.27), vec3(0.12, 0.2, 0.19), uRain * 0.6), uSea);
  vec3 deep = mix(vec3(0.015, 0.05, 0.045), vec3(0.008, 0.04, 0.08), uSea);
  vec3 body = mix(shallow, deep, murk) * (uAmbSky * 1.4 + uSunColor * 0.25 * sh + uFlashAmb);
  // light scattering up through the face of waves toward the viewer
  float sss = pow(max(dot(-v, uSunDir) * 0.5 + 0.5, 0.0), 4.0) * max(g.x * uWind.x + g.y * uWind.y, 0.0) * 6.0;
  body += vec3(0.05, 0.12, 0.09) * uSunColor * sss * sh;
  vec3 col = mix(body, refl, fres);
  // sun glint with sparkle
  vec3 h = normalize(v + uSunDir);
  float nh = max(dot(n, h), 0.0);
  // The ripples too small to draw at all (capillary waves: most of a breeze's slope variance, Cox and Munk's ~0.003 +
  // 0.005 a m/s) count once a pixel covers enough water to hold many: from high up the glint is a broad sheen, where
  // a mirror's pin-point glint on the drawn waves alone had striped every lake black and white from the deploy
  // screen's camera. The lobe widens with the variance (a Blinn exponent n is a slope variance of ~1/n) and keeps its
  // energy (peak ~ n). The sparkle's cells are 5.5 cm: gone where a pixel covers more than a few
  rough += (0.003 + 0.005 * uWind.z) * smoothstep(0.05, 0.6, fp);
  float sparkle = step(0.985, hash12(floor(p * 18.0) + floor(uTime * 12.0))) * smoothstep(0.2, 0.05, fp);
  float gn = 1.0 / (1.0 / 700.0 + rough * 2.0), bn = 1.0 / (1.0 / 90.0 + rough * 2.0);
  col += uSunColor * (pow(nh, gn) * 6.0 * gn / 700.0 + pow(nh, bn) * 0.25 * bn / 90.0 + pow(nh, 300.0) * sparkle * 4.0) * sh;
  plAlb = vec3(mix(0.05, 0.1, exp(-depth * 1.5))); plN = n; plK = 1.0;   // (the lamps on the water: added below, over the foam; most of the light goes in - at 0.175 a flashlight laid a white disc on it)
  // foam, dirty and broken up: lines of it running in to the shore over the last metre of depth (each a wave breaking,
  // their phase walking toward the beach), a lace at the very edge, round what stands in the water (piers, piles: the
  // contact mask) and round the boats, and on the crests in a strong wind
  vec2 cuv = (p + uMapSize * 0.5) / uMapSize;
  float touch = (cuv.x > 0.0 && cuv.x < 1.0 && cuv.y > 0.0 && cuv.y < 1.0) ? textureLod(uContact, cuv, 0.0).r : 0.0;   // (one level: no implicit-LOD read under a condition)
  touch *= touch;
  float hf = 0.0;
  if (uHullN > 0) hf = hullFoam(p);   // (an if, not ?: - a ternary may be evaluated on both sides)
  // Each part only where it can show, the same foam as computing all of them everywhere: open water with no hull near and
  // a breeze under 6 m/s has none (the shore's lines and lace end at 0.9 and 0.12 m deep, the stir is nothing without a
  // touch or a hull, the crests nothing under 6 m/s) - most of a sea in view had run five noises and a sin a pixel for it
  float shore = 0.0, stir = 0.0, crest = 0.0;
  bool nearFoam = depth < 0.9 || touch > 0.0 || hf > 0.0;
  if (nearFoam || uWind.z > 6.0) {
    float fn = vnoise(p * 2.4 + vec2(uTime * 0.3, -uTime * 0.2)) * 0.6 + vnoise(p * 7.0 - uTime * 0.5) * 0.4;
    if (nearFoam) {
      vec2 pr = mat2(0.8, -0.6, 0.6, 0.8) * p;   // (two octaves turned apart: value noise's square cells showed through the foam's edges)
      float lace = vnoise(p * 5.0 + vec2(uTime * 0.4, uTime * 0.25)) * 0.55 + vnoise(pr * 12.0 - vec2(uTime * 0.3, -uTime * 0.2)) * 0.45;
      if (depth < 0.9) {
        float runIn = sin(depth * 8.0 + uTime * 1.5 + vnoise(p * 0.15) * 6.2831);
        shore = smoothstep(0.9, 0.0, depth) * smoothstep(0.55, 0.95, runIn) * smoothstep(0.35, 0.7, fn)
              + smoothstep(0.12, 0.0, depth) * smoothstep(0.25, 0.55, lace + 0.15);
      }
      // (thick right against what stands in the water, lacy further out; a hull's foam all lace - its wake's spray and
      // churn are particles too, fx.boatWake - churned faster the faster it goes)
      stir = smoothstep(0.5, 0.9, touch + (lace - 0.5) * 0.35) + touch * 0.6 * smoothstep(0.3, 0.8, fn * 0.6 + lace * 0.6 + 0.1 * sin(uTime * 2.3 + dot(p, vec2(3.1, 2.7))));
      if (hf > 0.0) stir = max(stir, hf * smoothstep(0.25, 0.7, lace * 0.75 + fn * 0.45 + hf * 0.25));
    }
    crest = smoothstep(0.08, 0.16, length(g)) * smoothstep(0.55, 0.75, fn) * smoothstep(6.0, 12.0, uWind.z);
  }
  float foam = clamp(max(max(shore, crest), stir) + rainCrest * 0.25, 0.0, 1.0);
  col = mix(col, vec3(0.62, 0.6, 0.53) * (uAmbSky * 1.7 + uSunColor * sh * 0.45), min(foam, 1.0) * 0.8);
  float alpha = clamp(1.0 - exp(-depth * mix(1.6, 0.7, uSea)) + fres * 0.5 + foam * 0.6, 0.0, 0.97);   // (clear sea: the sand shows through the shallows)
  outC = col; outA = alpha;
  }
  }
  if (plK > 0.0) outC += pointLights(plAlb, plN, vWorld);
  outColor = vec4(fog(outC, vWorld), outA);
}`;

// ---------------- Cloud dome ----------------
// Volumetric clouds, cheaply: a cumulus layer ~1.1-1.9 km up is ray-marched once per texel of a dome texture
// (directions, not screen pixels: the cost doesn't grow with the screen), a quarter of it each frame. Each of the
// march's steps reads the density once toward the sun, so bellies are shaded and tops and edges lit. Out: colour
// (premultiplied by coverage) and coverage, which the sky shader lays over the sky.
export const CLOUD_FS = /* glsl */ `
${COMMON}
in vec2 vUV;
out vec4 outColor;
const float CB = 1100.0, CT = 1900.0, SIGMA = 0.009;
const int CLOUD_STEPS = 16;
uniform vec3 uJit;   // this refresh's place in a texel (x, y) and in a step (z): each is laid over the last ones (drawCloudDome), so they average out
// k1 the big shape's four layers, k2 its fifth and the two of the billows and ragged edges: how much of each a ray's samples can show.
// A layer whose cells are smaller than the cloud a sample stands for is left at its mean: there it's no detail but grain, and had
// combed the clouds' edges into dashes all along the lower sky
// each layer finer than the last (2.03 and 3.7 times) and turned against it (37 and 63 degrees): all along one grid, firm edges showed
// the grid as zigzag patches
const mat2 TURN = mat2(1.621, 1.222, -1.222, 1.621), TURN2 = mat2(1.68, 3.297, -3.297, 1.68);
vec2 cloudAt(vec3 p){ return (p.xz + uDrift.xy * 4.0 + uDrift.zw * 1.5) * 0.00042; }
float cloudShape(vec3 p, float s){   // (s: the layers' sum about their mean) round tops, flat-ish bases
  float h = clamp((p.y - CB) / (CT - CB), 0.0, 1.0);
  return 0.5 + s - h * h * 0.55 - (1.0 - smoothstep(0.0, 0.18, h)) * 0.22; }
float cloudDens(vec3 p, vec4 k1, vec3 k2){
  vec2 q = cloudAt(p), o = q;
  float s = (vnoise(o) - 0.5) * 0.3733 * k1.x; o = TURN * o + 17.1;
  s += (vnoise(o) - 0.5) * 0.1867 * k1.y; o = TURN * o + 17.1;
  if (k1.z > 0.0) s += (vnoise(o) - 0.5) * 0.0933 * k1.z;
  if (k1.w > 0.0) s += (vnoise(TURN * o + 17.1) - 0.5) * 0.0467 * k1.w;
  if (k2.x > 0.0) s += (vnoise(TURN2 * q + 11.0) - 0.5) * 0.3 * k2.x;
  float shape = cloudShape(p, s), thr = mix(0.5, 0.12, uCloud);
  if (shape < thr - 0.2) return 0.0;
  if (shape < thr + 0.25 && k2.y > 0.0) {   // (only where they can matter: a solid middle stays solid)
    // (the billows in three dimensions, a layer of cells every 170 m up: the same all the way up, they were drawn out into spikes)
    vec2 b = TURN2 * p.xz * 0.00162 + uDrift.xy * 0.02; float y = p.y * 0.006, l = floor(y), f = y - l;
    float e = (mix(vnoise(b + l * 17.3), vnoise(b + l * 17.3 + 17.3), f * f * (3.0 - 2.0 * f)) - 0.5) * 0.75 * k2.y;
    if (k2.z > 0.0) e += (vnoise(TURN * p.xz * 0.0084 - p.y * vec2(0.01, 0.007)) - 0.5) * 0.35 * k2.z;
    shape -= e * 0.36;
  }
  return smoothstep(thr, thr + 0.05, shape);
}
// how much cloud there is toward the sun: the big shape alone, without its smallest layer
float cloudToSun(vec3 p, vec4 k1, vec3 k2){
  vec2 q = cloudAt(p), o = TURN * q + 17.1;
  float s = (vnoise(q) - 0.5) * 0.3733 * k1.x + (vnoise(o) - 0.5) * 0.1867 * k1.y + (vnoise(TURN * o + 17.1) - 0.5) * 0.0933 * k1.z + (vnoise(TURN2 * q + 11.0) - 0.5) * 0.3 * k2.x;
  float thr = mix(0.5, 0.12, uCloud);
  return smoothstep(thr, thr + 0.09, cloudShape(p, s));
}
void main(){
  vec2 v = vUV * 2.0 - 1.0;
  float texel = dFdx(vUV.x) * 3.14159;   // the angle a texel covers
  if (dot(v, v) > 1.0) { outColor = vec4(0.0); return; }
  vec3 d = cloudDomeDir(vUV + uJit.xy * texel / 3.14159);
  float dy = max(d.y, 0.035);
  float t0 = min((CB - uCamPos.y) / dy, 30000.0), t1 = min((CT - uCamPos.y) / dy, 32000.0);
  // low down a ray runs kilometres through the layer: more steps there
  int n = int(clamp((t1 - t0) / 300.0, 8.0, float(CLOUD_STEPS)));
  float dt = (t1 - t0) / float(n), T = 1.0;
  vec3 acc = vec3(0.0);
  float sd = max(dot(d, uCelestial), 0.0), day = 1.0 - uNight;
  vec3 lit = uAmbSky * 2.3 + uSunColor * 0.5, dark = uAmbSky * 0.62 + uAmbGnd * 0.15;
  dark = mix(dark, (skyColor(d) - uFlashAmb * 0.6) * 0.7, 0.45 * day);   // (the shaded undersides take the sky's own colour that way: warm low down at sunset, not a blue patch in it)
  // where in its steps a texel starts: each of a 2 x 2 block a quarter further on, all of them further on each refresh
  ivec2 px = ivec2(gl_FragCoord.xy) & 1;
  float t = t0 + dt * fract(uJit.z + 0.25 * float(px.x ^ px.y) + 0.5 * float(px.y));
  // (a sample stands for its step, or for the stretch of cloud its texel covers that far off, shared by the refreshes laid together)
  float per = max(dt, t0 * texel / dy) * 0.2;
  vec4 k1 = 1.0 - smoothstep(0.45, 1.1, per * vec4(0.00042, 0.00085, 0.00173, 0.00351));
  vec3 k2 = 1.0 - smoothstep(0.45, 1.1, per * vec3(0.00155, 0.006, 0.017));
  for (int i = 0; i < n; i++) {
    vec3 p = uCamPos + d * t;
    float dn = cloudDens(p, k1, k2);
    if (dn > 0.01) {
      float h = (p.y - CB) / (CT - CB);
      float toSun = cloudToSun(p + uSunDir * 180.0, k1, k2) * 1.5;
      float light = exp(-toSun * 2.4) * (1.0 - exp(-dn * 4.0) * 0.35);                           // self-shadow, a little powder
      light *= 0.45 + 0.55 * smoothstep(0.0, 0.7, h);                                            // the bases sit in their own shade
      vec3 col = mix(dark, lit, clamp(light + pow(sd, 6.0) * 0.5 * day * (1.0 - dn * 0.5), 0.0, 1.4));
      float a = 1.0 - exp(-dn * SIGMA * dt);
      acc += col * a * T;
      T *= 1.0 - a;
      if (T < 0.03) break;
    }
    t += dt;
  }
  float cov = 1.0 - T;
  float haze = smoothstep(26000.0, 8000.0, t0);   // far off: fade into the sky, which carries the haze
  outColor = vec4(acc * haze, cov * haze);
}`;

// ---------------- Sky ----------------
export const SKY_VS = /* glsl */ `
layout(location=0) in vec2 aPos;
uniform mat4 uInvViewProj;
out vec3 vDir;
void main(){
  vec4 p = uInvViewProj * vec4(aPos, 1.0, 1.0);
  vDir = p.xyz / p.w;
  gl_Position = vec4(aPos, 0.99999, 1.0);
}`;

export const SKY_FS = /* glsl */ `
${COMMON}
in vec3 vDir;
uniform vec3 uMoonDir;
uniform sampler2D uClouds;   // the cloud dome (CLOUD_FS): premultiplied colour + coverage, by direction
out vec4 outColor;
void main(){
  vec3 d = normalize(vDir - uCamPos);
  vec3 c = skyColor(d);
  float sd = max(dot(d, uCelestial), 0.0);
  float clear = 1.0 - smoothstep(0.55, 0.95, uCloud);
  c += uSunGlow * smoothstep(0.9993, 0.9997, sd) * 40.0 * clear;
  float sky = 1.0;
  if (d.y > 0.0) {
    // stars & moon
    if (uNight > 0.01) {
      vec3 sp = d * 220.0;
      vec3 id = floor(sp);
      float st = hash13(id);
      float star = step(0.9965, st) * smoothstep(0.5, 0.0, length(fract(sp) - 0.5)) * (0.5 + 0.5 * sin(uTime * 3.0 + st * 100.0));
      c += vec3(0.9, 0.95, 1.0) * star * 2.5 * uNight * clear * smoothstep(0.0, 0.2, d.y);
      float md = dot(d, uMoonDir);
      c += vec3(0.9, 0.92, 1.0) * smoothstep(0.9990, 0.9994, md) * 3.0 * uNight * clear;
      c += vec3(0.12, 0.15, 0.25) * pow(max(md, 0.0), 30.0) * uNight;
    }
    vec2 cu = cloudDomeUV(d), ct = 0.5 / vec2(textureSize(uClouds, 0));   // four taps, half a texel off each way: the march's 2 x 2 pattern averages out over them (one tap: its edges shimmer)
    vec4 cl = (texture(uClouds, cu + ct) + texture(uClouds, cu + vec2(-ct.x, ct.y)) + texture(uClouds, cu + vec2(ct.x, -ct.y)) + texture(uClouds, cu - ct)) * 0.25;
    float cov = cl.a * smoothstep(0.0, 0.1, d.y);           // thinning into the haze at the horizon
    c = c * (1.0 - cov) + (cl.rgb + uFlashAmb * 1.5 * cl.a) * smoothstep(0.0, 0.1, d.y);
    sky = 1.0 - cov * 0.8;
  }
  if (uMist.w > 0.0) c = woodMist(c, d, 500.0);   // (between the trees' tops as over the trees)
  // alpha marks open sky for the light-shaft pass (geometry writes 1): thick cloud and the ground below the horizon
  // block the sun, so shafts break through cloud gaps as well as between trees and buildings
  outColor = vec4(c, d.y > 0.0 ? 1.0 - sky : 1.0);
}`;

// ---------------- Rain (procedural instanced streaks around the camera) ----------------
export const RAIN_VS = /* glsl */ `
layout(location=0) in vec2 aCorner;
uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform float uTime;
uniform vec4 uWind;
uniform sampler2D uHeight;
uniform float uMapSize, uHeightRes;
uniform float uIndoor;
uniform float uPxScale;   // world size of one pixel per metre of distance (render resolution aware)
uniform float uSnowfall;  // 1: it snows - slow flakes drifting and fluttering down instead of rain streaks
uniform float uSandstorm; // 1: blown sand - fine grains streaking past almost level with the ground, on the wind
out float vAlpha; out vec2 vUV;
${NOISE}
void main(){
  int id = gl_InstanceID;
  float fid = float(id);
  vec2 r = hash22(vec2(fid * 0.137, fid * 0.071));
  float r3 = hash12(vec2(fid * 0.31, 7.0));
  const float BOX = 38.0, H = 24.0;
  vec3 fall = vec3(uWind.x * uWind.z * 0.6, -11.0 - r3 * 3.0, uWind.y * uWind.z * 0.6);
  if (uSnowfall > 0.5) fall = vec3(uWind.x * uWind.z * 0.35, -1.1 - r3 * 0.6, uWind.y * uWind.z * 0.35);
  if (uSandstorm > 0.5) fall = vec3(uWind.x * (9.0 + uWind.z * 1.6), -0.9 - r3 * 1.2, uWind.y * (9.0 + uWind.z * 1.6));
  float t = uTime * 1.0 + r3 * 10.0;
  vec3 p = vec3(r.x * BOX, H - mod(t * -fall.y, H), r.y * BOX);
  p.xz += fall.xz * (p.y - H) / fall.y;
  // wrap the box around the camera
  p.xz = mod(p.xz - uCamPos.xz + BOX * 0.5, BOX) - BOX * 0.5 + uCamPos.xz;
  p.y += uCamPos.y - H * 0.4;
  vec2 uv = ((p.xz + uMapSize * 0.5) / uMapSize * uHeightRes + 0.5) / (uHeightRes + 1.0);
  float ground = texture(uHeight, uv).r;
  float hide = step(p.y, ground) + uIndoor * step(length(p.xz - uCamPos.xz), 9.0);
  vec3 dir = normalize(fall);
  vec3 toCam = uCamPos - p;
  float dist = length(toCam);
  vec3 sd = cross(dir, toCam / max(dist, 1e-3));
  vec3 side = dot(sd, sd) > 1e-6 ? normalize(sd) : vec3(1.0, 0.0, 0.0);   // drop straight along the view: any side works
  // keep every streak at least ~0.8 px wide and fade it by the same factor: no sub-pixel slivers that alias into
  // stripes at reduced render resolution
  float hw = max(0.008, 0.4 * uPxScale * dist);
  vec3 wp = p + side * aCorner.x * hw + dir * aCorner.y * 0.45;
  vAlpha = (1.0 - hide) * smoothstep(19.0, 6.0, dist) * smoothstep(0.3, 1.5, dist) * (0.008 / hw);
  if (uSandstorm > 0.5) {   // longer, fainter streaks, low over the ground
    p.y = mix(p.y, ground + 0.3 + r3 * 4.0, 0.7);
    wp = p + side * aCorner.x * hw + dir * aCorner.y * 0.9;
    vAlpha *= 0.55 * smoothstep(0.5, 2.0, dist);
  }
  if (uSnowfall > 0.5) {   // a flake: a soft round speck facing the camera, swaying as it falls
    p.x += sin(uTime * (1.3 + r.x) + fid) * 0.35; p.z += cos(uTime * (1.1 + r.y) + fid * 1.7) * 0.35;
    vec3 f2 = normalize(uCamPos - p), sx = normalize(cross(vec3(0.0, 1.0, 0.0), f2)), sy = cross(f2, sx);
    float fs = max(0.022 + r3 * 0.02, 0.7 * uPxScale * dist);
    wp = p + sx * aCorner.x * fs + sy * aCorner.y * fs;
    vAlpha = (1.0 - hide) * smoothstep(22.0, 8.0, dist) * smoothstep(0.8, 2.2, dist) * min(1.0, (0.022 + r3 * 0.02) / fs) * 0.9;   // none in your face
  }
  vUV = aCorner;
  gl_Position = uViewProj * vec4(wp, 1.0);
}`;

export const RAIN_FS = /* glsl */ `
in float vAlpha; in vec2 vUV;
uniform vec3 uRainColor;
uniform float uSnowfall;
layout(location=0) out vec4 o;
layout(location=1) out vec4 oMask;   // (TAA: a drop is there for one frame alone; r past 1, TAA_FS)
void main(){
  float a = clamp(vAlpha, 0.0, 1.0) * (uSnowfall > 0.5 ? smoothstep(1.0, 0.3, length(vUV)) : (1.0 - abs(vUV.x)) * smoothstep(1.0, 0.2, abs(vUV.y)));
  o = vec4(max(uRainColor, vec3(0.0)) * a * 1.6, 0.0);   // purely additive: a drop never darkens what's behind it
  oMask = vec4(2.0 * smoothstep(0.0, 0.1, a), 0.0, 0.0, 0.0);
}`;

// ---------------- Particles (premultiplied; alpha & additive in one pass) ----------------
export const PART_VS = /* glsl */ `
${COMMON}
#define PUFF_SUN 0.5   // (under 1 / sqrt(2) less the 0.25 below: no corner goes dark past black)
#define PUFF_SKY 0.7
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 iPos;
layout(location=2) in vec4 iColor;
layout(location=3) in vec4 iVel;
layout(location=4) in vec4 iParam;
uniform mat4 uViewProj;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uPxK;   // a pixel's height in metres at 1 m (a beam is kept at least ~2.5 px wide: thinner, it crawled and flickered as it swept)
uniform float uPartCap;   // relief: a particle's half-size at most this times its distance (0 = off); shrunk ones fade
uniform int uPartSplit;   // 0: every particle; 1: the soft smoke and dust puffs alone (the half-resolution pass); 2: all but those
out vec2 vUV; out vec4 vColor; out vec4 vParam; out vec3 vWorld; out float vTumble;
out vec3 vLit;   // smoke, dust, glows: lit and fogged here, once a corner, not for every pixel of every layer (PART_FS)
void main(){
  vec3 c = iPos.xyz;
  vec3 wp;
  vTumble = 1.0;
  float size = iPos.w, fade = 1.0;
  // smoke right at the camera fills the screen layer on layer: the dearest pixels of a fight. Not a smoke grenade's
  // screen (iVel.w -1: particles.js uncapped): shrunk and faded near the camera it went see-through from inside, on
  // just the machines that step down - gameplay, so it stays whole whatever it costs
  if (uPartCap > 0.0 && iVel.w == 0.0) {
    float s2 = min(size, distance(c, uCamPos) * uPartCap);
    fade = smoothstep(0.15, 1.0, s2 / max(size, 1e-4)); size = s2;
  }
  if (iParam.x > 5.5) {
    // a searchlight's beam: along its velocity from the lamp (aCorner.y -1) out to its end, widening as it goes (a cone),
    // turned about its axis to face the camera
    vec3 ax = normalize(iVel.xyz + 1e-5);
    vec3 side = normalize(cross(ax, normalize(uCamPos - c)));
    vec3 at = c + ax * aCorner.y * iVel.w;
    float hw = iPos.w * mix(0.03, 1.0, aCorner.y * 0.5 + 0.5), hmin = distance(at, uCamPos) * uPxK * 1.25;
    fade = min(1.0, hw / max(hmin, 1e-4));   // (widened to a couple of pixels, dimmed to match: the same light, spread)
    hw = max(hw, hmin);
    wp = at + side * aCorner.x * hw;
    vTumble = hw;   // (the width here: PART_FS divides the across coordinate by it - a trapezoid's two triangles each bend a plain one differently, and the beam had looked broken in two along the seam)
  } else if (iParam.x > 3.5) {
    // tumbling flake: the quad flips through edge-on as it spins about a second axis (reads as a 3D scrap)
    float r = iParam.y; float cr = cos(r), sr = sin(r);
    vTumble = cos(r * 1.37 + iParam.z * 6.2831);
    vec2 q = mat2(cr, -sr, sr, cr) * (aCorner * vec2(1.0, max(abs(vTumble), 0.12)));
    wp = c + (uCamRight * q.x + uCamUp * q.y) * size;
  } else if (iVel.w > 0.0) {
    vec3 ax = normalize(iVel.xyz + 1e-5);
    vec3 side = normalize(cross(ax, normalize(uCamPos - c)));
    wp = c + side * aCorner.x * iPos.w + ax * aCorner.y * iVel.w;
  } else {
    float r = iParam.y; float cr = cos(r), sr = sin(r);
    vec2 q = mat2(cr, -sr, sr, cr) * aCorner;
    wp = c + (uCamRight * q.x + uCamUp * q.y) * size;
  }
  vUV = iParam.x > 5.5 ? vec2(aCorner.x * vTumble, aCorner.y) : aCorner; vColor = iColor * fade; vParam = iParam; vWorld = wp;
  // the environment's light on a soft puff (dark at night, flashing with lightning and fire) varies little across it:
  // worked out at its corners - inside a smoke screen every pixel is a couple of hundred layers deep, and lighting each
  // layer per pixel was most of a frame. Scraps and leaves (cards) are still lit per pixel, with their shadow
  vLit = vec3(0.0);
  if (iParam.x < 3.5 && iParam.w <= 0.5) {
    // a puff is a ball, not a disc: lit by where on it each corner lies - the side toward the sun bright, the far one and
    // the underside in shade, all of it darker with the sun behind it. Linear over the quad, so its two triangles agree and
    // the pixels cost nothing more; the mean stays what it was. How much it hides is untouched (its alpha)
    vec3 at = (wp - c) / max(size, 1e-4);
    float toSun = dot(at, uSunDir) * PUFF_SUN + dot(normalize(uCamPos - c), uSunDir) * 0.25;
    vec3 raw = vColor.rgb * (uAmbSky * (2.0 + at.y * PUFF_SKY) + uSunColor * 0.45 * (1.0 + toSun) + uFlashAmb) + pointLights(vColor.rgb, vec3(0, 1, 0), wp) * 0.8;
    // (a plume billowing off a cooling tower - smoke over 15 m across: nothing in a fight is - takes half the haze, as the
    // showpieces it stands over do: white on the pale haze it would vanish 400 m off)
    vLit = mix(raw, fog(raw, wp), iPos.w > 15.0 ? 0.5 : 1.0);
  }
  gl_Position = uViewProj * vec4(wp, 1.0);
  // the split between the half-resolution pass and the full one: soft puffs (smoke, dust, steam) blur nothing worth
  // keeping at half size; sparks, streaks, glows and cards stay sharp. A particle not in this pass is put past the
  // far plane, so it's clipped before any pixel
  bool soft = iParam.x < 0.5 && iParam.w <= 0.5 && iVel.w <= 0.0;
  if ((uPartSplit == 1 && !soft) || (uPartSplit == 2 && soft)) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
}`;

export const PART_FS = /* glsl */ `
${COMMON}
in vec2 vUV; in vec4 vColor; in vec4 vParam; in vec3 vWorld; in float vTumble;
in vec3 vLit;
layout(location=0) out vec4 outColor;
layout(location=1) out vec4 oMask;   // TAA's mask (renderer.maskTex; its layout: TAA_FS): uMask x reactive, y 1 held to the camera; drawn only where the pass turns it on
uniform vec2 uMask;
void main(){
  float r = length(vUV);
  int type = int(vParam.x + 0.5);
  if (r > 1.0 && type != 6) discard;
  // one exit, so the point-light loop is compiled once (Direct3D inlines every call)
  float a, sunK = 0.45, ambK = 2.0, lump = 1.0; vec3 col;
  bool card = type == 4 || type == 5;
  if (card) {
    // ragged scrap (4) or a leaf (5: pointed oval with a stalk and a darker midrib), solid; lit like a thin card
    // turning toward and away from the sun
    col = vColor.rgb * (0.75 + 0.25 * vnoise(vUV * 6.0 + vParam.z * 9.0));
    if (type == 5) {
      float y = vUV.y * 1.15 + 0.1, hw = 0.5 * (1.0 - y * y) * (1.0 + 0.25 * y);
      a = max(smoothstep(0.0, 0.08, hw - abs(vUV.x)) * step(abs(y), 1.0), step(abs(vUV.x), 0.05) * step(-1.0, vUV.y) * step(vUV.y, -0.75)) * vColor.a;
      col *= 1.0 - 0.3 * smoothstep(0.06, 0.0, abs(vUV.x));
    } else {
      float e = max(abs(vUV.x), abs(vUV.y)) + (vnoise(vUV * 2.5 + vParam.z * 37.0) - 0.5) * 0.5;
      a = smoothstep(0.82, 0.62, e) * vColor.a;
    }
    if (a < 0.02) discard;
    float face = 0.45 + 0.55 * abs(vTumble);
    sunK = 0.55 * face * shadowAt(vWorld, vec3(0, 1, 0)); ambK = 1.6;
  } else {
  if (type == 0) {
    float n = vnoise(vUV * 2.2 + vParam.z * 13.0) * 0.6 + vnoise(vUV * 5.0 - vParam.z * 7.0) * 0.4;
    a = smoothstep(1.0, 0.25, r + (n - 0.5) * 0.7);
    lump = 1.35 - 0.7 * n;   // (the noise that frays its edge shades it too: where it eats in, a hollow)
  } else if (type == 1) {
    a = pow(max(1.0 - r, 0.0), 1.6);
  } else if (type == 6) {   // a beam: brightest down its middle, fading away along it to nothing at its end
    float u = clamp(vUV.y * 0.5 + 0.5, 0.0, 1.0), x = min(abs(vUV.x / max(vTumble, 1e-3)), 1.0);   // (clamped: pow of a hair below 0 at its end is NaN, drawn as a black dashed line over a beam behind it)
    a = smoothstep(1.0, 0.55, x) * (0.55 + 0.45 * (1.0 - x)) * pow(1.0 - u, 0.6) * smoothstep(1.0, 0.55, u) * smoothstep(0.0, 0.02, u);   // (a fairly flat shaft with a clear edge: a soft one read as a band, its spread lost. Its far half eases out: with the power alone, steepest at the very end, a beam whose end was in view stopped dead in the sky)
  } else if (type == 2) {   // a burst: ragged tongues of different lengths out of a hot middle, no two alike (six even spikes read as a drawn star)
    float tip = 0.32 + 0.68 * smoothstep(0.35, 0.78, vnoise(vUV / max(r, 1e-3) * 2.7 + vParam.z * 37.0));
    a = 1.0 - smoothstep(0.0, tip, r);
  } else {
    a = smoothstep(1.0, 0.0, abs(vUV.x)) * smoothstep(1.0, 0.6, abs(vUV.y));
  }
  a = min(a * vColor.a, 1.0);   // (a puff's own may be past 1: denser toward its edge, never more than opaque)
  col = vColor.rgb;
  }
  if (a <= 0.0) discard;   // transparent texels contribute nothing with premultiplied blending
  if (!card && vParam.w > 0.5) outColor = vec4(col * a, 0.0);
  else if (!card) outColor = vec4(vLit * lump * a, a);   // (lit and fogged in PART_VS)
  else {
    // smoke/dust are lit by the environment (dark at night, flashes with lightning & fire)
    vec3 lit = col * (uAmbSky * ambK + uSunColor * sunK + uFlashAmb) + pointLights(col, vec3(0, 1, 0), vWorld) * 0.8;
    outColor = vec4(fog(lit, vWorld) * a, a);
  }
  oMask = vec4(uMask.x * a, 0.0, 0.0, a);   // (premultiplied, as the colour)
}`;

// ---------------- Temporal anti-aliasing and upscaling ----------------
// renderer.taa: the scene is drawn with a sub-pixel jitter each frame; this pass, at the output size (the render size
// times renderer.upscale), works out each output pixel from the render samples round it and from last frame's output
// where this surface was then:
// - this frame: the 3 x 3 samples weighed by how near each lies to the pixel (a narrow bell), so nothing is smeared
//   by a filter wider than it need be; a frame whose nearest sample lies far from the pixel counts for less;
// - the way back: what sways by the motion it wrote itself (VEL_FS), a soldier or vehicle by how it moved (uMov: its
//   place now, and from there to last frame's), the weapon in hand not at all, the rest by the camera alone. Of the
//   nearest surface among the neighbours, so an edge moves with what's in front;
// - last frame's output read with a Catmull-Rom filter (five taps): read bilinearly, a picture that moves a fraction
//   of a pixel a frame had gone soft within ten frames;
// - held to the spread of this frame's neighbours in YCoCg (toward their mean, so a colour isn't bent), all of it on
//   colours squeezed into 0..1 so a bright speck neither flickers nor pulls; and let go of where a mover stood last
//   frame and none does now (the output's alpha carries the mask on): no trail behind a running soldier.
// The mask (maskTex): r how little to trust the past (smoke, a mover's limbs; past 1 a raindrop or snowflake, not at all), g and b the pixel's own motion over the
// screen, a under -0.5 where they hold (the smoke laid over blends it back up).
export const TAA_FS = /* glsl */ `
in vec2 vUV;
uniform highp sampler2D uCur;        // the scene, render size, jittered
uniform highp sampler2D uDepth;      // its depth, render size
uniform highp sampler2D uHist;       // last frame's output, output size
uniform highp sampler2D uMaskT;
uniform ivec2 uCurSize;
uniform vec4 uHistVp;                // xy: the output's share of the history target; zw: the target's size
uniform vec2 uJit;                   // this frame's jitter, in the frame's uv
uniform mat4 uInvVp, uPrevVp;        // unjittered: this frame's clip space to the world, the world to last frame's
uniform float uBlend;                // the current frame's weight (1: start afresh)
uniform float uUp;                   // output pixels per render pixel a side
uniform vec4 uMov[64];               // the movers near by: (place, reach), (from there to last frame's place, its turn since)
uniform int uMovN;
uniform float uDrops;                // 1: rain or snow falling
out vec4 o;
vec3 toY(vec3 c) { return vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0.0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25))); }
vec3 fromY(vec3 y) { return vec3(y.x + y.y - y.z, y.x + y.z, y.x - y.y - y.z); }
vec3 sq(vec3 c) { c = max(c, 0.0); return toY(c / (1.0 + max(c.r, max(c.g, c.b)))); }
vec3 unsq(vec3 y) { vec3 c = max(fromY(y), 0.0); return c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-3); }
vec4 hist(vec2 u) { return texture(uHist, clamp(u, vec2(0.0), vec2(1.0)) * uHistVp.xy); }
void main(){
  vec2 size = vec2(uCurSize), ip = (vUV + uJit) * size;   // where this output pixel falls among the render samples
  ivec2 hi = uCurSize - 1, ci = clamp(ivec2(ip), ivec2(0), hi);
  vec2 off = ip - (vec2(ci) + 0.5);
  vec3 m1 = vec3(0.0), m2 = vec3(0.0), cs = vec3(0.0); float ws = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec3 y = sq(texelFetch(uCur, clamp(ci + ivec2(i, j), ivec2(0), hi), 0).rgb);
    vec2 d = vec2(i, j) - off; float w = exp(-2.6 * dot(d, d));
    cs += y * w; ws += w; m1 += y; m2 += y * y;
  }
  cs /= ws; m1 /= 9.0; m2 /= 9.0;
  // the nearest surface among the neighbours
  ivec2 cc = ci; float dc = texelFetch(uDepth, ci, 0).r;
  for (int k = 0; k < 4; k++) {
    ivec2 q = clamp(ci + ivec2((k & 1) * 2 - 1, (k & 2) - 1), ivec2(0), hi); float d = texelFetch(uDepth, q, 0).r;
    if (d < dc) { dc = d; cc = q; }
  }
  vec4 mk = texelFetch(uMaskT, cc, 0), m0 = texelFetch(uMaskT, ci, 0);
  float drop = 0.0;   // rain and snow, shown as they fell this frame
  if (uDrops > 0.0) {
    vec2 g = ip - 0.5, fr = fract(g); ivec2 a = ivec2(floor(g));
    for (int k = 0; k < 4; k++) { ivec2 c = ivec2(k & 1, k >> 1); vec2 w = mix(1.0 - fr, fr, vec2(c)); drop += w.x * w.y * clamp(texelFetch(uMaskT, clamp(a + c, ivec2(0), hi), 0).r - 1.0, 0.0, 1.0); }
  }
  vec3 fresh = cs;
  mk.r = mk.r > 1.0 ? 0.0 : mk.r; m0.r = m0.r > 1.0 ? 0.0 : m0.r;
  float r = max(mk.r, m0.r);
  if (m0.a < -0.5 && m0.r > 0.4) mk = m0;   // (the weapon in hand: the depth may be from before it was drawn)
  vec2 sp = (vec2(cc) + 0.5) / size - uJit, vel;
  if (mk.a < -0.5) vel = mk.gb;
  else {
    vec4 w = uInvVp * vec4(sp * 2.0 - 1.0, dc * 2.0 - 1.0, 1.0); w.xyz /= w.w;
    if (mk.r > 0.3) for (int i = 0; i < uMovN; i++) {
      vec4 A = uMov[i * 2]; vec3 d = w.xyz - A.xyz;
      if (dot(d.xz, d.xz) > A.w * A.w || abs(d.y) > max(A.w, 1.3)) continue;
      vec4 B = uMov[i * 2 + 1]; float c = cos(B.w), s = sin(B.w);
      w.xyz = A.xyz + B.xyz + vec3(c * d.x + s * d.z, d.y, c * d.z - s * d.x);
      break;
    }
    vec4 q = uPrevVp * vec4(w.xyz, 1.0);
    vel = sp - (q.xy / q.w * 0.5 + 0.5);
  }
  vec2 pu = vUV - vel;
  // Catmull-Rom from five bilinear taps
  vec2 hs = uHistVp.zw * uHistVp.xy, hp = pu * hs, tc = floor(hp - 0.5) + 0.5, f = hp - tc, f2 = f * f, f3 = f2 * f;
  vec2 w0 = -0.5 * f3 + f2 - 0.5 * f, w1 = 1.5 * f3 - 2.5 * f2 + 1.0, w2 = -1.5 * f3 + 2.0 * f2 + 0.5 * f, w3 = 0.5 * f3 - 0.5 * f2;
  vec2 w12 = w1 + w2, t12 = (tc + w2 / w12) / hs, t0 = (tc - 1.0) / hs, t3 = (tc + 2.0) / hs;
  float a0 = w12.x * w0.y, a1 = w0.x * w12.y, a2 = w12.x * w12.y, a3 = w3.x * w12.y, a4 = w12.x * w3.y;
  vec4 hc = hist(t12);
  vec3 hy = (sq(hist(vec2(t12.x, t0.y)).rgb) * a0 + sq(hist(vec2(t0.x, t12.y)).rgb) * a1 + sq(hc.rgb) * a2 + sq(hist(vec2(t3.x, t12.y)).rgb) * a3 + sq(hist(vec2(t12.x, t3.y)).rgb) * a4) / (a0 + a1 + a2 + a3 + a4);
  // held to the neighbours' spread
  vec3 sd = sqrt(max(m2 - m1 * m1, 0.0)) * mix(1.25, 0.8, clamp(r, 0.0, 1.0)) + 2e-4, dv = hy - m1, u = abs(dv / sd);
  float over = max(u.x, max(u.y, u.z));
  if (over > 1.0) hy = m1 + dv / over;
  float b = uBlend * mix(1.0, exp(-2.6 * dot(off, off) * uUp * uUp), 0.75);
  b = max(b, r * 0.22);
  b = max(b, clamp(hc.a - r, 0.0, 1.0) * 0.8);   // (a mover was here, and has gone)
  if (any(lessThan(pu, vec2(0.0))) || any(greaterThan(pu, vec2(1.0))) || uBlend >= 1.0) b = 1.0;
  cs = mix(cs, m1, clamp((b - 0.3) * 1.2, 0.0, 0.7));   // (a pixel with no past to go by: its neighbours' mean rather than one raw sample)
  if (drop > 0.0) { cs = mix(cs, fresh, drop); b = max(b, drop * 0.9); }
  o = vec4(unsq(mix(hy, cs, b)), mk.r);
}`;

// ---------------- Half-resolution particles ----------------
// The soft puffs are drawn into a target of half the width and height (renderer.halfParticles): smoke right at the
// camera is a couple of hundred layers a pixel, and a quarter of the pixels is a quarter of that work. PART_DOWN_FS
// gives the half target its depth: the farthest of each 2x2 of the scene's (a copy, uDepth), so a puff in front of
// any of the four is drawn. PART_UP_FS lays the result over the scene: each full pixel takes the half texels round it
// bilinearly where their depths agree with its own, else the one whose depth is nearest its own (an edge: a near
// pole against smoke far behind keeps its outline instead of a smoky halo). Premultiplied colour and coverage, laid
// with ONE, ONE_MINUS_SRC_ALPHA, are the same as the puffs drawn one by one over the scene (over is associative), so
// the scene's alpha keeps its meaning (the open-sky mask).
export const PART_DOWN_FS = /* glsl */ `
precision highp float;
uniform highp sampler2D uDepth;
uniform ivec2 uMax;   // the full-size frame's last pixel (the targets are larger: a frame fills their lower-left part)
out vec4 outColor;
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy) * 2;
  float d = max(max(texelFetch(uDepth, min(p, uMax), 0).r, texelFetch(uDepth, min(p + ivec2(1, 0), uMax), 0).r),
                max(texelFetch(uDepth, min(p + ivec2(0, 1), uMax), 0).r, texelFetch(uDepth, min(p + ivec2(1, 1), uMax), 0).r));
  gl_FragDepth = d;
  outColor = vec4(0.0);
}`;
// ---------------- Ambient occlusion (renderer.drawAO) ----------------
// How much of the sky each point of the opaque scene can see, from the depth buffer alone, at half the render size:
// round each pixel's point in view space, N points on a disc in screen space a metre across in the world (fewer
// pixels the further off), each counting as cover by how far above the surface's own plane it lies (Alchemy's
// estimate, a falloff past the radius); the disc turned per pixel by interleaved gradient noise. Fades out past
// 60-140 m: far off it only darkened the haze. AO_APPLY_FS blurs it by depth and multiplies the scene's colour by it,
// before the sky, the water and the smoke (so none of those is darkened) and before the weapon in hand
export const AO_FS = /* glsl */ `
precision highp float;
uniform highp sampler2D uDepth;   // the scene's depth, full size (a frame fills its lower-left part)
uniform ivec2 uMax;               // the full-size frame's last pixel
uniform vec4 uProj;               // the projection: P[0], P[5], P[8], P[9]
uniform vec2 uZ;                  // P[10], P[14]: view z from depth
uniform float uPxR;               // pixels a metre spans at 1 m (P[5] x half the render height)
uniform float uRadius, uStrength;
// contact shadows: a short march toward the sun through the depth buffer (uContact: its length in m, 0 none)
uniform mat4 uView;
uniform vec3 uSunDir, uCamPos;
uniform highp sampler2DShadow uShadow;
uniform mat4 uShadowMat;
uniform float uContact, uSunK;
out vec4 outColor;
float viewZ(ivec2 p) { return -uZ.y / (texelFetch(uDepth, clamp(p, ivec2(0), uMax), 0).r * 2.0 - 1.0 + uZ.x); }
vec3 viewAt(ivec2 p) {
  p = clamp(p, ivec2(0), uMax);
  float d = texelFetch(uDepth, p, 0).r;
  vec2 ndc = (vec2(p) + 0.5) / vec2(uMax + 1) * 2.0 - 1.0;
  float z = -uZ.y / (d * 2.0 - 1.0 + uZ.x);
  return vec3((ndc.x + uProj.z) * -z / uProj.x, (ndc.y + uProj.w) * -z / uProj.y, z);
}
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy) * 2;
  float d = texelFetch(uDepth, clamp(p, ivec2(0), uMax), 0).r;
  if (d >= 0.99999 || d < ${VM_DEPTH}) { outColor = vec4(1.0, d < 0.5 ? 0.0 : 1e5, 1.0, 1.0); return; }   // (the sky; the weapon in hand)
  vec3 P = viewAt(p);
  // the surface's normal from its neighbours, each way the nearer one (a silhouette's far side would bend it)
  vec3 r = viewAt(p + ivec2(2, 0)) - P, l = P - viewAt(p - ivec2(2, 0));
  vec3 u = viewAt(p + ivec2(0, 2)) - P, dn = P - viewAt(p - ivec2(0, 2));
  // (at the picture's edge the one that's in it: past it a pixel met itself, no way at all, and the normal was noise)
  vec3 dx = p.x < 2 || p.x + 2 <= uMax.x && abs(r.z) < abs(l.z) ? r : l, dy = p.y < 2 || p.y + 2 <= uMax.y && abs(u.z) < abs(dn.z) ? u : dn;
  vec3 n = normalize(cross(dx, dy));
  if (dot(n, P) > 0.0) n = -n;
  float dist = -P.z, fade = 1.0 - smoothstep(60.0, 140.0, dist);
  float rp = uRadius * uPxR / dist;   // the disc's radius in full-size pixels
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  // contact shadow: lit by the sun (the shadow map's one tap, its own filter), facing it, near enough to matter, then
  // 10 steps along the sun's way: a step behind the depth buffer's surface by less than a thickness is in shadow
  float contact = 1.0;
  vec3 sv = mat3(uView) * uSunDir;
  float ndl = dot(n, sv), cf = (1.0 - smoothstep(25.0, 50.0, dist)) * uSunK * smoothstep(0.0, 0.25, ndl);
  if (uContact > 0.0 && cf > 0.01) {
    vec3 wp = uCamPos + P * mat3(uView), wn = n * mat3(uView);
    vec4 sc = uShadowMat * vec4(wp + wn * 0.12, 1.0);
    float lit = (sc.x > 0.0 && sc.x < 1.0 && sc.y > 0.0 && sc.y < 1.0 && sc.z < 1.0) ? textureLod(uShadow, vec3(sc.xy, sc.z - 0.0006), 0.0) : 1.0;
    cf *= lit;
    if (cf > 0.01) {
      float bias = 0.015 + 0.0015 * dist, thick = 0.35 + 0.01 * dist, hit = 0.0;
      vec3 o = P + n * bias;
      for (int i = 0; i < 10; i++) {
        vec3 q = o + sv * (uContact * (float(i) + noise) / 10.0);
        if (q.z > -0.1) break;
        vec2 ndc = vec2((uProj.x * q.x + uProj.z * q.z) / -q.z, (uProj.y * q.y + uProj.w * q.z) / -q.z);
        ivec2 pq = ivec2((ndc * 0.5 + 0.5) * vec2(uMax + 1));
        if (any(lessThan(pq, ivec2(0))) || any(greaterThan(pq, uMax))) break;
        float dz = viewZ(pq) - q.z;   // > 0: the surface there is nearer the camera than the step
        if (dz > bias && dz < thick) { hit = 1.0 - float(i) / 10.0 * 0.5; break; }
      }
      contact = 1.0 - 0.55 * hit * cf;
    }
  }
  if (fade <= 0.0 || rp < 1.5) { outColor = vec4(1.0, dist, contact, 1.0); return; }
  rp = min(rp, 110.0);
  float occ = 0.0, R2 = uRadius * uRadius;
  const int N = 12;
  for (int i = 0; i < N; i++) {
    float t = (float(i) + noise) / float(N);
    float a = (float(i) + noise) * 2.39996323;   // the golden angle
    vec2 o = vec2(cos(a), sin(a)) * rp * sqrt(t);
    vec3 v = viewAt(p + ivec2(o)) - P;
    float vv = dot(v, v), vn = dot(v, n);
    occ += max(0.0, vn * inversesqrt(vv + 1e-4) - 0.12) * max(0.0, 1.0 - vv / R2);
  }
  float ao = clamp(1.0 - uStrength * occ / float(N), 0.0, 1.0);
  outColor = vec4(mix(1.0, ao, fade), dist, contact, 1.0);   // (its distance beside it, for the blur)
}`;
// the occlusion over the scene: each full-size pixel takes a 4 x 4 block of the half-size estimate round it, each
// weighed by how near its distance (kept beside it, AO_FS's g) is to its own (no darkening bleeding across a
// silhouette), and is multiplied by it. (Reading the full-size depth for each tap cost twice as much)
export const AO_APPLY_FS = /* glsl */ `
precision highp float;
uniform highp sampler2D uDepth;
uniform highp sampler2D uAO;
uniform ivec2 uHalfMax;
uniform vec2 uNearFar;
out vec4 outColor;
float lin(float d) { float n = uNearFar.x, f = uNearFar.y; return n * f / (f - d * (f - n)); }
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  float z = lin(texelFetch(uDepth, p, 0).r), k = 1.0 / (0.03 * z + 0.02);
  ivec2 h = p / 2 - 1;
  float sum = 0.0, wsum = 0.0;
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
    vec3 a = texelFetch(uAO, clamp(h + ivec2(i, j), ivec2(0), uHalfMax), 0).rgb;
    float w = exp(-abs(a.g - z) * k);
    sum += a.r * a.b * w; wsum += w;   // (the occlusion times the contact shadow)
  }
  float ao = wsum > 1e-4 ? sum / wsum : 1.0;
  outColor = vec4(vec3(ao), 1.0);
}`;
// ---------------- Sun beams (renderer.drawBeams; beams.js) ----------------
// The sunlight scattered by the air between the eye and what each pixel shows: uSteps points along the way there (at
// most uReach m of it, closer together near the eye), each lit or not by the shadow map, a house's dusty air counted
// for more than the open's (the daylight maps' index says whose room a point is in: ROOM_GLSL). At a half or a quarter
// of the render size, each pixel of a 4 x 4 block starting its steps a sixteenth further on, which BEAMS_APPLY_FS's
// 4 x 4 blur puts together. r: how much is scattered this way, g: the pixel's distance, for the blur.
export const BEAMS_FS = /* glsl */ `
precision highp usampler2D;
uniform highp sampler2D uDepth;   // the scene's depth, full size (a frame fills its lower-left part)
uniform ivec2 uMax;               // the full-size frame's last pixel
uniform int uDiv, uSteps;         // full-size pixels a side to a pixel here; steps
uniform vec4 uProj;               // the projection: P[0], P[5], P[8], P[9]
uniform vec2 uZ;                  // P[10], P[14]: view z from depth
uniform mat4 uView;
uniform vec3 uSunDir, uCamPos;
uniform highp sampler2DShadow uShadow;
uniform mat4 uShadowMat;
uniform vec2 uAir;                // what a metre scatters: the open air, a house's
uniform float uReach;
uniform highp usampler2D uRoomIx;
uniform highp sampler2D uRoomTx;
uniform vec4 uRoomO;
out vec4 outColor;
float indoors(vec3 q){   // 1 inside a house (roomLight's test, its walls' inner faces the edge)
  ivec2 ic = ivec2(floor((q.xz + uRoomO.x) * uRoomO.y));
  if (uRoomO.w <= 0.0 || ic.x < 0 || ic.y < 0 || float(ic.x) >= uRoomO.x * 2.0 * uRoomO.y || float(ic.y) >= uRoomO.x * 2.0 * uRoomO.y) return 0.0;
  int id = int(texelFetch(uRoomIx, ic, 0).r);
  if (id == 0) return 0.0;
  int k = (id - 1) * 4; ivec2 at = ivec2(k & 255, k >> 8);
  vec4 A = texelFetch(uRoomTx, at, 0), B = texelFetch(uRoomTx, at + ivec2(1, 0), 0), C = texelFetch(uRoomTx, at + ivec2(2, 0), 0);
  vec2 d = vec2((q.x - A.x) - A.y, (q.z - A.z) - A.w), e = abs(vec2(B.x * d.x + B.y * d.y, B.x * d.y - B.y * d.x)) - B.zw;
  float h = (q.y - C.x) - C.y;
  return max(e.x, e.y) < 0.1 && h > -0.2 && h < C.z * 3.2 ? 1.0 : 0.0;
}
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy), p = min(c * uDiv, uMax);
  float d = texelFetch(uDepth, p, 0).r;
  vec2 ndc = (vec2(p) + 0.5) / vec2(uMax + 1) * 2.0 - 1.0;
  float z = -uZ.y / (d * 2.0 - 1.0 + uZ.x);
  if (d >= 0.99999) z = -1000.0;
  vec3 V = vec3((ndc.x + uProj.z) * -z / uProj.x, (ndc.y + uProj.w) * -z / uProj.y, z);
  float dist = length(V), D = min(dist, uReach);
  vec3 dir = (V / dist) * mat3(uView);
  // an ordered 4 x 4 pattern: every block of 16 pixels has each sixteenth of a step once
  int x = c.x, y = c.y, xy = x ^ y;
  float n = (float(((xy & 1) << 3) | ((y & 1) << 2) | (xy & 2) | ((y >> 1) & 1)) + 0.5) / 16.0;
  // forward scattering: brighter looking toward the sun; dust in a room shows from the side too
  float g = dot(dir, uSunDir), hg = 0.75 / pow(1.25 - g, 1.5);
  vec2 air = uAir * vec2(hg, 0.55 + 0.25 * hg);
  float sum = 0.0, N = float(uSteps);
  for (int i = 0; i < 16; i++) {
    if (i >= uSteps) break;
    float u = (float(i) + n) / N;
    vec3 q = uCamPos + dir * (D * u * (0.4 + 0.6 * u));
    float w = uAir.y > 0.0 ? mix(air.x, air.y, indoors(q)) : air.x;
    if (w <= 0.0) continue;   // (at a clear noon only a house's air counts, and most of the way isn't in one)
    vec4 sc = uShadowMat * vec4(q, 1.0);
    if (sc.x <= 0.0 || sc.x >= 1.0 || sc.y <= 0.0 || sc.y >= 1.0 || sc.z >= 1.0) continue;   // (past the shadow map: nothing known, nothing added)
    float lit = textureLod(uShadow, sc.xyz, 0.0);
    if (lit <= 0.0) continue;
    sum += lit * (0.4 + 1.2 * u) * w;
  }
  outColor = vec4(vec3(sum * D / N), dist);
}`;
// The cones of light in the air at night, under a street lamp and ahead of a flashlight, a headlamp or a searchlight
// (renderer.marchCones; beams.js picks them): one lamp a draw, over its own part of the screen, added into the target
// the sun beams use by day. The pixel's way is cut to the stretch inside the lamp's cone (and to its reach, and at what
// the pixel shows), and the light scattered along it summed with the samples laid evenly by angle as seen from the
// lamp, which is even in what an inverse square light gives: few of them do.
export const CONE_FS = /* glsl */ `
uniform highp sampler2D uDepth;
uniform ivec2 uMax;
uniform int uDiv, uSteps;
uniform vec4 uProj;
uniform vec2 uZ;
uniform mat4 uView;
uniform vec3 uCamPos;
uniform vec4 uPos;                // the lamp, and its reach
uniform vec4 uDir;                // the way it shines, and the cosine of the cone's edge
uniform vec3 uShape;              // how much of the cosine its edge is soft over; m from the lamp its air is dark to, and lit whole from
uniform vec3 uCol;                // its light times what a metre of the air scatters
uniform vec4 uOcc[2];             // the buildings that block it (footprintBlocks), and their tops
uniform vec2 uOccTop;
out vec4 outColor;
${FOOTPRINT_GLSL}
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy), p = min(c * uDiv, uMax);
  float dp = texelFetch(uDepth, p, 0).r;
  vec2 ndc = (vec2(p) + 0.5) / vec2(uMax + 1) * 2.0 - 1.0;
  float z = -uZ.y / (dp * 2.0 - 1.0 + uZ.x);
  if (dp >= 0.99999) z = -1000.0;
  vec3 V = vec3((ndc.x + uProj.z) * -z / uProj.x, (ndc.y + uProj.w) * -z / uProj.y, z);
  float dist = length(V);
  vec3 dir = (V / dist) * mat3(uView), v = uCamPos - uPos.xyz;
  int x = c.x, y = c.y, xy = x ^ y;
  float n = (float(((xy & 1) << 3) | ((y & 1) << 2) | (xy & 2) | ((y >> 1) & 1)) + 0.5) / 16.0;
  // the stretch inside the cone: (D.(v + t d))^2 = cos^2 |v + t d|^2, on the side the lamp shines
  float dd = dot(dir, uDir.xyz), dv = dot(v, uDir.xyz), tc = -dot(dir, v), vv = dot(v, v), c2 = uDir.w * uDir.w;
  float a = dd * dd - c2, b = dd * dv + c2 * tc, e = dv * dv - c2 * vv;
  a = abs(a) < 1e-4 ? 1e-4 : a;
  float q = b * b - a * e, h2 = max(vv - tc * tc, 0.0), reach = uPos.w;
  float s = sqrt(max(q, 0.0)), r0 = (-b - s) / a, r1 = (-b + s) / a, lo = min(r0, r1), hi = max(r0, r1);
  bool on = q > 0.0 && h2 < reach * reach;
  if (a > 0.0) { if (dd > 0.0) { lo = hi; hi = 1e4; } else { hi = lo; lo = -1e4; } }   // (looking along the cone: in it all the way past the one root)
  else on = on && dv + 0.5 * (lo + hi) * dd > 0.0;                                        // (through the cone or through its mirror image behind the lamp)
  float half_ = sqrt(max(reach * reach - h2, 0.0));
  float t0 = max(max(lo, tc - half_), 0.0), t1 = min(min(hi, tc + half_), dist);
  float sum = 0.0;
  if (on && t1 > t0) {
    float H = sqrt(h2 + 0.08), a0 = atan((t0 - tc) / H), a1 = atan((t1 - tc) / H), N = float(uSteps);   // (a lamp is a lantern, not a point: 0.28 m)
    for (int i = 0; i < 8; i++) {
      if (i >= uSteps) break;
      float w = H * tan(mix(a0, a1, (float(i) + n) / N)), d2 = w * w + h2, d = sqrt(d2) + 1e-4;
      vec3 P = uCamPos + dir * (tc + w);
      float k = smoothstep(uDir.w, uDir.w + uShape.x, dot(P - uPos.xyz, uDir.xyz) / d), r = 1.0 - d2 / (reach * reach);
      // forward scattering: brighter looking into the lamp than along with it (so a flashlight's holder sees least of it)
      float g = 1.09 + 0.6 * w / d;
      k *= r * r * smoothstep(uShape.y, uShape.z, d) * 0.91 / (g * sqrt(g));
      sum += k * footprintBlocks(uPos.xyz, P, uOcc[0], uOccTop.x) * footprintBlocks(uPos.xyz, P, uOcc[1], uOccTop.y);
    }
    sum *= (a1 - a0) / (H * N);
  }
  outColor = vec4(uCol * sum, dist);
}`;
// the beams (or the night's cones) added to the scene: the 4 x 4 of them round each pixel, weighed by distance as the
// occlusion's blur is; never more than uCap of the sun's colour, or of white (beams.js: they mustn't hide anyone)
export const BEAMS_APPLY_FS = /* glsl */ `
precision highp float;
uniform highp sampler2D uDepth;
uniform highp sampler2D uBeams;
uniform ivec2 uMaxB;
uniform int uDiv;
uniform vec2 uNearFar;
uniform vec3 uCol;
uniform float uCap;
out vec4 outColor;
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  float d = texelFetch(uDepth, p, 0).r, n = uNearFar.x, f = uNearFar.y;
  float z = d >= 0.99999 ? 1000.0 : n * f / (f - d * (f - n)), k = 1.0 / (0.12 * z + 0.05);
  ivec2 h = (p + uDiv / 2) / uDiv - 2;
  vec3 sum = vec3(0.0); float w = 1e-4;
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
    vec4 b = texelFetch(uBeams, clamp(h + ivec2(i, j), ivec2(0), uMaxB), 0);
    float t = exp(-abs(b.a - z) * k) + 1e-3;
    sum += b.rgb * t; w += t;
  }
  outColor = vec4(uCol * uCap * (1.0 - exp(-sum / (w * uCap))), 0.0);
}`;
// The deploy screen's soldier (renderer.drawPortrait): drawn at twice the size into a target of its own under a studio
// light, laid over the canvas here - each pixel the average of its 2 x 2 (one bilinear tap at their middle: edges
// anti-aliased, coverage in alpha), toned as the composite tones the scene (exposure, ACES, the gritty grade's
// drained colour) and laid premultiplied
// The picture's tone curve and contrast, the composite's and the portrait's.
const TONE_GLSL = `
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
// Taken channel by channel alone the curve turns bright colours: a fire's red runs out first, its green catches up, and
// orange (hue 18) came out yellow (51), a sunset cloud too. So most of it is taken by the brightest channel, the colour
// kept, easing to white the brighter it is; a grey comes out the same either way
vec3 toneMap(vec3 x){
  vec3 t = aces(x);
  float p = max(x.r, max(x.g, x.b)), tp = aces(vec3(p)).r;
  vec3 h = mix(x / max(p, 1e-4) * tp, vec3(tp), p / (p + 7.0));
  return mix(t, h, 0.7);
}
// Contrast about mid-grey (18% of the light, 117 of 255 on screen), k.x of it in the darks easing to k.y in the lights:
// black, mid-grey and white stay where they are. (Laid on the light itself, as it was, its middle was 186 of 255: it
// darkened nearly the whole picture.) The darks get the less, so whoever stands in the shade shows as before
vec3 contrast(vec3 c, vec2 k){ vec3 g = sqrt(clamp(c, 0.0, 1.0)); g += mix(vec3(k.x), vec3(k.y), g) * g * (1.0 - g) * (g - 0.424); return g * g; }
`;
export const PORTRAIT_FS = /* glsl */ `
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uScale;   // the frame's share of the target
uniform float uExposure;
uniform highp sampler2D uDepth;   // its depth: the depth of field
uniform vec4 uDof;     // x on (0 / 1), y the focus (m), zw the camera's near and far
uniform vec2 uTexel;   // 1 / the target's size
uniform float uAspect;
out vec4 o;
${TONE_GLSL}// the blur's radius (in the frame's heights) at a point: a thin lens focused at uDof.y; the empty backdrop counts as
// in focus (it's painted below, not blurred)
float pcoc(vec2 u){
  float d = textureLod(uDepth, u * uScale, 0.0).r;
  if (d >= 0.99999) return 0.0;
  float n = uDof.z, f = uDof.w, z = 2.0 * n * f / (f + n - (d * 2.0 - 1.0) * (f - n));
  return clamp(abs(z - uDof.y) / z * 0.08 - 0.006, 0.0, 0.01);   // (the body, within ~0.35 m of the focus, sharp)
}
void main(){
  vec4 c = texture(uTex, vUV * uScale);
  if (uDof.x > 0.0) {
    float r = pcoc(vUV);
    // a pixel next to a soft one gathers from it too, so a blurred edge spreads past the figure's outline
    float rn = max(r, max(pcoc(vUV + vec2(0.006 / uAspect, 0.0)), pcoc(vUV - vec2(0.006 / uAspect, 0.0))));
    if (rn > uTexel.y * 1.5) {
      vec4 acc = c; float ws = 1.0;
      for (int i = 0; i < 16; i++) {
        float fi = float(i), a = fi * 2.39996, rr = sqrt((fi + 0.5) / 16.0) * rn;
        vec2 q = vUV + vec2(cos(a) / uAspect, sin(a)) * rr;
        float w = smoothstep(rr * 0.4, rr, max(pcoc(q), r));
        acc += texture(uTex, clamp(q, 0.0, 1.0) * uScale) * w; ws += w;
      }
      c = acc / ws;
    }
  }
  // the backdrop: the panel's near-black, a little lighter behind him, and a soft pool of light on the floor at his feet
  vec2 q = vUV - vec2(0.5, 0.55);
  vec3 bg = mix(vec3(0.035, 0.04, 0.038), vec3(0.085, 0.092, 0.086), exp(-dot(q * vec2(2.2, 1.1), q * vec2(2.2, 1.1)) * 3.0));
  vec2 f = (vUV - vec2(0.5, 0.075)) * vec2(2.6, 9.0);
  bg += vec3(0.05, 0.05, 0.045) * exp(-dot(f, f));
  vec3 col = bg;
  if (c.a > 0.002) {
    vec3 s = toneMap(max(c.rgb / c.a, 0.0) * uExposure);
    float l = dot(s, vec3(0.3, 0.55, 0.15));
    s = max(mix(vec3(l), s, 0.8), 0.0);
    s = contrast(s, vec2(0.7, 1.8));
    col = mix(bg, pow(s, vec3(1.0 / 2.2)), c.a);
  }
  o = vec4(col, 1.0);
}`;
export const PART_UP_FS = /* glsl */ `
precision highp float;
uniform highp sampler2D uDepth;      // the scene's depth, full size
uniform highp sampler2D uHalfDepth;  // the half target's (PART_DOWN_FS)
uniform sampler2D uPart;             // the puffs, premultiplied, half size
uniform ivec2 uHalfMax;
uniform vec2 uNearFar;
layout(location=0) out vec4 outColor;
layout(location=1) out vec4 oMask;   // TAA's mask (renderer.maskTex; its layout: TAA_FS): uMask x reactive, y 1 held to the camera; drawn only where the pass turns it on
uniform vec2 uMask;
float lin(float d) { float n = uNearFar.x, f = uNearFar.y; return n * f / (f - d * (f - n)); }
void main(){
  float z = lin(texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r);
  vec2 hp = gl_FragCoord.xy * 0.5 - 0.5;
  ivec2 b = ivec2(floor(hp)); vec2 f = hp - floor(hp);
  ivec2 q0 = clamp(b, ivec2(0), uHalfMax), q1 = clamp(b + ivec2(1, 0), ivec2(0), uHalfMax),
        q2 = clamp(b + ivec2(0, 1), ivec2(0), uHalfMax), q3 = clamp(b + ivec2(1, 1), ivec2(0), uHalfMax);
  vec4 d = vec4(lin(texelFetch(uHalfDepth, q0, 0).r), lin(texelFetch(uHalfDepth, q1, 0).r),
                lin(texelFetch(uHalfDepth, q2, 0).r), lin(texelFetch(uHalfDepth, q3, 0).r));
  vec4 e = abs(d - z);
  vec4 c0 = texelFetch(uPart, q0, 0), c1 = texelFetch(uPart, q1, 0), c2 = texelFetch(uPart, q2, 0), c3 = texelFetch(uPart, q3, 0);
  vec4 c;
  if (max(max(e.x, e.y), max(e.z, e.w)) < 0.05 * z + 0.05) c = mix(mix(c0, c1, f.x), mix(c2, c3, f.x), f.y);
  else {
    c = c0; float m = e.x;
    if (e.y < m) { m = e.y; c = c1; }
    if (e.z < m) { m = e.z; c = c2; }
    if (e.w < m) { c = c3; }
  }
  outColor = c;
  oMask = vec4(uMask.x * c.a, 0.0, 0.0, c.a);
}`;

// ---------------- Ground FX splats (tracks, scorch, churn) ----------------
export const SPLAT_VS = /* glsl */ `
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 iRect;   // x, z, half width, half length (meters)
layout(location=2) in vec4 iValue;  // r, g, b, angle
uniform float uMapSize;
out vec2 vUV; out vec3 vVal;
void main(){
  float a = iValue.w, c = cos(a), s = sin(a);
  vec2 q = aCorner * iRect.zw;
  vec2 p = iRect.xy + vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  vec2 ndc = p / (uMapSize * 0.5);
  vUV = aCorner; vVal = iValue.rgb;
  gl_Position = vec4(ndc, 0.0, 1.0);
}`;

export const SPLAT_FS = /* glsl */ `
in vec2 vUV; in vec3 vVal;
out vec4 o;
float h(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main(){
  float m = smoothstep(1.0, 0.55, max(abs(vUV.x), abs(vUV.y) * 0.98));
  if (vVal.g > 0.0 || vVal.b > 0.0) m = smoothstep(1.0, 0.3, length(vUV) + (h(floor(gl_FragCoord.xy * 0.5)) - 0.5) * 0.25);
  // tread pattern
  if (vVal.r > 0.0 && vVal.g == 0.0) m *= 0.75 + 0.25 * step(0.5, fract(vUV.y * 6.0));
  if (vVal.r > 1.0) { m = smoothstep(1.0, 0.94, max(abs(vUV.x), abs(vUV.y))); o = vec4((vVal.r - 1.0) * m, 0.0, 0.0, 1.0); return; }   // a floor's footprint, full to its edge
  o = vec4(vVal * m, 1.0);
}`;

// ---------------- Leaf atlas generator (runs once at startup) ----------------
// The atlas: 4 tiles a row, the broadleaf sprays in row 0 (leafspray.js: twigs, stalks and leaves drawn as quads by
// LEAFGEN_VS / LEAFGEN_FS) and the needle sprays in row 1 (NEEDLEGEN_FS over that half). Channels: r tint, g shade (the
// leaf's own light and dark: midrib, veins, the fold, its edge; 0.55 even), b wood (twig, times the coverage) and a the
// coverage. Both rows lay their colour over a neutral clear (0.5, 0.55, 0) by their coverage, so the mips stay even.
export const LEAFGEN_VS = /* glsl */ `
layout(location=0) in vec2 aCorner;   // the quad's corner, -1..1
layout(location=1) in vec4 iSeg;      // from x y, to x y: in the tile's uv
layout(location=2) in vec4 iShape;    // a twig's radius at each end | a leaf's half width (share of its length) and bend; kind; species
layout(location=3) in vec4 iTile;     // column, row, tint, seed
uniform float uTexel;                 // one texel, in a tile's uv
out vec2 vLocal; out vec2 vTileUV; flat out vec4 vShape; flat out vec3 vInfo;
void main(){
  vec2 p0 = iSeg.xy, d = iSeg.zw - p0;
  float L = max(length(d), 1e-5);
  vec2 f = d / L, n = vec2(-f.y, f.x);
  bool leaf = iShape.z > 1.5;
  float hw = leaf ? (iShape.x + abs(iShape.y)) * L : max(iShape.x, iShape.y), pad = 2.0 * uTexel;
  float a0 = leaf ? 0.0 : -hw, a1 = leaf ? L : L + hw;
  float s = mix(a0 - pad, a1 + pad, aCorner.x * 0.5 + 0.5), t = aCorner.y * (hw + pad);
  vec2 uv = p0 + f * s + n * t;
  vLocal = vec2(s, t); vTileUV = uv; vShape = iShape; vInfo = vec3(L, iTile.zw);
  gl_Position = vec4((iTile.xy + uv) / vec2(4.0, 2.0) * 2.0 - 1.0, 0.0, 1.0);
}`;

export const LEAFGEN_FS = /* glsl */ `
in vec2 vLocal; in vec2 vTileUV; flat in vec4 vShape; flat in vec3 vInfo;
uniform float uTexel;
out vec4 o;
// the leaf's half width at s (0 its foot, 1 its tip) as a share of the widest: s^a (1 - s)^b, widest at a / (a + b)
float outline(float s, float a, float b){
  float m = pow(a / (a + b), a) * pow(b / (a + b), b);
  return pow(max(s, 0.0), a) * pow(max(1.0 - s, 0.0), b) / m;
}
// teeth pointing to the tip: the edge eases out to each tooth's point and drops back behind it
float teeth(float s, float n, float depth){ return 1.0 - depth * (1.0 - fract(s * n)) * smoothstep(0.08, 0.3, s) * smoothstep(1.0, 0.85, s); }
float leafWidth(float s, float sp){
  if (sp < 0.5) return outline(s, 0.55, 0.9) * teeth(s, 15.0, 0.09);                                   // ovate, drawn-out tip
  if (sp < 1.5) {                                                                                     // oak: obovate, lobed
    float lobe = pow(abs(sin(3.14159 * (s * 4.2 + 0.1))), 0.55);
    return outline(s, 0.9, 0.55) * mix(1.0, 0.5 + 0.5 * lobe, smoothstep(0.1, 0.25, s) * smoothstep(1.0, 0.82, s));
  }
  if (sp < 2.5) return outline(s, 0.32, 1.0) * teeth(s, 9.0, 0.11) * teeth(s * 2.0, 9.0, 0.05);       // birch: triangular, doubly toothed
  return outline(s, 0.6, 0.55);                                                                       // acacia leaflet: oblong
}
void main(){
  if (any(lessThan(vTileUV, vec2(0.003))) || any(greaterThan(vTileUV, vec2(0.997)))) discard;   // (nothing into the next tile)
  float L = vInfo.x, s = vLocal.x, t = vLocal.y;
  if (vShape.z < 1.5) {
    // a twig (or a leaf's stalk): a round-ended stroke tapering from one radius to the other, shaded round
    float u = clamp(s / L, 0.0, 1.0), r = max(mix(vShape.x, vShape.y, u), 0.6 * uTexel);
    float dist = length(vec2(s - u * L, t));
    float cov = clamp(0.5 + (r - dist) / uTexel, 0.0, 1.0);
    if (cov <= 0.0) discard;
    float round_ = sqrt(max(0.0, 1.0 - (t / r) * (t / r)));
    o = vec4(0.5, 0.3 + 0.35 * round_ + 0.08 * sign(t), vShape.z < 0.5 ? 1.0 : 0.3, cov);
    return;
  }
  float sp = vShape.w, u = s / L, w = t / L - vShape.y * u * u;   // (the midrib bends: w across it)
  float hw = vShape.x * leafWidth(u, sp), aw = abs(w);
  float d = max((aw - hw) * L, max(-s, s - L));                    // (outside the outline, in the tile's uv)
  float cov = clamp(0.5 - d / uTexel, 0.0, 1.0);
  if (cov <= 0.0) discard;
  float e = aw / max(hw, 1e-4), seed = vInfo.z;
  float shade = 0.55;
  shade += 0.16 * (1.0 - smoothstep(0.012, 0.03, aw)) * smoothstep(1.0, 0.55, u) * step(sp, 2.5);   // the midrib (pale)
  shade += 0.06 * (1.0 - smoothstep(0.03, 0.06, abs(fract((u - aw * 0.95) * 7.0 + seed) - 0.5))) * (1.0 - e) * step(sp, 2.5);   // the veins
  shade += 0.07 * sign(w) * (seed < 0.5 ? 1.0 : -1.0);              // folded along the midrib: one half to the light
  shade -= 0.14 * smoothstep(0.55, 1.0, e);                          // darker toward the edge, cupped
  shade -= 0.1 * (1.0 - smoothstep(0.0, 0.25, u));                   // and at the foot
  float tint = clamp(vInfo.y + (u - 0.5) * 0.12, 0.0, 1.0);
  o = vec4(tint, clamp(shade, 0.0, 1.0), 0.0, cov);
}`;

// conifer branch: dense needle tufts on a tapering, ragged spray (uv.y runs trunk -> tip); drawn over the atlas's
// second row (its viewport), the twig as wood
export const NEEDLEGEN_FS = /* glsl */ `
${NOISE}
in vec2 vUV;
out vec4 o;
float uSeedV;
float needleMask(vec2 uv, out float tint, out float twig){
  float y = uv.y, x = uv.x - 0.5;
  float hw = 0.46 * (1.0 - y * 0.55) * smoothstep(0.0, 0.12, y);
  hw += (vnoise(vec2(y * 9.0, uSeedV * 7.0)) - 0.5) * 0.14;
  float card = 1.0 - smoothstep(hw - 0.06, hw, abs(x));
  card *= smoothstep(1.0, 0.86, y);
  vec2 g = vec2(uv.x * 8.0, uv.y * 12.0);
  vec2 id = floor(g);
  float best = 0.0; tint = 0.0;
  for (int yy = -1; yy <= 1; yy++) for (int xx = -1; xx <= 1; xx++) {
    vec2 cid = id + vec2(xx, yy);
    vec2 r = hash22(cid + uSeedV * 17.0);
    vec2 q = g - cid - r;
    float a = (r.x - 0.5) * 1.4 + sign(x) * 0.5;
    q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q;
    float d = (q.x * q.x) / 0.075 + (q.y * q.y) / 0.7;
    float n = 1.0 - smoothstep(0.55, 0.8, d);
    if (n > best) { best = n; tint = r.y; }
  }
  twig = (1.0 - smoothstep(0.012, 0.03, abs(x))) * card;
  float m = max(best, twig / max(card, 1e-4)) * card;
  twig = max(twig - best * card, 0.0);
  return m;
}
void main(){
  vec2 g = vUV * vec2(4.0, 1.0);
  vec2 tile = floor(g); vec2 uv = fract(g);
  uSeedV = 0.13 + tile.x * 0.21;
  float tint = 0.0, twig = 0.0;
  float m = needleMask(uv, tint, twig);
  o = vec4(mix(0.5, tint, m), 0.55, twig, m);
}`;

// ---------------- Ground detail generator (runs once): tileable soil, grit, stones, cracks ----------------
// output: rg = surface normal xz (0.5 = flat), b = albedo tone, a = stone mask
export const GROUNDGEN_FS = /* glsl */ `
${NOISE}
in vec2 vUV;
out vec4 o;
float hp(vec2 p, float P){ return hash12(mod(p, P)); }
float pn(vec2 p, float P){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hp(i, P), hp(i + vec2(1, 0), P), u.x), mix(hp(i + vec2(0, 1), P), hp(i + vec2(1, 1), P), u.x), u.y); }
float pfbm(vec2 p, float P){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a * pn(p, P); p *= 2.; P *= 2.; a *= .5; } return s / .97; }
// periodic scattered stones, gathered in patches, each its own size (r0 .. r0 + r1 of a cell) and shade: returns the height
// bump, writes the mask and the stone's shade (0..1)
float stones(vec2 p, float P, float density, float r0, float r1, out float mask, out float shade){
  vec2 i = floor(p), f = fract(p); float best = 0.; mask = 0.; shade = 0.5;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = i + vec2(x, y), cm = mod(c, P);
    vec2 r = hash22(cm + 3.1);
    if (hash12(cm + 9.7) > density * smoothstep(0.3, 0.7, pn(cm / P * 3. + 0.5, 3.))) continue;
    float rad = r0 + r1 * r.x * r.x;   // (mostly small ones)
    vec2 d = (f - vec2(x, y) - (0.25 + 0.5 * r)) / rad;
    float a = r.y * 6.28; d = mat2(cos(a), -sin(a), sin(a), cos(a)) * d * vec2(1.0, 1.3);
    float q = 1. - dot(d, d);
    if (q > best) { best = q; shade = hash12(cm + 21.3); }
  }
  mask = smoothstep(0.0, 0.3, best);
  return sqrt(max(best, 0.));
}
float heightAt(vec2 uv, out float stoneMask, out float tone){
  float sm1, sm2, sh1, sh2;
  float clods = pfbm(uv * 8., 8.);
  float grit = pn(uv * 96., 96.) * 0.5 + pn(uv * 192., 192.) * 0.5;
  vec2 rag = vec2(pn(uv * 54., 54.), pn(uv * 54. + 0.5, 54.)) - 0.5;   // (their outlines broken: no perfect ovals)
  float big = stones(uv * 9. + rag * 0.16, 9., 0.3, 0.09, 0.2, sm1, sh1);
  float small = stones(uv * 30. + rag * 0.3, 30., 0.75, 0.12, 0.26, sm2, sh2);
  float crack = 1. - smoothstep(0.0, 0.035, abs(pfbm(uv * 5. + 3.7, 5.) - 0.5));
  crack *= smoothstep(0.45, 0.65, pn(uv * 7. + 1.3, 7.));   // (in stretches: whole, they closed into rings)
  stoneMask = max(sm1, sm2 * 0.85);
  tone = 0.5 + (clods - 0.5) * 0.8 + (grit - 0.5) * 0.5 - crack * 0.3;
  tone = mix(tone, 0.32 + 0.4 * (sm1 > sm2 * 0.85 ? sh1 : sh2) + (pn(uv * 60., 60.) - 0.5) * 0.25, stoneMask);
  return clods * 0.35 + grit * 0.13 + big * 0.4 + small * 0.25 - crack * 0.08;
}
// the height in two channels (16 bits), the tone and the stones; then what's drawn with, the normals taken from the height's own texels
// (it repeats: the next one past the edge is the first). In one step the height was worked out three times over, and that was
// a second of Direct3D's compiler for a picture made once
void main(){
  float sm, tone, h = heightAt(vUV, sm, tone);
  h = clamp((h + 0.1) / 1.4, 0., 1.) * 255.0;
  o = vec4(floor(h) / 255.0, fract(h), clamp(tone, 0., 1.), sm);
}`;
export const GROUNDNORMAL_FS = /* glsl */ `
uniform sampler2D uGen;
out vec4 o;
float hAt(ivec2 q){ vec2 h = texelFetch(uGen, q & (textureSize(uGen, 0) - 1), 0).rg; return (h.x + h.y / 255.0) * 1.4; }
void main(){
  ivec2 q = ivec2(gl_FragCoord.xy); float h0 = hAt(q);
  vec3 n = normalize(vec3((h0 - hAt(q + ivec2(1, 0))) * 22.0, 1.0, (h0 - hAt(q + ivec2(0, 1))) * 22.0));
  o = vec4(n.x * 0.5 + 0.5, n.z * 0.5 + 0.5, texelFetch(uGen, q, 0).ba);
}`;

// ---------------- Capture-point flags: wind-driven cloth ----------------
// The cloth is a fine grid displaced in the vertex shader: travelling waves that grow from the pinned hoist to the free
// end, a faster flutter that snaps at the fly end, gusts that stretch and slacken it, and gravity pulling the lower
// corner down in light air. Normals come from finite differences of the same function; the crease value (its
// curvature across the waves) darkens the folds.
export const FLAG_VS = /* glsl */ `
layout(location=0) in vec2 aUV;   // u along the flag (0 at the pole), v down (0 = top edge)
uniform mat4 uViewProj;
uniform vec3 uAnchor;  // top of the flag at the pole
uniform vec2 uDir;     // downwind direction (xz)
uniform vec2 uSize;    // length, height
uniform float uFlagWind;   // m/s
uniform float uPhase;
uniform float uTime;
out vec3 vWorld; out vec3 vNormal; out vec2 vUV; out float vCrease;
float zWave(vec2 uv, float t, float w){
  float u = uv.x, v = uv.y;
  float z = sin(u * 6.8 - t + v * 1.3) * 0.12
          + sin(u * 12.5 - t * 1.65 + v * 3.2 + 1.3) * 0.05
          + sin(u * 21.0 - t * 2.8 - v * 2.4 + 0.7) * 0.022 * (0.4 + w)
          + sin(u * 34.0 - t * 4.3 + v * 5.0) * 0.007 * w;
  z *= u * (0.55 + 0.45 * u);
  z += sin(t * 2.1 + v * 7.0 + u * 3.0) * 0.065 * smoothstep(0.6, 1.0, u) * w;   // fly-end snap
  return z;
}
vec3 flagPos(vec2 uv){
  float u = uv.x, v = uv.y;
  float w = clamp((uFlagWind - 0.8) / 10.0, 0.0, 1.0);             // 0 = limp, 1 = flying
  float gust = 0.82 + 0.18 * sin(uTime * 0.83 + uPhase) * sin(uTime * 0.31 + uPhase * 2.3);
  float wg = w * gust;
  float t = uTime * (2.3 + uFlagWind * 0.55) + uPhase;
  float L = uSize.x, H = uSize.y;
  float z = zWave(uv, t, wg) * L * (0.5 + 0.45 * wg);
  vec3 p = vec3(u * L * mix(0.66, 1.0, wg), -v * H, z);
  p.x -= abs(z) * 0.18;                                             // waves take up length
  p.y += sin(u * 8.0 - t * 1.2 + v * 1.7) * 0.035 * u * H * (0.3 + wg);
  // light air: the fly end droops, the lower corner sags and the cloth falls in against the pole
  float slack = 1.0 - wg;
  p.y -= u * u * L * slack * 0.8 + u * v * H * 0.12 * slack;
  p.x -= u * u * L * slack * 0.24;
  return p;
}
void main(){
  vec3 p = flagPos(aUV);
  const float e = 0.012;
  vec3 pu = flagPos(aUV + vec2(e, 0.0)), pv = flagPos(aUV + vec2(0.0, e)), pm = flagPos(aUV - vec2(e, 0.0));
  vec3 n = normalize(cross(pu - p, pv - p));
  vCrease = clamp((pu.z + pm.z - 2.0 * p.z) / (e * e) * 0.012, -1.0, 1.0);
  vec3 side = vec3(-uDir.y, 0.0, uDir.x);
  vec3 dir = vec3(uDir.x, 0.0, uDir.y);
  vWorld = uAnchor + dir * p.x + vec3(0.0, p.y, 0.0) + side * p.z;
  vNormal = dir * n.x + vec3(0.0, n.y, 0.0) + side * n.z;
  vUV = aUV;
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`;

export const FLAG_FS = /* glsl */ `
${COMMON}
in vec3 vWorld; in vec3 vNormal; in vec2 vUV; in float vCrease;
uniform vec3 uFlagCol;
uniform int uEmblem;   // 0 neutral, 1 the Vael Federation's flag, 2 the Kessar Republic's (FACTIONS)
uniform int uLetter;   // 0..5 = A..F, -1 none
uniform vec2 uSize;
uniform float uPhase;
uniform float uPulse;  // 0..1 while the point is being contested: the roundel glows
out vec4 outColor;
// 5x7 capitals A-F, one row per entry, bit 4 = leftmost column
const int GLYPH[42] = int[42](
  14, 17, 17, 31, 17, 17, 17,
  30, 17, 17, 30, 17, 17, 30,
  15, 16, 16, 16, 16, 16, 15,
  30, 17, 17, 17, 17, 17, 30,
  31, 16, 16, 30, 16, 16, 31,
  31, 16, 16, 30, 16, 16, 16);
float glyphBit(vec2 g){   // g in cells: x 0..5 left to right, y 0..7 top to bottom
  if (g.x < 0.0 || g.y < 0.0 || g.x >= 5.0 || g.y >= 7.0 || uLetter < 0) return 0.0;
  int row = GLYPH[uLetter * 7 + int(g.y)];
  return float((row >> (4 - int(g.x))) & 1);
}
float boldBit(vec2 g){ return max(max(glyphBit(g + vec2(-0.2, 0.0)), glyphBit(g + vec2(0.2, 0.0))), max(glyphBit(g + vec2(0.0, -0.07)), glyphBit(g + vec2(0.0, 0.07)))); }
float glyph(vec2 g){       // bold strokes, 4-tap supersampled so the letter stays clean at a distance
  vec2 fw = fwidth(g) * 0.25;
  return (boldBit(g + vec2(-fw.x, -fw.y)) + boldBit(g + vec2(fw.x, -fw.y)) + boldBit(g + vec2(-fw.x, fw.y)) + boldBit(g + vec2(fw.x, fw.y))) * 0.25;
}
// a five-pointed star of outer radius R, point up (y down the cloth: the point toward y -), anti-aliased over w
float starMask(vec2 p, float R, float w){
  p.y = -p.y;
  float a = atan(p.x, p.y), seg = 6.2832 / 5.0;
  a = mod(a + seg * 0.5, seg) - seg * 0.5;
  vec2 q = length(p) * vec2(abs(sin(a)), cos(a));
  // the star's edge from its tip (0, R) to the inner corner at radius 0.382 R between the points
  vec2 tip = vec2(0.0, R), inn = 0.382 * R * vec2(sin(seg * 0.5), cos(seg * 0.5));
  vec2 e = inn - tip, d = q - tip;
  float side = (d.x * e.y - d.y * e.x) / length(e);   // (positive inside the star)
  return smoothstep(-w, w, side);
}
void main(){
  vec2 uv = vUV;
  // frayed free end and a few bullet holes
  float fray = 0.9 + 0.08 * vnoise(vec2(uv.y * 18.0, uPhase * 3.0)) - 0.03 * vnoise(vec2(uv.y * 60.0, uPhase));
  if (uv.x > fray) discard;
  vec2 hc = uv * vec2(9.0, 6.0); vec2 hid = floor(hc);
  if (hash12(hid + uPhase * 7.0) > 0.95 && length(fract(hc) - 0.5 - (hash22(hid) - 0.5) * 0.4) < 0.1) discard;
#ifdef SHADOW
  outColor = vec4(1); return;
#endif
  vec2 m = uv * uSize;                       // metres on the cloth
  vec3 alb = uFlagCol;
  vec3 pale = vec3(0.86, 0.84, 0.78);
  vec2 q = uv; if (!gl_FrontFacing) q.x = q.x;   // (the cloth's own frame: hoist at x 0, top at y 0)
  vec2 fw2 = fwidth(uv) * 1.2;
  vec3 ink;
  if (uEmblem == 1) {             // VAEL FEDERATION: dark blue, a white chevron from the hoist's corners to a point, a white star in it
    vec3 field = vec3(0.07, 0.15, 0.34);
    alb = field;
    float apex = 0.34, cy = abs(q.y - 0.5) * 2.0;              // the chevron's band: x along it from the hoist corners to the apex
    float edge = q.x - apex * (1.0 - cy);
    float chev = smoothstep(-0.075 - fw2.x, -0.075 + fw2.x, edge) * (1.0 - smoothstep(0.0 - fw2.x, 0.0 + fw2.x, edge));
    alb = mix(alb, pale, chev);
    vec2 sp = (q - vec2(0.1, 0.5)) * vec2(uSize.x / uSize.y, 1.0);
    float st = starMask(sp, 0.17, fwidth(sp.y) * 1.5);
    alb = mix(alb, pale, st);
    ink = field;
  } else if (uEmblem == 2) {      // KESSAR REPUBLIC: rust red, a black band across the middle, a gold sun at the hoist
    vec3 field = vec3(0.47, 0.13, 0.07);
    alb = field;
    float band = smoothstep(0.36 - fw2.y, 0.36 + fw2.y, q.y) * (1.0 - smoothstep(0.64 - fw2.y, 0.64 + fw2.y, q.y));
    alb = mix(alb, vec3(0.05, 0.045, 0.04), band);
    vec2 sp = (q - vec2(0.17, 0.5)) * vec2(uSize.x / uSize.y, 1.0);
    float r = length(sp), a = atan(sp.y, sp.x), afw = fwidth(r) * 1.5;
    float disc = 1.0 - smoothstep(0.1 - afw, 0.1 + afw, r);
    float rays = step(0.5, fract(a * 12.0 / 6.2832)) * smoothstep(0.125 - afw, 0.125 + afw, r) * (1.0 - smoothstep(0.2 - afw, 0.2 + afw, r));
    alb = mix(alb, vec3(0.86, 0.64, 0.16), max(disc, rays));
    ink = vec3(0.05, 0.045, 0.04);
  } else {                        // neutral: off-white with a grey border
    alb = mix(alb, alb * 0.62, 1.0 - step(0.06, uv.y) * step(uv.y, 0.94) * step(0.04, uv.x));
    ink = vec3(0.12, 0.12, 0.12);
  }
  // roundel with the point's letter (a capture flag's; none on a banner or pennant), toward the fly on a nation's
  // flag, clear of its emblem; mirrored on the back so it reads correctly from both sides
  float disc = 0.0, letter = 0.0;   // (the pulse below reads them)
  if (uLetter >= 0) {
    vec2 rc = vec2(uEmblem == 0 ? 0.47 : 0.62, 0.5) * uSize;
    vec2 rq = m - rc; if (!gl_FrontFacing) rq.x = -rq.x;
    float rr = length(rq), R = uSize.y * 0.31;
    float afw = fwidth(rr);
    disc = 1.0 - smoothstep(R - afw, R + afw, rr);
    float rim = disc * smoothstep(R * 0.86 - afw, R * 0.86 + afw, rr);
    alb = mix(alb, pale, disc);
    alb = mix(alb, ink, rim);
    float gh = R * 1.05;                       // letter height
    vec2 g = (rq + vec2(gh * 5.0 / 14.0, gh * 0.5)) / (gh / 7.0);
    letter = glyph(g) * disc;
    alb = mix(alb, ink, letter);
  }
  // weave, folds, fading and grime toward the free end and lower edge
  alb *= 0.9 + 0.1 * vnoise(uv * vec2(140.0, 90.0)) + 0.06 * vnoise(uv * 7.0 + uPhase);
  alb = mix(alb, vec3(0.2, 0.17, 0.12), clamp(smoothstep(0.5, 1.0, uv.x) * 0.25 + smoothstep(0.6, 1.0, uv.y) * 0.18, 0.0, 0.45) * (0.6 + 0.4 * vnoise(uv * 5.0)));
  vec3 n = normalize(gl_FrontFacing ? vNormal : -vNormal);
  float crease = gl_FrontFacing ? vCrease : -vCrease;
  float ao = clamp(1.0 - max(crease, 0.0) * 0.55, 0.45, 1.0);
  float sh = shadowAt(vWorld, n);
  vec3 col = shadeSh(alb, n, vWorld, 0.04, 10.0, ao, sh);
  vec3 v = normalize(uCamPos - vWorld);
  // light through the cloth when backlit, and a soft fabric sheen at grazing angles
  col += alb * uSunColor * max(dot(-n, uSunDir), 0.0) * 0.45 * sh;
  col += alb * uSunColor * pow(1.0 - abs(dot(n, v)), 3.0) * 0.18 * sh * max(dot(n, uSunDir) + 0.3, 0.0);
  // contested: the roundel and letter glow and pulse so a fight over the point reads from far away
  col += (pale * disc * (1.0 - letter) * 0.5 + ink * letter * 0.4) * uPulse;
  outColor = vec4(fog(col, vWorld), 1.0);
}`;

export const DEPTH_FS = /* glsl */ `out vec4 o; void main(){ o = vec4(1); }`;

// ---------------- Post processing ----------------
// The terrain's large-scale noise fields, baked once over the whole map (1024^2, ~0.4 m a texel): each is a 4-octave
// fbm the terrain shader used to evaluate per pixel. Their finest octave has a ~2.4 m period, so the bake loses nothing.
export const FIELDGEN_FS = /* glsl */ `
${NOISE}
in vec2 vUV;
uniform float uMapSize;
out vec4 o;
void main(){
  vec2 p = vUV * uMapSize - uMapSize * 0.5;
  o = vec4(fbm2(p * 0.05), fbm2(p * 0.013 + 3.0), fbm2(p * 0.011 + 99.0), fbm2(p * 0.021 + 40.0));
}`;

export const FS_TRI_VS = /* glsl */ `
layout(location=0) in vec2 aPos;
out vec2 vUV;
void main(){ vUV = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

// The render targets are allocated at the largest size in use and a frame fills only their lower-left part (a
// resolution step allocates nothing): uScale is that part's share of the texture, uTexel one texel of it in its own
// uv, and reads are clamped inside it so nothing beyond (an older, larger frame) bleeds in.
export const DOWN_FS = /* glsl */ `
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform vec2 uScale;
uniform float uPrefilter; uniform float uThreshold;
out vec4 o;
vec3 s(vec2 off){ return texture(uTex, clamp(vUV + off * uTexel, uTexel * 0.5, 1.0 - uTexel * 0.5) * uScale).rgb; }
void main(){
  vec3 a = s(vec2(-2, 2)), b = s(vec2(0, 2)), c = s(vec2(2, 2));
  vec3 d = s(vec2(-2, 0)), e = s(vec2(0, 0)), f = s(vec2(2, 0));
  vec3 g = s(vec2(-2, -2)), h = s(vec2(0, -2)), i = s(vec2(2, -2));
  vec3 j = s(vec2(-1, 1)), k = s(vec2(1, 1)), l = s(vec2(-1, -1)), m = s(vec2(1, -1));
  vec3 col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  if (uPrefilter > 0.5) {
    // Karis average: weight each 4-tap group by 1/(1+luma) so lone bright pixels can't bloom into blobs
    #define KW(x) (1.0 / (1.0 + dot(x, vec3(0.2126, 0.7152, 0.0722))))
    vec3 g0 = (j + k + l + m) * 0.25, g1 = (a + b + d + e) * 0.25, g2 = (b + c + e + f) * 0.25, g3 = (d + e + g + h) * 0.25, g4 = (e + f + h + i) * 0.25;
    float w0 = KW(g0) * 0.5, w1 = KW(g1) * 0.125, w2 = KW(g2) * 0.125, w3 = KW(g3) * 0.125, w4 = KW(g4) * 0.125;
    col = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / (w0 + w1 + w2 + w3 + w4);
    // a single NaN/Inf pixel would otherwise smear across every bloom level and black out the frame
    if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
    float br = max(col.r, max(col.g, col.b));
    float knee = uThreshold * 0.5;
    float soft = clamp(br - uThreshold + knee, 0.0, 2.0 * knee); soft = soft * soft / (4.0 * knee + 1e-4);
    col *= max(soft, br - uThreshold) / max(br, 1e-4);
    col = min(col, vec3(60.0));
  }
  o = vec4(col, 1.0);
}`;

export const UP_FS = /* glsl */ `
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform vec2 uScale;   // (as in DOWN_FS)
out vec4 o;
vec3 t(vec2 off){ return texture(uTex, clamp(vUV + off * uTexel, uTexel * 0.5, 1.0 - uTexel * 0.5) * uScale).rgb; }
void main(){
  vec3 c = vec3(0);
  c += t(vec2(-1, -1)) * 1.0;
  c += t(vec2(0, -1)) * 2.0;
  c += t(vec2(1, -1)) * 1.0;
  c += t(vec2(-1, 0)) * 2.0;
  c += t(vec2(0, 0)) * 4.0;
  c += t(vec2(1, 0)) * 2.0;
  c += t(vec2(-1, 1)) * 1.0;
  c += t(vec2(0, 1)) * 2.0;
  c += t(vec2(1, 1)) * 1.0;
  o = vec4(c / 16.0, 1.0);
}`;

// ---------------- Light shafts (god rays) ----------------
// Screen-space radial blur toward the sun of the open-sky mask (scene alpha: 0 = sky, 1 = anything solid), at a
// fraction of the render resolution. Sky near the sun lights the samples; trees, buildings, smoke and clouds between
// cut it into shafts. Output: shaft intensity in r (the composite tints it with the sun's colour).
export const RAYS_FS = /* glsl */ `
in vec2 vUV;
uniform sampler2D uScene;
uniform vec2 uScale;    // the scene's share of its texture (as in DOWN_FS)
uniform vec2 uSun;      // sun position in screen uv (may lie off screen)
uniform float uAspect;
uniform int uSamples;
out vec4 o;
void main(){
  vec2 d = uSun - vUV;
  float len = length(d * vec2(uAspect, 1.0));
  // march at most ~0.75 screen heights toward the sun: long enough for shafts, short enough to keep detail
  vec2 stp = d * min(1.0, 0.75 / max(len, 1e-4)) / float(uSamples);
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));   // interleaved gradient noise
  vec2 uv = vUV + stp * ign;
  float acc = 0.0, w = 1.0, wsum = 0.0;
  for (int i = 0; i < 64; i++) {
    if (i >= uSamples) break;
    vec2 q = uv;
    float open = 1.0 - texture(uScene, clamp(q, vec2(0.001), vec2(0.999)) * uScale).a;
    vec2 s = (q - uSun) * vec2(uAspect, 1.0);
    float glow = exp(-dot(s, s) * 5.0) + exp(-dot(s, s) * 60.0) * 1.5;
    acc += open * glow * w; wsum += w;
    w *= 0.965;
    uv += stp;
  }
  o = vec4(acc / wsum, 0.0, 0.0, 1.0);
}`;

// How much of the sun shows, for the light shafts (r) and the lens flare (g): a ring of taps round the sun's disc in
// the scene's alpha (the open-sky mask), worked out once a frame into a 1x1 target (renderer.sunVis) - the same for
// every pixel, it was 14 scene reads a pixel in the composite, the dearest part of a frame on an Intel laptop.
export const SUNVIS_FS = /* glsl */ `
uniform sampler2D uScene;
uniform vec4 uSceneVp;
uniform vec2 uSun;      // the sun in screen uv
uniform float uAspect;
out vec4 o;
vec4 tScene(vec2 u){ return texture(uScene, clamp(u, 1.0 - uSceneVp.zw, uSceneVp.zw) * uSceneVp.xy); }
void main(){
  vec2 sp = uSun;
  // shafts: only as strong as the sun is visible (behind a tree or a wall there's no burst out of the leaf gaps round
  // it); off screen it can't be told
  float sv = 1.0;
  if (sp.x > 0.0 && sp.x < 1.0 && sp.y > 0.0 && sp.y < 1.0) {
    sv = 1.0 - tScene(sp).a;
    for (int i = 0; i < 8; i++) { float a = float(i) * 0.7854; sv += 1.0 - tScene(clamp(sp + vec2(cos(a) / uAspect, sin(a)) * 0.022, vec2(0.001), vec2(0.999))).a; }
    sv = smoothstep(0.08, 0.55, sv / 9.0);
  }
  // flare: how much of the sun is in open sky (a tree or wall in front of it kills it)
  float vis = 0.0;
  for (int i = 0; i < 5; i++) { vec2 o5 = vec2(float(i % 3) - 1.0, float(i / 3) * 2.0 - 1.0) * 0.006; vis += 1.0 - tScene(sp + o5 * vec2(1.0 / uAspect, 1.0)).a; }
  vis = clamp(vis / 5.0, 0.0, 1.0);
  o = vec4(sv, vis * vis, 0.0, 1.0);
}`;

export const COMPOSITE_FS = /* glsl */ `
in vec2 vUV;
uniform sampler2D uScene;
uniform sampler2D uSunVis;   // 1x1: r how much of the sun the shafts see, g the flare (SUNVIS_FS)
uniform sampler2D uBloom;
uniform float uBloomStrength;
uniform bool uCompositeLite;
uniform float uExposure;
uniform float uDamage;
uniform float uAberration;
uniform float uTime;
uniform float uHealth;
uniform float uFlash;
uniform float uUnderwater;
uniform float uRainLens;
uniform float uNight;
uniform float uFade;   // 0..1 fade to black (vehicle enter/exit)
uniform float uUnderDepth; // camera depth below the surface (m)
uniform float uSuppress;   // 0..1 under fire: tunnel vision, drained colour, soft edges
uniform float uGrain;      // film grain: 1 on, 0 off (Settings > Graphics, gl.grain)
uniform vec4 uHeat[6];     // heat shimmer: screen uv.xy, radius (in screen heights), strength
uniform vec4 uShock[3];    // blast shockwaves: screen uv.xy, ring radius (screen heights), strength
uniform float uAspect;
uniform vec2 uSoft;        // the world softened behind the open M map: strength 0..1, the blur's radius in render pixels (a CSS backdrop blur had cost ~2.5 ms a frame at 4K)
uniform float uMini;       // 0..1 tilt-shift "miniature": sharp band across the middle, blurred top and bottom, toy colours
uniform sampler2D uRays;   // light shafts (r)
uniform vec3 uRayCol;      // shaft colour x strength (0 = off)
uniform vec4 uSunFlare;    // sun screen uv, flare strength, 0
uniform vec2 uTexel;       // 1 / render size
uniform float uSharpen;    // contrast-adaptive sharpening amount (more at reduced render resolution)
uniform float uFxaa;       // 1: FXAA on the scene (Settings > Post effects > Anti-aliasing)
uniform int uGrade;        // colour grade: 0 neutral (the tone curve alone), 1 gritty (drained, teal and dust), 2 vivid
uniform float uClarity;    // local contrast (vivid): mid-sized detail lifted against a blurred surround
uniform float uDirt;       // lens dirt lit up by bloom: 1 on
uniform float uVignette;   // the darkened corners: 1 on
uniform vec4 uMood;        // the biome's and hour's grade over the gritty / vivid one (renderer.js moodFor): saturation, contrast, a lift of the darks (night), its strength
uniform vec3 uMoodLo, uMoodHi;   // tints of the shadows and the lights
uniform vec3 uMoodNight;   // the night's blue (the moonlit darkness, a lamp's light keeping its own colour)
uniform highp sampler2D uDepthT;   // the scene's depth (a copy, when uDof is on)
uniform vec2 uDepthVp;     // its share of the texture
uniform vec4 uDof;         // depth of field: x the weapon's own blur while aimed, y the world's about a focus (the killcam), z that focus (m), w the widest blur (screen heights)
uniform vec4 uDofZ;        // the depth's projection terms: xy the camera's (P[10], P[14]), zw the weapon's
uniform mat4 uReproj;      // motion blur: this frame's screen (at infinity) to the last frame's, the camera's turn alone
uniform vec4 uMotion;      // x: the turn's share of a frame's motion blurred (shutter), y: radial streak (forward speed),
                           // z, w: the clear middle's edge and where the blur is full, in half screens from the centre
out vec4 o;
// each target's share of its texture and the furthest uv inside it (see DOWN_FS): reads stay in the part drawn
uniform vec4 uSceneVp, uBloomVp, uRaysVp;   // xy: scale, zw: the clamp (1 - half a texel)
// (textureLod 0: these targets have one level each. texture() is a gradient op, and every effect below reads them under
// a branch, many in loops: ANGLE on Direct3D flattens those, so motion blur's and tilt-shift's taps ran on every pixel
// with the effects off)
vec4 tScene(vec2 u){ return textureLod(uScene, clamp(u, 1.0 - uSceneVp.zw, uSceneVp.zw) * uSceneVp.xy, 0.0); }
vec4 tBloom(vec2 u){ return textureLod(uBloom, clamp(u, 1.0 - uBloomVp.zw, uBloomVp.zw) * uBloomVp.xy, 0.0); }
vec4 tRays(vec2 u){ return textureLod(uRays, clamp(u, 1.0 - uRaysVp.zw, uRaysVp.zw) * uRaysVp.xy, 0.0); }
${TONE_GLSL}float h(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
// Rain on the lens. Beads: splashes that appear at random and shrink as they dry. Runners: a few bigger drops that
// slide down, wobbling, and leave a trail of tiny beads. Each drop is a little lens: it bends the image behind it
// (off), darkens at its rim (rim) and catches a glint of light (glint). w: how wet the lens is (0..1).
void lensDrops(vec2 uv, float w, float t, out vec2 off, out float rim, out float glint){
  off = vec2(0.0); rim = 0.0; glint = 0.0;
  vec2 asp = vec2(uAspect, 1.0);
  for (int L = 0; L < 2; L++) {   // beads at two sizes
    float sc = L == 0 ? 9.0 : 17.0;
    vec2 g = uv * asp * sc + float(L) * 37.0, id = floor(g);
    float r = h(id + 1.7), period = 2.5 + r * 3.0, life = fract(t / period + r * 7.0);
    if (r > w * (L == 0 ? 0.45 : 0.75)) continue;   // wetter: more cells hold a bead
    vec2 c = fract(g) - 0.5 - (vec2(h(id + 3.1), h(id + 7.7)) - 0.5) * 0.6;
    float rad = (L == 0 ? 0.15 : 0.12) * (0.55 + 0.45 * h(id + 9.2)) * (1.0 - smoothstep(0.15, 1.0, life)) * smoothstep(0.0, 0.03, life);
    if (rad <= 0.0) continue;
    vec2 q = c / rad * vec2(1.0, 0.85);            // a little taller than wide: it sags
    float d = dot(q, q);
    if (d < 1.0) { float z = sqrt(1.0 - d); off -= q * (1.0 - z) * rad / sc * 0.7; rim = max(rim, smoothstep(0.55, 1.0, d) * 0.5); glint = max(glint, smoothstep(0.9, 1.0, dot(normalize(vec3(-q, z)), normalize(vec3(-0.35, 0.45, 0.8))))); }
  }
  // runners: a few columns, each with a drop sliding down now and then
  // quick: a runner crosses the screen in a second or two; narrow, a little longer than wide
  vec2 g = uv * asp * vec2(9.0, 1.0); float col = floor(g.x), cr = h(vec2(col, 4.3));
  if (cr < w * 0.7) {
    float ph = fract(t * (0.3 + cr * 0.18) + h(vec2(col, 8.1)));   // each cycle: across the screen in its first third, then a pause
    float x = 0.5 + 0.14 * sin(uv.y * 31.0 + col * 3.0) * (0.4 + h(vec2(col, 2.2)));   // wobbles as it finds a path
    vec2 c = vec2(fract(g.x) - x, (1.0 - ph * 3.0) - uv.y) * vec2(1.0 / 9.0 * uAspect, 1.0);   // drop centre slides top to bottom
    float rad = 0.0055 + 0.003 * cr;
    vec2 q = c / rad * vec2(1.0, 0.6);
    float d = dot(q, q);
    if (d < 1.0) { float z = sqrt(1.0 - d); off -= q * (1.0 - z) * rad * 1.4; rim = max(rim, smoothstep(0.5, 1.0, d) * 0.7); glint = max(glint, smoothstep(0.88, 1.0, dot(normalize(vec3(-q, z)), normalize(vec3(-0.35, 0.45, 0.8))))); }
    // its trail: tiny beads left above it
    float above = uv.y - (1.0 - ph * 3.0);
    if (above > 0.0 && above < 0.18 && abs(c.x) < rad * 0.6) {
      float bead = fract(uv.y * 90.0 + col), bd = length(vec2(c.x / (rad * 0.5), (bead - 0.5) * 3.0));
      float k = smoothstep(1.0, 0.4, bd) * (1.0 - above / 0.18) * step(0.55, h(vec2(col, floor(uv.y * 90.0))));
      off -= vec2(c.x, 0.0) * k * 0.4; rim = max(rim, k * 0.3);
    }
  }
}
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), u.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), u.x), u.y); }
// Depth of field (docs/polish-plan.md 3g), in three places only: aimed, the weapon's rear and the sight's housing go soft
// (the eye is on the target: everything of the gun nearer than ~0.85 m blurs, the more the nearer - the weapon's depth,
// in the nearest VM_DEPTH of the buffer, is told by that); the killcam, the world about the killer (a thin lens's spread:
// |z - focus| / z); the deploy and round-end soldiers in their own pass (PORTRAIT_FS). Returns the blur's radius in
// screen heights.
float dofCoc(vec2 u){
  float d = textureLod(uDepthT, clamp(u, 0.0, 1.0) * uDepthVp, 0.0).r, zn = d * 2.0 - 1.0;
  if (uDof.x > 0.0) {
    if (d >= ${VM_DEPTH}) return 0.0;
    float z = uDofZ.w / (d * ${(2 / VM_DEPTH).toFixed(1)} - 1.0 + uDofZ.z);
    return uDof.x * clamp(0.32 / max(z, 0.01) - 0.36, 0.0, 1.0) * uDof.w;   // (the sight's rear ~0.35 m: about half; its front past 0.85 m: sharp)
  }
  float z = d >= 0.99999 ? 1e4 : uDofZ.y / (zn + uDofZ.x);
  return uDof.y * clamp((z - uDof.z) / max(z, 0.1) * (z < uDof.z ? -0.9 : 0.4) - 0.04, 0.0, 1.0) * uDof.w;   // (what's behind the focus half as soft: the hills and sky stay readable)
}
vec3 dof(vec2 u, vec3 c){
  float r = dofCoc(u);
  if (r * 0.5 < uTexel.y) return c;   // (under a pixel across: sharp)
  vec3 acc = c; float wsum = 1.0, j = h(gl_FragCoord.xy) * 6.2832;
  for (int i = 0; i < 16; i++) {
    float fi = float(i), a = fi * 2.39996 + j, rr = sqrt((fi + 0.5) / 16.0) * r;
    vec2 q = u + vec2(cos(a) / uAspect, sin(a)) * rr;
    float rq = dofCoc(q), w = smoothstep(rr * 0.5, rr, max(rq, r * 0.35));   // (a sharp neighbour behind doesn't smear over)
    acc += max(tScene(q).rgb, vec3(0.0)) * w; wsum += w;
  }
  return acc / wsum;
}
// luma as the tone curve will show it (HDR scene: x / (1 + x)), so edges are found where they'll be seen
float fxLuma(vec3 c){ float l = dot(max(c, 0.0), vec3(0.299, 0.587, 0.114)); return l / (1.0 + l); }
// FXAA (Lottes' fast PC variant): four corner taps between pixels find the edge's way across, then two or four taps
// along it blend the staircase; flat areas (contrast under the threshold) keep the centre untouched
vec3 fxaa(vec2 uv, vec3 cM){
  vec3 cNW = tScene(uv + vec2(-0.5, 0.5) * uTexel).rgb, cNE = tScene(uv + vec2(0.5, 0.5) * uTexel).rgb;
  vec3 cSW = tScene(uv + vec2(-0.5, -0.5) * uTexel).rgb, cSE = tScene(uv + vec2(0.5, -0.5) * uTexel).rgb;
  float lNW = fxLuma(cNW), lNE = fxLuma(cNE), lSW = fxLuma(cSW), lSE = fxLuma(cSE), lM = fxLuma(cM);
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE))), lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  if (lMax - lMin < max(0.03, lMax * 0.1)) return cM;
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
  float reduce = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), -8.0, 8.0) * uTexel;
  vec3 a = 0.5 * (max(tScene(uv + dir * (1.0 / 3.0 - 0.5)).rgb, 0.0) + max(tScene(uv + dir * (2.0 / 3.0 - 0.5)).rgb, 0.0));
  vec3 b = a * 0.5 + 0.25 * (max(tScene(uv - dir * 0.5).rgb, 0.0) + max(tScene(uv + dir * 0.5).rgb, 0.0));
  float lB = fxLuma(b);
  return lB < lMin || lB > lMax ? a : b;
}
void main(){
  vec2 uv = vUV;
  // heat shimmer above fires & fresh blasts: rising, noisy refraction
  for (int i = 0; i < 6; i++) {
    vec4 hs = uHeat[i];
    if (hs.w <= 0.0) continue;
    vec2 d = (uv - hs.xy) * vec2(uAspect, 1.0);
    float k = hs.w * (1.0 - smoothstep(0.0, hs.z, length(d * vec2(1.0, 0.7)))) * smoothstep(-hs.z * 0.6, hs.z * 0.2, d.y);
    if (k > 0.0) {
      uv += (vec2(vn(uv * 60.0 + vec2(0.0, -uTime * 3.0)), vn(uv * 55.0 + vec2(7.0, -uTime * 2.6))) - 0.5) * 0.012 * k;
      // up close (strength past 1) a slower, larger wobble joins in: the air itself churning
      if (hs.w > 1.0) uv += (vec2(vn(uv * 14.0 + vec2(3.0, -uTime * 1.7)), vn(uv * 12.0 + vec2(11.0, -uTime * 1.4))) - 0.5) * 0.008 * (k - smoothstep(0.0, 1.0, k)) ;
    }
  }
  // shockwave rings: a thin refractive band pushing outward
  for (int i = 0; i < 3; i++) {
    vec4 sw = uShock[i];
    if (sw.w <= 0.0) continue;
    vec2 d = (uv - sw.xy) * vec2(uAspect, 1.0); float l = length(d);
    float band = smoothstep(0.035, 0.0, abs(l - sw.z));
    uv -= (d / max(l, 1e-4)) / vec2(uAspect, 1.0) * band * 0.02 * sw.w;
  }
  if (uUnderwater > 0.5) uv += vec2(sin(uv.y * 22.0 + uTime * 2.1) + sin(uv.y * 47.0 - uTime * 3.3) * 0.4, cos(uv.x * 19.0 + uTime * 1.7) + cos(uv.x * 41.0 + uTime * 2.9) * 0.4) * 0.0035;
  // raindrops on the lens
  float lensRim = 0.0, lensGlint = 0.0;
  if (uRainLens > 0.01) { vec2 o; lensDrops(vUV, uRainLens, uTime, o, lensRim, lensGlint); uv += o; }
  vec2 dc = uv - 0.5;
  float ab = uAberration * dot(dc, dc);
  vec3 c = tScene(uv).rgb;
  if (uFxaa > 0.0) c = fxaa(uv, max(c, vec3(0.0)));
  if (uAberration > 0.0) { c.r = tScene(uv - dc * ab).r; c.b = tScene(uv + dc * ab).b; }   // (zero but after a hit or a blast: one read, not three)
  c = max(c, vec3(0.0));                 // never feed negative colour to the tone curve
  if (lensRim + lensGlint > 0.0) {         // raindrops: a darker rim, and a glint as bright as the scene around it allows
    float lum = dot(c, vec3(0.3, 0.55, 0.15));
    c = c * (1.0 - lensRim * 0.35) + vec3(0.9, 0.95, 1.0) * lensGlint * (0.15 + lum * 0.8);
  }
  if (!uCompositeLite && uSharpen > 0.0) {
    // contrast-adaptive sharpening: a negative-lobe cross, weaker where local contrast is already high, clamped to the
    // neighbourhood so edges never ring. Recovers detail lost to a reduced render resolution and the resolve.
    vec3 nN = max(tScene(uv + vec2(0.0, uTexel.y)).rgb, 0.0), nS = max(tScene(uv - vec2(0.0, uTexel.y)).rgb, 0.0);
    vec3 nE = max(tScene(uv + vec2(uTexel.x, 0.0)).rgb, 0.0), nW = max(tScene(uv - vec2(uTexel.x, 0.0)).rgb, 0.0);
    vec3 mn = min(c, min(min(nN, nS), min(nE, nW))), mx = max(c, max(max(nN, nS), max(nE, nW)));
    float lmx = dot(mx, vec3(0.2126, 0.7152, 0.0722)), lmn = dot(mn, vec3(0.2126, 0.7152, 0.0722));
    float amp = clamp(min(lmn, 2.0 * max(lmx, 1e-4) - lmx) / max(lmx, 1e-4), 0.0, 1.0);   // 1 in flat areas, 0 at hard edges
    float k = -uSharpen * sqrt(amp) * 0.2;
    c = clamp((c + (nN + nS + nE + nW) * k) / (1.0 + 4.0 * k), mn, mx);
  }
  if (!uCompositeLite && uClarity > 0.0) {
    // clarity: each pixel's light against its surround a few pixels out (four bilinear taps, each the mean of four
    // texels, turned off the axes), raised to a small power: mid-sized detail - bark, brick, folds, the lie of the
    // ground - stands out without the edge ringing that sharpening gives; capped both ways
    vec2 r1 = uTexel * vec2(5.0, 2.0), r2 = uTexel * vec2(-2.0, 5.0);
    float lb = (fxLuma(tScene(uv + r1).rgb) + fxLuma(tScene(uv - r1).rgb) + fxLuma(tScene(uv + r2).rgb) + fxLuma(tScene(uv - r2).rgb)) * 0.25;
    c *= clamp(pow((fxLuma(c) + 0.004) / (lb + 0.004), uClarity), 0.8, 1.25);
  }
  if (!uCompositeLite && uMotion.x + uMotion.y > 0.0) {
    // motion blur at the screen's edges: each pixel smeared along the way its part of the view moved since the last
    // frame - the camera's turn (uReproj: depth doesn't matter for a turn) and a streak out from the centre for speed
    // ahead - fading to nothing in the middle, where the player aims. Eight taps centred on the pixel, their start
    // jittered per pixel (the grain hides the dither); capped at 3% of the screen.
    vec2 q = vUV * 2.0 - 1.0;
    float w = smoothstep(uMotion.z, uMotion.w, length(q));
    if (w > 0.0) {
      vec4 pp = uReproj * vec4(q, 1.0, 1.0);
      vec2 vel = (pp.w > 1e-4 ? (q - pp.xy / pp.w) * 0.5 * uMotion.x : vec2(0.0)) + (vUV - 0.5) * uMotion.y;
      float L = length(vel);
      if (L > 0.03) vel *= 0.03 / L;
      vel *= w;
      if (dot(vel / uTexel, vel / uTexel) > 2.25) {   // over 1.5 pixels long
        vec3 acc = vec3(0.0); float j = h(gl_FragCoord.xy);
        for (int i = 0; i < 8; i++) acc += max(tScene(uv + vel * ((float(i) + j) / 8.0 - 0.5)).rgb, vec3(0.0));
        c = acc * 0.125;
      }
    }
  }
  if (!uCompositeLite && uDof.x + uDof.y > 0.0) c = dof(uv, c);
  if (uRayCol.r + uRayCol.g + uRayCol.b > 0.0) {
    // shafts, slightly blurred on the way up from their low resolution
    float r = tRays(vUV).r * 0.5 + (tRays(vUV + uTexel * vec2(2.5, 1.5)).r + tRays(vUV - uTexel * vec2(2.5, 1.5)).r) * 0.25;
    c += uRayCol * r * textureLod(uSunVis, vec2(0.5), 0.0).r;   // only as strong as the sun is visible (SUNVIS_FS)
  }
  if (uSunFlare.z > 0.0) {
    // lens flare: a soft anamorphic streak through the sun and a few ghosts mirrored across the centre
    vec2 sp = uSunFlare.xy, toC = 0.5 - sp;
    float vis = textureLod(uSunVis, vec2(0.5), 0.0).g;   // how much of the sun is in open sky (SUNVIS_FS)
    vec2 q = (uv - sp) * vec2(uAspect, 1.0);
    vec3 fl = vec3(1.0, 0.85, 0.7) * exp(-abs(q.y) * 220.0) * exp(-abs(q.x) * 3.5) * 0.6;
    fl += vec3(1.0, 0.9, 0.75) * exp(-dot(q, q) * 90.0) * 0.35;
    const vec4 G[5] = vec4[5](vec4(0.55, 0.035, 0.5, 0.6), vec4(0.9, 0.06, 0.35, 0.9), vec4(1.25, 0.025, 0.6, 0.3), vec4(1.55, 0.11, 0.18, 0.75), vec4(1.85, 0.045, 0.4, 0.1));
    for (int i = 0; i < 5; i++) {
      vec2 gp = sp + toC * G[i].x * 2.0;
      float gd = length((uv - gp) * vec2(uAspect, 1.0));
      float disc = smoothstep(G[i].y, G[i].y * 0.75, gd) * (0.6 + 0.4 * smoothstep(G[i].y * 0.4, G[i].y, gd));   // brighter rim
      fl += mix(vec3(0.35, 0.6, 1.0), vec3(1.0, 0.55, 0.25), G[i].w) * disc * G[i].z * 0.12;
    }
    c += fl * uSunFlare.z * vis;
  }
  if (uSoft.x > 0.0) {   // a small blur: the centre and four taps on the diagonals, each a 2x2 average (bilinear)
    vec2 o = uTexel * uSoft.y;
    vec3 b = (tScene(uv + o).rgb + tScene(uv - o).rgb + tScene(uv + vec2(o.x, -o.y)).rgb + tScene(uv + vec2(-o.x, o.y)).rgb) * 0.2 + c * 0.2;
    c = mix(c, max(b, vec3(0.0)), uSoft.x);
  }
  if (uMini > 0.0) {
    // shallow depth of field faked in screen space: blur grows away from a band a little below the centre
    float k = smoothstep(0.1, 0.52, abs(uv.y - 0.55)) * uMini;   // sharp band ±0.1 of the screen, easing to full blur at the edges
    if (k > 0.002) {
      vec3 acc = c; float rr = k * 0.024;
      for (int i = 0; i < 16; i++) {
        float fi = float(i), a = fi * 2.39996, d = sqrt((fi + 0.5) / 16.0) * rr;
        acc += max(tScene(uv + vec2(cos(a) / uAspect, sin(a)) * d).rgb, vec3(0.0));
      }
      c = acc / 17.0;
    }
  }
  vec3 bloom = vec3(0.0);
  if (uBloomStrength > 0.0) bloom = tBloom(uv).rgb;
  c += max(bloom, vec3(0.0)) * uBloomStrength;
  c *= uExposure;
  c += vec3(1.0, 0.9, 0.8) * uFlash;
  if (uUnderwater > 0.5) {
    // soft focus, light shafts from the surface, darker with depth
    vec3 soft = (tScene(uv + vec2(0.003, 0.0)).rgb + tScene(uv - vec2(0.003, 0.0)).rgb + tScene(uv + vec2(0.0, 0.003)).rgb + tScene(uv - vec2(0.0, 0.003)).rgb) * 0.25 * uExposure;
    c = mix(c, soft, 0.6);
    float shafts = vn(vec2(uv.x * 9.0 + (uv.y - 1.0) * 2.5 + uTime * 0.15, uTime * 0.25)) * vn(vec2(uv.x * 23.0 + uv.y * 4.0 - uTime * 0.2, 3.0));
    c += vec3(0.25, 0.45, 0.38) * pow(shafts, 2.0) * smoothstep(0.2, 1.0, uv.y) * exp(-uUnderDepth * 0.35) * 0.6 * uExposure;
    c *= mix(0.55, 1.0, exp(-uUnderDepth * 0.25));
  }
  // lens dirt lit up by bright sources (bloom)
  if (!uCompositeLite && uBloomStrength > 0.0 && uDirt > 0.0) {
    float dirt = smoothstep(0.55, 0.85, vn(uv * vec2(5.0, 3.2))) * 0.6 + smoothstep(0.7, 0.95, vn(uv * 17.0 + 3.0)) * 0.5;
    c += (bloom * uExposure) * dirt * uBloomStrength * 3.0;
  }
  c = toneMap(c);
  float l0 = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // night: moonlit darkness is drained and blue, but anything a lamp lights up keeps its colour (warm house light,
  // whiter street lights), so the grade eases off with brightness
  float lampLit = smoothstep(0.12, 0.45, l0) * uNight, lift = 0.0;
  vec2 con = vec2(0.0);
  if (uGrade == 1) {
    // gritty war grade: drained colour, teal-grey shadows, dusty warm highlights, filmic contrast
    c = max(mix(vec3(l0), c, 1.04 - uNight * 0.68 + lampLit * 0.36), 0.0);
    c *= mix(vec3(0.935, 0.985, 1.04), vec3(1.03, 1.0, 0.94), smoothstep(0.04, 0.55, l0));
    c = mix(c, c * uMoodNight, uNight * 0.6 * (1.0 - lampLit * 0.85));   // blue-shifted night grade
    con = vec2(0.7, 1.8 - uNight); lift = 0.005;                         // slightly lifted blacks
  } else if (uGrade == 2) {
    // vivid: full colour with vibrance (the dull colours raised most, so skin and sky don't go garish), a lighter
    // cool-shadow / warm-light split, firmer contrast and true blacks; nights drained and blue as in the gritty grade
    float sat = 1.06 - uNight * 0.5 + lampLit * 0.35, chroma = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
    c = clamp(mix(vec3(l0), c, sat + 0.22 * (1.0 - smoothstep(0.0, 0.45, chroma)) * (1.0 - uNight)), 0.0, 1.0);
    c *= mix(vec3(0.95, 0.99, 1.03), vec3(1.025, 1.0, 0.96), smoothstep(0.04, 0.55, l0));
    c = mix(c, c * uMoodNight, uNight * 0.6 * (1.0 - lampLit * 0.85));
    con = vec2(1.0, 2.0); lift = 0.002;
  } else {
    c = mix(c, c * vec3(0.85, 0.95, 1.2), uNight * 0.6 * (1.0 - lampLit * 0.85));   // neutral: the tone curve, the night's blue alone
  }
  if (uGrade != 0 && uMood.w > 0.0) {
    // the biome's and hour's mood (renderer.js MOODS): its saturation, a tint each for the shadows and the lights,
    // contrast about the middle, and at night the darks lifted toward the night's blue so a moonlit field reads
    float lm = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = max(mix(vec3(lm), c, uMood.x), 0.0);
    c *= mix(uMoodLo, uMoodHi, smoothstep(0.04, 0.6, lm));
    con += uMood.y;
    c += uMood.z * (1.0 - smoothstep(0.0, 0.3, lm)) * normalize(uMoodNight) * (1.0 - lampLit);
  }
  c = contrast(c, con) * (1.0 - lift) + lift;
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  if (uMini > 0.0) {   // toy-model colours: saturated, punchy, a touch brighter
    c = max(mix(vec3(lum), c, 1.0 + 1.2 * uMini), 0.0);
    c = max((c - 0.05 * uMini) / (1.0 - 0.05 * uMini), 0.0);          // deeper blacks: cuts the haze
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.6 * uMini) * (1.0 + 0.08 * uMini);
  }
  float lowH = 1.0 - smoothstep(0.15, 0.6, uHealth);
  c = mix(c, vec3(lum), lowH * 0.65);
  float r = length(dc);
  c *= mix(1.0, smoothstep(0.9, 0.15, r), (0.55 + uNight * 0.2) * uVignette);
  // suppression: tunnel vision and drained colour while rounds snap past
  if (uSuppress > 0.01) {
    float edgeK = smoothstep(0.2, 0.75, r) * uSuppress;
    c = mix(c, vec3(dot(c, vec3(0.3, 0.55, 0.15))), uSuppress * 0.55);
    c *= 1.0 - edgeK * 0.75;
  }
  float dmg = max(uDamage, lowH * (0.35 + 0.15 * sin(uTime * 6.0)));
  c = mix(c, vec3(0.45, 0.02, 0.0), dmg * smoothstep(0.25, 0.8, r));
  c = pow(c, vec3(1.0 / 2.2));
  // film grain: coarse + fine, strongest in the mid-tones
  float gl = dot(c, vec3(0.33));
  if (uGrain > 0.0) {
    float grain = (h(floor(gl_FragCoord.xy / 1.5) + fract(uTime * 7.0) * 113.0) - 0.5) * 0.7 + (h(gl_FragCoord.xy + fract(uTime) * 100.0) - 0.5) * 0.5;
    c += grain * (0.045 + uNight * 0.03) * (0.4 + 0.6 * gl * (1.0 - gl) * 4.0) * uGrain;
  }
  c *= 1.0 - clamp(uFade, 0.0, 1.0);
  o = vec4(c, 1.0);
}`;

// ---------------- Decals: bullet holes & scorch on structures ----------------
// Oriented quads drawn after the opaque pass with multiplicative blending (dst * src): they only darken (or faintly
// lighten) the lit surface below, so they sit correctly in any light. Instance: pos.xyz+size, normal.xyz+kind, seed.
export const DECAL_VS = /* glsl */ `
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 iPos;
layout(location=2) in vec4 iNrm;
layout(location=3) in vec4 iMisc;   // seed, age fade, born (a pool: it spreads from then)
uniform mat4 uViewProj;
uniform float uTime;
out vec2 vUV; out float vKind; out vec2 vMisc; out vec3 vWorld;
void main(){
  vec3 n = normalize(iNrm.xyz);
  vec3 t = normalize(cross(n, abs(n.y) > 0.9 ? vec3(1, 0, 0) : vec3(0, 1, 0)));
  vec3 b = cross(n, t);
  float a = iMisc.x * 6.2831; vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * aCorner;
  float grow = iNrm.w > 2.5 ? clamp((uTime - iMisc.z) / 5.0, 0.0, 1.0) : 1.0;   // a pool spreads over 5 s, fast at first
  grow = 1.0 - (1.0 - grow) * (1.0 - grow);
  vec3 wp = iPos.xyz + n * 0.012 + (t * q.x + b * q.y) * iPos.w * max(grow, 0.02);
  vUV = aCorner; vKind = iNrm.w; vMisc = iMisc.xy; vWorld = wp;
  gl_Position = uViewProj * vec4(wp, 1.0);
}`;
export const DECAL_FS = /* glsl */ `
in vec2 vUV; in float vKind; in vec2 vMisc; in vec3 vWorld;
uniform vec3 uCamPos;
out vec4 o;
${NOISE}
void main(){
  float r = length(vUV), seed = vMisc.x;
  float ang = atan(vUV.y, vUV.x);
  vec3 m;
  if (vKind < 0.5) {   // bullet hole: dark punched core, crumbled light rim, a few radial cracks
    float edge = 0.2 + 0.05 * vnoise(vec2(ang * 3.0, seed * 40.0));
    float core = 1.0 - smoothstep(edge - 0.04, edge, r);
    float rim = smoothstep(edge - 0.02, edge + 0.04, r) * (1.0 - smoothstep(0.38, 0.62, r + vnoise(vUV * 7.0 + seed * 9.0) * 0.18));
    float crack = (1.0 - smoothstep(0.0, 0.05, abs(fract(ang / 6.2831 * 5.0 + seed) - 0.5) * 2.0 * r)) * smoothstep(0.25, 0.3, r) * (1.0 - smoothstep(0.55, 0.95, r)) * step(0.5, hash12(vec2(floor(ang / 6.2831 * 5.0 + seed), seed * 7.0)));
    m = mix(vec3(1.0), vec3(1.16, 1.13, 1.08), rim * 0.8);
    m *= mix(1.0, 0.55, crack * 0.6);
    m = mix(m, vec3(0.08, 0.07, 0.065), core);
  } else if (vKind > 1.5) {   // blood: 2 a spatter (a ragged blot, drops flung out round it), 3 a pool (a soft-edged
                               // lobed blot, darker where it's deep); multiplied over the surface, so dark red on anything
    float n = vnoise(vUV * 4.0 + seed * 17.0) * 0.6 + vnoise(vUV * 11.0 + seed * 5.0) * 0.3;
    float k;
    if (vKind < 2.5) {
      float blot = 1.0 - smoothstep(0.28, 0.5, r + (n - 0.45) * 0.5);
      vec2 g = vUV * 7.0 + seed * 31.0, c = floor(g);
      float drop = (1.0 - smoothstep(0.12, 0.22, length(fract(g) - 0.5))) * step(0.82, hash12(c)) * (1.0 - smoothstep(0.55, 0.95, r));
      k = max(blot, drop);
    } else {
      float lobe = 0.62 + 0.18 * vnoise(vec2(ang * 1.6, seed * 23.0)) + (n - 0.45) * 0.25;
      k = (1.0 - smoothstep(lobe - 0.12, lobe, r)) * (0.8 + 0.2 * (1.0 - r / max(lobe, 0.01)));
    }
    m = mix(vec3(1.0), vec3(0.36, 0.05, 0.04) * (1.0 - 0.25 * n), k * 0.92);
  } else {             // scorch: soot burn fading out raggedly
    float n = vnoise(vUV * 3.0 + seed * 13.0) * 0.5 + vnoise(vUV * 9.0 + seed * 3.0) * 0.25;
    float k = 1.0 - smoothstep(0.35, 1.0, r + (n - 0.35) * 0.6);
    m = mix(vec3(1.0), vec3(0.12, 0.11, 0.1), k * 0.9);
  }
  float fade = vMisc.y * (1.0 - smoothstep(60.0, 110.0, distance(uCamPos, vWorld)));
  if (r > 1.0) discard;
  o = vec4(mix(vec3(1.0), m, fade), 1.0);
}`;

// ---------------- Skinned soldiers (Blender/MPFB characters) ----------------
// vertex: pos f32x3 | normal i8x4 (w = material id) | tangent i8x4 (w = bitangent sign) | uv u16x2 | joints u8x4 | weights u8x4
// bones: RGBA32F texture, one row per soldier, three texels (rows of world * invBind) per bone
export const SKIN_VS = /* glsl */ `
invariant gl_Position;   // (the first-person arms' depth pre-pass, skinD, and their shading pass must put every pixel at the same depth)
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aNrm;
layout(location=2) in vec4 aTan;
layout(location=3) in vec2 aUV;
layout(location=4) in uvec4 aJ;
layout(location=5) in vec4 aW;
uniform mat4 uViewProj;
uniform highp sampler2D uBones;
uniform int uRow;
uniform vec3 uEyeL, uEyeR;   // (the eyeballs' rest centres: carried through the skinning as each eye's own centre, vEyeC)
out vec3 vWorld; out vec3 vN; out vec4 vT; out vec2 vUV; out vec3 vRest; out vec3 vEyeC; flat out int vMat;
void main(){
  vec4 r0 = vec4(0), r1 = vec4(0), r2 = vec4(0);
  for (int k = 0; k < 4; k++) {
    float w = aW[k];
    if (w <= 0.0) continue;
    int j = int(aJ[k]) * 3;
    r0 += w * texelFetch(uBones, ivec2(j, uRow), 0);
    r1 += w * texelFetch(uBones, ivec2(j + 1, uRow), 0);
    r2 += w * texelFetch(uBones, ivec2(j + 2, uRow), 0);
  }
  vec4 p = vec4(aPos, 1.0);
  vec3 wp = vec3(dot(r0, p), dot(r1, p), dot(r2, p));
  mat3 R = mat3(r0.xyz, r1.xyz, r2.xyz);          // rows -> transpose gives the linear part
  vN = normalize(vec3(dot(r0.xyz, aNrm.xyz), dot(r1.xyz, aNrm.xyz), dot(r2.xyz, aNrm.xyz)));
  vT = vec4(normalize(vec3(dot(r0.xyz, aTan.xyz), dot(r1.xyz, aTan.xyz), dot(r2.xyz, aTan.xyz))), aTan.w);
  vUV = aUV; vRest = aPos; vMat = int(aNrm.w * 127.0 + 0.5);
  vWorld = wp;
  vec4 ec = vec4(aPos.x - (uEyeL.x + uEyeR.x) * 0.5 > 0.0 ? uEyeL : uEyeR, 1.0);   // (an eye's vertices move with its bone alone: its centre moves with them)
  vEyeC = vec3(dot(r0, ec), dot(r1, ec), dot(r2, ec));
  gl_Position = uViewProj * vec4(wp, 1.0);
}`;

export const SKIN_FS = /* glsl */ `
${COMMON}
in vec3 vWorld; in vec3 vN; in vec4 vT; in vec2 vUV; in vec3 vRest; in vec3 vEyeC; flat in int vMat;
uniform sampler2D uAlbedo, uNormalMap;   // normal map: rg = tangent-space normal xy, b = roughness
uniform vec3 uCloth, uGear, uBand;   // team kit colours
uniform int uFaction;                // 0 the Vael Federation (a four-tone disruptive pattern), 1 the Kessar Republic (tiger stripe)
uniform float uHit;                  // brief flash when hit (unused: 0)
// this soldier's face (faces.js): uFaceOn 0 draws skin and eyes as before. Tone: x brightness, y ruddy (+) / sallow (-),
// z sun, w grime; paint: x style (0 none, 1 stripes, 2 blotches, 3 a band across the eyes, 4 smears under them),
// y how thickly it's on, z the pattern's seed, w the light colour's share. The eyes' rest centres place it on the head.
uniform float uFaceOn;
uniform float uFaceMade;   // (1: a face made by hand, its sockets already shaded in its paint and bake: no shading of our own round the eyes)
uniform vec4 uFaceTone, uFacePaint;
uniform vec3 uEyeL, uEyeR;
// the world on the soldier (main.js): uMud, mud down the front from lying on wet ground (0..1); uMarks, up to four
// places he was hit this life (rest frame xyz; w how hard, 0 none)
uniform float uMud;
uniform vec4 uMarks[4];
layout(location=0) out vec4 outColor;
layout(location=1) out vec4 oMask;   // TAA's mask (renderer.maskTex; its layout: TAA_FS): uMask x reactive, y 1 held to the camera; drawn only where the pass turns it on
uniform vec2 uMask;
${ROOM_GLSL}
void main(){
  oMask = vec4(uMask.x, 0.0, 0.0, -uMask.y);
  vec4 A = texture(uAlbedo, vUV);
  if (A.a < 0.5) discard;
  vec3 wp = vWorld;
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 t = normalize(vT.xyz - n * dot(vT.xyz, n));
  vec3 b = cross(n, t) * (vT.w < 0.0 ? -1.0 : 1.0);
  vec4 NM = texture(uNormalMap, vUV);
  vec2 nxy = NM.xy * 2.0 - 1.0;
  float rough = NM.z;
  int mat = vMat;
  // close-up grain the 2K atlas cannot hold (cloth weave, skin texture); fades out before it could shimmer
  vec2 tx = vUV * 2048.0;
  float px = max(fwidth(tx.x), fwidth(tx.y));          // atlas texels per screen pixel
  float micro = 1.0 - smoothstep(0.12, 0.3, px);
  if (micro > 0.0) {
    if (mat == 1 || mat == 2 || mat >= 9) {
      vec2 w = vec2(sin(tx.x * 7.0) * cos(tx.y * 3.5), sin(tx.y * 7.0) * cos(tx.x * 3.5));
      nxy += w * (mat == 1 || mat == 9 ? 0.1 : 0.14) * micro;
    } else if (mat == 0) {
      vec2 g = vec2(vnoise(tx * 3.1), vnoise(tx * 3.1 + 37.0)) - 0.5;
      nxy += g * 0.14 * micro; rough += (g.x + g.y) * 0.1 * micro;
    } else if (mat == 3) {
      nxy += (vec2(vnoise(tx * 2.3), vnoise(tx * 2.3 + 19.0)) - 0.5) * 0.2 * micro;
    }
  }
  vec3 tn = vec3(nxy, sqrt(max(0.04, 1.0 - dot(nxy, nxy))));
  n = normalize(t * tn.x + b * tn.y + n * tn.z);
  // the eye shaded as the ball it is: its mesh's normals all but face straight ahead, so a highlight or the sky's
  // reflection lit the whole eye or none of it, and it looked dead
  if (mat == 5 && uFaceOn > 0.5 && uEyeL.y > 0.0) n = normalize(vWorld - vEyeC);
  vec3 alb = A.rgb;
  float spec = 0.04, gloss = 10.0, wetK = 1.0;
  // team tint: the baked cloth is neutral grey with coloured dirt; only the grey takes the team camo
  float sat = max(alb.r, max(alb.g, alb.b)) - min(alb.r, min(alb.g, alb.b));
  float grey = 1.0 - smoothstep(0.035, 0.12, sat);
  float lum = dot(alb, vec3(0.3, 0.55, 0.15));
  // (9 and 10: cloth and webbing painted in colours of their own, a model made by hand: as painted on green land, and
  // the winter's or the desert's kit over it where everyone else wears that, its folds and wear kept)
  float own = mat >= 9 ? max(uSnow, uSand) : 0.0, worn = clamp(0.62 + lum * 1.9, 0.6, 1.25);
  if (mat == 1 || mat == 9) {   // camo fabric: four-tone disruptive pattern in the team palette, stuck to the cloth
    vec3 q = vRest * 8.0;
    q.xy += (vec2(vnoise(q.yz * 0.7 + 3.0), vnoise(q.zx * 0.7 + 9.0)) - 0.5) * 1.6;        // warp: no round blobs
    float n1 = vnoise(q.xy + q.z * 0.7), n2 = vnoise(q.zy * 1.6 + 5.0 + q.x * 0.5), n3 = vnoise(q.xz * 2.6 + 11.0 + q.y * 1.3);
    vec3 c = uCloth;
    c = mix(c, uCloth * vec3(1.45, 1.42, 1.2), smoothstep(0.52, 0.55, n1));
    c = mix(c, uCloth * vec3(0.42, 0.5, 0.4), smoothstep(0.57, 0.6, n2));
    c = mix(c, mix(uCloth, vec3(0.2, 0.14, 0.085), 0.72), smoothstep(0.66, 0.68, n3));
    if (uFaction == 1) {   // the Kessar Republic: tiger stripe - khaki-olive ground, brown-olive patches, black brush strokes running round the body
      vec3 r = vRest;
      float band = r.z * 26.0 + (vnoise(r.xy * 5.0 + r.z * 2.0) - 0.5) * 2.6 + (vnoise(vec2(r.x + r.y, r.z) * vec2(8.0, 2.5)) - 0.5) * 1.4;
      float row = floor(band * 0.5), st = abs(fract(band * 0.5) - 0.5) * 2.0;
      float run = vnoise(vec2((r.x - r.y) * 6.0 + row * 3.1, row * 1.7));   // each stroke broken into lengths along it
      float w = 0.3 + 0.2 * vnoise(vec2((r.x + r.y) * 18.0, row));          // a ragged width
      float dark = (1.0 - smoothstep(w - 0.05, w + 0.02, st)) * smoothstep(0.28, 0.36, run);
      vec3 t = vec3(0.52, 0.47, 0.3);   // (khaki: apart from the Vael greens at a distance)
      t = mix(t, vec3(0.27, 0.27, 0.14), smoothstep(0.46, 0.52, n2) * 0.9);   // olive-green blotches between the strokes
      c = mix(t, vec3(0.065, 0.06, 0.045), dark);
    }
    if (uSnow > 0.0) {   // winter: snow camouflage - off-white with grey and a few twig-brown blotches, a hint of the team
      vec3 w = mix(vec3(0.6, 0.62, 0.64), uCloth * 1.6, 0.1);
      w = mix(w, vec3(0.38, 0.4, 0.42), smoothstep(0.57, 0.6, n2));
      w = mix(w, vec3(0.3, 0.26, 0.2), smoothstep(0.7, 0.72, n3) * 0.8);
      c = mix(c, w, uSnow);
    }
    if (uSand > 0.0) {   // desert: three-colour sand camouflage - khaki ground, pale sand and brown blotches, a hint of the team
      vec3 w = mix(vec3(0.5, 0.42, 0.29), uCloth * 1.5, 0.12);
      w = mix(w, vec3(0.62, 0.55, 0.42), smoothstep(0.52, 0.55, n1));
      w = mix(w, vec3(0.34, 0.25, 0.16), smoothstep(0.6, 0.63, n2));
      c = mix(c, w, uSand);
    }
    alb = mat == 9 ? mix(alb, c * worn, own) : mix(alb, c * lum * 2.1, grey);
    spec = 0.03; gloss = 8.0;
  } else if (mat == 2 || mat == 10) {     // webbing / nylon kit
    vec3 kit = mix(mix(uGear, vec3(0.5, 0.51, 0.5), uSnow * 0.7), vec3(0.44, 0.37, 0.25), uSand * 0.7);
    alb = mat == 10 ? mix(alb, kit * worn, own * 0.85) : mix(alb, kit * lum * 2.1, grey);   // (winter: pale webbing; desert: tan)
    spec = 0.05; gloss = 14.0;
  } else if (mat == 7) {     // the shoulder tape, in the nation's flag colours (FACTIONS): stripes across it, ~3 cm a repeat
    float sz = fract(vRest.z * 33.0), mid = 1.0 - smoothstep(0.12, 0.18, abs(sz - 0.5));
    vec3 tape = uFaction == 1
      ? mix(mix(vec3(0.47, 0.13, 0.07), vec3(0.05, 0.045, 0.04), mid), vec3(0.86, 0.64, 0.16), smoothstep(0.4, 0.46, abs(sz - 0.5)))
      : mix(vec3(0.07, 0.15, 0.34), vec3(0.86, 0.84, 0.78), mid);
    alb = mix(alb, tape * (0.75 + 0.5 * lum), grey);
    spec = 0.05; gloss = 10.0;
  } else if (mat == 0) {     // skin
    spec = 0.2; gloss = 24.0; wetK = 0.5;
    if (uFaceOn < 0.5) alb = mix(vec3(lum), alb, 0.82) * 1.12;   // (as it was: the grade downstream is warm)
    else { alb = mix(vec3(lum), alb, 0.76) * 1.05; spec = 0.13; gloss = 15.0; }   // the skin's own colour, less what the warm sun and the grade add to it; a broad soft sheen, not plastic
  }
  else if (mat == 3) { spec = 0.09; gloss = 18.0; }                    // leather, rubber, patches
  else if (mat == 4) { spec = 0.45; gloss = 48.0; wetK = 0.3; }        // metal
  else if (mat == 5) { spec = 1.0; gloss = 90.0; wetK = 0.0; }         // eyes
  else if (mat == 6) {       // hair
    spec = 0.12; gloss = 30.0;
    // the cards' edges: the bake left pale colour where the alpha only just passes, which showed as white slivers
    // along the brows and hairline
    if (uFaceOn > 0.5) alb = min(alb, vec3(0.42)) * mix(0.45, 1.0, smoothstep(0.5, 0.85, A.a));
  }
  else if (mat == 8) { spec = 0.9; gloss = 120.0; wetK = 0.2; }        // lenses, plastic
  // the face, placed by the eyeballs' rest centres (rest space: x to the soldier's left, y up, forward -z)
  // The world on him, over what he wears (not skin, eyes or lenses): the desert's dust caked on boots and shins and
  // over the knees and a film of it everywhere; mud on the boots on wet ground, and down the front after lying in it;
  // snow lying on what faces up in the winter, thicker while it falls; and where he was hit, the cloth soaked dark.
  // In the rest frame (vRest: feet at 0, facing -z), so it stays put on the cloth as he moves
  if (mat != 0 && mat != 5 && mat != 8) {
    vec3 r = vRest;
    float nz = vnoise(vec2(r.x * 31.0 + r.z * 17.0, r.y * 27.0)) * 0.6 + vnoise(r.xy * 93.0 + r.z * 41.0) * 0.4;
    float boots = 1.0 - smoothstep(0.1, 0.5, r.y + (nz - 0.5) * 0.12);
    float front = smoothstep(0.01, -0.05, r.z);
    float knees = (1.0 - smoothstep(0.05, 0.13, abs(r.y - 0.5))) * front;
    float dust = uSand * clamp(boots + knees * 0.6 + 0.12, 0.0, 1.0) * smoothstep(0.3, 0.62, nz + boots * 0.25);
    alb = mix(alb, vec3(0.56, 0.47, 0.34) * (0.82 + 0.36 * nz), dust * 0.8);
    rough = mix(rough, 0.92, dust);
    float clean = (1.0 - uSnow) * (1.0 - uSand);
    float mud = clamp(clean * smoothstep(0.2, 0.7, uWet) * boots * 0.95 + uMud * front * (1.0 - smoothstep(1.2, 1.45, r.y)) * 0.9, 0.0, 1.0)
              * smoothstep(0.25, 0.55, nz + 0.15);
    alb = mix(alb, vec3(0.13, 0.1, 0.07) * (0.8 + 0.4 * nz), mud * 0.85);
    spec = mix(spec, 0.25, mud); gloss = mix(gloss, 30.0, mud);
    float snow = uSnow * (0.35 + 0.65 * clamp(uRain * 1.5, 0.0, 1.0)) * smoothstep(0.45, 0.85, n.y) * smoothstep(0.35, 0.6, nz + 0.1);
    alb = mix(alb, vec3(0.86, 0.89, 0.93), snow * 0.9);
    rough = mix(rough, 0.75, snow); wetK *= 1.0 - snow;
    for (int k = 0; k < 4; k++) {
      vec4 M = uMarks[k];
      if (M.w <= 0.0) continue;
      float d = length((r.xy - M.xy) * vec2(1.0, 0.85)) + (nz - 0.5) * 0.025;   // (across the body; front or back by z's sign, whatever the kit's depth)
      float side = smoothstep(0.0, 0.05, r.z * sign(M.z)) * M.w;
      float m = (1.0 - smoothstep(0.03, 0.07, d)) * side, halo = (1.0 - smoothstep(0.06, 0.11, d)) * side;
      alb = mix(alb, alb * vec3(0.55, 0.35, 0.3), halo * 0.6);   // (soaking out round it)
      alb = mix(alb, vec3(0.075, 0.012, 0.008), m * 0.92);           // (wet blood: near black, a deep red where the light catches it)
      spec = mix(spec, 0.55, m); gloss = mix(gloss, 60.0, m);
    }
  }
  float ao = 1.0, aoSpec = 1.0;
  float thin = 0.0, catchK = 0.0;   // (skin: how thin it is there, for the light through it; the eye: how open to the sky, for its catchlight)
  if (uFaceOn > 0.5 && (mat == 0 || mat == 5)) {
    vec3 mid = (uEyeL + uEyeR) * 0.5, f = vRest - mid;
    vec3 eyeC = f.x > 0.0 ? uEyeL : uEyeR;
    vec3 pe = vRest - eyeC;
    float dE = length(pe);
    vec2 uv = f.xy;
    float fwd = -f.z;
    float head = smoothstep(-0.16, -0.13, f.y);                       // above the jaw's underside
    float front = smoothstep(-0.072, -0.037, fwd) * head * (1.0 - smoothstep(0.07, 0.085, f.y));   // the face, not the ears or scalp
    if (mat == 0) {
      // its own skin: brightness, a ruddy or sallow cast (most in the cheeks and nose), sun on the face, grime
      float zone = max(1.0 - smoothstep(0.0, 0.03, length(vec2(abs(f.x) - 0.042, f.y + 0.035))), 1.0 - smoothstep(0.0, 0.022, length(vec2(f.x, f.y + 0.03))));
      float headN = smoothstep(-0.26, -0.2, f.y);
      alb *= mix(1.0, uFaceTone.x, headN);
      alb *= 1.0 + uFaceTone.y * vec3(0.1, -0.035, -0.06) * headN * (0.35 + 0.65 * zone * front);
      alb *= mix(vec3(1.0), vec3(0.94, 0.84, 0.75), uFaceTone.z * headN);
      float seed = uFacePaint.z;
      float g = smoothstep(0.58, 0.85, vnoise(uv * 26.0 + seed * 1.7) * 0.7 + vnoise(uv * 70.0 - seed) * 0.3);
      alb = mix(alb, alb * vec3(0.55, 0.48, 0.4), g * uFaceTone.w * head);
      // the eyes sit in their sockets: shade under the brow and round the eye, the lids' red rims eased
      float sock = (1.0 - smoothstep(0.016, 0.034, dE)) * (0.75 + 0.25 * smoothstep(-0.012, 0.012, pe.y)) * (1.0 - uFaceMade);
      // the ears (out at the sides, a little below the eyes, well behind them) and the nose's tip and wings: thin
      // enough for the sun to shine through
      float ear = smoothstep(0.055, 0.068, abs(f.x)) * (1.0 - smoothstep(0.025, 0.05, abs(f.y + 0.02))) * smoothstep(-0.03, -0.07, fwd);
      float nose = (1.0 - smoothstep(0.01, 0.022, abs(f.x))) * (1.0 - smoothstep(0.012, 0.028, abs(f.y + 0.036))) * smoothstep(0.0, 0.02, fwd);
      thin = max(ear, nose * 0.6);
      ao = 1.0 - 0.26 * sock * front; aoSpec = ao;
      float rim = 1.0 - smoothstep(0.0165, 0.022, dE);
      float red = 1.0 - smoothstep(0.42, 0.6, alb.g / max(alb.r, 1e-3));
      alb = mix(alb, vec3(dot(alb, vec3(0.3, 0.55, 0.15))) * vec3(1.32, 0.98, 0.84), rim * red * 0.6);
      // camouflage cream, in the team's colours (snow: white), rubbed thin and off in places
      int style = int(uFacePaint.x + 0.5);
      if (style > 0) {
        // laid on by fingers: the pattern's coordinates warped a little, its edges soft and torn, streaked along the stroke
        vec2 q = uv + (vec2(vnoise(uv * 16.0 + seed), vnoise(uv * 16.0 + seed + 7.0)) - 0.5) * 0.022;
        float rag = vnoise(q * 70.0 + seed) - 0.5, pm = 0.0, lt = 0.0;
        if (style == 1) {          // three or four broad stripes slanting across the face
          float an = 0.35 + fract(seed * 0.37) * 0.5, sx = fract(seed * 0.71) > 0.5 ? 1.0 : -1.0;
          float t = q.y * cos(an) + q.x * sx * sin(an), along = q.x * sx * cos(an) - q.y * sin(an);
          float w = sin(t * 52.0 + seed + rag * 1.6);
          float streak = 0.7 + 0.3 * vnoise(vec2(along * 22.0, t * 160.0) + seed);
          pm = smoothstep(-0.05, 0.4, w) * streak; lt = smoothstep(-0.35, -0.7, w);
        } else if (style == 2) {   // the whole face dark, the hollows (sockets, under the cheekbones and nose) lighter
          float hol = max(1.0 - smoothstep(0.016, 0.034, dE), max(1.0 - smoothstep(0.0, 0.022, length(vec2(abs(q.x) - 0.04, q.y + 0.06))), 1.0 - smoothstep(0.0, 0.014, length(vec2(q.x, q.y + 0.058)))));
          hol = smoothstep(0.15, 0.7, hol + rag * 0.5);
          pm = (1.0 - hol) * (0.8 + 0.2 * vnoise(q * 40.0 + seed)); lt = hol;
        } else if (style == 3) {   // a band across the eyes, temple to temple
          pm = 1.0 - smoothstep(0.016, 0.03, abs(q.y + 0.004 + rag * 0.014));
        } else {                   // two or three fingers drawn back across each cheek
          float x = abs(q.x), y = q.y + 0.03 + (x - 0.03) * 0.25;
          float fing = sin(y * 260.0 + rag) * 0.5 + 0.5, rows = 1.0 - smoothstep(0.008, 0.022, abs(y + 0.008));
          float run = smoothstep(0.008, 0.024, x) * (1.0 - smoothstep(0.05 + rag * 0.02, 0.075 + rag * 0.02, x));
          pm = smoothstep(0.25, 0.6, fing) * rows * run;
        }
        float thick = smoothstep(0.15, 0.6, vnoise(q * 28.0 + seed * 3.1) * 0.65 + vnoise(q * 110.0) * 0.35 + uFacePaint.y - 0.4);
        vec3 dark = mix(vec3(0.035, 0.04, 0.032), uCloth * 0.5, 0.45);
        vec3 light = mix(uCloth * 1.25, vec3(0.62, 0.64, 0.6), uSnow);
        dark = mix(dark, vec3(0.5, 0.52, 0.5), uSnow * 0.6);
        float on = head * smoothstep(-0.132, -0.062, fwd) * (1.0 - smoothstep(0.075, 0.09, f.y));   // (thinning toward the ears)
        float cover = pm * thick * on, lcov = lt * uFacePaint.w * thick * on;
        float grain = 0.88 + 0.24 * vnoise(q * 150.0);
        alb = mix(alb, light * grain, lcov * 0.8);
        alb = mix(alb, dark * grain, cover * 0.9);
        rough = mix(rough, 0.62, max(cover, lcov));   // greasepaint: a dull sheen
      }
    } else {
      // the eye: the upper lid and lashes shade its top, the corners sink into the socket, the white is never paper-white
      vec3 ne = pe / max(dE, 1e-4);
      float lidSh = smoothstep(0.0, 0.45, ne.y), corner = smoothstep(0.35, 0.6, abs(ne.x)), low = smoothstep(-0.15, -0.42, ne.y);
      ao = (1.0 - 0.45 * lidSh) * (1.0 - 0.3 * corner) * (1.0 - 0.3 * low) * 0.95;   // (at 0.6 and 0.9 the white under the lid had gone a dead grey)   // (the lower lid's rim shades the white below the iris too)
      aoSpec = 1.0 - 0.75 * lidSh;
      alb *= 0.9;
      // the iris's rim: a dark ring where it meets the white (the limbus - what makes an eye read as an eye, and
      // younger, livelier), the iris a little darker toward it; the eye looks along -z at rest, the iris ~30 degrees across
      float fe = -ne.z, limb = 1.0 - smoothstep(0.0, 0.035, abs(fe - 0.865));
      alb *= (1.0 - 0.55 * limb) * mix(1.0, 0.85, smoothstep(0.87, 0.93, fe) * (1.0 - smoothstep(0.93, 0.98, fe)));
      catchK = 1.0 - 0.55 * lidSh;   // (the lid's shade dims the catchlight, never quite kills it: it sits just under the lid)
    }
  }
  // the baked roughness shapes the highlight: 0.55 is each material's own default
  rough = clamp(rough, 0.04, 1.0);
  gloss *= exp2((0.55 - rough) * 4.0);
  spec *= mix(1.7, 0.45, smoothstep(0.2, 0.9, rough));
  if (mat != 5) wetten(alb, spec, gloss, uWet * wetK * 0.7);
  // lighting: as shade(), plus light wrapping through skin, and the sky mirrored at grazing angles
  // (skin facing away from the sun looks up its shadow a little toward the sun: the head's own back mustn't hide the
  // light that comes through an ear. One lookup: ANGLE compiles every call inline)
  float sh = shadowAt(wp + uSunDir * (mat == 0 ? 0.22 * clamp(0.2 - dot(n, uSunDir), 0.0, 1.0) : 0.0), n);
  float ndl = dot(n, uSunDir);
  roomLight(wp, n);
  vec3 amb = (mix(uAmbGnd, uAmbSky, n.y * 0.5 + 0.5) + uFlashAmb) * gAmbK + gAmbAdd;
  vec3 dif = vec3(max(ndl, 0.0));
  if (mat == 0) {            // subsurface: red light travels furthest round the terminator
    vec3 wrap = vec3(0.32, 0.19, 0.13);   // (redder, a face under a noon sun - nearly all of it at the terminator - went orange)
    dif = clamp((ndl + wrap) / (1.0 + wrap), 0.0, 1.0);
    dif *= dif * (3.0 - 2.0 * dif) * 0.25 + 0.75;
  }
  if (wp.y < WATER_Y + 0.02) {
    float d = max(0.0, WATER_Y - wp.y), k = exp(-d * 0.45);
    sh *= k * (0.6 + 1.0 * caustics(wp) * smoothstep(0.05, 0.8, d) * exp(-d * 0.25));
    amb *= mix(vec3(0.35, 0.6, 0.55), vec3(0.8, 0.95, 0.9), k);
  }
  // skin: the light that scatters under it reddens the shadow's soft edge
  vec3 shc = mat == 0 && uFaceOn > 0.5 ? vec3(sh, pow(sh, 1.35), pow(sh, 1.7)) : vec3(sh);
  vec3 col = alb * (amb * ao + uSunColor * dif * shc * mix(1.0, ao, 0.6));
  vec3 v = normalize(uCamPos - wp), h = normalize(v + uSunDir);
  float ndv = max(dot(n, v), 0.0);
  col += uSunColor * pow(max(dot(n, h), 0.0), gloss) * spec * sh * max(ndl, 0.0) * aoSpec;
  float fres = pow(1.0 - ndv, 5.0), smoothK = (1.0 - rough) * (1.0 - rough);
  vec3 r = reflect(-v, n);
  vec3 env = r.y > 0.0 ? skyColor(normalize(vec3(r.x, max(r.y, 0.04), r.z))) : uAmbGnd * 1.5;
  col += env * (0.04 + fres * 0.5) * smoothK * (mat == 5 ? 1.1 : mat == 4 || mat == 8 ? 2.0 : 1.0) * mix(1.0, aoSpec, 0.7);
  if (mat == 0 && uFaceOn > 0.5) col += alb * amb * pow(1.0 - ndv, 3.0) * 0.3 * ao;   // the fine down on skin catches the light at its edges
  if (mat == 0) {   // backscatter: sunlight through thin skin - the ears, the nose, every edge of the face - glowing red with the sun behind it
    vec3 tv = -normalize(uSunDir + n * 0.35);
    float back = pow(clamp(dot(v, tv), 0.0, 1.0), 4.0), th = max(thin, 0.5 * pow(1.0 - ndv, 3.0));   // (the general term at the silhouette's very edge only: wider, it reddened the whole face)
    col += alb * vec3(1.0, 0.3, 0.13) * uSunColor * back * th * sh * 1.1;
  }
  if (mat == 5) {   // the cornea: the sky above caught in it, small and bright, and the sun's glint - what makes an eye look wet and alive
    // (a small spot, not a band: reflecting the whole sky band over the eye had silvered it blind)
    vec3 kd = normalize(vec3(v.x, 0.0, v.z) + vec3(0.0, 0.7, 0.0));   // the sky up behind whoever looks at him
    col += skyColor(kd) * pow(max(dot(r, kd), 0.0), 36.0) * catchK * 1.7;   // (~1.5 mm across on the cornea: tighter, it was under a pixel at arm's length)
    col += uSunColor * pow(max(dot(r, uSunDir), 0.0), 900.0) * 4.0 * sh * catchK;
  }
  // cloth and webbing catch the sky along their edges (the nap of the weave scatters it back at grazing angles): the
  // soft rim that lifts a figure off what's behind it - in shade a soldier had been one flat dark shape. Most where
  // the surface faces the sky at all, none from below
  if (mat == 1 || mat == 2) col += alb * uAmbSky * pow(1.0 - ndv, 2.5) * 0.55 * ao * smoothstep(-0.35, 0.45, n.y);
  col += pointLights(alb, n, wp);
  outColor = vec4(fog(lodTint(col), wp), 1.0);
}`;

export const SKIN_DEPTH_FS = /* glsl */ `
in vec3 vWorld; in vec3 vN; in vec4 vT; in vec2 vUV; in vec3 vRest; flat in int vMat;
uniform sampler2D uAlbedo;
out vec4 o;
void main(){ if (texture(uAlbedo, vUV).a < 0.5) discard; o = vec4(1); }`;
