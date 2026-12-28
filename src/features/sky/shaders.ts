import type { SkyParams } from "./sky-params"
import { DROPS } from "./stir"

export type SkyUniformKind = "f" | "c" | "k"
export type SkyUniformSlot = readonly [key: keyof SkyParams, kind: SkyUniformKind]

/** The tunable params fed to the shader: `f` is a float, `c` a hex color sent as vec3, `k` one sent in OKLab. */
export const SKY_UNIFORM_SLOTS: readonly SkyUniformSlot[] = [
  ["pixel", "f"], ["dotMin", "f"], ["dotMax", "f"], ["levels", "f"],
  ["scale", "f"], ["warp", "f"], ["drift", "f"], ["density", "f"], ["threshold", "f"], ["softness", "f"],
  ["band", "f"], ["bandAngle", "f"], ["bandOffset", "f"], ["bandWidth", "f"], ["haze", "f"],
  ["stars", "f"], ["twinkle", "f"], ["starDrift", "f"], ["spikeWidth", "f"],
  ["parallax", "f"], ["lens", "f"], ["lensRadius", "f"], ["lensPush", "f"], ["rippleSpeed", "f"],
  ["vignette", "f"], ["grain", "f"],
  ["voidColor", "c"], ["starColor", "c"],
  ["filmTurn", "f"], ["filmZones", "f"], ["filmBands", "f"], ["filmWhiteFrom", "f"], ["filmWhiteTo", "f"],
  ["filmDim", "f"], ["filmRise", "f"], ["filmGlow", "f"],
  ["filmSkyColor", "k"], ["filmLeafColor", "k"], ["filmRoseColor", "k"], ["filmPearlColor", "k"],
]

export const uniformName = (key: string) => "u" + key[0].toUpperCase() + key.slice(1)

// One oversized triangle covers the screen; no vertex buffer needed.
export const SKY_VERTEX = `#version 300 es
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

/** The uniforms every pass declares; the renderer feeds them by name and a program ignores the ones it does not use. */
const declarations = (slots: readonly SkyUniformSlot[], texture: number) => `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uRes;
uniform float uDpr;
uniform float uTime;
uniform vec2 uPointer;
uniform float uPointerOn;
// How the gas is drawn (texture.ts). It never changes in a visit, so a sky only carries the code of its own.
const float TEXTURE = ${texture.toFixed(1)};
// The hand on the gas (stir.ts): how far it drags it (CSS px, y up), how much it stirs it now, and which way round.
uniform vec4 uStir;
// What it leaves behind: where, when and how strong.
uniform int uDrops;
uniform vec4 uDrop[${DROPS}];
uniform vec2 uLook;
// How far the sky was moved (CSS px, y up) and the first cell of its grid that shows. Positions are all the sky's own.
uniform vec2 uPan;
uniform vec2 uCellFrom;
uniform int uSparkCount;
uniform vec4 uSpark[16];
uniform vec4 uSparkB[16];
uniform vec4 uRipple[4];
// The ways shots took through the dust: from and to, when each one left and how long it flew.
uniform int uPartCount;
uniform vec4 uPart[10];
uniform vec2 uPartAt[10];
uniform vec4 uPlanet;
uniform vec3 uStarTints[4];
uniform int uAnchorCount;
uniform int uFocusIndex;
uniform float uFocusAmount;
uniform float uFocusTime;
uniform float uFocusMotion;
uniform vec4 uFocusFx;
uniform vec4 uFocusArms;
uniform vec4 uOrb;
uniform vec3 uOrbColor;
uniform float uOrbFringe;
uniform vec4 uOrbLens;
// The density of the gas that gives half of its light right now (gas-body.ts).
uniform float uBody;
${slots.map(([key, kind]) => `uniform ${kind === "f" ? "float" : "vec3"} ${uniformName(key)};`).join("\n")}

float hash12(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float bayer4(vec2 c){
  vec2 m = mod(c, 4.0);
  int i = int(m.x) + int(m.y) * 4;
  int b[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(b[i]) + 0.5) / 16.0;
}
// Sparkle color by exact index into the preset's four tints, never blended.
vec3 starTint(float idx){
  return uStarTints[int(clamp(floor(idx + 0.5), 0.0, 3.0))];
}
vec2 shift(float depth){
  return floor(uLook * uParallax * depth * 28.0);
}

`

const CELL_STRUCT = `// Everything that is the same across one cell of the grid: the gas (or the planet over it) as a background and a dot.
struct CellLook {
  vec3 bg;
  vec3 dots;
  // The dot's size, as a whole step of uLevels.
  float level;
  // How much of the small stars shows over it; zero over the planet, and only there.
  float starKeep;
  // One bit per sparkle that reaches this cell.
  uint sparks;
  // For the textures: a coordinate that runs across the gas, in lines, and how it grows from one cell to the next.
  float phase;
  vec2 slope;
};
`

// The gas and the planet: some twenty octaves of noise, and the same result for every pixel of a cell.
const CELL_LOOK = `float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i), b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0)), d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p){
  float s = 0.0, a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = r * p * 2.03 + 17.1; a *= 0.5; }
  return s / 0.96875;
}
const int MAX_RIPPLES = 4;
// What the textures are drawn from, left by field(): the gas before it is cut into a density, its place once the hand has
// moved it, its two smooth warps, and how much the hand is here.
float gRaw;
vec2 gAt;
vec2 gFold;
float gNear;
// Waves on the veil: they carry contours of their own, so they show over the void too.
float gWave;
// How much of the gas the clearings of the stars, the orb and a focused star leave.
float gOpen;
// A few octaves of it, with the first two alone on the way. A film is smooth: it only needs three.
const int OCTAVES = TEXTURE > 2.5 ? 3 : 4;
float fbmFold(vec2 p, out float fold){
  float s = 0.0, a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < OCTAVES; i++) { s += a * vnoise(p); if (i == 1) fold = s / 0.75; p = r * p * 2.03 + 17.1; a *= 0.5; }
  return s / (TEXTURE > 2.5 ? 0.875 : 0.9375);
}
// The gas at a place: its density, the haze around it, and which part of the cloud it is, for its hue.
vec3 field(vec2 pos, vec2 resCss){
  float minSide = min(resCss.x, resCss.y);
  vec2 uv = (pos - 0.5 * resCss) / minSide;
  vec2 p = uv * uScale + uLook * uParallax * 0.05;

  // A peeking orb holds the cursor light back around itself: the pointer sits on the orb while it is
  // captured, and that lamp would brighten the white gas right behind it and dull its preview.
  vec2 toO = pos - uOrb.xy;
  float shield = uOrbLens.w * (1.0 - smoothstep(uOrbLens.y * 1.35, max(uOrbLens.z, uOrbLens.y * 1.35 + 1.0), length(toO)));
  vec2 toP = pos - uPointer;
  float lamp = exp(-dot(toP, toP) / (uLensRadius * uLensRadius)) * uPointerOn;
  lamp *= 1.0 - shield;
  gNear = 0.0;
  gWave = 0.0;
  if (TEXTURE > 0.5) {
    // The hand adds no gas of its own: it moves what is there, and only while it moves.
    lamp = 0.0;
    float hold = exp(-dot(toP, toP) / (TEXTURE > 1.5 && TEXTURE < 2.5 ? 16900.0 : 12100.0)) * (1.0 - shield);
    gNear = uStir.z * exp(-dot(toP, toP) / 7800.0) * (1.0 - shield);
    vec2 moved = -uStir.xy * hold * (TEXTURE > 2.5 ? 0.3 : 1.0);
    if (TEXTURE > 1.5 && TEXTURE < 2.5) {
      float a = uStir.w * hold;
      moved += mat2(cos(a), sin(a), -sin(a), cos(a)) * toP - toP;
    }
    if (TEXTURE > 2.5) for (int i = 0; i < uDrops; i++) {
      vec4 drop = uDrop[i];
      float age = uTime - drop.z;
      if (drop.w <= 0.0 || age < 0.0 || age > 1.5) continue;
      vec2 dv = pos - drop.xy;
      float reach = 111.0 + age * 110.0;
      if (dot(dv, dv) > reach * reach) continue;
      float dist = length(dv);
      float q = (dist - 20.0 - age * 110.0) / 38.0;
      float swell = exp(-q * q) * drop.w * (1.0 - age / 1.5) * smoothstep(0.0, 0.15, age);
      moved += dv / max(dist, 1.0) * sin(q * 2.0) * swell * 14.0;
      gWave = max(gWave, swell);
    }
    p += moved / minSide * uScale;
  }
  p += toP / minSide * lamp * uLensPush * uScale;

  float ring = 0.0;
  for (int i = 0; i < MAX_RIPPLES; i++) {
    vec4 r = uRipple[i];
    float age = uTime - r.z;
    if (r.w <= 0.0 || age < 0.0 || age > 2.4) continue;
    vec2 dv = pos - r.xy;
    float dist = length(dv);
    float w = 14.0 + age * 26.0;
    float q = (dist - age * uRippleSpeed) / w;
    float k = exp(-q * q) * (1.0 - age / 2.4) * r.w;
    ring += k;
    // Lines show a push far more than dots do.
    p += dv / max(dist, 1.0) * k * (TEXTURE > 0.5 ? 0.05 : 0.12);
  }

  float t = uTime * uDrift;
  vec2 q2;
  float n;
  if (TEXTURE > 0.5) {
    q2 = vec2(fbmFold(p + vec2(0.0, t * 0.7), gFold.x), fbmFold(p + vec2(5.2, 1.3) - t * 0.5, gFold.y));
    float low;
    // The veil is folded only by the smooth part of the warp, or its contours would be a coast and not a film.
    n = fbmFold(p + uWarp * (TEXTURE > 2.5 ? gFold : q2) + vec2(t * 0.4, -t * 0.25), low);
    if (TEXTURE > 2.5) n = mix(n, low, 0.92);
  } else {
    q2 = vec2(fbm(p + vec2(0.0, t * 0.7)), fbm(p + vec2(5.2, 1.3) - t * 0.5));
    n = fbm(p + uWarp * q2 + vec2(t * 0.4, -t * 0.25));
  }

  vec2 dir = vec2(cos(uBandAngle), sin(uBandAngle));
  float along = dot(uv, dir);
  float across = dot(uv, vec2(-dir.y, dir.x)) - uBandOffset - 0.22 * sin(along * 2.3 + t * 3.0) - (q2.x - 0.5) * 0.35;
  float river = exp(-across * across / (uBandWidth * uBandWidth));

  float raw = n + river * uBand * 0.5 + (uDensity - 0.5) * 0.5;
  float d = smoothstep(uThreshold, uThreshold + uSoftness, raw);
  gRaw = raw;
  gAt = p;
  // A shock ring lights the texture as it goes by, thinly.
  gWave = max(gWave, ring * 0.9);
  if (TEXTURE < 2.5) gNear = max(gNear, ring * 0.55);
  d = clamp(d + lamp * uLens * 0.45 + ring * (TEXTURE > 0.5 ? 0.22 : 0.55), 0.0, 1.0);
  // Focusing a star dims the gas (not the stars) by up to 40%.
  // The gas also thins around a peeking orb, so the window reads against the dark.
  float gasDim = (1.0 - 0.4 * uFocusAmount) * (1.0 - 0.8 * shield);
  // The gas is as cool as the orb, so it parts around it, as it does around a star: the orb keeps its own dark.
  gasDim *= 1.0 - uOrb.w * 0.92 * (1.0 - smoothstep(uOrb.z * 0.9, uOrb.z * 2.1 + 1.0, length(toO)));
  d *= gasDim;
  gOpen = gasDim;

  for (int i = 0; i < 16; i++) {
    if (i >= uSparkCount) break;
    vec4 s = uSpark[i];
    vec4 b = uSparkB[i];
    float dist = length(pos - s.xy - shift(1.2));
    // A smooth clearing, not a glow: the gas thins around each star so it reads against it.
    float halo = max(b.w * 3.2 + s.z * 0.16, 10.0) * (1.0 + b.z * 0.6);
    // Past 4 halos it takes under 2e-7. The cut is that far out, not at 1/255, because the gas is quantized
    // into levels after this and a small step here could flip a whole dot.
    if (dist > 4.0 * halo) continue;
    float grow = smoothstep(0.0, 0.6, uTime - s.w);
    float clear = exp(-(dist * dist) / (halo * halo)) * 0.95 * grow;
    d -= clear;
    gOpen -= clear * 2.1;
  }

  float hz = smoothstep(0.25, 0.75, n + river * 0.25) * uHaze * gasDim;
  float tone = TEXTURE > 0.5
    ? vnoise(p * 0.45 + vec2(11.0, -3.0) + t * 0.2) * 0.7 + 0.15
    : fbm(p * 0.45 + vec2(11.0, -3.0) + t * 0.2);
  // Broad and slow, and mostly out of noise the gas already paid for.
  return vec3(clamp(d, 0.0, 1.0), hz, tone - 0.5 + (q2.y - 0.5) * 0.6);
}

// OKLab to the screen's sRGB. What a screen cannot show is cut to the nearest it can.
vec3 srgbOf(vec3 lab){
  vec3 c = vec3(
    lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z,
    lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z,
    lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z);
  c = c * c * c;
  c = clamp(vec3(
    dot(c, vec3(4.0767416621, -3.3077115913, 0.2309699292)),
    dot(c, vec3(-1.2684380046, 2.6097574011, -0.3413193965)),
    dot(c, vec3(-0.0041960863, -0.7034186147, 1.7076147010))), 0.0, 1.0);
  return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
// Gas as a thin film that splits the light. Along turn the hue goes light blue, green, pink and round again, holding each
// one and crossing softly into the next. Green and pink would meet in beige, so some light blue takes them through a cold
// pearl. The densest gas gives all of them back together, as white.
// Its thickness is counted in bodies: 1 is as dense as the gas that gives half of the light right now.
vec3 filmLab(float thick, float turn){
  vec3 w = max(1.0 - abs(mod(turn * 3.0 - vec3(0.0, 1.0, 2.0) + 1.5, 3.0) - 1.5), 0.0);
  w = w * w * (3.0 - 2.0 * w);
  vec3 split = uFilmSkyColor * w.x + uFilmLeafColor * w.y + uFilmRoseColor * w.z;
  split = mix(split, uFilmSkyColor, w.y * w.z * 1.6);
  // No lighter than the color itself until it goes white: past that a screen has no light blue, only cyan.
  vec3 color = split * (mix(uFilmDim, split.x, smoothstep(0.0, uFilmRise, thick)) / split.x);
  return mix(color, vec3(uFilmPearlColor.x, uFilmPearlColor.yz + color.yz * 0.12), smoothstep(uFilmWhiteFrom, uFilmWhiteTo, thick));
}

// Which sparkles can change a pixel of this cell. Two reaches count: the thin rays, as long as they are, and around the
// star the glow, until it is under half of 1/255 (exp(-5.75) * 0.6). Both take the star at its largest (the pop at birth
// overshoots by 5%) and leave room for the cell's own size. The focused star swells, stretches its rays and scatters
// motes, so it is never left out.
uint sparksNear(vec2 cellC, float px){
  uint near = 0u;
  vec2 sh = shift(1.2);
  float room = px * 0.5 + uSpikeWidth * 0.5 + 0.5;
  for (int i = 0; i < 16; i++) {
    if (i >= uSparkCount) break;
    vec4 s = uSpark[i];
    vec4 b = uSparkB[i];
    vec2 d = abs(cellC - s.xy - sh);
    float grown = 1.06 * (1.0 + b.z * 0.6);
    float core = b.w * grown * (i < uAnchorCount ? 1.3 : 1.0);
    float rays = max(s.z * grown, 1.0) + room;
    float glow = max(max(core * 1.4, 1.0) * 5.75, s.z * grown * 0.25) + room * 1.5;
    bool onRay = min(d.x, d.y) < room && max(d.x, d.y) < rays;
    if (i == uFocusIndex || onRay || dot(d, d) < glow * glow) near |= 1u << uint(i);
  }
  return near;
}

// Behind a shot the dust stands aside and comes back: how open it is here, and how much is piled up on the edge.
vec2 parted(vec2 pos){
  vec2 found = vec2(0.0);
  for (int i = 0; i < 10; i++) {
    if (i >= uPartCount) break;
    vec4 way = uPart[i];
    vec2 d = way.zw - way.xy;
    float along = clamp(dot(pos - way.xy, d) / max(dot(d, d), 1.0), 0.0, 1.0);
    float age = uTime - uPartAt[i].x - along * uPartAt[i].y;
    if (age < 0.0) continue;
    float width = mix(8.0, 18.0, smoothstep(0.0, 0.3, age));
    float dist = length(pos - way.xy - d * along);
    float open = smoothstep(0.0, 0.06, age) * (1.0 - smoothstep(0.3, 1.05, age));
    float edge = (dist - width) / 5.0;
    found = max(found, vec2(open * (1.0 - smoothstep(width * 0.5, width, dist)), open * exp(-edge * edge)));
  }
  return found;
}

// The gas as a texture sees it: its light as a level of 63, its color, never white, and the share of it left in the air.
CellLook textured(CellLook look, vec3 g, float thick, float dith){
  // Measured in bodies, like the film: at a moment of thin gas its lines are as lit as those of a cloud. The hand lights
  // what little there is anywhere, so it is never over nothing.
  float gas = smoothstep(0.56, 1.12, gRaw) / (uBody + 0.16) + gNear * (TEXTURE > 1.5 && TEXTURE < 2.5 ? 0.66 : 0.95) + (TEXTURE > 2.5 ? gWave * 0.55 : 0.0);
  // Its loose outskirts are left out: past the cloud there is void, with room for what lives in it.
  float light = smoothstep(0.1, 0.8, gas) * clamp(gOpen, 0.0, 1.0);
  // Along the light that is seen, so each color has its share of it: pink on the rim, then green, then light blue, and
  // in its body light blue or pink by the part of the cloud.
  float turn = 0.8 + g.z * 0.42 - light * (TEXTURE > 1.5 ? 0.96 : 0.86);
  look.level = floor(light * 63.0 + 0.5);
  if (TEXTURE > 1.5 && TEXTURE < 2.5) {
    // Characters: streams along the flow, each with a crest one character wide where there is gas enough.
    float off = abs(look.phase - floor(look.phase + 0.5)) * uPixel / max(length(look.slope), 0.04);
    float ink = light * (1.0 - 0.86 * smoothstep(0.0, 30.0, off)) + gNear * 0.1;
    // Which way the flow goes here, across the slope of its lines: flat, up, upright or down.
    float way = atan(-look.slope.x, look.slope.y);
    float along = mod(floor(way / 0.7854 + 0.5), 4.0);
    look.level = ink < 0.07 ? 0.0 : ink < 0.12 ? 1.0 : ink < 0.18 ? 2.0 : ink < 0.6 ? (along < 0.5 && ink > 0.46 ? 10.0 : 3.0 + along)
      : ink < 0.74 ? 7.0 : ink < 0.87 ? 8.0 : 9.0;
  }
  look.dots = srgbOf(filmLab(uFilmWhiteFrom, turn));
  look.bg = vec3(uPixel / max(length(look.slope), 0.03));
  // On a phone the bands of the veil are narrower, or they would fill twice the share of the screen.
  if (TEXTURE > 2.5) look.bg /= clamp(min(uRes.x, uRes.y) / uDpr / 640.0, 0.6, 1.0);
  look.starKeep = max(1.0 - light * 0.35, 0.002);
  return look;
}
// The lines a texture is drawn with: how far across them this place is.
float linesAt(){
  // As far apart on a phone as on a desk: fewer lines, not thinner ones.
  float many = clamp(min(uRes.x, uRes.y) / uDpr / 900.0, 0.5, 1.4);
  vec2 dir = vec2(-sin(uBandAngle), cos(uBandAngle));
  // Mostly straight across the river of gas, so its folds bend the strands but seldom close them into rings.
  float strands = dot(gAt, dir) * 1.15 + gFold.x * 1.3 + gFold.y * 0.8;
  return TEXTURE < 1.5 ? strands * 44.0 * many : TEXTURE < 2.5 ? strands * 4.6 * many : gRaw * (3.0 + 12.0 * many) + gWave * 1.1;
}

CellLook cellLook(vec2 cell, vec2 resCss){
  float px = max(uPixel, 1.0);
  vec2 cellC = (cell + 0.5) * px;
  float L = max(uLevels, 2.0);
  float dith = bayer4(cell);

  vec3 g = field(cellC, resCss);
  CellLook look;
  look.level = floor(g.x * L + dith);
  // Characters take four cells each and are read from the first: what is said of it holds for them all.
  look.sparks = TEXTURE > 1.5 && TEXTURE < 2.5 ? sparksNear((floor(cell / 2.0) * 2.0 + 1.0) * px, px * 2.0) : sparksNear(cellC, px);
  float hq = floor(g.y * 3.0 + dith) / 3.0;
  // The density itself, not its dithered level: the level sizes the dot, and its color never jumps from a cell to the next.
  float thick = g.x / uBody;
  vec3 lab = filmLab(thick, uFilmTurn + g.z * uFilmZones + thick * uFilmBands);
  // Where there is only haze it is a cold breath of light blue, whatever the gas beside it does. Thin gas is few dots,
  // each one as light as its color is: dimmed, pink would go to wine and green to moss.
  vec3 haze = vec3(0.115 + 0.075 * hq, uFilmSkyColor.yz * (0.1 + 0.08 * hq));
  look.bg = max(uVoidColor, srgbOf(mix(haze * 0.85, lab * uFilmGlow, smoothstep(0.0, 0.3, g.x))));
  look.dots = max(uVoidColor, srgbOf(look.level < 0.5 ? haze * 1.4 : lab));
  look.starKeep = 1.0 - g.x * 0.55;
  look.phase = 0.0;
  look.slope = vec2(0.0);
  if (TEXTURE > 0.5) {
    float lines = linesAt();
    look.phase = mod(lines, 32.0);
    look.slope = CELLS ? vec2(dFdx(lines), dFdy(lines)) : vec2(0.0);
    if (!CELLS) {
      field(cellC + vec2(px, 0.0), resCss);
      look.slope.x = linesAt() - lines;
      field(cellC + vec2(0.0, px), resCss);
      look.slope.y = linesAt() - lines;
      field(cellC, resCss);
    }
    look = textured(look, g, thick, dith);
  }
  if (uPartCount > 0) {
    vec2 part = parted(cellC);
    if (TEXTURE > 1.5 && TEXTURE < 2.5) look.level = part.x > 0.35 ? 0.0 : part.y > 0.45 && look.level > 0.5 ? 8.0 : look.level;
    else look.level = min(floor(look.level * (1.0 - part.x) + step(0.5, look.level) * part.y * (TEXTURE > 0.5 ? 14.0 : 2.4)), TEXTURE > 0.5 ? 63.0 : L);
    if (TEXTURE < 0.5) look.bg = mix(look.bg, uVoidColor, part.x * 0.8);
    look.starKeep = max(look.starKeep * (1.0 - part.x), 0.002);
  }

  if (uPlanet.w > 0.5) {
    vec2 pc = uPlanet.xy + shift(0.8);
    float R = uPlanet.z;
    vec2 dc = cellC - pc;
    // Among characters it needs a line of void round it to be a ball.
    if (TEXTURE > 1.5 && TEXTURE < 2.5 && length(dc) < R + 16.0) look.level = 0.0;
    if (length(dc) < R) {
      vec2 n2 = dc / R;
      float z = sqrt(max(1.0 - dot(n2, n2), 0.0));
      float lit = clamp(dot(vec3(n2, z), normalize(vec3(-0.45, 0.55, 0.7))), 0.0, 1.0);
      float surf = fbm(vec2(n2.x * 1.4 + uTime * 0.015, n2.y * 4.2) * 1.6 + 9.0);
      float pd = clamp(lit * 1.05 - smoothstep(0.55, 0.75, surf) * 0.45 * (1.0 - lit * 0.5) + 0.05, 0.0, 1.0);
      look.level = floor(pd * L + dith);
      // A pearl: its color slides across the ball and along its bands, and only its lit side is white.
      vec3 pearl = filmLab(pd * uFilmWhiteTo * 1.1, uFilmTurn + 0.55 * surf + 0.22 * (n2.x - n2.y));
      look.bg = max(uVoidColor, srgbOf(pearl * mix(0.3, 0.55, pd)));
      look.dots = srgbOf(pearl);
      if (TEXTURE > 0.5) {
        // Lighter gas, lighter planet: its day side is color with a white edge, not a white disc.
        look.dots = srgbOf(filmLab(pd * uFilmWhiteTo * 0.88, uFilmTurn + 0.6 * surf + 0.3 * (n2.x - n2.y) - 0.1));
        if (TEXTURE > 1.5 && TEXTURE < 2.5) {
          look.level = pd < 0.12 ? 1.0 : pd < 0.26 ? 2.0 : pd < 0.42 ? 3.0 : pd < 0.58 ? 10.0 : pd < 0.74 ? 7.0 : pd < 0.9 ? 8.0 : 9.0;
        }
      }
      look.starKeep = 0.0;
    }
  }
  return look;
}
`

// One texel per cell, in an integer format, which WebGL2 can always draw to (float formats need an extension). The two
// colors go as half floats: eleven bits, eight times finer than the screen shows, and every quantization is already behind
// them. The last word is whole numbers: the dot's level, how much of the stars shows and the sparkles that reach the cell.
const WRITE_CELL = `uvec4 writeCell(CellLook look){
  // A texture's lines take the room of the background, which is then a share of the dots' light.
  if (TEXTURE > 0.5) {
    uvec2 slope = uvec2(clamp(look.slope * 0.25 + 0.5, 0.0, 1.0) * 1023.0 + 0.5);
    return uvec4(
      packHalf2x16(look.dots.rg), packHalf2x16(vec2(look.dots.b, look.bg.r)),
      (min(uint(look.phase * 128.0), 4095u) << 20) | (slope.x << 10) | slope.y,
      (uint(look.level) << 26) | (uint(look.starKeep * 1023.0 + 0.5) << 16) | look.sparks);
  }
  return uvec4(
    packHalf2x16(look.bg.rg), packHalf2x16(vec2(look.bg.b, look.dots.r)), packHalf2x16(look.dots.gb),
    (uint(look.level) << 26) | (uint(look.starKeep * 1023.0 + 0.5) << 16) | look.sparks);
}
`
const READ_CELL = `uniform highp usampler2D uCells;
CellLook readCell(ivec2 cell){
  uvec4 t = texelFetch(uCells, cell, 0);
  vec2 a = unpackHalf2x16(t.x), b = unpackHalf2x16(t.y), c = unpackHalf2x16(t.z);
  float level = float(t.w >> 26), starKeep = float((t.w >> 16) & 1023u) / 1023.0;
  if (TEXTURE > 0.5) return CellLook(
    vec3(b.y), vec3(a, b.x), level, starKeep, t.w & 65535u,
    (float(t.z >> 20) + 0.5) / 128.0, vec2(float((t.z >> 10) & 1023u), float(t.z & 1023u)) / 1023.0 * 4.0 - 2.0);
  return CellLook(vec3(a, b.x), vec3(b.y, c), level, starKeep, t.w & 65535u, 0.0, vec2(0.0));
}
`

/** The textures, at a pixel: lines followed from the middle of the cell with their slope, so they are finer than a cell and join. */
const WOVEN = `
// One stroke of a character, as thick as a line of small text.
float ink(float dist){ return clamp(1.05 - dist, 0.0, 1.0); }
float glyph(float which, vec2 q){
  vec2 a = abs(q);
  float box = step(a.x, 3.6) * step(a.y, 3.6);
  if (which < 1.5) return ink(length(q) - 0.35);
  if (which < 2.5) return ink(length(vec2(q.x, a.y - 2.2)) - 0.3);
  if (which < 3.5) return ink(a.y) * box;
  if (which < 4.5) return ink(abs(q.x - q.y) * 0.7071) * box;
  if (which < 5.5) return ink(a.x) * step(a.y, 4.4);
  if (which < 6.5) return ink(abs(q.x + q.y) * 0.7071) * box;
  if (which < 7.5) return ink(min(a.x, a.y)) * box;
  if (which < 8.5) return ink(min(min(a.x, a.y), abs(a.x - a.y) * 0.7071)) * box;
  if (which < 9.5) return ink(min(abs(a.x - 1.8), abs(a.y - 1.8))) * step(max(a.x, a.y), 4.2);
  return ink(abs(a.y - 1.9)) * box;
}
vec3 woven(CellLook look, vec2 css, vec2 cell, vec2 f, float px){
  if (look.level < 0.5) return uVoidColor;
  float light = look.level / 63.0;
  if (TEXTURE > 1.5 && TEXTURE < 2.5) {
    vec2 q = css - (floor(cell * 0.5) * 2.0 + 1.0) * px;
    float which = look.level;
    vec3 tone = which > 9.5 || which < 7.5 ? look.dots : mix(look.dots, uStarColor, which > 8.5 ? 0.92 : 0.5);
    return mix(uVoidColor, tone, glyph(which, q) * (which < 1.5 ? 0.6 : which < 2.5 ? 0.75 : 0.95));
  }
  // What the lines leave in the air between them: hardly anything.
  vec3 air = mix(uVoidColor, look.dots, 0.04 * light * light);
  // look.bg is how far one line is from the next here, in CSS px.
  float apart = look.bg.r;
  if (TEXTURE < 1.5) {
    // Filaments: each strand has its own light and shows only once there is gas enough for it, and a few are white.
    float at = look.phase + dot(look.slope, f);
    float id = floor(at + 0.5);
    float on = 1.5 - abs(at - id) * apart;
    if (on <= 0.0) return air;
    // 19 of every 32, near the golden ratio: neighbours never look alike, and it comes round just as the count of lines does.
    float own = fract(id * 0.59375);
    on = clamp(on - 0.65 + 0.65 * own * own, 0.0, 1.0) * clamp((light - own * 0.7) * 3.3, 0.0, 1.0) * (0.5 + 0.5 * own);
    // Four in 32 go white where the gas is dense, and three are pink wherever they are.
    vec3 tone = own > 0.87 ? mix(look.dots, uStarColor, clamp(light * 2.0 - 0.7, 0.0, 0.9)) : own > 0.77 ? uStarTints[2] * 0.92 : look.dots;
    return mix(air, tone, on);
  }
  // Veil: each contour is an edge of white that breaks into light blue, green and pink on the side the gas thins, in dots
  // half the size of the halftone's.
  vec2 dotAt = (step(0.0, f) - 0.5) * 0.5;
  float at = look.phase + dot(look.slope, dotAt);
  float id = ceil(at);
  float strong = light * (fract(id * 0.25) < 0.1 ? 1.0 : 0.55);
  // As wide as there is gas, but never into the next contour.
  float s = (id - at) * max(apart / (9.0 + 18.0 * strong), 1.39);
  if (s > 1.0) return air;
  // Where the film is flat it has no edge to break at.
  float r = (0.285 - 0.13 * s) * (0.6 + 0.4 * light) * min(1.9 - apart * 0.02, 1.0);
  f -= dotAt;
  if (r < 0.0 || dot(f, f) > r * r) return air;
  // The stars' tints, a little deeper: here they are edges, and lie side by side.
  vec3 tone = uStarTints[s < 0.14 ? 3 : s < 0.38 ? 0 : s < 0.62 ? 1 : 2];
  return mix(air, s < 0.14 ? tone : tone * (0.35 + 0.65 * tone), 0.3 + 0.62 * strong);
}
`

const screenMain = (source: "cells" | "field") => `${WOVEN}
// Erratic pixel motes around the focused star: they scatter, then converge and settle by about 1.2 s.
float focusParticles(vec2 css, vec2 c, float T, float px){
  float conv = smoothstep(0.1, 1.2, T);
  float hit = 0.0;
  for (int j = 0; j < 7; j++) {
    float fj = float(j);
    float h1 = hash12(vec2(fj, 3.7));
    float h2 = hash12(vec2(fj, 8.1));
    float h3 = hash12(vec2(fj, 1.3));
    // Speed, direction and radius change in hashed steps, so the orbit never feels mechanical.
    float seg = floor(T * (2.0 + 3.0 * h2));
    float kick = (hash12(vec2(fj + seg * 0.37, 5.5)) - 0.5) * 6.0 * (1.0 - conv);
    float ang = h1 * 6.283 + T * (2.5 + 5.0 * h2) * (h3 > 0.5 ? 1.0 : -1.0) + kick;
    float wander = 1.0 + 0.5 * sin(T * (5.0 + 7.0 * h3) + fj * 2.1) * (1.0 - conv);
    float r0 = (60.0 + 110.0 * h1) * wander;
    float rs = (40.0 + 24.0 * h2) * (1.0 + 0.08 * sin(T * (1.7 + h3) + fj));
    vec2 pp = c + vec2(cos(ang), sin(ang)) * mix(r0, rs, conv);
    vec2 dc = floor(pp / px) - floor(css / px);
    hit = max(hit, step(max(abs(dc.x), abs(dc.y)), 0.5));
  }
  return hit;
}

void main(){
  vec2 resCss = uRes / uDpr;
  vec2 css = gl_FragCoord.xy / uDpr - uPan;
  float px = max(uPixel, 1.0);
  vec2 cell = floor(css / px);
  vec2 f = fract(css / px) - 0.5;
  float L = max(uLevels, 2.0);
  float dith = bayer4(cell);

  CellLook look = ${source === "cells" ? "readCell(ivec2((TEXTURE > 1.5 && TEXTURE < 2.5 ? floor(cell / 2.0) * 2.0 : cell) - uCellFrom))" : "cellLook(cell, resCss)"};
  vec3 col;
  if (TEXTURE > 0.5 && (look.starKeep > 0.0 || (TEXTURE > 1.5 && TEXTURE < 2.5))) col = woven(look, css, cell, f, px);
  else {
    float size = sqrt(min(look.level / L, 1.0));
    float radius = look.starKeep > 0.0 ? mix(uDotMin, uDotMax, size) : mix(0.2, TEXTURE > 0.5 ? 0.46 : 0.62, size);
    vec3 bg = TEXTURE > 0.5 ? mix(uVoidColor, look.dots, 0.09) : look.bg;
    col = mix(bg, look.dots, step(length(f), radius));
  }

  vec3 starAcc = vec3(0.0);
  float starA = 0.0;
  for (int l = 0; l < 3; l++) {
    float fl = float(l);
    float depth = 0.3 + fl * 0.4;
    float gpx = px * (l == 2 ? 2.0 : 1.0);
    vec2 sp = css + shift(depth) + vec2(0.0, floor(uTime * uStarDrift * depth));
    vec2 id = floor(sp / gpx);
    vec2 fr = fract(sp / gpx) - 0.5;
    float prob = uStars * (l == 0 ? 0.009 : l == 1 ? 0.014 : TEXTURE > 0.5 ? 0.006 : 0.01);
    float h = hash12(id + fl * 71.3);
    if (h > 1.0 - prob) {
      // Over a texture the dust comes in patches of 40 cells, some full and some all but empty: about half of it, and calm
      // places between (the same stars as in loose-stars.ts).
      if (TEXTURE > 0.5) {
        float full = hash12(floor(id / (l == 2 ? 20.0 : 40.0)) + 191.0);
        if (h <= 1.0 - prob * min(1.5 * full * full, 1.0)) continue;
      }
      float h2 = hash12(id * 1.7 + 3.1 + fl);
      float tw = 0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * uTwinkle * (0.6 + h2 * 2.5) + h2 * 40.0));
      // The few near ones left are steady lights.
      if (TEXTURE > 0.5 && l == 2) tw = 0.5 + 0.5 * tw;
      float rad = l == 2 ? 0.42 : 0.26 + h2 * 0.22;
      float m = step(length(fr), rad);
      // The far layer stays porcelain; nearer ones pick one of the four exact star tints.
      vec3 sc = l == 0 ? uStarColor : starTint(floor(h2 * 4.0));
      starAcc = max(starAcc, sc * m * tw);
      starA = max(starA, m * tw);
    }
  }
  col = mix(col, starAcc / max(starA, 1e-3), starA * look.starKeep);

  vec2 sh = shift(1.2);
  // Most cells have no sparkle near, and skip the loop altogether.
  if (look.sparks != 0u) for (int i = 0; i < 16; i++) {
    if ((look.sparks & (1u << uint(i))) == 0u) continue;
    vec4 s = uSpark[i];
    vec4 b = uSparkB[i];
    float age = uTime - s.w;
    if (age < 0.0) continue;
    float grow = smoothstep(0.0, 0.55, age) * (1.0 + 0.3 * exp(-age * 3.0) * sin(age * 13.0));
    float tw = 0.84 + 0.16 * sin(uTime * uTwinkle * 1.7 + b.y);
    float fl = 1.0 + b.z * 0.6;
    float anchor = i < uAnchorCount ? 1.0 : 0.0;
    // Only the focused anchor gets the entropic reveal; reduced motion leaves uFocusMotion at 0.
    float amt = i == uFocusIndex ? uFocusAmount : 0.0;
    float mot = uFocusMotion * smoothstep(0.0, 0.25, amt);
    float flick = mix(1.0, uFocusFx.x, mot);
    vec4 arms = mix(vec4(1.0), uFocusArms, mot);
    float reach = s.z * grow * tw * fl * (1.0 + 0.4 * mot);
    float core = b.w * grow * fl * (1.0 + 0.3 * anchor) * mix(1.0, uFocusFx.y, mot);
    vec3 tint = starTint(b.x);
    vec2 c = s.xy + sh;
    vec2 d = css - c;
    float th = uSpikeWidth * 0.5 + 0.25;
    float rx = reach * (d.x >= 0.0 ? arms.x : arms.y);
    float ry = reach * (d.y >= 0.0 ? arms.z : arms.w);
    float hx = step(abs(d.y), th) * pow(max(1.0 - abs(d.x) / max(rx, 1.0), 0.0), 1.1);
    float vy = step(abs(d.x), th) * pow(max(1.0 - abs(d.y) / max(ry, 1.0), 0.0), 1.1);
    vec2 rd = vec2(d.x + d.y, d.x - d.y) * 0.7071;
    float diag = step(0.5, core / px - 1.5) * 0.45 * max(
      step(abs(rd.y), th) * pow(max(1.0 - abs(rd.x) / max(reach * 0.22, 1.0), 0.0), 2.0),
      step(abs(rd.x), th) * pow(max(1.0 - abs(rd.y) / max(reach * 0.22, 1.0), 0.0), 2.0));
    col = mix(col, tint, clamp(max(max(hx, vy), diag) * (1.0 + 0.25 * anchor) * flick, 0.0, 1.0));
    float hp = px * 0.5;
    vec2 dcell = (floor(css / hp) + 0.5) * hp - (floor(c / hp) + 0.5) * hp;
    float disc = step(length(dcell), core);
    float glow = exp(-length(d) / max(core * 1.4, 1.0)) * (1.0 - disc);
    col += tint * glow * (0.35 + 0.25 * anchor) * flick;
    col = mix(col, uStarColor, disc * mix(1.0, 0.35 + 0.65 * flick, mot));
    float crossMask = max(step(abs(d.y), th) * step(abs(d.x), core * 0.85),
                          step(abs(d.x), th) * step(abs(d.y), core * 0.85));
    col = mix(col, uStarColor, crossMask * disc * 0.9);
    if (mot > 0.0) {
      float motes = focusParticles(css, c, uFocusTime, px);
      col = mix(col, mix(tint, uStarColor, 0.3), motes * mot * smoothstep(0.0, 0.2, uFocusTime));
    }
  }

  // The memory orb: a soft halftone glow. Each color channel falls off at its own radius, and a thin ring
  // splits the same way, which fringes the rim like a lens. Nothing here is a hard edge.
  if (uOrb.w > 0.001) {
    float od = length(css - uOrb.xy);
    float R = uOrb.z;
    if (od < R * 2.6) {
      vec3 x = vec3(od) / (R * vec3(1.0 - uOrbFringe, 1.0, 1.0 + uOrbFringe));
      vec3 halo = exp(-x * x * 2.4);
      // The same ordered dither and dot growth as the gas, so the glow shares the sky's texture.
      float oq = clamp(floor(halo.g * L + dith) / L, 0.0, 1.0);
      float oDot = step(length(f), mix(uDotMin, uDotMax, sqrt(oq))) * step(0.01, oq);
      float kc = od / (R * 0.38);
      float core = exp(-kc * kc);
      vec3 hot = mix(uOrbColor, uStarColor, 0.32);
      // Once the lens opens, the soft glow steps back and the lens takes over the middle.
      float pk = uOrbLens.x;
      col += halo * uOrbColor * (0.42 * uOrb.w) * (1.0 - 0.45 * pk);
      col = mix(col, mix(uOrbColor, hot, core), oDot * clamp(halo.g * 1.5, 0.0, 1.0) * 0.5 * uOrb.w);
      col += hot * core * (0.22 * uOrb.w) * (1.0 - pk);
      vec3 q = (vec3(od) - R * vec3(0.82, 0.875, 0.93)) / (R * 0.08);
      col += exp(-q * q) * mix(uOrbColor, vec3(1.0), 0.45) * (0.14 * uOrb.w) * (1.0 - pk);
    }

    // The lens: a smooth glass sphere onto the memories dimension, drawn over the halftone. Inside it is
    // the deep near-black void with a faint violet cast, a few round motes at three depths and two tiny
    // orbs in the orb's own colors, all seen through the sphere (fresnel rim, specular, chromatic fringe).
    // Nothing here is dithered: it reads as another, smoother world than the halftone around it.
    float Rl = uOrbLens.y;
    vec2 oc = css - uOrb.xy;
    float lr = length(oc) / max(Rl, 1.0);
    if (uOrbLens.x > 0.001 && Rl > 1.0 && lr < 1.1) {
      vec2 n2 = oc / Rl;
      float zz = sqrt(max(1.0 - dot(n2, n2), 0.0));
      // The glass bends the view toward the rim, so the world inside looks curved.
      vec2 view = n2 * (1.0 + 0.45 * (1.0 - zz));
      vec3 lensCol = vec3(0.016, 0.012, 0.036);
      lensCol += vec3(0.34, 0.29, 0.67) * 0.14 * (1.0 - smoothstep(0.0, 1.25, length(view - vec2(0.05, -0.12))));
      // Round dust motes: three layers, deeper ones smaller, dimmer and slower, with a hint of parallax.
      float motes = 0.0;
      for (int k = 0; k < 3; k++) {
        float fk = float(k);
        float depth = 0.35 + 0.325 * fk;
        vec2 pq = view * (2.3 + 1.2 * fk) + uLook * (0.35 * depth) + vec2(uTime * (0.05 + 0.035 * fk), -uTime * (0.03 + 0.02 * fk)) + fk * 7.3;
        vec2 cellId = floor(pq);
        vec2 fr = fract(pq);
        float h0 = hash12(cellId + fk * 31.0);
        float h1 = hash12(cellId * 1.3 + 4.7 + fk);
        float h2 = hash12(cellId * 0.7 + 9.1 + fk);
        vec2 mc = 0.3 + 0.4 * vec2(h1, h2) + 0.06 * vec2(sin(uTime * 0.6 + h0 * 6.283), cos(uTime * 0.5 + h1 * 6.283));
        float mr = (0.05 + 0.05 * h2) * (0.55 + 0.75 * depth);
        float md = length(fr - mc);
        motes += step(0.42, h0) * exp(-(md * md) / (mr * mr)) * (0.2 + 0.55 * depth);
      }
      lensCol += vec3(0.78, 0.82, 1.0) * motes * 0.6;
      // Two tiny orbs in the orb palette drift through the dimension.
      vec3 tiny = vec3(0.0);
      for (int k = 0; k < 2; k++) {
        float fk = float(k);
        float ang = uTime * (0.23 + 0.11 * fk) + fk * 3.1;
        vec2 oc2 = vec2(cos(ang), sin(ang * 1.3 + fk)) * (0.36 + 0.14 * fk) + uLook * (0.05 * (1.0 + fk));
        float r2 = 0.085 - 0.025 * fk;
        vec2 dv = view - oc2;
        float dd2 = dot(dv, dv);
        vec3 tc = k == 0 ? uOrbColor : uOrbColor.gbr;
        float body = 1.0 - smoothstep(r2 * 0.55, r2, sqrt(dd2));
        tiny += tc * (body * 0.9 + exp(-dd2 / (r2 * r2 * 5.0)) * 0.35) + vec3(1.0) * exp(-dd2 / (r2 * r2 * 0.25)) * 0.22;
      }
      lensCol += tiny;
      // Fresnel: the glass brightens toward its rim, in the orb's own light.
      float fresnel = pow(1.0 - zz, 3.0);
      lensCol += mix(uOrbColor, vec3(1.0), 0.3) * fresnel * 0.42;
      // Chromatic fringe: the rim splits into three rings, one per channel, just like the glow's.
      vec3 rc = vec3(0.975) - vec3(1.3, 0.65, 0.0) * uOrbFringe;
      vec3 rq = (vec3(lr) - rc) / 0.055;
      lensCol += exp(-rq * rq) * mix(uOrbColor, vec3(1.0), 0.4) * 0.3;
      // Specular: a soft highlight up and to the left, and a faint bounce light opposite.
      vec2 hv = n2 - vec2(-0.36, 0.4);
      vec2 bv = n2 - vec2(0.44, -0.44);
      lensCol += vec3(1.0) * (exp(-dot(hv, hv) / 0.01) * 0.55 + exp(-dot(hv, hv) / 0.14) * 0.07);
      lensCol += uOrbColor * exp(-dot(bv, bv) / 0.03) * 0.14;
      float lensMask = (1.0 - smoothstep(0.93, 1.0, lr)) * clamp(uOrbLens.x * uOrb.w, 0.0, 1.0);
      col = mix(col, lensCol, lensMask);
    }
  }

  vec2 vu = gl_FragCoord.xy / uRes - 0.5;
  col *= 1.0 - uVignette * (1.0 + 0.35 * uFocusAmount) * smoothstep(0.35, 0.95, length(vu * vec2(uRes.x / uRes.y, 1.0) * 1.1));
  col += (hash12(floor(css) + fract(uTime) * 91.0) - 0.5) * uGrain;
  frag = vec4(max(col, vec3(0.0)), 1.0);
}`

/** The whole sky in one pass, with the gas worked out again for every pixel: for a GPU that cannot do the two passes. */
export function buildSkyFragment(slots: readonly SkyUniformSlot[] = SKY_UNIFORM_SLOTS, texture = 0): string {
  return `${declarations(slots, texture)}out vec4 frag;
const bool CELLS = false;
${CELL_STRUCT}${CELL_LOOK}${screenMain("field")}`
}

/** First pass: the gas and the planet, one texel per cell of the grid. */
export function buildCellFragment(slots: readonly SkyUniformSlot[] = SKY_UNIFORM_SLOTS, texture = 0): string {
  return `${declarations(slots, texture)}out uvec4 frag;
const bool CELLS = true;
${CELL_STRUCT}${CELL_LOOK}${WRITE_CELL}
void main(){
  frag = writeCell(cellLook(floor(gl_FragCoord.xy) + uCellFrom, uRes / uDpr));
}`
}

/** Second pass: every screen pixel, reading its cell from the first and drawing the stars, sparkles and orb over it. */
export function buildScreenFragment(slots: readonly SkyUniformSlot[] = SKY_UNIFORM_SLOTS, texture = 0): string {
  return `${declarations(slots, texture)}out vec4 frag;
${CELL_STRUCT}${READ_CELL}${screenMain("cells")}`
}
