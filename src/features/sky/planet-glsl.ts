import { hexToRgb } from "@/shared/lib/color"
import { NEBULA } from "@/shared/lib/palette"
import { f } from "./gas-glsl"
import { PLANET_IDS } from "./planets"

const rgb = (hex: string) => `vec3(${hexToRgb(hex).map(f).join(", ")})`
/** A flat tone out of a few, from the shadow to the light: `at` goes from 0 to 1. */
const tones = (list: readonly string[]) =>
  `{ col = ${rgb(list[0]!)}; ${list.slice(1).map((hex, i) => `if (at >= ${f((i + 1) / list.length)}) col = ${rgb(hex)};`).join(" ")} }`

/**
 * The planets, drawn in squares of half a cell: a ball lit from up and to the left, in a few flat tones with the dither
 * between them, and each with a skin of its own. `ball` is where in it a square is (its edge is 1).
 */
export const PLANET_ART = `
// A ring seen on a slant: how far from the middle of the planet its plane is crossed there.
vec2 ringAt(vec2 ball, vec2 way, float open){ return vec2(dot(ball, way), dot(ball, vec2(-way.y, way.x)) / open); }
vec4 planetArt(int which, vec2 css){
  vec4 planet = uPlanet[which];
  float art = max(uPixel, 1.0) * 0.5;
  // Its squares are its own, not the sky's: it leans as one picture.
  vec2 square = floor((css - floor(planet.xy + shift(0.8))) / art);
  vec2 ball = (square + 0.5) * art / planet.z;
  float dith = bayer4(square) - 0.5;
  float far = length(ball);
  float open = 0.0;
  vec3 col = vec3(0.0);
  if (far < 1.0) {
    vec3 n = vec3(ball, sqrt(1.0 - far * far));
    float day = dot(n, vec3(-0.54, 0.58, 0.61));
    float at = day * 0.78 + 0.2;
    // Round the ball, for what is drawn on it.
    vec2 skin = vec2(asin(clamp(n.x / max(sqrt(1.0 - n.y * n.y), 0.05), -1.0, 1.0)), asin(n.y));
    if (which == 0) {
      // Night with a few basins, and light only where its rim looks at the sun.
      float basin = lumps(skin * 2.3 + 11.0, 64.0);
      at = day * 0.36 + 0.24 + (basin > 0.62 ? 0.17 : 0.0) + dith * 0.2;
      ${tones(["#0F0820", "#170E30", "#211745", "#2C2560", NEBULA.night])}
      float rim = smoothstep(0.62, 1.0, far) * smoothstep(0.05, 0.85, dot(ball / far, vec2(-0.68, 0.73)));
      if (rim + dith * 0.42 > 0.3) col = ${rgb("#5876BE")};
      if (rim + dith * 0.3 > 0.52) col = ${rgb(NEBULA.ice)};
      if (rim + dith * 0.12 > 0.7) col = ${rgb("#FBFAFF")};
    } else if (which == 1) {
      float lat = dot(skin, vec2(0.36, 0.93));
      float band = sin(lat * 13.0 + 0.5 * sin(skin.x * 3.0 + lat * 5.0)) + 0.5 * sin(lat * 27.0 + 1.0);
      at += 0.15 * band + dith * 0.16;
      // The shadow its ring leaves on it.
      vec2 shaded = ringAt(ball + vec2(-0.1, 0.34), vec2(0.94, 0.342), 0.3);
      if (abs(length(shaded) - 1.25) < 0.2) at -= 0.26;
      ${tones(["#221A38", "#3B3156", "#5B5078", "#80749C", "#A89DBE", "#D3CBE0"])}
    } else if (which == 2) {
      float cloud = lumps(skin * vec2(1.8, 3.6) + vec2(uTime * 0.02, 5.0), 64.0);
      at += (cloud > 0.6 ? 0.3 : 0.0) + dith * 0.2;
      ${tones(["#162250", NEBULA.night, "#4774C9", "#79A5EE", "#D5E6FF"])}
    } else if (which == 3) {
      float land = lumps(skin * 2.6 + 3.0, 64.0) * 0.65 + lumps(skin * 6.4 + 9.0, 64.0) * 0.35;
      at += (land - 0.62) * 1.0 + dith * 0.18;
      ${tones(["#2E0F2C", "#5E1C40", "#9C2F4C", "#D2464F", NEBULA.coral, "#F7937A", "#FFC9B0"])}
    } else if (which == 4) {
      float lat = dot(skin, vec2(-0.26, 0.966));
      float curl = lumps(vec2(skin.x * 2.2 + lat * 1.4 + uTime * 0.012, lat * 6.0), 64.0);
      float band = lumps(vec2(3.0, lat * 5.5 + curl * 1.1), 64.0);
      vec2 eye = (skin - vec2(0.32, -0.36)) * vec2(1.0, 2.0);
      at += (band - 0.62) * 0.8 + dith * 0.16 + 0.5 * (1.0 - smoothstep(0.1, 0.34, length(eye)));
      ${tones(["#1C0F2E", NEBULA.dusk, NEBULA.plum, "#65368A", "#A03A92", NEBULA.hot, "#F58BD6", "#FFD9F6"])}
    } else {
      vec2 pit = fract(skin * 2.4 + 0.3) - 0.5;
      float hole = length(pit + 0.2 * (hash12(floor(skin * 2.4 + 0.3) + 4.0) - 0.5));
      at += dith * 0.18 - (hole < 0.24 ? 0.24 : hole < 0.34 && pit.x + pit.y < 0.0 ? -0.12 : 0.0);
      ${tones(["#1B2A55", "#335E8E", "#4F9DBE", NEBULA.cyan, "#CDF5F8"])}
    }
    open = 1.0;
  }
  if (which == 1 || which == 2) {
    vec2 way = which == 1 ? vec2(0.94, 0.342) : vec2(0.88, -0.475);
    vec2 ring = ringAt(ball, way, which == 1 ? 0.3 : 0.24);
    float round = length(ring);
    // Its near half goes over the ball, its far one behind it.
    if ((far >= 1.0 || ring.y < 0.0) && (which == 1 ? round > 1.36 && round < 2.12 : round > 1.55 && round < 1.86)) {
      float lit = 0.62 - 0.3 * ring.x / round + 0.2 * sin(round * 21.0) + dith * 0.4;
      bool shade = far < 1.35 && ring.y > 0.0 && ring.x > 0.0;
      if (which == 1 && abs(round - 1.8) > 0.07) {
        col = lit > 0.78 ? ${rgb("#CFF6FA")} : lit > 0.48 ? ${rgb(NEBULA.cyan)} : ${rgb("#3C8FB6")};
        if (shade) col = ${rgb("#24426E")};
        open = 1.0;
      } else if (which == 2) {
        col = lit > 0.6 ? ${rgb(NEBULA.blush)} : ${rgb("#B66CC4")};
        open = 1.0;
      }
    }
  }
  return vec4(col, open);
}
`
/** What the ringed one sheds, in cells of the sky: it trails from the end of its ring, more and more scattered. */
export const DEBRIS = `// x is how large the cell is there, y which of the two warm tones.
vec2 debris(vec2 pos){
  vec4 planet = uPlanet[${PLANET_IDS.indexOf("ringed")}];
  if (planet.w < 0.5) return vec2(0.0);
  vec2 ball = (pos - planet.xy - shift(0.8)) / planet.z;
  if (dot(ball, ball) > 20.0) return vec2(0.0);
  vec2 ring = vec2(dot(ball, vec2(0.94, 0.342)), dot(ball, vec2(-0.342, 0.94)) / 0.42);
  // Round the planet from the near end of the ring, against the clock, and away from it.
  float s = (atan(-ring.y, -ring.x) + 0.1) / 2.5;
  if (s < 0.0 || s > 1.0) return vec2(0.0);
  float off = (length(ring) - 2.35 - 1.3 * s) / (0.16 + 0.75 * s);
  vec2 at = vec2(s * 13.0 - uTime * 0.1, off * (1.0 + 2.6 * s) + 20.0);
  float grain = hash12(floor(at) + 5.0);
  vec2 k = fract(at) - 0.5;
  float body = (1.0 - abs(off)) * (1.0 - s * 0.8) * (1.0 - 2.0 * dot(k, k));
  return grain > 0.3 + 0.36 * s && body > 0.1 ? vec2(0.3 + 0.55 * body, grain > 0.82 ? 1.0 : 0.0) : vec2(0.0);
}
`
