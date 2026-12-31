import { DUST_ROUND, FAR_VECTORS, NOISE_ROUND, RIVERS_APART } from "./far"
import type { SkyParams } from "./sky-params"
import { FILM } from "./film-push"

export type SkyUniformKind = "f" | "c"
export type SkyUniformSlot = readonly [key: keyof SkyParams, kind: SkyUniformKind]

/** The tunable params fed to the shader: `f` is a float, `c` a hex color sent as vec3. */
export const SKY_UNIFORM_SLOTS: readonly SkyUniformSlot[] = [
  ["pixel", "f"], ["dotMin", "f"], ["dotMax", "f"], ["levels", "f"],
  ["scale", "f"], ["warp", "f"], ["drift", "f"], ["contours", "f"],
  ["band", "f"], ["bandAngle", "f"], ["bandOffset", "f"], ["bandWidth", "f"],
  ["stars", "f"], ["twinkle", "f"], ["starDrift", "f"], ["spikeWidth", "f"],
  ["parallax", "f"], ["rippleSpeed", "f"],
  ["vignette", "f"], ["grain", "f"],
  ["voidColor", "c"], ["starColor", "c"],
]

/** A number as GLSL wants it. */
const f = (v: number) => v.toFixed(4)
/** What the noise gets back of the contrast its blend takes (`vnoise`). */
export const CONTRAST = 1.8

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
// The hand on the film (stir.ts): where it is, how far it drags it (CSS px, y up) and how much it stirs it now.
uniform vec2 uPointer;
uniform vec3 uStir;
// The rings it leaves: where, when and how strong.
uniform vec4 uRing[${FILM.rings}];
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
// From how much gas the film is lit right now, and at how much it is all lit (gas-levels.ts).
uniform vec2 uGas;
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

// The sky has no end and a float does: positions are counted from an origin near the view, and these say where in the
// noise, in its rivers and in the grid that origin is (far.ts). All zero where the sky starts.
uniform vec4 uFar[${FAR_VECTORS}];
uniform vec2 uFarRiver;
uniform vec2 uFarCell;
vec2 foldNoise(vec2 cells){ return cells - ${NOISE_ROUND.toFixed(1)} * floor(cells / ${NOISE_ROUND.toFixed(1)} + 0.5); }
// The cell of a small star, whose own cells are "wide" of the grid's, wherever it is counted from.
vec2 dustCell(vec2 id, float wide){
  id += uFarCell / wide;
  float round = ${DUST_ROUND.toFixed(1)} / wide;
  return id - round * floor(id / round + 0.5);
}
// To the middle of the nearest river, where there is one after another without end.
float nearestRiver(float across){ return across - ${RIVERS_APART.toFixed(1)} * floor(across / ${RIVERS_APART.toFixed(1)} + 0.5); }

`

const CELL_STRUCT = `// What the first pass works out once per cell of the grid; the second reads the four around a pixel and blends them.
struct Cell {
  // Which contour of the film this is, counted across them and round at 32.
  float phase;
  // How lit the film is here (0 is void), and how much of a contour it climbs from one cell to the next.
  float light;
  float steep;
  // Whether a band crosses it: most of the film is the dark between two.
  bool band;
  // Whether any small star touches it, and how much of it shows over the film.
  bool dust;
  float starKeep;
  // One bit per sparkle that reaches this cell.
  uint sparks;
};
// Where the planet is, and how far from its middle the void round it ends: no contour is read across its edge.
vec3 planetAt(){ return vec3(uPlanet.xy + shift(0.8), uPlanet.z); }
const float PLANET_ROOM = 20.0;
`

/** Past this many CSS px from one contour to the next the film is flat: it has no edge there for light to break at. */
const FLAT = 120
// The shape of a band and where the dust is, for both passes.
const SHARED = `// A few contours are strong and most are faint. It comes round with the count of them (32).
float weight(float id){
  float k = mod(id, 4.0);
  return k < 0.5 ? 1.0 : k > 1.5 && k < 2.5 ? 0.55 : 0.34;
}
// As wide as there is light (CSS px), but never into the next one.
float bandWidth(float strong, float apart, float narrow){ return min((9.0 + 18.0 * strong) * narrow, apart * 0.74); }
// On a phone the bands are narrower, or they would fill twice the share of the screen.
float narrowOf(vec2 resCss){ return clamp(min(resCss.x, resCss.y) / 640.0, 0.62, 1.0); }
// The dust: three layers of small stars, each on a grid of its own that leans and drifts by its depth.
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

// The film and the planet: a few octaves of noise, and the same result for every pixel of a cell.
const CELL_LOOK = `// The noise at one of its points, wherever that is: far away it comes round, and there it is another.
float place(vec2 c){ return hash12(foldNoise(c)); }
// Noise with no corners: each place is a blend of the nine around it (a quadratic B-spline). With the usual four, the slope
// is nothing at every point of the grid, and the contours come out as boxes.
// "far" is where in this noise the origin is: whole cells and a share of one.
float vnoise(vec2 p, vec4 far){
  p += far.zw;
  vec2 c = floor(p + 0.5), f = p - c;
  c += far.xy;
  vec2 low = 0.5 * (0.5 - f) * (0.5 - f), mid = 0.75 - f * f, high = 0.5 * (0.5 + f) * (0.5 + f);
  vec3 above = vec3(place(c + vec2(-1.0, 1.0)), place(c + vec2(0.0, 1.0)), place(c + vec2(1.0, 1.0)));
  vec3 level = vec3(place(c + vec2(-1.0, 0.0)), place(c), place(c + vec2(1.0, 0.0)));
  vec3 below = vec3(place(c + vec2(-1.0, -1.0)), place(c + vec2(0.0, -1.0)), place(c + vec2(1.0, -1.0)));
  vec3 across = vec3(low.x, mid.x, high.x);
  // A blend is paler than what it blends: this gives it back its contrast.
  return 0.5 + (low.y * dot(below, across) + mid.y * dot(level, across) + high.y * dot(above, across) - 0.5) * ${f(CONTRAST)};
}
// Two octaves: a film is smooth, and more would make a coast of its contours.
float swell(vec2 p){
  return (vnoise(p, uFar[0]) + 0.5 * vnoise(mat2(0.8, -0.6, 0.6, 0.8) * p * 2.03 + 17.1, uFar[1])) / 1.5;
}
// Behind a shot the film and the dust stand aside and come back: which way and how much the film is moved here (nothing on
// the way itself, so that it opens and does not tear), and how much of the dust is gone.
vec3 parted(vec2 pos){
  vec3 sum = vec3(0.0);
  float gone = 0.0;
  for (int i = 0; i < 10; i++) {
    if (i >= uPartCount) break;
    vec4 way = uPart[i];
    vec2 d = way.zw - way.xy;
    float along = clamp(dot(pos - way.xy, d) / max(dot(d, d), 1.0), 0.0, 1.0);
    float age = uTime - uPartAt[i].x - along * uPartAt[i].y;
    if (age < 0.0) continue;
    float open = smoothstep(0.0, 0.14, age) * (1.0 - smoothstep(0.2, 1.05, age));
    vec2 off = pos - way.xy - d * along;
    vec2 q = off / ${f(FILM.partWide)};
    float k = open * exp(-dot(q, q));
    sum += vec3(q * k, k);
    gone = max(gone, open * (1.0 - smoothstep(8.0, 18.0, length(off))));
  }
  return vec3(sum.xy / max(sum.z, 1.0), gone);
}
const int MAX_RIPPLES = 4;
// A ring on the film: a wide swell that pushes what it passes outwards and lets it come back.
void swells(vec2 pos, vec4 ring, float speed, float lasts, float wide, inout vec3 sum){
  float age = uTime - ring.z;
  if (ring.w <= 0.0 || age < 0.0 || age > lasts) return;
  vec2 off = pos - ring.xy;
  float dist = length(off);
  float w = wide * (1.0 + 0.5 * age / lasts);
  float q = (dist - age * speed) / w;
  if (abs(q) > 3.0) return;
  float left = 1.0 - age / lasts;
  float k = exp(-q * q) * left * left * smoothstep(0.0, 0.2, age) * ring.w;
  sum += vec3(off / max(dist, w), k) * vec3(k, k, 1.0);
}
// How far the film has been moved here (CSS px), and in z how much a ring lights it. Everything that touches the film only
// moves it, and never by more in one place than a neighbour can follow: a contour bends, and cannot break, close or knot.
vec3 pushed(vec2 pos, float shield){
  vec2 off = pos - uPointer;
  float hold = exp(-dot(off, off) / ${f(FILM.reach ** 2)}) * (1.0 - shield);
  vec2 moved = uStir.xy * hold + off * hold * uStir.z * ${f(FILM.bulge)};
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${FILM.rings}; i++) swells(pos, uRing[i], ${f(FILM.ringSpeed)}, ${f(FILM.ringLasts)}, ${f(FILM.ringWide)}, sum);
  for (int i = 0; i < MAX_RIPPLES; i++) swells(pos, uRipple[i], uRippleSpeed, 2.4, ${f(FILM.ringWide)}, sum);
  sum /= max(sum.z, 1.0);
  moved += sum.xy * ${f(FILM.ringPush)} * (1.0 - shield);
  if (uPartCount > 0) moved += parted(pos).xy * ${f(FILM.partPush)};
  return vec3(moved, sum.z);
}

// The film at a place: which contour it is, and how lit.
vec2 film(vec2 pos, vec2 resCss){
  float minSide = min(resCss.x, resCss.y);
  // A peeking orb holds the hand back around itself: the pointer sits on the orb while it is captured.
  vec2 toO = pos - uOrb.xy;
  float shield = uOrbLens.w * (1.0 - smoothstep(uOrbLens.y * 1.35, max(uOrbLens.z, uOrbLens.y * 1.35 + 1.0), length(toO)));
  vec3 push = pushed(pos, shield);

  vec2 uv = (pos - push.xy - 0.5 * resCss) / minSide;
  vec2 p = uv * uScale + uLook * uParallax * 0.05;
  float t = uTime * uDrift;
  vec2 fold = vec2(swell(p + vec2(0.0, t * 0.7)), swell(p + vec2(5.2, 1.3) - t * 0.5));
  float n = swell(p + uWarp * fold + vec2(t * 0.4, -t * 0.25));

  // The cloud follows a river across the sky, and there is another one every few screens, wherever the visitor goes.
  vec2 dir = vec2(cos(uBandAngle), sin(uBandAngle));
  float along = dot(uv, dir) + uFarRiver.x;
  float across = dot(uv, vec2(-dir.y, dir.x)) + uFarRiver.y - uBandOffset - 0.22 * sin(along * 2.3 + t * 3.0) - (fold.x - 0.5) * 0.35;
  across = nearestRiver(across);
  float raw = n + exp(-across * across / (uBandWidth * uBandWidth)) * uBand * 0.5;

  // Past the cloud there is void, with room for what lives in it.
  float light = smoothstep(uGas.x, uGas.y, raw);
  // The hand lets the thinnest film be seen under it; a ring only lights the film that is there.
  vec2 toP = pos - uPointer;
  float near = uStir.z * exp(-dot(toP, toP) / ${f(FILM.glowReach ** 2)}) * (1.0 - shield) * ${f(FILM.glow)};
  light = (light + near * (1.0 - light)) * (1.0 + 0.5 * push.z);

  // Focusing a star dims the film (not the stars) by up to 40%, and it thins around a peeking orb.
  light *= (1.0 - 0.4 * uFocusAmount) * (1.0 - 0.8 * shield);
  // It is as cool as the orb, so it parts around it, as it does around the planet and the stars: each keeps its own dark.
  light *= 1.0 - uOrb.w * 0.92 * (1.0 - smoothstep(uOrb.z * 0.9, uOrb.z * 2.1 + 1.0, length(toO)));
  if (uPlanet.w > 0.5) {
    vec3 planet = planetAt();
    light *= smoothstep(planet.z + PLANET_ROOM, planet.z + PLANET_ROOM + 44.0, length(pos - planet.xy));
  }
  for (int i = 0; i < 16; i++) {
    if (i >= uSparkCount) break;
    vec4 s = uSpark[i];
    vec4 b = uSparkB[i];
    float dist = length(pos - s.xy - shift(1.2));
    // A smooth clearing, not a glow: the film thins around each star so it reads against it.
    float halo = max(b.w * 3.2 + s.z * 0.16, 10.0) * (1.0 + b.z * 0.6);
    if (dist > 4.0 * halo) continue;
    float grow = smoothstep(0.0, 0.6, uTime - s.w);
    light *= 1.0 - min(exp(-(dist * dist) / (halo * halo)) * 2.0 * grow, 1.0);
  }
  // As far apart on a phone as on a desk: fewer contours, not thinner ones.
  float many = clamp(minSide / 900.0, 0.5, 1.4);
  // They are counted between those two levels, so there are as many bands, and as bold, at a gentle moment as at a steep one.
  // Past either level they thin out: the hand finds a few in the void, and the thickest gas does not pile them up.
  float level = (raw - uGas.x) / (uGas.y - uGas.x);
  level = level < 0.0 ? level / (1.0 - 0.45 * level) : level > 1.0 ? 1.0 + (level - 1.0) / (1.0 + 0.45 * (level - 1.0)) : level;
  return vec2(level * (0.2 + 0.8 * many) * uContours + 16.0, clamp(light, 0.0, 1.0));
}
// The planet is a ball of the same film: its contours run round it, and its day side is the lit one.
vec2 planetFilm(vec2 pos, vec3 planet){
  vec2 n = (pos - planet.xy) / planet.z;
  float z = sqrt(max(1.0 - dot(n, n), 0.0));
  float day = dot(vec3(n, z), normalize(vec3(-0.5, 0.6, 0.62)));
  float lat = dot(n, vec2(0.34, 0.94)) * (1.3 - 0.3 * z);
  float round = dot(n, vec2(0.94, -0.34)) * (1.6 - 0.6 * z);
  float storm = vnoise(vec2(round * 0.8 + uTime * 0.02, lat * 0.9) + 9.0, vec4(0.0));
  return vec2(lat * 2.3 + storm * 1.7 + 8.0, 0.1 + 0.9 * smoothstep(-0.2, 0.75, day));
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

// A little past its edge, so that every pixel of the ball has four cells of it.
bool onPlanet(vec2 at, float px){ return uPlanet.w > 0.5 && length(at - planetAt().xy) < uPlanet.z + px * 1.5; }
vec2 filmOf(vec2 cell, vec2 resCss){
  float px = max(uPixel, 1.0);
  vec2 cellC = (cell + 0.5) * px;
  return onPlanet(cellC, px) ? planetFilm(cellC, planetAt()) : film(cellC, resCss);
}
// Whether a band can reach a pixel of this cell, from the slope to the cells beside it. What is in doubt counts as crossed.
bool crossed(vec2 found, float steep, float px, float narrow){
  float apart = px / max(steep, 0.02);
  if (apart > ${f(FLAT * 1.25)}) return false;
  float reach = steep * 1.05 + 1.2 / apart + 0.05;
  float past = fract(found.x);
  return past < reach || 1.0 - past < reach + bandWidth(found.y * weight(ceil(found.x)), apart, narrow) / apart;
}
Cell cellLook(vec2 cell, vec2 resCss){
  float px = max(uPixel, 1.0);
  vec2 cellC = (cell + 0.5) * px;
  vec2 found = filmOf(cell, resCss);
  Cell look;
  look.phase = mod(found.x, 32.0);
  look.light = found.y;
  // The pairs of cells it is taken from are always the same ones: a grid starts on an even cell (cell-grid.ts).
  look.steep = CELLS ? length(vec2(dFdx(found.x), dFdy(found.x)))
    : length(vec2(filmOf(cell + vec2(1.0, 0.0), resCss).x, filmOf(cell + vec2(0.0, 1.0), resCss).x) - found.x);
  look.band = onPlanet(cellC, px) || crossed(found, look.steep, px, narrowOf(resCss));
  look.starKeep = 1.0 - found.y * 0.35;
  look.sparks = sparksNear(cellC, px);
  look.dust = !CELLS;
  // The grids of the dust are not this one: a cell lies over up to four of each.
  if (CELLS) for (int l = 0; l < 3; l++) {
    vec2 low = cell * px + dustShift(l) + 0.02;
    float wide = dustWide(l), side = wide * px;
    vec2 a = dustCell(floor(low / side), wide), b = dustCell(floor((low + px - 0.04) / side), wide);
    look.dust = look.dust || dusty(a, l) || dusty(b, l) || dusty(vec2(a.x, b.y), l) || dusty(vec2(b.x, a.y), l);
  }
  if (uPartCount > 0) look.starKeep *= 1.0 - parted(cellC).z;
  return look;
}
`

// One texel per cell, in an integer format, which WebGL2 can always draw to (float formats need an extension): the contour
// to 1/2048 and the light, then whether a band crosses it and any dust touches it, how much of that shows and the sparkles that reach it.
const WRITE_CELL = `uvec2 writeCell(Cell look){
  return uvec2(
    min(uint(look.phase * 2048.0), 65535u) | (uint(look.light * 255.0 + 0.5) << 16) | (uint(sqrt(min(look.steep, 1.0)) * 255.0 + 0.5) << 24),
    (look.band ? 1u << 31 : 0u) | (look.dust ? 1u << 30 : 0u) | (uint(look.starKeep * 1023.0 + 0.5) << 16) | look.sparks);
}
`
const READ_CELL = `uniform highp usampler2D uCells;
// The contour, the light and the slope of a cell.
vec3 filmIn(uint t){
  float steep = float(t >> 24) / 255.0;
  return vec3(float(t & 65535u) / 2048.0, float((t >> 16) & 255u) / 255.0, steep * steep);
}
vec3 readFilm(vec2 cell){ return filmIn(texelFetch(uCells, ivec2(cell - uCellFrom), 0).r); }
Cell readCell(vec2 cell){
  uvec2 t = texelFetch(uCells, ivec2(cell - uCellFrom), 0).rg;
  vec3 a = filmIn(t.x);
  return Cell(a.x, a.y, a.z, (t.y & (1u << 31)) != 0u, (t.y & (1u << 30)) != 0u, float((t.y >> 16) & 1023u) / 1023.0, t.y & 65535u);
}
`

/** The film, at a pixel: its contours are followed between four cells, so they are finer than a cell and never break at one. */
const VEIL = `
// What the film leaves in the dark between two bands: a breath of light.
vec3 airOf(float light){ return mix(uVoidColor, uStarTints[0], 0.035 * light * light); }
float blend(vec4 v, vec2 at){ return mix(mix(v.x, v.y, at.x), mix(v.z, v.w, at.x), at.y); }

// A band of the film. Its thick side ends in an edge of white, a line; past it the light splits into light blue, green and
// pink, in dots half the size of a cell, as wide as there is light. phase, lit and steep are those of the
// four cells around, its own first, and at is how far from the middle of that one it is, in cells.
vec3 veil(vec4 phase, vec4 lit, vec4 steep, vec2 at, float px, float narrow){
  float light = blend(lit, at);
  if (light < 0.004) return uVoidColor;
  vec3 air = airOf(light);
  vec3 col = air;

  // The dots are of the sky, four to a cell, and each is whole and of one color: all it is, is that of its middle.
  const vec4 MIDDLE = vec4(0.5625, 0.1875, 0.1875, 0.0625);
  float there = dot(phase, MIDDLE);
  float shine = dot(lit, MIDDLE);
  // How far one contour is from the next, in CSS px.
  float apart = px / max(dot(steep, MIDDLE), 0.02);
  float id = ceil(there);
  float strong = shine * weight(id);
  float s = (id - there) * apart / bandWidth(strong, apart, narrow);
  if (s < 1.0) {
    // Where the film is nearly flat the far colors go first: a trace of pink with no edge near it would be a scrap.
    float r = (0.29 - 0.06 * s) * px * (0.62 + 0.38 * shine) * (1.0 - smoothstep(31.0, 56.0, apart * (0.7 + 0.45 * s)));
    float dot1 = clamp((r - length(at - 0.25) * px) * uDpr + 0.5, 0.0, 1.0) * clamp(r * 1.5 - 0.5, 0.0, 1.0);
    // The stars' tints, a little deeper: here they are edges, and lie side by side. Pink, the last and thinnest, less so.
    vec3 tone = uStarTints[s < 0.36 ? 0 : s < 0.62 ? 1 : 2];
    float deep = s < 0.62 ? 0.65 : 0.4;
    col = mix(air, tone * (1.0 - deep + deep * tone), dot1 * (0.3 + 0.62 * strong) * min(shine * 8.0, 1.0));
  }

  apart = px / max(blend(steep, at), 0.02);
  float seen = 1.0 - smoothstep(48.0, ${f(FLAT)}, apart);
  float here = blend(phase, at);
  float edge = floor(here + 0.5);
  strong = light * weight(edge);
  float into = (edge - here) * apart;
  float line = 0.7 + 2.5 * strong * narrow;
  float on = clamp((into + 0.3) * uDpr + 0.5, 0.0, 1.0) * clamp((line - into) * uDpr + 0.5, 0.0, 1.0);
  return mix(col, mix(uStarTints[0], uStarTints[3], 0.35 + 0.65 * strong), on * seen * (0.22 + 0.78 * strong) * min(light * 6.0, 1.0));
}
`

const screenMain = (source: "cells" | "film") => {
  const read = (cell: string) => (source === "cells" ? `readFilm(${cell})` : `vec3(filmOf(${cell}, resCss), look.steep)`)
  return `${VEIL}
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

  Cell look = ${source === "cells" ? "readCell(cell)" : "cellLook(cell, resCss)"};
  vec3 col = airOf(look.light);
  // Most of the sky is void or the dark between two bands, and is done with one read.
  if (look.band && look.light > 0.0) {
    // Between the middles of four cells: its own and the three on the side of it the pixel is.
    vec2 at = abs(f);
    vec2 to = step(0.0, f) * 2.0 - 1.0;
    vec3 b = ${read("cell + vec2(to.x, 0.0)")}, c = ${read("cell + vec2(0.0, to.y)")}, d = ${read("cell + to")};
    // The contour is counted from this cell's, so it never jumps where the count comes round.
    vec3 off = vec3(b.x, c.x, d.x) - look.phase;
    vec4 phase = look.phase + vec4(0.0, off - 32.0 * floor(off / 32.0 + 0.5));
    vec4 lit = vec4(look.light, b.y, c.y, d.y);
    vec4 steep = vec4(look.steep, b.z, c.z, d.z);
    vec3 planet = planetAt();
    float beyond = uPlanet.w > 0.5 ? length(css - planet.xy) - planet.z : 1e4;
    if (beyond > PLANET_ROOM - px) {
      col = veil(phase, lit, steep, at, px, narrowOf(resCss));
    } else {
      float ball = clamp(0.5 - beyond * uDpr, 0.0, 1.0);
      float day = smoothstep(-0.5, 1.0, dot(css - planet.xy, vec2(-0.64, 0.77)) / planet.z);
      vec3 body = veil(phase, lit, steep, at, px, 0.5) + uStarTints[0] * 0.07 * day;
      // Its rim takes the light too.
      body = mix(body, uStarTints[3], clamp(1.0 - abs(beyond + 0.8) * 0.8, 0.0, 1.0) * day * 0.85);
      col = mix(uVoidColor, body, ball);
      look.starKeep *= 1.0 - ball;
    }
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
}

/** The whole sky in one pass, with the film worked out again for every pixel: for a GPU that cannot do the two passes. */
export function buildSkyFragment(slots: readonly SkyUniformSlot[] = SKY_UNIFORM_SLOTS): string {
  return `${declarations(slots)}out vec4 frag;
const bool CELLS = false;
${CELL_STRUCT}${SHARED}${CELL_LOOK}${screenMain("film")}`
}

/** First pass: the film and the planet, one texel per cell of the grid. */
export function buildCellFragment(slots: readonly SkyUniformSlot[] = SKY_UNIFORM_SLOTS): string {
  return `${declarations(slots)}out uvec2 frag;
const bool CELLS = true;
${CELL_STRUCT}${SHARED}${CELL_LOOK}${WRITE_CELL}
void main(){
  frag = writeCell(cellLook(floor(gl_FragCoord.xy) + uCellFrom, uRes / uDpr));
}`
}

/** Second pass: every screen pixel, reading its cells from the first and drawing the stars, sparkles and orb over it. */
export function buildScreenFragment(slots: readonly SkyUniformSlot[] = SKY_UNIFORM_SLOTS): string {
  return `${declarations(slots)}out vec4 frag;
${CELL_STRUCT}${SHARED}${READ_CELL}${screenMain("cells")}`
}
