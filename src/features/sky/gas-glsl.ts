import { GALAXIES, RAMP_STEPS, TONES, rampIndex, type Galaxy } from "./galaxies"
import { PUSH } from "./push"

/** A number as GLSL wants it. */
export const f = (v: number) => v.toFixed(4)
const four = (list: readonly number[]) => `vec4(${[0, 1, 2, 3].map((i) => f(list[i] ?? 0)).join(", ")})`

/** Lumps of light and dark, smooth: for the gas and for the planets. They come round every `round` cells across, and never up. */
export const LUMPS = `float lumps(vec2 p, float round){
  vec2 c = floor(p), k = p - c;
  k = k * k * (3.0 - 2.0 * k);
  float x0 = mod(c.x, round), x1 = mod(c.x + 1.0, round), y0 = mod(c.y, 997.0), y1 = mod(c.y + 1.0, 997.0);
  return mix(mix(hash12(vec2(x0, y0)), hash12(vec2(x1, y0)), k.x), mix(hash12(vec2(x0, y1)), hash12(vec2(x1, y1)), k.x), k.y);
}
`

/** What touches the gas: the hand, its rings, those of a star, and shots. */
export const PUSHES = `// Behind a shot the gas and the dust stand aside and come back: which way and how much the gas is moved here (nothing on
// the way itself, so that it opens and does not tear), and how much of all of it is gone.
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
    vec2 q = off / ${f(PUSH.partWide)};
    float k = open * exp(-dot(q, q));
    sum += vec3(q * k, k);
    gone = max(gone, open * (1.0 - smoothstep(8.0, 18.0, length(off))));
  }
  return vec3(sum.xy / max(sum.z, 1.0), gone);
}
const int MAX_RIPPLES = 4;
// A ring in the gas: a wide swell that pushes what it passes outwards and lets it come back.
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
// How far the gas has been moved here (CSS px), and in z how much a ring swells it. Everything that touches the gas only
// moves it, and never by more in one place than a neighbour can follow: an arm bends, and cannot break, close or knot.
vec3 pushed(vec2 pos, float shield){
  vec2 off = pos - uPointer;
  float hold = exp(-dot(off, off) / ${f(PUSH.reach ** 2)}) * (1.0 - shield);
  vec2 moved = uStir.xy * hold + off * hold * uStir.z * ${f(PUSH.bulge)} + vec2(-off.y, off.x) * hold * uStir.z * ${f(PUSH.twist)};
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${PUSH.rings}; i++) swells(pos, uRing[i], ${f(PUSH.ringSpeed)}, ${f(PUSH.ringLasts)}, ${f(PUSH.ringWide)}, sum);
  for (int i = 0; i < MAX_RIPPLES; i++) swells(pos, uRipple[i], uRippleSpeed, 2.4, ${f(PUSH.ringWide)}, sum);
  sum /= max(sum.z, 1.0);
  moved += sum.xy * ${f(PUSH.ringPush)} * (1.0 - shield);
  return vec3(moved, sum.z);
}
`

const callOf = ({ lean, open, spin, wind, core, arms }: Galaxy, i: number) =>
  `  if (uGalaxy[${i}].w > 0.5) spiral(nearest(pos - uGalaxy[${i}].xy), uGalaxy[${i}].z, vec4(${f(Math.cos(lean))}, ${f(Math.sin(lean))}, ${f(open)}, ${f(spin)}), ` +
  `vec4(${f(arms.length)}, ${f(wind)}, ${f(core)}, ${f(i * 17.3)}), ${four(arms.map((a) => rampIndex(a.ramp)))}, ${four(arms.map((a) => a.wide))}, gas);`

/** How fast the arms go round, all of them at once (radians a second), and the cells along them (lengths of a galaxy a second). */
const TURN = 0.02
const FLOW = 0.022

/** The galaxies and the stream, at a place. */
export const GAS = `uniform vec4 uGalaxy[${GALAXIES.length}];
uniform vec3 uTones[${TONES.length}];
// The size of the world in CSS px, where in it the origin is (0 to 1), and what a galaxy is measured in.
uniform vec2 uWorld;
uniform vec2 uWorldAt;
uniform float uUnit;
const float TAU = 6.28318531;
struct Gas {
  // How much there is, how bright, and which of the ramps it is of.
  float body;
  float tone;
  float ramp;
  // How much of the place a galaxy has for itself: the stream does not run through it.
  float held;
};
// "set" is which way it lies, how open it is and which way it turns; "form" its arms, how tightly wound, its core and a seed.
void spiral(vec2 d, float R, vec4 set, vec4 form, vec4 ramps, vec4 wides, inout Gas gas){
  if (dot(d, d) > R * R * 1.25) return;
  vec2 q = vec2(dot(d, set.xy), dot(d, vec2(-set.y, set.x))) / R;
  vec2 disc = vec2(q.x, q.y / set.z);
  float r = length(disc);
  if (r > 1.12) return;
  gas.held = max(gas.held, 1.0 - smoothstep(0.86, 1.12, r));
  // Each arm is a line that winds out of the core, and all of them go round slowly. What they are made of runs along them
  // to the core at one speed, so the inner parts go round sooner, and nothing ever winds up.
  float arms = form.x;
  float turned = atan(disc.y, disc.x) * set.w;
  float way = (arms * (turned - uTime * ${f(TURN)}) + form.y * log(max(r, 0.03))) / TAU + form.w;
  float run = r + uTime * ${f(FLOW)} + form.w;
  float large = lumps(vec2(way * 2.0, run * 5.0), arms * 2.0);
  float small = lumps(vec2(way * 6.0 + 3.0, run * 15.0), arms * 6.0);
  float near = floor(way + 0.5);
  float x = way - near + (large - 0.5) * 0.12;
  int arm = int(mod(near, arms));
  // Clean and bright on the side it goes to; on the one it leaves behind it cools down, frays and breaks up.
  float wide = wides[arm] * mix(1.0, 0.78, r);
  float ahead = max(x, 0.0) / (wide * 0.3), behind = max(-x, 0.0) / (wide * (1.2 + 0.8 * small));
  float end = 1.0 - smoothstep(0.66, 1.02, r + (large - 0.5) * 0.3);
  float knot = smoothstep(0.3, 0.75, large * 0.6 + small * 0.5);
  float body = max(1.0 - ahead * ahead - pow(behind, 1.35), 0.0) * end * (0.6 + 0.4 * knot);
  float tone = body * (0.34 + 0.3 * knot + 0.34 * (1.0 - r)) - 0.1 * behind * end + (small - 0.5) * 0.12;
  float ramp = ramps[arm];
  // The core is rounder than the disc, and of one light. The arms are still seen in what it lights.
  float heart = length(vec2(q.x, q.y / mix(set.z, 1.0, 0.25))) / form.z;
  float core = exp(-heart * heart * 0.9);
  float glow = exp(-heart * 0.75);
  if (glow > 0.2) {
    float lit = core * 0.62 + glow * (0.3 + 0.38 * body);
    if (lit > tone * 0.9) ramp = 0.0;
    tone = max(tone, lit);
    body = max(body, core + glow * 0.75 * (0.45 + 0.55 * body));
  }
  if (body > gas.body) gas = Gas(body, tone, ramp, gas.held);
}
// The stream: it goes round the world on a slant, down to the right, and through every large galaxy. "off" is how far from
// its middle a place is, up from it, in units.
void stream(vec2 pos, inout Gas gas){
  vec2 at = uWorldAt + pos / uWorld;
  float bend = 0.045 * sin(TAU * at.x) + 0.03 * sin(2.0 * TAU * at.x);
  float slope = TAU * (0.045 * cos(TAU * at.x) + 0.06 * cos(2.0 * TAU * at.x));
  float up = at.x + at.y - 1.0 - bend;
  up -= floor(up + 0.5);
  float off = up / length(vec2((1.0 - slope) / uWorld.x, 1.0 / uWorld.y)) / uUnit;
  if (abs(off) > 0.2) return;
  float u = at.x;
  float t = uTime * ${f(FLOW)};
  // Three threads that cross: night blue, magenta and cyan.
  for (int i = 0; i < 3; i++) {
    float k = float(i);
    float middle = (0.075 - 0.012 * k) * sin(TAU * (u * (4.0 + k) + k * 0.37) + uTime * 0.05);
    float lump = lumps(vec2(u * 28.0 - t * 7.0, k * 9.0 + off * 9.0), 28.0);
    float fine = lumps(vec2(u * 90.0 - t * 22.0, k * 9.0 + off * 30.0), 90.0);
    float wide = (i == 0 ? 0.06 : 0.036) * (0.25 + 1.3 * lump);
    float across = (off - middle) / wide;
    float body = max(1.0 - across * across, 0.0) * (0.22 + 0.78 * smoothstep(0.35, 0.85, lump * 0.45 + fine * 0.65)) * 0.85 * (1.0 - gas.held);
    if (body > gas.body) gas = Gas(body, body * (i == 0 ? 0.56 : 0.76), i == 0 ? ${f(rampIndex("ice"))} : i == 1 ? ${f(rampIndex("rose"))} : ${f(rampIndex("cyan"))}, gas.held);
  }
}
// Which copy of a galaxy it is, is up to each place: on a phone the ends of two of them may show at once.
vec2 nearest(vec2 d){ return d - uWorld * floor(d / uWorld + 0.5); }
Gas gasAt(vec2 pos){
  Gas gas = Gas(0.0, 0.0, 0.0, 0.0);
${GALAXIES.map(callOf).join("\n")}
  stream(pos, gas);
  return gas;
}
// The one tone of a cell: between two of them it is one or the other, by the order of the dither.
vec3 toneOf(Gas gas, float dith){
  float step = floor(clamp(gas.tone, 0.0, 1.0) * ${f(RAMP_STEPS - 1)} + dith);
  return uTones[int(gas.ramp * ${f(RAMP_STEPS)} + step + 0.5)];
}
`
