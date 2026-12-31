import { COMET_WAY } from "./comets"
import { DUST_ROUND } from "./far"
import { SPARKS, TONES } from "./galaxies"
import { DEBRIS, PLANET_ART } from "./planet-glsl"
import { f, GAS, LUMPS, PUSHES } from "./gas-glsl"
import { PLANET_IDS } from "./planets"
import { PUSH } from "./push"
import type { SkyParams } from "./sky-params"

export type SkyUniformKind = "f" | "c"
export type SkyUniformSlot = readonly [key: keyof SkyParams, kind: SkyUniformKind]

/** The tunable params fed to the shader: `f` is a float, `c` a hex color sent as vec3. */
export const SKY_UNIFORM_SLOTS: readonly SkyUniformSlot[] = [
  ["pixel", "f"], ["dotMin", "f"], ["dotMax", "f"], ["levels", "f"],
  ["stars", "f"], ["twinkle", "f"], ["starDrift", "f"], ["spikeWidth", "f"],
  ["parallax", "f"], ["rippleSpeed", "f"],
  ["vignette", "f"], ["grain", "f"],
  ["voidColor", "c"], ["starColor", "c"],
]

export const uniformName = (key: string) => "u" + key[0].toUpperCase() + key.slice(1)

// One oversized triangle covers the screen; no vertex buffer needed.
export const SKY_VERTEX = `#version 300 es
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

/** The uniforms every pass declares; the renderer feeds them by name and a program ignores the ones it does not use. */
const declarations = (slots: readonly SkyUniformSlot[]) => `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uRes;
uniform float uDpr;
uniform float uTime;
// The hand in the gas (stir.ts): where it is, how far it drags it (CSS px, y up) and how much it stirs it now.
uniform vec2 uPointer;
uniform vec3 uStir;
// The rings it leaves: where, when and how strong.
uniform vec4 uRing[${PUSH.rings}];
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
// Each planet: where it is, its radius, and whether any of it is in the view.
uniform vec4 uPlanet[${PLANET_IDS.length}];
// How far its name goes from each star that has one, to its left and to its right.
uniform vec2 uName[16];
// A comet: its head, how long its tail is, and how much of it there is.
uniform vec4 uComet;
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

// The sky has no end and a float does: positions are counted from an origin near the view, and this says where in the grid
// that is (far.ts).
uniform vec2 uFarCell;
// The cell of a small star, whose own cells are "wide" of the grid's, wherever it is counted from.
vec2 dustCell(vec2 id, float wide){
  id += uFarCell / wide;
  float round = ${DUST_ROUND.toFixed(1)} / wide;
  return id - round * floor(id / round + 0.5);
}

${LUMPS}`

const CELL_STRUCT = `// What the first pass works out once per cell of the grid, and the second draws: a square of one flat tone.
struct Cell {
  vec3 col;
  // How much of its cell the square takes on each side; 0 is void.
  float side;
  // Which planet may be seen in it, counted from 1.
  int planet;
  // Whether any small star touches it, and how much of it shows over the gas.
  bool dust;
  float starKeep;
  // One bit per sparkle that reaches this cell.
  uint sparks;
};
`

// Where the dust is, for both passes.
const SHARED = `// The dust: three layers of small stars, each on a grid of its own that leans and drifts by its depth.
float dustWide(int l){ return l == 2 ? 2.0 : 1.0; }
vec2 dustShift(int l){
  float depth = 0.3 + float(l) * 0.4;
  return shift(depth) + vec2(0.0, floor(uTime * uStarDrift * depth));
}
// Whether a cell of a layer holds a star. They come in patches of 40 cells, some full and some all but empty, with calm
// places between (the same stars as in loose-stars.ts).
bool dusty(vec2 id, int l){
  float prob = uStars * (l == 0 ? 0.009 : l == 1 ? 0.014 : 0.006);
  float h = hash12(id + float(l) * 71.3);
  if (h <= 1.0 - prob) return false;
  float full = hash12(floor(id / (l == 2 ? 20.0 : 40.0)) + 191.0);
  return h > 1.0 - prob * min(1.5 * full * full, 1.0);
}
`

// The gas and what else is made of whole cells: the same for every pixel of one.
const CELL_LOOK = `${PUSHES}${GAS}${DEBRIS}
// How much of the gas is left here: it makes room for the stars and their names, the memory star and the planets.
float roomAt(vec2 pos, float shield){
  // Focusing a star dims the gas (not the stars), and it thins around a peeking orb.
  float light = (1.0 - 0.4 * uFocusAmount) * (1.0 - 0.8 * shield);
  light *= 1.0 - uOrb.w * 0.94 * (1.0 - smoothstep(uOrb.z * 0.9, uOrb.z * 1.9 + 1.0, length(pos - uOrb.xy)));
  for (int i = 0; i < ${PLANET_IDS.length}; i++) {
    vec4 planet = uPlanet[i];
    if (planet.w > 0.5) light *= smoothstep(planet.z + 4.0, planet.z + 26.0, length(pos - planet.xy - shift(0.8)));
  }
  for (int i = 0; i < 16; i++) {
    if (i >= uSparkCount) break;
    vec4 s = uSpark[i];
    vec4 b = uSparkB[i];
    vec2 off = pos - s.xy - shift(1.2);
    if (i < uAnchorCount) {
      // A name is as clear as its star: a lane of void along it.
      vec2 past = vec2(off.x - clamp(off.x, -uName[i].x, uName[i].y), off.y);
      light *= smoothstep(14.0, 46.0, length(past));
    }
    // A smooth clearing, not a glow: the gas thins around each star so it reads against it. A small one takes hardly any.
    float halo = max(b.w * 3.2 + s.z * 0.16, 10.0) * (1.0 + b.z * 0.6) * (i < uAnchorCount ? 1.0 : 0.45);
    float dist = length(off);
    if (dist > 4.0 * halo) continue;
    light *= 1.0 - min(exp(-(dist * dist) / (halo * halo)) * 2.0 * smoothstep(0.0, 0.6, uTime - s.w), 1.0);
  }
  return light;
}
// The few stars drawn in whole cells: a plus here and there, and small clusters. x is the side of the square, y its tint.
vec2 starCell(vec2 cell){
  cell += uFarCell;
  vec2 block = floor(cell / 24.0);
  float h = hash12(block + 401.0);
  if (h > 0.9) {
    vec2 at = 4.0 + floor(vec2(hash12(block + 17.0), hash12(block + 29.0)) * 16.0);
    vec2 d = abs(cell - block * 24.0 - at);
    // One in four is larger.
    float arm = h > 0.975 ? 2.0 : 1.0;
    if (min(d.x, d.y) < 0.5 && max(d.x, d.y) < arm + 0.5) return vec2(d.x + d.y < 0.5 ? 0.84 : 0.62 - 0.17 * (d.x + d.y - 1.0), floor(fract(h * 71.0) * 4.0));
  }
  block = floor(cell / 64.0);
  h = hash12(block + 733.0);
  if (h > 0.6) {
    float wide = 5.0 + 12.0 * fract(h * 37.0);
    vec2 at = 20.0 + floor(vec2(hash12(block + 41.0), hash12(block + 53.0)) * 24.0);
    float far = length((cell - block * 64.0 - at) * vec2(1.0, 1.4)) / wide;
    if (far < 1.0) {
      float grain = hash12(cell + 91.0);
      if (grain > 0.6 + 0.4 * sqrt(far)) return vec2(0.24 + 0.5 * fract(grain * 57.0) * (1.0 - 0.6 * far), floor(fract(grain * 131.0) * 4.0));
    }
  }
  return vec2(0.0);
}
// A comet goes down to the left, and its tail breaks up behind it: how large its cell is, and how far along it is.
vec2 cometCell(vec2 pos, float dith){
  vec2 off = pos - uComet.xy;
  float along = dot(off, vec2(${f(COMET_WAY[0])}, ${f(COMET_WAY[1])})) / uComet.z;
  float across = abs(dot(off, vec2(${f(-COMET_WAY[1])}, ${f(COMET_WAY[0])}))) / max(uPixel, 1.0);
  if (along < -0.03 || along > 1.0 || across > 0.7 + 1.5 * (1.0 - along)) return vec2(0.0);
  float body = (1.0 - along * along) * uComet.w * (1.0 - 0.24 * across);
  return body > dith * 0.9 ? vec2(0.25 + 0.7 * body, along) : vec2(0.0);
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

Cell cellLook(vec2 cell){
  float px = max(uPixel, 1.0);
  vec2 cellC = (cell + 0.5) * px;
  float dith = bayer4(cell);
  Cell look = Cell(vec3(0.0), 0.0, 0, true, 1.0, 0u);

  // A peeking orb holds the hand back around itself: the pointer sits on the orb while it is captured.
  float shield = uOrbLens.w * (1.0 - smoothstep(uOrbLens.y * 1.35, max(uOrbLens.z, uOrbLens.y * 1.35 + 1.0), length(cellC - uOrb.xy)));
  vec3 push = pushed(cellC, shield);
  vec3 way = uPartCount > 0 ? parted(cellC) : vec3(0.0);
  float room = roomAt(cellC, shield) * (1.0 - way.z);
  // It leans without steps: the cells stay where they are, and a step would change them all at once.
  Gas gas = gasAt(cellC - push.xy - way.xy * ${f(PUSH.partPush)} - uLook * uParallax * 14.0);
  // What the hand and a ring do is seen in the size of the cells that are there: they never make any.
  vec2 toP = cellC - uPointer;
  float near = uStir.z * exp(-dot(toP, toP) / ${f(PUSH.glowReach ** 2)}) * (1.0 - shield) * ${f(PUSH.glow)};
  float body = clamp(gas.body, 0.0, 1.0) * room;
  if (body > 0.05 + 0.2 * dith) {
    look.col = toneOf(gas, dith);
    look.side = clamp((0.2 + 0.74 * smoothstep(0.0, 0.85, body)) * (1.0 + near + 0.35 * push.z), 0.0, 0.96);
    // A spark among the magenta and the blue, one cell in hundreds.
    if (gas.held < 0.05 && gas.ramp < 2.5 && hash12(cell + uFarCell + 7.0) > 0.984) look.col = uTones[${TONES.length - SPARKS.length} + int(hash12(cell + uFarCell + 13.0) > 0.7)];
  }
  look.starKeep = 1.0 - smoothstep(0.02, 0.2, gas.body * room);
  if (uPartCount > 0) look.starKeep *= 1.0 - way.z;

  if (look.side == 0.0 && gas.body < 0.03) {
    vec2 warm = debris(cellC);
    vec2 star = starCell(cell);
    if (warm.x > 0.0) {
      look.side = warm.x * (1.0 - way.z);
      look.col = uTones[${TONES.length - SPARKS.length} + int(warm.y)];
    } else if (star.x > 0.0 && room > 0.6) {
      look.side = star.x * (1.0 - way.z);
      look.col = starTint(star.y) * 0.86;
    }
  }
  if (uComet.w > 0.0 && room > 0.9) {
    vec2 comet = cometCell(cellC, dith);
    if (comet.x > look.side) {
      look.side = comet.x;
      look.col = comet.y < 0.2 ? uStarColor : comet.y < 0.55 ? uStarTints[0] : uTones[19];
    }
  }

  for (int i = 0; i < ${PLANET_IDS.length}; i++) {
    vec4 planet = uPlanet[i];
    if (planet.w > 0.5 && length(cellC - planet.xy - shift(0.8)) < planet.z * planet.w + px) {
      look.planet = i + 1;
      // Only the ring of one goes past its body, and the sky is seen beside it.
      if (length(cellC - planet.xy - shift(0.8)) < planet.z) look.starKeep = 0.0;
    }
  }
  look.sparks = sparksNear(cellC, px);
  // The grids of the dust are not this one: a cell lies over up to four of each.
  if (CELLS) {
    look.dust = false;
    for (int l = 0; l < 3; l++) {
      vec2 low = cell * px + dustShift(l) + 0.02;
      float wide = dustWide(l), side = wide * px;
      vec2 a = dustCell(floor(low / side), wide), b = dustCell(floor((low + px - 0.04) / side), wide);
      look.dust = look.dust || dusty(a, l) || dusty(b, l) || dusty(vec2(a.x, b.y), l) || dusty(vec2(b.x, a.y), l);
    }
  }
  return look;
}
`

// One texel per cell, in an integer format, which WebGL2 can always draw to (float formats need an extension): the tone and
// the side of its square, then whether any dust touches it, its planet, how much of the dust shows and the sparkles that reach it.
const WRITE_CELL = `uvec2 writeCell(Cell look){
  uvec3 c = uvec3(look.col * 255.0 + 0.5);
  return uvec2(
    c.r | (c.g << 8) | (c.b << 16) | (uint(look.side * 255.0 + 0.5) << 24),
    (look.dust ? 1u << 31 : 0u) | (uint(look.planet) << 27) | (uint(look.starKeep * 1023.0 + 0.5) << 16) | look.sparks);
}
`
const READ_CELL = `uniform highp usampler2D uCells;
Cell readCell(vec2 cell){
  uvec2 t = texelFetch(uCells, ivec2(cell - uCellFrom), 0).rg;
  return Cell(vec3(uvec3(t.x, t.x >> 8, t.x >> 16) & 255u) / 255.0, float(t.x >> 24) / 255.0, int((t.y >> 27) & 7u),
    (t.y & (1u << 31)) != 0u, float((t.y >> 16) & 1023u) / 1023.0, t.y & 65535u);
}
`

const screenMain = (source: "cells" | "gas") => `${PLANET_ART}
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
  vec2 css = gl_FragCoord.xy / uDpr - uPan;
  float px = max(uPixel, 1.0);
  vec2 cell = floor(css / px);
  vec2 f = fract(css / px) - 0.5;
  float L = max(uLevels, 2.0);
  float dith = bayer4(cell);

  Cell look = ${source === "cells" ? "readCell(cell)" : "cellLook(cell)"};
  vec3 col = uVoidColor;
  if (look.side > 0.0) {
    // A square of whole buffer pixels in the middle of its cell, so its edges are always sharp.
    float whole = px * uDpr;
    vec2 at = floor((f + 0.5) * whole + 1e-3);
    float side = max(floor(look.side * whole + 0.5), 1.0);
    float from = floor((whole - side) * 0.5 + 1e-3);
    if (min(at.x, at.y) >= from && max(at.x, at.y) < from + side) col = look.col;
  }
  if (look.planet > 0) {
    vec4 art = planetArt(look.planet - 1, css);
    col = mix(col, art.rgb, art.a);
    look.starKeep *= 1.0 - art.a;
  }

  vec3 starAcc = vec3(0.0);
  float starA = 0.0;
  // Most cells have no dust, and skip its three layers.
  if (look.dust) for (int l = 0; l < 3; l++) {
    float fl = float(l);
    vec2 sp = (css + dustShift(l)) / (dustWide(l) * px);
    vec2 id = dustCell(floor(sp), dustWide(l));
    vec2 fr = fract(sp) - 0.5;
    if (dusty(id, l)) {
      float h2 = hash12(id * 1.7 + 3.1 + fl);
      float tw = 0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * uTwinkle * (0.6 + h2 * 2.5) + h2 * 40.0));
      // The few near ones are steady lights.
      if (l == 2) tw = 0.5 + 0.5 * tw;
      float rad = l == 2 ? 0.42 : 0.26 + h2 * 0.22;
      float m = step(max(abs(fr.x), abs(fr.y)), rad * 0.72);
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
export function buildSkyFragment(slots: readonly SkyUniformSlot[] = SKY_UNIFORM_SLOTS): string {
  return `${declarations(slots)}out vec4 frag;
const bool CELLS = false;
${CELL_STRUCT}${SHARED}${CELL_LOOK}${screenMain("gas")}`
}

/** First pass: the gas, one texel per cell of the grid. */
export function buildCellFragment(slots: readonly SkyUniformSlot[] = SKY_UNIFORM_SLOTS): string {
  return `${declarations(slots)}out uvec2 frag;
const bool CELLS = true;
${CELL_STRUCT}${SHARED}${CELL_LOOK}${WRITE_CELL}
void main(){
  frag = writeCell(cellLook(floor(gl_FragCoord.xy) + uCellFrom));
}`
}

/** Second pass: every screen pixel, reading its cells from the first and drawing the stars, sparkles and orb over it. */
export function buildScreenFragment(slots: readonly SkyUniformSlot[] = SKY_UNIFORM_SLOTS): string {
  return `${declarations(slots)}out vec4 frag;
${CELL_STRUCT}${SHARED}${READ_CELL}${screenMain("cells")}`
}
